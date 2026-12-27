#!/usr/bin/env node
'use strict';
/* ===========================================================================
 * server.js - the web side of server-cli.sh: the command line in the browser, live data and sound.
 *   node server.js [--port 8080] [--data FOLDER] [--local]      --local: this computer only
 *   GET  /         the page (web/)               POST /cmd       a command as text -> { ok, text }
 *   GET  /events   server-sent events: state, meter, spec      GET /audio   endless sound, 16 bit mono AUDIO_RATE
 *   POST /login    the password -> cookie        POST /password  set or remove it, only from this computer
 * Only for the home network: other addresses are refused. The commands can operate the radio and nothing else.
 * No packages needed besides Node.js 18 or newer.
 * ========================================================================= */
const crypto = require('crypto');
const fs = require('fs');
const http = require('http');
const net = require('net');
const os = require('os');
const path = require('path');
const { parseArgs } = require('util');

if (+process.versions.node.split('.')[0] < 18) { console.error('Node.js 18 or newer is needed; this is ' + process.version); process.exit(2); }
const { Radio, CommandError, AUDIO_RATE } = require('./radio.js');

const { values: opt } = parseArgs({ options: { port: { type: 'string', default: '8080' }, data: { type: 'string', default: path.join(os.homedir(), '.local/share/sdr-console/data') }, local: { type: 'boolean', default: false } } });
const PORT = +opt.port, MAX_CLIENTS = 32, MAX_BODY = 1000;
const FILES = { '/': ['index.html', 'text/html'], '/cli.js': ['cli.js', 'text/javascript'], '/cli.css': ['cli.css', 'text/css'] };
for (const k in FILES) FILES[k] = { body: fs.readFileSync(path.join(__dirname, 'web', FILES[k][0])), type: FILES[k][1] + '; charset=utf-8' };

fs.mkdirSync(opt.data, { recursive: true });
const radio = new Radio(opt.data);

/* ---------------------------------------------------------------- who may connect */
const LOOP = new net.BlockList(); LOOP.addSubnet('127.0.0.0', 8); LOOP.addAddress('::1', 'ipv6');
const family = a => net.isIPv6(a) ? 'ipv6' : 'ipv4';
const address = req => (req.socket.remoteAddress || '').replace(/^::ffff:(?=\d+\.)/i, '').replace(/%.*$/, '');
const isLocal = a => net.isIP(a) > 0 && LOOP.check(a, family(a));
const PRIVATE = new net.BlockList();
for (const [n, b] of [['10.0.0.0', 8], ['172.16.0.0', 12], ['192.168.0.0', 16], ['169.254.0.0', 16]]) PRIVATE.addSubnet(n, b);
for (const [n, b] of [['fc00::', 7], ['fe80::', 10]]) PRIVATE.addSubnet(n, b, 'ipv6');
function atHome(a) {
  if (!net.isIP(a)) return false;
  if (isLocal(a) || PRIVATE.check(a, family(a))) return true;
  if (family(a) === 'ipv4') return false;
  // devices at home also have public IPv6 addresses: the same network as one of ours
  const own = new net.BlockList(); for (const i of Object.values(os.networkInterfaces()).flat()) if (i.family === 'IPv6' && i.cidr) { const bits = +i.cidr.split('/')[1]; if (bits >= 48) own.addSubnet(i.address, Math.min(bits, 64), 'ipv6'); }
  return own.check(a, 'ipv6');
}
/* a web site elsewhere can give its own name the address of this computer; then the Host header has that name */
function goodHost(h) {
  const name = (h || '').replace(/:\d+$/, '').replace(/^\[|\]$/g, '').toLowerCase().replace(/\.$/, ''), extra = (process.env.SDR_HOSTS || '').toLowerCase().split(/[\s,]+/);
  return net.isIP(name) > 0 || /^[a-z0-9_-]+$/.test(name) || /\.(local|lan|home|internal|localdomain|home\.arpa|fritz\.box)$/.test(name) || (name !== '' && extra.includes(name));
}

/* ---------------------------------------------------------------- password (optional) */
const scrypt = (pw, salt) => new Promise((res, rej) => crypto.scrypt(pw, salt, 32, (e, k) => e ? rej(e) : res(k)));
const session = () => crypto.createHmac('sha256', radio.S.password).update('session').digest('hex');      // another password ends all sessions
const same = (a, b) => a.length === b.length && crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));
function loggedIn(req) {
  if (!radio.S.password || isLocal(address(req))) return true;
  const m = /(?:^|;\s*)sdr=([0-9a-f]{64})(?:;|$)/.exec(req.headers.cookie || ''); return !!m && same(m[1], session());
}
let turn = Promise.resolve(), waiting = 0;      // one attempt at a time, and a wrong one takes a second
function checkPassword(pw) {
  const p = turn.then(async () => { const [salt, hash] = radio.S.password.split(':'), ok = same((await scrypt(pw, salt)).toString('hex'), hash || ''); if (!ok) await new Promise(r => setTimeout(r, 1000)); return ok; });
  waiting++; turn = p.catch(() => {}).then(() => { waiting--; }); return p;
}

/* ---------------------------------------------------------------- live data */
const viewers = new Set(), ears = new Set();
const event = (name, v) => `event: ${name}\ndata: ${JSON.stringify(v)}\n\n`;
function tell(name, v) { if (!viewers.size) return; const t = event(name, v); for (const r of viewers) if (r.writableLength < 65536 || name === 'state') r.write(t); }
const state = () => ({ ...radio.state(), listening: ears.size, stations: radio.stations().length });
let stateT = 0;
radio.on('state', () => { if (!stateT) stateT = setTimeout(() => { stateT = 0; tell('state', state()); }, 30); });
let meterAt = 0;
radio.on('meter', m => { const now = Date.now(); if (now - meterAt < 150) return; meterAt = now; tell('meter', { dbm: Math.round(m.dbm * 10) / 10, snr: Math.round(m.snr * 10) / 10, sql: m.sql, ovf: m.ovf > 0.01 }); });
const BINS = 512;
radio.on('wide', m => {      // the highest of every 4 points, in steps of 2/3 dB from -160 dBm
  if (!viewers.size) return;
  const k = m.db.length / BINS, b = Buffer.alloc(BINS); for (let i = 0; i < BINS; i++) { let v = -200; for (let j = 0; j < k; j++) v = Math.max(v, m.db[i * k + j]); b[i] = Math.max(0, Math.min(255, (v + 160) * 1.5)); }
  tell('spec', { c: m.center / 1000, r: m.rate / 1000, d: b.toString('base64') });
});
radio.on('audio', b => { for (const r of ears) if (r.writableLength < AUDIO_RATE * 2) r.write(b); });      // more than a second behind: skip
setInterval(() => { for (const r of viewers) r.write(':\n\n'); }, 15000);      // notices devices that have gone

function join(set, kind, req, res, type) {
  if (set.size >= MAX_CLIENTS) { answer(res, 503, 'Too many devices.'); return false; }
  res.writeHead(200, { ...SAFE, 'Content-Type': type }); res.flushHeaders(); req.socket.setNoDelay(true); req.socket.setKeepAlive(true, 15000);
  set.add(res); radio.audience(kind, 1); radio.emit('state');
  res.on('error', () => {}); res.on('close', () => { set.delete(res); radio.audience(kind, -1); radio.emit('state'); });
  return true;
}

/* ---------------------------------------------------------------- requests */
const SAFE = { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY', 'Referrer-Policy': 'no-referrer', 'Content-Security-Policy': "default-src 'self'; img-src 'self' data:; frame-ancestors 'none'", 'X-SDR-Server': '1' };
function answer(res, code, body, head = {}) {
  const raw = Buffer.isBuffer(body), json = !raw && typeof body === 'object', b = raw ? body : Buffer.from(json ? JSON.stringify(body) : body);
  res.writeHead(code, { ...SAFE, 'Content-Type': json ? 'application/json' : 'text/plain; charset=utf-8', 'Content-Length': b.length, ...head }); res.end(b);
}
function body(req) {
  return new Promise((res, rej) => { let t = Buffer.alloc(0); req.on('data', d => { t = Buffer.concat([t, d]); if (t.length > MAX_BODY) { rej(new CommandError('Too long.')); req.destroy(); } }); req.on('end', () => res(t.toString('utf8'))); req.on('error', rej); });
}
async function handle(req, res) {
  const from = address(req), url = req.url.split('?')[0];
  if (!atHome(from)) return answer(res, 403, 'Only for devices on the home network.');
  if (!goodHost(req.headers.host)) return answer(res, 403, 'Unknown name for this computer. Use its IP address, or add the name to SDR_HOSTS.');
  if (req.method === 'GET' && FILES[url]) return answer(res, 200, FILES[url].body, { 'Content-Type': FILES[url].type });
  if (req.method === 'GET' && url === '/health') return answer(res, 200, 'ok');
  if (req.method === 'POST' && !req.headers['x-sdr-cli']) return answer(res, 403, 'Header X-SDR-CLI is missing.');      // other web sites cannot send it
  if (req.method === 'POST' && url === '/login') {
    if (waiting > 5) return answer(res, 429, { ok: false, text: 'Too many attempts. Wait a moment.' });
    const pw = await body(req); if (radio.S.password && !await checkPassword(pw)) return answer(res, 401, { ok: false, text: 'Wrong password.' });
    return answer(res, 200, { ok: true, text: '' }, radio.S.password ? { 'Set-Cookie': 'sdr=' + session() + '; HttpOnly; SameSite=Strict; Path=/; Max-Age=31536000' } : {});
  }
  if (!loggedIn(req)) return answer(res, 401, { ok: false, text: 'Password needed.' });
  if (req.method === 'GET' && url === '/events') {
    if (!join(viewers, 'viewer', req, res, 'text/event-stream')) return;
    res.write('retry: 2000\n\n' + event('state', state())); return;
  }
  if (req.method === 'GET' && url === '/audio') return void join(ears, 'audio', req, res, 'application/octet-stream');
  if (req.method === 'POST' && url === '/cmd') {
    try { return answer(res, 200, { ok: true, text: await radio.command(await body(req), from + ' ' + req.headers['x-sdr-cli']) }); }
    catch (e) { if (!(e instanceof CommandError)) console.error(e); return answer(res, 200, { ok: false, text: e instanceof CommandError ? e.message : 'Internal error: ' + e.message }); }
  }
  if (req.method === 'POST' && url === '/password') {
    if (!isLocal(from)) return answer(res, 403, { ok: false, text: 'Only on the computer itself: server-cli.sh password' });
    const pw = await body(req), salt = crypto.randomBytes(16).toString('hex');
    if (pw && pw.length < 6) return answer(res, 200, { ok: false, text: 'Use at least 6 characters.' });
    radio.S.password = pw ? salt + ':' + (await scrypt(pw, salt)).toString('hex') : ''; radio.save(true);
    for (const r of [...viewers, ...ears]) r.end();      // they have to log in again
    return answer(res, 200, { ok: true, text: pw ? 'Password set.' : 'Password removed.' });
  }
  answer(res, 404, 'Not found.');
}

const server = http.createServer((req, res) => handle(req, res).catch(e => { if (!(e instanceof CommandError)) console.error(e); if (!res.headersSent) answer(res, 400, 'Bad request.'); else res.destroy(); }));
server.requestTimeout = 30000;
server.on('error', e => { console.error(e.code === 'EADDRINUSE' ? 'Port ' + PORT + ' is in use by another program. Choose another one: server-cli.sh start --port 8090' : e.message); radio.close().then(() => process.exit(1)); });
server.listen(PORT, opt.local ? '127.0.0.1' : undefined, () => console.log('SDR server on port ' + PORT + (opt.local ? ' (this computer only)' : '')));

let ending = false;
async function end() { if (ending) return; ending = true; setTimeout(() => process.exit(0), 4000).unref(); server.close(); await radio.close(); process.exit(0); }
process.on('SIGTERM', end); process.on('SIGINT', end); process.on('SIGHUP', () => {});      // an SSH session that ends does not stop the server

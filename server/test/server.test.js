'use strict';
/* server.test.js - starts server-cli.sh run with a fake dongle and uses it like a browser and like SSH.
 *   node server/test/server.test.js       (no packages needed) */
const { spawn, execFileSync, spawnSync } = require('child_process');
const fs = require('fs'), http = require('http'), os = require('os'), path = require('path'), assert = require('assert');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sdr-test-')), PORT = 18473, cli = path.join(__dirname, '../server-cli.sh'), gone = path.join(dir, 'gone'), fakeLog = path.join(dir, 'fake.log');
fs.writeFileSync(path.join(dir, 'server-cli.conf'), 'PORT=' + PORT + '\n');
const fake = path.join(dir, 'fake-rtl-tcp.js'); fs.copyFileSync(path.join(__dirname, 'fake-rtl-tcp.js'), fake); fs.chmodSync(fake, 0o755);      // a name of its own, to find its processes
const env = { ...process.env, SDR_DATA: dir, SDR_RTL_TCP: fake, SDR_FAKE_GONE: gone, SDR_FAKE_LOG: fakeLog };
const wait = ms => new Promise(r => setTimeout(r, ms)), ok = t => console.log('ok   ' + t);
const until = async (what, fn, ms = 20000) => { const end = Date.now() + ms; for (;;) { try { if (await fn()) return; } catch (e) { /* not yet */ } if (Date.now() > end) throw new Error('timeout: ' + what); await wait(200); } };
const LAN = Object.values(os.networkInterfaces()).flat().find(i => i.family === 'IPv4' && /^(10|192\.168|172\.(1[6-9]|2\d|3[01]))\./.test(i.address));
function req(method, url, { body, headers = {}, host = '127.0.0.1' } = {}) {
  return new Promise((res, rej) => { const r = http.request({ host, port: PORT, method, path: url, headers }, a => { let t = ''; a.on('data', d => t += d); a.on('end', () => res({ code: a.statusCode, text: t, headers: a.headers })); }); r.on('error', rej); r.end(body); });
}
const cmd = async (c, o = {}) => JSON.parse((await req('POST', '/cmd', { body: c, ...o, headers: { 'X-SDR-CLI': 'test', ...o.headers } })).text);
function audio(ms) { return new Promise((res, rej) => { const l = []; const r = http.get({ host: '127.0.0.1', port: PORT, path: '/audio' }, a => { a.on('data', d => l.push(d)); a.on('error', () => {}); setTimeout(() => { r.destroy(); const b = Buffer.concat(l); res(Int16Array.from({ length: b.length >> 1 }, (_, i) => b.readInt16LE(2 * i))); }, ms); }); r.on('error', e => l.length || rej(e)); }); }
function level(x, f) { let a = 0, b = 0; x.forEach((v, i) => { a += v * Math.cos(2 * Math.PI * f * i / 32000); b += v * Math.sin(2 * Math.PI * f * i / 32000); }); return 2 * Math.hypot(a, b) / x.length; }
const tail = x => x.slice(-32000);

(async () => {
  const run = spawn(cli, ['run'], { env, detached: true, stdio: ['ignore', 'pipe', 'pipe'] }); let log = ''; run.stdout.on('data', d => log += d); run.stderr.on('data', d => log += d);
  try {
    await until('server', async () => (await req('GET', '/health')).text === 'ok');
    await until('dongle', async () => (await cmd('status')).text.includes('RTL-SDR'));
    ok('server and dongle');

    assert.equal((await cmd('100.3')).text.slice(0, 16), '100.300 MHz  WFM');
    let x = tail(await audio(3000)), n = x.length; assert(n > 31000, 'sound comes in: ' + n);
    assert(level(x, 1000) > 20 * level(x, 2000) && level(x, 1000) > 2000, 'tone of 1000 Hz: ' + level(x, 1000));
    const x4 = await audio(4000); assert(Math.abs(x4.length - 128000) < 20000, 'real time: ' + x4.length); ok('sound of 100.3 MHz');
    assert.match((await cmd('seek')).text, /^101\.500 MHz/); x = tail(await audio(3000)); assert(level(x, 2000) > 20 * level(x, 1000), 'tone of 2000 Hz'); ok('seek up to 101.5 MHz');
    assert.match((await cmd('seek down')).text, /^100\.300 MHz/); ok('seek down');

    for (const [c, re] of [['mode am', /AM {2}6 kHz/], ['width 9k', /^Width 9 kHz/], ['mode auto', /WFM/], ['step 12.5', /12\.5/], ['step auto', /auto/], ['squelch 9', /9 dB/], ['squelch off', /off/], ['gain 30', /29\.7 dB/], ['ppm 2', /2 ppm/], ['7135k', /^7135 kHz {2}LSB/], ['+', /^7135\.1 kHz/], ['0,198M', /range/],
      ['band 2m', /^2m: 145\.500 MHz {2}FM/], ['find volmet', /1 .*Volmet[\s\S]*go NUMBER/i], ['go 1', /USB/], ['145.5', /FM/], ['save Test\x1b[31m one', /number 1/], ['list', /1 +145\.500 MHz +FM +Test \[31m one/], ['recall 1', /145\.500/], ['recall 9', /1 to 1/], ['delete 1', /Deleted/], ['$(id)', /Unknown command/], ['help', /squelch/]]) assert.match((await cmd(c)).text, re, c);
    await wait(300); const sent = fs.readFileSync(fakeLog, 'latin1'); for (const s of ['4 297', '5 2', '9 2', '9 0']) assert(sent.split('\n').includes(s), 'command to the dongle: ' + s); ok('commands');

    // over SSH: one command, and the prompt
    const sh = (a, input) => spawnSync(cli, a, { env, input, encoding: 'utf8' });
    assert.match(sh(['tune', '100.3']).stdout, /^100\.300 MHz/); assert.equal(sh(['nonsense']).status, 1); assert.match(sh(['find', 'volmet']).stdout, /go NUMBER/); assert.match(sh(['go', '1']).stdout, /USB/); assert.match(sh(['status']).stdout, /running on port 18473[\s\S]*Signal/);
    const p = sh([], '101.5\nup 1\nquit\n').stdout; assert.match(p, /101\.500 MHz[\s\S]*101\.600 MHz/); ok('command line in a terminal');

    // it comes back: dongle unplugged, server killed
    fs.writeFileSync(gone, ''); await until('unplugged', async () => /no RTL-SDR dongle found/.test((await cmd('status')).text)); fs.rmSync(gone); await cmd('100.3');
    await until('plugged in again', async () => (await cmd('status')).text.includes('MS/s')); assert(level(tail(await audio(3000)), 1000) > 2000); ok('dongle unplugged and plugged in again');
    await cmd('source off'); assert.equal(spawnSync('pgrep', ['-f', fake]).status, 1, 'dongle released'); await cmd('source rtl'); ok('dongle released for other programs');
    await wait(5500);      // the settings are written after 5 seconds
    const pid = execFileSync('pgrep', ['-f', 'server.js --data ' + dir], { encoding: 'utf8' }).trim(); process.kill(+pid, 'SIGKILL');
    await until('server back', async () => (await req('GET', '/health')).text === 'ok'); await until('dongle back', async () => (await cmd('status')).text.includes('MS/s')); assert.match((await cmd('status')).text, /^100\.300 MHz/); ok('server killed: back on the same frequency');

    // who may do what
    assert.equal((await req('POST', '/cmd', { body: 'help' })).code, 403); assert.equal((await req('GET', '/', { headers: { Host: 'evil.example.com' } })).code, 403);
    assert.equal((await req('GET', '/', { headers: { Host: 'raspberrypi.local:8080' } })).code, 200); assert.equal((await req('GET', '/js/%2e%2e/%2e%2e/server/server.js')).code, 404); assert.equal((await req('GET', '/js/../../server/server.js')).code, 404); assert.equal((await req('GET', '/../server.js')).code, 404);
    const orig = fs.readFileSync(path.join(__dirname, '../../v3/index.html'), 'utf8'); assert.equal((await req('GET', '/')).text.replace('\n<script src="/panel/dongle.js"></script>', ''), orig, 'the original console'); ok('other web sites are refused');
    if (LAN) {
      const pw = b => req('POST', '/password', { body: b, headers: { 'X-SDR-CLI': 'x' } }), o = { host: LAN.address, headers: { 'X-SDR-CLI': 'x' } };
      assert.equal((await cmd('status', { host: LAN.address })).ok, true); assert.equal((await req('POST', '/password', { ...o, body: 'secret1' })).code, 403);
      assert.match((await pw('secret1')).text, /set/); assert.equal((await req('POST', '/cmd', { ...o, body: 'status' })).code, 401); for (const u of ['/audio', '/iq', '/events?panel=x', '/stations']) assert.equal((await req('GET', u, o)).code, 401, u); assert.equal((await req('GET', '/', o)).code, 302);
      assert.equal((await req('POST', '/login', { ...o, body: 'wrong' })).code, 401);
      const cookie = (await req('POST', '/login', { ...o, body: 'secret1' })).headers['set-cookie'][0].split(';')[0]; assert.equal((await req('POST', '/cmd', { host: o.host, body: 'status', headers: { ...o.headers, Cookie: cookie } })).code, 200);
      assert(!fs.readFileSync(path.join(dir, 'server-cli.json'), 'utf8').includes('secret1')); assert.equal(fs.statSync(path.join(dir, 'server-cli.json')).mode & 0o77, 0); await pw(''); ok('password');
    } else console.log('skip password: no private network address');

    process.kill(run.pid, 'SIGTERM'); await new Promise(r => run.on('close', r)); await wait(300);
    assert.equal(spawnSync('pgrep', ['-f', fake]).status, 1, 'nothing left behind'); ok('stopped cleanly');
  } catch (e) { console.error(e, '\n--- server:\n' + log); process.exitCode = 1; try { process.kill(-run.pid, 'SIGKILL'); } catch (er) { /* already gone */ } }
  finally { fs.rmSync(dir, { recursive: true, force: true }); }
})();

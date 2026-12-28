/* Test of the real SDR-Console.exe: node windows/test.mjs [path of the exe]      (on Linux with Wine: RUN=wine)
 * It uses its own folder and port, and no browser. */
import { spawn, spawnSync } from 'node:child_process';
import { copyFileSync, appendFileSync, mkdtempSync, readFileSync, existsSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const exe = resolve(process.argv[2] || fileURLToPath(new URL('dist/SDR-Console.exe', import.meta.url)));
const dir = mkdtempSync(join(tmpdir(), 'sdr exe ')), data = join(dir, 'data é'), port = 8790, base = `http://127.0.0.1:${port}/`;
const words = [`--port=${port}`, '--no-browser', '--data', data], sleep = ms => new Promise(r => setTimeout(r, ms));
const cmd = (file, extra) => process.env.RUN ? [process.env.RUN, [file, ...words, ...extra]] : [file, [...words, ...extra]];
const start = (file, ...extra) => spawn(...cmd(file, extra), { stdio: 'ignore' });
const run = (file, ...extra) => spawnSync(...cmd(file, extra), { stdio: 'ignore', timeout: 60000 }).status;
const id = async () => { try { return (await fetch(base + 'index.html', { method: 'HEAD' })).headers.get('x-sdr-console'); } catch { return null; } };
async function until(name, f) { for (let i = 0; i < 150; i++) { if (await f()) return; await sleep(200); } throw new Error('timeout: ' + name); }
let failed = 0;
const check = (name, ok, info = '') => { if (!ok) failed++; console.log(ok ? 'ok  ' : 'FAIL', name, ok ? '' : info); };
const post = async (path, header, body) => (await fetch(base + path, { method: 'POST', headers: header ? { [header]: '1' } : {}, body })).status;

try {
  check('--stop without a running console', run(exe, '--stop') === 0);
  let p = start(exe); await until('start', id); const first = await id();
  for (const [f, type] of [['', 'text/html'], ['js/app.js', 'text/javascript'], ['js/vendor/webrtlsdr.js', 'text/javascript'], ['css/ic.css', 'text/css'], ['data/library.csv', 'text/csv'], ['img/ic-r8600.webp', 'image/webp'], ['handleiding.html', 'text/html']]) {
    const r = await fetch(base + f), mine = Buffer.from(await r.arrayBuffer()), v3 = readFileSync(new URL('../v3/' + (f || 'index.html'), import.meta.url));
    check('serves /' + f, r.status === 200 && r.headers.get('content-type').startsWith(type) && r.headers.get('cache-control') === 'no-cache' && mine.equals(v3), [r.status, r.headers.get('content-type')]);
  }
  for (const [f, code] of [['.run/x', 403], ['js/', 403], ['nothing.js', 404], ['js/..%2f..%2fmain.go', 404]]) { const s = (await fetch(base + f)).status; check(`/${f} is ${code}`, s === code, s); }

  check('no stations yet', await (await fetch(base + 'stations')).text() === '[]');
  check('stations need the header', await post('stations', '', '[]') === 403);
  check('stations must be a list', await post('stations', 'X-SDR-Stations', '{"f":1}') === 400);
  check('a post that is too large', await post('stations', 'X-SDR-Stations', 'x'.repeat(1000001)) === 413);
  check('stations are stored', await post('stations', 'X-SDR-Stations', '[{"f":100600000}]') === 200);
  check('stop needs the header', await post('stop', '', '') === 403 && await id() === first);
  check('the event log starts off', await (await fetch(base + 'log')).text() === 'off\n');

  check('a second start uses the running console', run(exe, '--log') === 0 && await id() === first);
  check('and switches the event log on', await post('log', 'X-SDR-Log', 'one\x1b[2J line\n') === 200 && /log on[^]*one\[2J line\n/.test(readFileSync(join(data, 'console.log'), 'utf8')));

  const other = join(dir, 'newer version.exe'); copyFileSync(exe, other); appendFileSync(other, 'x');
  const ended = new Promise(r => p.on('exit', r)); p = start(other);
  await until('replaced', async () => { const x = await id(); return x && x !== first; });
  check('another version replaces it', await ended === 0);
  check('stations are kept', await (await fetch(base + 'stations')).text() === '[{"f":100600000}]');
  const gone = new Promise(r => p.on('exit', r));
  check('--stop', run(other, '--stop') === 0 && await gone === 0 && await id() === null);

  check('a wrong option is an error', run(exe, '--nonsense') === 1);
} catch (e) { check(e.message, false); if (existsSync(join(data, 'server.log'))) console.log(readFileSync(join(data, 'server.log'), 'utf8')); }
finally { run(exe, '--stop'); await sleep(500); try { rmSync(dir, { recursive: true, force: true }); } catch { } }
process.exit(failed ? 1 : 0);

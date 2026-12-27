/* panel.test.mjs - the original console served by the Raspberry Pi server, with a fake dongle in the Pi: connect, sound, tuning, two devices,
 * the command line, and a dongle that is unplugged.
 *   npm install --no-save playwright-core@1 && node server/test/panel.test.mjs [folder for screenshots] */
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import assert from 'node:assert';
const need = createRequire(import.meta.url); let pw; try { pw = need('playwright-core'); } catch (e) { pw = need('playwright'); }
const here = path.dirname(fileURLToPath(import.meta.url)), dir = mkdtempSync(path.join(tmpdir(), 'sdr-panel-')), gone = path.join(dir, 'gone'), PORT = 18475, shots = process.argv[2], ok = t => console.log('ok   ' + t);
const srv = spawn('node', [path.join(here, '../server.js'), '--data', dir, '--port', String(PORT)], { env: { ...process.env, SDR_RTL_TCP: path.join(here, 'fake-rtl-tcp.js'), SDR_FAKE_GONE: gone }, stdio: 'inherit' });
const cmd = async c => (await (await fetch(`http://127.0.0.1:${PORT}/cmd`, { method: 'POST', headers: { 'X-SDR-CLI': 'test' }, body: c })).json()).text;
let b; const errs = [];
try {
  for (let i = 0; ; i++) { try { await fetch(`http://127.0.0.1:${PORT}/health`); break; } catch (e) { if (i > 50) throw e; await new Promise(r => setTimeout(r, 200)); } }
  b = await pw.chromium.launch({ ...(process.env.CHROME_CHANNEL ? { channel: process.env.CHROME_CHANNEL } : {}), args: ['--host-resolver-rules=MAP raspberrypi.local 127.0.0.1', '--no-proxy-server'] });
  const open = async (o = {}) => { const c = await b.newContext({ viewport: { width: 1400, height: 950 }, ...o }), p = await c.newPage(); p.setDefaultTimeout(15000); p.on('pageerror', e => errs.push(String(e))); await p.goto(`http://raspberrypi.local:${PORT}/`); return p; };
  const at = (p, f) => p.waitForFunction(f => S.f === f && SRC === RTL, f), signal = p => p.waitForFunction(() => M.snr > 20 && Math.abs(M.at - performance.now()) < 500);
  const tone = p => p.evaluate(async () => { let k = 0; for (let n = 0; n < 40; n++) { await new Promise(r => setTimeout(r, 200)); const d = new Float32Array(A.an.frequencyBinCount); A.an.getFloatFrequencyData(d); k = 0; d.forEach((v, i) => { if (v > d[k]) k = i; }); if (n > 10 && d[k] > -60) break; } return Math.round(k * A.ctx.sampleRate / A.an.fftSize); });

  const p = await open(); assert.equal(await p.evaluate(() => isSecureContext), false); await p.waitForFunction(() => SRC === SIM); await p.click('#ccRtl'); await p.waitForFunction(() => SRC === RTL);
  await p.evaluate(() => setFreq(100300)); await signal(p); assert(Math.abs(await tone(p) - 1000) < 30, 'tone'); ok('original console over plain http: connected, sound of 100.3 MHz');
  const u0 = await p.evaluate(() => M.under); await p.waitForTimeout(6000); const m = await p.evaluate(() => ({ under: M.under, rate: Math.round(M.rateMeas), nominal: RTL.rate, dropped: M.rtlStats.dropped, audio: A.kind }));
  console.log('     ' + JSON.stringify({ ...m, before: u0 })); assert(m.under - u0 <= 1 && Math.abs(m.rate / m.nominal - 1) < 0.05, 'steady');
  await p.evaluate(() => setFreq(101500)); await signal(p); assert(Math.abs(await tone(p) - 2000) < 30, 'tone 2'); ok('tuned to 101.5 MHz');
  assert.match(await cmd('status'), /^101\.500 MHz/); ok('the server knows the station');
  if (shots) { await p.waitForTimeout(6000); await p.screenshot({ path: path.join(shots, 'panel.png') }); }

  const q = await open({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true }); await q.click('#ccRtl'); await at(q, 101500); await signal(q); await at(p, 101500); ok('second device joins on the same station');
  if (shots) await q.screenshot({ path: path.join(shots, 'panel-phone.png') });
  await q.evaluate(() => setFreq(100300)); await at(p, 100300); await signal(p); await signal(q); ok('the first device follows the second');
  await cmd('101.5'); await at(p, 101500); await at(q, 101500); await signal(p); await signal(q); await p.waitForTimeout(1000); assert.match(await cmd('status'), /^101\.500 MHz/); ok('both follow the command line');
  await p.evaluate(() => rtlSetRate(1024000)); await q.waitForFunction(() => RTL.rate === 1024000 && Math.abs(M.rateMeas / 1024000 - 1) < 0.05); ok('sample rate changed for both');

  writeFileSync(gone, ''); await p.waitForFunction(() => SRC === SIM); await q.waitForFunction(() => SRC === SIM); rmSync(gone); await p.waitForFunction(() => SRC === RTL, null, { timeout: 25000 }); await signal(p); ok('dongle unplugged and plugged in again');
  await p.evaluate(() => { memStore(); }); await p.waitForTimeout(800); assert.match(await cmd('list'), /101\.500 MHz/); ok('stored station is on the Pi'); assert.deepEqual(errs, []);
} catch (e) { console.error(e, errs); process.exitCode = 1; }
finally { if (b) await b.close(); srv.kill(); await new Promise(r => srv.on('close', r)); rmSync(dir, { recursive: true, force: true }); process.exit(); }

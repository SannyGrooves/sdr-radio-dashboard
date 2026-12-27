/* page.test.mjs - the browser page of the SDR server, with a fake dongle: commands, sound, click to tune, phone layout, reconnect.
 *   npm install --no-save playwright-core@1 && node server/test/page.test.mjs [folder for screenshots] */
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import assert from 'node:assert';
const need = createRequire(import.meta.url); let pw; try { pw = need('playwright-core'); } catch (e) { pw = need('playwright'); } const { chromium } = pw;
const here = path.dirname(fileURLToPath(import.meta.url)), dir = mkdtempSync(path.join(tmpdir(), 'sdr-page-')), PORT = 18474, shots = process.argv[2], ok = t => console.log('ok   ' + t);
const start = () => spawn('node', [path.join(here, '../server.js'), '--data', dir, '--port', String(PORT)], { env: { ...process.env, SDR_RTL_TCP: path.join(here, 'fake-rtl-tcp.js') }, stdio: 'inherit' });
let srv = start(), b2; const errs = [];
try {
  for (let i = 0; ; i++) { try { await fetch(`http://127.0.0.1:${PORT}/health`); break; } catch (e) { if (i > 50) throw e; await new Promise(r => setTimeout(r, 200)); } }
  // a name that is not localhost: the browser then treats the page as not secure, as it does with http://raspberrypi.local
  const args = { baseURL: `http://raspberrypi.local:${PORT}/` }; b2 = await chromium.launch({ ...(process.env.CHROME_CHANNEL ? { channel: process.env.CHROME_CHANNEL } : {}), args: ['--host-resolver-rules=MAP raspberrypi.local 127.0.0.1', '--no-proxy-server'] });
  const p = await b2.newPage({ ...args, viewport: { width: 1200, height: 760 }, deviceScaleFactor: shots ? 2 : 1 }); p.setDefaultTimeout(8000); p.on('pageerror', e => errs.push(String(e))); p.on('console', m => { if (m.type() === 'error' && !/Failed to load resource|ERR_/.test(m.text())) errs.push(m.text()); });
  const type = async t => { await p.fill('#in', t); await p.press('#in', 'Enter'); }, freq = (t, ms = 5000) => p.waitForFunction(t => document.querySelector('#freq').textContent === t, t, { timeout: ms });
  await p.goto('/cli'); assert.equal(await p.evaluate(() => isSecureContext), false); await p.waitForSelector('#link.ok'); ok('page over plain http');
  await type('100.3'); await freq('100.300 MHz'); await type('listen');
  await p.waitForFunction(() => SND.ready, null, { timeout: 8000 });
  const heard = await p.evaluate(async () => { const an = SND.ctx.createAnalyser(); an.fftSize = 8192; SND.node.connect(an); SND.under = 0; await new Promise(r => setTimeout(r, 5000)); const d = new Float32Array(an.frequencyBinCount); an.getFloatFrequencyData(d); let k = 0; d.forEach((v, i) => { if (v > d[k]) k = i; }); return { hz: k * SND.ctx.sampleRate / 8192, db: d[k], under: SND.under, store: SND.n / RATE }; });
  assert(Math.abs(heard.hz - 1000) < 15 && heard.db > -40, JSON.stringify(heard)); assert.equal(heard.under, 0); ok('sound without gaps: ' + JSON.stringify(heard));
  const x = await p.evaluate(() => { const r = cv.getBoundingClientRect(); return { x: r.left + X(100600) / cv.width * r.width, y: r.top + 20 }; }); await p.mouse.click(x.x, x.y); await freq('100.600 MHz'); ok('click in the spectrum tunes');
  await type('seek down'); await freq('100.300 MHz', 15000); await type('find army fm'); await p.waitForFunction(() => /go NUMBER/.test(document.querySelector('#out').textContent)); await type('nonsense'); await p.waitForSelector('#out .bad'); ok('commands'); await type('status'); await p.waitForTimeout(1200);
  if (shots) { await p.waitForTimeout(15000); await p.screenshot({ path: path.join(shots, 'cli.png') }); }
  for (const [w, h] of [[390, 844], [320, 568], [844, 390]]) {
    await p.setViewportSize({ width: w, height: h }); await p.waitForTimeout(400);
    const bad = await p.evaluate(() => { const out = []; if (document.documentElement.scrollWidth > innerWidth) out.push('page too wide'); for (const s of ['#freq', '#listen', '#in', '#vol', '#out']) { const r = document.querySelector(s).getBoundingClientRect(); if (r.left < 0 || r.right > innerWidth + 1 || r.bottom > innerHeight + 1) out.push(s); } if (document.querySelector('#out').clientHeight < 40) out.push('no room for text'); return out; });
    assert.deepEqual(bad, [], w + 'x' + h); if (shots) await p.screenshot({ path: path.join(shots, `cli-${w}.png`) });
  } ok('phone sizes');
  srv.kill('SIGKILL'); await p.waitForSelector('#link.bad'); await new Promise(r => setTimeout(r, 1500)); srv = start();
  await p.waitForSelector('#link.ok', { timeout: 20000 }); await p.evaluate(() => { SND.n = 0; SND.ready = false; }); await p.waitForFunction(() => SND.ready, null, { timeout: 10000 }); ok('connection and sound come back after a restart');
  await type('listen off'); assert.equal(await p.evaluate(() => SND.on), false); assert.deepEqual(errs, []); 
} catch (e) { console.error(e, errs); process.exitCode = 1; }
finally { if (b2) await b2.close(); srv.kill(); await new Promise(r => srv.on('close', r)); rmSync(dir, { recursive: true, force: true }); process.exit(); }

/* Smoke test of the real console in Chrome with the fake dongle (mock-usb.js), through the real local server.
 *   npm i --no-save playwright-core && node v3/test/smoke.mjs <console-url>
 * CHROME=<path> uses that browser instead of the installed Chrome. */
import { chromium } from 'playwright-core';
const url = process.argv[2] || 'http://localhost:8765/index.html', base = new URL('.', url), ci = !!process.env.GITHUB_ACTIONS;
let failed = 0;
const line = (kind, t) => console.log(ci ? `::${kind} title=${process.platform}::${t}` : t);
const check = (name, ok, info) => { if (!ok) failed++; line(ok ? 'notice' : 'error', `${ok ? 'ok  ' : 'FAIL'} ${name}  ${JSON.stringify(info)}`); };

for (const f of ['js/vendor/webrtlsdr.js', 'js/audio-worklet.js', 'js/usb-worker.js']) {
  const r = await fetch(new URL(f, base)), t = r.headers.get('content-type');
  check('server ' + f, r.ok && /^text\/javascript/.test(t) && r.headers.get('cache-control') === 'no-cache', [r.status, t]);
}
check('server refuses hidden files', (await fetch(new URL('.run/x', base))).status === 403, '');

const browser = await chromium.launch({ ...(process.env.CHROME ? { executablePath: process.env.CHROME } : { channel: 'chrome' }), args: ['--autoplay-policy=no-user-gesture-required'] });
const state = () => ({ src: SRC.kind, mode: RTL.mode, audio: A.kind, ctx: A.ctx && A.ctx.state, rate: RTL.rate, meas: Math.round(M.rateMeas), snr: Math.round(M.snr), under: M.under, fill: +M.fill.toFixed(2), dropped: M.rtlStats && M.rtlStats.dropped });
async function run(mock, fn) {
  const page = await (await browser.newContext({ viewport: { width: 1200, height: 800 } })).newPage(), errs = [];
  page.on('pageerror', e => errs.push(e.message));
  await page.goto(url + '?mock=' + mock); await page.click('#ccRtl');
  try { await page.waitForFunction(() => SRC === RTL, null, { timeout: 20000 }); await fn(page); }
  catch (e) { check(mock, false, String(e.message).slice(0, 200)); }
  check(mock + ': no page errors', !errs.length, errs);
  await page.context().close();
}
await run('rtl', async p => {
  await p.waitForTimeout(4000);
  const a = await p.evaluate(state);
  await p.evaluate(() => { window.__j = setInterval(() => { const t = performance.now(); while (performance.now() - t < 150); }, 1000); });
  await p.waitForTimeout(10000);
  const b = await p.evaluate(state);
  check('receives in the USB worker with AudioWorklet', b.src === 'rtl' && b.mode === 'worker' && b.audio === 'AudioWorklet' && b.ctx === 'running' && b.snr > 10, b);
  check('no sound gaps while the page freezes 150 ms every second (10 s)', b.under === a.under, { before: a.under, after: b.under });
});
await run('rtl,noworker', async p => { await p.waitForTimeout(3000); const s = await p.evaluate(state); check('falls back to the main thread', s.src === 'rtl' && s.mode === 'main' && s.snr > 10, s); });
await run('rtl,hang:4', async p => {
  await p.waitForFunction(() => SRC === SIM, null, { timeout: 12000 });
  await p.evaluate(() => new BroadcastChannel('mock-usb').postMessage('unhang'));
  await p.waitForFunction(() => SRC === RTL, null, { timeout: 12000 }); await p.waitForTimeout(2500);
  const s = await p.evaluate(state); check('reconnects by itself after a USB hang', s.src === 'rtl' && s.snr > 10, s);
});
await browser.close();
process.exit(failed ? 1 : 0);

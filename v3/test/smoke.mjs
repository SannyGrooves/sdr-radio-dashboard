/* Smoke test of the real console in Chrome with the fake dongle (mock-usb.js), through the real local server.
 *   npm i --no-save playwright-core && node v3/test/smoke.mjs <console-url>
 * Start the server with 'log' (start-linux.sh log): the event log is tested too.
 * CHROME=<path> uses that browser instead of the installed Chrome. */
import { chromium } from 'playwright-core';
import { readFileSync, existsSync, rmSync, writeFileSync } from 'node:fs';
import { deflateRawSync } from 'node:zlib';
const url = process.argv[2] || 'http://localhost:8765/index.html', base = new URL('.', url), ci = !!process.env.GITHUB_ACTIONS;
let failed = 0;
const line = (kind, t) => console.log(ci ? `::${kind} title=${process.platform}::${t}` : t);
const check = (name, ok, info) => { if (!ok) failed++; line(ok ? 'notice' : 'error', `${ok ? 'ok  ' : 'FAIL'} ${name}  ${JSON.stringify(info)}`); };

for (const f of ['js/vendor/webrtlsdr.js', 'js/audio-worklet.js', 'js/usb-worker.js']) {
  const r = await fetch(new URL(f, base)), t = r.headers.get('content-type');
  check('server ' + f, r.ok && /^text\/javascript/.test(t) && r.headers.get('cache-control') === 'no-cache', [r.status, t]);
}
// the stations of whoever runs this test: put aside, and back at the end
const memFile = new URL('../.run/stations.json', import.meta.url), memOld = existsSync(memFile) ? readFileSync(memFile) : null;
rmSync(memFile, { force: true });
process.on('exit', () => { if (memOld) writeFileSync(memFile, memOld); else rmSync(memFile, { force: true }); });
check('server refuses hidden files', (await fetch(new URL('.run/x', base))).status === 403, '');

const browser = await chromium.launch({ ...(process.env.CHROME ? { executablePath: process.env.CHROME } : { channel: 'chrome' }), args: ['--autoplay-policy=no-user-gesture-required'] });
const state = () => ({ src: SRC.kind, mode: RTL.mode, audio: A.kind, ctx: A.ctx && A.ctx.state, rate: RTL.rate, meas: Math.round(M.rateMeas), snr: Math.round(M.snr), under: M.under, fill: +M.fill.toFixed(2), dropped: M.rtlStats && M.rtlStats.dropped });
/* one reading can fall in a short dip of the sound buffer on a busy test machine: allow 10 s to be healthy for 1 s on end */
async function healthy(p) {
  let s, ok = 0;
  for (let i = 0; i < 50 && ok < 5; i++) { if (i) await p.waitForTimeout(200); s = await p.evaluate(state); ok = s.snr > 10 && s.fill > 0.05 ? ok + 1 : 0; }
  return { ...s, steady: ok >= 5 };
}
async function run(mock, fn) {
  const page = await (await browser.newContext({ viewport: { width: 1200, height: 800 } })).newPage(), errs = [];
  page.on('pageerror', e => errs.push(e.message));
  await page.goto(url + '?mock=' + mock); await page.click('#ccRtl');
  try { await page.waitForFunction(() => SRC === RTL, null, { timeout: 20000 }); await fn(page); }
  catch (e) { check(mock, false, String(e.message).slice(0, 200)); }
  check(mock + ': no page errors', !errs.filter(e => e !== 'smoke-fout').length, errs);      // thrown on purpose by the log test
  await page.context().close();
}
await run('rtl', async p => {
  // a gap while everything is still starting on a busy test machine says nothing about page freezes: first 5 s without one (at most 30 s)
  const settle = await p.evaluate(async () => {
    const t0 = performance.now(), gaps = []; let u = M.under, last = t0;
    while (performance.now() - last < 5000 && performance.now() - t0 < 30000) { await new Promise(r => setTimeout(r, 50)); if (M.under !== u) { u = M.under; last = performance.now(); gaps.push(Math.round(last - t0)); } }
    return { ms: Math.round(performance.now() - t0), gaps };
  });
  const a = await p.evaluate(state);
  await p.evaluate(() => {
    window.__g = []; let u = M.under, d = M.rtlStats ? M.rtlStats.dropped : 0, froze = 0; const t0 = performance.now();
    setInterval(() => { const t = froze = performance.now(); while (performance.now() - t < 150); }, 1000);
    setInterval(() => { if (M.under !== u) { u = M.under; const now = performance.now(), k = M.rtlStats.dropped; __g.push({ at: Math.round(now - t0), afterFreeze: Math.round(now - froze), dropped: k - d }); d = k; } }, 20);
  });
  await p.waitForTimeout(10000);
  const b = await p.evaluate(state), gaps = [b.under - a.under];
  // a busy test machine can interrupt the sound at any moment, a freeze that does it, does it again: another 10 s must be without a gap
  if (gaps[0]) { await p.waitForTimeout(10000); gaps.push(await p.evaluate(state).then(s => s.under - b.under)); }
  check('receives in the USB worker with AudioWorklet', b.src === 'rtl' && b.mode === 'worker' && b.audio === 'AudioWorklet' && b.ctx === 'running' && b.snr > 10, b);
  check('no sound gaps while the page freezes 150 ms every second (10 s)', gaps[0] < 3 && !gaps.at(-1), { per10s: gaps, before: a.under, settle, gaps: await p.evaluate(() => __g) });
});
await run('rtl,noworker', async p => { await p.waitForTimeout(3000); const s = await p.evaluate(state); check('falls back to the main thread', s.src === 'rtl' && s.mode === 'main' && s.snr > 10, s); });
await run('rtl,hang:4', async p => {
  await p.waitForFunction(() => SRC === SIM, null, { timeout: 12000 });
  await p.evaluate(() => new BroadcastChannel('mock-usb').postMessage('unhang'));
  await p.waitForFunction(() => SRC === RTL, null, { timeout: 12000 }); await p.waitForTimeout(2500);
  const s = await p.evaluate(state); check('reconnects by itself after a USB hang', s.src === 'rtl' && s.snr > 10, s);
});
await run('rtl,held:2', async p => { await p.waitForTimeout(2000); const s = await p.evaluate(state); check('waits for a dongle that is still held', s.src === 'rtl' && s.snr > 10, s); });
await run('rtl,wbusy', async p => { await p.waitForTimeout(2000); const s = await p.evaluate(state); check('uses the main thread if the worker cannot claim', s.src === 'rtl' && s.mode === 'main' && s.snr > 10, s); });
await run('rtl', async p => {
  await p.reload(); await p.waitForFunction(() => SRC === RTL, null, { timeout: 15000 });
  check('reconnects after a page reload', true, '');
  const q = await p.context().newPage(); await q.goto(url + '?mock=rtl');
  const bar = () => { const b = document.querySelector('#lostBar'); return b.hidden ? '' : document.querySelector('#lostRe').textContent; };
  await q.waitForFunction(bar, null, { timeout: 15000 }); await q.waitForTimeout(1000);
  const first = [await p.evaluate(state), await q.evaluate(state), await q.evaluate(bar)];
  check('a second tab leaves the dongle where it is in use', first[0].src === 'rtl' && first[0].snr > 10 && first[1].src === 'sim' && first[2] === 'Hier gebruiken', first);
  await q.click('#lostRe'); await q.waitForFunction(() => SRC === RTL, null, { timeout: 15000 });
  await q.evaluate(() => RTL.close()); await q.evaluate(() => { switchSource(SIM); const real = RTL.open.bind(RTL); RTL.open = async d => { await new Promise(r => setTimeout(r, 700)); return real(d); }; reconnectRtl(); });
  await p.waitForTimeout(400); await p.evaluate(() => reconnectRtl()); await p.waitForFunction(() => SRC === RTL, null, { timeout: 15000 }); await q.waitForFunction(() => !rtlBusy, null, { timeout: 15000 }); await p.waitForTimeout(500);
  const race = [await p.evaluate(state), await q.evaluate(state)];
  check('a tab that is still connecting also lets go when another tab takes the dongle', race[0].src === 'rtl' && race[1].src === 'sim' && await q.evaluate(bar) === 'Hier gebruiken' && !await q.evaluate(() => document.querySelector('#srcDlg').open), race.map(x => x.src));
  await q.evaluate(() => reconnectRtl()); await q.waitForFunction(() => SRC === RTL, null, { timeout: 15000 }); await q.waitForTimeout(2500);
  const [a, b] = [await p.evaluate(state), await q.evaluate(state)];
  check('a click in the second tab takes the dongle over', a.src === 'sim' && b.src === 'rtl' && b.snr > 10, { first: a.src, second: b });
  await p.close(); await q.reload(); await q.waitForFunction(() => SRC === RTL, null, { timeout: 15000 });
  await q.waitForTimeout(1500); const w = await q.evaluate(() => ({ hidden: document.querySelector('#sndBar').hidden, text: document.querySelector('#sndMsg').textContent }));
  check('says that the sound is still off after connecting by itself', !w.hidden && /klik/.test(w.text), w);
  await q.click('h1'); await q.waitForTimeout(2000); const c = await q.evaluate(state);
  check('the first click starts the sound', c.ctx === 'running' && c.fill > 0.05, c);
});
await run('rtl', async p => {
  const id = () => p.evaluate(() => { const x = soundProblem(); return x ? x.id : 'ok'; });
  const got = {}; await p.waitForTimeout(3000); got.start = await id();
  for (const [k, on, off] of [['mute', 'S.mute=true', ''], ['vol', 'S.vol=-40', ''], ['sql', 'S.sql=true;S.sqlDb=90', ''], ['range', 'window.f0=S.f;setFreq(5000)', 'setFreq(window.f0)']]) {
    await p.evaluate(on + ';pushParams()'); await p.waitForTimeout(700); got[k] = await id();
    await p.evaluate(off || `soundFix('${k}')`); await p.waitForTimeout(700); got[k + '-fixed'] = await id();
  }
  check('the sound check names each cause and fixes it', got.start === 'ok' && ['mute', 'vol', 'sql', 'range'].every(k => got[k] === k && got[k + '-fixed'] === 'ok'), got);
  await p.evaluate(() => { useSim(); audioStop(); }); await p.click('#sndBtn'); await p.click('#sndTest'); await p.waitForTimeout(400);
  const t = await p.evaluate(() => ({ tone: !!SND.tone, ctx: A.ctx.state, report: soundReport() }));
  check('test tone and report without the dongle', t.tone && t.ctx === 'running' && /bron: sim/.test(t.report), t);
});
await run('rtl', async p => {
  // like a hand on a mouse: the button stays down for several pictures, so the screen is redrawn in between
  const click = async tag => {
    const at = await p.evaluate(t => { const h = T.hits.find(x => x.tag === t), r = T.cv.getBoundingClientRect(), k = r.width / TFT_RECT.w; return { x: r.left + (h.x + h.w / 2 + OX) * k, y: r.top + (h.y + h.h / 2 + OY) * k }; }, tag);
    await p.mouse.move(at.x, at.y); await p.mouse.down(); await p.waitForTimeout(150); await p.mouse.up(); await p.waitForTimeout(100);
  };
  const mode = () => p.evaluate(() => modeText()), all = ['USB', 'LSB', 'CW', 'CW-R', 'AM', 'FM', 'WFM', 'D-STAR', 'P25', 'NXDN', 'dPMR', 'DCR'], got = [];
  await p.evaluate(() => setMode('wfm')); for (let i = 0; i < all.length; i++) { await click('mode'); got.push(await mode()); }
  check('a normal click on the mode box selects every mode', all.every(m => got.includes(m)), got);
  const tops = {}, resize = async width => {      // wait for the layout itself, a busy test machine can take a while
    await p.setViewportSize({ width, height: 800 });
    await p.waitForFunction(w => {
      const y = JSON.stringify(T.cv.getBoundingClientRect()), ok = innerWidth === w && document.body.classList.contains('compact') === (w < COMPACT_BELOW) && y === window.__y;
      window.__y = y; window.__n = ok ? (window.__n || 0) + 1 : 0; return __n >= 5;
    }, width, { polling: 100, timeout: 10000 });
  };
  for (const width of [1000, 1200, 1400, 1512, 800]) {      // warnings come and go by themselves: the screen must stay where the mouse is
    await resize(width);
    tops[width] = await p.evaluate(() => {
      const y = new Set(), top = () => y.add(Math.round(T.cv.getBoundingClientRect().top)), bars = [$('#sndBar'), $('#lostBar')], pill = $('#audioPill'), was = [bars.map(b => b.hidden), pill.textContent];
      for (const h of [true, false]) for (const t of ['geluid aan', 'verkeerde modus', 'verwerking staat stil']) { bars.forEach(b => { b.hidden = h; }); pill.textContent = t; top(); }
      bars.forEach((b, i) => { b.hidden = was[0][i]; }); pill.textContent = was[1]; return [...y];
    });
  }
  const jumps = [];      // the text of the source button changes just after connecting
  for (let width = 1000; width <= 1640; width += 20) {
    await p.setViewportSize({ width, height: 800 }); await p.waitForFunction(w => innerWidth === w, width);
    const h = await p.evaluate(() => { const s = $('#srcPill'), was = s.textContent, out = ['SIM · 2,048 MS/s', 'RTL · R820T/R820T2 · 2,048 MS/s'].map(t => { s.textContent = t; return $('header').offsetHeight; }); s.textContent = was; return out; });
    if (h[0] !== h[1]) jumps.push([width, ...h]);
  }
  check('connecting does not move the screen', !jumps.length, jumps);
  await resize(1200);
  check('a warning does not move the screen', Object.values(tops).every(y => y.length === 1), tops);
  await p.evaluate(() => { setMode('usb'); T.cv.addEventListener('pointerdown', () => { document.querySelector('header').style.marginBottom = '43px'; }, { once: true }); });
  await click('mode'); const moved = await mode(); await p.evaluate(() => { document.querySelector('header').style.marginBottom = ''; });
  check('a click still counts when a bar moves the page meanwhile', moved === 'LSB', moved);
  await p.evaluate(() => setMode('usb')); await click('soft0'); await click('soft1'); const soft = await mode(), fil = await p.evaluate(() => S.fil);
  await click('fil'); const fil2 = await p.evaluate(() => S.fil);
  await click('soft0'); await click('soft0'); await click('soft0'); await p.click('#k_menu'); await p.waitForTimeout(100); await click('mrow:3'); const sel = await p.evaluate(() => MENU.sel);
  check('soft keys, FIL and menu rows react to a normal click', soft === 'LSB' && fil2 !== fil && sel === 3, { soft, fil, fil2, sel });
});
await run('rtl', async p => {      // the main dial: exact steps with drag, mouse wheel and trackpad
  const f = () => p.evaluate(() => S.f), set = v => p.evaluate(x => setFreq(x, { force: true }), v), got = {}, want = {};
  const it = async (k, w, from, fn) => { await set(from); await fn(); got[k] = await f(); want[k] = w; };
  await p.evaluate(() => { setMode('wfm'); S.tsAuto = true; S.ts = 100; S.fine = false; });
  const { x, y, r } = await p.evaluate(() => { const b = document.querySelector('#dialMain').getBoundingClientRect(); return { x: b.x + b.width / 2, y: b.y + b.height / 2, r: b.width / 2 }; });
  const at = (deg, k) => [x + r * k * Math.cos(deg * Math.PI / 180), y + r * k * Math.sin(deg * Math.PI / 180)];
  const turn = async (deg, k = 0.8) => { await p.mouse.move(...at(-60, k)); await p.mouse.down(); for (let i = 1; i <= 41; i++) await p.mouse.move(...at(-60 + deg * i / 41, k)); await p.mouse.up(); };
  // events: [deltaX, deltaY, ms since the previous event, shift]
  const wheel = ev => p.evaluate(list => { let t = (window.__t = (window.__t || 1e6) + 5000); for (const [deltaX, deltaY, ms, shiftKey] of list) { t += ms; const e = new WheelEvent('wheel', { deltaX, deltaY, shiftKey, cancelable: true }); Object.defineProperty(e, 'timeStamp', { value: t }); document.querySelector('#dialMain').dispatchEvent(e); } }, ev);
  const n = (k, e) => Array.from({ length: k }, () => e);
  await it('drag 41 degrees = 10 steps', 101000, 100000, () => turn(41));
  await it('drag back', 99000, 100000, () => turn(-41));
  await it('jitter at the centre', 100000, 100000, async () => { await p.mouse.move(x + 2, y); await p.mouse.down(); for (const [a, b] of [[0, 2], [-2, 0], [0, -2], [2, 0]]) await p.mouse.move(x + a, y + b); await p.waitForTimeout(500); await p.mouse.up(); });
  await it('5 mouse notches', 100500, 100000, () => wheel(n(5, [0, -100, 90])));
  await it('5 slow Mac mouse notches down', 99500, 100000, () => wheel(n(5, [0, 4.0002, 120])));
  await it('trackpad 200 px', 100500, 100000, () => wheel(n(50, [0, -4, 16])));
  await it('shift + wheel up on a Mac', 101000, 100000, () => wheel([[-4.0002, 0, 0, true]]));
  await it('sideways swipe', 100000, 100000, () => wheel(n(30, [10, 0, 16])));
  await it('between two steps, up', 100100, 100060, () => wheel([[0, -100, 0]]));
  await it('between two steps, down', 100000, 100060, () => wheel([[0, 100, 0]]));
  await p.mouse.click(x, y - r * 0.5); got.fine = await p.evaluate(() => S.fine); want.fine = true;
  await it('fine drag', 100100, 100000, () => turn(41));
  await it('fine wheel', 99990, 100000, () => wheel([[0, 100, 0]]));
  await p.mouse.click(x, y - r * 0.5); got.normal = await p.evaluate(() => S.fine); want.normal = false;
  const bad = Object.keys(want).filter(k => got[k] !== want[k]);
  check('the main dial tunes in exact steps', !bad.length, bad.length ? bad.map(k => [k, got[k], want[k]]) : Object.keys(want).length + ' cases');
});
await run('rtl', async p => {
  const r = await p.evaluate(() => {
    const bad = []; let n = 0;
    PRESETS.forEach((g, i) => {
      document.querySelectorAll('#presetGroups button')[i].click();
      const b = [...document.querySelectorAll('#presetList button')]; if (b.length !== g.c.length) bad.push(g.n);
      g.c.forEach((c, k) => { b[k].click(); syncPresets(); n++; if (Math.abs(S.f - c[1]) > 0.001 || S.mode !== c[2] || !b[k].classList.contains('on') || b[k].classList.contains('na') !== c[1] < 24000) bad.push([g.n, c[0], S.f, S.mode]); });
    });
    return { groups: PRESETS.length, n, bad };
  });
  check('every preset tunes to its frequency and mode', r.n > 100 && !r.bad.length, r);
  const hint = await p.evaluate(() => { setPreset(PRESETS[2].c[0]); return document.querySelector('#toast').textContent; });
  check('a short wave preset points to direct sampling', /Direct sampling/.test(hint), hint);
  // band plan in the waterfall: click a preset name, jump to the next band, switch it off
  const segs = await p.evaluate(() => { const s = bandSegments(), at = f => s.find(x => f >= x.a && f < x.b)?.band.n; return { ok: s.every((x, i) => x.b > x.a && (!i || x.a >= s[i - 1].b)), at: [100000, 125000, 142100, 156800, 300000, 446100, 6215, 150000].map(at) }; });
  check('the band plan names each band', segs.ok && JSON.stringify(segs.at) === JSON.stringify(['FM-omroep', 'Luchtvaart', 'Militair', 'Marifoon', 'Militair', 'PMR446', 'Maritiem', null]), segs);
  const mark = async (f, pick) => {
    await p.evaluate(f => { setMode('fm'); setFreq(f, { force: true }); }, f);
    await p.waitForFunction(f => Math.abs(WS.center / 1000 - f) < 1000 && WS.hits.length > 2, f, { timeout: 8000 }); await p.waitForTimeout(400);
    await p.evaluate(() => WS.cv.scrollIntoView({ block: 'center' }));
    const at = await p.evaluate(k => { const h = WS.hits.at(k), r = WS.cv.getBoundingClientRect(); return [r.left + h[0] + h[2] / 2, r.top + h[1] + h[3] / 2]; }, pick);
    await p.mouse.click(...at); return p.evaluate(() => [S.f, S.mode]);
  };
  const m = { preset: await mark(123300, 2), next: await mark(123300, 1) };
  const off = await p.evaluate(async () => { S.marks = false; await new Promise(r => setTimeout(r, 500)); const n = WS.hits.length; S.marks = true; return n; });
  check('names in the waterfall can be clicked and switched off', m.preset[1] === 'am' && [122100, 123175, 123300, 123575].includes(m.preset[0]) && m.next[0] === 142100 && off === 0, { ...m, off });
});
const logFile = new URL('../.run/console.log', import.meta.url), flag = new URL('../.run/log-on', import.meta.url);
const post = headers => fetch(new URL('log', base), { method: 'POST', headers, body: 'smoke\x1b[31m\n' });
check('the event log is on', (await (await fetch(new URL('log', base))).text()).trim() === 'on', '');
check('the log refuses requests without its header', (await post({})).status === 403, '');
await run('rtl,stall:40', async p => {
  await p.waitForTimeout(3000);
  await p.evaluate(() => { const t = performance.now(); while (performance.now() - t < 900); });
  await p.evaluate(() => { setTimeout(() => { throw new Error('smoke-fout'); }); });
  await p.waitForTimeout(12000);
  const tab = await p.evaluate(() => LOG.tab), mine = () => readFileSync(logFile, 'utf8').split('\n').filter(l => l.includes('[' + tab + ']'));
  const t = mine().join('\n'), want = { start: /log aan;/, connected: /usb +verbonden: .*worker/, worker: /USB-worker: .*stall/, freeze: /hapert +pagina reageerde \d+ ms/, error: /fout +Error: smoke-fout/, status: /status bron rtl, .*stalls [1-9]/ };
  const missing = Object.keys(want).filter(k => !want[k].test(t));
  check('the log has the connection, USB errors, freezes, script errors and status', !missing.length, missing.length ? { missing, t: t.slice(0, 1500) } : { lines: mine().length });
  rmSync(flag); await p.waitForTimeout(6000); const n = mine().length; await p.evaluate(() => LOG.add('test', 'terwijl uit')); await p.waitForTimeout(6000);
  const off = mine().length; writeFileSync(flag, ''); await p.waitForTimeout(6000);
  check('switching the log off and on works on an open page, and nothing is lost', off === n && mine().some(l => l.includes('terwijl uit')), { n, off, after: mine().length });
  await p.reload(); await p.waitForTimeout(500); check('a reload is logged', mine().some(l => l.includes('gesloten of herladen')), '');
});
await post({ 'X-SDR-Log': '1' }); check('no control codes in the log', existsSync(logFile) && /smoke\[31m\n/.test(readFileSync(logFile, 'utf8')), '');
await run('rtl', async p => {
  await p.waitForTimeout(2500);
  await p.evaluate(() => DSP.w.terminate()); await p.waitForTimeout(2600);
  const during = await p.evaluate(() => soundProblem()?.id);
  await p.waitForTimeout(6500); const s = await healthy(p), id = await p.evaluate(() => soundProblem()?.id || 'ok');
  check('restarts signal processing that stopped, sound comes back', during === 'dsp' && id === 'ok' && s.src === 'rtl' && s.snr > 10 && s.steady && s.rate === 2048000, { during, id, ...s });
  await p.evaluate(() => { setMode('am'); }); await p.waitForTimeout(600); const m = await p.evaluate(() => soundProblem()?.id);
  await p.evaluate(() => soundFix('mode')); await p.waitForTimeout(600);
  check('points out AM on the FM broadcast band', m === 'mode' && await p.evaluate(() => S.mode === 'wfm' && !soundProblem()), m);
});
await run('rtl', async p => {      // like turning the filter control: every width and mode, sound must stay
  await p.waitForTimeout(2000); const bad = [], once = [];
  const heard = () => p.evaluate(() => { A.an.getFloatTimeDomainData(A.tbuf); let s = 0; for (const v of A.tbuf) s += Math.abs(v); return { s, hi: S.hi, under: M.under, fill: +M.fill.toFixed(2), meas: Math.round(M.rateMeas) }; });
  const turn = async fac => { await p.evaluate(f => setFilterScale(f), fac); await p.waitForTimeout(450); return heard(); };
  all: for (const mode of ['wfm', 'fm', 'am', 'usb', 'cw', 'wfm']) {
    await p.evaluate(m => setMode(m), mode); const steps = [];
    for (const fac of [0.3, 1.5, 1.5, 1.5, 1.5, 1.5, 0.5, 0.5]) {
      steps.push({ from: await p.evaluate(() => passband()), fac });
      const r = await turn(fac); if (r.s > 0.01) continue;
      // a busy test machine can interrupt the sound at any moment, a fault does it again: repeat this step and the one before, twice
      once.push([mode, r]);
      for (let k = 0; k < 2; k++) {
        await p.waitForTimeout(1500); let ok = (await heard()).s > 0.01;      // the sound must come back by itself
        await p.evaluate(b => { Object.assign(S, b); pushParams(); }, steps.at(-2)?.from || steps[0].from); await p.waitForTimeout(1000);
        for (const x of steps.slice(-2)) ok = (await turn(x.fac)).s > 0.01 && ok;
        if (!ok) { bad.push([mode, r]); break all; }
      }
    }
  }
  check('sound stays on at every filter width and mode', !bad.length && once.length < 5, { bad, once });
});
await run('rtl', async p => {      // automatic filter width: from the menu and while scanning
  await p.waitForTimeout(1500); const got = {};
  const quick = async () => {
    await p.click('#k_quick'); await p.waitForTimeout(150);
    const at = await p.evaluate(() => { const h = T.hits.find(x => x.tag === 'mrow:1'), r = T.cv.getBoundingClientRect(), k = r.width / TFT_RECT.w; return { x: r.left + (h.x + h.w / 2 + OX) * k, y: r.top + (h.y + h.h / 2 + OY) * k }; });
    await p.mouse.click(at.x, at.y); await p.waitForFunction(() => !AF.req, null, { timeout: 6000 }); await p.click('#k_quick');
  };
  for (const [k, f, m] of [['wfm', 100000, 'wfm'], ['am', 125000, 'am'], ['fm', 145500, 'fm'], ['empty', 101000, 'wfm']]) {
    await p.evaluate(([f, m]) => { setMode(m); setFreq(f, { force: true }); }, [f, m]); await p.waitForTimeout(700); await quick(); got[k] = await p.evaluate(() => S.hi);
  }
  check('the menu button fits the filter to the signal', got.wfm >= 65000 && got.wfm <= 80000 && got.am === 2000 && got.fm >= 4000 && got.fm <= 6500 && got.empty === 90000, got);
  await p.evaluate(() => { setMode('wfm'); setFreq(99500, { force: true }); }); await p.waitForTimeout(500); await p.click('#k_scan');
  await p.waitForFunction(() => SCN.fitted, null, { timeout: 12000 }); await p.waitForTimeout(1000);
  const s = await p.evaluate(() => { A.an.getFloatTimeDomainData(A.tbuf); let a = 0; for (const v of A.tbuf) a += Math.abs(v); return { f: S.f, hi: S.hi, scan: S.scan, sound: a > 0.01 }; });
  check('SCAN stops on the station and fits the filter to it', s.f === 100000 && s.hi >= 65000 && s.hi <= 80000 && s.scan === 1 && s.sound, s);
  await p.evaluate(() => { window.busyNow = () => false; }); await p.waitForFunction(() => S.f !== 100000, null, { timeout: 6000 });
  const n = await p.evaluate(() => S.hi); check('SCAN searches on with the width from before', n === 90000, n);
});
await run('rtl', async p => {      // every press of SCAN goes to the next signal
  await p.waitForTimeout(1500); await p.evaluate(() => { setMode('wfm'); setFreq(99500, { force: true }); }); await p.waitForTimeout(500);
  const next = async () => { await p.click('#k_scan'); await p.waitForFunction(() => SCN.fitted && !SCN.go, null, { timeout: 12000 }); await p.waitForTimeout(300); return p.evaluate(() => [S.f, S.hi]); };
  const a = await next(), b = await next();
  check('SCAN again goes to the next signal and fits the filter', a[0] === 100000 && b[0] === 100300 && a[1] > b[1] && b[1] >= 60000, { a, b });
  await p.click('#k_scan'); await p.waitForTimeout(3000); const s1 = await p.evaluate(() => [S.scan, S.f > 100300]);
  await p.click('#k_scan'); const s2 = await p.evaluate(() => S.scan);
  check('SCAN while searching stops', s1[0] === 1 && s1[1] && s2 === 0, { s1, s2 });
  await p.evaluate(() => setFreq(99900, { force: true })); await next(); await p.click('#k_exit'); const e = await p.evaluate(() => [S.scan, S.f]);
  check('EXIT stops the scan on the signal', e[0] === 0 && e[1] === 100000, e);
  await p.evaluate(() => setFreq(99900, { force: true })); await next(); await p.keyboard.press('m'); await p.keyboard.press('Escape'); const esc = await p.evaluate(() => [S.scan, S.f]);
  check('Esc stops the scan, like EXIT', esc[0] === 0 && esc[1] === 100000, esc);
  const bar = await p.evaluate(() => {      // the texts in the top bar of the enlarged scope, with every tag on
    const real = tx, clock = clockText, seen = [], keep = { ...S }; window.clockText = () => '20:00';      // a wide time, so the result does not depend on the hour
    window.tx = (g, s, x, y, size, col, al, w) => { real(g, s, x, y, size, col, al, w); if (y <= 21) { const n = g.measureText(s).width; seen.push([s, al === 'center' ? x - n / 2 : al === 'right' ? x - n : x, n]); } };
    Object.assign(S, { expand: true, f: 1296500, fine: true, nr: true, notch: true, sql: true }); M.buf = true; drawTft(T.spec); window.tx = real; window.clockText = clock; Object.assign(S, keep); M.buf = false;
    seen.sort((a, b) => a[1] - b[1]); return { texts: seen.map(a => a[0]), overlap: seen.filter((a, i) => i && a[1] < seen[i - 1][1] + seen[i - 1][2]).map(a => a[0]) };
  });
  check('nothing overlaps in the top bar of the enlarged scope', !bar.overlap.length && bar.texts.includes('1296.500.000') && bar.texts.includes('BUF'), bar);
  await p.evaluate(() => { S.mems = [100000, 100300].map(f => Object.assign(snapshot(), { f })); });
  await p.hover('#k_scan'); await p.mouse.down(); await p.waitForTimeout(900); await p.mouse.up(); const m = await p.evaluate(() => S.scan);
  check('holding SCAN starts the memory scan', m === 2, m);
});
await run('rtl', async p => {      // SCAN picks the modulation that is usual on the frequency
  await p.waitForTimeout(1500); const got = {};
  for (const [k, f, from, on] of [['broadcast', 99700, 'am', 1], ['airband', 124980, 'wfm', 1], ['ham', 145450, 'usb', 1], ['off', 145450, 'am', 0]]) {
    await p.evaluate(([f, m, on]) => { S.scan = 0; S.scanMode = !!on; setMode(m); setFreq(f, { force: true }); }, [f, from, on]); await p.waitForTimeout(500); await p.click('#k_scan');
    if (on) await p.waitForFunction(() => SCN.fitted && !SCN.go, null, { timeout: 12000 }); else await p.waitForTimeout(600);
    got[k] = await p.evaluate(on => on ? [S.f, S.mode] : S.mode, on);
  }
  check('SCAN sets the usual modulation, and leaves it alone when switched off', JSON.stringify(got) === '{"broadcast":[100000,"wfm"],"airband":[125000,"am"],"ham":[145500,"fm"],"off":"am"}', got);
  const m = await p.evaluate(() => [77.5, 198, 1008, 3550, 3573, 3700, 7020, 7135, 8992, 10120, 14020, 14200, 27185, 28500, 29600, 60000, 100000, 125000, 141925, 144050, 144300, 145500, 156800, 243000, 371525, 432200, 446006.25].map(autoMode));
  check('the usual modulation per frequency', m.join() === 'cw,am,am,cw,usb,lsb,cw,lsb,usb,cw,cw,usb,fm,usb,fm,fm,wfm,am,am,cw,usb,fm,fm,am,am,usb,fm', m);
});
await run('rtl', async p => {      // autoscan: finds, stores and goes on by itself
  await p.waitForTimeout(1500); const got = {}, mems = () => p.evaluate(() => S.scans.map(m => m.f + ' ' + m.mode).sort().join());
  const part = (f, lo, hi) => p.evaluate(([f, lo, hi]) => { setFreq(f, { force: true, scan: true }); SCN.lo = lo; SCN.hi = hi; }, [f, lo, hi]);      // a small piece of the band, to save time
  const until = (fn, arg) => p.waitForFunction(fn, arg, { timeout: 40000 });
  await p.evaluate(() => { setMode('wfm'); setFreq(99500, { force: true }); }); await p.waitForTimeout(500);
  await p.click('#autoBtn'); await part(99500, 99500, 100800); await until(() => AS.n === 2);
  await p.evaluate(() => { window.__r = 0; const f = setFreq; window.setFreq = (x, o) => { if (x === SCN.lo) __r++; return f(x, o); }; }); await until(() => __r >= 2); got.twice = await mems();
  await p.evaluate(() => RTL.lost('fail')); await until(() => /wacht op de RTL-SDR/.test(document.querySelector('#autoMsg').textContent)); await until(() => SRC === RTL && !AS.wait); got.lost = await mems();      // the simulation is on for a moment
  await p.evaluate(() => { window.requestAnimationFrame = () => 0; }); await part(124970, 124950, 125050); await until(() => AS.n === 3); got.hidden = await mems();      // page hidden: no frames
  await p.click('#autoStop'); await p.waitForTimeout(500); got.end = await p.evaluate(() => [AS.on, S.scan, document.querySelector('#autoMsg').textContent.replace(/na \d+ min/, 'na x')]);
  got.file = JSON.parse(readFileSync(memFile, 'utf8')).map(m => m.f + ' ' + m.mode).sort().join();
  // beside a strong station a faint line next to the tuned frequency is not the carrier
  got.beside = await p.evaluate(async () => { const l = []; for (const f of [124994, 124996, 125004]) l.push(await new Promise(r => { const id = -f, h = e => { if (e.data.type === 'fit' && e.data.id === id) { DSP.w.removeEventListener('message', h); r(Math.round((f * 1000 + e.data.mid) / 500) / 2); } }; DSP.w.addEventListener('message', h); DSP.postMessage({ type: 'fit', id, kind: 'am', f: f * 1000, side: 0 }); })); return l; });
  // in the waterfall: green for found stations, also after a reload; white for presets and stations stored by hand
  await p.reload(); await p.waitForTimeout(1500); got.green = await p.evaluate(() => { S.mems.push(Object.assign(snapshot(), { f: 100500 })); return markPoints(99000, 101000).filter(m => m.auto).map(m => m.t).join(' '); });
  got.preset = await p.evaluate(() => { const c = presetPoints().find(x => x.f > 118000); S.scans.push(Object.assign(snapshot(), { f: c.f, mode: 'am', auto: 1 })); const l = markPoints(c.f - 1, c.f + 1); l.find(m => m.auto).go(); return [l.filter(m => m.f === c.f).length, l[0].auto, l[0].t === c.t, S.f === c.f, S.memMode]; });
  await p.evaluate(() => { S.mems = []; localStorage.clear(); S.scans = []; S.memSave = false; }); rmSync(memFile, { force: true });
  const two = '100000 wfm,100300 wfm', all = two + ',125000 am', want = { twice: two, lost: two, hidden: all, end: [false, 0, 'Autoscan gestopt na x: 3 nieuwe zenders bewaard in scanned signals'], file: all, beside: [125000, 125000, 125000], green: '100 100,3', preset: [1, true, true, true, false] };
  check('autoscan stores every station once, also without the page in sight, and never those of the simulation', Object.keys(want).every(k => JSON.stringify(got[k]) === JSON.stringify(want[k])), got);
});
await run('rtl', async p => {      // autoscan over all bands, and the ways to stop it
  await p.waitForTimeout(1500); const got = {};
  await p.evaluate(() => { S.autoAll = true; setMode('wfm'); setFreq(107900, { force: true }); }); await p.waitForTimeout(500); await p.keyboard.press('A');
  await p.waitForFunction(() => S.f >= 118000 && S.f < 119000, null, { timeout: 15000 }); got.next = await p.evaluate(() => [S.mode, SCN.lo, SCN.hi]);
  await p.click('#k_exit'); await p.waitForTimeout(300); got.exit = await p.evaluate(() => [AS.on, S.scan, S.scans.length]);
  got.bands = await p.evaluate(() => { const l = autoBands().map(b => b.n); return [l[0], l.at(-1), l.includes('DAB')]; });
  await p.evaluate(() => useSim(true)); await p.click('#autoBtn'); got.sim = await p.evaluate(() => [AS.on, document.querySelector('#srcDlg').open]);
  check('autoscan goes through all bands, stops with EXIT and needs the dongle', JSON.stringify(got) === '{"next":["am",118000,137000],"exit":[false,0,0],"bands":["12m","23cm",false],"sim":[false,true]}', got);
});
await run('rtl', async p => {      // antenna detector: small parts of the spectrum, the whole of it takes too long here
  await p.waitForTimeout(1500); const got = {}, parts = [[96e6, 104e6], [124e6, 127e6], [144e6, 147e6], [600e6, 604e6]];
  await p.click('#antBtn'); got.open = await p.evaluate(() => [$('#antDlg').open, /24 tot 1766 MHz/.test($('#antWhat').textContent)]);
  await p.evaluate(l => { window.__ant = antStart(l); }, parts); await p.waitForTimeout(1500);
  for (const k of ['Escape', 'k', 'p']) await p.keyboard.press(k);      // nothing may work while it scans
  got.locked = await p.evaluate(() => [ANT.on, $('#antDlg').open, S.f]);
  await p.evaluate(() => window.__ant); await p.waitForTimeout(500);
  got.found = await p.evaluate(() => ANTUI.cur.hits.map(h => h.f + ' ' + h.mode).join()); got.range = await p.textContent('#antRange');
  got.back = await p.evaluate(() => [$('#antDlg').open, ANT.on, S.f, S.mode, RTL.gain, RTL.inflight, S.power]);
  await p.locator('#antTable tbody input').first().fill('Radio Test'); await p.waitForTimeout(1000);
  const dl = p.waitForEvent('download'); await p.click('#antCsv'); const csv = readFileSync(await (await dl).path(), 'utf8').trim().split('\r\n');
  got.csv = [csv[0].replace('\ufeff', ''), csv.length, csv.slice(1).every(l => /^\d+,\d{3,6};(WFM|FM|AM);\d+,\d;-\d+,\d$/.test(l))];
  await p.evaluate(() => { antOpen(); antStart([[96e6, 140e6]]); }); await p.waitForTimeout(1500); await p.click('#antStop'); await p.waitForFunction(() => !ANT.on, null, { timeout: 8000 }); got.cancel = await p.textContent('#antRange');
  await p.reload(); await p.waitForTimeout(1500); got.kept = await p.evaluate(() => $('#antRange').textContent);
  const range = 'antennes range detected: “100,000 t/m 100,300 + 125,000 t/m 145,500 MHz”', want = { open: [true, true], locked: [true, true, 100000], found: '100000 wfm,100300 wfm,125000 am,145500 fm', range, back: [false, false, 100000, 'wfm', null, 8, true],
    csv: ['freq;modulation type;signal noise ratio;signal strength dB', 5, true], cancel: range, kept: range };
  check('antenna detector finds the signals, locks the radio, exports CSV, can be cancelled and is kept', Object.keys(want).every(k => JSON.stringify(got[k]) === JSON.stringify(want[k])), got);
});
await run('rtl', async p => {      // antenna detector: no limit to the number of signals (calculated spectrum)
  const got = await p.evaluate(async () => {
    const rate = RTL.rate, N = sdrBins(rate), at = []; for (let f = 24025; f < 1766000; f += f >= 87500 && f < 108000 ? 100 : 25) at.push(f);
    window.antLook = async c => { const q = new Float32Array(N).fill(1e-7); for (const f of at) { const k = Math.round((f * 1000 - c) / rate * N + N / 2); if (k >= 0 && k < N) q[k] = 2e-3; } return { p: q, rate, ovf: 0 }; };
    await antStart(); return [at.length, ANTUI.cur.hits.length, antCsv(ANTUI.cur.hits).trim().split('\r\n').length - 1, $$('#antTable tbody tr').length < 100];
  });
  check('antenna detector has no limit to the number of signals', got[0] > 69000 && got[1] === got[0] && got[2] === got[0] && got[3], got);
});
await run('rtl', async p => {      // connected while the frequency was outside the tuner range
  await p.evaluate(() => { useSim(); setFreq(7100, { force: true }); }); await p.waitForTimeout(600);
  await p.evaluate(() => cardOpen()); await p.click('#ccRtl'); await p.waitForFunction(() => SRC === RTL, null, { timeout: 15000 }); await p.waitForTimeout(500);
  await p.evaluate(() => { setMode('am'); setFreq(125000, { force: true }); }); await p.waitForTimeout(1500);
  const s = await p.evaluate(state); check('tunes after connecting outside the tuner range', s.src === 'rtl' && s.snr > 10, s);
});
{ // a tab opened in the background: no pictures are drawn, and it does not touch the dongle until it is looked at
  const ctx = await browser.newContext(), p = await ctx.newPage(), errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.goto(url + '?mock=rtl'); await p.click('#ccRtl'); await p.waitForFunction(() => SRC === RTL, null, { timeout: 20000 });
  await p.evaluate(() => { S.mute = true; pushParams(); }); await p.waitForTimeout(900);
  await p.waitForTimeout(700); const shown = await p.evaluate(() => !document.querySelector('#sndBar').hidden && document.querySelector('#sndBarFix').textContent);
  await p.evaluate(() => { saveNow(); const o = JSON.parse(localStorage.getItem(STORE_KEY)); o.mute = true; localStorage.setItem(STORE_KEY, JSON.stringify(o)); window.saveNow = () => true; });      // also as stored by an older version
  await ctx.addInitScript(() => { window.__hid = true; Object.defineProperty(document, 'hidden', { configurable: true, get: () => window.__hid }); const raf = window.requestAnimationFrame.bind(window); let wait = []; window.requestAnimationFrame = f => window.__hid ? wait.push(f) : raf(f); window.__show = () => { window.__hid = false; wait.forEach(f => raf(f)); wait = []; document.dispatchEvent(new Event('visibilitychange')); }; });
  await p.reload(); await p.waitForTimeout(3000);
  const h = await p.evaluate(() => ({ src: SRC.kind, mute: S.mute })); await p.evaluate(() => __show()); await p.waitForFunction(() => SRC === RTL, null, { timeout: 15000 });
  check('a background tab waits with the dongle, draws without errors, and a mute ends with the page', h.src === 'sim' && !h.mute && shown === 'Dempen uitzetten' && !errs.length, { h, shown, errs: errs.slice(0, 2) });
  // a dongle that drops off USB for a moment comes back by itself, also while the page is in the background and when the first tries fail
  await p.evaluate(() => { window.__hid = true; const real = RTL.open.bind(RTL); window.__n = 0; RTL.open = d => { if (++window.__n <= 2) { RTL.state = 'idle'; return Promise.reject(Object.assign(new Error('Unable to claim interface'), { name: 'NetworkError' })); } return real(d); }; RTL.lost('unplug'); });
  await p.waitForFunction(() => SRC === SIM, null, { timeout: 5000, polling: 200 });
  await p.evaluate(async () => { const d = (await navigator.usb.getDevices())[0], e = new Event('connect'); Object.defineProperty(e, 'device', { value: d }); navigator.usb.dispatchEvent(e); });
  const back = await p.waitForFunction(() => SRC === RTL, null, { timeout: 15000, polling: 200 }).then(() => true, () => false);
  check('comes back after a short USB disconnect, also in the background', back, await p.evaluate(() => ({ tries: __n, card: document.querySelector('#srcDlg').open }))); await ctx.close();
}
{ // signal processing must start every time: on Apple silicon it hung in about half of the page loads
  const page = await (await browser.newContext()).newPage(), bad = [];
  for (let i = 0; i < 16; i++) {
    await page.goto(url); await page.waitForTimeout(2500);
    const r = await page.evaluate(() => ({ pong: Math.round(performance.now() - DSP.pong), meter: Math.round(performance.now() - M.at), restarts: DSP.restarts }));
    if (r.pong > 1500 || r.meter > 1000 || r.restarts) bad.push([i, r]);
  }
  check('signal processing keeps running in 16 of 16 page loads', !bad.length, bad); await page.context().close();
}
{ // the worker file cannot be loaded at first (server restarting)
  const page = await (await browser.newContext()).newPage(); let n = 0;
  await page.route('**/dsp-worker.js', r => ++n <= 2 ? r.abort() : r.continue());
  await page.goto(url + '?mock=rtl'); await page.click('#ccRtl'); await page.waitForFunction(() => SRC === RTL, null, { timeout: 20000 }); await page.waitForTimeout(8000);
  const s = await healthy(page); check('recovers when signal processing could not start', s.steady, { ...s, loads: n }); await page.context().close();
}
{ // SAVE LOCAL: stored stations survive a reload, and another browser or address (a new context has empty browser storage)
  const status = async (headers, body) => (await fetch(new URL('stations', base), { method: 'POST', headers, body })).status, S1 = { 'X-SDR-Stations': '1' };
  const refused = [await status({}, '[]'), await status(S1, 'x'), await status(S1, '[' + ' '.repeat(1000001) + ']')];
  check('server refuses stations from other sites, damaged or too large', refused.join() === '403,400,413' && !existsSync(memFile), refused);
  const open = async ctx => { const p = await ctx.newPage(); await p.goto(url); await p.waitForTimeout(700); return p; };
  const mems = p => p.evaluate(() => S.mems.map(m => m.f)), store = (p, f) => p.evaluate(async f => { setFreq(f, { force: true }); memStore(); await memSync(); }, f);
  const c1 = await browser.newContext(), a = await open(c1), got = {};
  got.item = await a.evaluate(() => menuItems('menu').find(i => i.n === 'Zenders bewaren').get());
  await store(a, 100000); const b = await open(c1); await store(b, 100300); await store(a, 125000);      // two tabs: neither may erase the other's stations
  await a.close(); await b.close(); const c = await open(c1); got.reload = await mems(c);
  await c.evaluate(() => memSetSave(false)); await store(c, 7100); got.off = await mems(c); await c.close();
  const d = await open(c1); got.afterOff = await mems(d); got.onAgain = await d.evaluate(() => S.memSave); await c1.close();
  const c2 = await browser.newContext(), e = await open(c2); got.otherBrowser = await mems(e);
  await e.route('**/stations', r => r.abort()); await store(e, 145500); await e.unroute('**/stations'); await e.reload(); await e.waitForTimeout(700); await c2.close();      // server stopped
  got.file = JSON.parse(readFileSync(memFile, 'utf8')).map(m => m.f); for (const k in got) if (Array.isArray(got[k])) got[k] = got[k].sort((x, y) => x - y).join();
  const three = '100000,100300,125000';
  check('stations are stored by themselves and come back', got.item === 'SAVE LOCAL · 0' && got.reload === three && got.otherBrowser === three && got.file === three + ',145500', got);
  check('SAVE LOCAL off keeps what was stored, and is on again at the next start', got.off === '7100,' + three && got.afterOff === three && got.onAgain, got);
}
{ // 'scanned signals': apart from the memories, also when an earlier version stored them there
  const ctx = await browser.newContext({ viewport: { width: 1200, height: 800 } }), p = await ctx.newPage(), errs = [], got = {}; p.on('pageerror', e => errs.push(e.message));
  const st = (f, mode, hi, auto) => ({ f, mode, dv: 'dstar', fil: 1, lo: 50, hi, cwW: 500, shift: 0, ...(auto ? { auto: 1 } : {}) }), old = [st(98700, 'wfm', 71000, 1), st(7100, 'am', 3000), st(122100, 'am', 2300, 1)];
  rmSync(memFile, { force: true }); await ctx.addInitScript(o => { if (!localStorage.getItem('ic-r8600-sdr-console-v3')) localStorage.setItem('ic-r8600-sdr-console-v3', JSON.stringify({ mems: o, memIdx: 1 })); }, old);
  const lists = () => p.evaluate(() => [S.mems.map(m => m.f).join(), S.scans.map(m => m.f).join(), S.memIdx]), sel = async n => { await p.waitForFunction(n => PB.count === n && PB.rows.filter(r => r.r).length === n, n, { timeout: 10000 }).catch(() => {}); return p.evaluate(() => [PB.count, PB.rows.filter(r => r.r).map(r => r.r.n).join()]); };
  await p.goto(url); await p.click('#ccSim'); await p.waitForFunction(() => PB.info && PB.info.scans === 2, null, { timeout: 25000 }); got.moved = await lists();
  got.option = await p.evaluate(() => [...document.querySelector('#pbSrc').options].map(o => o.text)[1]); await p.selectOption('#pbSrc', 'scan'); got.browser = await sel(2);
  await p.click('.pbrow:not([hidden])'); await p.waitForTimeout(300); got.tuned = await p.evaluate(() => [S.f, S.mode, S.hi]);
  await p.evaluate(() => { memStore(); S.scans.push(Object.assign(snapshot(), { f: 99100, auto: 1 })); scansChanged(); return memSaveAll(); }); await p.waitForFunction(() => PB.info.scans === 3, null, { timeout: 10000 }); got.more = await sel(3);
  await p.click('#scanGroup'); got.chips = await p.evaluate(() => [...document.querySelector('#presetList').children].map(b => b.textContent).join()); await p.click('#presetList button:nth-child(2)'); got.chip = await p.evaluate(() => [S.f, S.hi]);
  await p.reload(); await p.waitForTimeout(1000); got.reload = await lists(); got.file = JSON.parse(readFileSync(memFile, 'utf8')).length; rmSync(memFile, { force: true });
  const name = await p.evaluate(() => presetPoints().find(x => x.f === 122100).t);
  const want = { moved: ['7100', '98700,122100', 0], option: 'scanned signals (2)', browser: [2, '98,7,' + name], tuned: [98700, 'wfm', 71000], more: [3, '98,7,99,1,' + name], chips: '98,7,99,1,' + name, chip: [99100, 71000], reload: ['7100,98700', '98700,122100,99100', 1], file: 5 };
  const bad = Object.keys(want).filter(k => JSON.stringify(got[k]) !== JSON.stringify(want[k])).map(k => [k, got[k], want[k]]);
  check("'scanned signals' is a group of its own, apart from the memories", !bad.length && !errs.length, bad.length || errs.length ? { bad, errs } : got); await ctx.close();
}
{ // the library that comes with the console
  const ctx = await browser.newContext({ viewport: { width: 1200, height: 800 } }), p = await ctx.newPage(), errs = [], got = {}; p.on('pageerror', e => errs.push(e.message));
  await p.goto(url); await p.click('#ccSim'); await p.waitForFunction(() => PB.count > 0, null, { timeout: 25000 });
  got.lib = await p.evaluate(() => PB.info.lib); await p.selectOption('#pbSrc', 'lib'); await p.waitForTimeout(500); got.same = await p.evaluate(() => PB.count === PB.info.lib);
  const find = async t => { await p.fill('#pbQ', t); await p.waitForTimeout(700); return p.evaluate(() => [PB.count, PB.rows.filter(r => r.r).map(r => r.r.n)[0]]); };
  got.navy = await find('PFC navy'); await p.click('.pbrow:not([hidden])'); await p.waitForTimeout(300); got.tuned = await p.evaluate(() => [S.f, S.mode]);
  got.air = await find('EHLW tower'); await p.click('.pbrow:not([hidden])'); await p.waitForTimeout(300); got.tower = await p.evaluate(() => [S.f, S.mode]);
  got.mil = (await find('militair netherlands'))[0];
  check('the built-in library can be searched and tuned', got.lib > 10000 && got.same && got.navy[1] === 'PFC Navy Den Helder' && String(got.tuned) === '2753,usb' && got.air[1] === 'Leeuwarden Tower' && String(got.tower) === '120700,am' && got.mil > 20 && !errs.length, { ...got, errs }); await ctx.close();
}
{ // the preset browser: a list as large as the ILGRadio database (made-up stations), as CSV and as dBASE in a zip
  const cols = [['FREQ', 8], ['STATION', 30], ['UTC', 9], ['DAYS', 7], ['LANGUAGE', 20], ['LOCATION', 26], ['MOD', 3], ['COUNTRY', 18], ['STATUS', 1], ['G00', 2], ['G01', 2], ['G02', 2]], N = 87000;
  const rows = Array.from({ length: N }, (_, i) => [(300 + (i % 5900) * 5).toFixed(2), 'Test ' + i, '0000-2400', '1234567', i % 2 ? 'Dutch' : 'English', 'Plaats ' + i % 300, 'AM', 'Land ' + i % 190, 'C', '##', '##', '##']);
  rows[0] = ['9651.00', 'Zürich "Een"; test', '0000-2400', '1234567', 'German', 'Plaats', 'USB', 'Land 1', 'C', '##', '##', '##']; rows[1] = ['9652.00', 'Zürich dicht', '0000-2400', '1234567', 'German', 'Plaats', 'AM', 'Land 1', 'I', '##', '##', '##'];
  // the CSV as ILGRadio makes it: column names spread over the first rows, rows of ### in between, one letter for the mode
  const h1 = ['FREQkhz', '##December 23rd 2022 #########', 'TIMES:UTC', '1=Sun  ', 'LANGUAGE   ', 'LOCATION OF TRANSMITTER  ', 'M', 'COUNTRY OF TRANSM.', 'S', ' Start', ' Stop '];
  const h2 = ['300.0', '##STATION NAME/IDENTIFICATION#', '#TIME:UTC', '#DAYS##', '##LANGUAGE########', '##LOCATION OF TRANSMITTER', 'O', '##COUNTRY#########', '#', '#FDATE', '#TDATE'], fill = ['300.0', ...Array(10).fill('######')];
  const body = rows.map(r => [...r.slice(0, 9).map((v, i) => i === 6 ? v[0] : v), '', '']); body.splice(500, 0, fill);
  const csv = Buffer.from([h1, fill, h2, ...body].map(r => r.map(v => /[";]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v).join(';')).join('\r\n'), 'latin1');
  const h = Buffer.alloc(32 + 32 * cols.length + 1), rl = 1 + cols.reduce((a, c) => a + c[1], 0); h[0] = 3; h.writeUInt32LE(N, 4); h.writeUInt16LE(h.length, 8); h.writeUInt16LE(rl, 10); h[29] = 3; h[h.length - 1] = 13;
  cols.forEach(([n, w], i) => { h.write(n + '\0', 32 + 32 * i, 'latin1'); h.write('C', 43 + 32 * i); h[48 + 32 * i] = w; });
  const dbf = Buffer.concat([h, Buffer.from(rows.map(r => ' ' + r.map((v, i) => v.padEnd(cols[i][1])).join('')).join(''), 'latin1')]), z = deflateRawSync(dbf), name = Buffer.from('ilgadata.dbf');
  const loc = Buffer.alloc(30), cen = Buffer.alloc(46), end = Buffer.alloc(22);
  loc.writeUInt32LE(0x04034b50, 0); cen.writeUInt32LE(0x02014b50, 0); end.writeUInt32LE(0x06054b50, 0);
  for (const [b, o] of [[loc, 8], [cen, 10]]) { b.writeUInt16LE(8, o); b.writeUInt32LE(z.length, o + 10); b.writeUInt32LE(dbf.length, o + 14); b.writeUInt16LE(name.length, o + 18); }
  end.writeUInt16LE(1, 8); end.writeUInt16LE(1, 10); end.writeUInt32LE(46 + name.length, 12); end.writeUInt32LE(30 + name.length + z.length, 16);
  const zip = Buffer.concat([loc, name, z, cen, name, end]);
  const ctx = await browser.newContext({ viewport: { width: 1200, height: 800 } }), p = await ctx.newPage(), errs = [], got = {}; p.on('pageerror', e => errs.push(e.message));
  await ctx.route('**/data/library.csv', r => r.abort());      // counts below are without the library, and the browser must work without it
  const load = async (n, buffer) => { await p.setInputFiles('#pbFile', { name: n, mimeType: '', buffer }); await p.waitForFunction(() => !PB.busy, null, { timeout: 60000 }); return p.evaluate(() => [PB.info.list ? PB.info.list.count : 0, PB.count]); };
  const search = async t => { await p.fill('#pbQ', t); await p.waitForTimeout(700); return p.evaluate(() => [PB.count, PB.rows.filter(r => r.r).map(r => r.r.n)[0]]); };
  await p.goto(url); await p.click('#ccSim'); await p.waitForFunction(() => PB.count > 0, null, { timeout: 25000 }); const own = await p.evaluate(() => PB.count);
  got.wrong = await load('x.csv', Buffer.from('a;b;c\n1;2;3\n')); got.csv = await load('ilgadata.csv', csv); got.name = await search('zurich "een"'); got.freq = await search('9,651');
  got.zip = await load('ilgaadbf.zip', zip); got.both = await search('zurich'); await p.check('#pbNow'); await p.waitForTimeout(500); got.now = await p.evaluate(() => PB.count);
  await p.click('.pbrow:not([hidden])'); await p.waitForTimeout(300); got.tuned = await p.evaluate(() => [S.f, S.mode]);
  await p.click('#pbClear'); await p.waitForTimeout(500); await p.click('#pbHere'); await p.waitForTimeout(500); await p.click('#pbNext'); await p.waitForTimeout(400); got.next = await p.evaluate(() => S.f);
  await p.focus('#pbList'); await p.keyboard.press('End'); await p.waitForTimeout(500); await p.keyboard.press('Enter'); await p.waitForTimeout(300); got.end = await p.evaluate(() => [S.f, document.querySelectorAll('.pbrow').length < 60]);
  await p.reload(); await p.waitForFunction(() => PB.count > 0, null, { timeout: 25000 }); got.reload = await p.evaluate(() => PB.count);
  await p.click('#ccSim'); await p.click('#pbDel'); await p.click('#pbDel'); await p.waitForFunction(n => PB.count === n, own, { timeout: 10000 }).catch(() => {}); got.removed = await p.evaluate(() => PB.count);
  const want = { wrong: [0, own], csv: [N, N + own], name: [1, 'Zürich "Een"; test'], freq: [1, 'Zürich "Een"; test'], zip: [N, N + own], both: [2, 'Zürich "Een"; test'], now: 1, tuned: [9651, 'usb'], next: 9652, end: [446193.75, true], reload: N + own, removed: own };
  const bad = Object.keys(want).filter(k => JSON.stringify(got[k]) !== JSON.stringify(want[k])).map(k => [k, got[k], want[k]]);
  check('the preset browser reads, searches, tunes and keeps 87,000 stations', !bad.length && !errs.length, bad.length || errs.length ? { bad, errs } : got); await ctx.close();
}
await browser.close();
process.exit(failed ? 1 : 0);

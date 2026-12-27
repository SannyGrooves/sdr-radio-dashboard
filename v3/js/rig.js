'use strict';
/* ===========================================================================
 * rig.js - the IC-R8600 faceplate. The product photo (img/ic-r8600.webp, 1046 x 426) is the
 * background; the design space is that photo in pixels. On top of it:
 *   - the live TFT canvas (tft.js) that fully covers the photographed screen,
 *   - transparent hot spots over every key (measured on the photo, see HOTSPOTS),
 *   - the four dials cut out of the photo so they really rotate,
 *   - patches that darken the photographed POWER / RECEIVE LEDs while they are off,
 *   - clearer names over the photographed GRP, V/M and MW (see KEY_LABELS).
 * index.html?cal=1 (or MENU > OVERIG > Kalibratie-overlay) outlines every control with its name.
 * ========================================================================= */
const RIG_W = 1046, RIG_H = 426, RIG_IMG = 'img/ic-r8600.webp';

/* [id, x, y, w, h, tooltip]  - photo pixels, measured on ic-r8600.webp */
const HOTSPOTS = [
  ['power', 41, 65, 62, 36, 'POWER: ontvanger en geluid aan/uit'],
  ['local', 41, 134, 63, 31, 'LOCAL: bediening op afstand (CI-V) uit - hier alleen info'],
  ['plock', 41, 178, 63, 32, 'P.LOCK: paneelvergrendeling'],
  ['timer', 41, 223, 63, 31, 'TIMER: slaaptimer 30 / 60 / 90 / 120 min'],
  ['phones', 50, 290, 44, 44, 'PHONES: het geluid komt uit de browser / de geluidskaart'],
  ['scan', 122, 177, 53, 32, 'SCAN: volgend signaal zoeken, nogmaals = het volgende (ingedrukt houden = geheugenscan, EXIT = stop)'],
  ['prio', 186, 177, 49, 32, 'PRIO: prioriteitswacht op de huidige frequentie'],
  ['grpup', 880, 52, 56, 33, 'NEXT GROUP: volgende geheugengroep (20 zenders per groep)'],
  ['vm', 946, 52, 52, 33, 'RECALL: opgeslagen zender oproepen; nogmaals = terug naar vrij afstemmen (VFO)'],
  ['grpdn', 880, 97, 56, 32, 'PREV GROUP: vorige geheugengroep (20 zenders per groep)'],
  ['mw', 946, 97, 52, 32, 'SAVE: huidige zender in het geheugen opslaan'],
  ['lockled', 857, 161, 44, 25, 'LOCK: hoofdafstemknop vergrendelen'],
  ['mch', 925, 159, 91, 30, 'M-CH DIAL: hoofdknop kiest geheugenkanaal'],
  ['menu', 288, 371, 76, 29, 'MENU: instellingenmenu (ook RTL-SDR: samplerate, gain, PPM, bias-T)'],
  ['func', 375, 371, 78, 29, 'FUNCTION: functiescherm (AGC, NB, NR, notch …)'],
  ['mscope', 464, 371, 76, 29, 'M.SCOPE: spectrum + waterval / spectrum / waterval / audio-scope'],
  ['quick', 553, 371, 77, 29, 'QUICK: snelmenu'],
  ['exit', 641, 371, 78, 29, 'EXIT: menu of venster sluiten'],
  ['speech', 737, 369, 64, 32, 'SPEECH: frequentie uitspreken (ingedrukt houden = LOCK)']
];

/* dials: centre + radius in photo pixels, degrees per step */
const DIALS = [
  { id: 'dialA', cx: 182, cy: 98, r: 42, deg: 14, tip: 'DIAL A: AF-volume (klik = dempen)' },
  { id: 'dialB', cx: 182, cy: 288, r: 42, deg: 14, tip: 'DIAL B: squelch of RF-gain (klik = wisselen)' },
  { id: 'dialC', cx: 822, cy: 88, r: 39, deg: 14, tip: 'DIAL C: filterbreedte / IF-shift / notch / NR (klik = wisselen)' },
  { id: 'dialMain', cx: 909, cy: 321, r: 98, deg: 4, tip: 'Hoofdafstemknop (slepen of muiswiel; shift + wiel = 10 stappen; klik = fijn, 1/10 stap)' }
];
const LEDS = [['ledPwr', 45, 71, 7, 25], ['ledRx', 784, 164, 7, 19]];
/* new text on a key of the photo: [text, x, y, w, h, font size] covers the photographed text (▲GRP, ▼GRP, V/M, MW) */
const KEY_LABELS = [['NEXT\nGROUP', 888, 60, 42, 22, 10.5], ['PREV\nGROUP', 888, 105, 42, 22, 10.5], ['RECALL', 951, 61, 44, 18, 11], ['SAVE', 952, 106, 41, 18, 13.5]];
const DIALC_NAME = ['FILTERBREEDTE', 'IF-SHIFT', 'NOTCH', 'NR-NIVEAU'];

function dialTurn(id, d) {
  if (S.plock) { toast('Paneel vergrendeld (P.LOCK)'); return; }
  switch (id) {
    case 'dialA': S.vol = clamp(S.vol + d, -40, 6); if (S.mute && d > 0) S.mute = false; pushParams(); tftPop('AF-VOLUME', S.vol + ' dB', (S.vol + 40) / 46); break;
    case 'dialB':
      if (S.dialB === 'sql') { S.sqlDb = clamp(S.sqlDb + d, 0, 30); S.sql = S.sqlDb > 0; pushParams(); tftPop('SQUELCH', S.sql ? S.sqlDb + ' dB boven ruis' : 'OPEN', S.sqlDb / 30); }
      else rfGainStep(d);
      break;
    case 'dialC': dialCTurn(d); break;
    default:
      if (MENU.open && MENU.open !== 'func') { menuTurn(d, true); break; }
      tuneBy(d, dialTs());
  }
}
/* RF gain: SIM = 0-100 % front-end gain; RTL = the R820T gain steps 0 - 49.6 dB plus AUTO */
/* P.AMP / ATT key: one control for both sources.
 * RTL: fixed tuner-gain steps (UIT = tuner AGC). SIM: the simulated IQ is scaled by 'sim' dB. */
const PREATT = [
  { n: 'UIT', tag: '', g: null, sim: 0 },
  { n: 'P.AMP', tag: 'P.AMP', g: 49.6, sim: 10 },
  { n: 'ATT 10 dB', tag: 'ATT10', g: 19.7, sim: -10 },
  { n: 'ATT 20 dB', tag: 'ATT20', g: 8.7, sim: -20 },
  { n: 'ATT 30 dB', tag: 'ATT30', g: 0.0, sim: -30 }
];
function preAttNext() {
  if (S.plock) { toast('Paneel vergrendeld (P.LOCK)'); return; }
  S.preatt = (S.preatt + 1) % PREATT.length;
  const p = PREATT[S.preatt];
  if (SRC.kind === 'rtl') { rtlSetGain(p.g); tftPop('P.AMP / ATT', p.n + ' · tuner ' + (p.g == null ? 'AUTO' : p.g.toFixed(1) + ' dB')); }
  else { pushParams(); tftPop('P.AMP / ATT', p.n + (p.sim ? ' (' + (p.sim > 0 ? '+' : '') + p.sim + ' dB)' : '')); }
  saveState();
}
function rfGainStep(d) {
  if (SRC.kind === 'rtl') {
    // order: 0.0 … 49.6 dB, then AUTO at the top (turning down from AUTO gives the highest manual gain)
    const L = RTL_GAINS.concat([null]); let i = S.rtlGain == null ? L.length - 1 : RTL_GAINS.indexOf(S.rtlGain); if (i < 0) i = L.length - 1;
    i = clamp(i + d, 0, L.length - 1); rtlSetGain(L[i]);
    S.preatt = Math.max(0, PREATT.findIndex(p => p.g === L[i]));
    tftPop('RF-GAIN (tuner)', L[i] == null ? 'AUTO' : L[i].toFixed(1) + ' dB', i / (L.length - 1));
  } else { S.rf = clamp(Math.round((S.rf + d * 0.05) * 100) / 100, 0, 1); pushParams(); tftPop('RF-GAIN', Math.round(S.rf * 100) + ' %', S.rf); }
}
function dialCTurn(d) {
  switch (S.dialC) {
    case 0: if (S.mode === 'dv') { tftPop('FILTERBREEDTE', 'vast bij DV'); break; } setFilterScale(d > 0 ? 1.05 : 1 / 1.05); tftPop('FILTERBREEDTE', fmtBw(bwHz())); break;
    case 1:
      if (isCW()) { S.shift = clamp(S.shift + d * 10, -500, 500); cwUpdate(); pushParams(); tftPop('IF-SHIFT', (S.shift >= 0 ? '+' : '') + S.shift + ' Hz'); }
      else if (S.mode === 'usb' || S.mode === 'lsb') { const w = S.hi - S.lo, lo = clamp(S.lo + d * 25, 0, 1500); S.lo = lo; S.hi = lo + w; pushParams(); tftPop('IF-SHIFT', Math.round(S.lo) + ' – ' + Math.round(S.hi) + ' Hz'); }
      else tftPop('IF-SHIFT', 'alleen SSB / CW');
      break;
    case 2: S.notchHz = clamp(S.notchHz + d * 25, 200, 3000); S.notch = true; pushParams(); tftPop('NOTCH', S.notchHz + ' Hz', (S.notchHz - 200) / 2800); break;
    default: { const lv = clamp(Math.round(S.nrLevel * 15) + d, 0, 15); S.nrLevel = lv / 15; S.nr = true; pushParams(); tftPop('NR-NIVEAU', lv + ' / 15', S.nrLevel); }
  }
}
function dialPush(id) {
  if (S.plock) { toast('Paneel vergrendeld (P.LOCK)'); return; }
  switch (id) {
    case 'dialA': S.mute = !S.mute; pushParams(); tftPop('DEMPEN', S.mute ? 'AAN' : 'UIT'); break;
    case 'dialB': S.dialB = S.dialB === 'sql' ? 'rf' : 'sql'; saveState(); tftPop('DIAL B', S.dialB === 'sql' ? 'SQUELCH' : SRC.kind === 'rtl' ? 'RF-GAIN (tuner)' : 'RF-GAIN'); break;
    case 'dialC': S.dialC = (S.dialC + 1) % 4; saveState(); tftPop('DIAL C', DIALC_NAME[S.dialC]); break;
    default:
      if (S.mch || (MENU.open && MENU.open !== 'func')) break;      // the dial does not tune now
      S.fine = !S.fine; saveState(); tftPop('HOOFDKNOP', (S.fine ? 'FIJN · ' : 'NORMAAL · ') + tsText(dialTs()));
  }
  S.dirtyUI = true;
}

/* ---------------------------------------------------------------- keys */
function pressKey(k, ev) {
  if (S.plock && k !== 'plock' && k !== 'power') { toast('Paneel vergrendeld (P.LOCK)'); return; }
  keyBeep();
  switch (k) {
    case 'power': togglePower(); break;
    case 'local': toast('LOCAL: deze console wordt altijd lokaal bediend (geen CI-V op afstand)'); break;
    case 'plock': S.plock = !S.plock; toast(S.plock ? 'Paneel vergrendeld (P.LOCK)' : 'Paneel ontgrendeld'); break;
    case 'timer': sleepCycle(); break;
    case 'phones': toast('PHONES: het geluid gaat via de browser naar je standaard-audioapparaat'); break;
    case 'scan': scanKey(); break;
    case 'scanmem': if (S.scan === 2) scanStop(); else scanMem(); break;
    case 'prio': prioToggle(); break;
    case 'grpup': memGroup(1); break;
    case 'grpdn': memGroup(-1); break;
    case 'vm': memToggle(); break;
    case 'mw': memStore(); break;
    case 'lockled': S.lock = !S.lock; toast(S.lock ? 'Afstemknop vergrendeld (LOCK)' : 'Afstemknop vrij'); break;
    case 'mch': S.mch = !S.mch; toast(S.mch ? 'M-CH DIAL: hoofdknop kiest geheugenkanaal' : 'Hoofdknop: frequentie'); break;
    case 'menu': if (MENU.open === 'menu') menuClose(); else menuOpen('menu'); break;
    case 'quick': if (MENU.open === 'quick') menuClose(); else menuOpen('quick'); break;
    case 'func': MENU.open = MENU.open === 'func' ? null : 'func'; break;
    case 'mscope': { const o = ['both', 'spec', 'wf', 'af']; S.scView = o[(o.indexOf(S.scView) + 1) % o.length]; tftPop('M.SCOPE', { both: 'SPECTRUM + WATERVAL', spec: 'SPECTRUM', wf: 'WATERVAL', af: 'AUDIO-SCOPE' }[S.scView]); break; }
    case 'exit': if (MENU.open) menuClose(); else if (S.scan) scanStop(); else if (S.expand) S.expand = false; else T.pop = null; break;
    case 'speech': speakStatus(); break;
  }
  S.dirtyUI = true; saveState();
}

/* ---------------------------------------------------------------- build */
function makeDial(d) {
  const el = document.createElement('div'); el.className = 'kn'; el.id = d.id; el.title = d.tip; el.dataset.id = d.id;
  el.setAttribute('role', 'slider'); el.setAttribute('aria-label', d.tip); el.tabIndex = -1;
  Object.assign(el.style, { left: (d.cx - d.r) + 'px', top: (d.cy - d.r) + 'px', width: (2 * d.r) + 'px', height: (2 * d.r) + 'px',
    backgroundImage: `url(${RIG_IMG})`, backgroundSize: RIG_W + 'px ' + RIG_H + 'px', backgroundPosition: `${-(d.cx - d.r)}px ${-(d.cy - d.r)}px` });
  let ang = 0, last = null, acc = 0, moved = false, t0 = 0;
  // position from the centre in photo pixels; the place on the page is kept from the press, because a bar above can move it
  const pos = (e, r) => ({ x: (e.clientX - r.left) / r.width * 2 * d.r - d.r, y: (e.clientY - r.top) / r.height * 2 * d.r - d.r });
  const spin = a => { ang += a; el.style.transform = `rotate(${ang}deg)`; };
  const box = () => { const t = el.style.transform; el.style.transform = 'none'; const r = el.getBoundingClientRect(); el.style.transform = t; return r; };      // unrotated
  el.addEventListener('pointerdown', e => {
    if (last || e.button) return;
    e.preventDefault(); try { el.setPointerCapture(e.pointerId); } catch (er) { /* pointer already gone */ }
    const r = box(), p = pos(e, r); last = { id: e.pointerId, r, p, p0: p }; acc = 0; moved = false; t0 = performance.now(); el.classList.add('act');
  });
  el.addEventListener('pointermove', e => {
    if (!last || e.pointerId !== last.id) return;
    const a = last.p, b = last.p = pos(e, last.r); if (Math.hypot(b.x - last.p0.x, b.y - last.p0.y) > 3) moved = true;
    // angle turned; close to the centre a tiny movement is a large angle, so there it counts for less
    const lever = Math.min(1, Math.min(Math.hypot(a.x, a.y), Math.hypot(b.x, b.y)) / (0.6 * d.r)) ** 2;
    const dd = Math.atan2(a.x * b.y - a.y * b.x, a.x * b.x + a.y * b.y) * 180 / Math.PI * lever;
    acc += dd; spin(dd);
    while (Math.abs(acc) >= d.deg) { const s = acc > 0 ? 1 : -1; acc -= d.deg * s; moved = true; dialTurn(d.id, s); }
  });
  const up = e => { if (!last || e.pointerId !== last.id) return; last = null; el.classList.remove('act'); if (e.type === 'pointerup' && !moved && performance.now() - t0 < 450) { keyBeep(); dialPush(d.id); } };
  el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
  const steps = wheelSteps();
  el.addEventListener('wheel', e => { e.preventDefault(); const s = steps(e); if (!s) return; spin(s * d.deg); dialTurn(d.id, s * (e.shiftKey && d.id === 'dialMain' ? 10 : 1)); }, { passive: false });
  return el;
}
const LONG_KEYS = { speech: 'lockled', scan: 'scanmem' };      // long press: SPEECH = LOCK, as on the real set; SCAN = memory scan
function bindLong(el, id) {
  let tm = 0, long = false;
  el.addEventListener('pointerdown', () => { long = false; tm = setTimeout(() => { long = true; pressKey(LONG_KEYS[id]); }, 700); });
  ['pointerup', 'pointerleave', 'pointercancel'].forEach(t => el.addEventListener(t, () => clearTimeout(tm)));
  el.addEventListener('click', () => { if (!long) pressKey(id); long = false; });
}
function buildRig() {
  const rg = $('#rig');
  rg.style.width = RIG_W + 'px'; rg.style.height = RIG_H + 'px'; rg.style.backgroundImage = `url(${RIG_IMG})`;
  initTft(rg);
  for (const [id, x, y, w, h, tip] of HOTSPOTS) {
    const el = document.createElement('button'); el.type = 'button'; el.className = 'hs'; el.id = 'k_' + id; el.title = tip; el.dataset.id = id;
    el.setAttribute('aria-label', tip);
    Object.assign(el.style, { left: x + 'px', top: y + 'px', width: w + 'px', height: h + 'px' });
    if (LONG_KEYS[id]) bindLong(el, id);
    else el.addEventListener('click', e => pressKey(id, e));
    rg.append(el);
  }
  for (const d of DIALS) rg.append(makeDial(d));
  for (const [id, x, y, w, h] of LEDS) { const el = document.createElement('div'); el.className = 'ledpatch'; el.id = id; Object.assign(el.style, { left: x + 'px', top: y + 'px', width: w + 'px', height: h + 'px' }); rg.append(el); }
  for (const [t, x, y, w, h, size] of KEY_LABELS) { const el = document.createElement('div'); el.className = 'keylabel'; el.textContent = t; el.setAttribute('aria-hidden', 'true'); Object.assign(el.style, { left: x + 'px', top: y + 'px', width: w + 'px', height: h + 'px', fontSize: size + 'px', lineHeight: h / t.split('\n').length + 'px' }); rg.append(el); }
}
const ON_KEYS = { power: () => S.power, plock: () => S.plock, timer: () => !!S.sleep, scan: () => !!S.scan, prio: () => S.prioOn, mch: () => S.mch, lockled: () => S.lock, vm: () => S.memMode,
  menu: () => MENU.open === 'menu', quick: () => MENU.open === 'quick', func: () => MENU.open === 'func' };
function syncRig() {
  for (const k in ON_KEYS) { const el = $('#k_' + k); if (el) el.classList.toggle('on', !!ON_KEYS[k]()); }
  $('#ledPwr').style.opacity = S.power ? 0 : 1;
  if (typeof syncChrome === 'function') syncChrome();
}
function tickRig() {
  const busy = S.power && !S.oor && M.snr > 9 && (!S.sql || M.sqlOpen);
  $('#ledRx').style.opacity = busy ? 0 : 1;
}

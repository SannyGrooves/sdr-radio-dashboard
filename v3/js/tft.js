'use strict';
/* ===========================================================================
 * tft.js - the IC-R8600 style 4.3" colour TFT, one canvas that fully covers the photographed screen.
 * Canvas: 460 x 264 photo px at (283, 40); content 451 x 258 at offset (4, 2), backing store x2.
 *   top bar     mode box, source badge (SIM/RTL), FIL box, status tags, clock
 *   info row    dBu S-meter, frequency MHz.kHz.Hz, VFO / memory group-channel
 *   scope bar   HOLD, run marker, SPECTRUM SCOPE, CENTER/FIX, Grid, span/dB
 *   scope       spectrum + waterfall with +/-kHz scale (or edge frequencies in FIX)
 *   soft keys   5 per page: < n >, SPAN, HOLD, CENT/FIX, EXPD/SET ...
 *   overlays    MENU, QUICK, FUNCTION, value pop-ups
 * Touch: mode box = next mode, FIL = FIL1-3, frequency = entry dialog, scope = tap tune /
 * drag (FIX scroll, CENTER tune) / wheel span.
 * ========================================================================= */
const TFT_RECT = { x: 283, y: 40, w: 460, h: 264 };
const TW = 451, TH = 258, OX = 4, OY = 2, TK = 2, WFN = 1024, WFMAX = 150;
const TFONT = '"Bahnschrift","DIN Alternate","Segoe UI",system-ui,sans-serif';
const T = { cv: null, cx: null, wf: null, wx: null, tmp: null, tx: null, row: null, lastVs: null, lastSpan: null,
  hits: [], scopeRect: null, down: null, press: -1, pop: null, spec: new Float32Array(1024).fill(-140), lay: null };
const SPANS = [5, 10, 20, 50, 100, 200, 500, 1000, 2000];            // total span in kHz (+/-2.5k ... +/-1M)
const AGC_LIST = ['F', 'M', 'S', 'OFF'], AGC_NAME = { F: 'SNEL', M: 'MIDDEL', S: 'TRAAG', OFF: 'UIT' };
const MENU = { open: null, sel: 0, top: 0 };

/* ---------------------------------------------------------------- setup */
function initTft(host) {
  const cv = document.createElement('canvas'); cv.id = 'tft';
  cv.width = TFT_RECT.w * TK; cv.height = TFT_RECT.h * TK;
  Object.assign(cv.style, { position: 'absolute', left: TFT_RECT.x + 'px', top: TFT_RECT.y + 'px', width: TFT_RECT.w + 'px', height: TFT_RECT.h + 'px', touchAction: 'none', cursor: 'pointer', zIndex: 3 });
  host.append(cv);
  T.cv = cv; T.cx = cv.getContext('2d');
  T.wf = document.createElement('canvas'); T.wf.width = WFN; T.wf.height = WFMAX * TK; T.wx = T.wf.getContext('2d');
  T.tmp = document.createElement('canvas'); T.tmp.width = WFN; T.tmp.height = WFMAX * TK; T.tx = T.tmp.getContext('2d');
  T.row = T.wx.createImageData(WFN, 1);
  tftClearWf();
  tftBind();
}
function tftClearWf() { T.wx.fillStyle = '#000046'; T.wx.fillRect(0, 0, WFN, T.wf.height); }
function maxSpan() { return Math.floor(2 * (SRC.halfUsable() - SRC.offset()) / 1000); }
function spanList() { const m = maxSpan(); return SPANS.filter(s => s <= m); }

/* ---------------------------------------------------------------- layout */
function tftLayout() {
  const ex = S.expand, scY = ex ? 43 : 85, scH = 229 - scY, view = S.scView;
  let sh, wh;
  if (view === 'spec' || view === 'af') { sh = scH; wh = 0; } else if (view === 'wf') { sh = 0; wh = scH; } else { sh = Math.round(scH * (ex ? 0.36 : 0.37)); wh = scH - sh; }
  return { ex, row2: !ex, hdrY: ex ? 30 : 72, scY, scH, sh, wh, wy: scY + sh, softY: 231 };
}

/* ---------------------------------------------------------------- waterfall rows */
function tftPushRow(db, lut, floor, range) {
  const L = T.lay || tftLayout(), H = T.wf.height;
  if (!L.wh) return;
  T.wx.drawImage(T.wf, 0, 0, WFN, H - 1, 0, 1, WFN, H - 1);
  paintRow(T.row.data, db, WFN, lut, floor, range);
  T.wx.putImageData(T.row, 0, 0);
}
/* keep the history aligned when the view moves (CENTER follows the tuned frequency) */
function tftSyncView(vs, span) {
  if (T.lastVs != null && (Math.abs(vs - T.lastVs) > 1e-9 || Math.abs(span - T.lastSpan) > 1e-9)) {
    const H = T.wf.height;
    T.tx.clearRect(0, 0, WFN, H); T.tx.drawImage(T.wf, 0, 0);
    tftClearWf();
    T.wx.drawImage(T.tmp, 0, 0, WFN, H, (T.lastVs - vs) / span * WFN, 0, T.lastSpan / span * WFN, H);
  }
  T.lastVs = vs; T.lastSpan = span;
}

/* ---------------------------------------------------------------- helpers */
function tx(g, s, x, y, size, color, align, weight) {
  g.font = (weight || 600) + ' ' + size + 'px ' + TFONT; g.fillStyle = color || '#fff'; g.textAlign = align || 'left'; g.textBaseline = 'alphabetic';
  g.fillText(s, x, y);
}
function rr(g, x, y, w, h, r) { g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); }
function hit(x, y, w, h, fn, tag) { T.hits.push({ x, y, w, h, fn, tag }); }
function spanLabel(k) { return k >= 1000 ? (k / 1000) + 'M' : (k % 1 ? k.toFixed(1) : k) + 'k'; }
function offLabel(v) { const a = Math.abs(v), s = a >= 100 ? Math.round(a) : a >= 10 ? Math.round(a * 10) / 10 : Math.round(a * 100) / 100; return (v < 0 ? '-' : v > 0 ? '+' : '') + s; }
function dbu(dbm) { return dbm + 107; }
function modeText() { return S.mode === 'dv' ? DV_NAME[S.dv] : MODE_NAME[S.mode]; }
function tsText(ts) { return ts < 1 ? Math.round(ts * 1000) + ' Hz' : ts + ' kHz'; }
function clockText() { const d = new Date(), p = n => String(n).padStart(2, '0'); return S.utc ? p(d.getUTCHours()) + ':' + p(d.getUTCMinutes()) : d.getHours() + ':' + p(d.getMinutes()); }
function memLabel(i = S.memIdx) { if (i < 0) return ['--', '--']; return [String(Math.floor(i / 20) + 1).padStart(2, '0'), String(i % 20 + 1).padStart(2, '0')]; }
function tftPop(label, text, v) { T.pop = { label, text, v: v == null ? null : v, t: performance.now() }; }

/* simulated DV header (SIM only) */
function dvInfo() {
  if (SRC.kind !== 'sim' || !M.dvLock) return null;
  let s = null; for (const x of SCENE) if (x.dig === S.dv && Math.abs(x.f - S.f) < 6.25) s = x; if (!s) return null;
  const n = s.seed, call = 'XQ' + (n % 10) + String.fromCharCode(65 + (n >> 3) % 26, 65 + (n >> 7) % 26, 65 + (n >> 11) % 26);
  return { dstar: 'MY ' + call + '  UR CQCQCQ', p25: 'NAC ' + (0x200 + n % 0x300).toString(16).toUpperCase() + '  TG ' + (1000 + n % 900), nxdn: 'RAN ' + (1 + n % 63) + '  UID ' + (1000 + n % 9000), dpmr: 'CC ' + (1 + n % 63) + '  ID ' + (100 + n % 900), dcr: 'ID ' + (1000 + n % 9000) }[S.dv];
}

/* ---------------------------------------------------------------- soft keys */
function spanStep(d) { const L = spanList(), i = L.findIndex(s => s >= S.sc.span * 0.99); S.sc.span = L[clamp((i < 0 ? L.length - 1 : i) + d, 0, L.length - 1)]; pushParams(); tftPop('SPAN', '±' + spanLabel(S.sc.span / 2)); }
function spanNext() { const L = spanList(), i = L.findIndex(s => s >= S.sc.span * 0.99); S.sc.span = L[((i < 0 ? 0 : i) + 1) % L.length]; pushParams(); tftPop('SPAN', '±' + spanLabel(S.sc.span / 2)); }
function modeNext() {
  const o = ['usb', 'lsb', 'cw', 'cwr', 'am', 'fm', 'wfm', 'dv'], i = o.indexOf(S.mode);
  if (S.mode === 'dv') { const dv = Object.keys(DV_NAME), j = dv.indexOf(S.dv); if (j < dv.length - 1) { S.dv = dv[j + 1]; pushParams(); tftPop('MODE', DV_NAME[S.dv]); return; } }
  const n = o[(i + 1) % o.length]; if (n === 'dv') S.dv = 'dstar';
  setMode(n); tftPop('MODE', modeText());
}
function filNext() { setFil((S.fil + 1) % 3); tftPop('FIL', 'FIL' + (S.fil + 1) + ' · ' + fmtBw(bwHz())); }
function fmtBw(hz) { return hz >= 10000 ? (hz / 1000).toFixed(0) + ' kHz' : hz >= 1000 ? (hz / 1000).toFixed(1) + ' kHz' : Math.round(hz) + ' Hz'; }
function tsNext() {
  if (S.tsAuto) { S.tsAuto = false; S.ts = TS_LIST[0]; } else { const i = TS_LIST.indexOf(S.ts); if (i >= TS_LIST.length - 1) { S.tsAuto = true; S.ts = TS_DEF[S.mode]; } else S.ts = TS_LIST[i + 1]; }
  saveState(); tftPop('TS', (S.tsAuto ? 'AUTO ' : '') + tsText(S.ts));
}
function agcNext() { S.agc = AGC_LIST[(AGC_LIST.indexOf(S.agc) + 1) % AGC_LIST.length]; pushParams(); tftPop('AGC', AGC_NAME[S.agc]); }
function nbNext() { S.nb = (S.nb + 1) % 3; pushParams(); tftPop('NB', ['UIT', 'NB 1', 'NB 2'][S.nb]); }
function centFix() { S.sc.center = !S.sc.center; if (!S.sc.center) S.sc.start = S.f - S.sc.span / 2; pushParams(); tftPop('SCOPE', S.sc.center ? 'CENTER' : 'FIX'); }
function softPages() {
  const pg = n => ({ n: '< ' + n + ' >', cls: 'pg', click: () => { S.page = (S.page + 1) % 4; } });
  return [
    [pg(1), { n: 'SPAN', click: spanNext }, { n: 'HOLD', on: () => S.hold, click: () => { S.hold = !S.hold; } }, { n: 'CENT/FIX', click: centFix }, { n: 'EXPD/SET', on: () => S.expand, click: () => { S.expand = !S.expand; } }],
    [pg(2), { n: 'MODE', click: modeNext }, { n: 'FIL', click: filNext }, { n: 'TS', click: tsNext }, { n: 'P.AMP/ATT', on: () => S.preatt > 0, click: preAttNext }],
    [pg(3), { n: 'NB', on: () => !!S.nb, click: nbNext }, { n: 'NR', on: () => S.nr, click: () => { S.nr = !S.nr; pushParams(); tftPop('NR', S.nr ? 'AAN' : 'UIT'); } },
      { n: 'NOTCH', on: () => S.notch, click: () => { S.notch = !S.notch; pushParams(); tftPop('NOTCH', S.notch ? S.notchHz + ' Hz' : 'UIT'); } },
      { n: 'AGC', click: agcNext }],
    [pg(4), { n: 'REF', on: () => S.refAuto, click: () => { if (S.refAuto) { S.refAuto = false; S.ref = 0; } else if (S.ref <= -60) S.refAuto = true; else S.ref -= 10; pushParams(); tftPop('REF', S.refAuto ? 'AUTO (ruisvloer)' : S.ref + ' dBm'); } },
      { n: 'SPEED', click: () => { S.wfSpeed = { slow: 'med', med: 'fast', fast: 'slow' }[S.wfSpeed]; pushParams(); tftPop('SPEED', { slow: 'LANGZAAM', med: 'MIDDEL', fast: 'SNEL' }[S.wfSpeed]); } },
      { n: 'KLEUR', click: () => { S.palette = PAL_LIST[(PAL_LIST.indexOf(S.palette) + 1) % PAL_LIST.length]; pushParams(); tftPop('KLEUR', PAL_NAME[S.palette]); } },
      { n: 'CLR WF', click: () => { S.clearWf = true; } }]
  ];
}
const MENU_SOFT = [{ n: '▲', click: () => menuMove(-1) }, { n: '▼', click: () => menuMove(1) }, { n: '◀', click: () => menuTurn(-1) }, { n: '▶', click: () => menuTurn(1) }, { n: 'TERUG', click: () => menuClose() }];

/* ---------------------------------------------------------------- FUNCTION screen */
function funcItems() {
  return [
    { n: 'AGC', v: () => AGC_NAME[S.agc], on: () => S.agc !== 'OFF', click: agcNext },
    { n: 'NB', v: () => ['UIT', '1', '2'][S.nb], on: () => !!S.nb, click: nbNext },
    { n: 'NR', v: () => S.nr ? Math.round(S.nrLevel * 15) + '' : 'UIT', on: () => S.nr, click: () => { S.nr = !S.nr; pushParams(); } },
    { n: 'NOTCH', v: () => S.notch ? S.notchHz + ' Hz' : 'UIT', on: () => S.notch, click: () => { S.notch = !S.notch; pushParams(); } },
    { n: 'ANF', v: () => S.bc ? 'AAN' : 'UIT', on: () => S.bc, click: () => { S.bc = !S.bc; pushParams(); } },
    { n: 'SQL', v: () => S.sql ? S.sqlDb + ' dB' : 'UIT', on: () => S.sql, click: () => { S.sql = !S.sql; pushParams(); } },
    { n: 'TS', v: () => (S.tsAuto ? 'A ' : '') + tsText(S.ts), on: () => true, click: tsNext },
    { n: 'RF GAIN', v: () => SRC.kind === 'rtl' ? (S.rtlGain == null ? 'AUTO' : S.rtlGain + ' dB') : Math.round(S.rf * 100) + '%', on: () => true, click: () => { S.dialB = 'rf'; tftPop('DIAL B', 'RF-GAIN'); } },
    { n: 'DE-EMPH', v: () => S.deemph + ' µs', on: () => S.mode === 'wfm', click: () => { S.deemph = S.deemph === 50 ? 75 : 50; pushParams(); } },
    { n: 'AUDIO', v: () => ({ L: 'LINKS', B: 'BEIDE', R: 'RECHTS' })[S.stereo], on: () => true, click: () => { S.stereo = { B: 'L', L: 'R', R: 'B' }[S.stereo]; pushParams(); } }
  ];
}
function drawFunc(g) {
  const y0 = 30, items = funcItems(), w = TW / 5, h = 64;
  g.fillStyle = 'rgba(6,10,20,.97)'; g.fillRect(0, y0, TW, 201);
  g.fillStyle = '#2d3138'; g.fillRect(0, y0, TW, 12); tx(g, 'FUNCTION', 6, y0 + 9.5, 9.5, '#fff', 'left', 700);
  items.forEach((it, i) => {
    const x = (i % 5) * w, y = y0 + 22 + Math.floor(i / 5) * (h + 14), on = it.on();
    rr(g, x + 4, y, w - 8, h, 5); g.fillStyle = on ? '#16427f' : '#1b1f27'; g.fill(); g.strokeStyle = on ? '#4da3ff' : '#3a404c'; g.lineWidth = 1; g.stroke();
    tx(g, it.n, x + w / 2, y + 24, 13, '#fff', 'center', 700); tx(g, it.v(), x + w / 2, y + 46, 11.5, on ? '#ffd36b' : '#9aa3b4', 'center', 600);
    hit(x, y, w, h, () => { it.click(); S.dirtyUI = true; }, 'fn' + i);
  });
}

/* ---------------------------------------------------------------- MENU / QUICK */
function opt(n, list, get, set, help) { return { n, help, get: () => list[get()], step: d => { const i = (get() + d + list.length) % list.length; set(i); } }; }
function num(n, min, max, step, get, set, fmt) { return { n, get: () => (fmt ? fmt(get()) : get()), step: d => set(clamp(Math.round((get() + d * step) * 1000) / 1000, min, max)) }; }
function info(n, get) { return { n, get, step: () => {}, ro: true }; }
function head(n) { return { n, head: true }; }
function menuItems(kind) {
  const OFFON = ['UIT', 'AAN'], rtl = SRC.kind === 'rtl', ri = RTL.info();
  const rateTxt = r => r >= 1e6 ? (r / 1e6).toFixed(3).replace(/0+$/, '').replace(/\.$/, '').replace('.', ',') + ' MS/s' + (r > RTL_RATE_WARN ? ' !' : '') : (r / 1000) + ' kS/s';
  const I = {
    msave: { ...opt('Zenders bewaren', ['UIT', 'SAVE LOCAL · ' + S.mems.length], () => S.memSave ? 1 : 0, i => memSetSave(!!i)), noDial: true },
    auto: { n: 'Autoscan', noDial: true, act: true, get: () => AS.on ? 'AAN · ' + AS.n + ' nieuw' : 'tik om te starten', step: () => autoToggle() },
    autoa: opt('Autoscan: bereik', ['HUIDIGE BAND', 'ALLE BANDEN'], () => S.autoAll ? 1 : 0, i => autoSetAll(!!i)),
    src: { n: 'Signaalbron', noDial: true, get: () => rtl ? 'RTL-SDR' : 'SIMULATIE', step: () => { menuClose(); if (rtl) useSim(true); else connectRtl(); } },
    dev: info('RTL-apparaat', () => ri.name || (rtl ? '?' : 'niet verbonden')),
    tuner: info('Tuner (gedetecteerd)', () => ri.tuner || '—'),
    range: info('Afstembereik', () => rtl ? RTL.ranges().map(([a, b]) => fmtMHz(a) + '–' + fmtMHz(b)).join(', ') : '10 kHz – 3 GHz'),
    rrate: opt('Samplerate RTL', RTL_RATES.map(rateTxt), () => Math.max(0, RTL_RATES.indexOf(S.rtlRate)), i => rtlSetRate(RTL_RATES[i])),
    rgain: opt('RF-gain RTL (tuner)', ['AUTO'].concat(RTL_GAINS.map(g => g.toFixed(1) + ' dB')), () => S.rtlGain == null ? 0 : RTL_GAINS.indexOf(S.rtlGain) + 1, i => rtlSetGain(i ? RTL_GAINS[i - 1] : null)),
    ppm: num('PPM-correctie', -150, 150, 1, () => S.rtlPpm, v => rtlSetPpm(v), v => (v > 0 ? '+' : '') + v + ' ppm'),
    bias: opt('Bias-T (5 V op antenne)', OFFON, () => S.rtlBias ? 1 : 0, i => rtlSetBias(!!i)),
    direct: opt('Direct sampling HF (Q-tak, V3)', OFFON, () => S.rtlDirect ? 1 : 0, i => rtlSetDirect(!!i)),
    offs: opt('Offset-tuning (DC-piek ontwijken)', OFFON, () => S.rtlOffset ? 1 : 0, i => { S.rtlOffset = !!i; RTL.offsetTune = S.rtlOffset; pushParams(true); }),
    infl: opt('USB-transfers tegelijk', ['4', '8', '12'], () => clamp(Math.round(S.rtlInflight / 4) - 1, 0, 2), i => { S.rtlInflight = 4 * (i + 1); RTL.setInflight(S.rtlInflight); saveState(); }),
    srate: opt('Samplerate SIM', SIM_RATES.map(rateTxt), () => Math.max(0, SIM_RATES.indexOf(S.simRate)), i => simSetRate(SIM_RATES[i])),
    afil: { n: 'Auto filterbreedte', act: true, get: () => AF.req && !AF.req.scan ? 'meten …' : fmtBw(bwHz()) + ' · tik', step: () => autoFilter() },
    smode: opt('Scan: auto modulatie', OFFON, () => S.scanMode ? 1 : 0, i => { S.scanMode = !!i; pushParams(); }),
    ts: { n: 'Afstemstap (TS)', get: () => (S.tsAuto ? 'AUTO · ' : '') + tsText(S.ts), step: d => { if (S.tsAuto) { S.tsAuto = false; return; } const i = clamp(TS_LIST.indexOf(S.ts) + d, 0, TS_LIST.length - 1); S.ts = TS_LIST[i]; saveState(); } },
    agc: opt('AGC', AGC_LIST.map(a => AGC_NAME[a]), () => AGC_LIST.indexOf(S.agc), i => { S.agc = AGC_LIST[i]; pushParams(); }),
    nb: opt('Ruisblanker (NB)', ['UIT', 'NB 1', 'NB 2'], () => S.nb, i => { S.nb = i; pushParams(); }),
    nr: opt('Ruisonderdrukking (NR)', OFFON, () => S.nr ? 1 : 0, i => { S.nr = !!i; pushParams(); }),
    nrl: num('NR-niveau', 0, 15, 1, () => Math.round(S.nrLevel * 15), v => { S.nrLevel = v / 15; pushParams(); }),
    notch: opt('Notch', OFFON, () => S.notch ? 1 : 0, i => { S.notch = !!i; pushParams(); }),
    notchf: num('Notch-frequentie', 200, 3000, 50, () => S.notchHz, v => { S.notchHz = v; pushParams(); }, v => v + ' Hz'),
    bc: opt('Beat cancel (ANF)', OFFON, () => S.bc ? 1 : 0, i => { S.bc = !!i; pushParams(); }),
    sql: num('Squelch-niveau', 0, 30, 1, () => S.sqlDb, v => { S.sqlDb = v; S.sql = true; pushParams(); }, v => S.sql ? v + ' dB' : 'UIT (' + v + ')'),
    pitch: num('CW-toonhoogte', 300, 1000, 10, () => S.pitch, v => { S.pitch = v; if (isCW()) cwUpdate(); pushParams(); }, v => v + ' Hz'),
    de: opt('De-emfase WFM', ['50 µs (EU)', '75 µs (VS)'], () => S.deemph === 75 ? 1 : 0, i => { S.deemph = i ? 75 : 50; pushParams(); }),
    dv: opt('DV-systeem', Object.values(DV_NAME), () => Object.keys(DV_NAME).indexOf(S.dv), i => { S.dv = Object.keys(DV_NAME)[i]; pushParams(); }),
    out: opt('Audio-uitgang', ['LINKS', 'BEIDE', 'RECHTS'], () => ({ L: 0, B: 1, R: 2 })[S.stereo], i => { S.stereo = 'LBR'[i]; pushParams(); }),
    pal: opt('Kleurverloop scope', PAL_LIST.map(p => PAL_NAME[p]), () => Math.max(0, PAL_LIST.indexOf(S.palette)), i => { S.palette = PAL_LIST[i]; pushParams(); }),
    spd: opt('Waterval-snelheid', ['LANGZAAM', 'MIDDEL', 'SNEL'], () => ['slow', 'med', 'fast'].indexOf(S.wfSpeed), i => { S.wfSpeed = ['slow', 'med', 'fast'][i]; pushParams(); }),
    ref: { n: 'Referentieniveau', get: () => S.refAuto ? 'AUTO (ruisvloer)' : S.ref + ' dBm', step: d => { if (S.refAuto) { S.refAuto = false; S.ref = d > 0 ? -60 : 0; } else { const v = S.ref + d * 5; if (v > 0 || v < -60) S.refAuto = true; else S.ref = v; } pushParams(); } },
    rng: opt('Dynamisch bereik', ['50 dB', '60 dB', '70 dB', '80 dB', '100 dB'], () => Math.max(0, [50, 60, 70, 80, 100].indexOf(S.range)), i => { S.range = [50, 60, 70, 80, 100][i]; pushParams(); }),
    avg: num('Middeling scope', 1, 4, 1, () => S.avg, v => { S.avg = v; pushParams(); }),
    lab: opt('Zenderlabels (SIM)', OFFON, () => S.labels ? 1 : 0, i => { S.labels = !!i; pushParams(); }),
    marks: opt('Voorinstellingen in waterval', OFFON, () => S.marks ? 1 : 0, i => { S.marks = !!i; pushParams(); }),
    clk: opt('Klok', ['LOKAAL', 'UTC'], () => S.utc ? 1 : 0, i => { S.utc = !!i; pushParams(); }),
    keys: opt('Sneltoetsen (toetsenbord)', OFFON, () => S.keys ? 1 : 0, i => { S.keys = !!i; pushParams(); }),
    beep: opt('Pieptoon bij toetsen', OFFON, () => S.beep ? 1 : 0, i => { S.beep = !!i; pushParams(); }),
    cal: opt('Kalibratie-overlay paneel', OFFON, () => document.body.classList.contains('cal') ? 1 : 0, i => { document.body.classList.toggle('cal', !!i); }),
    rst: { n: 'Standaardwaarden herstellen', get: () => 'tik ▶', step: () => { resetSettings(); } }
  };
  if (kind === 'quick') return [I.src, I.afil, I.ts, I.agc, I.nb, I.nr, I.notch, I.sql, rtl ? I.rgain : I.srate, I.de];
  return [head('GEHEUGEN'), I.msave, I.auto, I.autoa, head('BRON'), I.src, I.dev, I.tuner, I.range, I.rrate, I.rgain, I.ppm, I.bias, I.direct, I.offs, I.infl, I.srate,
    head('ONTVANGER'), I.afil, I.smode, I.ts, I.agc, I.nb, I.nr, I.nrl, I.notch, I.notchf, I.bc, I.sql, I.pitch, I.de, I.dv, I.out,
    head('SCOPE'), I.pal, I.spd, I.ref, I.rng, I.avg, I.lab, I.marks,
    head('OVERIG'), I.clk, I.keys, I.beep, I.cal, I.rst];
}
function fmtMHz(hz) { return (hz < 1e6 ? (hz / 1e3) + ' kHz' : (hz / 1e6).toFixed(hz % 1e6 ? 1 : 0) + ' MHz').replace('.', ','); }
function menuOpen(kind) { MENU.open = kind; const it = menuItems(kind); MENU.sel = it[0].head ? 1 : 0; MENU.top = 0; }
function menuClose() { MENU.open = null; }
function menuMove(d) {
  if (!MENU.open || MENU.open === 'func') return;
  const it = menuItems(MENU.open), n = it.length; let s = MENU.sel;
  do { s = clamp(s + d, 0, n - 1); } while (it[s].head && s > 0 && s < n - 1);
  if (it[s].head) s = MENU.sel; MENU.sel = s;
  const rows = 8; if (MENU.sel < MENU.top + 1) MENU.top = Math.max(0, MENU.sel - 1); if (MENU.sel >= MENU.top + rows) MENU.top = MENU.sel - rows + 1;
}
/* fromDial: turned with the main dial. Items marked noDial (switching the signal source opens the USB
 * chooser) only react to the ◀ / ▶ soft keys, a tap or the arrow keys, never to an accidental dial turn. */
function menuTurn(d, fromDial) {
  if (!MENU.open || MENU.open === 'func') return;
  const it = menuItems(MENU.open)[MENU.sel];
  if (!it || it.head || it.ro) return;
  if (fromDial && it.noDial) { tftPop(it.n.toUpperCase(), 'druk ◀ / ▶ om te wisselen'); return; }
  it.step(d); S.dirtyUI = true; saveState();
}

/* ---------------------------------------------------------------- drawing */
function drawTopBar(g) {
  const grad = g.createLinearGradient(0, 0, 0, 27); grad.addColorStop(0, '#4a8fe0'); grad.addColorStop(1, '#1d5aa8');
  rr(g, 1, 2, 78, 26, 3); g.fillStyle = grad; g.fill(); g.strokeStyle = '#8fb8ec'; g.lineWidth = 0.8; g.stroke();
  tx(g, modeText(), 40, 21, S.mode === 'dv' ? 14 : 17, '#fff', 'center', 700);
  hit(0, 0, 84, 30, modeNext, 'mode');
  // source badge between the mode box and the FIL box
  const rtl = SRC.kind === 'rtl', bx = 92;
  rr(g, bx, 7, 40, 16, 3); g.fillStyle = rtl ? '#13532e' : '#5a4310'; g.fill(); g.strokeStyle = rtl ? '#46d27f' : '#ffc34d'; g.lineWidth = 1; g.stroke();
  tx(g, rtl ? 'RTL' : 'SIM', bx + 20, 19, 11, rtl ? '#9dffc4' : '#ffd36b', 'center', 700);
  hit(bx - 2, 2, 46, 26, () => { tftPop('BRON', rtl ? 'RTL-SDR · ' + (RTL.tunerName || '') : 'SIMULATIE'); }, 'src');
  // FIL box (position as on the photographed screen)
  rr(g, 145, 2, 52, 26, 3); g.fillStyle = '#0a0d14'; g.fill(); g.strokeStyle = '#cfd6e4'; g.lineWidth = 1.1; g.stroke();
  tx(g, 'FIL' + (S.fil + 1), 171, 20, 15, '#fff', 'center', 600);
  hit(141, 0, 60, 30, filNext, 'fil');
  // status tags
  const tags = [];
  if (S.fine) tags.push(['FIJN', 1]);
  if (S.scan) tags.push([AS.on ? 'AUTOSCAN' : 'SCAN', 1]); if (S.prioOn) tags.push(['PRIO', 1]);
  tags.push(['AGC-' + (S.agc === 'OFF' ? 'OFF' : S.agc), 0]);
  if (S.preatt > 0 && PREATT[S.preatt]) tags.push([PREATT[S.preatt].tag, S.preatt === 1 ? 1 : 0]);
  if (S.nb) tags.push(['NB' + S.nb, 1]); if (S.nr) tags.push(['NR', 1]); if (S.notch) tags.push(['NOTCH', 1]); if (S.bc) tags.push(['ANF', 1]);
  if (S.sql) tags.push(['SQL', 1]); if (S.mch) tags.push(['M-CH', 1]); if (S.lock) tags.push(['LOCK', 1]); if (S.plock) tags.push(['P.LOCK', 1]); if (S.sleep) tags.push(['SLP' + S.sleep, 1]);
  if (M.ovf > 0.002) tags.push(['OVF', 2]); if (M.buf) tags.push(['BUF', 2]);
  let x = 204;
  if (S.expand) {      // enlarged scope: no frequency row, so the frequency stands before the tags, and warnings go first
    const f = fmtFreq(S.f); tx(g, f, x, 21, 17, S.oor ? '#ff8a7a' : '#fff', 'left', 600); x += g.measureText(f).width + 7;
    tags.sort((a, b) => (b[1] === 2) - (a[1] === 2));
  }
  const clk = clockText(); g.font = '600 17px ' + TFONT;      // the tags end before the clock, at the same place all day (9:05 is narrower than 10:05)
  const end = TW - 3 - Math.max(g.measureText('00:00').width, g.measureText(clk).width) - 4;
  g.font = '600 8.5px ' + TFONT;
  for (const [t, on] of tags) {
    const w = g.measureText(t).width + 8; if (x + w > end) break;
    rr(g, x, 9, w, 12, 2); g.fillStyle = on === 2 ? '#9b1c1c' : on ? '#1f5fae' : '#23272f'; g.fill();
    tx(g, t, x + w / 2, 18, 8.5, on ? '#fff' : '#9aa3b4', 'center', 600); x += w + 3;
  }
  tx(g, clk, TW - 3, 21, 17, '#fff', 'right', 600);
}
function drawRow2(g) {
  const mx = 4, mw = 118, lvl = clamp(dbu(M.dbm), 0, 80), pk = clamp(dbu(M.peak), 0, 80), X = v => mx + v / 80 * mw;
  for (const v of [0, 20, 40, 60]) { tx(g, String(v), X(v), 41, 9, '#d4dae6', 'center', 500); g.fillStyle = '#7f8899'; g.fillRect(X(v) - 0.5, 43, 1, 4); }
  for (let v = 10; v <= 80; v += 20) { g.fillStyle = '#5a6272'; g.fillRect(X(v) - 0.5, 44, 1, 3); }
  g.fillStyle = '#0d1018'; g.fillRect(mx, 48, mw, 9);
  const bg = g.createLinearGradient(mx, 0, mx + mw, 0); bg.addColorStop(0, '#59c7ff'); bg.addColorStop(0.75, '#2b7ff0'); bg.addColorStop(1, '#ff6a3c');
  g.fillStyle = bg; g.fillRect(mx, 48, X(lvl) - mx, 9);
  g.fillStyle = '#ffb020'; g.fillRect(X(pk) - 1, 47, 2, 11);
  tx(g, (S.oor ? '--' : lvl.toFixed(1)), 78, 69, 13, '#fff', 'right', 600); tx(g, 'dBµ', 80, 69, 10, '#c8d0e0', 'left', 500);
  hit(0, 31, 128, 40, () => tftPop('S-METER', (M.dbm).toFixed(1) + ' dBm' + (SRC.kind === 'rtl' ? ' (indicatief)' : '')), 'meter');
  const s = fmtFreq(S.f), p = s.lastIndexOf('.'), big = s.slice(0, p), small = s.slice(p);
  g.font = '500 35px ' + TFONT; const wb = g.measureText(big).width;
  tx(g, big, 134, 65, 35, S.oor ? '#ff8a7a' : '#fff', 'left', 500); tx(g, small, 134 + wb, 65, 25, S.oor ? '#ff8a7a' : '#e7ebf3', 'left', 500);
  hit(130, 31, 262, 42, openFreqDialog, 'freq');
  const [gr, ch] = memLabel();
  tx(g, S.memMode ? 'MEMO' : 'VFO ' + S.act, TW - 3, 42, 11, '#fff', 'right', 600);
  tx(g, gr, TW - 30, 67, 13, S.memMode ? '#ffd36b' : '#c8d0e0', 'right', 500); tx(g, ch, TW - 3, 67, 22, S.memMode ? '#ffd36b' : '#fff', 'right', 600);
  hit(398, 31, 53, 40, memToggle, 'vfo');
}
function drawHeader(g, L) {
  const y = L.hdrY, h = 12;
  g.fillStyle = '#2d3138'; g.fillRect(0, y, TW, h);
  rr(g, 3, y + 1, 29, h - 2, 2); g.fillStyle = S.hold ? '#e8c01a' : '#555b66'; g.fill();
  tx(g, 'HOLD', 17.5, y + 9.5, 8, S.hold ? '#000' : '#d0d5de', 'center', 700);
  hit(0, y, 34, h, () => { S.hold = !S.hold; }, 'hold');
  const run = !S.hold; tx(g, run ? '▶▶▶' : '❚❚', 36, y + 9.5, 8, run ? '#37b6ff' : '#ffb020', 'left', 700);
  let title = 'SPECTRUM SCOPE', col = '#fff';
  if (S.mode === 'dv') { const inf = dvInfo(); if (SRC.kind !== 'sim') { title = 'DV alleen in simulatie'; col = '#ffb020'; } else if (inf) { title = DV_NAME[S.dv] + '  ' + inf; col = '#7dff9c'; } else title = DV_NAME[S.dv] + '  — geen signaal'; }
  if (S.scView === 'af') title = 'AF-SCOPE';
  tx(g, title, 226, y + 9.5, 9.5, col, 'center', 700);
  const cw = 38; rr(g, 280, y + 1, cw, h - 2, 2); g.fillStyle = S.sc.center ? '#2a79d4' : '#6b5b1f'; g.fill();
  tx(g, S.sc.center ? 'CENTER' : 'FIX', 280 + cw / 2, y + 9.5, 8, '#fff', 'center', 700);
  hit(280, y, cw, h, centFix, 'cf');
  tx(g, 'Grid', 340, y + 9.5, 8.5, '#c8d0e0', 'left', 500);
  tx(g, spanLabel(S.sc.span / 10) + '/' + (S.range >= 100 ? 20 : 10) + 'dB', TW - 4, y + 9.5, 9, '#fff', 'right', 600);
  hit(336, y, 115, h, spanNext, 'grid');
}
function drawScope(g, L, spec) {
  const tv = tvView(), W = TW, X = f => (f - tv.vs) / tv.span * W;
  T.scopeRect = { x: 0, y: L.scY, w: W, h: L.scH };
  g.fillStyle = '#04050a'; g.fillRect(0, L.scY, W, L.scH);
  const div = tv.span / 10;
  if (S.scView === 'af') drawAf(g, L);
  else {
    if (L.wh) {
      const top = S.marks && !L.sh ? 13 : 0, wy = L.wy + top + (S.marks ? markBar(8) : 0), wh = L.wy + L.wh - wy;      // without a spectrum the range labels stand above the bar
      g.imageSmoothingEnabled = true; g.drawImage(T.wf, 0, 0, WFN, wh * TK, 0, wy, W, wh);
      if (S.marks) drawMarks(g, { x: 0, y: L.wy + top, w: W, h: L.wh - top - 11, lo: tv.vs, span: tv.span, size: 8, font: TFONT });
    }
    if (L.sh) {
      const sy = L.scY, sh = L.sh, ref = scopeRef(), rng = S.range, y0 = db => sy + clamp((ref - db) / rng * sh, 0, sh);
      g.strokeStyle = 'rgba(190,200,220,.28)'; g.lineWidth = 1; g.beginPath();
      const dbStep = sh < 80 ? 20 : 10;
      for (let db = ref; db > ref - rng; db -= dbStep) { const y = Math.round(sy + (ref - db) / rng * sh) + 0.5; g.moveTo(0, y); g.lineTo(W, y); }
      for (let i = 1; i < 10; i++) { const x = Math.round(i * W / 10) + 0.5; g.moveTo(x, sy); g.lineTo(x, sy + sh); }
      g.stroke();
      const N = spec.length, fg = g.createLinearGradient(0, sy, 0, sy + sh); fg.addColorStop(0, 'rgba(140,180,240,.75)'); fg.addColorStop(1, 'rgba(30,60,130,.18)');
      g.beginPath(); g.moveTo(0, sy + sh);
      for (let i = 0; i < N; i += 2) g.lineTo((i + 0.5) / N * W, y0(Math.max(spec[i], spec[i + 1])));
      g.lineTo(W, sy + sh); g.closePath(); g.fillStyle = fg; g.fill();
      g.beginPath(); for (let i = 0; i < N; i += 2) { const x = (i + 0.5) / N * W, y = y0(Math.max(spec[i], spec[i + 1])); if (i) g.lineTo(x, y); else g.moveTo(x, y); }
      g.strokeStyle = '#e3eeff'; g.lineWidth = 1; g.stroke();
    }
    const pb = rfPassband(), x1 = X(pb[0]), x2 = X(pb[1]), xr = X(S.f), bt = L.scY, bh = L.sh + L.wh;
    g.fillStyle = 'rgba(255,255,255,.10)'; g.fillRect(x1, bt, Math.max(1, x2 - x1), bh);
    g.fillStyle = '#fff'; g.fillRect(Math.round(xr) - 0.5, bt, 1.2, bh);
    g.beginPath(); g.moveTo(xr - 4, bt); g.lineTo(xr + 4, bt); g.lineTo(xr, bt + 6); g.closePath(); g.fillStyle = '#ff3b30'; g.fill();
    if (S.sc.center) { tx(g, '-' + spanLabel(tv.span / 2), 3, bt + 10, 9, '#fff', 'left', 600); tx(g, '+' + spanLabel(tv.span / 2), W - 3, bt + 10, 9, '#fff', 'right', 600); }
    else { tx(g, fmtFreq(tv.vs), 3, bt + 10, 9, '#fff', 'left', 600); tx(g, fmtFreq(tv.vs + tv.span), W - 3, bt + 10, 9, '#fff', 'right', 600); }
    const ay = L.scY + L.scH - 2;
    for (let i = 1; i < 10; i++) {
      const x = i * W / 10, off = (i - 5) * div, f = tv.vs + i * div;
      const label = S.sc.center ? (off === 0 ? '0' : offLabel(Math.round(off * 100) / 100)) : (f / 1000).toFixed(div < 1 ? 4 : div < 10 ? 3 : 2);
      tx(g, label, x + 0.7, ay + 0.7, 9, '#000', 'center', 600); tx(g, label, x, ay, 9, '#fff', 'center', 600);      // no shadowBlur: very slow
    }
    if (S.labels && SRC.kind === 'sim' && tv.span <= 200) {
      g.font = '600 8px ' + TFONT; g.textAlign = 'left'; let n = 0;
      for (const st of SCENE) { if (!st.lab || st.f < tv.vs || st.f > tv.vs + tv.span) continue; const x = X(st.f), yy = L.scY + (S.marks && !L.sh ? 27 : 13) + (n % 3) * 10; g.fillStyle = 'rgba(0,0,0,.6)'; g.fillRect(x, yy, g.measureText(st.lab).width + 4, 9); g.fillStyle = '#ffe08a'; g.fillText(st.lab, x + 2, yy + 7.5); if (++n > 12) break; }
    }
  }
  if (S.oor) {
    g.fillStyle = 'rgba(40,0,0,.78)'; g.fillRect(40, L.scY + L.scH / 2 - 20, W - 80, 40);
    tx(g, 'BUITEN BEREIK', W / 2, L.scY + L.scH / 2 - 3, 15, '#ff8a7a', 'center', 700);
    tx(g, 'tuner ' + (RTL.tunerName || '') + ': ' + RTL.ranges().map(([a, b]) => fmtMHz(a) + '–' + fmtMHz(b)).join(', '), W / 2, L.scY + L.scH / 2 + 13, 9.5, '#ffd0c8', 'center', 600);
  } else if (!S.power) {
    if ((performance.now() % 1600) < 1000) { g.fillStyle = 'rgba(0,0,0,.65)'; g.fillRect(70, L.scY + L.scH / 2 - 12, W - 140, 24); tx(g, 'Druk op POWER voor geluid', W / 2, L.scY + L.scH / 2 + 5, 12, '#ffd36b', 'center', 700); }
  }
}
function drawAf(g, L) {
  const y0 = L.scY, h1 = L.scH * 0.55;
  g.strokeStyle = 'rgba(190,200,220,.22)'; g.lineWidth = 1; g.beginPath();
  for (let i = 1; i < 5; i++) { const x = Math.round(i * TW / 5) + 0.5; g.moveTo(x, y0); g.lineTo(x, y0 + L.scH); } g.stroke();
  tx(g, 'AF-spectrum 0 – 4 kHz', 4, y0 + 10, 9, '#fff', 'left', 600); tx(g, 'Oscilloscoop', 4, y0 + h1 + 10, 9, '#fff', 'left', 600);
  if (!A.an || !S.power) { tx(g, 'geen audio (POWER uit)', TW / 2, y0 + L.scH / 2, 11, '#9aa3b4', 'center', 600); return; }
  const fb = A.fbuf, tb = A.tbuf; A.an.getFloatFrequencyData(fb); A.an.getFloatTimeDomainData(tb);
  const bh = A.ctx.sampleRate / A.an.fftSize, n = 180, bw = TW / n; g.fillStyle = '#58b6ff';
  for (let i = 0; i < n; i++) { const k = Math.round(i / n * 4000 / bh), v = clamp((fb[k] + 100) / 80, 0, 1) * (h1 - 14); g.fillRect(i * bw, y0 + h1 - v, Math.max(1, bw - 0.3), v); }
  const my = y0 + h1 + (L.scH - h1) / 2; g.beginPath();
  for (let i = 0; i < 300; i++) { const x = i / 300 * TW, y = my - clamp(tb[i * 2] * 2, -1, 1) * (L.scH - h1) * 0.42; if (i) g.lineTo(x, y); else g.moveTo(x, y); }
  g.strokeStyle = '#7dff9c'; g.stroke();
}
function drawMenu(g) {
  const items = menuItems(MENU.open), rows = 8, y0 = 30, rh = 22;
  g.fillStyle = 'rgba(6,10,20,.97)'; g.fillRect(0, y0, TW, 201);
  g.fillStyle = '#2d3138'; g.fillRect(0, y0, TW, 12);
  tx(g, MENU.open === 'quick' ? 'QUICK MENU' : 'MENU', 6, y0 + 9.5, 9.5, '#fff', 'left', 700);
  tx(g, (MENU.sel + 1) + ' / ' + items.length, TW - 6, y0 + 9.5, 9, '#c8d0e0', 'right', 600);
  for (let r = 0; r < rows; r++) {
    const i = MENU.top + r, it = items[i]; if (!it) break; const y = y0 + 14 + r * rh, sel = i === MENU.sel;
    if (it.head) { g.fillStyle = '#18202e'; g.fillRect(0, y, TW, rh - 1); tx(g, '— ' + it.n + ' —', 8, y + 15, 10.5, '#7fb2ff', 'left', 700); continue; }
    g.fillStyle = sel ? '#1f5fae' : (r % 2 ? '#0c1220' : '#0a0e18'); g.fillRect(0, y, TW, rh - 1);
    tx(g, it.n, 8, y + 15, 11.5, it.ro ? '#b9c2d3' : '#fff', 'left', 600);
    let v = String(it.get()); g.font = '600 11.5px ' + TFONT; while (g.measureText(v).width > 190 && v.length > 4) v = v.slice(0, -2) + '…';
    tx(g, v, TW - (it.ro ? 10 : 60), y + 15, 11.5, sel ? '#fff' : it.ro ? '#9fd4ff' : '#ffd36b', 'right', 600);
    if (!it.ro) { tx(g, '◀', TW - 50, y + 15, 12, '#9fc3ff', 'center', 700); tx(g, '▶', TW - 14, y + 15, 12, '#9fc3ff', 'center', 700); }
    hit(0, y, TW - 100, rh - 1, () => { MENU.sel = i; if (it.act) it.step(); }, 'mrow:' + i);
    if (!it.ro) hit(TW - 100, y, 100, rh - 1, null, 'marrow:' + i);
  }
}
function drawPop(g) {
  const p = T.pop; if (!p) return; const age = performance.now() - p.t; if (age > 1800) { T.pop = null; return; }
  const w = 220, h = p.v == null ? 38 : 50, x = (TW - w) / 2, y = 186 - (p.v == null ? 0 : 8);
  g.globalAlpha = age > 1400 ? (1800 - age) / 400 : 1;
  rr(g, x, y, w, h, 5); g.fillStyle = 'rgba(8,16,36,.96)'; g.fill(); g.strokeStyle = '#4da3ff'; g.lineWidth = 1.2; g.stroke();
  tx(g, p.label, x + 10, y + 15, 10, '#9fc3ff', 'left', 700);
  let t = String(p.text); g.font = '700 16px ' + TFONT; while (g.measureText(t).width > w - 20 && t.length > 4) t = t.slice(0, -2) + '…';
  tx(g, t, x + w - 10, y + 30, 16, '#fff', 'right', 700);
  if (p.v != null) { g.fillStyle = '#1a2133'; g.fillRect(x + 10, y + h - 12, w - 20, 5); g.fillStyle = '#4da3ff'; g.fillRect(x + 10, y + h - 12, (w - 20) * clamp(p.v, 0, 1), 5); }
  g.globalAlpha = 1;
}
function drawSoft(g) {
  const keys = MENU.open && MENU.open !== 'func' ? MENU_SOFT : softPages()[S.page], y = 231, h = 27, w = TW / 5;
  for (let i = 0; i < 5; i++) {
    const k = keys[i], x = i * w, on = k.on && k.on(), pressed = T.press === i;
    const gr = g.createLinearGradient(0, y, 0, y + h); gr.addColorStop(0, pressed ? '#566a86' : on ? '#2f6fc0' : '#4d5159'); gr.addColorStop(0.5, pressed ? '#3d4f69' : on ? '#1d4f9a' : '#2f3238'); gr.addColorStop(1, on ? '#123a78' : '#1b1d21');
    rr(g, x + 1.5, y + 1, w - 3, h - 2, 3); g.fillStyle = gr; g.fill(); g.strokeStyle = '#000'; g.lineWidth = 1; g.stroke();
    tx(g, k.n, x + w / 2, y + 18.5, k.cls === 'pg' ? 14 : 12.5, '#fff', 'center', 600);
    hit(x, y, w, h, () => { k.click(); S.dirtyUI = true; }, 'soft' + i);
  }
}
function drawTft(spec) {
  const L = T.lay = tftLayout(), g = T.cx;
  g.setTransform(TK, 0, 0, TK, 0, 0);
  g.fillStyle = '#000'; g.fillRect(0, 0, TFT_RECT.w, TFT_RECT.h);
  g.setTransform(TK, 0, 0, TK, OX * TK, OY * TK);
  T.hits.length = 0;
  const gr = g.createLinearGradient(0, 0, 0, 30); gr.addColorStop(0, '#1b1e24'); gr.addColorStop(1, '#0a0b0e'); g.fillStyle = gr; g.fillRect(0, 0, TW, 30);
  drawTopBar(g);
  if (L.row2) drawRow2(g);
  drawHeader(g, L);
  drawScope(g, L, spec);
  if (MENU.open === 'func') drawFunc(g); else if (MENU.open) drawMenu(g);
  drawPop(g);
  drawSoft(g);
}

/* ---------------------------------------------------------------- touch input */
function tftSnap(fk) { const ts = Math.max(S.ts, 0.001); return Math.round(Math.round(fk / ts) * ts * 1000) / 1000; }
function tftBind() {
  const cv = T.cv, pos = (e, r = cv.getBoundingClientRect()) => ({ x: (e.clientX - r.left) * TFT_RECT.w / r.width - OX, y: (e.clientY - r.top) * TFT_RECT.h / r.height - OY });
  const hitAt = p => { for (let i = T.hits.length - 1; i >= 0; i--) { const h = T.hits[i]; if (p.x >= h.x && p.x < h.x + h.w && p.y >= h.y && p.y < h.y + h.h) return h; } return null; };
  const inScope = p => !MENU.open && T.scopeRect && p.y >= T.scopeRect.y && p.y < T.scopeRect.y + T.scopeRect.h && !hitAt(p);
  cv.addEventListener('pointerdown', e => {
    try { cv.setPointerCapture(e.pointerId); } catch (er) { /* pointer already gone */ } const rect = cv.getBoundingClientRect(), p = pos(e, rect);
    T.down = { p, rect, moved: false, f0: S.f, st0: S.sc.start, scope: inScope(p), h: hitAt(p) };
    if (p.y >= 231) T.press = Math.min(4, Math.floor(p.x / (TW / 5)));
  });
  cv.addEventListener('pointermove', e => {
    const d = T.down; if (!d || !d.scope || S.plock) return; const p = pos(e, d.rect), dx = p.x - d.p.x;
    if (!d.moved && Math.abs(dx) < 5) return; d.moved = true;
    const sc = S.sc;
    if (sc.center) { if (!S.lock) setFreq(tftSnap(d.f0 - dx / TW * sc.span), { fromScope: true }); }
    else { sc.start = d.st0 - dx / TW * sc.span; pushParams(); }
  });
  const end = e => {
    const d = T.down; T.down = null; T.press = -1; if (!d || e.type === 'pointercancel') return;
    const p = pos(e, d.rect);      // where the screen was on press: a bar appearing above it moves the page
    if (S.plock) { toast('Paneel vergrendeld (P.LOCK)'); return; }
    keyBeep();
    if (d.scope) { if (!d.moved) { const tv = tvView(); setFreq(tftSnap(tv.vs + p.x / TW * tv.span), { fromScope: true }); } return; }
    const h = hitAt(p);
    if (h && h.tag && h.tag.startsWith('marrow:')) { MENU.sel = +h.tag.slice(7); menuTurn(p.x < TW - 50 ? -1 : 1); return; }
    // compare by tag: drawTft makes new hit objects for every picture, also while the button is down
    if (h && h.fn && d.h && h.tag === d.h.tag) { h.fn(); S.dirtyUI = true; }
  };
  cv.addEventListener('pointerup', end); cv.addEventListener('pointercancel', end);
  cv.addEventListener('wheel', e => {
    e.preventDefault();
    if (MENU.open && MENU.open !== 'func') { menuMove(e.deltaY > 0 ? 1 : -1); return; }
    spanStep(e.deltaY > 0 ? 1 : -1);
  }, { passive: false });
}

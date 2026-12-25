'use strict';
/* scene.js - the synthetic "air" used by the SIM source: a deterministic list of fictional stations
 * from 10 kHz to 3 GHz (broadcast AM/FM, air band, marine, amateur HF/VHF/UHF, PMR, digital voice,
 * data carriers). Frequencies in kHz, power in dBm at the antenna. Loaded in the main thread (labels)
 * and in the workers (sim-worker: synthesis, dsp-worker: simulated DV decoding). */
const MORSE = {
  A: '.-', B: '-...', C: '-.-.', D: '-..', E: '.', F: '..-.', G: '--.', H: '....', I: '..', J: '.---', K: '-.-', L: '.-..',
  M: '--', N: '-.', O: '---', P: '.--.', Q: '--.-', R: '.-.', S: '...', T: '-', U: '..-', V: '...-', W: '.--', X: '-..-',
  Y: '-.--', Z: '--..', 0: '-----', 1: '.----', 2: '..---', 3: '...--', 4: '....-', 5: '.....', 6: '-....', 7: '--...',
  8: '---..', 9: '----.', '/': '-..-.', '?': '..--..'
};

function mulberry32(a) {
  return function () {
    a |= 0; a = a + 0x6D2B79F5 | 0;
    let t = Math.imul(a ^ a >>> 15, 1 | a);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}

/* returns {pat: boundaries[], plen} - segments alternate ON/OFF starting with ON */
function morsePattern(text, wpm) {
  const u = 1.2 / wpm, dur = [];
  const pushOn = d => dur.push(d);
  const pushOff = d => { if (dur.length % 2 === 0) dur.push(0); dur.push(d); };
  // dur alternates on,off,on,off ... ; make sure it starts with ON
  const words = text.toUpperCase().split(/\s+/).filter(Boolean);
  words.forEach((w, wi) => {
    [...w].forEach((ch, ci) => {
      const code = MORSE[ch]; if (!code) return;
      [...code].forEach((el, ei) => {
        if (dur.length % 2 === 1) { /* last was ON, need OFF first */ }
        pushOn(el === '.' ? u : 3 * u);
        if (ei < code.length - 1) dur.push(u);
      });
      if (ci < w.length - 1) dur.push(3 * u);
    });
    if (wi < words.length - 1) dur.push(7 * u);
  });
  dur.push(2.5 + 4 * u);                // pause before repeating
  if (dur.length % 2 === 1) dur.push(u); // keep ON/OFF pairs
  const pat = [0]; let acc = 0;
  for (const d of dur) { acc += d; pat.push(acc); }
  return { pat, plen: acc };
}

const BAND_PLAN = {
  // ham bands: [start, end, ssb sideband, cwEnd, ft8 dial]
  160: { a: 1810, b: 1880, sb: -1, cw: 1840, ft8: 1840 },
  80: { a: 3500, b: 3800, sb: -1, cw: 3570, ft8: 3573, ssb0: 3600 },
  60: { a: 5351.5, b: 5366.5, sb: 1, cw: 5358, ft8: 5357 },
  40: { a: 7000, b: 7200, sb: -1, cw: 7040, ft8: 7074, ssb0: 7080 },
  30: { a: 10100, b: 10150, sb: 1, cw: 10130, ft8: 10136 },
  20: { a: 14000, b: 14350, sb: 1, cw: 14070, ft8: 14074, ssb0: 14125 },
  17: { a: 18068, b: 18168, sb: 1, cw: 18095, ft8: 18100, ssb0: 18110 },
  15: { a: 21000, b: 21450, sb: 1, cw: 21070, ft8: 21074, ssb0: 21150 },
  12: { a: 24890, b: 24990, sb: 1, cw: 24915, ft8: 24915, ssb0: 24930 },
  10: { a: 28000, b: 29150, sb: 1, cw: 28070, ft8: 28074, ssb0: 28300 }
};

const WORDS = ['Aurora', 'Meridian', 'Polar', 'Delta', 'Coast', 'Summit', 'Harbor', 'Prairie', 'Lantern', 'Orbit',
  'Cascade', 'Zephyr', 'Nimbus', 'Vertex', 'Marlin', 'Quartz', 'Ember', 'Tundra', 'Falcon', 'Willow'];

function buildScene() {
  const R = mulberry32(20261206);
  const rnd = (a, b) => a + (b - a) * R();
  const pick = arr => arr[Math.floor(R() * arr.length)];
  const S = [];
  const add = o => {
    o.seed = Math.floor(R() * 1e9);
    o.q1 = rnd(9, 45); o.q2 = rnd(1.3, 4); o.ph1 = rnd(0, 6.28); o.ph2 = rnd(0, 6.28);
    S.push(o); return o;
  };
  const call = () => 'XQ' + Math.floor(rnd(0, 10)) + String.fromCharCode(65 + Math.floor(R() * 26), 65 + Math.floor(R() * 26), 65 + Math.floor(R() * 26));
  const bcName = () => 'Sim Radio ' + pick(WORDS);

  // Guaranteed stations around the default start frequency (7.1 MHz LSB)
  add({ type: 'ssb', f: 7135.0, sb: -1, p: -66, f0: 118, duty: 0.7, turn: 9, lab: 'LSB QSO' });
  add({ type: 'ssb', f: 7137.2, sb: -1, p: -78, f0: 165, duty: 0.55, turn: 13, lab: 'LSB QSO' });
  add({ type: 'cw', f: 7032.0, p: -72, wpm: 18, msg: 'CQ CQ DE XQ1ABC XQ1ABC K', lab: 'CW XQ1ABC' });
  add({ type: 'am', f: 7290, p: -62, prog: 'music', key: 2, lab: 'Sim Radio Meridian' });

  // LW / MW broadcast
  for (let f = 153; f <= 279; f += 9) if (R() < 0.55) add({ type: 'am', f, p: rnd(-96, -66), prog: R() < 0.6 ? 'music' : 'voice', f0: rnd(95, 130), key: Math.floor(rnd(0, 12)), lab: bcName() });
  for (let f = 531; f <= 1602; f += 9) if (R() < 0.7) add({ type: 'am', f, p: rnd(-100, -52), prog: R() < 0.6 ? 'music' : 'voice', f0: rnd(95, 130), key: Math.floor(rnd(0, 12)), lab: bcName() });

  // short-wave broadcast bands
  const bc = [[2300, 2495], [3200, 3400], [3900, 4000], [4750, 5060], [5900, 6200], [7200, 7450], [9400, 9900], [11600, 12100],
    [13570, 13870], [15100, 15800], [17480, 17900], [18900, 19020], [21450, 21850], [25670, 26100]];
  for (const [a, b] of bc) for (let f = a + 5; f < b - 3; f += 5) if (R() < 0.55) {
    add({ type: 'am', f, p: rnd(-104, -60), prog: R() < 0.55 ? 'music' : 'voice', f0: rnd(95, 135), turn: 20, duty: 0.8, key: Math.floor(rnd(0, 12)), lab: bcName() });
  }

  // amateur bands
  for (const key of Object.keys(BAND_PLAN)) {
    const bp = BAND_PLAN[key];
    const ncw = 3 + Math.floor(R() * 4);
    for (let i = 0; i < ncw; i++) {
      const c = call();
      const f = bp.a + 2 + R() * (bp.cw - bp.a - 8);
      add({ type: 'cw', f, p: rnd(-108, -64), wpm: Math.floor(rnd(14, 30)), msg: pick(['CQ CQ DE ' + c + ' ' + c + ' K', 'CQ TEST ' + c, c + ' 599 TU 73', 'QRZ? DE ' + c + ' K']), lab: 'CW ' + c });
    }
    add({ type: 'cw', f: bp.cw - 2.0 + (bp.cw > 10000 ? 0 : 1), p: rnd(-95, -75), wpm: 12, msg: 'VVV VVV DE XQ0BCN XQ0BCN', lab: 'Beacon XQ0BCN' });
    // FT8 ladder
    const slotOffsets = [];
    for (let i = 0; i < 9; i++) add({ type: 'ft8', f: bp.ft8, base: 250 + i * 290 + rnd(0, 120), slot: i & 1, p: rnd(-108, -72), lab: i === 0 ? 'FT8' : '' });
    // SSB QSOs
    if (bp.ssb0) {
      const n = 4 + Math.floor(R() * 5);
      for (let i = 0; i < n; i++) {
        const f = bp.ssb0 + i * (bp.b - bp.ssb0) / (n + 1) * (0.6 + R() * 0.7) + 1;
        if (f > bp.b - 3) continue;
        add({ type: 'ssb', f: Math.round(f * 2) / 2, sb: bp.sb, p: rnd(-108, -58), f0: rnd(95, 190), duty: rnd(0.45, 0.8), turn: rnd(6, 15), lab: 'SSB QSO' });
      }
    }
  }
  // CB band, AM + FM + a couple of SSB
  for (let f = 26965; f <= 27405; f += 10) if (R() < 0.5) add({ type: 'am', f, p: rnd(-100, -70), prog: 'voice', f0: rnd(100, 190), duty: rnd(0.3, 0.6), turn: rnd(5, 12), lab: 'CB' });
  add({ type: 'fm', f: 29110, p: -72, prog: 'voice', f0: 130, duty: 0.6, turn: 10, lab: 'FM simplex' });
  add({ type: 'fm', f: 28990, p: -85, prog: 'music', key: 5, lab: 'FM test tone' });
  // heterodyne carriers
  for (let i = 0; i < 10; i++) add({ type: 'carrier', f: Math.round(rnd(1800, 28000) * 10) / 10, p: rnd(-100, -78), lab: '' });

  // ===== v2: VHF / UHF / microwave (IC-R8600 covers 10 kHz - 3 GHz) =====
  const NAMES_FM = ['Meridian', 'Aurora', 'Delta', 'Polar', 'Coast', 'Orbit', 'Summit', 'Harbor', 'Lantern', 'Zephyr', 'Falcon', 'Willow'];
  // guaranteed stations around the default start frequency (100.000 MHz WFM)
  add({ type: 'fm', wide: true, bw: 180, f: 100000, p: -52, prog: 'music', key: 3, lab: 'Sim FM Meridian' });
  add({ type: 'fm', wide: true, bw: 180, f: 100200, p: -62, prog: 'voice', f0: 125, duty: 0.8, turn: 14, lab: 'Sim FM Aurora' });
  add({ type: 'fm', wide: true, bw: 180, f: 99800, p: -66, prog: 'music', key: 7, lab: 'Sim FM Delta' });
  // FM broadcast 87.5 - 108 MHz
  for (let f = 87600; f <= 107900; f += 100) if (R() < 0.42 && Math.abs(f - 100000) > 250)
    add({ type: 'fm', wide: true, bw: 180, f, p: rnd(-88, -46), prog: R() < 0.65 ? 'music' : 'voice', f0: rnd(100, 150), duty: 0.8, turn: 15, key: Math.floor(rnd(0, 12)), lab: 'Sim FM ' + pick(NAMES_FM) });
  // DAB-like blocks (broadband data, no audio)
  for (const f of [174928, 178352, 181936, 185360, 188928, 192352, 195936, 199360, 202928, 206352, 209936, 213360])
    if (R() < 0.55) add({ type: 'fm', wide: true, silent: true, bw: 1536, f, p: rnd(-84, -62), lab: 'DAB' });
  // air band 118 - 137 MHz (AM, 25 kHz grid)
  for (let f = 118000; f <= 136975; f += 25) if (R() < 0.11) add({ type: 'am', f, p: rnd(-104, -66), prog: 'voice', f0: rnd(105, 170), duty: 0.35, turn: 7, lab: R() < 0.5 ? 'Verkeersleiding' : 'Luchtverkeer' });
  add({ type: 'am', f: 118300, p: -74, prog: 'voice', f0: 140, duty: 0.7, turn: 6, lab: 'Verkeersleiding' });
  add({ type: 'am', f: 121500, p: -84, prog: 'voice', f0: 120, duty: 0.2, turn: 10, lab: 'Noodfrequentie' });
  // marine VHF
  for (let f = 156050; f <= 157425; f += 50) if (R() < 0.3) add({ type: 'fm', f, p: rnd(-104, -72), prog: 'voice', f0: rnd(110, 180), duty: 0.35, turn: 8, lab: 'Marifoon' });
  add({ type: 'fm', f: 156800, p: -78, prog: 'voice', f0: 130, duty: 0.4, turn: 9, lab: 'Marifoon kan.16' });
  add({ type: 'carrier', f: 161975, p: -90, lab: 'AIS' }); add({ type: 'carrier', f: 162025, p: -92, lab: 'AIS' });
  // PMR446 + digital variants
  for (let i = 0; i < 16; i++) if (R() < 0.35) add({ type: 'fm', f: 446006.25 + i * 12.5, p: rnd(-100, -72), prog: 'voice', f0: rnd(110, 200), duty: 0.4, turn: 7, lab: 'PMR446' });
  add({ type: 'fm', f: 446006.25, p: -74, prog: 'voice', f0: 150, duty: 0.6, turn: 7, lab: 'PMR446 kan.1' });
  // amateur 2 m / 70 cm / 23 cm
  add({ type: 'ssb', f: 144300, sb: 1, p: -92, f0: 120, duty: 0.6, turn: 11, lab: 'SSB 2m' });
  add({ type: 'ssb', f: 144280, sb: 1, p: -100, f0: 170, duty: 0.5, turn: 9, lab: 'SSB 2m' });
  add({ type: 'cw', f: 144412, p: -96, wpm: 14, msg: 'VVV DE XQ2BCN JO32', lab: 'Baken XQ2BCN' });
  for (let i = 0; i < 9; i++) add({ type: 'ft8', f: 144174, base: 300 + i * 300 + rnd(0, 100), slot: i & 1, p: rnd(-110, -90), lab: i === 0 ? 'FT8' : '' });
  for (const f of [145600, 145625, 145650, 145700, 145725, 145750, 145775, 145500, 145550]) add({ type: 'fm', f, p: rnd(-98, -70), prog: 'voice', f0: rnd(110, 190), duty: 0.45, turn: 8, lab: f === 145500 ? 'Oproepfrequentie' : 'Repeater' });
  for (const f of [430025, 430375, 431050, 433500, 433550, 438650, 439100, 439800]) add({ type: 'fm', f, p: rnd(-100, -70), prog: 'voice', f0: rnd(110, 190), duty: 0.4, turn: 8, lab: f === 433500 ? 'Simplex' : 'Repeater' });
  add({ type: 'ssb', f: 432200, sb: 1, p: -100, f0: 140, duty: 0.5, turn: 10, lab: 'SSB 70cm' });
  add({ type: 'cw', f: 1296100, p: -108, wpm: 12, msg: 'VVV DE XQ2BCN', lab: 'Baken 23cm' });
  // digital voice (D-STAR, P25, NXDN, dPMR, DCR)
  const DV = [['dstar', 145687.5, 'D-STAR'], ['dstar', 438650, 'D-STAR'], ['p25', 154250, 'P25'], ['p25', 463575, 'P25'], ['nxdn', 462550, 'NXDN'], ['nxdn', 450125, 'NXDN'],
    ['dpmr', 446103.125, 'dPMR'], ['dpmr', 446006.25 + 12.5 * 9, 'dPMR'], ['dcr', 477150, 'DCR'], ['dcr', 477250, 'DCR']];
  for (const [dig, f, lab] of DV) add({ type: 'fm', dig, f, p: rnd(-84, -66), prog: 'voice', f0: rnd(110, 190), duty: 0.65, turn: 9, lab });
  // cellular / data / wifi (broadband, no audio)
  for (let f = 925400; f < 959800; f += 2400) if (R() < 0.5) add({ type: 'fm', wide: true, silent: true, bw: 200, f, p: rnd(-86, -56), lab: 'GSM' });
  for (let f = 1805400; f < 1879800; f += 2800) if (R() < 0.5) add({ type: 'fm', wide: true, silent: true, bw: 200, f, p: rnd(-88, -60), lab: 'GSM' });
  for (const f of [2112500, 2127500, 2142500, 2157500]) add({ type: 'fm', wide: true, silent: true, bw: 3840, f, p: rnd(-84, -64), lab: 'UMTS' });
  for (const f of [2412000, 2437000, 2462000]) add({ type: 'fm', wide: true, silent: true, bw: 20000, f, p: rnd(-82, -70), lab: 'Wi-Fi' });
  add({ type: 'carrier', f: 1090000, p: -74, lab: 'ADS-B' }); add({ type: 'carrier', f: 1575420, p: -118, lab: 'GPS L1' });
  add({ type: 'carrier', f: 1296500, p: -112, lab: '' }); add({ type: 'carrier', f: 2400100, p: -98, lab: '' });
  // heterodyne carriers across VHF/UHF
  for (let i = 0; i < 14; i++) add({ type: 'carrier', f: Math.round(rnd(30000, 2900000)), p: rnd(-112, -86), lab: '' });

  // finalise: pre-compute morse patterns, sort and assign ids
  for (const s of S) {
    if (s.type === 'cw') {
      const m = morsePattern(s.msg, s.wpm);
      s.pat = m.pat; s.plen = m.plen; s.off = R() * m.plen;
    }
  }
  S.sort((a, b) => a.f - b.f);
  S.forEach((s, i) => { s.id = i; });
  return S;
}

if (typeof module !== 'undefined') module.exports = { buildScene, morsePattern, BAND_PLAN };

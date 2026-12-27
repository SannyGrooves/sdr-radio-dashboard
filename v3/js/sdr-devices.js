/* sdr-devices.js – what the antenna detector must know about each receiver. Nothing here talks to hardware.
 * via: 'usb' = the driver in the console, 'bridge' = through a program on this computer (tools/sdr-bridge.py).
 * MHz: ranges without the gaps; rate: S/s for the scan; use: part of the window that is not filtered off; gains in dB */
'use strict';

const RTL_G = [0.0, 0.9, 1.4, 2.7, 3.7, 7.7, 8.7, 12.5, 14.4, 15.7, 16.6, 19.7, 20.7, 22.9, 25.4, 28.0, 29.7, 32.8, 33.8, 36.4, 37.2, 38.6, 40.2, 42.1, 43.4, 43.9, 44.5, 48.0, 49.6];
const SDR_DEV = {
  r820t: { n: 'RTL-SDR met R820T/R820T2/R860', via: 'usb', mhz: [[24, 1766]], bits: 8, rate: 2.048e6, use: 0.8, gains: RTL_G, spur: 28.8 },
  r828d: { n: 'RTL-SDR met R828D', via: 'usb', mhz: [[24, 1766]], bits: 8, rate: 2.048e6, use: 0.8, gains: RTL_G, spur: 28.8 },
  v4: { n: 'RTL-SDR Blog V4', via: 'usb', mhz: [[0.5, 1766]], bits: 8, rate: 2.048e6, use: 0.8, gains: RTL_G, spur: 28.8 },
  e4000: { n: 'RTL-SDR met E4000', via: 'bridge', mhz: [[52, 1100], [1250, 2200]], bits: 8, rate: 2.048e6, use: 0.8, spur: 28.8 },
  fc0012: { n: 'RTL-SDR met FC0012', via: 'bridge', mhz: [[22, 948.6]], bits: 8, rate: 2.048e6, use: 0.8, spur: 28.8 },
  fc0013: { n: 'RTL-SDR met FC0013', via: 'bridge', mhz: [[22, 1100]], bits: 8, rate: 2.048e6, use: 0.8, spur: 28.8 },
  fc2580: { n: 'RTL-SDR met FC2580', via: 'bridge', mhz: [[146, 308], [438, 924]], bits: 8, rate: 2.048e6, use: 0.8, spur: 28.8 },
  hackrf: { n: 'HackRF One', via: 'bridge', usb: ['1d50:6089'], mhz: [[1, 6000]], bits: 8, rate: 8e6, use: 0.75 },
  airspy: { n: 'Airspy R2 / Mini', via: 'bridge', usb: ['1d50:60a1'], mhz: [[24, 1750]], bits: 12, rate: 6e6, use: 0.8 },
  airspyhf: { n: 'Airspy HF+ / Discovery', via: 'bridge', usb: ['03eb:800c'], mhz: [[0.0005, 31], [64, 260]], bits: 16, rate: 768e3, use: 0.8 },
  rsp: { n: 'SDRplay RSP', via: 'bridge', mhz: [[0.01, 2000]], bits: 12, rate: 6e6, use: 0.8 },
  lime: { n: 'LimeSDR', via: 'bridge', mhz: [[0.1, 3800]], bits: 12, rate: 8e6, use: 0.8 },
  pluto: { n: 'ADALM-PLUTO', via: 'bridge', mhz: [[325, 3800]], bits: 12, rate: 4e6, use: 0.8 }
};
/* the profile of the source that is connected. An unknown receiver works too, with what the source says about itself */
function sdrProfile(src) {
  const i = src.info(), t = String(i.tuner || '').toLowerCase();
  const id = i.dev || (i.v4 ? 'v4' : /r828d/.test(t) ? 'r828d' : /r820t|r860/.test(t) ? 'r820t' : /e4000|fc0012|fc0013|fc2580/.exec(t)?.[0]), p = SDR_DEV[id];
  const own = src.ranges && src.ranges();      // the source knows best: also direct sampling, or other firmware
  return { id: id || 'other', n: i.name || 'Onbekende ontvanger', via: 'bridge', bits: 8, use: 0.75, gains: null, spur: 0, ...p, rate: src.rate, hz: own && own.length ? own : (p ? p.mhz : []).map(r => r.map(f => f * 1e6)) };
}
/* overlapping ranges become one: with direct sampling an RTL-SDR gives 0.5 - 28.8 and 24 - 1766 MHz */
function sdrMerge(ranges) {
  const out = []; for (const [a, b] of ranges.slice().sort((x, y) => x[0] - y[0])) { const l = out.at(-1); if (l && a <= l[1]) l[1] = Math.max(l[1], b); else out.push([a, b]); }
  return out;
}
/* points of the FFT: at most 1.2 kHz apart at every sample rate, so narrow signals look the same on every receiver */
const sdrBins = rate => 2 ** Math.max(10, Math.ceil(Math.log2(rate / 1200)));
/* close (kHz) to a multiple of the crystal: probably made by the receiver itself */
const sdrSpur = (p, f, w) => !!p.spur && w < 5000 && f > 1000 && Math.abs(f / 1000 / p.spur - Math.round(f / 1000 / p.spur)) * p.spur * 1000 < 5;
/* duration of a scan in seconds; look: ms per window including tuning */
const sdrTime = (windows, look = 360, rounds = 1) => Math.round(windows * look * rounds / 1000);

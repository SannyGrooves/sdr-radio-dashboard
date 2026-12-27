'use strict';
/* ===========================================================================
 * usb-worker.js - reads the RTL-SDR in its own thread (WebUSB in a dedicated worker).
 * Drawing, garbage collection or a busy page can no longer delay the USB reads: the IQ blocks go
 * straight to dsp-worker.js over a MessagePort and never touch the main thread.
 * Runs the same RtlSource as the main-thread fallback; RtlUsb (source-rtl.js) is its remote control.
 *   in:   { id, op, args }                    out:  { id, val } | { id, err }
 *   out:  { ev, arg, st } for the RtlSource events ('tuned', 'lost', 'error', 'stats')
 *   out:  { log, args } warnings and errors, for the log of the page (log.js)
 * ========================================================================= */
if (/[?&]mock=/.test(self.location.search)) importScripts('../test/mock-usb.js');     // test only
importScripts('source-sim.js', 'source-rtl.js');

const R = new RtlSource();
const snap = () => ({ state: R.state, rate: R.rate, center: R.center, tunerName: R.tunerName, v4: R.v4, locked: R.locked });
const packErr = e => ({ name: e && e.name || 'Error', message: String(e && e.message || e), stage: e && e.stage, type: e && e.type,
  cause: e && e.cause ? String(e.cause.message || e.cause) : undefined });
for (const ev of ['tuned', 'lost', 'error', 'stats']) R.on(ev, a => self.postMessage({ ev, arg: ev === 'error' ? packErr(a) : a, st: snap() }));

for (const k of ['warn', 'error']) { const real = console[k]; console[k] = (...a) => { real.apply(console, a); self.postMessage({ log: k === 'error' ? 'fout' : 'let op', args: a.map(x => x instanceof Error ? packErr(x) : String(x)) }); }; }

/* the page asked the user for permission; here the same device is found again with getDevices() */
let found = null;
async function find(want) {
  found = null;
  if (!self.navigator.usb) return false;
  const list = (await self.navigator.usb.getDevices()).filter(d => d.vendorId === want.vendorId && d.productId === want.productId && (d.serialNumber || '') === want.serial);
  found = list[want.nth] || null;
  return !!found;
}
const OPS = {
  find,
  port: p => R.setPort(p),
  open: async cfg => { Object.assign(R, cfg); await R.open(found); },
  close: () => R.close(true),
  lost: reason => R.lost(reason),
  tune: c => { R.tune(c); },
  inflight: n => { R.inflight = n; if (R.isOpen()) R.startLoop(); },
  setRate: r => R.setRate(r), setGain: g => R.setGain(g), setPpm: p => R.setPpm(p), setBiasTee: on => R.setBiasTee(on), setDirect: on => R.setDirect(on)
};
self.onmessage = async e => {
  const { id, op, args } = e.data;
  try { const val = await OPS[op](...args); self.postMessage({ id, val, st: snap() }); }
  catch (err) { self.postMessage({ id, err: packErr(err), st: snap() }); }
};

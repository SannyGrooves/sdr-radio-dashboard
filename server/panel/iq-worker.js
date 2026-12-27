'use strict';
/* iq-worker.js - receives the samples of the dongle from the server (GET /iq) and hands them to dsp-worker.js, without the page in between.
 * A block: length (uint32), rate (uint32), centre frequency (float64), then the 8-bit samples; numbers little endian.
 *   in: { port } link to the DSP worker, { start }      out: { ev: 'data' | 'stats' | 'lost' } */
const HEAD = 16, MAX_QUEUE = 12;
let port = null, queued = 0, dropped = 0, bytes = 0, rate = 0, last = 0, since = 0, seen = false;

function block(buf, r, center) {
  last = performance.now(); if (r !== rate) { rate = r; bytes = 0; since = last; } bytes += buf.byteLength;
  if (!seen) { seen = true; since = last; bytes = 0; postMessage({ ev: 'data' }); }
  if (!port) return; if (queued >= MAX_QUEUE) { dropped++; return; }      // the DSP is behind: drop, never pile up delay
  queued++; port.postMessage({ type: 'iq', buf, fmt: 'u8', rate: r, center, src: 'rtl', t: performance.timeOrigin + last }, [buf]);
}
async function read() {
  const res = await fetch('/iq'); if (!res.ok) throw new Error('HTTP ' + res.status);
  const rd = res.body.getReader(), head = new Uint8Array(HEAD), hv = new DataView(head.buffer); let have = 0, body = null, fill = 0;
  for (;;) {
    const { done, value } = await rd.read(); if (done) return;
    for (let i = 0; i < value.length;) {
      if (!body) {
        const n = Math.min(HEAD - have, value.length - i); head.set(value.subarray(i, i + n), have); have += n; i += n;
        if (have === HEAD) { const len = hv.getUint32(0, true); if (!len || len > 1e6) throw new Error('unexpected data'); body = new Uint8Array(len); fill = have = 0; }
        continue;
      }
      const n = Math.min(body.length - fill, value.length - i); body.set(value.subarray(i, i + n), fill); fill += n; i += n;
      if (fill === body.length) { const b = body.buffer; body = null; block(b, hv.getUint32(4, true), hv.getFloat64(8, true)); }
    }
  }
}
function start() {
  last = performance.now(); let over = false; const lost = () => { if (over) return; over = true; clearInterval(t); postMessage({ ev: 'lost' }); };
  const t = setInterval(() => {
    const now = performance.now(); if (now - last > 4000) { lost(); return; }
    if (seen && now - since >= 1000) { postMessage({ ev: 'stats', arg: { rate: bytes / 2 / ((now - since) / 1000), nominal: rate, dropped, queued } }); bytes = 0; since = now; }
  }, 250);
  read().catch(e => console.warn(e)).then(lost);
}
onmessage = ({ data: m }) => {
  if (m.port) { const p = port = m.port; queued = 0; p.onmessage = () => { if (p === port) queued = Math.max(0, queued - 1); }; }
  if (m.start) start();
};

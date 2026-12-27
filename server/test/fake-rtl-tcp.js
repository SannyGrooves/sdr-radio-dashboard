#!/usr/bin/env node
'use strict';
/* fake-rtl-tcp.js - speaks the protocol of rtl_tcp, without a dongle (test only; SDR_RTL_TCP points to it).
 * On the air: FM broadcast on 100.3 MHz with a tone of 1000 Hz and on 101.5 MHz with 2000 Hz; the rest is noise.
 * While the file SDR_FAKE_GONE exists it behaves as if the dongle is unplugged. Received commands go to SDR_FAKE_LOG. */
const net = require('net'), fs = require('fs');
const arg = k => process.argv[process.argv.indexOf(k) + 1], gone = process.env.SDR_FAKE_GONE, log = process.env.SDR_FAKE_LOG;
const isGone = () => gone && fs.existsSync(gone); if (isGone()) { console.error('No supported devices found.'); process.exit(1); }
let rate = +arg('-s'), center = +arg('-f'), n = 0, t0 = Date.now(), sent = 0; const AIR = [[100.3e6, 1000], [101.5e6, 2000]], ph = [0, 0];
const srv = net.createServer(s => {
  const head = Buffer.alloc(12); head.write('RTL0'); head.writeUInt32BE(5, 4); head.writeUInt32BE(29, 8); s.write(head); t0 = Date.now(); sent = 0;
  s.on('error', () => {}); s.on('close', () => process.exit(0));
  let q = Buffer.alloc(0); s.on('data', d => { q = Buffer.concat([q, d]); while (q.length >= 5) { const c = q[0], v = q.readInt32BE(1); q = q.subarray(5); if (log) fs.appendFileSync(log, c + ' ' + v + '\n'); if (c === 1) center = v; if (c === 2 && v !== rate) { rate = v; t0 = Date.now(); sent = 0; } } });
  setInterval(() => {
    if (isGone()) process.exit(1);
    let due = Math.min(rate * 0.2, Math.floor((Date.now() - t0) / 1000 * rate - sent)); if (due < 1000) return; sent += due;
    const b = Buffer.alloc(2 * due);
    for (let i = 0; i < due; i++, n++) {
      let re = (Math.random() - 0.5) * 4, im = (Math.random() - 0.5) * 4;
      AIR.forEach(([f, tone], k) => { const d = f - center; if (Math.abs(d) > rate * 0.48) return; ph[k] += 2 * Math.PI * (d + 50000 * Math.sin(2 * Math.PI * tone * n / rate)) / rate; if (ph[k] > 1e4) ph[k] %= 2 * Math.PI; re += 30 * Math.cos(ph[k]); im += 30 * Math.sin(ph[k]); });
      b[2 * i] = 127.4 + re; b[2 * i + 1] = 127.4 + im;
    }
    s.write(b);
  }, 20);
});
srv.listen(+arg('-p'), arg('-a'));

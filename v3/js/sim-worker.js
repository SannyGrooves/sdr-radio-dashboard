'use strict';
/* sim-worker.js - runs the SIM signal engine in real time and streams Float32 IQ blocks
 * (transferred ArrayBuffers) straight to the DSP worker over a MessagePort. */
importScripts('engine.js', 'scene.js');

let eng = null, port = null, timer = 0, t0 = 0, produced = 0, running = false, lagged = 0, queued = 0;
const CHUNK_MS = 24;

function pump() {
  if (!running || !eng || !port) return;
  const now = performance.now(), rate = eng.rate;
  let due = (now - t0) / 1000 * rate - produced;
  if (due > rate * 0.35 || queued > 8) {       // fell behind (CPU here or in the DSP worker): skip ahead instead of piling up
    lagged++; t0 = now - produced / rate * 1000; due = rate * CHUNK_MS / 1000;
    self.postMessage({ type: 'lag', n: lagged });
    if (queued > 8) return;
  }
  const per = Math.max(1, Math.round(rate * CHUNK_MS / 1000 / eng.B));
  while (due >= per * eng.B) {
    const out = new Float32Array(per * eng.B * 2), one = new Float32Array(eng.B * 2);
    for (let k = 0; k < per; k++) { eng.block(one); out.set(one, k * eng.B * 2); }
    port.postMessage({ type: 'iq', buf: out.buffer, fmt: 'f32', rate, center: eng.center, src: 'sim', t: performance.timeOrigin + performance.now() }, [out.buffer]); queued++;
    produced += per * eng.B; due -= per * eng.B;
  }
}

self.onmessage = e => {
  const m = e.data;
  switch (m.type) {
    case 'port': { const p = port = m.port; queued = 0; p.onmessage = () => { if (p === port) queued--; }; break; }
    case 'init':
      eng = new SimEngine(buildScene(), Date.now() / 1000);
      eng.configure(m.rate || 1024000, m.center || 100e6);
      eng.focus = m.focus || eng.center;
      break;
    case 'start':
      if (running) break;
      running = true; t0 = performance.now(); produced = 0;
      timer = setInterval(pump, 8);
      break;
    case 'stop': running = false; clearInterval(timer); break;
    case 'tune': if (eng) { eng.setCenter(m.center); self.postMessage({ type: 'tuned', center: m.center, id: m.id }); } break;
    case 'rate': if (eng) { eng.configure(m.rate, eng.center); t0 = performance.now(); produced = 0; self.postMessage({ type: 'rated', rate: m.rate }); } break;
    case 'focus': if (eng) eng.focus = m.f; break;
  }
};

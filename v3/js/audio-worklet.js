'use strict';
/* audio-worklet.js - the speaker end: a ring buffer filled by the DSP worker (MessagePort),
 * played at the AudioContext rate. Reports its fill level so the DSP can trim its resampler
 * (dongle crystal vs. sound-card clock). Pre-buffers after an underrun to avoid crackle. */
class SdrPlayer extends AudioWorkletProcessor {
  constructor() {
    super();
    this.cap = sampleRate * 2; this.buf = new Float32Array(this.cap); this.r = 0; this.w = 0; this.n = 0;
    this.prime = Math.round(sampleRate * 0.08); this.priming = true; this.under = 0; this.cnt = 0; this.stereo = 'B'; this.dsp = null;
    this.port.onmessage = e => {
      const d = e.data;
      if (d.port) { this.dsp = d.port; this.dsp.onmessage = ev => this.push(ev.data); }
      if (d.flush) { this.r = this.w = this.n = 0; this.priming = true; }
    };
  }
  push(d) {
    if (!d || !d.audio) return;
    const a = d.audio, cap = this.cap; this.stereo = d.stereo || 'B';
    for (let i = 0; i < a.length; i++) { this.buf[this.w] = a[i]; this.w = (this.w + 1) % cap; }
    this.n += a.length;
    if (this.n > cap * 0.5) { const drop = this.n - Math.round(sampleRate * 0.15); this.r = (this.r + drop) % cap; this.n -= drop; }   // too much latency: skip ahead
  }
  process(inputs, outputs) {
    const out = outputs[0], L = out[0], R = out[1] || out[0], len = L.length;
    if (this.priming && this.n >= this.prime) this.priming = false;
    for (let i = 0; i < len; i++) {
      let v = 0;
      if (!this.priming && this.n > 0) { v = this.buf[this.r]; this.r = (this.r + 1) % this.cap; this.n--; }
      else if (!this.priming) { this.priming = true; this.under++; }
      L[i] = this.stereo === 'R' ? 0 : v; if (R !== L) R[i] = this.stereo === 'L' ? 0 : v;
    }
    if (++this.cnt >= 16 && this.dsp) { this.cnt = 0; this.dsp.postMessage({ fill: this.n / sampleRate, under: this.under }); }
    return true;
  }
}
registerProcessor('sdr-player', SdrPlayer);

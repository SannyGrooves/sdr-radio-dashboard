'use strict';
/* ===========================================================================
 * scope.js - colour maps for the waterfalls and the wide "IQ window" panel under the faceplate:
 * spectrum + waterfall of the whole IQ bandwidth delivered by the source (SIM or RTL),
 * with the TFT scope range, the passband and (SIM) station labels. Click = tune, wheel = step.
 * ========================================================================= */
const PALETTES = {
  icom: [[0, [0, 0, 70]], [0.18, [0, 8, 130]], [0.4, [8, 50, 205]], [0.62, [40, 130, 255]], [0.82, [170, 215, 255]], [1, [255, 255, 255]]],
  classic: [[0, [0, 0, 0]], [0.2, [0, 0, 120]], [0.4, [0, 110, 255]], [0.6, [0, 255, 255]], [0.8, [255, 255, 0]], [1, [255, 0, 0]]],
  heat: [[0, [0, 0, 0]], [0.35, [150, 0, 0]], [0.65, [255, 140, 0]], [0.85, [255, 255, 0]], [1, [255, 255, 255]]],
  ocean: [[0, [2, 8, 20]], [0.3, [8, 50, 90]], [0.6, [20, 150, 160]], [0.85, [180, 240, 200]], [1, [255, 255, 255]]],
  gray: [[0, [0, 0, 0]], [1, [255, 255, 255]]]
};
const PAL_LIST = Object.keys(PALETTES);
const PAL_NAME = { icom: 'IC-R8600 blauw', classic: 'Klassiek', heat: 'Warmte', ocean: 'Oceaan', gray: 'Grijstinten' };
function buildLut(pal) {
  const stops = PALETTES[pal] || PALETTES.icom, lut = new Uint8ClampedArray(256 * 4);
  for (let i = 0; i < 256; i++) {
    const t = i / 255; let j = 0; while (j < stops.length - 2 && t > stops[j + 1][0]) j++;
    const a = stops[j], b = stops[j + 1], u = Math.max(0, Math.min(1, (t - a[0]) / (b[0] - a[0] || 1)));
    for (let c = 0; c < 3; c++) lut[i * 4 + c] = a[1][c] + (b[1][c] - a[1][c]) * u;
    lut[i * 4 + 3] = 255;
  }
  return lut;
}
/* write one waterfall row (db values -> colours) into ImageData row d at x offset */
function paintRow(d, db, n, lut, floor, range) {
  const sc = 255 / range;
  for (let i = 0; i < n; i++) {
    const x = db[i]; let v = x <= -199 ? 0 : ((x - floor) * sc) | 0; if (v < 0) v = 0; else if (v > 255) v = 255;
    const q = v * 4, r = i * 4; d[r] = lut[q]; d[r + 1] = lut[q + 1]; d[r + 2] = lut[q + 2]; d[r + 3] = 255;
  }
}
function niceStep(span, W, minPx) {
  const raw = span / Math.max(1, W / minPx), p = Math.pow(10, Math.floor(Math.log10(raw)));
  for (const m of [1, 2, 5, 10]) if (m * p >= raw) return m * p;
  return 10 * p;
}

class WideScope {
  constructor(mount, cb) {
    this.cb = cb; this.m = mount;
    this.cv = document.createElement('canvas'); this.cv.className = 'widecv'; mount.append(this.cv);
    this.g = this.cv.getContext('2d');
    this.wf = document.createElement('canvas'); this.wf.width = 1024; this.wf.height = 160; this.wx = this.wf.getContext('2d');
    this.tmp = document.createElement('canvas'); this.tmp.width = 1024; this.tmp.height = 160; this.tx = this.tmp.getContext('2d');
    this.row = this.wx.createImageData(1024, 1); this.db = new Float32Array(1024).fill(-140); this.center = 0; this.rate = 0; this.hover = null;
    this.wx.fillStyle = '#000046'; this.wx.fillRect(0, 0, 1024, 160);
    this.bind(); this.resize();
  }
  resize() {
    const w = Math.max(240, this.m.clientWidth), k = Math.min(2, window.devicePixelRatio || 1, Math.max(1, 2048 / w)), h = this.m.clientWidth < 600 ? 190 : 240;
    this.W = w; this.H = h; this.cv.width = Math.round(w * k); this.cv.height = Math.round(h * k); this.cv.style.height = h + 'px'; this.k = k;
  }
  /* new 2048-bin wide spectrum (dBm) of [center - rate/2, center + rate/2] */
  push(db, center, rate, lut, floor, range) {
    if (center !== this.center || rate !== this.rate) {           // window moved: shift the history
      if (this.rate) {
        this.tx.drawImage(this.wf, 0, 0);          // one reused canvas, not a new one per tuning step
        this.wx.fillStyle = '#000046'; this.wx.fillRect(0, 0, 1024, 160);
        const sx = (this.center - this.rate / 2 - (center - rate / 2)) / rate * 1024, sw = this.rate / rate * 1024;
        this.wx.drawImage(this.tmp, 0, 0, 1024, 160, sx, 0, sw, 160);
      }
      this.center = center; this.rate = rate;
    }
    for (let i = 0; i < 1024; i++) { const a = db[2 * i], b = db[2 * i + 1]; this.db[i] = a > b ? a : b; }
    this.wx.drawImage(this.wf, 0, 0, 1024, 159, 0, 1, 1024, 159);
    paintRow(this.row.data, this.db, 1024, lut, floor, range); this.wx.putImageData(this.row, 0, 0);
  }
  clear() { this.wx.fillStyle = '#000046'; this.wx.fillRect(0, 0, 1024, 160); }
  fAt(x) { return this.center - this.rate / 2 + x / this.W * this.rate; }
  bind() {
    const cv = this.cv;
    this.hits = [];      // labels of the band plan: [x, y, width, height, action]
    const hitAt = e => { const r = cv.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top; return this.hits.find(h => x >= h[0] && x < h[0] + h[2] && y >= h[1] && y < h[1] + h[3]); };
    cv.addEventListener('click', e => { if (!this.rate) return; const h = hitAt(e); if (h) { h[4](); return; } this.cb.onTune(this.fAt(e.clientX - cv.getBoundingClientRect().left)); });
    cv.addEventListener('mousemove', e => { const r = cv.getBoundingClientRect(); this.hover = e.clientX - r.left; cv.style.cursor = hitAt(e) ? 'pointer' : ''; });
    cv.addEventListener('mouseleave', () => { this.hover = null; });
    const steps = wheelSteps();
    cv.addEventListener('wheel', e => { e.preventDefault(); const s = steps(e); if (s) this.cb.onStep(s, e.shiftKey); }, { passive: false });
  }
  draw(st) {
    const g = this.g, W = this.W, H = this.H, k = this.k; g.setTransform(k, 0, 0, k, 0, 0);
    g.fillStyle = '#05060b'; g.fillRect(0, 0, W, H);
    if (!this.rate) { g.fillStyle = '#8d95a8'; g.font = '13px system-ui'; g.fillText('wacht op IQ-gegevens…', 12, 24); return; }
    const axisH = 18, sh = Math.round((H - axisH) * 0.42), wy = sh, wh = H - axisH - sh, mb = st.marks ? markBar(10) : 0, X = f => (f - (this.center - this.rate / 2)) / this.rate * W;
    // waterfall
    g.imageSmoothingEnabled = true; g.drawImage(this.wf, 0, 0, 1024, 160, 0, wy + mb, W, wh - mb);
    this.hits = st.marks ? drawMarks(g, { x: 0, y: wy, w: W, h: wh, lo: (this.center - this.rate / 2) / 1000, span: this.rate / 1000, size: 10, font: 'system-ui', near: true }) : [];
    // spectrum
    const ref = st.ref, rng = st.range, y0 = db => Math.max(0, Math.min(sh, (ref - db) / rng * sh));
    g.strokeStyle = 'rgba(190,200,220,.15)'; g.lineWidth = 1; g.beginPath();
    for (let d = ref; d > ref - rng; d -= 10) { const y = Math.round(y0(d)) + 0.5; g.moveTo(0, y); g.lineTo(W, y); } g.stroke();
    g.beginPath(); g.moveTo(0, sh);
    for (let i = 0; i < 1024; i++) g.lineTo((i + 0.5) / 1024 * W, y0(this.db[i]));
    g.lineTo(W, sh); g.closePath(); g.fillStyle = 'rgba(80,140,230,.35)'; g.fill();
    g.beginPath(); for (let i = 0; i < 1024; i++) { const x = (i + 0.5) / 1024 * W, y = y0(this.db[i]); if (i) g.lineTo(x, y); else g.moveTo(x, y); }
    g.strokeStyle = '#dbe8ff'; g.stroke();
    // TFT scope range, passband, dial
    const a = X(st.scLo), b = X(st.scHi);
    g.strokeStyle = 'rgba(255,211,107,.65)'; g.setLineDash([4, 3]); g.strokeRect(a + 0.5, 0.5, Math.max(1, b - a - 1), H - axisH - 1); g.setLineDash([]);
    const p1 = X(st.pb[0]), p2 = X(st.pb[1]);
    g.fillStyle = 'rgba(255,255,255,.12)'; g.fillRect(p1, 0, Math.max(1.5, p2 - p1), H - axisH);
    g.fillStyle = '#ff3b30'; g.fillRect(Math.round(X(st.f)) - 0.5, 0, 1.5, H - axisH);
    if (st.dc != null) { const xd = X(st.dc); g.fillStyle = 'rgba(255,160,0,.8)'; g.font = '10px system-ui'; g.fillText('DC', xd + 3, 11); g.fillRect(xd, 0, 1, 6); }
    // labels (SIM)
    if (st.labels && st.labels.length) {
      g.font = '600 10px system-ui'; let n = 0; const used = [];
      for (const l of st.labels) { const x = X(l.f); if (x < 0 || x > W) continue; if (used.some(u => Math.abs(u - x) < 46)) continue; used.push(x);
        const tw = g.measureText(l.t).width + 6, y = wy + (st.marks ? 16 : 4) + (n % 3) * 13; g.fillStyle = 'rgba(0,0,0,.6)'; g.fillRect(x, y, tw, 12); g.fillStyle = l.c || '#ffe08a'; g.fillText(l.t, x + 3, y + 10); if (++n > 24) break; }
    }
    // axis
    g.fillStyle = '#0b0d14'; g.fillRect(0, H - axisH, W, axisH);
    const step = niceStep(this.rate, W, 90), f0 = Math.ceil((this.center - this.rate / 2) / step) * step;
    g.fillStyle = '#c8d0e0'; g.font = '11px system-ui'; g.textAlign = 'center';
    for (let f = f0; f < this.center + this.rate / 2; f += step) { const x = X(f); g.fillRect(x, H - axisH, 1, 4); g.fillText((f / 1e6).toFixed(step < 1e4 ? 3 : step < 1e5 ? 2 : 1), x, H - 4); }
    g.textAlign = 'left';
    if (this.hover != null) { const f = this.fAt(this.hover), x = this.hover; g.fillStyle = 'rgba(255,255,255,.5)'; g.fillRect(x, 0, 1, H - axisH);
      const t = (f / 1e6).toFixed(4) + ' MHz'; g.font = '600 11px system-ui'; const tw = g.measureText(t).width + 8, tx = Math.min(W - tw, x + 6); g.fillStyle = 'rgba(0,0,0,.75)'; g.fillRect(tx, sh - 18, tw, 16); g.fillStyle = '#fff'; g.fillText(t, tx + 4, sh - 6); }
  }
}

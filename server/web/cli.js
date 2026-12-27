'use strict';
/* ===========================================================================
 * cli.js - the command line in the browser. Commands go to the server (POST /cmd); listen, vol, mute and
 * clear are for this device only, so every device has its own sound.
 * Works over plain http in any browser: no WebUSB, AudioWorklet or other functions that need https.
 * ========================================================================= */
const $ = s => document.querySelector(s);
const RATE = 32000;
const ID = Math.random().toString(36).slice(2);      // keeps the results of 'find' apart per tab
let ST = null, login = null;

/* ---------------------------------------------------------------- output */
function print(text, cls) {
  if (!text) return; const o = $('#out'), end = o.scrollHeight - o.scrollTop - o.clientHeight < 60, d = document.createElement('div');
  d.textContent = text; if (cls) d.className = cls; o.append(d); while (o.childElementCount > 400) o.firstChild.remove();
  if (end || cls === 'cmd') o.scrollTop = o.scrollHeight;
}
function link(text, cls) { const l = $('#link'); if (l.textContent !== text) l.textContent = text; l.className = cls; }

/* ---------------------------------------------------------------- commands */
const LOCAL_HELP = `This device
  listen | listen off             sound on this device
  vol 50 | mute                   its volume, 0 to 100
  clear                           empty this window`;
async function post(url, body) {
  const r = await fetch(url, { method: 'POST', headers: { 'X-SDR-CLI': ID }, body });
  if (r.status === 401 && url !== '/login') { askLogin(); return { ok: false, text: '' }; }
  try { return await r.json(); } catch (e) { return { ok: false, text: 'The server answered ' + r.status + '.' }; }
}
async function run(line) {
  line = line.trim(); if (!line) return;
  const [cmd, arg = ''] = line.toLowerCase().split(/\s+/); print('sdr> ' + line, 'cmd');
  switch (cmd) {
    case 'listen': if (arg === 'off' || (!arg && SND.on)) { SND.stop(); print('Sound off.'); } else { print('Sound on.'); SND.start(); } return;
    case 'mute': SND.stop(); print('Sound off.'); return;
    case 'vol': { const v = +arg; if (arg === '' || !(v >= 0 && v <= 100)) { print('Give 0 to 100, for example: vol 50', 'bad'); return; } $('#vol').value = v; SND.volume(); print('Volume ' + v); return; }
    case 'clear': $('#out').replaceChildren(); return;
  }
  try { const r = await post('/cmd', line); print(r.text, r.ok ? '' : 'bad'); if (r.ok && (cmd === 'help' || cmd === '?')) print(LOCAL_HELP); }
  catch (e) { print('No answer from the server. It is tried again by itself; repeat the command in a moment.', 'bad'); }
}

/* the input line asks for the password when the server has one */
function askLogin() {
  if (login) return; const i = $('#in'); login = true; link('password needed', 'bad'); i.type = 'password'; i.placeholder = 'password'; i.value = ''; $('#form label').textContent = 'password>'; i.focus();
}
async function doLogin(pw) {
  let r; try { r = await post('/login', pw); } catch (e) { r = { ok: false, text: 'No answer from the server.' }; }
  if (!r.ok) { print(r.text, 'bad'); return; }
  if (location.search === '?panel') { location.href = '/'; return; } const i = $('#in'); login = null; i.type = 'text'; i.placeholder = '100.1 or help'; $('#form label').textContent = 'sdr>'; connect();
}

const HIST = []; let at = 0;
try { HIST.push(...JSON.parse(sessionStorage.getItem('sdr-hist') || '[]')); } catch (e) { /* no storage */ } at = HIST.length;
$('#form').addEventListener('submit', e => {
  e.preventDefault(); const i = $('#in'), v = i.value; i.value = ''; if (login) { doLogin(v); return; }
  if (v.trim() && v !== HIST.at(-1)) { HIST.push(v); if (HIST.length > 100) HIST.shift(); try { sessionStorage.setItem('sdr-hist', JSON.stringify(HIST)); } catch (er) { /* no storage */ } } at = HIST.length; run(v);
});
$('#in').addEventListener('keydown', e => {
  if (login || (e.key !== 'ArrowUp' && e.key !== 'ArrowDown')) return; e.preventDefault();
  at = Math.max(0, Math.min(HIST.length, at + (e.key === 'ArrowUp' ? -1 : 1))); e.target.value = HIST[at] || '';
});
$('#keys').addEventListener('click', e => { const b = e.target.closest('button'); if (b && !login) run(b.dataset.c); });
document.addEventListener('keydown', e => { if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey && !/INPUT|BUTTON/.test(document.activeElement.tagName)) $('#in').focus(); });

/* ---------------------------------------------------------------- live data */
let es = null, lastAt = 0, wait = 0;
function connect() {
  clearTimeout(wait); if (es) es.close(); if (login) return; lastAt = Date.now();
  es = new EventSource('/events');
  es.addEventListener('state', e => { lastAt = Date.now(); ST = JSON.parse(e.data); showState(); });
  es.addEventListener('meter', e => { lastAt = Date.now(); showMeter(JSON.parse(e.data)); });
  es.addEventListener('spec', e => { lastAt = Date.now(); showSpec(JSON.parse(e.data)); });
  es.onerror = async () => {
    es.close(); if (login) return; link('no connection, trying again ...', 'bad');
    try { const r = await fetch('/cmd', { method: 'POST', headers: { 'X-SDR-CLI': ID }, body: '' }); if (r.status === 401) { askLogin(); return; } } catch (e) { /* the server is away */ }
    wait = setTimeout(connect, 2000);
  };
}
/* a phone that slept, or a cable that was unplugged: the browser does not always notice */
setInterval(() => { if (es && !login && ST && ST.open && Date.now() - lastAt > 8000) connect(); }, 2000);
document.addEventListener('visibilitychange', () => { if (!document.hidden && Date.now() - lastAt > 3000) connect(); });

function showState() {
  $('#freq').textContent = ST.freq; $('#mode').replaceChildren(...[ST.modeName, ST.width].map(t => Object.assign(document.createElement('span'), { textContent: t }))); $('#name').textContent = ST.name || ST.band; document.title = ST.freq + ' - SDR server';
  link(ST.seeking ? 'seeking ...' : ST.reception, ST.open ? 'ok' : 'bad'); if (!ST.open) showMeter(null);
}
function showMeter(m) {
  $('#smeter i').style.transform = 'scaleX(' + (m ? Math.max(0, Math.min(1, m.snr / 60)) : 0) + ')'; $('#smeter').classList.toggle('closed', !m || !m.sql);
  $('#sig').textContent = m ? Math.round(m.dbm) + ' dBm, ' + Math.max(0, Math.round(m.snr)) + ' dB above noise' + (m.sql ? '' : ', squelch closed') + (m.ovf ? ', TOO STRONG: lower the gain' : '') : 'no signal data';
}

/* spectrum on top, waterfall below it */
const cv = $('#spec'), g = cv.getContext('2d'), row = g.createImageData(512, 1), wf = document.createElement('canvas'); wf.width = 512; wf.height = 100;
const wg = wf.getContext('2d'); let view = null, floor = 0, D = 1, SPH = 80;
function size() { D = window.devicePixelRatio || 1; cv.width = cv.clientWidth * D; cv.height = cv.clientHeight * D; SPH = Math.round(cv.height * 0.45); }
addEventListener('resize', size); size();
function color(v, p, o) { const x = Math.max(0, Math.min(1, v)); p[o] = 255 * Math.max(0, Math.min(1, 2.4 * x - 0.9)); p[o + 1] = 255 * Math.max(0, Math.min(1, 1.9 * x - 0.35)); p[o + 2] = 255 * Math.min(1, 0.16 + 1.3 * x - Math.max(0, 1.5 * (x - 0.6))); p[o + 3] = 255; }
function showSpec(s) {
  if (document.hidden) return;
  const b = Uint8Array.from(atob(s.d), c => c.charCodeAt(0)), N = b.length, W = cv.width, med = Uint8Array.from(b).sort()[N >> 2];
  if (!view || view.c !== s.c || view.r !== s.r) { wg.clearRect(0, 0, wf.width, wf.height); floor = med; } floor += (med - floor) * 0.1; view = s;
  const lvl = i => (b[i] - floor + 6) / 100;      // 67 dB from bottom to top
  for (let i = 0; i < N; i++) color(lvl(i), row.data, 4 * i);
  wg.drawImage(wf, 0, 1); wg.putImageData(row, 0, 0);
  g.fillStyle = '#0b0c12'; g.fillRect(0, 0, W, cv.height); g.drawImage(wf, 0, SPH, W, cv.height - SPH);
  if (ST) { const x = X(ST.f), w = Math.max(3, ST.bw / 1000 / s.r * W); g.fillStyle = 'rgba(77,163,255,.22)'; g.fillRect(ST.mode === 'usb' ? x : ST.mode === 'lsb' ? x - w : x - w / 2, 0, w, SPH); g.fillStyle = '#4da3ff'; g.fillRect(x - D / 2, 0, D, cv.height); }
  g.beginPath(); for (let i = 0; i < N; i++) { const y = SPH - Math.max(0, Math.min(1, lvl(i))) * (SPH - 4 * D); if (i) g.lineTo(i / N * W, y); else g.moveTo(0, y); } g.strokeStyle = '#ffe066'; g.lineWidth = D; g.stroke();
  g.fillStyle = '#8d95a8'; g.font = 11 * D + 'px monospace'; const t = f => f < 30000 ? Math.round(f) + ' k' : (f / 1000).toFixed(2) + ' M';
  g.textAlign = 'left'; g.fillText(t(s.c - s.r / 2), 4 * D, 12 * D); g.textAlign = 'right'; g.fillText(t(s.c + s.r / 2), W - 4 * D, 12 * D);
}
const X = f => (f - view.c + view.r / 2) / view.r * cv.width;
cv.addEventListener('click', e => {
  if (!view || !ST || login) return; const r = cv.getBoundingClientRect(), f = view.c + ((e.clientX - r.left) / r.width - 0.5) * view.r, st = Math.max(ST.step, ST.mode === 'wfm' ? 100 : 0.1);
  run('tune ' + (Math.round(f / st) * st).toFixed(3) + 'k');
});

/* ---------------------------------------------------------------- sound */
const SND = {
  on: false, ctx: null, buf: new Float32Array(RATE * 2), r: 0, n: 0, pos: 0, ready: false, abort: null,
  start() {      // the browser allows sound only after a click or a key: this runs from one
    if (this.on) return; this.on = true; this.show();
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext; this.ctx = new AC(); this.gain = this.ctx.createGain(); this.gain.connect(this.ctx.destination); this.volume();
      const node = this.node = this.ctx.createScriptProcessor(4096, 1, 1); node.onaudioprocess = e => this.fill(e.outputBuffer.getChannelData(0)); node.connect(this.gain);      // AudioWorklet needs https
    }
    if (navigator.audioSession) navigator.audioSession.type = 'playback';      // iPhone: also with the ring switch off
    this.ctx.resume(); this.read();
  },
  stop() { if (!this.on) return; this.on = false; if (this.abort) this.abort.abort(); if (this.ctx) this.ctx.suspend(); this.n = 0; this.ready = false; this.show(); },
  show() { const b = $('#listen'); b.textContent = this.on ? 'Listening' : 'Listen'; b.setAttribute('aria-pressed', this.on); },
  volume() { const v = $('#vol').value / 100; if (this.gain) this.gain.gain.value = v * v; try { localStorage.setItem('sdr-vol', $('#vol').value); } catch (e) { /* no storage */ } },
  async read() {      // until stopped; a lost connection is made again
    while (this.on) {
      const a = this.abort = new AbortController(); let seen = Date.now(); const dog = setInterval(() => { if (Date.now() - seen > 5000 && ST && ST.open) a.abort(); }, 1000);
      try {
        const res = await fetch('/audio', { signal: a.signal }); if (res.status === 401) { askLogin(); this.stop(); return; }
        if (!res.ok) throw new Error('HTTP ' + res.status);
        const rd = res.body.getReader(); let odd = null;
        for (;;) {
          const { done, value } = await rd.read(); if (done) break; seen = Date.now(); let v = value;
          if (odd !== null) { v = new Uint8Array(value.length + 1); v[0] = odd; v.set(value, 1); odd = null; }
          if (v.length % 2) { odd = v[v.length - 1]; v = v.slice(0, -1); }
          this.push(new DataView(v.buffer, v.byteOffset, v.length));
        }
      } catch (e) { /* aborted or no connection */ } finally { clearInterval(dog); }
      if (a === this.abort && this.on) await new Promise(r => setTimeout(r, 1000)); if (a !== this.abort) return;
    }
  },
  push(d) {
    const B = this.buf, L = B.length, k = d.byteLength / 2; let w = (this.r + this.n) % L;
    for (let i = 0; i < k; i++) { B[w] = d.getInt16(2 * i, true) / 32768; if (++w === L) w = 0; } this.n += k;
    const max = RATE; if (this.n > max) { const drop = this.n - Math.round(RATE * 0.4); this.r = (this.r + drop) % L; this.n -= drop; }      // too far behind: skip ahead
  },
  /* plays at the speed of the sound card; slightly faster or slower keeps 0.4 s in store */
  fill(out) {
    const B = this.buf, L = B.length, goal = RATE * 0.4; if (!this.ready && this.n >= goal) this.ready = true;
    const step = RATE / this.ctx.sampleRate * (1 + Math.max(-0.005, Math.min(0.005, (this.n - goal) / RATE * 0.02)));
    for (let i = 0; i < out.length; i++) {
      if (!this.ready || this.n < 3) { if (this.ready) this.under = (this.under || 0) + 1; this.ready = false; out[i] = 0; continue; }
      const a = B[this.r], b = B[(this.r + 1) % L]; out[i] = a + (b - a) * this.pos;
      this.pos += step; while (this.pos >= 1) { this.pos--; this.r = (this.r + 1) % L; this.n--; }
    }
  }
};
try { const v = localStorage.getItem('sdr-vol'); if (v !== null) $('#vol').value = v; } catch (e) { /* no storage */ }
$('#vol').addEventListener('input', () => SND.volume());
$('#listen').addEventListener('click', () => run(SND.on ? 'listen off' : 'listen'));

print('SDR server. Type a frequency such as 100.1, or help.');
connect(); if (matchMedia('(pointer: fine)').matches) $('#in').focus();

'use strict';
/* ===========================================================================
 * log.js - event log for finding problems afterwards. Loaded first, so it also sees start-up errors.
 * Events are always kept in memory (last LOG_MAX lines). Only when logging is switched on
 * ('sdr-console start log', or 'log' behind start-windows.bat / start-linux.sh) does the page send them to
 * its own local server (POST /log on this computer), which appends them to .run/console.log.
 * Switching it on while a problem is going on therefore also saves what happened before.
 * ========================================================================= */
const LOG_MAX = 3000, LOG_BATCH = 400, LOG_TICK = 5000, LOG_STATUS = 10000;
const LOG = {
  tab: Math.random().toString(36).slice(2, 6),        // tells tabs apart: two tabs fighting for the dongle is a known problem
  buf: [], seen: new Map(), lost: 0, on: false, dead: false, busy: false, lastTick: 0, freeze: 0, prob: null, under: 0,

  /* local time with offset: comparable with the system log and with what the user remembers */
  stamp() {
    const d = new Date(), o = -d.getTimezoneOffset(), p = (n, w = 2) => String(Math.abs(n)).padStart(w, '0');
    return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + ' ' + p(d.getHours()) + ':' + p(d.getMinutes()) + ':' + p(d.getSeconds()) + '.' + p(d.getMilliseconds(), 3)
      + (o < 0 ? '-' : '+') + p(Math.trunc(o / 60)) + p(o % 60);
  },
  text(a) {
    if (a instanceof Error || (a && a.message !== undefined)) return (a.name || 'Error') + ': ' + a.message + (a.cause ? ' (oorzaak: ' + (a.cause.message || a.cause) + ')' : '') + (a.stack ? ' @ ' + String(a.stack).split('\n').filter(l => /:\d+:\d+/.test(l)).slice(0, 3).map(l => l.trim().replace(/https?:\/\/[^/]+\//, '')).join(' < ') : '');
    if (a && typeof a === 'object') { try { return JSON.stringify(a); } catch (e) { /* circular */ } }
    return String(a);
  },
  /* the same message at most once per 5 s (a stalling dongle can repeat it many times a second) */
  add(kind, ...parts) {
    let msg = parts.map(p => this.text(p)).join(' ').replace(/\s+/g, ' ').slice(0, 1000);
    const key = kind + msg, now = performance.now(), old = this.seen.get(key);
    if (old && now - old.t < 5000) { old.n++; return; }
    if (old && old.n) msg += ' (nog ' + old.n + 'x sinds de vorige regel)';
    if (this.seen.size > 200) this.seen.clear();
    this.seen.set(key, { t: now, n: 0 });
    this.buf.push(this.stamp() + ' [' + this.tab + '] ' + kind.padEnd(6) + ' ' + msg);
    if (this.buf.length > LOG_MAX) { this.buf.shift(); this.lost++; }
  },
  header() {
    const n = navigator;
    return this.stamp() + ' [' + this.tab + '] start  log aan; pagina open sinds ' + Math.round(performance.now() / 1000) + ' s; ' + n.userAgent + '; ' + (n.hardwareConcurrency || '?') + ' cores, ' + (n.deviceMemory || '?') + ' GB, scherm '
      + screen.width + 'x' + screen.height + '@' + devicePixelRatio + (this.lost ? '; ' + this.lost + ' oudere regels vervallen' : '');
  },
  /* one line with everything that matters for stutter, silence and lost connections */
  status() {
    const st = SRC === RTL && M.rtlStats, mem = performance.memory, p = soundProblem();
    const s = ['bron ' + SRC.kind + (rtlBusy ? ' (verbinden)' : ''), 'usb ' + RTL.state + '/' + (RTL.mode || '-'), 'rate ' + SRC.rate + ' gemeten ' + Math.round(M.rateMeas || 0)];
    if (st) s.push('stalls ' + st.stalls, 'babbles ' + st.babbles, 'overgeslagen ' + st.dropped, 'wachtrij ' + st.queued);
    s.push('audio ' + (A.ctx ? A.ctx.state + '/' + A.kind : 'uit'), 'buffer ' + (M.fill || 0).toFixed(3) + ' s', 'onderbrekingen ' + M.under, 'piek ' + SND.peak.toFixed(3), 'geluid ' + (p ? p.id : 'ok'),
      S.f + ' kHz ' + S.mode, 'snr ' + Math.round(M.snr), 'gain ' + (S.rtlGain == null ? 'auto' : S.rtlGain), 'ppm ' + S.rtlPpm, 'vol ' + S.vol, 'langste hapering ' + Math.round(this.freeze) + ' ms');
    if (mem) s.push('geheugen ' + Math.round(mem.usedJSHeapSize / 1048576) + ' MB');
    if (document.hidden) s.push('tab verborgen');
    this.freeze = 0;
    this.add('status', s.join(', '));
  },
  /* every 250 ms: page freezes, and changes worth a line of their own */
  watch() {
    const now = performance.now(), late = now - this.lastTick - 250; this.lastTick = now;
    if (!document.hidden && late > this.freeze) this.freeze = late;       // background tabs get slow timers: not a freeze
    if (!document.hidden && late > 500) this.add('hapert', 'pagina reageerde ' + Math.round(late) + ' ms niet');
    const p = soundProblem(), id = p ? p.id : 'ok';
    if (id !== this.prob) { this.prob = id; this.add('geluid', id + (p ? ' - ' + p.text : '')); }
    if (M.under > this.under) this.add('geluid', 'onderbreking, totaal ' + M.under + ', gemeten ' + Math.round(M.rateMeas || 0) + ' S/s');
    this.under = M.under;
  },
  /* the server answers 'on' or 'off'; anything else means it has no log (GitHub Pages, another web server) */
  async sync(leaving) {
    if (this.dead || (this.busy && !leaving)) return;
    this.busy = true;
    try {
      if (!this.on) {
        const r = await fetch('log', { cache: 'no-store' }), t = r.ok ? (await r.text()).trim() : '';
        if (t !== 'on' && t !== 'off') { this.dead = true; return; }
        if (t === 'off') return;
        this.on = true; this.buf.unshift(this.header()); this.lost = 0;
      }
      while (this.buf.length) {
        const part = this.buf.splice(0, leaving ? 200 : LOG_BATCH);        // a request that outlives the page may be 64 KB at most
        let ok = false;
        try {
          const r = await fetch('log', { method: 'POST', headers: { 'X-SDR-Log': '1' }, body: part.join('\n') + '\n', keepalive: !!leaving });
          ok = r.ok && (await r.text()).trim() === 'on';
        } finally { if (!ok) { this.buf.unshift(...part); this.on = false; } }
        if (!ok || leaving) return;
      }
    } catch (e) { /* server stopped: keep the lines and try again */ }
    finally { this.busy = false; }
  },
  init() {
    this.lastTick = performance.now();
    setInterval(() => this.watch(), 250);
    setInterval(() => this.status(), LOG_STATUS);
    setInterval(() => this.sync(), LOG_TICK);
    this.sync();
    document.addEventListener('visibilitychange', () => this.add('pagina', document.hidden ? 'tab verborgen' : 'tab zichtbaar'));
    window.addEventListener('pagehide', () => { this.add('pagina', 'gesloten of herladen'); if (this.on) this.sync(true); });
    if (navigator.usb) for (const ev of ['connect', 'disconnect'])
      navigator.usb.addEventListener(ev, e => this.add('usb', (ev === 'connect' ? 'aangesloten: ' : 'van USB verdwenen: ') + (e.device && e.device.productName || 'apparaat')));
    RTL.on('status', s => this.add('usb', 'status ' + s));
    RTL.on('lost', r => this.add('usb', 'verbinding verloren: ' + r));
  }
};
for (const k of ['error', 'warn']) { const real = console[k]; console[k] = (...a) => { real.apply(console, a); LOG.add(k === 'error' ? 'fout' : 'let op', ...a); }; }
window.addEventListener('error', e => LOG.add('fout', e.error || e.message || 'laden mislukt: ' + (e.target && (e.target.src || e.target.href))), true);
window.addEventListener('unhandledrejection', e => LOG.add('fout', 'onafgehandeld:', e.reason));

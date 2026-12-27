'use strict';
/* ===========================================================================
 * dongle.js - puts the dongle in the Raspberry Pi behind the original console (v3/index.html).
 * server.js adds this one script to the page while serving it, after source-rtl.js; the files of the console stay as they are.
 *   - navigator.usb gives one device: the dongle in the Pi. So the connect button works in every browser, also over http.
 *   - RtlUsb gets its samples from the server (iq-worker.js) and sends its settings there (POST /dongle).
 *   - station: when another device, the command line or SSH tunes, this console follows, and the other way round.
 * ========================================================================= */
(() => {
  const ID = Math.random().toString(36).slice(2), bus = new EventTarget();
  const DEV = { vendorId: 0x0bda, productId: 0x2838, manufacturerName: 'Raspberry Pi', productName: 'RTL-SDR', serialNumber: '', opened: false };
  let st = null, known = '', worker = null, there = false;      // st: last state from the server; known: the station that the server has

  async function send(v) {
    const r = await fetch('/dongle', { method: 'POST', headers: { 'X-SDR-CLI': ID }, body: JSON.stringify(v) });
    if (r.status === 401) { location.href = '/cli?panel'; throw new Error('wachtwoord nodig'); }
    const a = await r.json(); if (!a.ok) throw new Error(a.text); st = a.state; return st;
  }
  Object.defineProperty(navigator, 'usb', { configurable: true, value: {
    addEventListener: (...a) => bus.addEventListener(...a), removeEventListener: (...a) => bus.removeEventListener(...a),
    async getDevices() { return (await send({})).source === 'rtl' && st.open ? [DEV] : []; },
    async requestDevice() { await send({ connect: true }); return DEV; }      // also takes the dongle back after 'source off'
  } });
  RtlSource.unsupportedReason = () => '';

  /* ---------------------------------------------------------------- samples and settings */
  const own = o => Object.assign(RtlUsb.prototype, o);
  const adopt = r => { r.rate = st.rate; r.center = st.center; r.gain = st.gain; r.ppm = st.ppm; r.biasTee = st.bias; r.direct = st.direct; r.v4 = st.v4; r.tunerName = st.tuner; };
  function share(r) {      // the settings of the dongle are the same for everyone
    adopt(r); S.rtlRate = r.rate; S.rtlGain = r.gain; S.rtlPpm = r.ppm; S.rtlBias = r.biasTee; S.rtlDirect = r.direct;
  }
  const station = () => ({ f: S.f, mode: S.mode, fil: S.fil, lo: S.lo, hi: S.hi, cwW: S.cwW, shift: S.shift }), keyOf = o => [o.f, o.mode, o.lo, o.hi, o.shift].join();
  function follow() { const mode = S.mode; recall(st); if (S.tsAuto && S.mode !== mode) S.ts = TS_DEF[S.mode]; S.memMode = false; known = keyOf(S); pushParams(); }

  own({
    async open(device) {
      this.dev = device; this.mode = 'pi'; this.state = 'opening'; this.emit('status', 'opening');
      const mine = { rate: this.rate, gain: this.gain, ppm: this.ppm, bias: this.biasTee, direct: this.direct };
      try {
        await send({});
        if (!st.open) throw new Error(st.reception);
        if (st.others) { share(this); follow(); } else { await send({ ...mine, ...station(), ...(this.want == null ? {} : { center: this.want }) }); share(this); known = keyOf(S); }
        this.want = null; this.pending = null;
        await new Promise((res, rej) => {
          const w = worker = new Worker('/panel/iq-worker.js'), t = setTimeout(() => rej(new Error('geen samples van de Raspberry Pi')), 8000);
          w.onmessage = ({ data: m }) => {
            if (w !== worker) return;
            if (m.ev === 'data') { clearTimeout(t); res(); } else if (m.ev === 'lost') { clearTimeout(t); rej(new Error('geen verbinding met de Raspberry Pi')); this.lost('watchdog'); }
            else if (m.ev === 'stats') { if (this.state === 'open') this.emit('stats', { ...m.arg, stalls: 0, babbles: 0 }); }
          };
          w.onerror = e => rej(new Error(e.message)); this.reattach(); w.postMessage({ start: true });
        });
        this.state = 'open'; this.emit('status', 'open');
      } catch (e) { e.stage = 'server'; this.end(); throw e; }
    },
    reattach() { if (!worker) return; const port = this.newPort(); worker.postMessage({ port }, [port]); },
    end() { if (worker) worker.terminate(); worker = null; this.state = 'idle'; this.dev = null; this.pending = null; },
    async close() { this.end(); },
    async lost(reason) { if (this.state !== 'open') return; this.end(); this.emit('lost', reason); },
    isOpen() { return this.state === 'open'; },
    setInflight(n) { this.inflight = n; },
    /* only the latest request is sent; the samples say themselves on which frequency they were received */
    tune(c) {
      this.want = this.pending = c; if (!this.isOpen()) return Promise.resolve();
      if (this.tuning) return this.tuning;
      return this.tuning = (async () => {
        await null;
        try { while (this.isOpen() && this.want !== this.center) { const to = this.want; await send(ANT.on ? { center: to } : { center: to, ...news() }); this.center = to; this.emit('tuned', to); } }
        catch (e) { this.want = this.center; this.emit('error', e); } finally { this.tuning = null; this.pending = null; }
      })();
    },
    async set(op, v) { const k = { setRate: 'rate', setGain: 'gain', setPpm: 'ppm', setBiasTee: 'bias', setDirect: 'direct' }[op]; if (this.isOpen()) { await send({ [k]: v }); adopt(this); } else if (op === 'setRate') this.rate = v; return this.rate; }
  });

  /* ---------------------------------------------------------------- one station for all devices */
  const dv = () => S.mode === 'dv';      // exists only in the simulation
  function news() { const k = keyOf(S); if (dv() || k === known) return {}; known = k; return station(); }
  let busy = false;
  setInterval(async () => {
    if (busy || SRC !== RTL || ANT.on || RTL.tuning) return; const n = news(); if (n.f === undefined) return;
    busy = true; try { await send(n); } catch (e) { known = ''; console.warn('Raspberry Pi', e); } finally { busy = false; }
  }, 150);

  function onState(s) {
    st = s; const up = s.source === 'rtl' && s.open;
    if (up !== there) {      // the dongle was plugged in or unplugged at the Pi: for the console just like here
      there = up; const e = new Event(up ? 'connect' : 'disconnect'); e.device = DEV; bus.dispatchEvent(e);
      if (up && SRC === RTL) share(RTL);
    }
    if (!up || SRC !== RTL || s.by === ID || s.seeking) return;
    if (ANT.on || S.scan) return;      // busy here: this console goes on
    if (!RTL.tuning) share(RTL); S.dirtyUI = true;
    if (keyOf(s) !== keyOf(S) && keyOf(s) !== known) follow();
  }
  function listen() {
    const es = new EventSource('/events?panel=' + ID); es.addEventListener('state', e => onState(JSON.parse(e.data)));
    es.onerror = () => { es.close(); setTimeout(listen, 2000); };
  }
  document.addEventListener('DOMContentLoaded', () => { fetch('/dongle', { method: 'POST', headers: { 'X-SDR-CLI': ID }, body: '{}' }).then(r => r.json()).then(a => { if (a.ok) there = a.state.source === 'rtl' && a.state.open; }).catch(() => {}).then(listen); });
})();

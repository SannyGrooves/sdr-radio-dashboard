'use strict';
/* ===========================================================================
 * SignalSource - the one interface both signal sources implement.
 *
 *   kind            'sim' | 'rtl'          label  'SIM' | 'RTL'
 *   rate, center    current IQ sample rate (S/s) and centre frequency (Hz)
 *   pending         centre frequency being tuned (or null)
 *   start() / stop()                      begin / end streaming IQ to the DSP worker
 *   tune(centerHz)  -> Promise            move the IQ window (coalesced)
 *   setRate(rate)   -> Promise<rate>
 *   ranges()        -> [[loHz, hiHz], ...] tunable ranges;  inRange(fHz)
 *   halfUsable()    usable half-width of the window (Hz);  offset()  LO offset (Hz, DC-spike avoidance)
 *   info()          -> object for the status card / MENU
 *   on(event, fn)   events: 'tuned', 'lost', 'error', 'stats', 'status'
 *
 * SimSource: the synthetic engine in its own worker (sim-worker.js), streaming Float32 IQ
 * directly to the DSP worker over a MessageChannel. Nothing leaves the browser.
 * ========================================================================= */
class Emitter {
  constructor() { this._h = {}; }
  on(ev, fn) { (this._h[ev] = this._h[ev] || []).push(fn); return this; }
  emit(ev, a) { for (const fn of this._h[ev] || []) { try { fn(a); } catch (e) { console.error(e); } } }
}

class SimSource extends Emitter {
  constructor(dspWorker, opts) {
    super();
    this.kind = 'sim'; this.label = 'SIM';
    this.rate = (opts && opts.rate) || 1024000; this.center = (opts && opts.center) || 100e6; this.pending = null;
    this.worker = new Worker('js/sim-worker.js');
    this.attach(dspWorker);
    this.worker.postMessage({ type: 'init', rate: this.rate, center: this.center });
    this.worker.onmessage = e => {
      const m = e.data;
      if (m.type === 'tuned') { this.center = m.center; if (this.pending === m.center) this.pending = null; this.emit('tuned', m.center); }
      else if (m.type === 'lag') this.emit('stats', { lag: m.n });
      else if (m.type === 'rated') this.emit('status', 'rate');
    };
    this.worker.onerror = e => { console.error('SIM worker', e); this.emit('error', e); };
    this.running = false;
  }
  /* a new link to the DSP worker (also after that worker was replaced) */
  attach(dspWorker) {
    const ch = new MessageChannel();
    dspWorker.postMessage({ type: 'iqPort', port: ch.port1 }, [ch.port1]);
    this.worker.postMessage({ type: 'port', port: ch.port2 }, [ch.port2]);
  }
  start() { if (!this.running) { this.running = true; this.worker.postMessage({ type: 'start' }); } return Promise.resolve(); }
  stop() { if (this.running) { this.running = false; this.worker.postMessage({ type: 'stop' }); } return Promise.resolve(); }
  tune(c) { this.pending = c; this.worker.postMessage({ type: 'tune', center: c }); return Promise.resolve(); }
  focus(fHz) { this.worker.postMessage({ type: 'focus', f: fHz }); }
  setRate(r) { this.rate = r; this.worker.postMessage({ type: 'rate', rate: r }); return Promise.resolve(r); }
  ranges() { return [[10e3, 3000e6]]; }
  inRange(f) { return f >= 10e3 && f <= 3000e6; }
  halfUsable() { return 0.49 * this.rate; }
  offset() { return 0; }
  info() { return { name: 'Simulatie', tuner: 'synthetisch (10 kHz – 3 GHz)', rate: this.rate }; }
}

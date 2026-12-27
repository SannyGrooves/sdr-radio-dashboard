'use strict';
/* ===========================================================================
 * sources.js - where the radio samples (IQ) come from.
 *   RtlTcp   the RTL-SDR dongle in this computer, read by rtl_tcp (Debian package rtl-sdr) on 127.0.0.1
 *   Sim      the simulator of the console, for a test without a dongle
 * Both: start(), stop(), tune(Hz), set(name, value), and the events
 *   'iq' { buf, fmt, rate, center }   'state' (this.state and this.problem changed)
 * A dongle that is unplugged, busy or stuck is tried again until it works.
 * ========================================================================= */
const { EventEmitter } = require('events');
const { spawn } = require('child_process');
const { Worker } = require('worker_threads');
const fs = require('fs');
const net = require('net');
const path = require('path');

const RTL_TCP = process.env.SDR_RTL_TCP || 'rtl_tcp';
const RETRY = [1000, 2000, 5000, 10000];       // ms between attempts
const NO_DATA = 3000, CONNECT = 10000;         // ms
const CMD = { freq: 1, rate: 2, gainMode: 3, gain: 4, ppm: 5, direct: 9, bias: 14 };      // protocol of rtl_tcp
const R828D = 6;                               // tuner of the RTL-SDR Blog V4
const PROBLEMS = [
  [/no supported devices/i, 'no RTL-SDR dongle found; plug it in'],
  [/usb_claim_interface|resource busy|error -6/i, 'the dongle is in use by another program'],
  [/usb_open error -3|permission|access denied/i, 'no permission to use the dongle; run: server-cli.sh doctor']
];

const freePort = () => new Promise((res, rej) => { const s = net.createServer(); s.on('error', rej); s.listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => res(port)); }); });

class RtlTcp extends EventEmitter {
  constructor(settings, dataDir) {
    super();
    this.kind = 'rtl'; this.s = settings;      // rate, gain (dB or null = automatic), ppm, bias, direct
    this.center = 100e6; this.pidFile = path.join(dataDir, 'rtl_tcp.pid');
    this.state = 'off'; this.problem = ''; this.tuner = 0; this.on_ = false; this.tries = 0; this.skip = 0; this.fill = 0; this.block = null;
  }
  get rate() { return this.s.rate; }
  get v4() { return this.tuner === R828D; }
  setState(state, problem = '') { if (state === this.state && problem === this.problem) return; this.state = state; this.problem = problem; this.emit('state'); }
  start() { if (this.on_) return; this.on_ = true; this.tries = 0; this.killOld(); this.launch(); }
  async stop() {
    this.on_ = false; clearTimeout(this.retry); await this.close(); this.setState('off');
  }
  /* an rtl_tcp left by a server that was killed still holds the dongle */
  killOld() {
    try { const pid = +fs.readFileSync(this.pidFile, 'utf8'); if (fs.readFileSync('/proc/' + pid + '/comm', 'utf8').trim() === 'rtl_tcp') process.kill(pid); } catch (e) { /* there is none */ }
  }
  async launch() {
    this.setState(this.state === 'open' || this.state === 'off' ? 'opening' : this.state, this.problem);
    const port = await freePort(); if (!this.on_ || this.proc) return;
    let said = '';
    const proc = this.proc = spawn(RTL_TCP, ['-a', '127.0.0.1', '-p', String(port), '-s', String(this.s.rate), '-f', String(this.center), '-n', '50'], { stdio: ['ignore', 'pipe', 'pipe'] });
    proc.done = new Promise(res => { proc.on('close', res); proc.on('error', res); });
    const listen = d => { if (proc === this.proc) said = (said + d).slice(-4000); };
    proc.stdout.on('data', listen); proc.stderr.on('data', listen);
    proc.on('error', e => this.failed(proc, e.code === 'ENOENT' ? 'rtl_tcp is not installed; run: sudo apt install rtl-sdr' : e.message));
    proc.on('close', code => { const known = PROBLEMS.find(([re]) => re.test(said)); this.failed(proc, known ? known[1] : 'rtl_tcp stopped (' + code + ') ' + (said.trim().split('\n').pop() || '')); });
    if (proc.pid) fs.writeFile(this.pidFile, String(proc.pid), () => {});
    this.lastData = Date.now() + CONNECT - NO_DATA;
    clearInterval(this.watch);
    this.watch = setInterval(() => { if (Date.now() - this.lastData > NO_DATA) this.failed(proc, 'the dongle sends no data; unplug it and plug it in again'); }, 500);
    this.connect(proc, port);
  }
  /* rtl_tcp listens only after it has opened the dongle */
  connect(proc, port) {
    if (proc !== this.proc) return;
    const sock = net.connect(port, '127.0.0.1'); let head = Buffer.alloc(0), up = false;
    sock.on('connect', () => { up = true; this.sock = sock; sock.setNoDelay(true); this.block = null; });
    sock.on('error', () => {});
    sock.on('close', () => { if (!up) setTimeout(() => this.connect(proc, port), 200); else setTimeout(() => this.failed(proc, 'rtl_tcp closed the connection'), 300); });      // if rtl_tcp has stopped, its own message says more
    sock.on('data', d => {
      if (proc !== this.proc) return;
      if (head) {      // 'RTL0', tuner type, number of gain steps
        head = Buffer.concat([head, d]); if (head.length < 12) return;
        if (head.toString('latin1', 0, 4) !== 'RTL0') { this.failed(proc, 'unexpected answer from rtl_tcp'); return; }
        this.tuner = head.readUInt32BE(4); d = head.subarray(12); head = null;
        for (const k of ['rate', 'ppm', 'gain', 'bias', 'direct']) this.send(k);
        this.sendCmd(CMD.freq, this.center);
        this.tries = 0; this.setState('open'); this.emit('open');
      }
      this.lastData = Date.now(); this.data(d);
    });
  }
  /* blocks of 32 ms, always whole samples */
  data(d) {
    if (this.skip > 0) {      // still from the old frequency
      const n = Math.min(this.skip, d.length); this.skip -= n; d = d.subarray(n);
    }
    const size = Math.round(this.s.rate * 0.032 / 256) * 512;
    while (d.length) {
      if (!this.block) { this.block = new Uint8Array(size); this.fill = 0; }
      const n = Math.min(this.block.length - this.fill, d.length); this.block.set(d.subarray(0, n), this.fill); this.fill += n; d = d.subarray(n);
      if (this.fill === this.block.length) { const { buffer } = this.block; this.block = null; this.emit('iq', { buf: buffer, fmt: 'u8', rate: this.s.rate, center: this.center }); }
    }
  }
  /* what is on its way was received before the change: two buffers of rtl_tcp */
  flush() { this.skip = 2 * 262144 + this.skip % 2; if (this.block) { this.skip += this.fill % 2; this.block = null; } }
  sendCmd(cmd, v) { if (!this.sock) return; const b = Buffer.alloc(5); b[0] = cmd; b.writeInt32BE(v | 0, 1); this.sock.write(b); }
  send(k) {
    const s = this.s;
    if (k === 'gain') { this.sendCmd(CMD.gainMode, s.gain == null ? 0 : 1); if (s.gain != null) this.sendCmd(CMD.gain, Math.round(s.gain * 10)); }
    else this.sendCmd(CMD[k], k === 'direct' ? (s.direct ? 2 : 0) : +s[k]);      // 2: the Q input, where the V3 has its shortwave antenna
  }
  set(k, v) { this.s[k] = v; this.send(k); if (k !== 'gain' && k !== 'bias') this.flush(); }
  tune(c) { if (c === this.center) return; this.center = c; this.sendCmd(CMD.freq, c); this.flush(); }
  async failed(proc, problem) {
    if (proc !== this.proc) return;
    await this.close(); if (!this.on_) return;
    if (this.problem !== problem) console.warn('dongle: ' + problem);
    this.setState('waiting', problem);
    clearTimeout(this.retry); this.retry = setTimeout(() => this.launch(), RETRY[Math.min(this.tries++, RETRY.length - 1)]);
  }
  async close() {
    const { proc, sock } = this; this.proc = this.sock = null; clearInterval(this.watch);
    if (sock) sock.destroy();
    if (!proc || !proc.pid) return;
    proc.kill(); const hard = setTimeout(() => proc.kill('SIGKILL'), 2000);      // stuck in the USB driver
    await proc.done; clearTimeout(hard); fs.rm(this.pidFile, { force: true }, () => {});
  }
}

class Sim extends EventEmitter {
  constructor(rate) { super(); this.kind = 'sim'; this.rate = rate; this.center = 100e6; this.state = 'off'; this.problem = ''; this.tuner = 0; this.v4 = false; }
  start() {
    if (this.w) return;
    const w = this.w = new Worker(path.join(__dirname, 'thread.js'), { workerData: { file: 'sim-worker.js' } });
    w.on('message', m => { if (m.type !== 'iq') return; w.postMessage({ type: 'iqAck' }); if (w === this.w) this.emit('iq', m); });
    w.on('error', e => { console.error('simulator', e); this.w = null; this.state = 'waiting'; this.problem = e.message; this.emit('state'); });
    w.postMessage({ type: 'iqOut' }); w.postMessage({ type: 'init', rate: this.rate, center: this.center }); w.postMessage({ type: 'start' });
    this.state = 'open'; this.emit('state');
  }
  async stop() { const w = this.w; this.w = null; this.state = 'off'; if (w) await w.terminate(); this.emit('state'); }
  tune(c) { this.center = c; if (this.w) this.w.postMessage({ type: 'tune', center: c }); }
  focus(f) { if (this.w) this.w.postMessage({ type: 'focus', f }); }
  set() { /* the simulator has no tuner settings */ }
}

module.exports = { RtlTcp, Sim };

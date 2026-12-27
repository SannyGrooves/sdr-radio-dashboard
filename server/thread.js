'use strict';
/* ===========================================================================
 * thread.js - runs a web worker of the console (v3/js/*-worker.js) in a Node.js thread, unchanged.
 * So the radio on the Raspberry Pi sounds and measures exactly like the one in the browser.
 *   workerData: { file }    one of dsp-worker.js, sim-worker.js, stations-worker.js
 * ========================================================================= */
const { parentPort, workerData } = require('worker_threads');
const { readFileSync } = require('fs');
const path = require('path');
const vm = require('vm');

const JS = path.join(__dirname, '../v3/js');
const load = f => vm.runInThisContext(readFileSync(path.join(JS, f), 'utf8'), { filename: path.join(JS, f) });

globalThis.self = globalThis;
globalThis.onmessage = null;
globalThis.importScripts = (...files) => files.forEach(load);
globalThis.postMessage = (m, transfer) => parentPort.postMessage(m, transfer || []);
// stations-worker.js reads ../data/library.csv, relative to its own folder
globalThis.fetch = async url => new Response(readFileSync(path.join(JS, url)));

/* 32-bit float sound -> 16-bit little endian, the form in which it goes over the network */
function pcm(a) {
  const out = new Int16Array(a.length);
  for (let i = 0; i < a.length; i++) out[i] = Math.max(-1, Math.min(1, a[i])) * 32767;
  return out.buffer;
}

load(workerData.file);

/* the other end of a worker's MessagePort */
const audioPort = { postMessage: m => { const buf = pcm(m.audio); parentPort.postMessage({ type: 'audio', buf }, [buf]); } };
const iqPort = { postMessage: m => parentPort.postMessage(m, [m.buf]) };

parentPort.on('message', m => {
  if (m.type === 'audioOut') m = { type: 'audioPort', port: audioPort, rate: m.rate };
  else if (m.type === 'iqOut') m = { type: 'port', port: iqPort };
  else if (m.type === 'iqAck') { iqPort.onmessage(); return; }
  globalThis.onmessage({ data: m });
  if (m.type === 'iq') parentPort.postMessage({ type: 'ack' });
});

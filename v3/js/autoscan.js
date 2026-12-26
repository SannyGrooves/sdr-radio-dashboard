/* autoscan.js – the band scan that runs by itself for hours: every signal it finds is measured, stored in the
 * group 'scanned signals' (S.scans, SAVE LOCAL) and left again. Stop it with the button, the bar at the bottom of the page, EXIT, SCAN or by tuning.
 * The searching itself is the band scan in app.js; here is what is different when nobody is listening. */
'use strict';

const AS = { on: false, t0: 0, n: 0, bad: false, wait: false, wake: null };
const SCAN_GROUP = 'scanned signals';      // its name in the preset browser and between the preset groups
/* a stored station this close (kHz) is the same one */
const AS_SAME = { wfm: 60, fm: 5, dv: 5, am: 3.5, usb: 2.5, lsb: 2.5, cw: 0.3, cwr: 0.3 };
/* narrower than this (Hz to one side) is not a station but interference, or a carrier without sound: that one gets another chance in the next round */
const AS_MIN = { wfm: 25000, fm: 1000, am: 250 };
const AS_STUCK_MS = 12000, AS_MAX = 900000;      // the local server takes at most 1 MB of stations
const AS_DIGITAL = ['DAB', 'GSM-900', 'GSM-1800', 'Wi-Fi 2,4G'];      // nothing to listen to: not in 'all bands'

const autoKnown = () => S.scans.some(m => Math.abs(m.f - S.f) <= AS_SAME[S.mode]);
const autoLeave = () => { SCN.from = S.f; SCN.go = true; };
const autoCount = () => AS.n + (AS.n === 1 ? ' nieuwe zender' : ' nieuwe zenders');
const autoTime = () => { const m = Math.floor((Date.now() - AS.t0) / 60000); return m < 60 ? m + ' min' : Math.floor(m / 60) + ' u ' + String(m % 60).padStart(2, '0') + ' min'; };

function autoToggle() { if (AS.on) autoStop(); else autoStart(); }
function autoStart() {
  if (SRC !== RTL) { toast('Autoscan zoekt echte zenders: verbind eerst de RTL-SDR', 4000); cardOpen(); return; }
  if (!SRC.inRange(S.f * 1000)) {
    if (!S.autoAll) { toast('Buiten bereik van de tuner: kies eerst een band'); return; }
    const b = autoBands()[0]; if (!b) return;
    setBand(b);
  }
  menuClose();
  if (S.mode === 'dv') setMode('fm');      // digital speech cannot be measured
  if (!S.memSave) memSetSave(true);
  Object.assign(AS, { on: true, t0: Date.now(), n: 0, bad: false, wait: false });
  scanToggle(); autoWake(); autoBar();
  toast('Autoscan: gevonden zenders worden automatisch bewaard', 4000);
}
function autoStop(why = 'gestopt') {
  if (!AS.on) return;
  AS.on = false; AS.wait = false; if (S.scan === 1) S.scan = 0; S.dirtyUI = true;
  if (AS.wake) { AS.wake.release().catch(() => {}); AS.wake = null; }
  setText($('#autoMsg'), 'Autoscan ' + why + ' na ' + autoTime() + ': ' + autoCount() + (AS.bad ? ' gevonden, maar bewaren is hier niet gelukt' : ' bewaard in ' + SCAN_GROUP));
  LOG.add('autoscan', $('#autoMsg').textContent);
  $('#autoStop').hidden = $('#autoAll').hidden = true; $('#autoShow').hidden = !S.scans.length; $('#autoX').hidden = false;
  autoButtons();
}

/* before every step of the scan; false = do not search now */
function autoTick(ts, busy) {
  if (S.scan !== 1) { autoStop(); return false; }      // EXIT, SCAN or tuned by hand
  if (SRC !== RTL) {      // never store the stations of the simulation: wait until the dongle is back
    if (S.srcPref !== 'rtl') { autoStop(); return false; }
    AS.wait = true; autoReconnect(); return false;      // at most once a minute
  }
  AS.wait = false;
  if (busy && !SCN.go && !SCN.prioPhase && (autoKnown() || ts - SCN.step > AS_STUCK_MS)) autoLeave();
  return true;
}
/* the signal is measured and the filter fits: store it and go on */
function autoFound(m) {
  if (Math.max(m.lo, m.hi) >= (AS_MIN[S.mode] || 0) && !autoKnown()) {
    const s = Object.assign(snapshot(), { auto: 1 }); S.scans.push(s); AS.n++; scansChanged();
    LOG.add('autoscan', 'bewaard ' + fmtFreq(s.f) + ' ' + s.mode);
    memSaveAll(true).then(ok => { AS.bad = !ok; });
    if (JSON.stringify(memAll()).length > AS_MAX) { autoStop('gestopt, het geheugen is vol,'); return; }
  }
  autoLeave();
}

/* ---------- all bands ---------- */
function autoBands() { return BANDS.filter(b => !AS_DIGITAL.includes(b.n) && SRC.inRange(b.a * 1000) && SRC.inRange(b.b * 1000)).sort((a, b) => a.a - b.a); }
/* the scan is at the end of its band */
function autoNext() {
  if (!S.autoAll) return;
  const l = autoBands(), b = l.find(b => b.a > SCN.lo) || l[0]; if (!b) return;
  SCN.lo = b.a; SCN.hi = b.b; if (!S.scanMode && S.mode !== b.m) setMode(b.m);
}
function autoSetAll(on) { S.autoAll = on; saveState(); S.dirtyUI = true; toast(on ? 'Autoscan: alle banden die de tuner ontvangt, na elkaar' : 'Autoscan: alleen de huidige band'); }

/* ---------- the group 'scanned signals' ---------- */
/* a found station on the frequency of a preset has the name of that preset */
const scanPreset = m => presetPoints().find(p => Math.abs(p.f - m.f) <= 1);
const scanMhz = m => String(+(m.f / 1000).toFixed(4)).replace('.', ',');
/* with the filter that was measured, unlike a preset */
function scanRecall(m) { S.scan = 0; recall(m); if (S.tsAuto) S.ts = TS_DEF[m.mode]; S.memMode = false; pushParams(); }
/* as a group of presets: [name, frequency, mode, remark, station] */
function scanGroup() {
  return { n: SCAN_GROUP, c: S.scans.slice().sort((a, b) => a.f - b.f).map(m => { const p = scanPreset(m); return [p ? p.t : scanMhz(m), m.f, m.mode, 'gevonden met Autoscan', m]; }) };
}
let scansT = 0;
/* found, or read from another tab or the file: the lists follow, at most once a second */
function scansChanged() { if (!scansT) scansT = setTimeout(() => { scansT = 0; scanPresets(); pbScans(); }, 1000); }

/* ---------- on the page ---------- */
/* keep the computer awake; the browser ends this when the page is hidden */
async function autoWake() {
  if (!AS.on || document.hidden || !navigator.wakeLock) return;
  try { const w = await navigator.wakeLock.request('screen'); if (AS.on) AS.wake = w; else w.release(); } catch (e) { /* not allowed, for example on battery */ }
}
function autoButtons() {
  const b = $('#autoBtn'), k = $('#mAuto'); for (const el of [b, k]) { el.classList.toggle('on', AS.on); el.setAttribute('aria-pressed', AS.on); }
}
function autoBar() {
  if (!AS.on) return;
  const b = BANDS.find(b => b.a === SCN.lo && b.b === SCN.hi);
  $('#autoBar').hidden = false; $('#autoStop').hidden = $('#autoAll').hidden = false; $('#autoShow').hidden = $('#autoX').hidden = true;
  setText($('#autoMsg'), 'Autoscan · ' + (AS.wait ? 'wacht op de RTL-SDR' : (b ? b.n + ' ' : '') + fmtFreq(S.f)) + ' · ' + autoCount() + (AS.bad ? ' (bewaren lukt niet)' : ' bewaard') + ' · ' + autoTime());
  setText($('#autoAll'), S.autoAll ? 'Alleen deze band' : 'Alle banden');
  autoButtons();
}
function initAuto() {
  $('#autoBtn').addEventListener('click', autoToggle); $('#mAuto').addEventListener('click', autoToggle);
  $('#autoStop').addEventListener('click', () => autoStop());
  $('#autoAll').addEventListener('click', () => autoSetAll(!S.autoAll));
  $('#autoX').addEventListener('click', () => { $('#autoBar').hidden = true; });
  $('#autoShow').addEventListener('click', () => pbShow('scan'));
  document.addEventListener('visibilitychange', autoWake);
}

/* antscan-ui.js – the antenna detector on the page: the button, the window of the scan, the table 'Antenna Scanned freq',
 * the CSV file and the saved scans. The measuring is in antscan.js. */
'use strict';

const ANT_KEY = 'ic-r8600-sdr-console-antscan', ANT_LAST = 'last', ANT_ROW = 38;      // 'last': the last scan, always kept; ANT_ROW: height of a row, as in ic.css
const ANTUI = { cur: null, lists: [], sort: 'f', desc: false, t0: 0, step: '', wake: null, rows: [], timer: 0 };
const antNum = (v, n) => v.toLocaleString('nl', { minimumFractionDigits: n, maximumFractionDigits: n, useGrouping: false });

/* ---------- the CSV file: ; and a decimal comma, as a Dutch Excel or Numbers expects ---------- */
const ANT_COLS = ['freq', 'modulation type', 'signal noise ratio', 'signal strength dB'];
function antCsv(hits) {
  const rows = hits.map(h => [antNum(h.f / 1000, 6).replace(/0{1,3}$/, ''), antMod(h), antNum(h.snr, 1), antNum(h.db, 1)].join(';'));
  return '\ufeff' + [ANT_COLS.join(';'), ...rows].join('\r\n') + '\r\n';
}
function antDownload() {
  const s = ANTUI.cur; if (!s) return;
  const a = document.createElement('a'), name = s.name.replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '').toLowerCase();
  a.href = URL.createObjectURL(new Blob([antCsv(antSorted())], { type: 'text/csv;charset=utf-8' }));
  a.download = 'antenna-scan-' + (name ? name + '-' : '') + s.date.slice(0, 10) + '.csv'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 10000);
  toast(s.hits.length + ' frequenties geëxporteerd naar ' + a.download, 4000);
}

/* ---------- saved scans ---------- */
/* what was stored may be damaged or from another version: keep only what can be shown */
function antClean(s) {
  if (!s || typeof s !== 'object' || !Array.isArray(s.hits)) return null;
  const num = (...v) => v.every(Number.isFinite), hits = s.hits.filter(h => h && num(h.f, h.db, h.snr, h.w) && MODE_NAME[h.mode]).map(h => ({ ...h, name: String(h.name || '').slice(0, 60) }));
  return { ...s, id: String(s.id), name: String(s.name || ''), date: String(s.date || ''), hits, ranges: antRanges(hits), noise: Array.isArray(s.noise) ? s.noise : [] };
}
/* in IndexedDB: localStorage holds 5 MB in all, and the number of frequencies has no limit */
function antDb(mode, fn) {
  return new Promise((res, rej) => {
    const o = indexedDB.open('sdr-console-antscan', 1);
    o.onupgradeneeded = () => o.result.createObjectStore('scans', { keyPath: 'id' }); o.onerror = () => rej(o.error); o.onblocked = () => rej(new Error('blocked'));
    o.onsuccess = () => { const t = o.result.transaction('scans', mode), q = fn(t.objectStore('scans')); t.oncomplete = () => { o.result.close(); res(q.result); }; t.onabort = () => { o.result.close(); rej(t.error); }; };
  });
}
async function antLoad() {
  try {
    const l = (await antDb('readonly', s => s.getAll())).map(antClean).filter(Boolean).sort((a, b) => (b.id === ANT_LAST) - (a.id === ANT_LAST) || a.date.localeCompare(b.date));
    let id = ''; try { id = localStorage.getItem(ANT_KEY); } catch (e) { /* blocked */ }
    if (!ANTUI.cur) { ANTUI.lists = l; ANTUI.cur = l.find(x => x.id === id) || l[0] || null; antDraw(); }
  } catch (e) { console.warn('antscan opslag', e); }
}
/* keep the scan that is shown (or remove scan 'gone') */
async function antStore(gone) {
  clearTimeout(ANTUI.timer); const s = ANTUI.cur;
  try { localStorage.setItem(ANT_KEY, s ? s.id : ''); } catch (e) { /* blocked: then the last scan is shown next time */ }
  try { await antDb('readwrite', o => gone ? o.delete(gone) : o.put(s)); return true; }
  catch (e) { console.warn('antscan opslag', e); toast('De scan kon niet worden bewaard: de opslag van de browser is vol of uitgeschakeld. Exporteer hem als CSV.', 6000); return false; }
}
async function antSaveAs(name) {
  const s = ANTUI.cur; name = name.trim(); if (!s || !name) return;
  if (s.id === ANT_LAST) { const c = { ...structuredClone(s), id: new Date().toISOString(), name }; ANTUI.lists.push(c); ANTUI.cur = c; } else s.name = name;
  antDraw(); if (await antStore()) toast('Scan opgeslagen: ' + name);
}
function antRemove() {
  const b = $('#antDel'), s = ANTUI.cur; if (!s) return;
  if (!b.dataset.sure) { b.dataset.sure = 1; b.textContent = 'Zeker weten?'; setTimeout(() => { delete b.dataset.sure; b.textContent = 'Verwijderen'; }, 4000); return; }
  ANTUI.lists = ANTUI.lists.filter(l => l !== s); ANTUI.cur = ANTUI.lists.at(-1) || null; antStore(s.id); antDraw();
}

/* ---------- the table ---------- */
const antVal = (h, k) => k === 'mod' ? antMod(h) : h[k];
function antSorted() {
  const k = ANTUI.sort, d = ANTUI.desc ? -1 : 1;
  return ANTUI.cur.hits.slice().sort((a, b) => { const x = antVal(a, k), y = antVal(b, k); return d * (typeof x === 'string' ? x.localeCompare(y, 'nl') : x - y) || a.f - b.f; });
}
function antRow(h) {
  const tr = document.createElement('tr'), td = t => { const c = document.createElement('td'); c.textContent = t; tr.append(c); return c; };
  const b = document.createElement('button'), i = document.createElement('input'), label = antNum(h.f / 1000, 3); tr.h = h;
  b.type = 'button'; b.className = 'f'; b.textContent = label; b.title = 'Luister op ' + label + ' MHz'; b.addEventListener('click', () => setPreset([h.name, h.f, h.mode])); td('').append(b);
  const mark = h.ovf ? 'overstuurd' : h.spur ? 'mogelijk storing' : '', c = td(antMod(h));
  if (mark) { const m = document.createElement('span'); m.className = 'mark'; m.textContent = mark; c.append(m); }
  td(antNum(h.snr, 1)); td(antNum(h.db, 1));
  i.type = 'text'; i.maxLength = 60; i.value = h.name; i.placeholder = 'naam'; i.setAttribute('aria-label', 'Naam van ' + label + ' MHz');
  i.addEventListener('input', () => { h.name = i.value.trim(); clearTimeout(ANTUI.timer); ANTUI.timer = setTimeout(antStore, 500); }); td('').append(i);
  return tr;
}
function antDraw() {
  const s = ANTUI.cur; $('#antCard').hidden = !s; $('#antRange').hidden = true; if (!s) return;
  const date = new Date(s.date), n = s.hits.length, done = ANTUI.lists.find(l => l.complete && l.ranges.length);
  setText($('#antCount'), n.toLocaleString('nl') + (n === 1 ? ' frequentie' : ' frequenties') + ' · ' + (isNaN(date) ? '' : date.toLocaleString('nl', { dateStyle: 'medium', timeStyle: 'short' })) + (s.complete ? '' : ' · onvolledige scan') + (s.missed ? ' · ' + s.missed + ' vensters gemist' : ''));
  const r = s.complete && s.ranges.length ? s : ANTUI.range || done; if (r && r.ranges.length) { ANTUI.range = r; setText($('#antRange'), antTitle(r.ranges)); $('#antRange').hidden = false; }
  $('#antLists').replaceChildren(...ANTUI.lists.map(l => new Option(l.id === ANT_LAST ? 'Laatste scan' : l.name, l.id, false, l === s)));
  $('#antCsv').disabled = !n; setText($('#antSave'), s.id === ANT_LAST ? 'Opslaan als …' : 'Naam wijzigen …');
  const t = ANT_TYPES.find(t => t.id === s.type), bands = $('#antBands'); bands.replaceChildren(); bands.hidden = !t;
  if (t) for (const b of antCheck(s.hits, t, s.hz || []).bands) { const e = document.createElement('span'); e.className = 'pill' + (b.n ? ' on' : ''); e.textContent = b.mhz.map(f => String(f).replace('.', ',')).join(' – ') + ' MHz: ' + b.say; bands.append(e); }
  $$('#antTable th').forEach(th => { if (th.firstElementChild.dataset.k === ANTUI.sort) th.setAttribute('aria-sort', ANTUI.desc ? 'descending' : 'ascending'); else th.removeAttribute('aria-sort'); });
  ANTUI.rows = antSorted(); $('#antScroll').scrollTop = 0; antRows();
}
/* only the rows in sight exist as elements, so the length of the list makes no difference */
function antRows() {
  const box = $('#antScroll'), n = ANTUI.rows.length, a = Math.max(0, Math.floor(box.scrollTop / ANT_ROW) - 10), b = Math.min(n, a + Math.ceil((box.clientHeight || 500) / ANT_ROW) + 20);
  const gap = k => { const tr = document.createElement('tr'); tr.className = 'gap'; tr.style.height = k * ANT_ROW + 'px'; return tr; };
  $('#antTable').setAttribute('aria-rowcount', n + 1); $('#antTable tbody').replaceChildren(...(a ? [gap(a)] : []), ...ANTUI.rows.slice(a, b).map((h, i) => { const tr = antRow(h); tr.setAttribute('aria-rowindex', a + i + 2); return tr; }), ...(b < n ? [gap(n - b)] : [])); ANTUI.from = a; ANTUI.to = b; antSync();
}
function antScrolled() {
  const box = $('#antScroll'), a = Math.floor(box.scrollTop / ANT_ROW), b = Math.min(ANTUI.rows.length, a + Math.ceil(box.clientHeight / ANT_ROW)); if (a >= ANTUI.from && b <= ANTUI.to) return;
  const el = document.activeElement, h = el && el.closest && el.closest('#antTable tr'), was = h && el.tagName === 'INPUT' ? [h.h, el.selectionStart] : null; antRows();
  if (was) for (const tr of $('#antTable tbody').children) if (tr.h === was[0]) { const i = $('input', tr); i.focus({ preventScroll: true }); i.setSelectionRange(was[1], was[1]); }
}
/* marks the frequency you are listening to */
function antSync() { if (ANTUI.cur) for (const tr of $('#antTable tbody').children) tr.classList.toggle('on', !!tr.h && Math.abs(tr.h.f - S.f) < 0.01); }

/* ---------- the window of the scan ---------- */
function antOpen() {
  if (SRC === SIM) { toast('De antenne freq detector heeft een echte ontvanger nodig: verbind eerst de RTL-SDR', 4000); cardOpen(); return; }
  const p = sdrProfile(SRC), g = $('#antGainSel'), was = g.value;
  g.replaceChildren(new Option('Automatisch', ''), ...(p.gains || []).map(v => new Option(antNum(v, 1) + ' dB', v))); g.value = was; if (g.selectedIndex < 0) g.value = '';
  antWhat(); $('#antSetup').hidden = false; $('#antBusy').hidden = true; if (!$('#antDlg').open) $('#antDlg').showModal(); $('#antGo').focus();
}
function antWhat() {
  const p = sdrProfile(SRC), hz = sdrMerge(p.hz), min = Math.ceil(sdrTime(antPlan(p.hz, p.rate, p.use).length, 360, +$('#antRounds').value) / 60);
  setText($('#antWhat'), 'Zoekt met je ' + p.n + ' alles af van ' + hz.map(([a, b]) => String(+(a / 1e6).toFixed(1)).replace('.', ',') + ' tot ' + String(+(b / 1e6).toFixed(1)).replace('.', ',')).join(' en ') + ' MHz. Dat duurt ongeveer ' + min + ' minuten. Zolang staat het geluid uit en kun je de radio niet bedienen.');
}
async function antStart(ranges) {
  const type = $('#antType').value; Object.assign(ANT, { rounds: +$('#antRounds').value, floor: +$('#antFloor').value, gain: $('#antGainSel').value === '' ? null : +$('#antGainSel').value });
  $('#antSetup').hidden = true; $('#antBusy').hidden = false; $('#antStop').disabled = false; $('#antProg').removeAttribute('value'); setText($('#antStep'), 'Gain kiezen …'); setText($('#antMsg'), 'Dit duurt een paar seconden.'); $('#antStop').focus();
  if (navigator.wakeLock) navigator.wakeLock.request('screen').then(w => { ANTUI.wake = w; if (!ANT.on) antAwake(); }, () => {});
  ANTUI.type = type; ANTUI.step = '';
  try { await antRun(ranges); } catch (e) { console.error('antscan', e); toast('De scan is mislukt: ' + e.message, 5000); $('#antDlg').close(); }
}
function antAwake() { if (ANTUI.wake) { ANTUI.wake.release().catch(() => {}); ANTUI.wake = null; } }
/* from antRun: the step, which part of it is done, where, and how many signals so far */
function antShow(step, part, hz, n) {
  if (step !== ANTUI.step) { ANTUI.step = step; ANTUI.t0 = performance.now(); setText($('#antStep'), step === 'Zoeken' ? 'Stap 1 van 2: zoeken' : 'Stap 2 van 2: signalen controleren'); }
  const s = (performance.now() - ANTUI.t0) / 1000, left = part > 0.02 ? s / part * (1 - part) : 0; $('#antProg').value = part;
  setText($('#antMsg'), antNum(hz / 1e6, 1) + ' MHz · ' + n + (n === 1 ? ' signaal' : ' signalen') + (step === 'Zoeken' ? ' gevonden' : ' bevestigd') + (left ? ' · nog ' + (left > 90 ? 'ongeveer ' + Math.round(left / 60) + ' minuten' : 'ongeveer ' + Math.max(5, Math.ceil(left / 5) * 5) + ' seconden') : ''));
}
function antEnd(full) {
  antAwake(); if ($('#antDlg').open) $('#antDlg').close();
  if (!full && !ANT.hits.length) { toast('Scan geannuleerd', 3000); return; }
  if (full && !ANT.hits.length) { toast('Geen signalen boven ' + ANT.floor + ' dB gevonden. Kies bij Meer opties een lagere grens en controleer de antenne.', 7000); return; }
  const names = new Map(presetPoints().map(p => [Math.round(p.f), p])), hits = ANT.hits.map(h => { const f = Math.round(h.f), p = h.w <= ANT_WIDE && (names.get(f) || names.get(f - 1) || names.get(f + 1)); return { ...h, name: p ? p.t : '' }; });
  const s = { id: ANT_LAST, name: '', date: new Date().toISOString(), complete: full, dev: ANT.dev.id, hz: ANT.dev.hz, rate: SRC.rate, gain: ANT.g, floor: ANT.floor, rounds: ANT.rounds, type: ANTUI.type, missed: ANT.missed, ranges: antRanges(hits), noise: ANT.noise, hits };
  ANTUI.lists = [s, ...ANTUI.lists.filter(l => l.id !== ANT_LAST)]; ANTUI.cur = s; ANTUI.sort = 'f'; ANTUI.desc = false; antStore(); antDraw();
  $('#antCard').scrollIntoView({ behavior: 'smooth', block: 'start' });
  toast(full ? 'Scan klaar: ' + hits.length + ' frequenties gevonden' : 'Scan geannuleerd: ' + hits.length + ' frequenties bewaard', 5000);
}
function initAnt() {
  $('#antType').append(new Option('Weet ik niet', ''), ...ANT_TYPES.map(t => new Option(t.n, t.id)));
  $('#antBtn').addEventListener('click', antOpen); $('#antAgain').addEventListener('click', antOpen); $('#antClose').addEventListener('click', () => $('#antDlg').close());
  $('#antGo').addEventListener('click', () => antStart()); $('#antRounds').addEventListener('change', antWhat);
  $('#antStop').addEventListener('click', () => { ANT.stop = true; $('#antStop').disabled = true; setText($('#antStep'), 'Stoppen …'); });
  $('#antDlg').addEventListener('keydown', e => { if (e.key === 'Escape' && ANT.on) e.preventDefault(); });      // not by accident after five minutes
  $('#antDlg').addEventListener('cancel', e => { if (ANT.on) e.preventDefault(); });
  $('#antDlg').addEventListener('close', () => { if (ANT.on) ANT.stop = true; });
  $('#antCsv').addEventListener('click', antDownload); $('#antDel').addEventListener('click', antRemove);
  $('#antSave').addEventListener('click', () => { $('#antName').value = ANTUI.cur.name; $('#antNameDlg').returnValue = ''; $('#antNameDlg').showModal(); $('#antName').select(); });
  $('#antNameX').addEventListener('click', () => $('#antNameDlg').close('cancel'));
  $('#antNameDlg').addEventListener('close', () => { if ($('#antNameDlg').returnValue === 'ok') antSaveAs($('#antName').value); });
  $('#antLists').addEventListener('change', e => { ANTUI.cur = ANTUI.lists.find(l => l.id === e.target.value); antStore(); antDraw(); });
  $$('#antTable th button').forEach(b => b.addEventListener('click', () => { ANTUI.desc = ANTUI.sort === b.dataset.k && !ANTUI.desc; ANTUI.sort = b.dataset.k; antDraw(); }));
  let raf = 0; $('#antScroll').addEventListener('scroll', () => { if (!raf) raf = requestAnimationFrame(() => { raf = 0; antScrolled(); }); }, { passive: true });
  antDraw(); antLoad();
}

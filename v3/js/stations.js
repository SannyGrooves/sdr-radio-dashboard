/* stations.js – the preset browser at the bottom of the page: the presets of presets.js, the stations found
 * by the autoscan, the library in data/library.csv, plus a list that the user reads in (the ILGRadio database: up to 90,000 lines). The data and the searching are in stations-worker.js; here only the
 * rows that are in sight exist as elements, so the length of the list makes no difference. */
'use strict';

const PB_PAGE = 100;      // rows per request
const PB = {
  w: null, calls: new Map(), id: 0, up: false, tries: 0, sort: 'f', desc: false, count: 0, total: 0, seq: 0, pages: new Map(), sel: -1, rows: [], rowH: 28, timer: 0, info: null, busy: false,
  /* a worker sometimes does not start at all (seen on Apple silicon): then replace it */
  spawn() {
    const w = this.w = new Worker('js/stations-worker.js');
    w.onmessage = ({ data: m }) => {
      if (w !== this.w) return; this.up = true;
      if (m.progress) { pbNote(m.progress.toLocaleString('nl') + ' zenders gelezen …'); return; }
      const c = this.calls.get(m.id); this.calls.delete(m.id); if (c) m.error ? c.rej(new Error(m.error)) : c.res(m.ok);
    };
    w.onerror = e => console.error('stations worker', e.message);
    setTimeout(() => {
      if (this.up || w !== this.w) return;
      w.terminate(); if (++this.tries > 5) { pbNote('De presetbrowser kon niet starten. Herlaad de pagina.', true); return; }
      this.spawn(); for (const [id, c] of this.calls) this.w.postMessage({ id, call: c.call, arg: c.arg });
    }, 4000);
  },
  call(call, arg) { const id = ++this.id; return new Promise((res, rej) => { this.calls.set(id, { call, arg, res, rej }); this.w.postMessage({ id, call, arg }); }); }
};
const pbNote = (t, bad) => { const el = $('#pbNote'); el.textContent = t; el.classList.toggle('bad', !!bad); };
const pbTime = m => String(Math.floor(m / 60)).padStart(2, '0') + String(m % 60).padStart(2, '0');
const pbDays = d => d && d !== 127 ? ['zo', 'ma', 'di', 'wo', 'do', 'vr', 'za'].filter((_, i) => d & 1 << i).join(' ') : '';
const pbMode = r => r.m || autoMode(r.f);
const pbFreq = f => f < 30000 ? String(f).replace('.', ',') + ' kHz' : (f / 1000).toLocaleString('nl', { minimumFractionDigits: 3, maximumFractionDigits: 6, useGrouping: false }) + ' MHz';

function pbOptions(sel, first, list) {      // [value, text] pairs; keeps the choice if it still exists
  const was = sel.value; sel.replaceChildren(new Option(first, ''), ...list.map(([v, t]) => new Option(t, v)));
  sel.value = was; if (sel.selectedIndex < 0) sel.value = '';
}
function pbInfo(i) {
  PB.info = i; const l = i.list, has = v => v.map(([n, k]) => [n, n + ' (' + k + ')']);
  pbOptions($('#pbLang'), 'alle talen', has(i.lang)); pbOptions($('#pbCty'), 'alle landen', has(i.cty));
  $('#pbLang').hidden = $('#pbCty').hidden = $('#pbNowL').hidden = !l && !i.lib; $('#pbDel').hidden = !l;
  pbOptions($('#pbSrc'), 'alle presets', [['scan', SCAN_GROUP + ' (' + i.scans.toLocaleString('nl') + ')'], ['own', 'alleen voorinstellingen'], ...(i.lib ? [['lib', 'alleen bibliotheek']] : []), ...(l ? [['list', 'alleen ingelezen lijst']] : [])]);
  if (!l && !i.lib) $('#pbNow').checked = false;
  $('#pbHelp').hidden = !!l; $('#pbDel').textContent = 'Lijst wissen'; $('#pbLoad').textContent = l ? 'Andere lijst inlezen' : 'ILGRadio-lijst inlezen';
  pbNote(l ? l.name + ' · ' + l.count.toLocaleString('nl') + ' zenders · ingelezen op ' + new Date(l.date).toLocaleDateString('nl') + (l.bad ? ' · ' + l.bad + ' regels zonder geldige frequentie overgeslagen' : '') : '');
}

/* ---------- searching ---------- */
async function pbSearch(keep) {      // keep: stay at the same place, for the refresh every minute
  const seq = ++PB.seq, band = BANDS[$('#pbBand').value];
  let r; try {
    r = await PB.call('query', { q: $('#pbQ').value, src: $('#pbSrc').value, lang: $('#pbLang').value, cty: $('#pbCty').value, now: $('#pbNow').checked, lo: band ? band.a : 0, hi: band ? band.b : 0, sort: PB.sort, desc: PB.desc, time: Date.now() });
  } catch (e) { pbNote(e.message, true); return; }
  if (seq !== PB.seq) return;      // there is a newer search
  PB.pages.clear(); PB.count = r.count; PB.total = r.total;
  if (!keep) { PB.sel = -1; $('#pbList').scrollTop = 0; } else if (PB.sel >= r.count) PB.sel = -1;
  $('#pbCount').textContent = r.count === r.total ? r.total.toLocaleString('nl') + ' presets' : r.count.toLocaleString('nl') + ' van ' + r.total.toLocaleString('nl') + ' presets';
  $('#pbEmpty').hidden = r.count > 0;
  setText($('#pbEmpty'), $('#pbSrc').value === 'scan' && !S.scans.length ? 'Nog niets gescand. Klik bovenaan op Autoscan om zenders te zoeken.' : 'Geen presets gevonden. Wis de filters of zoek op iets anders.');
  pbDraw();
}
/* a preset in the form of the worker */
const pbOwn = (g, c) => ({ f: c[1], n: (g.s ? g.s + ' ' : '') + c[0], m: c[2], mod: MODE_NAME[c[2]], t0: -1, t1: -1, d: 0, a: 0, b: 0, st: '', lang: '', tgt: '', loc: '', cty: '', adm: '', pw: 0, call: '', rem: c[3], g: g.n });
async function pbScans() {
  if (!PB.info) return;
  const g = scanGroup();
  try { pbInfo(await PB.call('scans', g.c.map(c => ({ ...pbOwn(g, c), scan: true })))); await pbSearch(true); } catch (e) { pbNote(e.message, true); }
}
async function pbShow(src) { await pbReset(); $('#pbSrc').value = src; await pbSearch(); $('#browser').scrollIntoView({ behavior: 'smooth' }); }
function pbReset() { for (const id of ['#pbQ', '#pbSrc', '#pbBand', '#pbLang', '#pbCty']) $(id).value = ''; $('#pbNow').checked = false; return pbSearch(); }
const pbSoon = () => { clearTimeout(PB.timer); PB.timer = setTimeout(pbSearch, 120); };
async function pbPage(n) {      // rows n*PB_PAGE and on, from the worker
  if (PB.pages.has(n)) return PB.pages.get(n);
  const pages = PB.pages, seq = PB.seq; pages.set(n, null);
  try { const rows = await PB.call('rows', { from: n * PB_PAGE, n: PB_PAGE, time: Date.now() }); if (seq !== PB.seq || pages !== PB.pages) return null; pages.set(n, rows); pbDraw(); return rows; }
  catch (e) { pages.delete(n); return null; }
}
async function pbRow(i) {
  const n = Math.floor(i / PB_PAGE), seq = PB.seq;
  while (seq === PB.seq) { const p = PB.pages.get(n) || await pbPage(n); if (p) return p[i % PB_PAGE]; await new Promise(r => setTimeout(r, 20)); }
  return null;
}

/* ---------- the list ---------- */
function pbMakeRow() {
  const el = document.createElement('div'); el.className = 'pbrow'; el.setAttribute('role', 'option');
  el.append(...['f', 'n', 't', 'lang', 'tgt', 'loc', 'mod'].map(c => { const s = document.createElement('span'); s.className = 'c-' + c; return s; }));
  $('#pbRows').append(el); return el;
}
function pbDraw() {
  const box = $('#pbList'), H = PB.rowH = parseFloat(getComputedStyle(box).getPropertyValue('--row')) || 28, from = Math.max(0, Math.floor(box.scrollTop / H) - 4), n = Math.max(0, Math.min(PB.count - from, Math.ceil(box.clientHeight / H) + 8));
  $('#pbRows').style.height = PB.count * H + 'px';
  while (PB.rows.length < n) PB.rows.push(pbMakeRow());
  PB.rows.forEach((el, k) => {
    el.hidden = k >= n; if (el.hidden) { el.r = null; return; }
    const i = from + k, page = PB.pages.get(Math.floor(i / PB_PAGE)), r = page ? page[i % PB_PAGE] : null, c = el.children;
    if (page === undefined) pbPage(Math.floor(i / PB_PAGE));
    el.i = i; el.r = r; el.id = 'pb' + i; el.style.transform = `translateY(${i * H}px)`;
    el.setAttribute('aria-setsize', PB.count); el.setAttribute('aria-posinset', i + 1); el.setAttribute('aria-selected', i === PB.sel);
    const time = r && r.t0 >= 0 ? pbTime(r.t0) + '–' + pbTime(r.t1) : '', where = r ? r.g ? r.g + ' · ' + r.rem : [r.loc, r.cty].filter(Boolean).join(', ') : '';
    const text = r ? [pbFreq(r.f), r.n, time, r.lang, r.tgt, where, r.mod || MODE_NAME[pbMode(r)]] : ['…', '', '', '', '', '', ''];
    text.forEach((t, j) => setText(c[j], t));
    el.classList.toggle('off', !!r && r.on === false); el.classList.toggle('air', !!r && r.on === true); el.classList.toggle('scan', !!r && !!r.scan);
    el.title = r ? [r.n, pbFreq(r.f) + ' ' + (r.mod || MODE_NAME[pbMode(r)]), time && time + ' UTC' + (pbDays(r.d) ? ' (' + pbDays(r.d) + ')' : '') + (r.on ? ', nu in de lucht' : ''), r.lang, r.tgt && 'naar ' + r.tgt, where, r.pw && r.pw + ' kW', r.call, r.g ? '' : r.rem, r.st === 'I' && 'inactief'].filter(Boolean).join('\n') : '';
  });
  const a = $('#pbList'); if (PB.sel >= 0) a.setAttribute('aria-activedescendant', 'pb' + PB.sel); else a.removeAttribute('aria-activedescendant');
  syncBrowser();
}
/* marks the station you are listening to, and what the source cannot receive */
function syncBrowser() {
  for (const el of PB.rows) if (el.r) { el.classList.toggle('on', Math.abs(el.r.f - S.f) < 0.01); el.classList.toggle('na', !SRC.inRange(el.r.f * 1000)); }
}
function pbSelect(i, center) {
  if (!PB.count) return; PB.sel = i = clamp(i, 0, PB.count - 1);
  const box = $('#pbList'), H = PB.rowH, y = i * H;
  if (center) box.scrollTop = y - (box.clientHeight - H) / 2; else if (y < box.scrollTop) box.scrollTop = y; else if (y + H > box.scrollTop + box.clientHeight) box.scrollTop = y + H - box.clientHeight;
  pbDraw();
}
async function pbTune(i) { pbSelect(i); const r = await pbRow(PB.sel); if (!r) return; const m = r.scan && S.scans.find(m => m.f === r.f && m.mode === r.m); if (m) scanRecall(m); else setPreset([r.n, r.f, pbMode(r)]); }
async function pbHere() { const i = await PB.call('near', S.f); if (i >= 0) pbSelect(i, true); }
async function pbStep(d) {      // previous / next: from the chosen row, or else from the frequency you are on
  if (!PB.count) return;
  const r = PB.sel >= 0 ? await pbRow(PB.sel) : null;
  if (r && Math.abs(r.f - S.f) < 0.01) return pbTune(PB.sel + d);
  const i = await PB.call('near', S.f), at = await pbRow(i), up = PB.desc ? -1 : 1; if (!at) return;
  const past = PB.sort === 'f' && (at.f - S.f) * d * up > 0.01;      // the nearest one already lies in the wanted direction
  return pbTune(past ? i : i + d);
}

/* ---------- reading in a list ---------- */
async function pbImport(file) {
  if (!file || PB.busy) return;
  PB.busy = true; $('#pbLoad').disabled = $('#pbDel').disabled = true; pbNote(file.name + ' wordt gelezen …');
  try {
    const i = await PB.call('load', file); pbInfo(i); await pbReset();
    if (i.kept) { if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {}); }
    else pbNote('De lijst werkt, maar kon niet worden bewaard. Na herladen moet je hem opnieuw inlezen.', true);
    toast(i.list.count.toLocaleString('nl') + ' zenders ingelezen');
  } catch (e) { pbNote(e.message, true); }
  PB.busy = false; $('#pbLoad').disabled = $('#pbDel').disabled = false;
}
async function pbRemove() {
  const b = $('#pbDel'); if (!b.dataset.sure) { b.dataset.sure = 1; b.textContent = 'Zeker weten?'; setTimeout(() => { delete b.dataset.sure; b.textContent = 'Lijst wissen'; }, 4000); return; }
  try { pbInfo(await PB.call('remove')); pbSearch(); } catch (e) { pbNote(e.message, true); }
}

async function initBrowser() {
  const box = $('#pbList'), card = $('#browser');
  PB.spawn();
  pbOptions($('#pbBand'), 'alle banden', BANDS.map((b, i) => [i, b]).sort((x, y) => x[1].a - y[1].a).map(([i, b]) => [i, b.n]));
  $('#pbQ').addEventListener('input', pbSoon);
  $('#pbQ').addEventListener('keydown', e => { if (e.key === 'ArrowDown' || e.key === 'Enter') { e.preventDefault(); box.focus(); pbSelect(Math.max(0, PB.sel)); if (e.key === 'Enter') pbTune(PB.sel); } });
  for (const id of ['#pbSrc', '#pbBand', '#pbLang', '#pbCty', '#pbNow']) $(id).addEventListener('change', () => pbSearch());
  $('#pbClear').addEventListener('click', pbReset);
  $$('#pbHead button').forEach(b => b.addEventListener('click', () => {
    PB.desc = PB.sort === b.dataset.sort && !PB.desc; PB.sort = b.dataset.sort;
    $$('#pbHead button').forEach(x => x.setAttribute('aria-sort', x !== b ? 'none' : PB.desc ? 'descending' : 'ascending')); pbSearch();
  }));
  let raf = 0; box.addEventListener('scroll', () => { if (!raf) raf = requestAnimationFrame(() => { raf = 0; pbDraw(); }); }, { passive: true });
  new ResizeObserver(pbDraw).observe(box);
  box.addEventListener('click', e => { const el = e.target.closest('.pbrow'); if (el && el.r) pbTune(el.i); });
  box.addEventListener('keydown', e => {      // in the list the arrows are for the list, not for tuning
    const page = Math.max(1, Math.floor(box.clientHeight / PB.rowH) - 1), go = { ArrowDown: PB.sel + 1, ArrowUp: PB.sel - 1, PageDown: PB.sel + page, PageUp: PB.sel - page, Home: 0, End: PB.count - 1 }[e.key];
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (go !== undefined) pbSelect(go); else if (e.key === 'Enter' && PB.sel >= 0) pbTune(PB.sel); else return;
    e.preventDefault(); e.stopPropagation();
  });
  $('#pbPrev').addEventListener('click', () => pbStep(-1)); $('#pbNext').addEventListener('click', () => pbStep(1)); $('#pbHere').addEventListener('click', pbHere);
  $('#pbLoad').addEventListener('click', () => $('#pbFile').click()); $('#pbDel').addEventListener('click', pbRemove);
  $('#pbFile').addEventListener('change', e => { pbImport(e.target.files[0]); e.target.value = ''; });
  // drop a file anywhere on the card; next to it the browser would leave the page to show the file
  window.addEventListener('dragover', e => { if ([...e.dataTransfer.types].includes('Files')) { e.preventDefault(); card.classList.toggle('drop', card.contains(e.target)); } });
  window.addEventListener('dragleave', e => { if (!e.relatedTarget) card.classList.remove('drop'); });
  window.addEventListener('drop', e => { if (![...e.dataTransfer.types].includes('Files')) return; e.preventDefault(); card.classList.remove('drop'); if (card.contains(e.target)) pbImport(e.dataTransfer.files[0]); });
  setInterval(() => { if (PB.info && (PB.info.lib || PB.info.list) && !document.hidden && !PB.busy) pbSearch(true); }, 60000);      // what is on the air changes
  const own = PRESETS.flatMap(g => g.c.map(c => pbOwn(g, c)));
  try { pbInfo(await PB.call('init', own)); await pbSearch(); if (S.scans.length) pbScans(); } catch (e) { pbNote(e.message, true); }
}

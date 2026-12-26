/* stations-worker.js – the data behind the station browser (stations.js), away from the page so that a list of
 * 90,000 stations never holds up the screen or the sound.
 *
 * Reads the ILGRadio database (https://www.ilgradio.com) in the forms in which it is supplied or saved:
 * CSV, dBASE (.dbf), Excel (.xlsx), and a .zip with one of these. Other lists work too when the first row has column
 * names from COLUMNS. The list is kept in IndexedDB in this browser and never leaves the computer.
 * The library in data/library.csv (made by tools/build-library.py) comes with the console and is read in the same way.
 * Field names and codes: https://www.ilgradio.com/structure/ab-structure.html and structure-s-t.html */
'use strict';

const MAX_ROWS = 300000;
const NO_COLS = 'De kolommen FREQ en STATION ontbreken in de eerste rij. Kies het dBASE- of CSV-bestand van ILGRadio.';
const COLUMNS = {      // our name: the names in the file; the longer ones are those of the ILGRadio CSV
  f: /^(FREQ|FREQUENCY|FREQUENTIE|KHZ|FREQKHZ)$/, mhz: /^MHZ$/, n: /^(STATION\b.*|NAME|NAAM|ZENDER)$/, utc: /^(UTC|TIME|TIJD|TIMES?:UTC)$/, start: /^START$/, stop: /^STOP$/,
  days: /^(DAYS|DAGEN)$/, lang: /^(LANGUAGE|TAAL)$/, tgt: /^(TARGET|DOELGEBIED)$/, loc: /^(LOCATION\b.*|LOCATIE)$/, pw: /^(POWER|POWERKW|VERMOGEN)$/, mod: /^(MOD|M|MODE|MODUS)$/, modt: /^MODTYPE?$/,
  adm: /^(ADM|ITU)$/, cty: /^(COUNTRY\b.*|LAND)$/, call: /^(CALL\b.*|CALLSIGN)$/, rem: /^(REMARKS\b.*|OPMERKING)$/, note: /^(NOTES\b.*|PROGRAM)$/, st: /^(STATUS|S)$/, from: /^FDATE$/, to: /^TDATE$/
};

/* ---------- reading files ---------- */
class ImportError extends Error {}
const bytesOf = async blob => new Uint8Array(await blob.arrayBuffer());
/* DOS code pages 437 and 850 are the same for these letters */
const DOS = 'ÇüéâäàåçêëèïîìÄÅÉæÆôöòûùÿÖÜø£Ø×ƒáíóúñÑ';
const dosText = s => s.replace(/[\x80-\xff\u0152-\u2122]/g, c => { const b = DOS_BYTE.get(c); return b === 0xe1 ? 'ß' : DOS[b - 128] || c; });
const DOS_BYTE = new Map([...new TextDecoder('windows-1252').decode(Uint8Array.from({ length: 128 }, (_, i) => i + 128))].map((c, i) => [c, i + 128]));

/* a .zip as a list of files; the size and place of each file are in the directory at the end */
async function unzip(blob) {
  const tail = await bytesOf(blob.slice(-65557)), v = new DataView(tail.buffer); let e = tail.length - 22;
  while (e >= 0 && v.getUint32(e, true) !== 0x06054b50) e--;
  if (e < 0) throw new ImportError('Het zip-bestand is beschadigd of niet volledig gedownload.');
  const n = v.getUint16(e + 10, true), at = v.getUint32(e + 16, true), dir = await bytesOf(blob.slice(at, at + v.getUint32(e + 12, true))), d = new DataView(dir.buffer), list = [];
  for (let i = 0, p = 0; i < n && p + 46 <= dir.length; i++) {
    const nl = d.getUint16(p + 28, true), size = d.getUint32(p + 20, true), off = d.getUint32(p + 42, true), method = d.getUint16(p + 10, true), locked = d.getUint16(p + 8, true) & 1;
    list.push({
      name: new TextDecoder().decode(dir.subarray(p + 46, p + 46 + nl)), size: d.getUint32(p + 24, true),
      async stream() {
        if (locked) throw new ImportError('Dit zip-bestand heeft een wachtwoord. Pak het eerst uit en kies daarna het bestand dat erin zit.');
        const h = new DataView((await bytesOf(blob.slice(off, off + 30))).buffer), from = off + 30 + h.getUint16(26, true) + h.getUint16(28, true), raw = blob.slice(from, from + size).stream();
        if (method !== 0 && method !== 8) throw new ImportError('Dit zip-bestand is op een ongewone manier ingepakt. Pak het eerst uit en kies daarna het bestand dat erin zit.');
        return method ? raw.pipeThrough(new DecompressionStream('deflate-raw')) : raw;
      }
    });
    p += 46 + nl + d.getUint16(p + 30, true) + d.getUint16(p + 32, true);
  }
  return list;
}
/* any supported file: calls row(array of texts) for each row, the first one has the column names */
async function readFile(blob, name, row, depth = 0) {
  const head = await bytesOf(blob.slice(0, 32)), sig = String.fromCharCode(...head.subarray(0, 4));
  if (sig === 'PK\x03\x04') {
    const files = await unzip(blob);
    if (files.some(f => f.name === 'xl/workbook.xml')) return readXlsx(files, row);
    const inner = files.filter(f => /\.(csv|dbf|xlsx)$/i.test(f.name)).sort((a, b) => /dbf$/i.test(b.name) - /dbf$/i.test(a.name) || b.size - a.size)[0];      // dBASE names its own columns: the surest one
    if (!inner || depth) throw new ImportError('In dit zip-bestand zit geen CSV-, dBASE- of Excel-bestand.');
    return readFile(await new Response(await inner.stream()).blob(), inner.name, row, depth + 1);
  }
  if (sig === '\xd0\xcf\x11\xe0') throw new ImportError('Dit is een oud Excel-bestand (.xls). Open het in Excel en sla het op als .xlsx of CSV.');
  if (sig.startsWith('%PDF')) throw new ImportError('Een PDF kan niet worden ingelezen. Kies het CSV-, dBASE- of Excel-bestand.');
  if (/\.dbf$/i.test(name) || [3, 0x30, 0x83, 0x8b, 0xf5].includes(head[0])) return readDbf(await bytesOf(blob), row);
  return readCsv(await bytesOf(blob), row);
}
function readDbf(u, row) {
  if (u.length < 65) throw new ImportError('Het dBASE-bestand is leeg of beschadigd.');
  const v = new DataView(u.buffer), n = v.getUint32(4, true), hl = v.getUint16(8, true), rl = v.getUint16(10, true), dos = u[29] < 32 && u[29] !== 3, cols = [], dec = new TextDecoder('windows-1252');
  for (let p = 32, at = 1; p + 32 <= hl && u[p] !== 13; p += 32) { const len = u[p + 16]; cols.push([dec.decode(u.subarray(p, p + 11)).split('\0')[0], at, at + len]); at += len; }
  if (!cols.length || !rl) throw new ImportError('Het dBASE-bestand is beschadigd.');
  row(cols.map(c => c[0]));
  for (let i = 0, p = hl; i < n && p + rl <= u.length; i++, p += rl) {
    if (u[p] === 0x2a) continue;      // deleted
    let s = dec.decode(u.subarray(p, p + rl)); if (dos && /[^\x00-\x7f]/.test(s)) s = dosText(s);
    row(cols.map(c => s.slice(c[1], c[2])));
  }
}
function readCsv(u, row) {
  let s; const enc = u[0] === 0xff && u[1] === 0xfe ? 'utf-16le' : 'utf-8';
  try { s = new TextDecoder(enc, { fatal: true }).decode(u); } catch (e) { s = new TextDecoder('windows-1252').decode(u); let k = 0; for (const b of u) if (b > 127) k += b < 0xa6 ? 1 : -1; if (k > 0) s = dosText(s); }      // written by DOS or by Windows
  const first = s.slice(0, s.search(/[\r\n]|$/)), sep = [';', '\t', '|', ','].map(c => [c, first.split(c).length]).sort((a, b) => b[1] - a[1])[0];
  if (sep[1] < 3) throw new ImportError('Dit bestand heeft geen herkenbare kolommen. Kies het CSV-, dBASE- of Excel-bestand van ILGRadio.');
  const c = sep[0];
  for (let i = 0; i < s.length;) {
    let e = s.indexOf('\n', i); if (e < 0) e = s.length;
    const l = s.slice(i, e).replace(/\r$/, '');
    if (!l.includes('"')) { if (l) row(l.split(c)); i = e + 1; continue; }
    const out = []; let end = false;      // with quotes: "" is a quote, and a field may contain the separator or a line end
    while (!end) {
      let t = '';
      if (s[i] === '"') { for (i++; i < s.length; i++) { if (s[i] !== '"') t += s[i]; else if (s[i + 1] === '"') { t += '"'; i++; } else { i++; break; } } }
      let k = i; while (k < s.length && s[k] !== c && s[k] !== '\n') k++;
      out.push(t + s.slice(i, k).replace(/\r$/, '')); end = s[k] !== c; i = k + 1;
    }
    row(out);
  }
}
/* an Excel sheet unpacked can be larger than one text may be: go through it piece by piece */
async function eachPart(file, endTag, fn) {
  const rd = (await file.stream()).pipeThrough(new TextDecoderStream()).getReader(); let buf = '';
  for (;;) {
    const { done, value } = await rd.read(); if (value) buf += value;
    const k = buf.lastIndexOf(endTag); if (k >= 0 && (done || buf.length > 200000)) { fn(buf.slice(0, k + endTag.length)); buf = buf.slice(k + endTag.length); }
    if (done) return;
  }
}
const XML = { amp: '&', lt: '<', gt: '>', quot: '"', apos: '\'' };
const unxml = s => s.includes('&') ? s.replace(/&(#x?)?(\w+);/g, (m, n, t) => n ? String.fromCodePoint(parseInt(t, n === '#x' ? 16 : 10) || 32) : XML[t] || m) : s;
const xmlText = s => { let t = ''; for (const m of s.replace(/<rPh[\s>][\s\S]*?<\/rPh>/g, '').matchAll(/<t(?:\s[^>]*)?>([^<]*)<\/t>/g)) t += m[1]; return unxml(t); };
async function readXlsx(files, row) {
  const get = n => files.find(f => f.name === n), text = async n => get(n) ? new Response(await get(n).stream()).text() : '';
  const id = /<sheet\s[^>]*r:id="([^"]+)"/.exec(await text('xl/workbook.xml')), rel = id && [...(await text('xl/_rels/workbook.xml.rels')).matchAll(/<Relationship\s[^>]*>/g)].map(m => m[0]).find(r => r.includes(`Id="${id[1]}"`));
  const target = rel && /Target="([^"]+)"/.exec(rel)[1], sheet = target && get(target.startsWith('/') ? target.slice(1) : 'xl/' + target), shared = [];
  if (!sheet) throw new ImportError('Het Excel-bestand kon niet worden gelezen. Sla het in Excel opnieuw op als .xlsx of CSV.');
  if (get('xl/sharedStrings.xml')) await eachPart(get('xl/sharedStrings.xml'), '</si>', s => { for (const m of s.matchAll(/<si>([\s\S]*?)<\/si>/g)) shared.push(xmlText(m[1])); });
  await eachPart(sheet, '</row>', s => {
    for (const r of s.matchAll(/<row[\s>][\s\S]*?<\/row>/g)) {
      const out = [];
      for (const [, attr, body] of r[0].matchAll(/<c(\s[^>]*?)?(?:\/>|>([\s\S]*?)<\/c>)/g)) {
        const ref = /\sr="([A-Z]+)/.exec(attr || ''), t = /\st="(\w+)"/.exec(attr || ''), val = body && /<v(?:\s[^>]*)?>([^<]*)<\/v>/.exec(body);
        const col = ref ? [...ref[1]].reduce((a, ch) => a * 26 + ch.charCodeAt(0) - 64, 0) - 1 : out.length;
        while (out.length < col) out.push('');
        out[col] = !body ? '' : t && t[1] === 's' ? shared[+val[1]] || '' : t && t[1] === 'inlineStr' ? xmlText(body) : val ? unxml(val[1]) : '';
      }
      row(out);
    }
  });
}

/* ---------- from a row in the file to a station ---------- */
/* a station: f kHz, n name, m mode of the console ('' = the usual one there), mod as in the file, t0/t1 minutes UTC (-1 = not
 * given), d days (bit 0 = Sunday, 0 = not given), a/b first and last date (yyyymmdd, 0 = whole season), st status, and texts */
function number(s) { s = s.trim(); const k = Math.max(s.lastIndexOf('.'), s.lastIndexOf(',')); return s ? +(k < 0 ? s : s.slice(0, k).replace(/[.,\s]/g, '') + '.' + s.slice(k + 1)) : NaN; }
function minutes(s) {
  s = s.trim(); if (/^0?\.\d+$/.test(s)) return Math.round(s * 1440);      // Excel keeps 04:00 as a part of a day
  const m = /^(\d{1,2}):?(\d\d)(?::\d\d)?$/.exec(s) || /^()(\d)$/.exec(s), t = m ? +m[1] * 60 + +m[2] : -1; return t <= 1440 && (!m || +m[2] < 60) ? t : -1;
}
function date(s) { const m = /^(\d\d?)(\d\d)(\d\d)$/.exec(s.trim()); return m && +m[1] && +m[2] ? 20000000 + +m[3] * 10000 + +m[2] * 100 + +m[1] : 0; }
const MOD1 = { A: 'AM', U: 'USB', L: 'LSB', I: 'ISB' };      // the CSV has one letter; D is DRM or another digital signal
const modName = (s, lang) => { const m = s.toUpperCase(); return m === 'D' ? /^DRM/i.test(lang) ? 'DRM' : 'DIG' : MOD1[m] || m; };
function modeOf(mod, type, f) {
  const m = mod, t = type.toUpperCase();
  if (['USB', 'LSB', 'CW', 'AM', 'WFM'].includes(m)) return m.toLowerCase();
  if (['FM', 'NFM'].includes(m)) return f >= 87500 && f <= 108000 ? 'wfm' : 'fm';
  if (m === 'DRM') return 'am';
  if (['DIG', 'ISB', 'RTTY', 'FSK'].includes(m)) return 'usb';
  return /^A3E/.test(t) ? 'am' : /^A1/.test(t) ? 'cw' : /^[JHR]3E/.test(t) ? 'usb' : '';
}
/* the ILGRadio files have rows of ### between the stations, and in the CSV the column names are spread over the first ones */
const filler = r => r.slice(1, 5).filter(c => String(c ?? '').startsWith('#')).length > 1;      // only the first columns: ## is also a sign in the hours G00-G23
function columns(heads) {
  const at = {}, up = heads.map(h => Array.from(h, n => String(n ?? '').replace(/^\ufeff/, '').replace(/^[#\s]+|[#\s]+$/g, '').toUpperCase()));
  for (const k in COLUMNS) for (const h of up) { const i = h.findIndex(n => COLUMNS[k].test(n)); if (i >= 0) { at[k] = i; break; } }
  return at;
}
async function importFile(blob, name, progress) {
  let at = null, bad = 0, said = performance.now(); const heads = [], rows = [], same = new Map();
  const one = s => { s = s.replace(/\s+/g, ' ').trim(); const k = same.get(s); if (k !== undefined) return k; same.set(s, s); return s; };      // every text once in memory
  await readFile(blob, name, r => {
    if (!at) {
      if (!heads.length || filler(r)) { heads.push(r); return; }
      at = columns(heads);
      if (at.f === undefined && at.mhz === undefined || at.n === undefined) throw new ImportError(NO_COLS);
    }
    if (filler(r)) return;
    const g = k => at[k] === undefined ? '' : one(String(r[at[k]] ?? '')), f = at.f !== undefined ? number(g('f')) : number(g('mhz')) * 1000;
    if (!(f >= 1 && f <= 3e6)) { bad++; return; }
    if (rows.length >= MAX_ROWS) throw new ImportError('Dit bestand heeft meer dan ' + MAX_ROWS.toLocaleString('nl') + ' regels. Dat is te veel voor de console.');
    const mod = modName(g('mod'), g('lang')), span = /^(\d{1,2}:?\d\d)\s*-\s*(\d{1,2}:?\d\d)$/.exec(g('utc')); let a = minutes(span ? span[1] : g('start')), b = minutes(span ? span[2] : g('stop')); if (a < 0 || b < 0) a = b = -1;
    let d = 0; if (/^[1-7 .\-_]*$/.test(g('days'))) for (const c of g('days')) if (c >= '1' && c <= '7') d |= 1 << (c - 1);
    rows.push({ f: Math.round(f * 1000) / 1000, n: g('n') || g('call') || '?', m: modeOf(mod, g('modt'), f), mod, t0: a, t1: b, d, a: date(g('from')), b: date(g('to')), st: g('st').toUpperCase(),
      lang: g('lang'), tgt: g('tgt'), loc: g('loc'), cty: g('cty') || g('adm'), adm: g('adm'), pw: number(g('pw')) || 0, call: g('call'), rem: one([g('rem'), g('note')].filter(Boolean).join(' · ')) });
    if (!(rows.length % 2000) && performance.now() - said > 250) { said = performance.now(); progress(rows.length); }
  });
  if (!at && heads.length) at = columns(heads);
  if (at && (at.f === undefined && at.mhz === undefined || at.n === undefined)) throw new ImportError(NO_COLS);
  if (!rows.length) throw new ImportError('Er staan geen zenders in dit bestand.');
  return { name, date: Date.now(), rows, bad };
}

/* ---------- storage: one record, the last list that was read ---------- */
function store(mode, fn) {
  return new Promise((res, rej) => {
    const o = indexedDB.open('sdr-console-stations', 1);
    o.onupgradeneeded = () => o.result.createObjectStore('lists'); o.onerror = () => rej(o.error); o.onblocked = () => rej(new Error('blocked'));
    o.onsuccess = () => { const t = o.result.transaction('lists', mode), q = fn(t.objectStore('lists')); t.oncomplete = () => { o.result.close(); res(q.result); }; t.onabort = () => { o.result.close(); rej(t.error); }; };
  });
}

/* ---------- searching ---------- */
let own = [], scans = [], lib = [], list = null, all = [], keys = [], orders = {}, view = [];
const coll = new Intl.Collator('nl', { numeric: true, sensitivity: 'base' });
const plain = s => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
function rebuild() {
  all = own.concat(scans, lib, list ? list.rows : []); orders = {}; view = [];
  keys = all.map(r => plain([r.n, r.lang, r.tgt, r.loc, r.cty, r.adm, r.call, r.rem, r.mod || r.m, r.g || ''].join(' ')));
}
function order(col) {
  if (orders[col]) return orders[col];
  const o = Uint32Array.from(all.keys()), f = (a, b) => all[a].f - all[b].f || all[a].t0 - all[b].t0 || a - b;
  if (col === 'f') return orders.f = o.sort(f);
  if (col === 't') return orders.t = o.sort((a, b) => all[a].t0 - all[b].t0 || f(a, b));
  const names = [...new Set(all.map(r => r[col] || ''))].sort((a, b) => !a - !b || coll.compare(a, b)), rank = new Map(names.map((n, i) => [n, i])), rk = all.map(r => rank.get(r[col] || ''));
  return orders[col] = o.sort((a, b) => rk[a] - rk[b] || f(a, b));
}
const source = i => i < own.length ? 'own' : (i -= own.length) < scans.length ? 'scan' : i - scans.length < lib.length ? 'lib' : 'list';
function clock(ms) {
  const n = new Date(ms), p = new Date(ms - 864e5), num = x => x.getUTCFullYear() * 10000 + (x.getUTCMonth() + 1) * 100 + x.getUTCDate();
  return { min: n.getUTCHours() * 60 + n.getUTCMinutes(), day: 1 << n.getUTCDay(), prev: 1 << p.getUTCDay(), date: num(n), prevDate: num(p) };
}
/* on the air now? A broadcast past midnight belongs to the day on which it started. null = the list has no times for it. */
function onAir(r, c) {
  if (r.st === 'I' || r.st === 'X') return false;      // inactive, or a line with information only
  if (r.t0 < 0) return null;
  const on = (day, dt) => (!r.d || r.d & day) && (!r.a || dt >= r.a) && (!r.b || dt <= r.b);
  if (r.t0 < r.t1) return !!(c.min >= r.t0 && c.min < r.t1 && on(c.day, c.date));
  return !!(c.min >= r.t0 && on(c.day, c.date) || c.min < r.t1 && on(c.prev, c.prevDate) || r.t0 === r.t1 && on(c.day, c.date));
}
/* every word must match; a number is (the start of) a frequency in kHz or MHz, a short one can also be part of a name */
function query(q) {
  const c = clock(q.time), words = plain(q.q).split(/\s+/).filter(Boolean).map(w => ({ w, num: /^\d+([.,]\d*)?$/.test(w) ? w.replace(',', '.') : '', only: /^\d{4}|^\d+[.,]\d/.test(w) })), out = [];
  for (const i of order(q.sort)) {
    const r = all[i];
    if (q.src && source(i) !== q.src || q.lang && r.lang !== q.lang || q.cty && r.cty !== q.cty || q.lo && (r.f < q.lo || r.f > q.hi)) continue;
    if (words.length && !words.every(x => (!x.num || !x.only) && keys[i].includes(x.w) || x.num && (String(r.f).startsWith(x.num) || String(r.f / 1000).startsWith(x.num)))) continue;
    if (q.now && onAir(r, c) === false) continue;
    out.push(i);
  }
  if (q.desc) out.reverse();
  view = out; return { count: out.length, total: all.length };
}
function facet(col) { const n = new Map(); for (const r of all) if (r[col]) n.set(r[col], (n.get(r[col]) || 0) + 1); return [...n].sort((a, b) => coll.compare(a[0], b[0])); }
const info = () => ({ scans: scans.length, lib: lib.length, list: list && { name: list.name, date: list.date, count: list.rows.length, bad: list.bad }, lang: facet('lang'), cty: facet('cty') });

const CALLS = {
  async init(presets) {
    own = presets; let failed = '';
    try { const f = await fetch('../data/library.csv'); if (!f.ok) throw new Error('HTTP ' + f.status); lib = (await importFile(await f.blob(), 'library.csv', () => {})).rows; } catch (e) { console.error('library', String(e)); }      // the rest works without it
    try { list = await store('readonly', s => s.get('list')) || null; } catch (e) { failed = String(e); } rebuild(); return { ...info(), failed }; },
  scans(rows) { scans = rows; rebuild(); return info(); },      // found by the autoscan
  async load(file) {
    const l = await importFile(file, file.name, n => postMessage({ progress: n })); list = l; rebuild();
    let kept = true; try { await store('readwrite', s => s.put(l, 'list')); } catch (e) { kept = false; }
    return { ...info(), kept };
  },
  async remove() { await store('readwrite', s => s.delete('list')); list = null; rebuild(); return info(); },
  query,
  rows({ from, n, time }) { const c = clock(time); return view.slice(from, from + n).map(i => ({ ...all[i], on: onAir(all[i], c) })); },
  /* place in the list of the station at this frequency, or else the nearest one */
  near(f) { let best = -1, d = Infinity; for (let k = 0; k < view.length; k++) { const x = Math.abs(all[view[k]].f - f); if (x < d) { d = x; best = k; } } return best; }
};
let queue = Promise.resolve();      // one at a time: a list that is being read may not change under a search
onmessage = ({ data: { id, call, arg } }) => {
  queue = queue.then(async () => {
    try { postMessage({ id, ok: await CALLS[call](arg) }); }
    catch (e) { postMessage({ id, error: e instanceof ImportError ? e.message : 'Het bestand kon niet worden gelezen (' + (e && e.message || e) + ').' }); }
  });
};

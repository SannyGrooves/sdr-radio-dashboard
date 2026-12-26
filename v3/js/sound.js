'use strict';
/* ===========================================================================
 * sound.js - "why is it silent?": follows the sound from the dongle to the speakers and names the
 * first step that stops it. Shown in the header pill, in a bar (when it needs a click) and in the
 * sound check dialog, which also has a test tone (works without a dongle) and a report to copy.
 * ========================================================================= */
const SND = { peak: 0, quietAt: 0, badAt: 0, badId: '', dspAt: 0, lastErr: '', tone: null };

/* first broken step, or null when sound leaves the page. bar: worth a bar, not something the user chose */
function soundProblem() {
  const now = performance.now(), rtl = SRC === RTL;
  if (!S.power) return { id: 'off', pill: 'geluid uit', bar: rtl && !A.stopped, fix: 'Geluid aanzetten',
    text: rtl && !A.stopped ? 'De RTL-SDR is verbonden, maar het geluid staat nog uit: browsers staan geluid pas toe na een klik.' : 'Het geluid staat uit (POWER).' };
  if (!A.ctx || A.ctx.state !== 'running') return { id: 'blocked', pill: 'geluid geblokkeerd', bar: true, fix: 'Geluid aanzetten', text: 'De browser houdt het geluid tegen.' };
  if (DSP.stale(1500)) return { id: 'dsp', pill: 'verwerking staat stil', bar: true,
    text: DSP.tries >= DSP_TRIES ? 'De signaalverwerking van de console start niet. Herlaad de pagina.' : (rtl ? 'De RTL-SDR levert samples, maar de' : 'De') + ' signaalverwerking van de console staat stil. Die wordt vanzelf opnieuw gestart.' };
  if (now - M.at > 1500) return { id: 'nodata', pill: 'geen signaal', bar: true,
    text: rtl ? 'De RTL-SDR is verbonden, maar er komen geen samples binnen. Steek de dongle opnieuw in.' : 'De signaalverwerking staat stil. Herlaad de pagina.' };
  if (S.oor) return { id: 'range', pill: 'buiten bereik', text: fmtFreq(S.f) + ' MHz valt buiten het bereik van deze bron. Kies een andere band, bijvoorbeeld FM.' };
  if (S.mute) return { id: 'mute', pill: 'gedempt', bar: true, fix: 'Dempen uitzetten', text: 'Het geluid is gedempt (DIAL A of toets m).' };
  if (S.vol <= -36) return { id: 'vol', pill: 'volume laag', fix: 'Volume herstellen', text: 'Het volume staat bijna dicht (' + S.vol + ' dB).' };
  if (rtl && S.f >= 87500 && S.f <= 108000 && S.mode !== 'wfm') return { id: 'mode', pill: 'verkeerde modus', bar: true, fix: 'Naar WFM',
    text: 'Je luistert in ' + modeText() + ' op de FM-omroepband. FM-zenders hoor je alleen goed in WFM.' };
  if (S.sql && !M.sqlOpen) return { id: 'sql', pill: 'squelch dicht', fix: 'Squelch openen', text: 'De squelch is dicht: er is geen signaal dat sterk genoeg is.' };
  if (SND.quietAt && now - SND.quietAt > 2000) return { id: 'quiet', pill: 'stil', bar: true, text: 'Alles staat aan, maar het geluid dat de console maakt is stil. Kopieer de diagnose en stuur die op.' };
  return null;
}
function soundFix(id) {
  if (id === 'mute') S.mute = false;
  else if (id === 'vol') S.vol = DEF.vol;
  else if (id === 'sql') S.sql = false;
  else if (id === 'mode') setMode('wfm');
  if (!S.power || !A.ctx || A.ctx.state !== 'running') audioStart(); else pushParams();
}
/* one second of 440 Hz straight to the speakers: no dongle, DSP, volume or squelch in between */
async function soundTest() {
  const out = $('#sndTestMsg'); setText(out, 'Testtoon …');
  if (!await audioStart()) { setText(out, 'De browser kon het geluid niet starten.'); return; }
  const c = A.ctx, o = c.createOscillator(), g = c.createGain(), t = c.currentTime + 0.05;
  o.frequency.value = 440; g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.2, t + 0.03); g.gain.setValueAtTime(0.2, t + 1); g.gain.linearRampToValueAtTime(0, t + 1.05);
  o.connect(g); g.connect(c.destination); o.start(t); o.stop(t + 1.1); SND.tone = o;
  o.onended = () => { g.disconnect(); setText(out, 'Hoorde je de toon? Dan werken Chrome en je luidsprekers. Zo niet: kijk naar het volume en het uitvoerapparaat van de computer, en of het tabblad gedempt is (rechtsklik op het tabblad).'); };
}
function soundReport() {
  const p = soundProblem(), st = M.rtlStats, now = performance.now(), v = x => x == null ? '-' : x;
  return ['SDR-console diagnose', 'browser: ' + navigator.userAgent,
    'uitkomst: ' + (p ? p.id + ' - ' + p.text : 'geluid verlaat de pagina'),
    'bron: ' + SRC.kind + (rtlBusy ? ' (bezig met verbinden)' : '') + ', voorkeur ' + v(S.srcPref) + ', USB ' + RTL.state + '/' + v(RTL.mode),
    'samplerate: ' + SRC.rate + ', gemeten ' + Math.round(M.rateMeas || 0) + (SRC === RTL && st ? ', stalls ' + st.stalls + ', overgeslagen ' + st.dropped : ''),
    'verwerking: ' + (DSP.booted ? 'gestart' : 'niet gestart') + ', laatste antwoord ' + Math.round(now - DSP.pong) + ' ms, laatste meting ' + (M.at ? Math.round(now - M.at) + ' ms' : 'nooit') + ', herstarts ' + DSP.restarts + (DSP.failed ? ', fout ' + DSP.failed : '') + (st ? ', wachtrij ' + st.queued : ''),
    'afstemming: ' + S.f + ' kHz ' + S.mode + (S.oor ? ' (buiten bereik)' : '') + ', SNR ' + Math.round(M.snr) + ' dB, gain ' + (S.rtlGain == null ? 'auto' : S.rtlGain),
    'audio: ' + (A.ctx ? A.ctx.state + ', ' + A.ctx.sampleRate + ' Hz, ' + v(A.kind) + ', buffer ' + (M.fill || 0).toFixed(2) + ' s, onderbrekingen ' + M.under : 'niet gestart') + ', piek ' + SND.peak.toFixed(4),
    'instellingen: power ' + S.power + ', dempen ' + S.mute + ', volume ' + S.vol + ' dB, squelch ' + (S.sql ? S.sqlDb + ' dB ' + (M.sqlOpen ? 'open' : 'dicht') : 'uit'),
    'laatste RTL-fout: ' + (SND.lastErr || 'geen'), 'pagina open: ' + Math.round(now / 1000) + ' s'].join('\n');
}
function soundOpen() { setText($('#sndTestMsg'), ''); syncSound(); $('#sndDlg').showModal(); }

/* every 200 ms */
function syncSound() {
  const now = performance.now();
  if (S.power && A.an && A.ctx.state === 'running') {
    A.an.getFloatTimeDomainData(A.tbuf);
    let pk = 0; for (const x of A.tbuf) { const y = x < 0 ? -x : x; if (y > pk) pk = y; }
    SND.peak = pk; SND.quietAt = pk > 1e-4 ? 0 : SND.quietAt || now;
  } else { SND.peak = 0; SND.quietAt = 0; }
  const p = soundProblem(), id = p ? p.id : '';
  if (id !== SND.badId) { SND.badId = id; SND.badAt = now; }
  const pill = $('#audioPill'); pill.classList.toggle('on', !p); setText(pill, p ? p.pill : 'geluid aan');
  const bar = $('#sndBar'), show = !!(p && p.bar && now - SND.badAt > 1000 && !$('#sndDlg').open);
  if (bar.hidden === show) bar.hidden = !show;
  if (show) { setText($('#sndMsg'), p.text); $('#sndBarFix').hidden = !p.fix; setText($('#sndBarFix'), p.fix || ''); }
  if ($('#sndDlg').open) {
    setText($('#sndNow'), p ? p.text : 'Het geluid verlaat de console. Hoor je niets, probeer dan de testtoon.');
    $('#sndFix').hidden = !(p && p.fix); setText($('#sndFix'), p && p.fix || ''); setText($('#sndRep'), soundReport());
  }
}
function initSound() {
  const fix = () => { const p = soundProblem(); if (p && p.fix) soundFix(p.id); syncSound(); };
  $('#audioPill').addEventListener('click', () => { if (!S.power) audioStart(); else soundOpen(); });
  $('#sndBarFix').addEventListener('click', fix); $('#sndFix').addEventListener('click', fix);
  $('#sndBarMore').addEventListener('click', soundOpen); $('#sndBtn').addEventListener('click', soundOpen);
  $('#sndTest').addEventListener('click', soundTest);
  $('#sndCopy').addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(soundReport()); toast('Diagnose gekopieerd'); }
    catch (e) { getSelection().selectAllChildren($('#sndRep')); toast('Kopieer de geselecteerde tekst zelf'); }
  });
}

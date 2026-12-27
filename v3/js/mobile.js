'use strict';
/* ===========================================================================
 * mobile.js - full faceplate (>= 900 px) or the compact touch layout (< 900 px):
 *  - compact mode crops the faceplate to one section (Scherm / Links / Rechts / Alles)
 *  - sticky quick bar (#mbar): POWER, frequency, mode, source, steps, S-meter, volume
 *  - key row under the screen (#mkeys) for the keys that fall outside the "Scherm" crop
 * ========================================================================= */
const REGIONS = {
  scherm: { x: 279, y: 36, w: 468, h: 272 },   // the colour TFT with its soft keys
  links: { x: 0, y: 40, w: 262, h: 330 },      // POWER, LOCAL, P.LOCK, TIMER, PHONES, SCAN / PRIO, DIAL A, DIAL B
  rechts: { x: 762, y: 30, w: 284, h: 396 },   // DIAL C, NEXT/PREV GROUP, RECALL, SAVE, LOCK, M-CH DIAL, main dial
  all: { x: 0, y: 0, w: RIG_W, h: RIG_H }
};
const COMPACT_BELOW = 900, PHONE_BELOW = 600;

function applyUiMode() {
  const w = document.documentElement.clientWidth || window.innerWidth;
  const comp = S.ui === 'compact' ? true : S.ui === 'full' ? false : w < COMPACT_BELOW;
  const b = document.body;
  b.classList.toggle('compact', comp);
  b.classList.toggle('phone', w < PHONE_BELOW);
  b.classList.toggle('short', window.innerHeight < 520);
  const btn = $('#uiBtn'); if (btn) btn.textContent = comp ? 'Volledig paneel' : 'Compact';
  return comp;
}
function rigPlacement(avail) {
  const comp = applyUiMode();
  if (!comp) return { s: Math.min(1.4, avail / RIG_W), x: 0, y: 0, w: RIG_W, h: RIG_H, comp };
  const rg = REGIONS[S.region] || REGIONS.scherm;
  return { s: Math.min(1.6, avail / rg.w), x: rg.x, y: rg.y, w: rg.w, h: rg.h, comp };
}
function setRegion(r) {
  if (!REGIONS[r]) return;
  S.region = r; saveState();
  $$('#rigTabs button').forEach(b => { const on = b.dataset.region === r; b.classList.toggle('on', on); b.setAttribute('aria-selected', on); });
  fitRig();
}
function initMobile() {
  if (!REGIONS[S.region]) S.region = 'scherm';
  $$('#rigTabs button').forEach(b => b.addEventListener('click', () => setRegion(b.dataset.region)));
  setRegion(S.region);
  // swipe on the faceplate (outside dials / screen) changes the section
  const fit = $('#rigFit'); let sx = null, sy = null, st = 0;
  fit.addEventListener('pointerdown', e => {
    if (!document.body.classList.contains('compact') || e.pointerType === 'mouse' || e.target.closest('.kn,#tft')) { sx = null; return; }
    sx = e.clientX; sy = e.clientY; st = performance.now();
  });
  fit.addEventListener('pointerup', e => {
    if (sx == null) return;
    const dx = e.clientX - sx, dy = e.clientY - sy; sx = null;
    if (Math.abs(dx) < 50 || Math.abs(dx) < Math.abs(dy) * 1.5 || performance.now() - st > 600) return;
    const order = ['scherm', 'links', 'rechts'], i = order.indexOf(S.region);
    if (i >= 0) setRegion(order[clamp(i + (dx < 0 ? 1 : -1), 0, order.length - 1)]);
  });
  $('#uiBtn').addEventListener('click', () => {
    const auto = document.documentElement.clientWidth < COMPACT_BELOW, now = document.body.classList.contains('compact'), want = now ? 'full' : 'compact';
    S.ui = (want === 'compact') === auto ? 'auto' : want; saveState(); fitRig();
    toast(now ? 'Volledig IC-R8600-paneel' : 'Compacte aanraak-indeling');
  });
  // quick bar
  $('#mPwr').addEventListener('click', togglePower);
  $('#mFreq').addEventListener('click', openFreqDialog);
  $('#mMode').addEventListener('click', () => { modeNext(); S.dirtyUI = true; });
  $('#mSrc').addEventListener('click', cardOpen);
  $$('#mSteps [data-step]').forEach(b => {
    let tm = null, iv = null;
    const stop = () => { clearTimeout(tm); clearInterval(iv); tm = iv = null; };
    b.addEventListener('pointerdown', e => {
      e.preventDefault(); if (S.plock) { toast('Paneel vergrendeld (P.LOCK)'); return; } freqstep(+b.dataset.step);
      tm = setTimeout(() => { iv = setInterval(() => freqstep(+b.dataset.step), 120); }, 450);
    });
    ['pointerup', 'pointerleave', 'pointercancel'].forEach(t => b.addEventListener(t, stop));
  });
  $('#mMute').addEventListener('click', () => { S.mute = !S.mute; pushParams(); });
  $('#mVol').addEventListener('input', e => { S.vol = +e.target.value; if (S.mute) S.mute = false; pushParams(); });
  $$('#mkeys [data-key]').forEach(b => { if (LONG_KEYS[b.dataset.key]) bindLong(b, b.dataset.key); else b.addEventListener('click', () => pressKey(b.dataset.key)); });
  window.addEventListener('orientationchange', () => setTimeout(fitRig, 250));
  window.addEventListener('resize', () => { clearTimeout(initMobile.t); initMobile.t = setTimeout(fitRig, 60); });
  applyUiMode();
}
/* ~5x per second from the frame loop */
function tickMobile() {
  if (!document.body.classList.contains('compact')) return;
  const setT = (id, t) => { const e = $('#' + id); if (e && e.textContent !== t) e.textContent = t; };
  setT('mFreqV', fmtFreq(S.f));
  setT('mMode', modeText());
  setT('mSrc', SRC.label);
  $('#mSrc').className = 'mb src ' + SRC.kind;
  setT('mSm', S.oor ? 'buiten bereik' : dbu(M.dbm).toFixed(1) + ' dBµ');
  $('#mSmBar').style.width = (sPos(M.dbm) * 100) + '%'; $('#mSmPeak').style.width = (sPos(M.peak) * 100) + '%';
  const mu = $('#mMute'); setT('mMute', S.mute ? '🔇' : '🔊'); mu.classList.toggle('on', !!S.mute);
  $('#mPwr').classList.toggle('on', !!S.power);
  $$('#mkeys [data-key]').forEach(b => { const k = b.dataset.key, on = (k === 'scan' && S.scan) || (k === 'menu' && MENU.open === 'menu') || (k === 'quick' && MENU.open === 'quick') || (k === 'func' && MENU.open === 'func'); b.classList.toggle('on', !!on); });
  const v = $('#mVol'); if (+v.value !== S.vol && document.activeElement !== v) v.value = S.vol;
}

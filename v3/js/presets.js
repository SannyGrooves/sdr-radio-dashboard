/* presets.js – presets: groups of fixed frequencies under the panel (the bands are in bands.js).
 *
 * s: short name in front of the label where the label alone says too little (in the waterfall).
 * c: [label, frequency in kHz, mode, what it is].  Only openly published frequencies; checked December 2026.
 * Air band channels in 8.33 kHz notation are tuned to the real carrier: channel 125.330 = 125.325 MHz.
 * Sources per group: handleiding.html, "Voorinstellingen". */
'use strict';

const PRESETS = [
  { n: 'Militair EU', c: [
    ['Noodfrequentie UHF', 243000, 'am', 'militaire luchtvaart, NAVO'],
    ['Dutch Mil Info', 132350, 'am', 'militaire vluchtinformatie, Nederland'],
    ['Dutch Mil Radar 1', 128350, 'am', 'militaire verkeersleiding, Nederland'],
    ['Dutch Mil Radar 2', 125925, 'am', 'militaire verkeersleiding, Nederland (kanaal 125.930)'],
    ['RAF Volmet 5450', 5450, 'usb', 'weerbericht Britse luchtmacht'],
    ['RAF Volmet 11253', 11253, 'usb', 'weerbericht Britse luchtmacht'],
    ['Franse luchtmacht', 6688, 'usb', 'Capitole, Taverny'],
    ['Duitse luchtmacht', 3143, 'usb', 'luchttransportcommando'],
    ['HFGCS 8992', 8992, 'usb', 'wereldwijd net van de Amerikaanse luchtmacht'],
    ['HFGCS 11175', 11175, 'usb', 'wereldwijd net van de Amerikaanse luchtmacht']
  ] },
  { n: 'Militair Oekraïne', c: [
    ['Army FM Kyiv', 94600, 'wfm', 'omroep van het ministerie van Defensie'],
    ['Army FM Lviv', 92400, 'wfm', 'omroep van het ministerie van Defensie'],
    ['Army FM Kharkiv', 101100, 'wfm', 'omroep van het ministerie van Defensie'],
    ['Army FM Dnipro', 91900, 'wfm', 'omroep van het ministerie van Defensie'],
    ['Army FM Odesa', 94200, 'wfm', 'omroep van het ministerie van Defensie'],
    ['Luchtmacht 11190', 11190, 'usb', 'luchtmachtnet volgens een lijst uit januari 2023; ook burgerluchtvaart']
  ] },
  { n: 'Militair Rusland', c: [
    ['The Buzzer (UVB-76)', 4625, 'usb', 'landmacht, dag en nacht'],
    ['The Pip nacht', 3756, 'usb', 'landmacht, zuidelijk district'],
    ['The Pip dag', 5448, 'usb', 'landmacht, zuidelijk district'],
    ['Squeaky Wheel nacht', 3363.5, 'usb', 'landmacht, zuidelijk district'],
    ['Squeaky Wheel dag', 5367, 'usb', 'landmacht, zuidelijk district'],
    ['Transport 6685', 6685, 'usb', 'militaire transportluchtvaart'],
    ['Transport 8847', 8847, 'usb', 'militaire transportluchtvaart'],
    ['Transport 11360', 11360, 'usb', 'militaire transportluchtvaart'],
    ['Transport 18030', 18030, 'usb', 'militaire transportluchtvaart'],
    ['Langeafstand 8131', 8131, 'usb', 'langeafstandsluchtvaart']
  ] },
  { n: 'Vliegbasis Gilze-Rijen', s: 'Gilze', c: [
    ['Toren', 125325, 'am', 'Gilze-Rijen Tower, kanaal 125.330'],
    ['Toren UHF', 277350, 'am', 'Gilze-Rijen Tower'],
    ['Toren reserve', 122100, 'am', 'Gilze-Rijen Tower, ook gebruikt door andere vliegbases'],
    ['Toren reserve UHF', 257800, 'am', 'Gilze-Rijen Tower'],
    ['Grond', 123300, 'am', 'Gilze-Rijen Ground'],
    ['Grond UHF', 278125, 'am', 'Gilze-Rijen Ground'],
    ['Nadering', 123575, 'am', 'Rapcon West en Gilze Arrival, kanaal 123.580'],
    ['Nadering UHF', 281475, 'am', 'Rapcon West'],
    ['Aankomst UHF', 359975, 'am', 'Gilze Arrival'],
    ['Monitor', 128991.667, 'am', 'Gilze Monitor, kanaal 128.990'],
    ['Aankomst 373,375', 373375, 'am', 'Gilze-Rijen Arrival, kanaal 9'],
    ['Rapcon West 285,050', 285050, 'am', 'Gilze-Rijen/Woensdrecht, reserve'],
    ['Monitor 371,525', 371525, 'am', 'TMA-D-Monitor'],
    ['Jumbo 252,875', 252875, 'am', 'Gilze-Rijen Jumbo, kanaal 14'],
    ['CIS 241,950', 241950, 'am', 'Gilze-Rijen CIS'],
    ['CIS 258,950', 258950, 'am', 'Gilze-Rijen CIS'],
    ['CIS 268,800', 268800, 'am', 'Gilze-Rijen CIS'],
    ['CIS 277,850', 277850, 'am', 'Gilze-Rijen CIS'],
    ['CIS 340,575', 340575, 'am', 'Gilze-Rijen CIS'],
    ['CIS 356,275', 356275, 'am', 'Gilze-Rijen CIS'],
    ['CIS 378,650', 378650, 'am', 'Gilze-Rijen CIS'],
    ['301 Redskin 376,100', 376100, 'am', '301 Squadron OPS'],
    ['302 Hawkeye 376,675', 376675, 'am', '302 Squadron OPS, kanaal 15'],
    ['NAVO nadering 362,300', 362300, 'am', 'NATO Approach'],
    ['NAVO GCI 363,100', 363100, 'am', 'NATO Common GCI'],
    ['NAVO GCA 385,400', 385400, 'am', 'NATO GCA']
  ] },
  { n: 'Gilze squadrons', s: 'Gilze', c: [
    ['298 OCC 30,750', 30750, 'fm', '298 Squadron, primair'],
    ['298 OCC 40,900', 40900, 'fm', '298 Squadron, reserve'],
    ['298 OPS 50,900', 50900, 'fm', '298 Squadron, 35C'],
    ['298 Lucht-grond 55,750', 55750, 'fm', '298 Squadron'],
    ['298 OPS 58,800', 58800, 'fm', '298 Squadron, reserve'],
    ['298 OPS 59,850', 59850, 'fm', '298 Squadron, primair'],
    ['298 OPS 60,000', 60000, 'fm', '298 Squadron'],
    ['298 Lucht-lucht 138,750', 138750, 'am', '298 Squadron'],
    ['298 MAOT 141,925', 141925, 'am', '298 Squadron, lucht-grond, reserve, bosbranden'],
    ['298 MAOT 142,100', 142100, 'am', '298 Squadron, lucht-grond, primair'],
    ['298 Lucht-lucht 142,750', 142750, 'am', '298 Squadron'],
    ['298 Nightclub 256,650', 256650, 'am', '298 Squadron, Wing OPS'],
    ['298 Grizzly 371,925', 371925, 'am', '298 Squadron, control'],
    ['300 OPS 43,400', 43400, 'fm', '300 Squadron, reserve'],
    ['300 OPS 57,150', 57150, 'fm', '300 Squadron, primair'],
    ['300 OPS 70,200', 70200, 'fm', '300 Squadron, 37C'],
    ['300 TAC 72,150', 72150, 'fm', '300 Squadron'],
    ['300 OPS 281,600', 281600, 'fm', '300 Squadron'],
    ['300 AC VZ 129,975', 129975, 'am', '300 Squadron'],
    ['300 Cougars 138,850', 138850, 'am', '300 Squadron, lucht-lucht'],
    ['300 Alouette 139,125', 139125, 'am', '300 Squadron, lucht-lucht'],
    ['300 Lucht-lucht 139,250', 139250, 'am', '300 Squadron'],
    ['300 Wildcat 282,675', 282675, 'am', '300 Squadron, control'],
    ['301 OCC 31,375', 31375, 'fm', '301 Squadron, primair'],
    ['301 OCC 41,125', 41125, 'fm', '301 Squadron, reserve'],
    ['301 OPS 48,950', 48950, 'fm', '301 Squadron, 38C'],
    ['301 OPS 55,675', 55675, 'fm', '301 Squadron'],
    ['301 OPS 58,550', 58550, 'fm', '301 Squadron, 39C'],
    ['301 OPS 60,625', 60625, 'fm', '301 Squadron, reserve'],
    ['301 Overig 70,6875', 70687.5, 'fm', '301 Squadron'],
    ['301 OPS 81,475', 81475, 'fm', '301 Squadron, reserve'],
    ['301 OCC 138,875', 138875, 'am', '301 Squadron'],
    ['301 Lucht-lucht 139,425', 139425, 'am', '301 Squadron'],
    ['301 Lucht-lucht 142,750', 142750, 'am', '301 Squadron'],
    ['301 Redskin 265,175', 265175, 'am', '301 Squadron, Challenge'],
    ['DHC 139,575', 139575, 'am', 'lucht-lucht, oefening Falcon Stoter'],
    ['DHC 139,950', 139950, 'am', 'lucht-lucht, Air Power Demo'],
    ['DHC 244,700', 244700, 'am', 'Defensie Helikopter Commando']
  ] },
  { n: 'Gilze basisnetten', s: 'Gilze', c: [
    ['Mason 68,050', 68050, 'fm', 'basisnet, toren'],
    ['Rekstok 68,200', 68200, 'fm', 'basisnet'],
    ['Gaspook 68,350', 68350, 'fm', 'basisnet'],
    ['Onbekend 68,375', 68375, 'fm', 'basisnet'],
    ['Onbekend 68,400', 68400, 'fm', 'basisnet'],
    ['Jaguar 68,600', 68600, 'fm', 'basisnet'],
    ['Expert 68,850', 68850, 'fm', 'basisnet, MGD'],
    ['Onbekend 69,000', 69000, 'fm', 'basisnet'],
    ['Alaska 69,025', 69025, 'fm', 'basisnet'],
    ['Swift OPS 69,125', 69125, 'fm', 'basisnet'],
    ['Tango 69,225', 69225, 'fm', 'basisnet'],
    ['Onbekend 69,425', 69425, 'fm', 'basisnet'],
    ['Schepnet 70,250', 70250, 'fm', 'basisnet, LB'],
    ['Zuidhoek 70,525', 70525, 'fm', 'basisnet, organisatie'],
    ['Parkeren 70,625', 70625, 'fm', 'basisnet, parkeerbegeleiding'],
    ['Camel 71,3125', 71312.5, 'fm', 'basisnet'],
    ['Onbekend 71,700', 71700, 'fm', 'basisnet'],
    ['Gaspak 71,975', 71975, 'fm', 'basisnet'],
    ['Brandweer 146,090', 146090, 'am', 'Brandweer AC VZ']
  ] },
  { n: 'Vliegbasis Volkel', s: 'Volkel', c: [
    ['Toren', 136075, 'am', 'Volkel Tower, kanaal 136.080'],
    ['Toren UHF', 291100, 'am', 'Volkel Tower'],
    ['Toren reserve', 122100, 'am', 'Volkel Tower, ook gebruikt door andere vliegbases'],
    ['Grond UHF', 386775, 'am', 'Volkel Ground'],
    ['Nadering', 123175, 'am', 'Rapcon South, kanaal 123.180'],
    ['Nadering UHF', 388525, 'am', 'Rapcon South'],
    ['Aankomst UHF', 291200, 'am', 'Volkel Arrival']
  ] },
  { n: 'Babyfoons', s: 'Babyfoon', c: [
    ['40,665', 40665, 'fm', 'analoge babyfoon'],
    ['40,675', 40675, 'fm', 'analoge babyfoon, o.a. Philips kanaal B'],
    ['40,685', 40685, 'fm', 'analoge babyfoon'],
    ['40,695', 40695, 'fm', 'analoge babyfoon, o.a. Philips kanaal A'],
    ['27,145', 27145, 'fm', 'oudere analoge babyfoon'],
    ['27,195', 27195, 'fm', 'oudere analoge babyfoon'],
    ['27,255', 27255, 'fm', 'oudere analoge babyfoon, ook CB-kanaal 23']
  ] },
  { n: 'Vrije porto\'s PMR446', c: Array.from({ length: 16 }, (_, i) => ['PMR ' + (i + 1), 446006.25 + i * 12.5, 'fm', 'vergunningsvrije portofoon']) },
  { n: 'Vrije porto\'s LPD433', c: Array.from({ length: 69 }, (_, i) => ['LPD ' + (i + 1), 433075 + i * 25, 'fm', 'vergunningsvrije portofoon, 10 mW']) }
];

let presetOpen = -1;      // the group whose frequencies are shown
function setPreset(c) {
  setMode(c[2]); setFreq(c[1], { force: true });
  if (SRC === RTL && !RTL.inRange(c[1] * 1000) && c[1] < 24000) toast('Kortegolf: zet in MENU "Direct sampling HF" aan (RTL-SDR V3)', 4000);
}
function presetChip(text, title, fn) {
  const el = document.createElement('button'); el.type = 'button'; el.className = 'chip svc'; el.textContent = text; el.title = title;
  el.addEventListener('click', fn); return el;
}
/* the last group has the stations found by the autoscan */
const presetGroup = i => i === PRESETS.length ? scanGroup() : PRESETS[i], CHIPS_MAX = 300;
let presetShown = null;
function showPresets(i) {      // a second click on the open group closes it
  presetOpen = presetOpen === i ? -1 : i; drawPresets();
}
function drawPresets() {
  const g = presetShown = presetGroup(presetOpen), box = $('#presetList'); box.hidden = !g;
  box.replaceChildren(...(g ? g.c.slice(0, CHIPS_MAX).map(c => presetChip(c[0], fmtFreq(c[1]) + ' MHz ' + c[2].toUpperCase() + ' – ' + c[3], () => c[4] ? scanRecall(c[4]) : setPreset(c))) : []));
  if (g && g.c.length > CHIPS_MAX) box.append(presetChip('alle ' + g.c.length + ' in de presetbrowser', '', () => pbShow('scan')));
  if (g && !g.c.length) box.append('Nog niets gescand. Klik bovenaan op Autoscan om zenders te zoeken.');
  $$('#presetGroups button').forEach((b, k) => b.setAttribute('aria-expanded', k === presetOpen));
  syncPresets();
}
function initPresets() {
  $('#presetGroups').append(...PRESETS.map((g, i) => presetChip(g.n, g.c.length + ' frequenties', () => showPresets(i))), presetChip(SCAN_GROUP, '', () => showPresets(PRESETS.length)));
  $('#presetGroups').lastChild.id = 'scanGroup'; scanPresets();
}
function scanPresets() {
  const b = $('#scanGroup'); if (!b) return;
  b.title = S.scans.length + ' gevonden met Autoscan'; if (presetOpen === PRESETS.length) drawPresets();
}
function syncPresets() {
  const g = presetShown; if (!g) return;
  [...$('#presetList').children].forEach((b, k) => { const c = g.c[k]; if (!c || k >= CHIPS_MAX) return; b.classList.toggle('na', !SRC.inRange(c[1] * 1000)); b.classList.toggle('on', Math.abs(S.f - c[1]) < 0.01); });
}

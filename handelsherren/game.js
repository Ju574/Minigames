'use strict';

/* ============================================================
   Handelsherren – Würfel- und Handelsspiel im Mittelalter, 2 bis 6 Spieler.
   Rundkurs mit 32 Feldern: Städte, Handelswege und Betriebe kaufen,
   Miete kassieren, Häuser und Burgen bauen, untereinander handeln.
   Wer pleite ist, scheidet aus. Wahlweise endet das Spiel nach fester
   Rundenzahl – dann gewinnt das größte Vermögen.
   Gerüst: ../assets/shell.js (keine verdeckten Infos, alles liegt offen)
   ============================================================ */

const START_CASH = 1200;
const PASS_BONUS = 150;
const BAIL = 50;
const MAX_LEVEL = 4;               // 1–3 Häuser, 4 = Burg
const RENT_MULT = [1, 2, 5, 14, 30, 45];   // einzeln, ganze Gruppe, 1–3 Häuser, Burg
const STEP_MS = 140;               // Dauer eines Feldschritts in der Animation
const ROLL_MS = 520;               // so lange rollen die Würfel, bevor die Figur losläuft
const MAX_COUNTER = 4;             // so oft darf bei einem Handel hin und her gegengeboten werden
// Teuerung (nur bei „Bis Pleite“): Ab Runde 51 steigen alle Mieten alle 10 Runden um die Hälfte.
// Sonst können sich Partien festfahren, in denen alle so reich sind, dass niemand mehr pleitegeht.
const INFL_FROM = 51, INFL_EVERY = 10, INFL_RATE = 1.5;
// Tempo der Animationen (auf diesem Gerät gespeichert): Faktor auf alle Dauern, 1 = schnellste Stufe
const TEMPOS = { 1: { f: 2.2, name: 'Langsam' }, 2: { f: 1.5, name: 'Mittel' }, 3: { f: 1, name: 'Schnell' } };
let tempo = 2;
try { const t = Number(localStorage.getItem('handelsherren.tempo')); if (TEMPOS[t]) tempo = t; } catch (e) { /* ohne Speicher: Mittel */ }
const speed = () => TEMPOS[tempo].f;
// Lesezeit für einen Botenbrief: So lange wartet die Figur am Feld, während der Brief groß über dem Brett liegt
const cardReadMs = c => Math.round((1500 + 20 * CARDS[c].text.length) * Math.sqrt(speed()));
const N_FIELDS = 32;

const GROUPS = {
  A: { name: 'Weiler', color: '#7a8b99', house: 50 },
  B: { name: 'Dörfer', color: '#6b9e5a', house: 50 },
  C: { name: 'Marktflecken', color: '#c58b3c', house: 100 },
  D: { name: 'Flussorte', color: '#4aa3a0', house: 100 },
  E: { name: 'Bergstädte', color: '#9a6bc9', house: 150 },
  F: { name: 'Burgstädte', color: '#c25b3f', house: 150 },
  G: { name: 'Residenzen', color: '#d4b24a', house: 200 },
};

// t: Feldart, g: Gruppe, p: Preis
const FIELDS = [
  { t: 'start', name: 'Stadt|tor', icon: '🏰', m3: 'gate', text: `Wer hier vorbeizieht oder landet, bekommt ${PASS_BONUS} Taler Marktgeld.` },
  { t: 'town', g: 'A', name: 'Krähen|winkel', p: 60 },
  { t: 'card', name: 'Boten|brief', icon: '📜' },
  { t: 'town', g: 'A', name: 'Moor|bach', p: 60 },
  { t: 'route', name: 'Fluss|fähre', icon: '⛵', m3: 'ferry', p: 200 },
  { t: 'town', g: 'B', name: 'Linden|au', p: 100 },
  { t: 'town', g: 'B', name: 'Hasen|feld', p: 100 },
  { t: 'town', g: 'B', name: 'Birken|hain', p: 120 },
  { t: 'jail', name: 'Kerker', icon: '⛓️', m3: 'jail', text: 'Nur zu Besuch – außer die Stadtwache hat dich hergebracht.' },
  { t: 'town', g: 'C', name: 'Stein|furt', p: 140 },
  { t: 'work', name: 'Wasser|mühle', icon: '⚙️', m3: 'mill', p: 150 },
  { t: 'town', g: 'C', name: 'Eichen|brück', p: 140 },
  { t: 'town', g: 'C', name: 'Raben|stein', p: 160 },
  { t: 'route', name: 'Salzweg', icon: '🐎', m3: 'salt', p: 200 },
  { t: 'town', g: 'D', name: 'Falken|au', p: 180 },
  { t: 'town', g: 'D', name: 'Wolfs|grund', p: 200 },
  { t: 'rest', name: 'Jahr|markt', icon: '🎪', m3: 'fair', text: 'Gaukler, Musik und Met – hier passiert nichts. Ruh dich aus.' },
  { t: 'town', g: 'E', name: 'Silber|berg', p: 220 },
  { t: 'card', name: 'Boten|brief', icon: '📜' },
  { t: 'town', g: 'E', name: 'Gold|bach', p: 220 },
  { t: 'town', g: 'E', name: 'Löwen|stein', p: 240 },
  { t: 'route', name: 'Pilger|pfad', icon: '🥾', m3: 'pilgrim', p: 200 },
  { t: 'town', g: 'F', name: 'Adler|horst', p: 260 },
  { t: 'town', g: 'F', name: 'Greifen|burg', p: 280 },
  { t: 'gojail', name: 'Stadt|wache', icon: '🛡️', m3: 'guard', text: 'Die Wache greift dich auf – ab in den Kerker, ohne Marktgeld.' },
  { t: 'town', g: 'G', name: 'Hohen|wacht', p: 300 },
  { t: 'work', name: 'Kloster|brauerei', icon: '🍺', m3: 'brewery', p: 150 },
  { t: 'town', g: 'G', name: 'Königs|furt', p: 320 },
  { t: 'card', name: 'Boten|brief', icon: '📜' },
  { t: 'route', name: 'See|hafen', icon: '⚓', m3: 'harbor', p: 200 },
  { t: 'tax', name: 'Zehnt', icon: '💰', m3: 'tithe', text: 'Zahle ein Zehntel deines Bargelds, mindestens 50 Taler.' },
  { t: 'town', g: 'G', name: 'Kaiser|pfalz', p: 350 },
];
FIELDS.forEach(F => {
  F.hy = F.name.replace(/\|/g, '\u00ad');   // weiche Trennstellen für schmale Felder
  F.name = F.name.replace(/\|/g, '');
  if (F.t === 'town') F.r = Math.max(2, Math.round(F.p * 0.08));
  if (F.t === 'card') { F.text = 'Zieh einen Botenbrief – mal Glück, mal Pech.'; F.m3 = 'post'; }
});
const GROUP_FIELDS = {};
FIELDS.forEach((F, i) => { if (F.g) (GROUP_FIELDS[F.g] = GROUP_FIELDS[F.g] || []).push(i); });

const CARDS = [
  { text: 'Gute Ernte! Du erhältst 100 Taler.', get: 100 },
  { text: 'Ein Taschendieb auf dem Markt: Zahle 50 Taler.', pay: 50 },
  { text: 'Reise zum Stadttor und kassiere das Marktgeld.', to: 0 },
  { text: 'Der König ruft zum Hoftag: Reise nach Kaiserpfalz.', to: 31 },
  { text: 'Eine Händlerkarawane nimmt dich mit bis zum nächsten Handelsweg.', next: 'route' },
  { text: 'Beim Schmuggeln erwischt – ab in den Kerker!', jail: true },
  { text: 'Freibrief des Bischofs: Damit kommst du einmal aus dem Kerker. Du behältst ihn, bis du ihn brauchst.', free: true },
  { text: 'Du wirst Zunftmeister: Jeder Mitspieler zahlt dir 25 Taler.', collect: 25 },
  { text: 'Du lädst zum Festmahl: Zahle jedem Mitspieler 20 Taler.', payAll: 20 },
  { text: 'Ein Sturm deckt Dächer ab: Zahle 25 Taler je Haus und 100 Taler je Burg.', repair: true },
  { text: 'Erbschaft eines entfernten Vetters: Du erhältst 150 Taler.', get: 150 },
  { text: 'Spende für den Dombau: Zahle 75 Taler.', pay: 75 },
  { text: 'Ein Pilger führt dich in die Irre: Gehe 3 Felder zurück.', back: 3 },
  { text: 'Der Steuereintreiber kommt: Zahle 20 Taler für jedes Feld, das dir gehört.', perField: 20 },
  { text: 'Ein Kaufmann zahlt dir Zinsen: Du erhältst 50 Taler.', get: 50 },
  { text: 'Dein Pferd lahmt: Du setzt beim nächsten Mal aus.', skip: true },
  { text: 'Der Müller braucht Hilfe: Rücke vor bis zum nächsten Betrieb.', next: 'work' },
];

/* ---------- Hilfen ---------- */
// Echter Zufall aus dem Browser (crypto); Werte oberhalb des letzten vollen Blocks werden verworfen,
// damit jede Zahl exakt gleich wahrscheinlich ist
function rnd(n) {
  const a = new Uint32Array(1), lim = 2 ** 32 - (2 ** 32 % n);
  do crypto.getRandomValues(a); while (a[0] >= lim);
  return a[0] % n;
}
const die = () => 1 + rnd(6);
function shuffled(n) {
  const a = Array.from({ length: n }, (_, i) => i);
  for (let i = n - 1; i > 0; i--) { const j = rnd(i + 1); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}
const clone = st => JSON.parse(JSON.stringify(st));
const isProp = f => Number.isInteger(f) && f >= 0 && f < N_FIELDS && ['town', 'route', 'work'].includes(FIELDS[f].t);
const houseCost = f => GROUPS[FIELDS[f].g].house;
const mortValue = f => FIELDS[f].p / 2;
const unmortCost = f => Math.ceil(FIELDS[f].p * 0.55 / 5) * 5;
const fmt = n => `${Math.round(n).toLocaleString('de-DE')} T`;
const aliveSeats = st => Array.from({ length: st.n }, (_, s) => s).filter(s => !st.out[s]);
const owned = (st, s) => FIELDS.map((_, f) => f).filter(f => st.owner[f] === s);
const countType = (st, s, t) => FIELDS.filter((F, f) => F.t === t && st.owner[f] === s).length;
const groupComplete = (st, s, g) => GROUP_FIELDS[g].every(f => st.owner[f] === s);
const groupBuilt = (st, g) => GROUP_FIELDS[g].some(f => st.level[f] > 0);
const minBy = (arr, key) => arr.reduce((best, x) => (best === undefined || key(x) < key(best) ? x : best), undefined);
const ev = (st, e) => st.ev.push(e);
// Faktor der Teuerung in dieser Runde (1 = keine)
const rentFactor = st => (!st.limit && st.round >= INFL_FROM ? INFL_RATE ** (1 + Math.floor((st.round - INFL_FROM) / INFL_EVERY)) : 1);
const factorText = f => f.toLocaleString('de-DE', { maximumFractionDigits: 1 });
const workMult = (st, both) => (both ? 10 : 4) * rentFactor(st);

function baseRent(st, f, dsum) {
  const F = FIELDS[f], o = st.owner[f];
  if (F.t === 'town') {
    const l = st.level[f];
    return F.r * (l > 0 ? RENT_MULT[l + 1] : groupComplete(st, o, F.g) ? 2 : 1);
  }
  if (F.t === 'route') return 25 * 2 ** (countType(st, o, 'route') - 1);
  return (dsum || 7) * (countType(st, o, 'work') === 2 ? 10 : 4);
}
function rentOf(st, f, dsum) {
  const o = st.owner[f];
  if (o === null || o < 0 || st.mort[f]) return 0;
  return Math.round(baseRent(st, f, dsum) * rentFactor(st));
}

function worth(st, s) {
  let v = st.cash[s];
  owned(st, s).forEach(f => {
    v += st.mort[f] ? FIELDS[f].p / 2 : FIELDS[f].p;
    if (FIELDS[f].t === 'town') v += st.level[f] * houseCost(f);
  });
  return v;
}

/* ---------- Was ist erlaubt? ---------- */
function canBuild(st, s, f) {
  if (!isProp(f) || FIELDS[f].t !== 'town' || st.owner[f] !== s) return false;
  const g = GROUP_FIELDS[FIELDS[f].g];
  if (!groupComplete(st, s, FIELDS[f].g) || g.some(x => st.mort[x])) return false;
  if (st.level[f] >= MAX_LEVEL || st.level[f] > Math.min(...g.map(x => st.level[x]))) return false;
  return st.cash[s] >= houseCost(f);
}
function canSell(st, s, f) {
  if (!isProp(f) || FIELDS[f].t !== 'town' || st.owner[f] !== s || st.level[f] <= 0) return false;
  return st.level[f] >= Math.max(...GROUP_FIELDS[FIELDS[f].g].map(x => st.level[x]));
}
function canMort(st, s, f) {
  if (!isProp(f) || st.owner[f] !== s || st.mort[f]) return false;
  return FIELDS[f].t !== 'town' || !groupBuilt(st, FIELDS[f].g);
}
const canUnmort = (st, s, f) => isProp(f) && st.owner[f] === s && st.mort[f] && st.cash[s] >= unmortCost(f);
const tradeable = (st, f) => isProp(f) && st.owner[f] >= 0 && (FIELDS[f].t !== 'town' || !groupBuilt(st, FIELDS[f].g));

function offerOk(st, s, m) {
  const to = m.to;
  if (!Number.isInteger(to) || to < 0 || to >= st.n || to === s || st.out[to]) return false;
  const give = m.give, get = m.get, gc = m.gc, wc = m.wc;
  if (!Array.isArray(give) || !Array.isArray(get) || give.length > 10 || get.length > 10) return false;
  if (new Set(give).size !== give.length || new Set(get).size !== get.length) return false;
  if (!give.every(f => tradeable(st, f) && st.owner[f] === s)) return false;
  if (!get.every(f => tradeable(st, f) && st.owner[f] === to)) return false;
  if (!Number.isInteger(gc) || !Number.isInteger(wc) || gc < 0 || wc < 0 || gc > st.cash[s] || wc > st.cash[to]) return false;
  return (give.length > 0 || gc > 0) && (get.length > 0 || wc > 0);
}

/* ---------- Geld, Pleite ---------- */
// Fehlt Geld, wird automatisch flüssig gemacht: erst lose Felder verpfänden, dann Gebäude verkaufen, dann den Rest
function liqStep(st, s) {
  const mine = owned(st, s);
  const mortable = mine.filter(f => canMort(st, s, f));
  const loose = mortable.filter(f => FIELDS[f].t !== 'town' || !groupComplete(st, s, FIELDS[f].g));
  if (loose.length) return { t: 'mort', f: minBy(loose, f => FIELDS[f].p) };
  const sellable = mine.filter(f => canSell(st, s, f));
  if (sellable.length) return { t: 'sell', f: minBy(sellable, f => houseCost(f) * 10 - st.level[f]) };
  if (mortable.length) return { t: 'mort', f: minBy(mortable, f => FIELDS[f].p) };
  return null;
}
function raise(st, s, need) {
  for (let guard = 0; st.cash[s] < need && guard < 300; guard++) {
    const step = liqStep(st, s);
    if (!step) break;
    if (step.t === 'mort') { st.mort[step.f] = true; st.cash[s] += mortValue(step.f); }
    else { st.level[step.f]--; st.cash[s] += houseCost(step.f) / 2; }
    ev(st, { k: 'liq', s, f: step.f, what: step.t });
  }
}
function pay(st, s, amt, to) {
  if (amt <= 0 || st.out[s]) return true;
  if (st.cash[s] < amt) raise(st, s, amt);
  if (st.cash[s] >= amt) {
    st.cash[s] -= amt;
    if (to >= 0) st.cash[to] += amt;
    return true;
  }
  bankrupt(st, s, to);
  return false;
}
function bankrupt(st, s, to) {
  const heir = to >= 0 && !st.out[to] ? to : -1;
  ev(st, { k: 'bankrupt', s, to: heir });
  for (let f = 0; f < N_FIELDS; f++) {
    if (st.owner[f] !== s) continue;
    st.level[f] = 0;
    if (heir >= 0) st.owner[f] = heir;
    else { st.owner[f] = -1; st.mort[f] = false; }
  }
  if (heir >= 0) { st.cash[heir] += st.cash[s]; st.free[heir] += st.free[s]; }
  st.cash[s] = 0; st.free[s] = 0; st.out[s] = true; st.jail[s] = -1; st.skip[s] = false;
}

/* ---------- Zahlungen ---------- */
// Wer zahlen muss, zahlt nicht sofort: Die Schuld wird vorgemerkt und im Zahlfenster beglichen
// (Phase „pay“). Dort kann man selbst verpfänden und abreißen, „Zahlen“ drücken
// oder „Automatisch“ wählen – dann wird wie bisher das Günstigste zuerst flüssig gemacht.
// Schuld: { s: wer zahlt, amt, w: 'rent' | 'tax' | 'pay' | 'jail', to: an wen (-1 = Stadtkasse),
//           f: Feld bei Miete, why: Grund, c: Botenbrief, parts: [[an wen, Betrag], …] bei mehreren }
function owe(st, s, amt, d) {
  if (!(amt > 0) || st.out[s]) return;
  const debt = Object.assign({ s, amt, to: -1 }, d);
  if (!st.due) st.due = [];
  st.due.push(debt);
  ev(st, Object.assign({ k: 'owe' }, debt));
}
// Zahlfenster öffnen; danach geht es mit „then“ weiter (Landen fertig machen oder aus dem Kerker ziehen)
function startPay(st, then, steps) {
  st.after = { owner: st.turn, then, steps };
  st.phase = 'pay';
  st.turn = st.due[0].s;
}
// Was ließe sich höchstens zusammenbringen? Bargeld, alle Gebäude zum halben Preis, alle Felder als Pfand
function maxCash(st, s) {
  return owned(st, s).reduce((v, f) => v + (FIELDS[f].t === 'town' ? st.level[f] * houseCost(f) / 2 : 0)
    + (st.mort[f] ? 0 : mortValue(f)), st.cash[s]);
}
// Schuld begleichen. Reicht das Bargeld nicht („Automatisch“), wird vorher flüssig gemacht;
// reicht auch das nicht, ist man pleite und alles geht an den, dem man es schuldet.
function settle(st, d) {
  for (const [to0, amt] of d.parts || [[d.to, d.amt]]) {
    const to = to0 >= 0 && !st.out[to0] ? to0 : -1;
    if (st.cash[d.s] < amt) raise(st, d.s, amt);
    if (st.cash[d.s] < amt) { bankrupt(st, d.s, to); return; }
    st.cash[d.s] -= amt;
    if (to >= 0) st.cash[to] += amt;
    if (d.w === 'rent') ev(st, { k: 'rent', s: d.s, to, f: d.f, amt });
    else if (d.w === 'jail') ev(st, { k: 'jailpay', s: d.s, amt });
    else if (to >= 0) ev(st, { k: 'pay', s: d.s, to, amt });
    else ev(st, { k: 'tax', s: d.s, amt, why: d.why });
  }
}
// Nächste offene Schuld – oder zurück zu dem, der am Zug ist
function nextDue(st) {
  st.due.shift();
  while (st.due.length && st.out[st.due[0].s]) st.due.shift();
  if (st.due.length) { st.turn = st.due[0].s; return; }
  const A = st.after || { owner: st.turn, then: 'land' };
  st.after = null;
  st.turn = A.owner;
  st.phase = 'land';
  if (A.then === 'jail' && !st.out[A.owner]) {
    st.jail[A.owner] = -1; st.again = false;
    moveBy(st, A.owner, A.steps);
    return;
  }
  afterLanding(st);
}

/* ---------- Ziehen und Landen ---------- */
function afterLanding(st) {
  if (st.phase === 'buy') return;
  if (st.due && st.due.length) { startPay(st, 'land', 0); return; }
  st.phase = st.again ? 'roll' : 'act';
}

function toJail(st, s) {
  st.pos[s] = 8; st.jail[s] = 0; st.again = false; st.dbl = 0;
  ev(st, { k: 'jail', s });
}

function moveBy(st, s, steps) {
  const from = st.pos[s];
  const to = (((from + steps) % N_FIELDS) + N_FIELDS) % N_FIELDS;
  st.pos[s] = to;
  ev(st, { k: 'move', s, from, to, steps });
  if (steps > 0 && from + steps >= N_FIELDS) { st.cash[s] += PASS_BONUS; ev(st, { k: 'start', s, amt: PASS_BONUS }); }
  land(st, s);
}
const moveTo = (st, s, to) => moveBy(st, s, (to - st.pos[s] + N_FIELDS) % N_FIELDS);

function land(st, s) {
  const f = st.pos[s], F = FIELDS[f];
  if (isProp(f)) {
    const o = st.owner[f];
    if (o < 0) { st.phase = 'buy'; return; }
    if (o !== s && !st.mort[f] && !st.out[o]) owe(st, s, rentOf(st, f, st.dsum), { w: 'rent', to: o, f });
  } else if (F.t === 'card') { drawCard(st, s); return; }
  else if (F.t === 'tax') owe(st, s, Math.max(50, Math.ceil(st.cash[s] / 100) * 10), { w: 'tax', why: 'Zehnt' });
  else if (F.t === 'gojail') toJail(st, s);
  afterLanding(st);
}

function drawCard(st, s) {
  const id = st.deck[st.di++];
  if (st.di >= st.deck.length) { st.deck = shuffled(CARDS.length); st.di = 0; }
  const C = CARDS[id];
  ev(st, { k: 'card', s, c: id });
  if (C.to !== undefined) { moveTo(st, s, C.to); return; }
  if (C.next) {
    let f = st.pos[s];
    do f = (f + 1) % N_FIELDS; while (FIELDS[f].t !== C.next);
    moveTo(st, s, f);
    return;
  }
  if (C.back) { moveBy(st, s, -C.back); return; }
  if (C.get) st.cash[s] += C.get;
  else if (C.pay) owe(st, s, C.pay, { w: 'tax', why: 'an die Stadtkasse', c: id });
  else if (C.jail) toJail(st, s);
  else if (C.free) st.free[s]++;
  else if (C.collect) aliveSeats(st).filter(o => o !== s).forEach(o => owe(st, o, C.collect, { w: 'pay', to: s, c: id }));
  else if (C.payAll) {
    const others = aliveSeats(st).filter(x => x !== s);
    owe(st, s, C.payAll * others.length, { w: 'pay', parts: others.map(o => [o, C.payAll]), c: id });
  } else if (C.repair) {
    const amt = owned(st, s).reduce((sum, f) => sum + (st.level[f] === MAX_LEVEL ? 100 : st.level[f] * 25), 0);
    owe(st, s, amt, { w: 'tax', why: 'für Reparaturen', c: id });
  } else if (C.perField) owe(st, s, owned(st, s).length * C.perField, { w: 'tax', why: 'Steuern', c: id });
  else if (C.skip) st.skip[s] = true;
  afterLanding(st);
}

function doRoll(st, s) {
  const a = die(), b = die(), pasch = a === b;
  st.dice = [a, b];
  st.dsum = a + b;
  st.rolls++;
  ev(st, { k: 'roll', s, d: [a, b], jail: st.jail[s] >= 0 });
  if (st.jail[s] >= 0) {
    if (pasch) {
      st.jail[s] = -1; st.again = false;
      ev(st, { k: 'jailfree', s });
      moveBy(st, s, a + b);
      return;
    }
    st.jail[s]++;
    if (st.jail[s] < 3) { ev(st, { k: 'jailstay', s }); st.phase = 'act'; return; }
    // dritter Versuch ohne Pasch: zahlen, dann geht es mit diesem Wurf weiter
    owe(st, s, BAIL, { w: 'jail' });
    startPay(st, 'jail', a + b);
    return;
  }
  if (pasch) {
    st.dbl++;
    if (st.dbl >= 3) { ev(st, { k: 'triple', s }); toJail(st, s); st.phase = 'act'; return; }
    st.again = true;
  } else st.again = false;
  moveBy(st, s, a + b);
}

// „A, B und C“
const andList = xs => xs.length > 1 ? `${xs.slice(0, -1).join(', ')} und ${xs[xs.length - 1]}` : xs.join('');

// Wer fängt an? Jeder würfelt einmal, die höchste Augenzahl beginnt, danach geht es nach Augenzahl weiter.
// Bei Gleichstand würfeln nur die Gleichen noch einmal untereinander.
function orderRoll(st, s) {
  const a = die(), b = die(), O = st.ord;
  st.dice = [a, b];
  O.k[s].push(a + b);
  O.q.shift();
  ev(st, { k: 'oroll', s, d: [a, b] });
  if (O.q.length) { st.turn = O.q[0]; return; }
  const seats = Array.from({ length: st.n }, (_, x) => x);
  const key = x => O.k[x].join(',');
  const tied = seats.filter(x => seats.some(y => y !== x && key(y) === key(x)));
  if (tied.length) {
    O.q = tied;
    st.turn = tied[0];
    ev(st, { k: 'otie', who: tied.slice() });
    return;
  }
  const cmp = (x, y) => {
    for (let i = 0; i < Math.max(O.k[x].length, O.k[y].length); i++) {
      const d = (O.k[y][i] || 0) - (O.k[x][i] || 0);
      if (d) return d;
    }
    return x - y;
  };
  st.order = seats.sort(cmp);
  st.turn = st.order[0];
  st.phase = 'roll';
  ev(st, { k: 'order', order: st.order.slice() });
}
const seatOrder = st => st.order || Array.from({ length: st.n }, (_, x) => x);

function nextTurn(st) {
  st.dbl = 0; st.again = false; st.offers = 0; st.trade = null;
  const f0 = rentFactor(st);
  const ord = seatOrder(st);
  let i = Math.max(0, ord.indexOf(st.turn)), s = st.turn;
  for (let k = 0; k < st.n * 2; k++) {
    i = (i + 1) % st.n;
    if (i === 0) st.round++;
    s = ord[i];
    if (st.out[s]) continue;
    if (st.skip[s]) { st.skip[s] = false; ev(st, { k: 'skip', s }); continue; }
    break;
  }
  st.turn = s;
  st.phase = 'roll';
  if (st.limit && st.round > st.limit) { st.phase = 'over'; ev(st, { k: 'over' }); }
  if (rentFactor(st) > f0) ev(st, { k: 'teuer', f: rentFactor(st) });
}

/* ---------- Chronik ---------- */
// Läuft nebenher mit: Vermögen aller an jedem Rundenende und ein paar Rekorde für den Rückblick am Spielende.
// wh: [[Runden fertig, Vermögen je Spieler …], …] · ri: Miete kassiert · pa: Pasch · ja: Kerker · bu: gebaut
// tr: Handel · fr: Miete je Feld · mr: höchste Miete · bt: größter Handel · out: Runde der Pleite
const worths = st => Array.from({ length: st.n }, (_, s) => worth(st, s));
function newStats(st) {
  const z = () => Array(st.n).fill(0);
  return { wh: [[st.round - 1, ...worths(st)]], lr: st.round, ri: z(), pa: z(), ja: z(), bu: z(), tr: z(), fr: {}, mr: null, bt: null, out: {} };
}
function track(st, r0) {
  const S = st.stats || (st.stats = newStats(st));
  let broke = false;
  st.ev.forEach(e => {
    switch (e.k) {
      case 'owe':
        if (e.w !== 'rent') break;
        S.ri[e.to] += e.amt;
        S.fr[e.f] = (S.fr[e.f] || 0) + e.amt;
        if (!S.mr || e.amt > S.mr.amt) S.mr = { amt: e.amt, s: e.s, to: e.to, f: e.f, r: r0 };
        break;
      case 'roll': if (e.d[0] === e.d[1]) S.pa[e.s]++; break;
      case 'jail': S.ja[e.s]++; break;
      case 'build': S.bu[e.s]++; break;
      case 'accept': {
        const T = e.T, v = [...T.give, ...T.get].reduce((x, f) => x + FIELDS[f].p, 0) + T.gc + T.wc;
        S.tr[T.from]++; S.tr[T.to]++;
        if (!S.bt || v > S.bt.v) S.bt = { v, from: T.from, to: T.to, give: T.give.slice(), get: T.get.slice(), gc: T.gc, wc: T.wc, r: r0 };
        break;
      }
      case 'bankrupt': S.out[e.s] = r0; broke = true; break;
      default: break;
    }
  });
  const add = x => {
    const p = [x, ...worths(st)], last = S.wh[S.wh.length - 1];
    if (last && last[0] === x) S.wh[S.wh.length - 1] = p; else S.wh.push(p);
  };
  if (broke) add(r0 - 0.5);
  if (st.round > S.lr) { S.lr = st.round; add(st.round - 1); }
  // sehr lange Partien: jeden zweiten Punkt weglassen, damit der Spielstand klein bleibt
  if (S.wh.length > 160) S.wh = S.wh.filter((p, i, a) => i % 2 === 0 || i === a.length - 1);
}

const tradeKey = T => `${T.from}>${T.to}:${T.get.slice().sort((a, b) => a - b).join(',')}`;

/* ---------- Spielregeln ---------- */
const engine = {
  init(n, opts = {}) {
    const limit = Math.max(0, parseInt(opts.dauer, 10) || 0);
    // Zuerst wird ausgewürfelt, wer anfängt (Phase 'order'); danach gilt die Reihenfolge die ganze Partie
    return {
      n, turn: 0, phase: 'order', round: 1, limit,
      ord: { k: Array.from({ length: n }, () => []), q: Array.from({ length: n }, (_, s) => s) }, order: null,
      cash: Array(n).fill(START_CASH), pos: Array(n).fill(0), out: Array(n).fill(false),
      jail: Array(n).fill(-1), free: Array(n).fill(0), skip: Array(n).fill(false),
      owner: FIELDS.map((_, f) => (isProp(f) ? -1 : null)), level: FIELDS.map(() => 0), mort: FIELDS.map(() => false),
      dice: [0, 0], dsum: 0, dbl: 0, again: false, rolls: 0,
      deck: shuffled(CARDS.length), di: 0,
      trade: null, offers: 0, tried: [],
      due: [], after: null,
      ev: [], hist: [], moves: 0,
    };
  },

  valid(st, seat, m) {
    if (!m || typeof m !== 'object' || st.phase === 'over' || seat !== st.turn || st.out[seat]) return false;
    const ph = st.phase;
    const manage = ph === 'roll' || ph === 'act' || ph === 'buy';
    switch (m.t) {
      case 'roll': return ph === 'roll';
      case 'order': return ph === 'order';
      case 'bail': return ph === 'roll' && st.jail[seat] >= 0 && st.cash[seat] >= BAIL;
      case 'card': return ph === 'roll' && st.jail[seat] >= 0 && st.free[seat] > 0;
      case 'buy': return ph === 'buy' && st.cash[seat] >= FIELDS[st.pos[seat]].p;
      case 'pass': return ph === 'buy';
      case 'end': return ph === 'act';
      case 'build': return manage && canBuild(st, seat, m.f);
      case 'sell': return (manage || ph === 'pay') && canSell(st, seat, m.f);
      case 'mort': return (manage || ph === 'pay') && canMort(st, seat, m.f);
      case 'pay': return ph === 'pay' && !!st.due && st.due.length > 0 && st.cash[seat] >= st.due[0].amt;
      case 'auto': return ph === 'pay' && !!st.due && st.due.length > 0;
      case 'unmort': return manage && canUnmort(st, seat, m.f);
      case 'offer': return (ph === 'roll' || ph === 'act') && st.offers < 3 && offerOk(st, seat, m);
      case 'accept': return ph === 'trade' && !!st.trade && st.trade.to === seat && offerOk(st, st.trade.from, Object.assign({}, st.trade));
      case 'decline': return ph === 'trade' && !!st.trade && st.trade.to === seat;
      case 'counter': {
        const T = st.trade;
        if (ph !== 'trade' || !T || T.to !== seat || (T.round || 0) >= MAX_COUNTER) return false;
        const c = { to: T.from, give: m.give, get: m.get, gc: m.gc, wc: m.wc };
        if (!offerOk(st, seat, c)) return false;
        // genau das gespiegelte Angebot wäre kein Gegenvorschlag, sondern ein Annehmen
        const same = (a, b) => a.length === b.length && a.every(x => b.includes(x));
        return !(same(c.give, T.get) && same(c.get, T.give) && c.gc === T.wc && c.wc === T.gc);
      }
      default: return false;
    }
  },

  apply(st0, m) {
    const st = clone(st0);
    st.ev = [];
    const s = st.turn;
    switch (m.t) {
      case 'roll': doRoll(st, s); break;
      case 'order': orderRoll(st, s); break;
      case 'pay': case 'auto': settle(st, st.due[0]); nextDue(st); break;
      case 'bail': pay(st, s, BAIL, -1); st.jail[s] = -1; ev(st, { k: 'bail', s, amt: BAIL }); break;
      case 'card': st.free[s]--; st.jail[s] = -1; ev(st, { k: 'freecard', s }); break;
      case 'buy': {
        const f = st.pos[s];
        st.cash[s] -= FIELDS[f].p;
        st.owner[f] = s;
        ev(st, { k: 'buy', s, f, amt: FIELDS[f].p });
        st.phase = 'land'; afterLanding(st);
        break;
      }
      case 'pass': ev(st, { k: 'nobuy', s, f: st.pos[s] }); st.phase = 'land'; afterLanding(st); break;
      case 'build': st.cash[s] -= houseCost(m.f); st.level[m.f]++; ev(st, { k: 'build', s, f: m.f, l: st.level[m.f] }); break;
      case 'sell': st.level[m.f]--; st.cash[s] += houseCost(m.f) / 2; ev(st, { k: 'sell', s, f: m.f, l: st.level[m.f] }); break;
      case 'mort': st.mort[m.f] = true; st.cash[s] += mortValue(m.f); ev(st, { k: 'mort', s, f: m.f, amt: mortValue(m.f) }); break;
      case 'unmort': st.cash[s] -= unmortCost(m.f); st.mort[m.f] = false; ev(st, { k: 'unmort', s, f: m.f, amt: unmortCost(m.f) }); break;
      case 'offer':
        st.trade = { from: s, to: m.to, give: m.give.slice(), get: m.get.slice(), gc: m.gc, wc: m.wc, ret: st.phase, owner: s, round: 0 };
        st.phase = 'trade'; st.turn = m.to; st.offers++;
        ev(st, { k: 'offer', s, to: m.to, T: Object.assign({}, st.trade) });
        break;
      case 'accept': {
        const T = st.trade;
        T.give.forEach(f => { st.owner[f] = T.to; });
        T.get.forEach(f => { st.owner[f] = T.from; });
        st.cash[T.from] += T.wc - T.gc;
        st.cash[T.to] += T.gc - T.wc;
        ev(st, { k: 'accept', s: T.to, to: T.from, T });
        st.turn = T.owner !== undefined ? T.owner : T.from; st.phase = T.ret; st.trade = null;
        break;
      }
      case 'decline': {
        const T = st.trade;
        ev(st, { k: 'decline', s: T.to, to: T.from });
        st.tried.push({ key: tradeKey(T), r: st.round });
        if (st.tried.length > 16) st.tried.shift();
        st.turn = T.owner !== undefined ? T.owner : T.from; st.phase = T.ret; st.trade = null;
        break;
      }
      case 'counter': {
        // Der Gefragte dreht das Angebot um und ändert es; der Zug gehört weiter dem, der dran ist
        const T = st.trade;
        st.trade = { from: s, to: T.from, give: m.give.slice(), get: m.get.slice(), gc: m.gc, wc: m.wc,
          ret: T.ret, owner: T.owner !== undefined ? T.owner : T.from, round: (T.round || 0) + 1 };
        st.turn = T.from;
        ev(st, { k: 'counter', s, to: T.from, T: Object.assign({}, st.trade) });
        break;
      }
      case 'end': nextTurn(st); break;
    }
    if (st.phase !== 'over' && st.phase !== 'trade' && st.out[st.turn]) nextTurn(st);
    if (aliveSeats(st).length <= 1) st.phase = 'over';
    st.moves++;
    track(st, st0.round);
    if (st.ev.length) { st.hist.push(st.ev); if (st.hist.length > 6) st.hist.shift(); }
    return st;
  },

  result(st) {
    const alive = aliveSeats(st);
    if (alive.length <= 1) return { winners: alive, text: 'Alle anderen sind pleite.' };
    if (st.phase !== 'over') return null;
    const w = alive.map(s => worth(st, s));
    const max = Math.max(...w);
    return { winners: alive.filter((_, i) => w[i] === max), text: `${st.limit} Runden sind gespielt – es zählt das Vermögen (${fmt(max)}).` };
  },

  ai(st, seat, level) {
    const m = aiMove(st, seat, level);
    // Erst warten, bis die Figur gezogen ist und der Brief gelesen werden konnte
    let wait = 0, read = 0, owed = false;
    (st.ev || []).forEach(e => {
      if (e.k === 'owe' && !owed) { wait += 900; owed = true; }
      if (e.k === 'roll') wait += ROLL_MS;
      if (e.k === 'oroll') wait += ROLL_MS + 700;
      if (e.k === 'otie') wait += 900;
      if (e.k === 'order') wait += 1600;
      if (e.k === 'move') wait += Math.min(Math.abs(e.steps), 14) * STEP_MS + 180;
      if (e.k === 'card') { wait += 300; read += cardReadMs(e.c); }
      if (e.k === 'jail') wait += 700;
      if (e.k === 'offer' || e.k === 'counter' || e.k === 'accept') wait += 500;
      if (e.k === 'build') wait += e.l >= MAX_LEVEL ? 1400 : 800;
      if (e.k === 'sell') wait += 400;
    });
    wait = Math.min(wait * speed(), 4000 * speed()) + read;
    return wait ? new Promise(res => setTimeout(() => res(m), wait)) : m;
  },
};

/* ---------- Computer ---------- */
// Grobe Stärke einer Stellung: Bargeld + Felder, ganze Gruppen zählen deutlich mehr
function score(st, s) {
  let v = st.cash[s];
  owned(st, s).forEach(f => {
    const F = FIELDS[f];
    let x = F.p * (st.mort[f] ? 0.5 : 1);
    if (F.t === 'town') {
      if (groupComplete(st, s, F.g)) x *= 2.5;
      else if (GROUP_FIELDS[F.g].filter(i => st.owner[i] === s).length >= 2) x *= 1.3;
      x += st.level[f] * houseCost(f);
    } else if (F.t === 'route') x *= 1 + 0.3 * (countType(st, s, 'route') - 1);
    else if (countType(st, s, 'work') === 2) x *= 1.6;
    v += x;
  });
  return v;
}
function simTrade(st, T) {
  const c = clone(st);
  T.give.forEach(f => { c.owner[f] = T.to; });
  T.get.forEach(f => { c.owner[f] = T.from; });
  c.cash[T.from] += T.wc - T.gc;
  c.cash[T.to] += T.gc - T.wc;
  return c;
}
// Wie gut ist ein Handel für „me“? Der Gewinn des anderen zählt dagegen (Faktor k)
function tradeValue(st, T, me, other, k) {
  const after = simTrade(st, T);
  return (score(after, me) - score(st, me)) - k * (score(after, other) - score(st, other));
}
function oppK(st, level) {
  const k = { leicht: 0.15, normal: 0.5, schwer: 0.7 }[level] || 0.5;
  return Math.min(1, aliveSeats(st).length === 2 ? k * 1.3 : k);
}
function aiAccepts(st, level) {
  const T = st.trade;
  const v = tradeValue(st, T, T.to, T.from, oppK(st, level));
  if (level === 'leicht') return v > -40 && Math.random() < 0.85;
  return v > (level === 'schwer' ? 30 : 10);
}

// Fehlt dem Computer bei einem Angebot nur etwas, verlangt er mehr Taler bzw. gibt weniger
function aiCounter(st, s, level) {
  const T = st.trade;
  if (level === 'leicht' || (T.round || 0) >= MAX_COUNTER - 1) return null;
  const other = T.from, k = oppK(st, level);
  const need = (level === 'schwer' ? 30 : 10) + 10 - tradeValue(st, T, s, other, k);
  if (need <= 0) return null;
  const extra = Math.ceil(need / (1 + k) / 10) * 10;
  const size = [...T.give, ...T.get].reduce((a, f) => a + FIELDS[f].p, 0) + T.gc + T.wc;
  if (extra > Math.max(150, size * 0.6)) return null;          // zu weit auseinander: lieber ablehnen
  const c = { t: 'counter', give: T.get.slice(), get: T.give.slice(), gc: T.wc, wc: T.gc };
  const less = Math.min(c.gc, extra);
  c.gc -= less;
  c.wc += extra - less;
  if (c.wc > st.cash[other]) return null;
  const C = { from: s, to: other, give: c.give, get: c.get, gc: c.gc, wc: c.wc };
  if (tradeValue(st, C, other, s, 0.5) < -40) return null;      // für den anderen kaum annehmbar
  return engine.valid(st, s, c) ? c : null;
}

function maxOppRent(st, s) {
  let max = 0;
  for (let f = 0; f < N_FIELDS; f++) {
    const o = st.owner[f];
    if (o !== null && o >= 0 && o !== s && !st.out[o]) max = Math.max(max, rentOf(st, f, 8));
  }
  return max;
}
function aiReserve(st, s, level) {
  const base = { leicht: 60, normal: 150, schwer: 100 }[level] || 150;
  const f = { leicht: 0, normal: 0.25, schwer: 0.45 }[level] || 0.25;
  return base + Math.min(500, f * maxOppRent(st, s));
}

function completesFor(st, s, f) {
  const F = FIELDS[f];
  if (F.t === 'town') return GROUP_FIELDS[F.g].every(i => i === f || st.owner[i] === s);
  return countType(st, s, F.t) >= 1;
}
function blocksOther(st, s, f) {
  const F = FIELDS[f];
  if (F.t !== 'town') return false;
  const others = GROUP_FIELDS[F.g].filter(i => i !== f).map(i => st.owner[i]);
  return others[0] >= 0 && others[0] !== s && others.every(o => o === others[0]);
}

function aiMoveMortgage(st, s, need, keepGroup) {
  const cands = owned(st, s).filter(f => canMort(st, s, f) && FIELDS[f].g !== keepGroup &&
    (FIELDS[f].t !== 'town' || !groupComplete(st, s, FIELDS[f].g)));
  if (cands.reduce((sum, f) => sum + mortValue(f), 0) < need) return null;
  return { t: 'mort', f: minBy(cands, f => FIELDS[f].p) };
}

function aiBuy(st, s, level, res) {
  const f = st.pos[s], price = FIELDS[f].p, cash = st.cash[s];
  const strategic = completesFor(st, s, f) || (level === 'schwer' && blocksOther(st, s, f));
  if (cash < price) {
    if (level === 'schwer' && completesFor(st, s, f)) {
      const m = aiMoveMortgage(st, s, price - cash, FIELDS[f].g);
      if (m) return m;
    }
    return { t: 'pass' };
  }
  if (level === 'leicht') return { t: cash - price >= 40 && Math.random() < 0.8 ? 'buy' : 'pass' };
  if (strategic && cash >= price) return { t: 'buy' };
  const early = st.owner.filter(o => o === -1).length > 12;
  if (cash - price >= res || (early && cash - price >= res * 0.6)) return { t: 'buy' };
  return { t: 'pass' };
}

function aiOffer(st, s, level, res) {
  const k = oppK(st, level);
  const recent = key => st.tried.some(t => t.key === key && st.round - t.r < 4);
  let best = null;
  Object.keys(GROUP_FIELDS).forEach(g => {
    const fs = GROUP_FIELDS[g];
    const missing = fs.filter(f => st.owner[f] !== s);
    if (missing.length !== 1 || missing.length === fs.length) return;
    const f = missing[0], o = st.owner[f];
    if (o < 0 || st.out[o] || !tradeable(st, f)) return;
    const cands = [];
    // Tausch: ein eigenes Feld, das dem anderen seine Gruppe vervollständigt
    owned(st, s).forEach(h => {
      if (!tradeable(st, h) || FIELDS[h].g === g || FIELDS[h].t !== 'town') return;
      if (!GROUP_FIELDS[FIELDS[h].g].every(i => i === h || st.owner[i] === o)) return;
      const diff = Math.round((FIELDS[f].p - FIELDS[h].p) / 10) * 10;
      cands.push({ to: o, give: [h], get: [f], gc: Math.max(0, diff), wc: Math.max(0, -diff) });
    });
    // Geld
    (level === 'schwer' ? [1.4, 1.8, 2.3, 2.8] : [1.6, 2.2, 2.8]).forEach(mult => {
      const gc = Math.round(FIELDS[f].p * mult / 10) * 10;
      if (st.cash[s] - gc >= res * 0.6) cands.push({ to: o, give: [], get: [f], gc, wc: 0 });
    });
    cands.forEach(c => {
      c.from = s;
      if (c.gc > st.cash[s] || c.wc > st.cash[o] || recent(tradeKey(c))) return;
      const mine = tradeValue(st, c, s, o, k);
      if (mine <= 40) return;
      // Nur Angebote, die auch für den anderen vernünftig sind – sonst lohnt das Fragen nicht
      if (tradeValue(st, c, o, s, 0.5) <= 10) return;
      if (!best || mine > best.v) best = { v: mine, c };
    });
  });
  if (!best) return null;
  const c = best.c;
  return { t: 'offer', to: c.to, give: c.give, get: c.get, gc: c.gc, wc: c.wc };
}

function aiManage(st, s, level, res) {
  if (level !== 'leicht') {
    const mort = owned(st, s).filter(f => st.mort[f]).sort((a, b) => {
      const ca = FIELDS[a].t === 'town' && groupComplete(st, s, FIELDS[a].g) ? 0 : 1;
      const cb = FIELDS[b].t === 'town' && groupComplete(st, s, FIELDS[b].g) ? 0 : 1;
      return ca - cb || unmortCost(a) - unmortCost(b);
    });
    for (const f of mort) if (st.cash[s] - unmortCost(f) >= res * 2.5) return { t: 'unmort', f };
  }
  const buildable = owned(st, s).filter(f => canBuild(st, s, f))
    .sort((a, b) => (FIELDS[b].r / houseCost(b)) - (FIELDS[a].r / houseCost(a)) || st.level[a] - st.level[b]);
  const keep = level === 'leicht' ? res * 2 : res;
  for (const f of buildable) {
    if (level === 'leicht' && Math.random() < 0.5) break;
    if (st.cash[s] - houseCost(f) >= keep) return { t: 'build', f };
  }
  if (level !== 'leicht' && st.offers === 0 && Math.random() < (level === 'schwer' ? 0.8 : 0.5)) {
    const o = aiOffer(st, s, level, res);
    if (o && offerOk(st, s, o)) return o;
  }
  return null;
}

function aiMove(st, s, level) {
  const ph = st.phase;
  if (ph === 'order') return { t: 'order' };
  if (ph === 'pay') return { t: engine.valid(st, s, { t: 'pay' }) ? 'pay' : 'auto' };
  if (ph === 'trade') {
    if (aiAccepts(st, level)) return { t: 'accept' };
    return aiCounter(st, s, level) || { t: 'decline' };
  }
  const res = aiReserve(st, s, level);
  if (ph === 'buy') return aiBuy(st, s, level, res);
  const m = aiManage(st, s, level, res);
  if (m) return m;
  if (ph === 'roll') {
    if (st.jail[s] >= 0) {
      if (st.free[s] > 0) return { t: 'card' };
      const freeProps = st.owner.filter(o => o === -1).length;
      if (level !== 'leicht' && freeProps >= 6 && st.cash[s] >= BAIL + res) return { t: 'bail' };
    }
    return { t: 'roll' };
  }
  return { t: 'end' };
}

/* ---------- Texte ---------- */
// Wem gehört der Zug? Während eines Handels der, der ihn begonnen hat
const turnOwner = st => (st.phase === 'trade' && st.trade ? (st.trade.owner !== undefined ? st.trade.owner : st.trade.from)
  : st.phase === 'pay' && st.after ? st.after.owner : st.turn);
const V = (who, du, er) => (who === 'Du' ? `Du ${du}` : `${who} ${er}`);
const dat = (nameOf, s) => { const n = nameOf(s); return n === 'Du' ? 'dir' : n; };
const akk = (nameOf, s) => { const n = nameOf(s); return n === 'Du' ? 'dich' : n; };
const levelText = l => (l >= MAX_LEVEL ? 'eine Burg' : l === 1 ? '1 Haus' : `${l} Häuser`);
function tradeSide(fields, cash) {
  const parts = fields.map(f => FIELDS[f].name);
  if (cash > 0) parts.push(fmt(cash));
  return parts.join(', ') || 'nichts';
}
function tradeText(T, nameOf) {
  const who = nameOf(T.from);
  return V(who, 'gibst', 'gibt') + ` ${tradeSide(T.give, T.gc)} und ${who === 'Du' ? 'bekommst' : 'bekommt'} ${tradeSide(T.get, T.wc)}`;
}

// „Anna muss Ben 120 T Miete zahlen“
function oweText(d, nameOf) {
  const who = V(nameOf(d.s), 'musst', 'muss');
  if (d.w === 'rent') return `${who} ${dat(nameOf, d.to)} ${fmt(d.amt)} Miete zahlen`;
  if (d.parts) return `${who} jedem Mitspieler ${fmt(d.parts[0][1])} zahlen`;
  if (d.w === 'jail') return `${who} ${fmt(d.amt)} zahlen, um aus dem Kerker zu kommen`;
  if (d.to >= 0) return `${who} ${dat(nameOf, d.to)} ${fmt(d.amt)} zahlen`;
  return `${who} ${fmt(d.amt)} ${d.why || 'Zehnt'} zahlen`;
}

function describeEvents(evs, nameOf) {
  const out = [];
  const liq = {};
  for (let i = 0; i < evs.length; i++) {
    const e = evs[i];
    const who = e.s !== undefined ? nameOf(e.s) : '';
    switch (e.k) {
      case 'roll': {
        let t = V(who, 'würfelst', 'würfelt') + ` ${e.d[0]} + ${e.d[1]}` + (e.d[0] === e.d[1] ? ' (Pasch)' : '');
        const nx = evs[i + 1];
        if (nx && nx.k === 'move' && nx.s === e.s) { t += ` → ${FIELDS[nx.to].name}${FIELDS[nx.to].t === 'jail' ? ' (zu Besuch)' : ''}`; i++; }
        out.push(t + '.');
        break;
      }
      case 'move': out.push(V(who, 'ziehst', 'zieht') + ` nach ${FIELDS[e.to].name}.`); break;
      case 'oroll': out.push(V(who, 'würfelst', 'würfelt') + ` um den Anfang: ${e.d[0]} + ${e.d[1]} = ${e.d[0] + e.d[1]}.`); break;
      case 'otie': out.push(`Gleichstand – ${andList(e.who.map(x => nameOf(x)))} würfeln noch einmal.`); break;
      case 'order': out.push(`Reihenfolge: ${e.order.map((x, i) => `${i + 1}. ${nameOf(x)}`).join(', ')}.`); break;
      case 'start': out.push(`+${fmt(e.amt)} Marktgeld.`); break;
      case 'buy': out.push(V(who, 'kaufst', 'kauft') + ` ${FIELDS[e.f].name} für ${fmt(e.amt)}.`); break;
      case 'nobuy': out.push(V(who, 'kaufst', 'kauft') + ` ${FIELDS[e.f].name} nicht.`); break;
      case 'rent': out.push(V(who, 'zahlst', 'zahlt') + ` ${dat(nameOf, e.to)} ${fmt(e.amt)} Miete.`); break;
      case 'tax': out.push(V(who, 'zahlst', 'zahlt') + ` ${fmt(e.amt)} ${e.why || 'Zehnt'}.`); break;
      case 'card': out.push(`Botenbrief an ${akk(nameOf, e.s)}: „${CARDS[e.c].text}“`); break;
      case 'triple': out.push('Dritter Pasch in Folge!'); break;
      case 'jail': out.push(V(who, 'musst', 'muss') + ' in den Kerker.'); break;
      case 'jailstay': out.push(V(who, 'bleibst', 'bleibt') + ' im Kerker.'); break;
      case 'jailfree': out.push('Pasch – raus aus dem Kerker!'); break;
      case 'jailpay': out.push(V(who, 'zahlst', 'zahlt') + ` ${fmt(e.amt)} und ${who === 'Du' ? 'kommst' : 'kommt'} frei.`); break;
      case 'bail': out.push(V(who, 'kaufst dich', 'kauft sich') + ` für ${fmt(e.amt)} frei.`); break;
      case 'freecard': out.push(V(who, 'nutzt', 'nutzt') + ' einen Freibrief.'); break;
      case 'build': out.push(V(who, 'baust', 'baut') + ` in ${FIELDS[e.f].name} – jetzt ${levelText(e.l)}.`); break;
      case 'sell': out.push(V(who, 'reißt', 'reißt') + ` ein Gebäude in ${FIELDS[e.f].name} ab.`); break;
      case 'mort': out.push(V(who, 'verpfändest', 'verpfändet') + ` ${FIELDS[e.f].name} (+${fmt(e.amt)}).`); break;
      case 'unmort': out.push(V(who, 'löst', 'löst') + ` ${FIELDS[e.f].name} ein (−${fmt(e.amt)}).`); break;
      case 'liq': {
        const L = liq[e.s] = liq[e.s] || { sell: 0, mort: 0, at: out.length };
        if (L.at === out.length) out.push('');
        L[e.what]++;
        const parts = [];
        if (L.sell) parts.push(L.sell === 1 ? 'ein Gebäude verkaufen' : `${L.sell} Gebäude verkaufen`);
        if (L.mort) parts.push(L.mort === 1 ? 'ein Feld verpfänden' : `${L.mort} Felder verpfänden`);
        out[L.at] = V(who, 'musst', 'muss') + ` ${parts.join(' und ')}.`;
        break;
      }
      case 'bankrupt': out.push(V(who, 'bist', 'ist') + ' pleite!' + (e.to >= 0 ? ` Alles geht an ${akk(nameOf, e.to)}.` : '')); break;
      case 'offer': out.push(V(who, 'machst', 'macht') + ` ${dat(nameOf, e.to)} ein Angebot.`); break;
      case 'accept': out.push(V(who, 'nimmst', 'nimmt') + ` das Angebot an: ${tradeText(e.T, nameOf)}.`); break;
      case 'decline': out.push(V(who, 'lehnst', 'lehnt') + ' das Angebot ab.'); break;
      case 'counter': out.push(V(who, 'machst', 'macht') + ` ${dat(nameOf, e.to)} einen Gegenvorschlag: ${tradeText(e.T, nameOf)}.`); break;
      case 'pay': out.push(V(who, 'zahlst', 'zahlt') + ` ${dat(nameOf, e.to)} ${fmt(e.amt)}.`); break;
      case 'owe': out.push(oweText(e, nameOf) + '.'); break;
      case 'skip': out.push(V(who, 'setzt', 'setzt') + ' diesmal aus.'); break;
      case 'over': out.push('Die letzte Runde ist gespielt.'); break;
      case 'teuer': out.push(`Teuerung! Alle Mieten kosten jetzt das ${factorText(e.f)}-Fache.`); break;
      default: break;
    }
  }
  return out.filter(Boolean).join(' ');
}

/* ---------- Darstellung ---------- */
// Feld → Zeile/Spalte im 9×9-Raster (Start oben links, im Uhrzeigersinn)
function cellRC(i) {
  if (i <= 8) return [1, i + 1];
  if (i <= 15) return [i - 7, 9];
  if (i <= 24) return [9, 9 - (i - 16)];
  return [9 - (i - 24), 1];
}
const sideOf = i => (i % 8 === 0 ? 'corner' : i < 8 ? 'top' : i < 16 ? 'right' : i < 24 ? 'bottom' : 'left');
const PIPS = { 1: [4], 2: [0, 8], 3: [0, 4, 8], 4: [0, 2, 6, 8], 5: [0, 2, 4, 6, 8], 6: [0, 2, 3, 5, 6, 8] };
const SLOTS = [[-0.27, -0.17], [0.27, -0.17], [-0.27, 0.2], [0.27, 0.2], [0, -0.17], [0, 0.2]];
// Ecken: Figuren in die Ecken des Feldes, damit Name und Bild frei bleiben
const CORNER_SLOTS = [[-0.3, -0.3], [0.3, -0.3], [-0.3, 0.3], [0.3, 0.3], [0, -0.33], [0, 0.36]];
// Randfelder sind tiefer als breit: Ecken und Ränder 1,35 Einheiten, die Mitte 7 Einheiten
const RING = 1.35, TOTAL = 2 * RING + 7, GAP = 2;
const trackMid = k => (k === 1 ? RING / 2 : k === 9 ? RING + 7 + RING / 2 : RING + k - 1.5);
const trackSize = k => (k === 1 || k === 9 ? RING : 1);
// Mitte einer Rasterspalte/-zeile als CSS-Länge, Lücken zwischen den Feldern mitgerechnet
const trackPos = (k, d) => `calc((100% - ${8 * GAP}px) * ${((trackMid(k) + d * trackSize(k)) / TOTAL).toFixed(4)} + ${(k - 1) * GAP}px)`;
const ROUTE_C = '#8a6a4a', WORK_C = '#6d7885';
const fieldColor = f => (FIELDS[f].g ? GROUPS[FIELDS[f].g].color : FIELDS[f].t === 'route' ? ROUTE_C : WORK_C);
// Fachwerkhaus von schräg vorn: Giebel hell, Seitenwand im Schatten, Dach mit Schornstein
const HOUSE = '<svg class="house" viewBox="0 0 24 24" aria-hidden="true">'
  + '<path class="ws" d="M13 22v-8.8l8-2.2V20z"/>'
  + '<path class="wf" d="M3 22v-8.8l5-4.8 5 4.8V22z"/>'
  + '<path class="tb" d="M3 16.6h10M3.5 13v9M12.5 13v9M3.5 16.6 6 14M12.5 16.6 10 14M13 16.6l8-2.2M17 12.1v8.9"/>'
  + '<path class="rs" d="M8 8.4 16 6.2l5.7 5.2-8.5 2.4z"/>'
  + '<path class="rl" d="M16 6.2l5.7 5.2-.9.25L15.2 6.5z"/>'
  + '<path class="rt" d="M8 7.2 2.2 13.1l1 .6L8 9l4.9 4.7.9-.5z"/>'
  + '<path class="ch" d="M16.6 8.3V4.5h1.9v3.3z"/><path class="cc" d="M16.3 4.6h2.5v-.9h-2.5z"/>'
  + '<path class="dr" d="M7 22v-3.3a1 1 0 0 1 2 0V22z"/>'
  + '<path class="wn" d="M4.4 17.6h1.6v1.8H4.4zM10 17.6h1.6v1.8H10zM14.5 17.3l1.6-.44v1.84l-1.6.44zM18 16.34l1.6-.44v1.84l-1.6.44z"/>'
  + '<circle class="wn" cx="8" cy="12.3" r=".85"/></svg>';
// Burg: Bergfried mit Fahne, Ringmauer mit Tor, zwei Rundtürme mit spitzen Dächern
const CASTLE_BN = '<path class="bn" d="M19.7.8h6.6l-1.7 1.7 1.7 1.7h-6.6z"/>';
const CASTLE_PN = '<path class="pn" d="M6.1 1.2l2.7.8-2.7.8zM34.1 1.2l2.7.8-2.7.8z"/>';
const CASTLE_BODY = '<path class="pole" d="M19.5 9V.6"/>%BN%'
  + '<path class="st2" d="M24.5 26V9.5l4-1.4V24.6z"/>'
  + '<path class="st" d="M14.5 26V9.5h1.5V7.6h1.8v1.9h1.6V7.6h1.8v1.9h1.6V7.6h1.8v1.9h1.4V26z"/>'
  + '<path class="st2" d="M24.5 9.5V7.4l1.5-.5v2.1zM27 8.6V6.5l1.5-.5v2.1z"/>'
  + '<path class="wn" d="M18.9 11.5h1.4v2.4h-1.4zM18.9 16h1.4v2.4h-1.4z"/>'
  + '<path class="st" d="M6 31.5V18.2h1.6v-1.8h1.8v1.8h1.7v-1.8h1.8v1.8h1.7v-1.8h1.8v1.8h1.7v-1.8h1.8v1.8h1.7v-1.8h1.8v1.8h1.7v-1.8h1.8v1.8h1.7v-1.8h1.8v1.8H34v13.3z"/>'
  + '<path class="jt" d="M7.5 22h4M13.5 25.5h3M25 21.5h5M8 28h5M27.5 28.5h4"/>'
  + '<path class="gt" d="M17 31.5v-5.6a3 3 0 0 1 6 0v5.6z"/>'
  + '<path class="pc" d="M18.5 24v7.5M20 23v8.5M21.5 24v7.5M17 27.3h6M17 29.6h6"/>'
  + '<path class="st" d="M2 14h8v17.2a4 1.1 0 0 1-8 0zM30 14h8v17.2a4 1.1 0 0 1-8 0z"/>'
  + '<path class="st2" d="M6.9 14H10v17.2a4 1.1 0 0 1-3.1 1.05zM34.9 14H38v17.2a4 1.1 0 0 1-3.1 1.05z"/>'
  + '<path class="wn" d="M5.3 19.5h1.3v2.2H5.3zM33.3 19.5h1.3v2.2h-1.3z"/>'
  + '<path class="rf" d="M1.2 14.4 6 4l4.8 10.4a4.8 1.3 0 0 1-9.6 0zM29.2 14.4 34 4l4.8 10.4a4.8 1.3 0 0 1-9.6 0z"/>'
  + '<path class="rf2" d="M6 4l4.8 10.4a4.8 1.3 0 0 1-4.8 1.3zM34 4l4.8 10.4a4.8 1.3 0 0 1-4.8 1.3z"/>'
  + '<path class="pole" d="M6 4V1.2M34 4V1.2"/>%PN%';
const castleSvg = (bn, pn) => `<svg class="castle" viewBox="0 0 40 34" aria-hidden="true">${CASTLE_BODY.replace('%BN%', bn).replace('%PN%', pn)}</svg>`;
// Feldkarten: Burg mit Fahnen in einem Bild
const CASTLE = castleSvg(CASTLE_BN, CASTLE_PN);
// Brett: Fahnen als eigene kleine Bilder darüber – so wehen sie, ohne dass die Burg neu gezeichnet werden muss
const CASTLE_ANIM = castleSvg('', '')
  + '<svg class="flg bn" viewBox="19.5 .5 7.1 4" aria-hidden="true"><path d="M19.7.8h6.6l-1.7 1.7 1.7 1.7h-6.6z"/></svg>'
  + '<svg class="flg pn fl-l" viewBox="5.9 1 3.1 2" aria-hidden="true"><path d="M6.1 1.2l2.7.8-2.7.8z"/></svg>'
  + '<svg class="flg pn fl-r" viewBox="33.9 1 3.1 2" aria-hidden="true"><path d="M34.1 1.2l2.7.8-2.7.8z"/></svg>';
// Für die Feldkarten: Häuser nebeneinander bzw. die Burg
const buildingsHtml = l => (l >= MAX_LEVEL ? CASTLE : HOUSE.repeat(l));
// Auf dem Brett: kleines Dorf (1–3 Häuser, hinten kleiner) oder die Burg; der vorderste Schornstein raucht
function villageHtml(l, f) {
  if (l <= 0) return '';
  if (l >= MAX_LEVEL) return `<span class="vill burg"><span class="bw">${CASTLE_ANIM}</span></span>`;
  let h = `<span class="vill n${l}">`;
  for (let k = 0; k < l; k++) {
    const smoke = k === l - 1 ? `<i class="smoke" style="--sd:${-((f * 7 + k * 3) % 10) * 0.37}s"><b></b><b></b><b></b></i>` : '';
    h += `<span class="hs h${k} v${(f + k * 2) % 3}">${HOUSE}${smoke}</span>`;
  }
  return h + '</span>';
}
// Landkarte des Reiches für die Brettmitte: Berge, Fluss, See, Wald, Äcker, Wege und die Burg auf dem Hügel
// Drei übereinanderliegende Bilder in derselben Reihenfolge wie vorher: darunter – Strömung – darüber.
// Nur die Strömung bewegt sich und liegt auf eigener Ebene; der Rest wird nur einmal gezeichnet.
const REALM_SVG = '<svg viewBox="0 0 200 200" preserveAspectRatio="xMidYMid slice" aria-hidden="true"';
const REALM = '<div class="realm">' + REALM_SVG + '>'
  + '<g class="acker"><path d="M18 122l28-9 9 23-28 9z"/><path d="M138 34l26 7-6 21-26-7z"/><path d="M152 148l24-5 5 20-24 5z"/></g>'
  + '<g class="furche"><path d="M24 125l25-8M27 131l25-8M30 137l25-8M141 40l22 6M139 47l22 6M137 54l22 6M155 154l22-5M157 160l22-5M158 166l22-5"/></g>'
  + '<g class="berg"><path d="M2 78 22 44l20 34z"/><path d="M26 80 48 38l22 42z"/><path d="M8 96 22 72l16 24z"/></g>'
  + '<g class="schnee"><path d="M17.3 52 22 44l4.7 8-2.4-1.2-2.3 1.6-2.3-1.6zM43.2 47.2 48 38l4.8 9.2-2.6-1.3-2.2 1.7-2.2-1.7z"/></g>'
  + '<path class="fluss" d="M210 26C176 36 166 66 138 78S92 98 98 128 58 170-10 176"/></svg>'
  + REALM_SVG + ' class="rl-flow"><path class="flow" d="M210 26C176 36 166 66 138 78S92 98 98 128 58 170-10 176"/></svg>'
  + REALM_SVG + '>'
  + '<ellipse class="see" cx="156" cy="108" rx="15" ry="8"/>'
  + '<path class="weg" d="M100 200c0-26 10-44 0-62s-30-34-42-56M100 138c22-12 50-8 72 8M58 82c20-12 56-16 80-4"/>'
  + '<g class="wald">'
  + [[78, 40], [86, 34], [92, 44], [84, 48], [100, 38], [70, 120], [62, 128], [74, 132], [130, 128], [138, 136], [124, 140], [176, 74], [184, 82], [168, 86], [30, 150], [40, 158], [24, 160]]
    .map(([x, y]) => `<circle cx="${x}" cy="${y}" r="5"/>`).join('') + '</g>'
  + '<g class="dorf"><path d="M120 92h6v-4l3-3 3 3v4h-12zM60 102h5v-3l2.5-2.5L70 99v3h-10zM150 60h5v-3l2.5-2.5L160 57v3h-10z"/></g>'
  + '<path class="huegel" d="M52 200c14-34 82-34 96 0z"/>'
  + '<path class="burgk" d="M66 196v-26h3.5v-4h3v4h2.5v-4h3v4h3.5v26zM82 196v-18h36v18zM118 196v-26h3.5v-4h3v4h2.5v-4h3v4h3.5v26zM92 178v-14h3v-4h3v4h4v-4h3v4h3v14z"/>'
  + '<g class="rose" transform="translate(178 22)"><circle r="12"/><path d="M0-11 2.6-2.6 11 0 2.6 2.6 0 11-2.6 2.6-11 0-2.6-2.6z"/><path class="n" d="M0-11 2.6-2.6H-2.6z"/></g>'
  + '</svg></div>';
const PAWN = '<svg viewBox="0 0 20 24" aria-hidden="true"><path d="M10 1.6a4.6 4.6 0 0 1 2.6 8.4c2.4 1.6 3.9 4.9 3.9 9.4H3.5c0-4.5 1.5-7.8 3.9-9.4A4.6 4.6 0 0 1 10 1.6z"/><rect x="2.2" y="19.4" width="15.6" height="3.4" rx="1.7"/></svg>';

const view = (() => {
  let tipEl, hoverF = -1;
  let ctx, root, board, turnEl, roundEl, diceEl, letterEl, dealEl, logEl, tokensEl, playersEl, actions, info, fieldsEl;
  let missEl, letterAt = -1;   // Botenbrief groß über dem Brett; letterAt = wann er aufgeht (ms), -1 = gar nicht
  const cells = [];
  let tokenEls = [], timers = [];
  let current = null, prev = null, sel = -1, fieldsOf = null;
  // 3D-Ansicht in der Feldkarte (eigene kleine WebGL-Darstellung aus scene3d.js)
  let scene3d = null, no3d = false, use3d = true, buildAnim = null, stageEl = null, stageLbl = null, stageHint = null;
  try { use3d = localStorage.getItem('handelsherren.3d') !== '0'; } catch (e) { /* egal */ }
  const can3d = () => !no3d && Boolean(window.HH3D) && window.HH3D.supported();
  let lastOwner = null, lastLevel = null, lastActive = -1;
  let plEls = [], shownCash = [], cashRun = [];
  const T = { dlg: null, partner: -1, give: new Set(), get: new Set(), mode: 'offer' };
  const O = { dlg: null, key: '' };
  const P = { dlg: null, key: '' };
  const CH = { dlg: null };

  function make(tag, cls, html) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (html !== undefined) e.innerHTML = html;
    return e;
  }
  function button(label, onClick, cls = '', disabled = false) {
    const b = make('button', `btn ${cls}`.trim());
    b.type = 'button';
    b.textContent = label;
    b.disabled = disabled;
    b.addEventListener('click', onClick);
    return b;
  }
  const at = (ms, fn) => timers.push(setTimeout(fn, ms));
  function stopAnims() {
    timers.forEach(clearTimeout);
    timers = [];
    cashRun = [];
    tokenEls.forEach(t => t.classList.remove('moving', 'fly'));
  }
  const colorOf = s => ctx.colors[s % ctx.colors.length];
  function pawn(s) {
    const e = make('span', 'pawn', PAWN);
    e.style.setProperty('--pc', colorOf(s));
    return e;
  }
  const text = t => document.createTextNode(t);

  function mount(host, c) {
    ctx = c;
    root = make('div', 'hh');
    board = make('div', 'board');
    FIELDS.forEach((F, i) => {
      const b = make('button', `cell t-${F.t} ${sideOf(i)}`);
      b.type = 'button';
      const [r, col] = cellRC(i);
      b.style.gridArea = `${r} / ${col}`;
      if (isProp(i)) b.style.setProperty('--gc', fieldColor(i));
      // feste Texte aus dem Spiel selbst, keine Eingaben
      b.innerHTML = `<i class="strip"></i><span class="ic">${F.icon || ''}</span><span class="nm">${F.hy}</span><span class="bldg"></span>`
        + (F.p ? `<span class="pr">${F.p}<small> T</small></span>` : '') + '<i class="flag"></i>';
      b.setAttribute('aria-label', F.name);
      b.addEventListener('click', () => select(i));
      // Maus über einem Feld: Gruppe hervorheben und kurze Info anzeigen
      b.addEventListener('pointerenter', e => { if (e.pointerType === 'mouse') hoverField(i); });
      b.addEventListener('pointerleave', e => { if (e.pointerType === 'mouse') hoverField(-1); });
      board.appendChild(b);
      cells.push({ b, bld: b.querySelector('.bldg') });
    });
    const mid = make('div', 'mid');
    turnEl = make('div', 'turnline');
    roundEl = make('div', 'round');
    diceEl = make('div', 'dice');
    [0, 1].forEach(() => {
      const d = make('span', 'die blank');
      for (let k = 0; k < 9; k++) d.appendChild(make('i'));
      diceEl.appendChild(d);
    });
    letterEl = make('div', 'letter');
    letterEl.hidden = true;
    dealEl = make('div', 'deal');
    dealEl.hidden = true;
    logEl = make('ol', 'log');
    const tempoEl = make('div', 'tempo');
    tempoEl.setAttribute('role', 'group');
    tempoEl.setAttribute('aria-label', 'Tempo der Animationen');
    tempoEl.appendChild(make('span', '', 'Tempo'));
    [1, 2, 3].forEach(k => {
      const b = make('button');
      b.type = 'button';
      b.dataset.t = String(k);
      b.textContent = TEMPOS[k].name;
      b.addEventListener('click', () => setTempo(k));
      tempoEl.appendChild(b);
    });
    mid.insertAdjacentHTML('afterbegin', REALM);
    mid.append(turnEl, roundEl, diceEl, letterEl, dealEl, logEl, tempoEl);
    board.appendChild(mid);
    // Botenbrief groß über dem Brett; Antippen schließt ihn
    missEl = make('div', 'missive');
    missEl.hidden = true;
    missEl.setAttribute('role', 'status');
    missEl.addEventListener('click', () => closeMissive());
    board.appendChild(missEl);
    // Würfel antippen = würfeln
    diceEl.addEventListener('click', rollByDice);
    diceEl.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); rollByDice(); } });
    // Wolkenschatten ziehen langsam über das Land
    board.appendChild(make('div', 'clouds', '<i></i><i></i>'));
    tokensEl = make('div', 'tokens');
    board.appendChild(tokensEl);
    tipEl = make('div', 'tip');
    tipEl.setAttribute('aria-hidden', 'true');
    board.appendChild(tipEl);

    const side = make('div', 'hh-side');
    playersEl = make('div', 'players');
    actions = make('div', 'hh-actions');
    info = make('div', 'hh-info');
    fieldsEl = make('div', 'hh-fields');
    side.append(playersEl, actions, info, fieldsEl);
    root.append(board, side);
    host.appendChild(root);
    buildTradeDialog(host);
    buildOfferDialog(host);
    buildPayDialog(host);
    buildChronDialog(host);
    setTempo(tempo, true);
    if ('IntersectionObserver' in window) {
      new IntersectionObserver(es => es.forEach(e => root.classList.toggle('away', !e.isIntersecting))).observe(board);
    }
  }
  function setTempo(k, quiet) {
    tempo = k;
    if (!quiet) { try { localStorage.setItem('handelsherren.tempo', String(k)); } catch (e) { /* egal */ } }
    root.style.setProperty('--spd', String(speed()));
    root.querySelectorAll('.tempo button').forEach(b => {
      b.classList.toggle('on', Number(b.dataset.t) === k);
      b.setAttribute('aria-pressed', String(Number(b.dataset.t) === k));
    });
  }

  function reset() {
    stopAnims();
    prev = null; current = null; sel = -1; fieldsOf = null; buildAnim = null;
    lastOwner = null; lastLevel = null; lastActive = -1;
    plEls = []; shownCash = [];
    if (playersEl) playersEl.innerHTML = '';
    if (actions) actions.classList.remove('wait');
    tokenEls.forEach(t => t.remove());
    tokenEls = [];
    if (T.dlg && T.dlg.open) closeTrade();
    if (O.dlg && O.dlg.open) O.dlg.close();
    O.key = '';
    if (P.dlg && P.dlg.open) P.dlg.close();
    P.key = '';
    if (CH.dlg && CH.dlg.open) CH.dlg.close();
  }

  function select(f) {
    sel = f;
    paintSel();
    renderInfo();
    if (isProp(f)) pulse(groupOf(f), fieldColor(f));
  }

  /* --- Hervorheben: Gruppen, Felder eines Spielers, kurze Info --- */
  // Alle Felder, die zusammengehören: Städte einer Farbe, alle Handelswege, beide Betriebe
  const groupOf = f => FIELDS.map((F, k) => k).filter(k => isProp(k)
    && (FIELDS[f].t === 'town' ? FIELDS[k].g === FIELDS[f].g : FIELDS[k].t === FIELDS[f].t));
  function highlight(list) {
    const set = new Set(list || []);
    board.classList.toggle('hl', set.size > 0);
    cells.forEach(({ b }, k) => b.classList.toggle('hl', set.has(k)));
  }
  function pulse(list, color) {
    if (ctx.reduced) return;
    list.forEach(k => { cells[k].b.style.setProperty('--hc', color); restart(cells[k].b, 'pulse'); });
  }
  function hoverField(f) {
    hoverF = f;
    if (f < 0 || !current) { highlight(null); tipEl.classList.remove('on'); return; }
    highlight(isProp(f) ? groupOf(f) : [f]);
    paintTip();
  }
  function paintTip() {
    const f = hoverF;
    if (f < 0 || !current) return;
    const { st, c } = current;
    const F = FIELDS[f];
    tipEl.innerHTML = '';
    tipEl.style.setProperty('--gc', isProp(f) ? fieldColor(f) : '#6b6f78');
    const h = make('b');
    h.textContent = `${F.icon ? F.icon + ' ' : ''}${F.name}`;
    const k = make('small');
    k.textContent = F.t === 'town' ? `Stadt · ${GROUPS[F.g].name}` : F.t === 'route' ? 'Handelsweg' : F.t === 'work' ? 'Betrieb' : 'Sonderfeld';
    tipEl.append(h, k);
    const line = (txt, o) => {
      const p = make('span', 'tl');
      if (o !== undefined) p.appendChild(pawn(o));
      p.appendChild(text(txt));
      tipEl.appendChild(p);
    };
    if (!isProp(f)) line(F.text || '');
    else {
      const o = st.owner[f];
      if (o === null || o < 0) line(`Frei – ${fmt(F.p)}`);
      else {
        const who = c.nameOf(o);
        line(who === 'Du' ? 'Dein Feld' : who, o);
        if (st.mort[f]) line('verpfändet – keine Miete');
        else line(F.t === 'work' ? `Miete: Augen × ${factorText(workMult(st, countType(st, o, 'work') === 2))}` : `Miete jetzt: ${fmt(rentOf(st, f))}`);
        if (F.t === 'town' && st.level[f] > 0) line(levelText(st.level[f]));
      }
    }
    // neben das Feld, zur Brettmitte hin
    const br = board.getBoundingClientRect(), cr = cells[f].b.getBoundingClientRect();
    tipEl.classList.add('on');
    const tw = tipEl.offsetWidth, th = tipEl.offsetHeight, side = sideOf(f);
    let x = cr.left + cr.width / 2 - br.left - tw / 2, y = cr.top + cr.height / 2 - br.top - th / 2;
    if (side === 'top' || f === 0 || f === 8) y = cr.bottom - br.top + 6;
    if (side === 'bottom' || f === 16 || f === 24) y = cr.top - br.top - th - 6;
    if (side === 'left') x = cr.right - br.left + 6;
    if (side === 'right') x = cr.left - br.left - tw - 6;
    tipEl.style.left = `${Math.max(4, Math.min(br.width - tw - 4, x))}px`;
    tipEl.style.top = `${Math.max(4, Math.min(br.height - th - 4, y))}px`;
  }
  // Würfeln per Tipp auf die Würfel
  const rollMove = st => ({ t: st.phase === 'order' ? 'order' : 'roll' });
  function canRoll() {
    if (!current) return false;
    const { st, c } = current;
    return c.canMove && !c.over && engine.valid(st, c.me, rollMove(st));
  }
  function rollByDice() {
    if (!canRoll() || actions.classList.contains('wait')) return;
    diceEl.classList.remove('can');
    ctx.move(rollMove(current.st));
  }

  /* --- Figuren --- */
  function place(s, f) {
    const t = tokenEls[s];
    if (!t) return;
    const [r, c] = cellRC(f);
    const [dx, dy] = (f % 8 === 0 ? CORNER_SLOTS : SLOTS)[s % SLOTS.length];
    t.style.left = trackPos(c, dx);
    t.style.top = trackPos(r, dy);
  }
  function buildTokens(st) {
    tokenEls.forEach(t => t.remove());
    tokenEls = [];
    for (let s = 0; s < st.n; s++) {
      const t = make('div', 'token', `<i class="tk-sh"></i><span class="tk">${PAWN}</span>`);
      t.style.setProperty('--pc', colorOf(s));
      tokensEl.appendChild(t);
      tokenEls.push(t);
      place(s, st.pos[s]);
    }
  }
  // Ein Sprung pro Feld; beim Ankommen staucht die Figur kurz zusammen, der Schatten bleibt am Boden
  function hop(s, ms, high, land) {
    const t = tokenEls[s];
    const tk = t && t.querySelector('.tk'), sh = t && t.querySelector('.tk-sh');
    if (!tk || !tk.animate) return;
    const up = high ? -130 : -50;
    const tilt = s % 2 ? 7 : -7;
    tk.animate(land
      ? [{ transform: 'none' }, { transform: `translateY(${up}%) rotate(${tilt}deg)`, offset: 0.4 },
        { transform: 'translateY(0) scale(1.2, .78)', offset: 0.72 }, { transform: 'translateY(-8%) scale(.95, 1.06)', offset: 0.87 }, { transform: 'none' }]
      : [{ transform: 'none' }, { transform: `translateY(${up}%) rotate(${tilt}deg)`, offset: 0.45 },
        { transform: 'translateY(0) scale(1.08, .9)', offset: 0.85 }, { transform: 'none' }],
    { duration: land ? ms * 2.2 : ms, easing: 'ease-out' });
    if (sh) sh.animate([{ transform: 'none', opacity: 1 }, { transform: 'scale(.5)', opacity: 0.35, offset: 0.42 }, { transform: 'none', opacity: 1 }],
      { duration: land ? ms * 2.2 : ms, easing: 'ease-out' });
  }
  function trail(f, s) {
    const b = cells[f] && cells[f].b;
    if (!b) return;
    b.style.setProperty('--tc', colorOf(s));
    restart(b, 'trail');
  }
  // Ring in Spielerfarbe, wo eine Figur landet
  function ripple(s, f, delay) {
    at(delay, () => {
      const [r, c] = cellRC(f);
      const e = make('span', 'ripple');
      e.style.left = trackPos(c, 0);
      e.style.top = trackPos(r, 0);
      e.style.setProperty('--pc', colorOf(s));
      tokensEl.appendChild(e);
      setTimeout(() => e.remove(), 900 * speed());
    });
  }
  function floatText(f, label, plus, delay) {
    at(delay, () => {
      const [r, c] = cellRC(f);
      const e = make('span', `float ${plus ? 'plus' : 'minus'}`);
      e.append(make('i', 'coin'), text(label));
      e.style.left = trackPos(c, 0);
      e.style.top = trackPos(r, 0);
      tokensEl.appendChild(e);
      setTimeout(() => e.remove(), 1700 * speed());
    });
  }
  // Züge der letzten Aktion Feld für Feld nachziehen; gibt zurück, wann alles angekommen ist
  function animate(old, st, start) {
    tokensEl.querySelectorAll('.float, .ripple').forEach(e => e.remove());
    const evs = st.ev || [];
    const smooth = Boolean(old) && !ctx.reduced;
    const movers = new Set(evs.filter(e => e.k === 'move' || e.k === 'jail').map(e => e.s));
    for (let s = 0; s < st.n; s++) if (!movers.has(s) || !smooth) place(s, st.pos[s]);
    let t = smooth ? start : 0;
    const f1 = speed(), step = Math.round(STEP_MS * f1);
    if (smooth) {
      evs.forEach(e => {
        const tok = tokenEls[e.s];
        if (e.k === 'jail') {
          // in hohem Bogen in den Kerker
          at(t, () => { if (tok) tok.classList.add('fly'); place(e.s, 8); hop(e.s, 260 * f1, true, true); });
          at(t + 620 * f1, () => tok && tok.classList.remove('fly'));
          ripple(e.s, 8, t + 520 * f1);
          t += 700 * f1;
          return;
        }
        // Botenbrief: Die Figur bleibt stehen, bis er gelesen ist, und zieht erst dann weiter
        if (e.k === 'card') { letterAt = t; t += cardReadMs(e.c); return; }
        if (e.k !== 'move') return;
        const dir = e.steps < 0 ? -1 : 1;
        const n = Math.abs(e.steps);
        let f = e.from;
        at(t, () => tok && tok.classList.add('moving'));
        for (let k = 0; k < n; k++) {
          f = (f + dir + N_FIELDS) % N_FIELDS;
          const ff = f, last = k === n - 1;
          at(t, () => { place(e.s, ff); hop(e.s, step, false, last); trail(ff, e.s); });
          t += step;
        }
        ripple(e.s, e.to, t);
        t += 180 * f1;
        at(t + 120 * f1, () => tok && tok.classList.remove('moving'));
      });
      at(t, () => { for (let s = 0; s < st.n; s++) place(s, st.pos[s]); });
    }
    // Geldbewegungen kurz am Feld zeigen
    const pos = old ? old.pos.slice() : st.pos.slice();
    evs.forEach(e => {
      if (e.k === 'move') pos[e.s] = e.to;
      if (e.k === 'jail') pos[e.s] = 8;
      if (e.k === 'start') floatText(pos[e.s], `+${e.amt}`, true, t);
      if (e.k === 'rent' || e.k === 'tax' || e.k === 'pay' || e.k === 'jailpay') floatText(pos[e.s], `−${e.amt}`, false, t);
      if ((e.k === 'rent' || e.k === 'pay') && e.to >= 0) floatText(pos[e.to], `+${e.amt}`, true, t + Math.round(280 * speed()));
      if (e.k === 'buy') floatText(e.f, `−${e.amt}`, false, t);
    });
    return t;
  }

  /* --- Würfel --- */
  function showDice(vals) {
    [...diceEl.children].forEach((d, k) => {
      const v = vals[k];
      d.classList.toggle('blank', !v);
      [...d.children].forEach((p, i) => p.classList.toggle('on', Boolean(v) && PIPS[v].includes(i)));
    });
  }
  // Beim Wurf kullern die Würfel kurz mit wechselnden Augen (nur Anzeige),
  // dann liegt das echte Ergebnis aus der Spiellogik da
  function paintDice(st, roll) {
    const pasch = Boolean(st.dice[0]) && st.dice[0] === st.dice[1];
    if (!roll || ctx.reduced) {
      showDice(st.dice);
      diceEl.classList.remove('roll');
      diceEl.classList.toggle('pasch', pasch && roll);
      return 0;
    }
    diceEl.classList.remove('roll', 'settle', 'pasch');
    flush(diceEl);
    diceEl.classList.add('roll');
    const face = () => 1 + Math.floor(Math.random() * 6);
    const rollMs = Math.round(ROLL_MS * speed());
    for (let k = 0; k < rollMs - 60; k += 70 + k / 12) at(k, () => showDice([face(), face()]));
    at(rollMs, () => {
      showDice(st.dice);
      diceEl.classList.remove('roll');
      flush(diceEl);
      diceEl.classList.add('settle');
      diceEl.classList.toggle('pasch', pasch);
    });
    return rollMs;
  }

  /* --- Felder auf dem Brett --- */
  // Animation von vorn starten. Das Abfragen des Stils reicht dafür;
  // anders als offsetWidth zwingt es den Browser nicht, die ganze Seite neu auszumessen
  const flush = el => void getComputedStyle(el).animationName;
  function restart(el, cls) {
    el.classList.remove(cls);
    flush(el);
    el.classList.add(cls);
  }
  function paintCells(st, c, changed) {
    const fresh = changed && lastOwner && !ctx.reduced;
    FIELDS.forEach((F, f) => {
      const { b, bld } = cells[f];
      const o = st.owner[f];
      const ownedNow = o !== null && o >= 0;
      b.classList.toggle('owned', ownedNow);
      b.classList.toggle('mort', ownedNow && st.mort[f]);
      if (ownedNow && b.dataset.oc !== String(o)) { b.dataset.oc = String(o); b.style.setProperty('--oc', colorOf(o)); }
      // neuer Besitzer: Fähnchen wird gesteckt, Feld leuchtet in seiner Farbe auf
      if (fresh && ownedNow && lastOwner[f] !== o) restart(b, 'claim');
      const label = ownedNow ? `${F.name} – ${c.nameOf(o) === 'Du' ? 'dein Feld' : c.nameOf(o)}` : F.name;
      if (b.getAttribute('aria-label') !== label) b.setAttribute('aria-label', label);
      const l = st.level[f];
      const want = l >= MAX_LEVEL ? 'B' : String(l);
      if (bld.dataset.l !== want) {
        bld.dataset.l = want;
        bld.innerHTML = villageHtml(l, f);
        b.classList.toggle('built', l > 0);
        // neues Haus bzw. die Burg wächst aus dem Boden, Staub wirbelt auf
        if (fresh && l > lastLevel[f]) {
          const v = bld.firstElementChild;
          const neu = l >= MAX_LEVEL ? v.querySelector('.bw') : v.querySelector(`.h${l - 1}`);
          if (neu) neu.classList.add('build');
          const dust = make('i', 'dust', '<b></b><b></b><b></b><b></b>');
          v.appendChild(dust);
          setTimeout(() => dust.remove(), 1400 * speed());
          restart(b, 'buildfx');
        }
      }
    });
    lastOwner = st.owner.slice();
    lastLevel = st.level.slice();
    paintSel();
  }
  function paintSel() {
    cells.forEach(({ b }, f) => b.classList.toggle('sel', f === sel));
    if (fieldsEl) fieldsEl.querySelectorAll('.fcard').forEach(e => e.classList.toggle('sel', Number(e.dataset.f) === sel));
  }

  /* --- Karten für Felder und Taler (Handel, eigene Felder) --- */
  function fieldCard(st, f, opts = {}) {
    const F = FIELDS[f];
    const el = make(opts.tag || 'span', 'fcard');
    if (opts.tag === 'button') el.type = 'button';
    el.dataset.f = String(f);
    el.style.setProperty('--gc', fieldColor(f));
    const top = make('span', 'fc-top');
    const nm = make('b');
    nm.textContent = F.name;
    top.appendChild(nm);
    const l = st.level[f];
    if (F.t === 'town' && l > 0) {
      const bl = make('span', 'fc-bld', buildingsHtml(l));
      bl.title = levelText(l);
      top.appendChild(bl);
    }
    let kind = F.t === 'town' ? GROUPS[F.g].name : F.t === 'route' ? 'Handelsweg' : 'Betrieb';
    if (opts.owner !== undefined) {
      const all = F.t === 'town' ? GROUP_FIELDS[F.g].length : FIELDS.filter(x => x.t === F.t).length;
      const have = F.t === 'town' ? GROUP_FIELDS[F.g].filter(x => st.owner[x] === opts.owner).length : countType(st, opts.owner, F.t);
      kind += ` ${have}/${all}`;
    }
    const sub = make('small', 'fc-sub');
    const k = make('span');
    k.textContent = kind;
    const val = make('span', 'fc-val');
    val.textContent = st.mort[f] ? 'verpfändet' : fmt(F.p);
    sub.append(k, val);
    el.append(make('i', 'fc-band'), top, sub);
    el.classList.toggle('mort', Boolean(st.mort[f]));
    return el;
  }
  function cashCard(amt) {
    const el = make('span', 'fcard cash');
    const b = make('b');
    b.textContent = fmt(amt);
    el.append(make('i', 'coin'), b);
    return el;
  }
  // Beide Seiten eines Handels nebeneinander: wer gibt welche Felder und Taler
  function tradeCols(st, Tr, c, mini) {
    const wrap = make('div', `tcols${mini ? ' mini' : ''}`);
    const side = (seat, fields, cash) => {
      const sec = make('section');
      const h = make('h4');
      h.append(pawn(seat), text(V(c.nameOf(seat), 'gibst', 'gibt')));
      const list = make('div', 'tc-list');
      fields.forEach(f => list.appendChild(fieldCard(st, f)));
      if (cash > 0) list.appendChild(cashCard(cash));
      if (!fields.length && !(cash > 0)) {
        const e = make('span', 'tc-none');
        e.textContent = 'nichts';
        list.appendChild(e);
      }
      sec.append(h, list);
      return sec;
    };
    wrap.append(side(Tr.from, Tr.give, Tr.gc), make('span', 'tc-swap', '⇄'), side(Tr.to, Tr.get, Tr.wc));
    return wrap;
  }

  /* --- Botenbrief groß über dem Brett --- */
  // Was der Brief bewirkt, als kurzer Hinweis unter dem Text
  function cardFx(st, card) {
    const C = CARDS[card.c], evs = st.ev || [];
    if (C.get) return [`+${fmt(C.get)}`, 'plus'];
    if (C.pay) return [`−${fmt(C.pay)}`, 'minus'];
    if (C.collect) return [`+${fmt(C.collect)} von jedem`, 'plus'];
    if (C.payAll) return [`−${fmt(C.payAll)} an jeden`, 'minus'];
    if (C.repair || C.perField) {
      const o = evs.find(e => e.k === 'owe' && e.c === card.c && e.s === card.s);
      return o ? [`−${fmt(o.amt)}`, 'minus'] : ['nichts zu zahlen', ''];
    }
    if (C.to !== undefined || C.next) {
      const mv = evs.slice(evs.indexOf(card) + 1).find(e => e.k === 'move' && e.s === card.s);
      return [`→ ${FIELDS[mv ? mv.to : C.to !== undefined ? C.to : st.pos[card.s]].name}`, ''];
    }
    if (C.back) return [`${C.back} Felder zurück`, ''];
    if (C.jail) return ['ab in den Kerker', 'minus'];
    if (C.free) return ['Freibrief erhalten', 'plus'];
    if (C.skip) return ['einmal aussetzen', 'minus'];
    return ['', ''];
  }
  function paintMissive(st, c, card) {
    missEl.hidden = true;
    missEl.classList.remove('show', 'away');
    if (!card || letterAt < 0) return;
    missEl.innerHTML = '';
    const paper = make('div', 'ms-paper');
    const kick = make('small', 'ms-kick');
    kick.textContent = 'Botenbrief';
    const to = make('b', 'ms-to');
    const nm = c.nameOf(card.s);
    to.append(pawn(card.s), text(nm === 'Du' ? 'für dich' : `für ${nm}`));
    const p = make('p', 'ms-text');
    p.textContent = CARDS[card.c].text;
    paper.append(make('i', 'ms-seal'), kick, to, p);
    const [fx, cls] = cardFx(st, card);
    if (fx) {
      const b = make('span', `ms-fx ${cls}`.trim());
      b.textContent = fx;
      paper.appendChild(b);
    }
    const tap = make('small', 'ms-tap');
    tap.textContent = 'Antippen zum Schließen';
    paper.appendChild(tap);
    missEl.appendChild(paper);
    at(letterAt, () => { missEl.hidden = false; if (!ctx.reduced) restart(missEl, 'show'); });
    at(letterAt + cardReadMs(card.c), () => closeMissive());
  }
  function closeMissive() {
    if (missEl.hidden || missEl.classList.contains('away')) return;
    if (ctx.reduced) { missEl.hidden = true; return; }
    missEl.classList.add('away');
    setTimeout(() => {
      if (!missEl.classList.contains('away')) return;   // inzwischen kam ein neuer Brief
      missEl.hidden = true;
      missEl.classList.remove('away');
    }, 320);
  }

  /* --- Mitte: wer ist dran, Runde, Würfel, Brief, Handel, Verlauf --- */
  function paintMid(st, c, changed, delay) {
    const over = c.over || st.phase === 'over';
    const active = over ? -2 : turnOwner(st);
    turnEl.innerHTML = '';
    if (over) turnEl.textContent = 'Spiel vorbei';
    else {
      const who = c.nameOf(active);
      if (st.phase === 'order') turnEl.append(pawn(active), text(who === 'Du' ? 'Du würfelst um den Anfang' : `${who} würfelt um den Anfang`));
      else turnEl.append(pawn(active), text(who === 'Du' ? 'Du bist am Zug' : `${who} ist am Zug`));
    }
    if (active !== lastActive && lastActive !== -1 && !ctx.reduced) {
      turnEl.style.animationDelay = `${delay}ms`;
      restart(turnEl, 'swap');
    }
    lastActive = active;
    const fac = rentFactor(st);
    roundEl.textContent = st.limit ? `Runde ${Math.min(st.round, st.limit)} von ${st.limit}`
      : `Runde ${st.round}` + (fac > 1 ? ` · Mieten ×${factorText(fac)}` : st.round >= INFL_FROM - 5 ? ` · Teuerung ab Runde ${INFL_FROM}` : '');
    roundEl.classList.toggle('teuer', fac > 1);
    if (st.phase === 'order') roundEl.textContent = 'Wer fängt an?';

    const card = (st.ev || []).find(e => e.k === 'card');
    letterEl.hidden = !card;
    if (card) {
      letterEl.innerHTML = '';
      const h = make('b');
      h.textContent = `Botenbrief für ${c.nameOf(card.s) === 'Du' ? 'dich' : c.nameOf(card.s)}`;
      const p = make('span');
      p.textContent = CARDS[card.c].text;
      letterEl.append(h, p);
      // der Brief entfaltet sich, sobald die Figur angekommen ist
      if (changed && !ctx.reduced) { letterEl.style.animationDelay = `${delay}ms`; restart(letterEl, 'show'); }
    }
    if (changed) paintMissive(st, c, card);
    const deal = (st.ev || []).find(e => e.k === 'accept');
    const ordEv = (st.ev || []).find(e => e.k === 'order');
    dealEl.hidden = !deal && !ordEv;
    if (ordEv) {
      // Reihenfolge steht fest: kurz in der Mitte zeigen, sobald die Würfel liegen
      dealEl.innerHTML = '';
      const h = make('b');
      h.textContent = 'So wird gespielt';
      const ol = make('ol', 'ord-list');
      ordEv.order.forEach(x => {
        const li = make('li');
        li.append(pawn(x), text(c.nameOf(x)), make('span', 'ord-v', String(st.ord.k[x].join(' · '))));
        ol.appendChild(li);
      });
      dealEl.append(h, ol);
      if (changed && !ctx.reduced) { dealEl.style.animationDelay = `${delay}ms`; restart(dealEl, 'show'); }
    } else if (deal) {
      dealEl.innerHTML = '';
      const h = make('b');
      h.textContent = 'Handel abgeschlossen';
      dealEl.append(h, tradeCols(st, deal.T, c, true));
      if (changed && !ctx.reduced) restart(dealEl, 'show');
    }

    logEl.innerHTML = '';
    logEl.classList.toggle('final', over);
    root.classList.toggle('done', over);
    if (over) {
      // Endstand: Vermögen aller Spieler, Pleite ganz unten
      const order = Array.from({ length: st.n }, (_, s) => s)
        .sort((a, b) => (st.out[a] - st.out[b]) || worth(st, b) - worth(st, a));
      const h = make('li', 'head');
      h.textContent = 'Endstand – Vermögen';
      logEl.appendChild(h);
      order.forEach(s => {
        const li = make('li');
        const nm = make('span');
        nm.textContent = c.nameOf(s);
        const val = make('b');
        val.textContent = st.out[s] ? 'pleite' : fmt(worth(st, s));
        li.append(pawn(s), nm, val);
        logEl.appendChild(li);
      });
      return;
    }
    st.hist.slice(-6).reverse().forEach(evs => {
      const line = describeEvents(evs, c.nameOf);
      if (!line) return;
      const li = make('li');
      // neueste Zeile gleitet herein, wenn die Figur steht
      if (changed && !logEl.children.length && evs === st.hist[st.hist.length - 1] && !ctx.reduced) {
        li.className = 'new';
        li.style.animationDelay = `${delay}ms`;
      }
      const s = evs.find(e => e.s !== undefined);
      if (s) {
        const dot = make('i');
        dot.style.setProperty('--pc', colorOf(s.s));
        li.appendChild(dot);
      }
      li.appendChild(text(line));
      logEl.appendChild(li);
    });
  }

  /* --- Spielerleiste: Farbe, Name, Bargeld, Lage --- */
  function buildPlayers(st) {
    playersEl.innerHTML = '';
    plEls = [];
    shownCash = [];
    for (let s = 0; s < st.n; s++) {
      const b = make('button', 'pl');
      b.type = 'button';
      b.style.setProperty('--pc', colorOf(s));
      const nm = make('b', 'pl-name');
      const cash = make('span', 'pl-cash');
      const sub = make('small', 'pl-sub');
      const line = make('span', 'pl-line');
      line.append(cash, sub);
      b.append(pawn(s), nm, line);
      b.addEventListener('pointerenter', e => { if (e.pointerType === 'mouse' && current) highlight(owned(current.st, s)); });
      b.addEventListener('pointerleave', e => { if (e.pointerType === 'mouse') highlight(null); });
      b.addEventListener('click', () => {
        if (!current) return;
        pulse(owned(current.st, s), colorOf(s));
        fieldsOf = s === current.c.me ? null : s;
        renderPlayers(current.st, current.c, 0);
        renderFields(current.st, current.c);
      });
      playersEl.appendChild(b);
      plEls.push({ b, nm, cash, sub });
    }
  }
  // Bargeld zählt sichtbar auf den neuen Betrag, sobald die Figur angekommen ist
  function countCash(s, to, delay) {
    const P = plEls[s];
    const from = shownCash[s];
    if (typeof from !== 'number' || from === to || ctx.reduced) {
      cashRun[s] = null;
      shownCash[s] = to;
      P.cash.textContent = fmt(to);
      return;
    }
    if (cashRun[s] && cashRun[s].to === to) return;
    const run = { to };
    cashRun[s] = run;
    P.cash.textContent = fmt(from);
    at(delay, () => {
      if (cashRun[s] !== run) return;
      restart(P.b, to > from ? 'gain' : 'loss');
      P.b.classList.remove(to > from ? 'loss' : 'gain');
      const t0 = performance.now();
      const step = now => {
        if (cashRun[s] !== run) return;
        const k = Math.min(1, (now - t0) / (700 * speed()));
        const v = Math.round(from + (to - from) * (1 - (1 - k) ** 3));
        shownCash[s] = v;
        P.cash.textContent = fmt(v);
        if (k < 1) requestAnimationFrame(step);
        else { shownCash[s] = to; cashRun[s] = null; }
      };
      requestAnimationFrame(step);
    });
    // falls der Browser die Seite gerade nicht zeichnet (Hintergrund): Endwert trotzdem setzen
    at(delay + 900 * speed(), () => {
      if (cashRun[s] !== run) return;
      cashRun[s] = null;
      shownCash[s] = to;
      P.cash.textContent = fmt(to);
    });
  }
  function renderPlayers(st, c, delay) {
    if (plEls.length !== st.n) buildPlayers(st);
    // in der ausgewürfelten Reihenfolge anzeigen
    const ord = seatOrder(st);
    if (ord.some((x, i) => playersEl.children[i] !== plEls[x].b)) ord.forEach(x => playersEl.appendChild(plEls[x].b));
    const over = c.over || st.phase === 'over';
    const active = turnOwner(st);
    const viewing = fieldsOf === null ? c.me : fieldsOf;
    for (let s = 0; s < st.n; s++) {
      const P = plEls[s];
      P.b.classList.toggle('active', !over && s === active);
      P.b.classList.toggle('out', Boolean(st.out[s]));
      P.b.classList.toggle('viewing', s === viewing);
      P.b.setAttribute('aria-pressed', String(s === viewing));
      const name = c.nameOf(s);
      P.nm.textContent = name;
      P.b.title = `${name === 'Du' ? 'Deine' : `${name}s`} Felder anzeigen`;
      if (st.out[s]) { cashRun[s] = null; shownCash[s] = null; P.cash.textContent = 'pleite'; }
      else countCash(s, over ? worth(st, s) : st.cash[s], delay);
      const tags = [];
      if (!st.out[s]) {
        const n = owned(st, s).length;
        tags.push(over ? 'Vermögen' : n === 1 ? '1 Feld' : `${n} Felder`);
      }
      if (!over && s === active) tags.push(st.phase === 'order' ? 'würfelt' : 'am Zug');
      if (st.phase === 'trade' && st.trade.to === s) tags.push('prüft Angebot');
      if (!over && st.phase === 'pay' && st.turn === s) tags.push('muss zahlen');
      if (st.jail[s] >= 0) tags.push('im Kerker');
      if (st.skip[s]) tags.push('setzt aus');
      if (st.free[s] > 0) tags.push('Freibrief');
      P.sub.textContent = tags.join(' · ');
    }
  }

  /* --- Knöpfe --- */
  function note(label, seat) {
    const p = make('p', 'note');
    if (seat !== undefined) p.appendChild(pawn(seat));
    p.appendChild(text(label));
    actions.appendChild(p);
  }
  function renderActions(st, c) {
    actions.innerHTML = '';
    if (c.over || st.phase === 'over') {
      // Großer Knopf mit kleiner Vermögenskurve – antippen öffnet die Chronik
      if (!st.stats) return;
      const b = make('button', 'ch-open');
      b.type = 'button';
      b.innerHTML = (st.stats.wh.length > 1 ? chartSvg(st, false).svg : '')
        + '<span class="ch-open-t"><b>Chronik ansehen</b><small>Vermögenskurve und Rekorde der Partie</small></span><span class="ch-open-go">›</span>';
      b.addEventListener('click', () => openChron());
      actions.appendChild(b);
      return;
    }
    const s = st.turn;
    if (st.phase === 'order') {
      renderOrder(st, c);
      return;
    }
    if (st.phase === 'pay' && st.due && st.due.length) {
      const d = st.due[0];
      const box = make('div', 'offer-box pay-box');
      const h = make('b', 'ob-head');
      h.append(pawn(d.s), text(oweText(d, c.nameOf) + '.'));
      const why = make('small', 'pb-why');
      why.textContent = debtWhy(st, d);
      box.append(h, why);
      actions.appendChild(box);
      if (c.canMove && s === c.me) {
        const short = st.cash[s] < d.amt, broke = maxCash(st, s) < d.amt;
        if (!broke) actions.append(button(`Zahlen · ${fmt(d.amt)}`, () => ctx.move({ t: 'pay' }), 'primary', short));
        if (short) actions.append(button(broke ? 'Pleite erklären' : 'Automatisch', () => ctx.move({ t: 'auto' }), broke ? 'primary' : ''));
        actions.append(button('Zahlfenster', () => showPay(true)));
      } else note(`Warte, bis ${c.nameOf(d.s)} zahlt …`, d.s);
      return;
    }
    if (st.phase === 'trade') {
      // Angebot für alle sichtbar, Knöpfe nur für den, der entscheidet
      const Tr = st.trade;
      const box = make('div', 'offer-box');
      const h = make('b', 'ob-head');
      h.textContent = Tr.round && Tr.to === c.me ? `${c.nameOf(Tr.from)} macht dir einen Gegenvorschlag:`
        : Tr.round ? `Gegenvorschlag von ${c.nameOf(Tr.from)} an ${c.nameOf(Tr.to)}:`
        : Tr.to === c.me ? `${c.nameOf(Tr.from)} bietet dir einen Handel an:`
        : Tr.from === c.me ? `Dein Angebot an ${c.nameOf(Tr.to)}:`
          : `${c.nameOf(Tr.from)} bietet ${c.nameOf(Tr.to)} einen Handel an:`;
      box.append(h, tradeCols(st, Tr, c, false));
      actions.appendChild(box);
      if (c.canMove) {
        const ok = engine.valid(st, s, { t: 'accept' });
        actions.append(button('Annehmen', () => ctx.move({ t: 'accept' }), 'primary', !ok));
        if ((Tr.round || 0) < MAX_COUNTER) actions.append(button('Gegenvorschlag', () => openCounter()));
        actions.append(button('Ablehnen', () => ctx.move({ t: 'decline' })));
        if (!ok) note('Annehmen geht nicht – das Angebot passt nicht mehr zum Stand.');
      } else {
        note(Tr.from === c.me ? `Warte auf die Antwort von ${c.nameOf(Tr.to)} …` : `${c.nameOf(Tr.to)} prüft das Angebot …`, Tr.to);
      }
      return;
    }
    if (!c.canMove) { note(`${c.nameOf(s)} ist am Zug …`, s); return; }
    const canTrade = st.offers < 3 && aliveSeats(st).length > 1 && FIELDS.some((_, f) => tradeable(st, f));
    if (st.phase === 'roll') {
      if (st.jail[s] >= 0) {
        actions.append(button('Würfeln (Pasch?)', () => ctx.move({ t: 'roll' }), 'primary'),
          button(`Freikaufen · ${BAIL} T`, () => ctx.move({ t: 'bail' }), '', st.cash[s] < BAIL));
        if (st.free[s] > 0) actions.append(button('Freibrief nutzen', () => ctx.move({ t: 'card' })));
      } else {
        actions.append(button(st.dbl > 0 ? 'Nochmal würfeln' : 'Würfeln', () => ctx.move({ t: 'roll' }), 'primary'));
      }
      if (canTrade) actions.append(button('Handeln', () => openTrade()));
    } else if (st.phase === 'buy') {
      const F = FIELDS[st.pos[s]];
      actions.append(button(`Kaufen · ${fmt(F.p)}`, () => ctx.move({ t: 'buy' }), 'primary', st.cash[s] < F.p),
        button('Nicht kaufen', () => ctx.move({ t: 'pass' })));
      if (st.cash[s] < F.p) note('Zu wenig Bargeld – tippe eines deiner Felder an, um es zu verpfänden, oder lass es.');
    } else if (st.phase === 'act') {
      actions.append(button('Zug beenden', () => ctx.move({ t: 'end' }), 'primary'));
      if (canTrade) actions.append(button('Handeln', () => openTrade()));
    }
  }

  // Auswürfeln, wer anfängt: alle Würfe, wer noch dran ist, und der Knopf
  function renderOrder(st, c) {
    const O = st.ord, box = make('div', 'offer-box ord-box');
    const h = make('b', 'ob-head');
    h.textContent = 'Wer fängt an?';
    const p = make('small', 'pb-why');
    p.textContent = O.q.some(x => O.k[x].length > 0)
      ? `Gleichstand – ${andList(O.q.map(x => c.nameOf(x)))} würfeln noch einmal.`
      : 'Alle würfeln einmal. Die höchste Augenzahl beginnt, dann geht es nach Augenzahl weiter.';
    box.append(h, p);
    const ul = make('ul', 'ord-rows');
    const last = (st.ev || []).find(e => e.k === 'oroll');
    for (let x = 0; x < st.n; x++) {
      const li = make('li', x === st.turn ? 'now' : '');
      const v = make('b', 'ord-v');
      v.textContent = O.k[x].length ? O.k[x].join(' · ') : x === st.turn ? 'würfelt …' : '–';
      // der neue Wurf erscheint erst, wenn die Würfel liegen
      if (last && last.s === x && !ctx.reduced) { v.classList.add('fresh'); v.style.animationDelay = `${Math.round(ROLL_MS * speed())}ms`; }
      li.append(pawn(x), text(c.nameOf(x)), v);
      ul.appendChild(li);
    }
    box.appendChild(ul);
    actions.appendChild(box);
    if (c.canMove && st.turn === c.me) actions.append(button('Würfeln', () => ctx.move({ t: 'order' }), 'primary'));
    else note(`Warte, bis ${c.nameOf(st.turn)} gewürfelt hat …`, st.turn);
  }

  /* --- Feld-Details mit Verwalten --- */
  function renderInfo() {
    if (!current) return;
    const { st, c } = current;
    const f = sel >= 0 ? sel : st.pos[turnOwner(st)];
    const F = FIELDS[f];
    info.innerHTML = '';
    info.style.setProperty('--gc', isProp(f) ? fieldColor(f) : 'var(--surface-2)');
    const head = make('div', 'fi-head');
    const tt = make('div');
    const h = make('h3');
    h.textContent = `${F.icon ? F.icon + ' ' : ''}${F.name}`;
    const sub = make('small');
    sub.textContent = F.t === 'town' ? `Stadt · ${GROUPS[F.g].name} (${GROUP_FIELDS[F.g].length} Städte)` : F.t === 'route' ? 'Handelsweg' : F.t === 'work' ? 'Betrieb' : 'Sonderfeld';
    tt.append(h, sub);
    head.appendChild(tt);
    if (F.p) {
      const pr = make('span', 'fi-price');
      pr.textContent = fmt(F.p);
      head.appendChild(pr);
    }
    if (can3d()) {
      const tg = make('button', 'fi-3d', '3D');
      tg.type = 'button';
      tg.setAttribute('aria-pressed', String(use3d));
      tg.title = use3d ? '3D-Ansicht ausblenden' : '3D-Ansicht zeigen';
      tg.addEventListener('click', () => {
        use3d = !use3d;
        try { localStorage.setItem('handelsherren.3d', use3d ? '1' : '0'); } catch (e) { /* egal */ }
        renderInfo();
      });
      head.appendChild(tg);
    }
    info.appendChild(head);
    if (use3d && can3d()) show3d(st, f);

    if (!isProp(f)) {
      const p = make('p', 'fi-text');
      p.textContent = F.text || '';
      info.appendChild(p);
      return;
    }
    const o = st.owner[f];
    const own = make('div', 'fi-owner');
    if (o < 0) own.textContent = `Frei – zu kaufen für ${fmt(F.p)}`;
    else {
      const parts = [c.nameOf(o) === 'Du' ? 'Gehört dir' : `Gehört ${c.nameOf(o)}`];
      if (F.t === 'town' && st.level[f] > 0) parts.push(levelText(st.level[f]));
      if (st.mort[f]) parts.push('verpfändet – keine Miete');
      own.append(pawn(o), text(parts.join(' · ')));
      own.style.setProperty('--pc', colorOf(o));
      own.classList.add('has');
    }
    info.appendChild(own);

    // Mieten
    const rent = make('div', 'rent');
    const cellR = (label, val, now) => {
      const sp = make('span', now ? 'now' : '');
      const b = make('b');
      b.textContent = String(val);
      sp.append(text(label), b);
      rent.appendChild(sp);
    };
    if (F.t === 'town') {
      const full = o >= 0 && groupComplete(st, o, F.g);
      const l = st.level[f];
      ['einzeln', 'Gruppe', '1 Haus', '2 H.', '3 H.', 'Burg'].forEach((label, k) => {
        const now = o >= 0 && !st.mort[f] && (l > 0 ? k === l + 1 : k === (full ? 1 : 0));
        cellR(label, Math.round(F.r * RENT_MULT[k] * rentFactor(st)), now);
      });
      rent.classList.add('six');
    } else if (F.t === 'route') {
      const n = o >= 0 ? countType(st, o, 'route') : 0;
      [1, 2, 3, 4].forEach(k => cellR(k === 1 ? '1 Weg' : `${k} Wege`, Math.round(25 * 2 ** (k - 1) * rentFactor(st)), !st.mort[f] && n === k));
      rent.classList.add('four');
    } else {
      const n = o >= 0 ? countType(st, o, 'work') : 0;
      cellR('1 Betrieb', `Augen × ${factorText(workMult(st, false))}`, !st.mort[f] && n === 1);
      cellR('beide', `Augen × ${factorText(workMult(st, true))}`, !st.mort[f] && n === 2);
      rent.classList.add('two');
    }
    info.appendChild(rent);
    if (rentFactor(st) > 1) {
      const p = make('p', 'fi-text teuer');
      p.textContent = `Teuerung: Alle Mieten sind auf das ${factorText(rentFactor(st))}-Fache gestiegen.`;
      info.appendChild(p);
    }
    if (F.t === 'town') {
      const p = make('p', 'fi-text');
      p.textContent = `Haus oder Burg: je ${fmt(houseCost(f))} · Pfandwert ${fmt(mortValue(f))}`;
      info.appendChild(p);
    }

    // Verwalten (eigene Felder, eigener Zug)
    const s = st.turn;
    const manage = c.canMove && s === c.me && ['roll', 'act', 'buy'].includes(st.phase);
    const paying = c.canMove && s === c.me && st.phase === 'pay';
    const btns = make('div', 'fi-btns');
    if (paying && o === s) {
      if (canSell(st, s, f)) btns.append(button(`Abreißen · +${fmt(houseCost(f) / 2)}`, () => ctx.move({ t: 'sell', f })));
      if (canMort(st, s, f)) btns.append(button(`Verpfänden · +${fmt(mortValue(f))}`, () => ctx.move({ t: 'mort', f })));
    } else if (manage && o === s) {
      if (canBuild(st, s, f)) btns.append(button(`${st.level[f] === MAX_LEVEL - 1 ? 'Burg bauen' : 'Haus bauen'} · ${fmt(houseCost(f))}`, () => ctx.move({ t: 'build', f }), 'primary'));
      if (canSell(st, s, f)) btns.append(button(`Abreißen · +${fmt(houseCost(f) / 2)}`, () => ctx.move({ t: 'sell', f })));
      if (canMort(st, s, f)) btns.append(button(`Verpfänden · +${fmt(mortValue(f))}`, () => ctx.move({ t: 'mort', f })));
      if (st.mort[f]) btns.append(button(`Einlösen · ${fmt(unmortCost(f))}`, () => ctx.move({ t: 'unmort', f }), '', !canUnmort(st, s, f)));
      if (F.t === 'town' && !groupComplete(st, s, F.g)) {
        const p = make('p', 'fi-text');
        p.textContent = 'Bauen kannst du, sobald dir alle Städte dieser Gruppe gehören.';
        info.appendChild(p);
      } else if (F.t === 'town' && !canBuild(st, s, f) && st.level[f] < MAX_LEVEL && !st.mort[f]) {
        const p = make('p', 'fi-text');
        p.textContent = GROUP_FIELDS[F.g].some(x => st.mort[x]) ? 'Löse erst alle Städte der Gruppe ein.'
          : st.cash[s] < houseCost(f) ? 'Zu wenig Bargeld zum Bauen.' : 'Gebaut wird gleichmäßig – erst die anderen Städte der Gruppe.';
        info.appendChild(p);
      }
    } else if (manage && o >= 0 && o !== s && !st.out[o] && st.phase !== 'buy' && st.offers < 3 && tradeable(st, f)) {
      btns.append(button('Um dieses Feld handeln', () => openTrade(o, f)));
    }
    if (btns.children.length) info.appendChild(btns);
  }

  /* --- 3D-Ansicht: Bauplatz der Stadt, Häuser und Burg entstehen Stück für Stück --- */
  function stage() {
    if (scene3d) return true;
    try {
      scene3d = window.HH3D.create({
        reduced: ctx.reduced,
        onLost: () => { scene3d = null; stageEl = null; no3d = true; renderInfo(); },
        onDrag: () => { if (stageHint) stageHint.hidden = true; },
      });
    } catch (e) { scene3d = null; }
    if (!scene3d) { no3d = true; return false; }
    stageEl = make('div', 'fi-stage');
    stageLbl = make('span', 'fi-lvl');
    stageHint = make('span', 'fi-hint', 'Ziehen zum Drehen');
    stageEl.append(scene3d.canvas, stageLbl, stageHint);
    scene3d.canvas.setAttribute('role', 'img');
    return true;
  }
  function show3d(st, f) {
    if (!stage()) return;
    const F = FIELDS[f], prop = isProp(f), o = prop ? st.owner[f] : -1, l = st.level[f];
    let what = '';
    if (prop && o < 0) what = 'Frei – zu kaufen';
    else if (F.t === 'town') what = l >= MAX_LEVEL ? 'Burg' : l === 0 ? 'Bauplatz' : l === 1 ? '1 Haus' : `${l} Häuser`;
    else if (F.t === 'route') what = `${countType(st, o, 'route')} von 4 Handelswegen`;
    else if (F.t === 'work') what = `${countType(st, o, 'work')} von 2 Betrieben`;
    if (prop && st.mort[f]) what += ' · verpfändet';
    stageLbl.textContent = what;
    stageLbl.hidden = !what;
    stageEl.classList.toggle('mort', Boolean(prop && st.mort[f]));
    scene3d.canvas.setAttribute('aria-label', `3D-Ansicht von ${F.name}` + (what ? `: ${what}` : ''));
    info.appendChild(stageEl);
    // Gerade gebaut oder abgerissen: einmal von der alten Stufe aus zeigen
    let from;
    if (buildAnim && buildAnim.f === f && buildAnim.moves === st.moves && !ctx.reduced) { from = buildAnim.from; buildAnim = null; }
    scene3d.show({
      id: f, model: F.t === 'town' ? 'town' : F.m3, group: F.g, color: prop ? fieldColor(f) : null, level: l,
      owner: prop && o >= 0 ? colorOf(o) : null, prop, from, spd: speed(),
    });
  }

  /* --- Felder eines Spielers (eigene oder angetippter Spieler) --- */
  let fieldsKey = '', worthEl = null;
  function renderFields(st, c) {
    let s = fieldsOf === null ? c.me : fieldsOf;
    if (typeof s !== 'number' || s < 0 || s >= st.n) s = st.turn;
    const who = c.nameOf(s);
    const worthText = st.out[s] ? 'pleite' : fmt(worth(st, s));
    // Alles, was die Karten zeigen: Spieler und seine Felder mit Gebäuden und Pfand.
    // Ändert sich nur das Vermögen, wird nur diese eine Zahl erneuert.
    const key = [s, who, st.out[s] ? 1 : 0, owned(st, s).map(f => `${f}.${st.level[f]}.${st.mort[f] ? 1 : 0}`).join(',')].join('|');
    if (key === fieldsKey && worthEl && fieldsEl.contains(worthEl)) {
      if (worthEl.textContent !== worthText) worthEl.textContent = worthText;
      paintSel();
      return;
    }
    fieldsKey = key;
    fieldsEl.innerHTML = '';
    const head = make('div', 'hf-head');
    const h = make('h3');
    h.textContent = who === 'Du' ? 'Deine Felder' : `Felder von ${who}`;
    const w = make('span', 'hf-worth');
    w.append(text('Vermögen '), make('b'));
    worthEl = w.lastChild;
    worthEl.textContent = worthText;
    head.append(pawn(s), h, w);
    fieldsEl.appendChild(head);
    const rank = f => (FIELDS[f].t === 'town' ? 0 : FIELDS[f].t === 'route' ? 1 : 2);
    const fs = owned(st, s).sort((a, b) => rank(a) - rank(b) || a - b);
    if (!fs.length) {
      const p = make('p', 'hf-empty');
      p.textContent = st.out[s] ? 'Pleite – keine Felder mehr.' : 'Noch keine Felder.';
      fieldsEl.appendChild(p);
      return;
    }
    const grid = make('div', 'hf-grid');
    fs.forEach(f => {
      const card = fieldCard(st, f, { tag: 'button', owner: s });
      card.classList.toggle('sel', f === sel);
      card.addEventListener('click', () => select(f));
      grid.appendChild(card);
    });
    fieldsEl.appendChild(grid);
  }

  /* --- Handeln --- */
  const num = el => Math.max(0, Math.round((parseInt(el.value, 10) || 0) / 10) * 10);
  function buildTradeDialog(host) {
    const d = make('dialog', 'dlg trade-dlg');
    d.innerHTML = `<form method="dialog"><h2 class="tr-title">Handeln</h2><p class="tr-with"></p><div class="tr-partners"></div>
      <div class="tr-cols"><section><h3>Du gibst</h3><div class="tr-fields give"></div>
      <label class="tr-cash"><i class="coin"></i><span>Taler</span><input class="gc" type="number" min="0" step="10" inputmode="numeric" value="0"><small class="gc-max"></small></label></section>
      <section><h3 class="get-h">Du bekommst</h3><div class="tr-fields get"></div>
      <label class="tr-cash"><i class="coin"></i><span>Taler</span><input class="wc" type="number" min="0" step="10" inputmode="numeric" value="0"><small class="wc-max"></small></label></section></div>
      <div class="tr-sum"></div>
      <p class="tr-msg"></p>
      <div class="row end"><button class="btn" value="cancel">Abbrechen</button><button class="btn primary tr-send" type="button">Anbieten</button></div></form>`;
    host.appendChild(d);
    T.dlg = d;
    T.partners = d.querySelector('.tr-partners');
    T.giveEl = d.querySelector('.tr-fields.give');
    T.getEl = d.querySelector('.tr-fields.get');
    T.getH = d.querySelector('.get-h');
    T.gc = d.querySelector('.gc');
    T.wc = d.querySelector('.wc');
    T.gcMax = d.querySelector('.gc-max');
    T.wcMax = d.querySelector('.wc-max');
    T.sum = d.querySelector('.tr-sum');
    T.msg = d.querySelector('.tr-msg');
    T.title = d.querySelector('.tr-title');
    T.with = d.querySelector('.tr-with');
    T.send = d.querySelector('.tr-send');
    T.send.addEventListener('click', sendOffer);
    // Gegenvorschlag abgebrochen: das Angebot wieder groß zeigen
    d.addEventListener('close', () => {
      if (T.quiet) { T.quiet = false; return; }
      if (T.mode === 'counter' && !T.sent && current && myOffer(current.st, current.c)) showOffer(true);
    });
    [T.gc, T.wc].forEach(inp => inp.addEventListener('input', () => { T.msg.textContent = ''; paintSum(); }));
  }
  function closeTrade() {
    if (!T.dlg.open) return;
    T.quiet = true;
    T.dlg.close();
  }
  function paintTrade() {
    const { st, c } = current;
    const me = st.turn;
    const counter = T.mode === 'counter';
    T.title.textContent = counter ? 'Gegenvorschlag' : 'Handeln';
    T.with.hidden = !counter;
    T.with.textContent = counter ? `an ${c.nameOf(T.partner)} – ändere, was du geben oder haben möchtest, z. B. mehr Taler.` : '';
    T.partners.hidden = counter;
    T.send.textContent = counter ? 'Gegenvorschlag senden' : 'Anbieten';
    T.partners.innerHTML = '';
    aliveSeats(st).filter(o => o !== me).forEach(o => {
      const b = make('button', o === T.partner ? 'on' : '');
      b.type = 'button';
      b.style.setProperty('--pc', colorOf(o));
      const nm = make('span');
      nm.textContent = c.nameOf(o);
      const cs = make('small');
      cs.textContent = fmt(st.cash[o]);
      b.append(pawn(o), nm, cs);
      b.addEventListener('click', () => { T.partner = o; T.get.clear(); T.wc.value = '0'; paintTrade(); });
      T.partners.appendChild(b);
    });
    const list = (el, seat, set) => {
      el.innerHTML = '';
      const fs = owned(st, seat).filter(f => tradeable(st, f));
      if (!fs.length) { const p = make('span', 'tr-empty'); p.textContent = 'Keine handelbaren Felder.'; el.appendChild(p); return; }
      fs.forEach(f => {
        const b = fieldCard(st, f, { tag: 'button' });
        b.classList.add('pick');
        b.classList.toggle('on', set.has(f));
        b.setAttribute('aria-pressed', String(set.has(f)));
        b.addEventListener('click', () => { if (set.has(f)) set.delete(f); else set.add(f); paintTrade(); });
        el.appendChild(b);
      });
    };
    list(T.giveEl, me, T.give);
    list(T.getEl, T.partner, T.get);
    T.getH.textContent = `Du bekommst von ${c.nameOf(T.partner)}`;
    T.gc.max = String(st.cash[me]);
    T.wc.max = String(st.cash[T.partner] || 0);
    T.gcMax.textContent = `du hast ${fmt(st.cash[me])}`;
    T.wcMax.textContent = `${c.nameOf(T.partner)} hat ${fmt(st.cash[T.partner] || 0)}`;
    T.msg.textContent = '';
    paintSum();
  }
  // Vorschau: so sieht das Angebot für den anderen aus
  function paintSum() {
    if (!current) return;
    const { st, c } = current;
    T.sum.innerHTML = '';
    const Tr = { from: st.turn, to: T.partner, give: [...T.give], get: [...T.get], gc: num(T.gc), wc: num(T.wc) };
    if (!Tr.give.length && !Tr.gc && !Tr.get.length && !Tr.wc) return;
    const h = make('b');
    h.textContent = T.mode === 'counter' ? 'Dein Gegenvorschlag' : 'Dein Angebot';
    T.sum.append(h, tradeCols(st, Tr, c, true));
  }
  function openTrade(partner, field) {
    if (!current) return;
    const { st } = current;
    const others = aliveSeats(st).filter(o => o !== st.turn);
    if (!others.length) return;
    T.partner = partner !== undefined ? partner : others.includes(T.partner) ? T.partner : others[0];
    T.mode = 'offer';
    T.sent = false;
    T.give.clear();
    T.get.clear();
    if (field !== undefined) T.get.add(field);
    T.gc.value = '0';
    T.wc.value = '0';
    paintTrade();
    if (!T.dlg.open) T.dlg.showModal();
  }
  // Gegenvorschlag: das erhaltene Angebot umgedreht als Ausgangspunkt
  function openCounter() {
    if (!current || !myOffer(current.st, current.c)) return;
    const Tr = current.st.trade;
    if ((Tr.round || 0) >= MAX_COUNTER) return;
    if (O.dlg.open) O.dlg.close();
    T.mode = 'counter';
    T.sent = false;
    T.at = current.st.moves;
    T.partner = Tr.from;
    T.give.clear();
    T.get.clear();
    Tr.get.forEach(f => T.give.add(f));
    Tr.give.forEach(f => T.get.add(f));
    T.gc.value = String(Tr.wc);
    T.wc.value = String(Tr.gc);
    paintTrade();
    if (!T.dlg.open) T.dlg.showModal();
  }
  function sendOffer() {
    const { st } = current;
    const counter = T.mode === 'counter';
    const m = counter ? { t: 'counter', give: [...T.give], get: [...T.get], gc: num(T.gc), wc: num(T.wc) }
      : { t: 'offer', to: T.partner, give: [...T.give], get: [...T.get], gc: num(T.gc), wc: num(T.wc) };
    if (!m.give.length && !m.gc) { T.msg.textContent = 'Biete etwas an: ein Feld oder Taler.'; return; }
    if (!m.get.length && !m.wc) { T.msg.textContent = 'Wähle aus, was du dafür bekommen möchtest.'; return; }
    if (m.gc > st.cash[st.turn]) { T.msg.textContent = 'So viel Bargeld hast du nicht.'; return; }
    if (m.wc > st.cash[T.partner]) { T.msg.textContent = `So viel Bargeld hat ${current.c.nameOf(T.partner)} nicht.`; return; }
    if (counter) {
      const Tr = st.trade, same = (a, b) => a.length === b.length && a.every(f => b.includes(f));
      if (same(m.give, Tr.get) && same(m.get, Tr.give) && m.gc === Tr.wc && m.wc === Tr.gc) {
        T.msg.textContent = 'Ändere etwas am Angebot – oder nimm es einfach an.';
        return;
      }
    }
    T.sent = true;
    if (!ctx.move(m)) {
      T.sent = false;
      T.msg.textContent = counter ? 'Der Gegenvorschlag geht so nicht.' : 'Das Angebot geht so nicht.';
      return;
    }
    closeTrade();
  }

  /* --- Großes Fenster, wenn dir jemand etwas anbietet --- */
  const myOffer = (st, c) => st.phase === 'trade' && !!st.trade && c.canMove && st.trade.to === c.me && !c.over;
  function buildOfferDialog(host) {
    const d = make('dialog', 'dlg offer-dlg');
    d.innerHTML = `<form method="dialog"><div class="od-head"></div><div class="od-body"></div><div class="od-info"></div>
      <div class="od-btns"><button class="btn od-no" type="button">Ablehnen</button><button class="btn od-counter" type="button">Gegenvorschlag</button><button class="btn primary od-yes" type="button">Annehmen</button></div>
      <button class="od-later" value="later">Später entscheiden</button></form>`;
    host.appendChild(d);
    O.dlg = d;
    O.head = d.querySelector('.od-head');
    O.body = d.querySelector('.od-body');
    O.info = d.querySelector('.od-info');
    O.yes = d.querySelector('.od-yes');
    O.no = d.querySelector('.od-no');
    O.counter = d.querySelector('.od-counter');
    O.yes.addEventListener('click', () => { if (ctx.move({ t: 'accept' }) && d.open) d.close(); });
    O.no.addEventListener('click', () => { if (ctx.move({ t: 'decline' }) && d.open) d.close(); });
    O.counter.addEventListener('click', () => openCounter());
  }
  function paintOffer(st, c) {
    const Tr = st.trade, from = Tr.from, me = Tr.to;
    const local = c.mode === 'local';
    O.dlg.style.setProperty('--pc', colorOf(from));
    O.head.innerHTML = '';
    const big = pawn(from);
    big.classList.add('big');
    const tt = make('div');
    const small = make('small');
    small.textContent = Tr.round ? `Gegenvorschlag · Runde ${Tr.round + 1} von ${MAX_COUNTER + 1}` : 'Handelsangebot';
    const h = make('h2');
    const who = c.nameOf(from);
    h.textContent = Tr.round ? `${who} macht ${local ? c.nameOf(me) : 'dir'} einen Gegenvorschlag`
      : `${who} bietet ${local ? c.nameOf(me) : 'dir'} einen Handel an`;
    tt.append(small, h);
    O.head.append(big, tt);

    O.body.innerHTML = '';
    const after = simTrade(st, Tr);
    // eigene Seite mit Stand nach dem Handel (z. B. „Grün 3/3“)
    const side = (title, cls, fields, cash, view) => {
      const sec = make('section', cls);
      const h3 = make('h3');
      h3.textContent = title;
      const list = make('div', 'od-list');
      fields.forEach(f => list.appendChild(view ? fieldCard(view, f, { owner: me }) : fieldCard(st, f)));
      if (cash > 0) list.appendChild(cashCard(cash));
      if (!fields.length && !(cash > 0)) { const e = make('span', 'tc-none'); e.textContent = 'nichts'; list.appendChild(e); }
      sec.append(h3, list);
      return sec;
    };
    O.body.append(side('Du bekommst', 'get', Tr.give, Tr.gc, after), make('span', 'od-swap', '⇄'), side('Du gibst', 'give', Tr.get, Tr.wc));

    // Was hieße das? Bargeld danach und ganze Gruppen
    O.info.innerHTML = '';
    const lines = [];
    const cashLine = make('p', 'od-cash');
    cashLine.append(make('i', 'coin'), text(`Dein Bargeld: ${fmt(st.cash[me])} → `));
    const nb = make('b');
    nb.textContent = fmt(after.cash[me]);
    nb.className = after.cash[me] >= st.cash[me] ? 'up' : 'down';
    cashLine.appendChild(nb);
    lines.push(cashLine);
    Object.keys(GROUP_FIELDS).forEach(g => {
      const name = GROUPS[g].name;
      if (groupComplete(after, me, g) && !groupComplete(st, me, g)) lines.push(['good', `Damit gehören dir alle ${name} – doppelte Miete und du darfst bauen.`]);
      if (groupComplete(after, from, g) && !groupComplete(st, from, g)) lines.push(['warn', `${who} bekommt damit alle ${name}.`]);
    });
    lines.forEach(l => {
      if (l instanceof Element) { O.info.appendChild(l); return; }
      const p = make('p', `od-hint ${l[0]}`);
      p.textContent = l[1];
      O.info.appendChild(p);
    });
    const ok = engine.valid(st, me, { t: 'accept' });
    O.yes.disabled = !ok;
    const canCounter = (Tr.round || 0) < MAX_COUNTER;
    O.counter.hidden = !canCounter;
    if (!ok) { const p = make('p', 'od-hint warn'); p.textContent = 'Annehmen geht nicht – das Angebot passt nicht mehr zum Stand.'; O.info.appendChild(p); }
    if (!canCounter) { const p = make('p', 'od-hint'); p.textContent = 'Letzte Runde – jetzt nur noch annehmen oder ablehnen.'; O.info.appendChild(p); }
  }
  function showOffer(force) {
    if (!current || !myOffer(current.st, current.c)) return;
    paintOffer(current.st, current.c);
    if (T.dlg.open) return;
    if (!O.dlg.open && (force || O.key !== String(current.st.moves))) {
      O.key = String(current.st.moves);
      O.dlg.showModal();
    }
  }

  /* --- Zahlfenster: wer zahlen muss, sieht an wen und wofür – und zahlt selbst --- */
  const myDebt = (st, c) => st.phase === 'pay' && !!st.due && st.due.length > 0 && c.canMove && st.turn === c.me && !c.over;
  const debtKind = d => (d.w === 'rent' ? 'Miete fällig' : d.w === 'jail' ? 'Kerker' : d.c !== undefined ? 'Botenbrief' : 'Zehnt');
  function debtWhy(st, d) {
    if (d.w === 'rent') {
      const F = FIELDS[d.f], o = st.owner[d.f], l = st.level[d.f];
      let x;
      if (F.t === 'town') x = l > 0 ? levelText(l) : o >= 0 && groupComplete(st, o, F.g) ? 'ganze Gruppe, doppelte Miete' : 'einzeln';
      else if (F.t === 'route') { const n = countType(st, o, 'route'); x = n === 1 ? '1 Handelsweg' : `${n} Handelswege`; }
      else x = `${st.dsum} Augen × ${countType(st, o, 'work') === 2 ? 10 : 4}`;
      if (rentFactor(st) > 1) x += `, Teuerung ×${factorText(rentFactor(st))}`;
      return `Miete für ${F.name} (${x})`;
    }
    if (d.c !== undefined) return `Botenbrief: „${CARDS[d.c].text}“`;
    if (d.w === 'jail') return `Dritter Versuch ohne Pasch: ${fmt(d.amt)} zahlen, dann geht es mit diesem Wurf weiter.`;
    return `Zehnt: ${FIELDS.find(F => F.t === 'tax').text}`;
  }
  // Was „Automatisch“ tun würde – auf einer Kopie durchgespielt, damit man es vorher sieht
  function autoPlan(st, d) {
    const sim = clone(st);
    sim.ev = [];
    raise(sim, d.s, d.amt);
    // in der Reihenfolge, in der es passiert: z. B. „3 Gebäude abreißen (A, B), dann C verpfänden“
    const steps = [];
    sim.ev.forEach(e => {
      const last = steps[steps.length - 1];
      if (last && last.what === e.what) { last.n++; if (!last.names.includes(FIELDS[e.f].name)) last.names.push(FIELDS[e.f].name); }
      else steps.push({ what: e.what, n: 1, names: [FIELDS[e.f].name] });
    });
    const parts = steps.map(x => (x.what === 'mort' ? `${x.names.join(', ')} verpfänden`
      : `${x.n === 1 ? 'ein Gebäude' : `${x.n} Gebäude`} abreißen (${x.names.join(', ')})`));
    return { parts, first: sim.ev[0] };
  }
  function buildPayDialog(host) {
    const d = make('dialog', 'dlg offer-dlg pay-dlg');
    d.innerHTML = `<form method="dialog"><div class="od-head"></div><div class="pd-bill"></div><div class="od-info"></div>
      <details class="pd-raise"><summary>Geld beschaffen – verpfänden oder abreißen</summary><div class="pd-list"></div></details>
      <div class="od-btns"><button class="btn pd-auto" type="button">Automatisch</button><button class="btn primary pd-pay" type="button">Zahlen</button></div>
      <button class="od-later" value="later">Erst das Brett ansehen</button></form>`;
    host.appendChild(d);
    P.dlg = d;
    P.head = d.querySelector('.od-head');
    P.bill = d.querySelector('.pd-bill');
    P.info = d.querySelector('.od-info');
    P.raise = d.querySelector('.pd-raise');
    P.list = d.querySelector('.pd-list');
    P.pay = d.querySelector('.pd-pay');
    P.auto = d.querySelector('.pd-auto');
    P.pay.addEventListener('click', () => { if (ctx.move({ t: 'pay' }) && d.open) d.close(); });
    P.auto.addEventListener('click', () => { if (ctx.move({ t: 'auto' }) && d.open) d.close(); });
  }
  function paintPay(st, c) {
    const d = st.due[0], me = d.s, need = d.amt, cash = st.cash[me];
    const short = cash < need, max = maxCash(st, me), broke = max < need;
    const du = c.nameOf(me) === 'Du';
    P.dlg.style.setProperty('--pc', d.to >= 0 ? colorOf(d.to) : '#d9ab3e');
    P.head.innerHTML = '';
    const big = d.to >= 0 ? pawn(d.to) : make('i', 'coin');
    big.classList.add('big');
    const tt = make('div');
    const small = make('small');
    small.textContent = debtKind(d);
    const h = make('h2');
    h.textContent = oweText(d, c.nameOf);
    tt.append(small, h);
    P.head.append(big, tt);

    // Die Rechnung: Betrag groß, darunter wofür (bei Miete mit dem Feld)
    P.bill.innerHTML = '';
    if (d.w === 'rent') P.bill.appendChild(fieldCard(st, d.f, { owner: d.to }));
    const sum = make('div', 'pd-sum');
    const amt = make('b', 'pd-amt');
    amt.append(make('i', 'coin'), text(fmt(need)));
    const why = make('p', 'pd-why');
    why.textContent = debtWhy(st, d);
    sum.append(amt, why);
    if (d.parts) {
      const to = make('p', 'pd-to');
      d.parts.forEach(([o, a]) => { const sp = make('span'); sp.append(pawn(o), text(`${c.nameOf(o)} ${fmt(a)}`)); to.appendChild(sp); });
      sum.appendChild(to);
    }
    P.bill.appendChild(sum);

    // Bargeld vorher → nachher, und was fehlt
    P.info.innerHTML = '';
    const cl = make('p', 'od-cash');
    cl.append(make('i', 'coin'), text(`${du ? 'Dein Bargeld' : `Bargeld von ${c.nameOf(me)}`}: ${fmt(cash)} → `));
    const nb = make('b', 'down');
    nb.textContent = short ? `es fehlen ${fmt(need - cash)}` : fmt(cash - need);
    cl.appendChild(nb);
    P.info.appendChild(cl);
    const hint = (cls, t) => { const p = make('p', `od-hint ${cls}`); p.textContent = t; P.info.appendChild(p); };
    let plan = null;
    if (broke) {
      const heir = d.parts ? '' : d.to >= 0 ? ` Alles geht an ${akk(c.nameOf, d.to)}.` : ' Die Felder werden wieder frei.';
      hint('warn', `Selbst wenn ${du ? 'du alles verpfändest' : `${c.nameOf(me)} alles verpfändet`} und abreißt, kommen nur ${fmt(max)} zusammen. `
        + `Das reicht nicht – ${du ? 'du bist' : `${c.nameOf(me)} ist`} pleite.${heir}`);
    } else if (short) {
      plan = autoPlan(st, d);
      hint('', `Verpfände Felder oder reiße Gebäude ab, bis es reicht. „Automatisch“ würde: ${plan.parts.join(', dann ')}.`);
    }

    // Geld beschaffen: alles, was sich jetzt verpfänden oder abreißen lässt
    P.list.innerHTML = '';
    const rows = owned(st, me).filter(f => canSell(st, me, f) || canMort(st, me, f));
    P.raise.hidden = !rows.length;
    const rowBtn = (label, m, next) => {
      const b = button(label, () => ctx.move(m), next ? 'next' : '');
      if (next) b.title = 'Das würde „Automatisch“ als Erstes tun';
      return b;
    };
    const first = plan && plan.first;
    rows.forEach(f => {
      const F = FIELDS[f];
      const r = make('div', 'pd-row');
      r.style.setProperty('--gc', fieldColor(f));
      const nm = make('span', 'pd-nm');
      const b = make('b');
      b.textContent = F.name;
      const sm = make('small');
      sm.textContent = F.t === 'town' ? (st.level[f] > 0 ? levelText(st.level[f]) : GROUPS[F.g].name) : F.t === 'route' ? 'Handelsweg' : 'Betrieb';
      nm.append(b, sm);
      r.append(make('i', 'pd-chip'), nm);
      if (canSell(st, me, f)) r.appendChild(rowBtn(`Abreißen +${fmt(houseCost(f) / 2)}`, { t: 'sell', f }, first && first.f === f && first.what === 'sell'));
      if (canMort(st, me, f)) r.appendChild(rowBtn(`Verpfänden +${fmt(mortValue(f))}`, { t: 'mort', f }, first && first.f === f && first.what === 'mort'));
      P.list.appendChild(r);
    });

    P.pay.textContent = `Zahlen · ${fmt(need)}`;
    P.pay.disabled = short;
    P.pay.hidden = broke;
    P.auto.hidden = !short;
    P.auto.textContent = broke ? 'Pleite erklären' : 'Automatisch';
    P.auto.classList.toggle('primary', broke);
  }
  const payKey = st => `${st.rolls}|${st.due.length}|${JSON.stringify(st.due[0])}`;
  function showPay(force) {
    if (!current || !myDebt(current.st, current.c)) return;
    paintPay(current.st, current.c);
    if (T.dlg.open || O.dlg.open || P.dlg.open) return;
    const key = payKey(current.st);
    if (force || P.key !== key) {
      // neue Rechnung: fehlt Geld, gleich die Liste zum Beschaffen aufklappen
      if (P.key !== key) { const st = current.st, d = st.due[0]; P.raise.open = st.cash[d.s] < d.amt && maxCash(st, d.s) >= d.amt; }
      P.key = key;
      P.dlg.showModal();
    }
  }

  /* --- Chronik am Spielende: Vermögenskurve und Rekorde --- */
  const niceStep = (raw, list) => (list || [50, 100, 200, 250, 500, 1000, 2000, 2500, 5000, 10000, 20000, 25000, 50000, 100000]).find(x => x >= raw) || raw;
  const rankOrder = st => Array.from({ length: st.n }, (_, s) => s)
    .sort((a, b) => (st.out[a] - st.out[b]) || (st.out[a] ? (st.stats.out[b] || 0) - (st.stats.out[a] || 0) : worth(st, b) - worth(st, a)));
  const roundLabel = x => (x <= 0 ? 'Start' : x % 1 ? `in Runde ${Math.ceil(x)}` : `nach Runde ${x}`);
  // x = gespielte Runden, y = Vermögen; jede Linie in der Farbe des Spielers, die Sieger obenauf
  function chartSvg(st, big) {
    const S = st.stats, wh = S.wh;
    const W = big ? 340 : 220, H = big ? 200 : 64;
    const L = big ? 46 : 3, R = big ? 12 : 3, TP = big ? 12 : 5, B = big ? 24 : 5;
    const x0 = wh[0][0], x1 = Math.max(x0 + 1, wh[wh.length - 1][0]);
    const top = Math.max(1, ...wh.map(p => Math.max(...p.slice(1))));
    const step = niceStep(top / 4), yMax = Math.ceil(top / step) * step;
    const X = x => L + (x - x0) / (x1 - x0) * (W - L - R);
    const Y = v => TP + (1 - v / yMax) * (H - TP - B);
    const f1 = v => v.toFixed(1);
    let g = '';
    if (big) {
      for (let v = 0; v <= yMax + 0.1; v += step) {
        g += `<line class="gl" x1="${L}" x2="${W - R}" y1="${f1(Y(v))}" y2="${f1(Y(v))}"/>`
          + `<text class="yl" x="${L - 6}" y="${f1(Y(v) + 3)}">${v.toLocaleString('de-DE')}</text>`;
      }
      const xs = niceStep((x1 - x0) / 6, [1, 2, 5, 10, 20, 25, 50, 100, 200, 500, 1000]);
      for (let x = Math.ceil(x0 / xs) * xs; x <= x1; x += xs) g += `<text class="xl" x="${f1(X(x))}" y="${H - 7}">${x}</text>`;
      g += `<text class="yl" x="${L - 6}" y="${H - 7}">Runde</text>`;
    }
    const res = engine.result(st);
    const win = res ? res.winners : [];
    const seats = Array.from({ length: st.n }, (_, s) => s).sort((a, b) => win.includes(a) - win.includes(b));
    seats.forEach((s, k) => {
      const end = S.out[s] !== undefined ? S.out[s] - 0.5 : Infinity;
      const pts = wh.filter(p => p[0] < end).map(p => [p[0], p[s + 1]]);
      if (end !== Infinity) pts.push([end, 0]);
      if (!pts.length) return;
      const d = pts.map((p, i) => `${i ? 'L' : 'M'}${f1(X(p[0]))} ${f1(Y(p[1]))}`).join('');
      const last = pts[pts.length - 1], w = win.includes(s);
      const sty = `style="--pc:${colorOf(s)};--i:${k}"`;
      g += `<path class="ln${w ? ' win' : ''}" d="${d}" pathLength="1" ${sty}/>`;
      if (!big) return;
      if (end !== Infinity) g += `<path class="bx" d="M${f1(X(last[0]) - 3.5)} ${f1(Y(0) - 3.5)}l7 7m0-7l-7 7" ${sty}/>`;
      else g += `<circle class="dot" cx="${f1(X(last[0]))}" cy="${f1(Y(last[1]))}" r="${w ? 4.5 : 3.2}" ${sty}/>`;
    });
    if (big) g += `<line class="guide" x1="-9" x2="-9" y1="${TP}" y2="${H - B}"/><g class="gdots"></g>`;
    return { svg: `<svg class="chart" viewBox="0 0 ${W} ${H}" aria-hidden="true">${g}</svg>`, X, Y, W, wh, seats };
  }
  function records(st, c) {
    const S = st.stats, nm = s => c.nameOf(s), out = [];
    const best = arr => {
      const m = Math.max(...arr);
      return m > 0 ? { m, who: arr.map((v, s) => (v === m ? s : -1)).filter(s => s >= 0).map(nm).join(' & ') } : null;
    };
    if (S.mr) {
      out.push({ ic: '💰', t: 'Höchste Miete', v: fmt(S.mr.amt),
        d: `${V(nm(S.mr.s), 'zahltest', 'zahlte')} sie ${dat(c.nameOf, S.mr.to)} für ${FIELDS[S.mr.f].name} · Runde ${S.mr.r}` });
    }
    const fr = Object.keys(S.fr).map(Number).sort((a, b) => S.fr[b] - S.fr[a])[0];
    if (fr !== undefined) out.push({ ic: '🏘️', t: 'Ertragreichstes Feld', v: FIELDS[fr].name, d: `${fmt(S.fr[fr])} Miete insgesamt` });
    if (S.bt) out.push({ ic: '🤝', t: 'Größter Handel', v: fmt(S.bt.v), d: `${tradeText(S.bt, c.nameOf)} · Runde ${S.bt.r}` });
    const ri = best(S.ri);
    if (ri) out.push({ ic: '👑', t: 'Mietkönig', v: ri.who, d: `${fmt(ri.m)} Miete kassiert` });
    let pk = null;
    S.wh.forEach(p => p.slice(1).forEach((v, s) => { if (!pk || v > pk.v) pk = { v, s, x: p[0] }; }));
    if (pk && pk.x > S.wh[0][0]) out.push({ ic: '📈', t: 'Höchstes Vermögen', v: fmt(pk.v), d: `${nm(pk.s)} · ${roundLabel(pk.x)}` });
    const bu = best(S.bu);
    if (bu) out.push({ ic: '🔨', t: 'Baumeister', v: bu.who, d: bu.m === 1 ? '1 Gebäude gebaut' : `${bu.m} Gebäude gebaut` });
    const pa = best(S.pa);
    if (pa) out.push({ ic: '🎲', t: 'Paschglück', v: pa.who, d: `${pa.m}-mal Pasch` });
    const ja = best(S.ja);
    if (ja) out.push({ ic: '⛓️', t: 'Stammgast im Kerker', v: ja.who, d: `${ja.m}-mal eingesperrt` });
    return out;
  }
  // Inhalt der Chronik: Kurve, Endstand, Rekorde – im eigenen Fenster oder im Ergebnisfenster am Spielende
  function chronBody(host, head) {
    host.innerHTML = `<div class="ch-body">${head ? '<div class="ch-endhead"><small>Chronik der Partie</small><p class="ch-sum"></p></div>' : ''}
      <div class="ch-chart"></div><div class="ch-legend"></div>
      <h3 class="ch-h">Rekorde</h3><div class="ch-recs"></div></div>`;
    const q = sel => host.querySelector(sel);
    return { sum: q('.ch-sum'), chart: q('.ch-chart'), legend: q('.ch-legend'), recs: q('.ch-recs'), tip: make('div', 'ch-tip') };
  }
  function buildChronDialog(host) {
    const d = make('dialog', 'dlg chron-dlg');
    d.innerHTML = `<form method="dialog"><header class="ch-head"><small>Rückblick</small><h2>Chronik der Partie</h2><p class="ch-sum"></p></header>
      <div class="ch-place"></div>
      <div class="ch-btns"><button class="btn primary" value="close">Schließen</button></div></form>`;
    host.appendChild(d);
    CH.dlg = d;
    Object.assign(CH, chronBody(d.querySelector('.ch-place'), false));
    CH.sum = d.querySelector('.ch-sum');
  }
  // Spielende: Die Chronik steht gleich im Ergebnisfenster (die Spielhülle fragt danach)
  function endExtra(host) {
    if (!current || !current.st.stats || current.st.stats.wh.length < 1) return false;
    paintChron(current.st, current.c, chronBody(host, true));
    return true;
  }
  function paintChron(st, c, R = CH) {
    const S = st.stats;
    const rounds = Math.ceil(S.wh[S.wh.length - 1][0]);
    const deals = S.tr.reduce((a, b) => a + b, 0) / 2, broke = st.out.filter(Boolean).length;
    R.sum.textContent = [rounds === 1 ? '1 Runde' : `${rounds} Runden`, deals === 1 ? '1 Handel' : `${deals} Geschäfte`,
      broke ? `${broke} pleite` : ''].filter(Boolean).join(' · ');

    // Kurve mit Antippen/Überfahren: senkrechte Linie und Stand aller zu dieser Runde
    const ch = chartSvg(st, true);
    R.chart.innerHTML = ch.svg;
    R.tip.hidden = true;
    R.chart.appendChild(R.tip);
    const svg = R.chart.querySelector('svg');
    const guide = svg.querySelector('.guide'), dots = svg.querySelector('.gdots');
    const show = e => {
      const r = svg.getBoundingClientRect();
      const vx = (e.clientX - r.left) / r.width * ch.W;
      let i = 0;
      ch.wh.forEach((p, k) => { if (Math.abs(ch.X(p[0]) - vx) < Math.abs(ch.X(ch.wh[i][0]) - vx)) i = k; });
      const p = ch.wh[i], x = ch.X(p[0]);
      guide.setAttribute('x1', x.toFixed(1));
      guide.setAttribute('x2', x.toFixed(1));
      const live = ch.seats.filter(s => S.out[s] === undefined || p[0] < S.out[s] - 0.5);
      dots.innerHTML = live.map(s => `<circle cx="${x.toFixed(1)}" cy="${ch.Y(p[s + 1]).toFixed(1)}" r="3.6" style="--pc:${colorOf(s)}"/>`).join('');
      R.tip.innerHTML = '';
      const h = make('b');
      h.textContent = roundLabel(p[0]);
      R.tip.appendChild(h);
      live.slice().sort((a, b) => p[b + 1] - p[a + 1]).forEach(s => {
        const row = make('span');
        const v = make('b');
        v.textContent = fmt(p[s + 1]);
        row.append(pawn(s), text(c.nameOf(s)), v);
        R.tip.appendChild(row);
      });
      R.tip.hidden = false;
      const left = x / ch.W * r.width;
      R.tip.style.left = `${left}px`;
      R.tip.classList.toggle('flip', left > r.width / 2);
    };
    svg.addEventListener('pointermove', show);
    svg.addEventListener('pointerdown', show);
    svg.addEventListener('pointerleave', e => {
      if (e.pointerType !== 'mouse') return;
      R.tip.hidden = true;
      guide.setAttribute('x1', '-9');
      guide.setAttribute('x2', '-9');
      dots.innerHTML = '';
    });

    // Legende: Endstand mit Spitzenwert
    R.legend.innerHTML = '';
    rankOrder(st).forEach(s => {
      const row = make('div', 'ch-lg');
      row.style.setProperty('--pc', colorOf(s));
      const nm = make('span', 'ch-nm');
      nm.textContent = c.nameOf(s);
      const peak = Math.max(...S.wh.map(p => p[s + 1]));
      const sm = make('small');
      sm.textContent = `Spitze ${fmt(peak)}`;
      const v = make('b');
      v.textContent = st.out[s] ? (S.out[s] !== undefined ? `pleite in Runde ${S.out[s]}` : 'pleite') : fmt(worth(st, s));
      row.append(make('i', 'ch-line'), pawn(s), nm, sm, v);
      R.legend.appendChild(row);
    });

    // Rekorde als Kärtchen
    R.recs.innerHTML = '';
    const recs = records(st, c);
    recs.forEach((rec, k) => {
      const card = make('div', 'ch-rec');
      card.style.setProperty('--i', String(k));
      const ic = make('span', 'ch-ic');
      ic.textContent = rec.ic;
      const tt = make('div');
      const t = make('small');
      t.textContent = rec.t;
      const v = make('b');
      v.textContent = rec.v;
      const d = make('p');
      d.textContent = rec.d;
      tt.append(t, v, d);
      card.append(ic, tt);
      R.recs.appendChild(card);
    });
    if (!recs.length) {
      const p = make('p', 'ch-none');
      p.textContent = 'Diesmal gab es keine Rekorde – dafür war die Partie zu kurz.';
      R.recs.appendChild(p);
    }
  }
  function openChron() {
    if (!current || !current.st.stats) return;
    paintChron(current.st, current.c);
    if (!CH.dlg.open) CH.dlg.showModal();
    CH.dlg.scrollTop = 0;   // oben anfangen, auch wenn der Knopf unten den Fokus bekommt
  }

  /* --- Gesamt --- */
  function render(st, c) {
    const old = prev;
    const changed = !old || old.moves !== st.moves || old.n !== st.n;
    prev = st;
    current = { st, c };
    if (tokenEls.length !== st.n) buildTokens(st);
    if (T.dlg && T.dlg.open) {
      const stale = T.mode === 'counter' ? !myOffer(st, c) || st.moves !== T.at : !c.canMove || st.phase === 'trade';
      if (stale) closeTrade();
    }
    if (O.dlg && O.dlg.open && !myOffer(st, c)) O.dlg.close();
    if (P.dlg && P.dlg.open && !myDebt(st, c)) P.dlg.close();
    if (CH.dlg && CH.dlg.open && !(c.over || st.phase === 'over')) CH.dlg.close();
    let delay = 0;
    if (changed) {
      // Am selben Gerät gespielt: nach jedem Wechsel wieder die Felder des Spielers am Zug zeigen
      if (c.mode === 'local' && old && old.turn !== st.turn) fieldsOf = null;
      const mover = (st.ev || []).filter(e => e.k === 'move' || e.k === 'jail').pop();
      if (mover) sel = st.pos[mover.s];
      else if (!old) sel = -1;
      const bld = old && old.n === st.n ? (st.ev || []).filter(e => e.k === 'build' || e.k === 'sell').pop() : null;
      if (bld && FIELDS[bld.f].t === 'town') {
        sel = bld.f;
        buildAnim = { f: bld.f, from: old.level[bld.f], moves: st.moves };
      }
      stopAnims();
      const same = old && old.n === st.n ? old : null;
      const start = paintDice(st, Boolean(same) && (st.ev || []).some(e => e.k === 'roll' || e.k === 'oroll'));
      letterAt = same ? 0 : -1;
      delay = animate(same, st, start);
      // Antwort auf dein Angebot kurz einblenden
      const ans = old && (st.ev || []).find(e => (e.k === 'accept' || e.k === 'decline') && e.to === c.me && e.s !== c.me);
      if (ans && ctx.toast) ctx.toast(`${c.nameOf(ans.s)} ${ans.k === 'accept' ? 'nimmt dein Angebot an' : 'lehnt dein Angebot ab'}.`);
      const inf = old && (st.ev || []).find(e => e.k === 'teuer');
      if (inf && ctx.toast) ctx.toast(`Teuerung! Alle Mieten kosten jetzt das ${factorText(inf.f)}-Fache.`);
      // Knöpfe erst nutzbar, wenn die Figur steht
      actions.classList.toggle('wait', delay > 0);
      if (delay > 0) at(delay, () => actions.classList.remove('wait'));
    }
    const active = turnOwner(st);
    tokenEls.forEach((t, s) => {
      t.classList.toggle('out', Boolean(st.out[s]));
      t.classList.toggle('turn', s === active && !c.over && st.phase !== 'over');
    });
    paintCells(st, c, changed);
    paintMid(st, c, changed, delay);
    renderPlayers(st, c, delay);
    renderActions(st, c);
    renderInfo();
    renderFields(st, c);
    // Würfel antippbar, sobald die Figuren stehen
    const roll = canRoll();
    diceEl.classList.toggle('can', roll && delay === 0);
    if (roll && delay > 0) at(delay, () => diceEl.classList.add('can'));
    diceEl.title = roll ? 'Antippen zum Würfeln' : '';
    diceEl.tabIndex = roll ? 0 : -1;
    if (roll) diceEl.setAttribute('role', 'button'); else diceEl.removeAttribute('role');
    diceEl.setAttribute('aria-label', roll ? 'Würfeln' : 'Würfel');
    if (hoverF >= 0) paintTip();
    if (T.dlg && T.dlg.open) paintTrade();
    if (myOffer(st, c)) showOffer(false);
    // Zahlfenster erst, wenn die Figur angekommen ist
    if (myDebt(st, c)) {
      if (P.dlg.open) paintPay(st, c);
      else if (delay > 0) at(delay + Math.round(200 * speed()), () => showPay(false));
      else showPay(false);
    }
  }

  return { mount, render, reset, endExtra };
})();

GameShell.start({
  id: 'handelsherren',
  title: 'Handelsherren',
  protocol: 2,
  engine,
  view,
  counts: [2, 3, 4, 5, 6],
  modes: ['ai', 'local', 'online'],
  fillAi: true,
  aiDelay: 650,
  turnBar: false,
  settings: [{ id: 'dauer', label: 'Dauer', choices: [['15', '15 Runden'], ['30', '30 Runden'], ['0', 'Bis Pleite']], def: '15' }],
  playerInfo(st, seat) {
    return { out: st.out[seat], sub: st.out[seat] ? 'pleite' : fmt(st.cash[seat]) };
  },
  rulesHtml: `<p><b>Wer fängt an?</b> Zu Beginn würfelt jeder einmal. Die höchste Augenzahl beginnt, danach geht es nach Augenzahl weiter;
    bei Gleichstand würfeln nur diese Spieler noch einmal. Diese Reihenfolge gilt für die ganze Partie.</p>
    <p>Würfle über den Rundkurs, kaufe <b>Städte</b>, <b>Handelswege</b> und <b>Betriebe</b> und kassiere Miete, wenn andere dort landen.
    Jeder startet mit 1.200 Talern (T). Wer am <b>Stadttor</b> vorbeizieht, bekommt 150 T Marktgeld.</p>
    <ul><li><b>Städte:</b> Gehört dir eine ganze Farbgruppe, verdoppelt sich die Miete und du darfst bauen – bis zu 3 Häuser, dann eine Burg.
    Gebaut wird gleichmäßig. Tippe ein Feld an, um Mieten zu sehen und zu bauen.</li>
    <li><b>Handelswege:</b> 25 T Miete, mit jedem weiteren Weg doppelt so viel. <b>Betriebe:</b> Augenzahl × 4, mit beiden × 10.</li>
    <li><b>Pasch:</b> nochmal würfeln. Beim dritten Pasch in Folge geht es in den Kerker.</li>
    <li><b>Kerker:</b> Pasch würfeln (3 Versuche), 50 T zahlen oder einen Freibrief nutzen.</li>
    <li><b>Botenbrief:</b> mal Glück, mal Pech. <b>Zehnt:</b> ein Zehntel deines Bargelds, mindestens 50 T.</li>
    <li><b>Verpfänden</b> bringt den halben Preis, solange gibt es dort keine Miete. Einlösen kostet 10 % mehr.</li>
    <li><b>Handeln:</b> Biete anderen Felder und Taler an, sie nehmen an oder lehnen ab. Felder einer Gruppe mit Gebäuden kann man nicht handeln.</li></ul>
    <p>Musst du zahlen, öffnet sich das <b>Zahlfenster</b>: Es zeigt, an wen und wofür. Fehlt Geld, verpfände Felder oder reiße Gebäude ab –
    oder tippe auf <b>Automatisch</b>, dann wird das Günstigste zuerst verpfändet und verkauft. Reicht auch alles zusammen nicht, bist du pleite.</p>
    <p>In der Feldkarte zeigt eine <b>3D-Ansicht</b> jedes Feld. Jede Farbgruppe hat ihren eigenen Baustil,
    und wenn jemand baut, entstehen Häuser und Burg dort Stück für Stück. Mit dem Knopf „3D“ lässt sie sich ausblenden.</p>
    <p>Bei „Bis Pleite“ gewinnt, wer übrig bleibt. Damit jede Partie ein Ende findet, gibt es dort die <b>Teuerung</b>:
    Ab Runde ${INFL_FROM} steigen alle Mieten alle ${INFL_EVERY} Runden um die Hälfte.
    Bei 15 oder 30 Runden gewinnt nach der letzten Runde das größte Vermögen (Bargeld, Felder, Gebäude).
    Am Ende zeigt die <b>Chronik</b> im Ergebnisfenster, wie sich das Vermögen entwickelt hat, und die Rekorde der Partie.</p>`,
  describe(prev, vis, ctx) {
    if (!prev || prev.moves === vis.moves) return '';
    return describeEvents(vis.ev || [], ctx.nameOf);
  },
  waitText(vis, name) {
    if (vis && vis.phase === 'order') return `${name} würfelt um den Anfang …`;
    if (vis && vis.phase === 'trade') return `${name} prüft das Angebot …`;
    if (vis && vis.phase === 'pay') return `${name} muss zahlen …`;
    return '';
  },
  hint(vis) {
    const s = vis.turn;
    if (vis.phase === 'order') return 'Würfle, wer anfängt.';
    if (vis.phase === 'trade') return (vis.trade.round || 0) < MAX_COUNTER ? 'Annehmen, ablehnen oder Gegenvorschlag?' : 'Annehmen oder ablehnen?';
    if (vis.phase === 'pay') return 'Zahlen – oder vorher verpfänden und abreißen.';
    if (vis.phase === 'buy') return `${FIELDS[vis.pos[s]].name} ist frei – kaufen?`;
    if (vis.phase === 'roll') return vis.jail[s] >= 0 ? 'Du sitzt im Kerker.' : vis.dbl > 0 ? 'Pasch – du darfst nochmal.' : '';
    return 'Bauen, handeln oder Zug beenden.';
  },
});

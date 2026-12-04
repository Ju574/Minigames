'use strict';

/* ============================================================
   Schiffe versenken – Bildschirm und Spielablauf
   Regeln & Computer: engine.js · Online-Verbindung: net.js
   Modi: gegen Computer, zu zweit an einem Handy, online
   ============================================================ */

// Animationszeiten (bei „Bewegung reduzieren“ im System deutlich kürzer)
const REDUCED = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const T = REDUCED
  ? { incoming: 0, aim: 150, between: 350, sinkPause: 200, endDialog: 400, handover: 700, step: 0 }
  : { incoming: 280, aim: 420, between: 520, sinkPause: 450, endDialog: 1100, handover: 1500, step: 70 };

const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

/* ---------- Speicher (nur lokal im Browser) ---------- */
const store = {
  get(key, fallback) {
    try {
      const v = localStorage.getItem('minigames.sv.' + key);
      return v === null ? fallback : JSON.parse(v);
    } catch (e) { return fallback; }
  },
  set(key, value) {
    try { localStorage.setItem('minigames.sv.' + key, JSON.stringify(value)); } catch (e) { /* egal */ }
  },
};

const settings = Object.assign({ difficulty: 'normal', bonusShot: true, powerups: true, view3d: true, players: 2, name: '', localNames: [], coverOwn: false }, store.get('settings', {}));

// Spielernamen: kurz, ohne Steuerzeichen (werden immer nur als Text angezeigt)
const cleanName = text => String(text || '').replace(/[\u0000-\u001f<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, 16);
const stats = Object.assign({ wins: 0, losses: 0 }, store.get('stats', {}));

/* ---------- Schiffsmodelle (SVG, waagerecht gezeichnet, Bug rechts) ---------- */
function hullPath(L) {
  return `M10 50C10 26 22 21 44 21L${L - 90} 21C${L - 42} 21 ${L - 14} 36 ${L - 4} 50` +
         `C${L - 14} 64 ${L - 42} 79 ${L - 90} 79L44 79C22 79 10 74 10 50Z`;
}
function deckPath(L) {
  return `M22 50C22 34 30 31 48 31L${L - 96} 31C${L - 58} 31 ${L - 34} 41 ${L - 24} 50` +
         `C${L - 34} 59 ${L - 58} 69 ${L - 96} 69L48 69C30 69 22 66 22 50Z`;
}
function subHullPath(L) {
  return `M8 50C8 35 26 31 56 31L${L - 46} 31C${L - 18} 31 ${L - 6} 40 ${L - 6} 50` +
         `C${L - 6} 60 ${L - 18} 69 ${L - 46} 69L56 69C26 69 8 65 8 50Z`;
}
const turret = (x, dir = 1) => {
  const bx = dir > 0 ? 0 : -36;
  return `<g transform="translate(${x} 50)"><rect x="${bx}" y="-7" width="36" height="4" rx="2" class="barrel"/>` +
         `<rect x="${bx}" y="3" width="36" height="4" rx="2" class="barrel"/><circle r="13" class="turret"/></g>`;
};
const bridge = (x, w) =>
  `<rect x="${x}" y="35" width="${w}" height="30" rx="7" class="sup"/>` +
  `<rect x="${x + w - 12}" y="40" width="5" height="20" rx="2" class="win"/>` +
  `<rect x="${x + 8}" y="47" width="${w - 26}" height="6" rx="3" class="accent"/>`;
const funnel = x =>
  `<ellipse cx="${x}" cy="50" rx="11" ry="9" class="funnel"/><ellipse cx="${x}" cy="50" rx="6" ry="4.5" class="funnel-in"/>`;

const SHIP_ART = [
  // Schlachtschiff
  L => `<path d="${hullPath(L)}" class="hull"/><path d="${deckPath(L)}" class="deck"/>` +
       turret(125, -1) + funnel(205) + bridge(238, 72) + `<circle cx="276" cy="42" r="3" class="mast"/>` +
       turret(352) + turret(410),
  // Kreuzer
  L => `<path d="${hullPath(L)}" class="hull"/><path d="${deckPath(L)}" class="deck"/>` +
       turret(100, -1) + funnel(168) + bridge(198, 64) + turret(318),
  // Fregatte
  L => `<path d="${hullPath(L)}" class="hull"/><path d="${deckPath(L)}" class="deck"/>` +
       `<circle cx="72" cy="50" r="17" class="heli"/><path d="M65 42v16M79 42v16M65 50h14" class="heli-h"/>` +
       bridge(128, 66) + `<circle cx="160" cy="42" r="3" class="mast"/>` + turret(234),
  // Zerstörer
  L => `<path d="${hullPath(L)}" class="hull"/><path d="${deckPath(L)}" class="deck"/>` +
       `<rect x="50" y="41" width="44" height="7" rx="3.5" class="tube"/><rect x="50" y="52" width="44" height="7" rx="3.5" class="tube"/>` +
       funnel(118) + bridge(142, 56) + turret(236),
  // U-Boot
  L => `<path d="M16 50h-8M20 38l-9-5M20 62l-9 5" class="fin"/><path d="${subHullPath(L)}" class="hull"/>` +
       `<path d="M40 50H${L - 30}" class="seam"/><rect x="86" y="39" width="42" height="22" rx="11" class="sup"/>` +
       `<rect x="96" y="47" width="22" height="6" rx="3" class="accent"/><circle cx="122" cy="50" r="3" class="mast"/>`,
];

function shipSVG(f, horiz) {
  const L = FLEET[f].len * 100;
  // Wellenschlag rund um den Rumpf, darüber das eigentliche Schiff
  const foam = `<path d="${f === 4 ? subHullPath(L) : hullPath(L)}" class="foam"/>`;
  const art = foam + SHIP_ART[f](L);
  return horiz
    ? `<svg viewBox="0 0 ${L} 100" preserveAspectRatio="none" aria-hidden="true">${art}</svg>`
    : `<svg viewBox="0 0 100 ${L}" preserveAspectRatio="none" aria-hidden="true"><g transform="translate(100 0) rotate(90)">${art}</g></svg>`;
}

// Für Texte wie „Gegner versenkt dein/deinen/deine …“
const POSSESSIVE = { 'Schlachtschiff': 'dein', 'Kreuzer': 'deinen', 'Fregatte': 'deine', 'Zerstörer': 'deinen', 'U-Boot': 'dein' };

const ICONS = {
  sonar: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="2"/><path d="M7.8 7.8a6 6 0 0 0 0 8.4M16.2 7.8a6 6 0 0 1 0 8.4M4.9 4.9a10 10 0 0 0 0 14.2M19.1 4.9a10 10 0 0 1 0 14.2"/></svg>',
  torpedo: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="9.5" width="13" height="5" rx="2.5"/><path d="M16 12l5-3.5v7zM6 9.5V7M6 14.5V17"/></svg>',
  salvo: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="2.2"/><circle cx="12" cy="4.8" r="2.2"/><circle cx="12" cy="19.2" r="2.2"/><circle cx="4.8" cy="12" r="2.2"/><circle cx="19.2" cy="12" r="2.2"/></svg>',
  double: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="8" cy="12" r="4.6"/><circle cx="16" cy="12" r="4.6"/><path d="M8 9.6v4.8M5.6 12h4.8M16 9.6v4.8M13.6 12h4.8"/></svg>',
  crate: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="7" width="16" height="12" rx="1.5"/><path d="M4 11h16M12 7v12M8 7l2-3h4l2 3"/></svg>',
};

/* ---------- Lichtreflexe im Wasser ---------- */
// Einmal beim Start als nahtlos kachelbare Textur berechnet, danach nur per CSS verschoben (schont den Akku).
function makeCausticTexture() {
  try {
    const N = 256, TAU = Math.PI * 2;
    const cv = document.createElement('canvas');
    cv.width = cv.height = N;
    const ctx = cv.getContext('2d');
    const img = ctx.createImageData(N, N);
    const d = img.data;
    // Zellmuster (wie Lichtnetz am Grund eines Pools): helle Linien zwischen Zufallspunkten
    let seed = 7;
    const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const pts = Array.from({ length: 16 }, () => [rnd() * N, rnd() * N]);
    const wrap = v => { v = Math.abs(v) % N; return Math.min(v, N - v); };
    for (let y = 0; y < N; y++) {
      for (let x = 0; x < N; x++) {
        // leichte Verzerrung, damit die Linien wellig wirken (periodisch -> nahtlos)
        const wx = x + 6 * Math.sin(TAU * (3 * y) / N + 1.3);
        const wy = y + 6 * Math.sin(TAU * (3 * x) / N + 0.4);
        let f1 = 1e9, f2 = 1e9;
        for (const [px, py] of pts) {
          const dx = wrap(wx - px), dy = wrap(wy - py);
          const dist = Math.sqrt(dx * dx + dy * dy);
          if (dist < f1) { f2 = f1; f1 = dist; } else if (dist < f2) f2 = dist;
        }
        const e = f2 - f1;
        const line = Math.exp(-(e * e) / 9) + 0.25 * Math.exp(-(e * e) / 60);
        const k = (y * N + x) * 4;
        d[k] = 180; d[k + 1] = 230; d[k + 2] = 244; d[k + 3] = Math.min(255, Math.round(line * 150));
      }
    }
    ctx.putImageData(img, 0, 0);

    // Weichzeichnen ohne Nahtstellen: 3×3 Kacheln weichzeichnen, Mitte ausschneiden
    const big = document.createElement('canvas');
    big.width = big.height = N * 3;
    const bctx = big.getContext('2d');
    if ('filter' in bctx) bctx.filter = 'blur(1.4px)';
    for (let ty = 0; ty < 3; ty++) for (let tx = 0; tx < 3; tx++) bctx.drawImage(cv, tx * N, ty * N);
    ctx.clearRect(0, 0, N, N);
    ctx.drawImage(big, N, N, N, N, 0, 0, N, N);
    return cv.toDataURL('image/png');
  } catch (e) {
    return null;
  }
}

const causticUrl = makeCausticTexture();
if (causticUrl) document.documentElement.style.setProperty('--caustic', `url(${causticUrl})`);

/* ---------- Spielzustand ---------- */
const state = {
  mode: null,          // ai | local | online
  phase: 'menu',       // menu | lobby | setup | wait | play | over
  sides: [],           // 2 oder 3 Spieler; online in Platz-Reihenfolge (Ersteller = 0)
  me: 0,               // wessen Sicht gezeigt wird (zu zweit am Handy: wer gerade dran ist)
  view: 1,             // welcher Gegner im oberen Feld zu sehen ist (= Ziel beim eigenen Zug)
  turn: 0,             // wer am Zug ist
  busy: false,
  gameId: 0,           // verhindert, dass alte, verzögerte Abläufe in ein neues Spiel feuern
  selected: 0,
  horiz: true,
  armed: null,         // gewähltes Power-up
  axis: 'row',         // Torpedo-Richtung
  pending: null,       // Touch: erstes Antippen zeigt Vorschau, zweites löst aus
  hover: -1,
  rules: { powerups: true, bonusShot: true },
  lastFoeText: '',
  handoverFn: null,
  net: null,           // Online-Sitzung
};

function makeSide(name, kind) {
  return {
    name, kind,                 // kind: human | ai | remote
    board: createBoard(),       // online bei anderen: nur das, was man über ihr Feld weiß
    inv: emptyInventory(),
    shots: 0, hits: 0,
    lastIn: -1,                 // zuletzt beschossenes Feld auf diesem Brett
    sonarMarks: [],             // eigene Sonar-Ergebnisse {target, i, count}
    mem: {},                    // Computer: Gedächtnis je Ziel
    out: false,                 // ausgeschieden
  };
}

const meSide = () => state.sides[state.me];
const foeSide = () => state.sides[state.view];
const alive = () => state.sides.map((s, k) => k).filter(k => !state.sides[k].out);
const foesOf = a => alive().filter(k => k !== a);
const nextAlive = a => {
  for (let k = 1; k <= state.sides.length; k++) {
    const j = (a + k) % state.sides.length;
    if (!state.sides[j].out) return j;
  }
  return a;
};
// Name für Texte über Spieler a, aus Sicht des Betrachters
const nameOf = a => {
  if (state.mode !== 'ai' || state.sides.length > 2) return state.sides[a].name;
  return state.mode === 'ai' ? 'Computer' : 'Gegner';
};
// Oberes Feld auf einen gültigen Gegner stellen
function ensureView() {
  const foes = foesOf(state.me);
  if (!foes.includes(state.view)) state.view = foes.length ? foes[0] : (state.me + 1) % state.sides.length;
}

/* ---------- DOM ---------- */
const $ = id => document.getElementById(id);
const el = {
  game: $('game'),
  menuPanel: $('menuPanel'),
  optPowerups: $('optPowerups'),
  optPlayers: $('optPlayers'),
  turnBar: $('turnBar'),
  nameInput: $('nameInput'),
  setupName: $('setupName'),
  setupNameRow: $('setupNameRow'),
  modeOnline: $('modeOnline'),
  onlineHint: $('onlineHint'),
  lobbyStart: $('lobbyStart'),
  lobbyWait: $('lobbyWait'),
  lobbyStatus: $('lobbyStatus'),
  codeInput: $('codeInput'),
  codeShow: $('codeShow'),
  btnHost: $('btnHost'),
  btnJoin: $('btnJoin'),
  btnShare: $('btnShare'),
  btnLobbyBack: $('btnLobbyBack'),
  status: $('status'),
  statusText: $('statusText'),
  powerBar: $('powerBar'),
  ownWrap: $('ownWrap'),
  ownArea: $('ownArea'),
  ownCover: $('ownCover'),
  btnCover: $('btnCover'),
  coverLabel: $('coverLabel'),
  enemyWrap: $('enemyWrap'),
  ownBoard: $('ownBoard'),
  enemyBoard: $('enemyBoard'),
  ownFleet: $('ownFleet'),
  enemyFleet: $('enemyFleet'),
  ownTitle: $('ownTitle'),
  enemyTitle: $('enemyTitle'),
  setupTitle: $('setupTitle'),
  picker: $('shipPicker'),
  rotateLabel: $('rotateLabel'),
  btnRotate: $('btnRotate'),
  btnRandom: $('btnRandom'),
  btnClear: $('btnClear'),
  btnStart: $('btnStart'),
  btnMenu: $('btnMenu'),
  score: $('score'),
  handover: $('handover'),
  handoverTitle: $('handoverTitle'),
  handoverText: $('handoverText'),
  btnHandover: $('btnHandover'),
  toast: $('toast'),
  btnSettings: $('btnSettings'),
  settingsDlg: $('settingsDlg'),
  record: $('record'),
  btnResetStats: $('btnResetStats'),
  endDlg: $('endDlg'),
  endTitle: $('endTitle'),
  endText: $('endText'),
  endFair: $('endFair'),
  btnAgain: $('btnAgain'),
  confetti: $('confetti'),
};

// Alles wird fest ins Raster gesetzt, damit Schiffe und Effekte darüber liegen können
function gridPlace(node, r, c, rowSpan = 1, colSpan = 1) {
  node.style.gridRow = `${r + 2} / span ${rowSpan}`;
  node.style.gridColumn = `${c + 2} / span ${colSpan}`;
}
// 3×3-Gebiet um ein Feld (am Rand abgeschnitten)
function gridPlaceArea(node, i) {
  const r0 = Math.max(0, rowOf(i) - 1), r1 = Math.min(SIZE - 1, rowOf(i) + 1);
  const c0 = Math.max(0, colOf(i) - 1), c1 = Math.min(SIZE - 1, colOf(i) + 1);
  gridPlace(node, r0, c0, r1 - r0 + 1, c1 - c0 + 1);
}

function buildBoard(container, onCell, onHover, withRadar = false) {
  container.innerHTML = '';
  const add = (cls, text, row, col) => {
    const d = document.createElement('div');
    d.className = cls;
    if (text !== '') d.textContent = text;
    d.style.gridRow = row;
    d.style.gridColumn = col;
    container.appendChild(d);
    return d;
  };
  add('lbl', '', 1, 1);
  for (let c = 0; c < SIZE; c++) add('lbl', LETTERS[c], 1, c + 2);
  for (let r = 0; r < SIZE; r++) add('lbl', r + 1, r + 2, 1);

  const water = add('water', '', '2 / span 10', '2 / span 10');
  water.setAttribute('aria-hidden', 'true');
  water.innerHTML = '<div class="caustic c1"></div><div class="caustic c2"></div><div class="sheen"></div>';

  if (withRadar) add('radar', '', '2 / span 10', '2 / span 10').setAttribute('aria-hidden', 'true');

  const cells = [];
  for (let r = 0; r < SIZE; r++) {
    for (let c = 0; c < SIZE; c++) {
      const i = idx(r, c);
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'cell';
      b.setAttribute('aria-label', coord(i));
      gridPlace(b, r, c);
      // Ebene für Rauch, Blasen, Wellenringe, Kisten (versetzt, damit nicht alles im Takt pulsiert)
      const m = document.createElement('i');
      m.className = 'm';
      m.style.setProperty('--rd', (-((i * 0.37) % 3.2)).toFixed(2) + 's');
      b.appendChild(m);
      b.addEventListener('click', e => onCell(i, e));
      b.addEventListener('pointerenter', e => { if (e.pointerType === 'mouse') onHover(i); });
      container.appendChild(b);
      cells.push(b);
    }
  }
  container.addEventListener('pointerleave', () => onHover(-1));
  container._ships = new Map();
  return cells;
}

const ownCells = buildBoard(el.ownBoard, onOwnCell, onOwnHover);

// Gegnerfelder: bei 2 Spielern eins, bei 3 Spielern zwei (alle gleichzeitig sichtbar)
const slots = [
  { wrap: el.enemyWrap, board: el.enemyBoard, fleet: el.enemyFleet, title: el.enemyTitle },
  { wrap: $('enemyWrap2'), board: $('enemyBoard2'), fleet: $('enemyFleet2'), title: $('enemyTitle2') },
];
slots.forEach((s, k) => {
  s.cells = buildBoard(s.board, (i, e) => onEnemyCell(i, e, k), i => onEnemyHover(i, k), true);
  // Antippen des Kopfes eines kleinen Feldes macht es ebenfalls zum Ziel
  s.wrap.querySelector('.board-head').addEventListener('click', () => selectSlot(k));
});

// Wer sitzt in welchem Gegnerfeld? (Reihenfolge der Plätze, ohne mich)
const others = () => state.sides.map((s, k) => k).filter(k => k !== state.me);
const slotOf = a => others().indexOf(a);
const boardElOf = a => (a === state.me ? el.ownBoard : slotOf(a) >= 0 ? slots[slotOf(a)].board : null);
const wrapOf = a => (a === state.me ? el.ownWrap : slotOf(a) >= 0 ? slots[slotOf(a)].wrap : null);

/* ---------- 3D-Ansicht (view3d.js); ohne WebGL oder ohne Bibliothek bleibt es bei 2D ---------- */
const views = { own: null };
if (can3D) {
  try {
    views.own = new Board3D(el.ownArea, { onCell: onOwnCell, onHover: onOwnHover });
    slots.forEach((s, k) => {
      s.view = new Board3D(s.wrap, { onCell: (i, e) => onEnemyCell(i, e, k), onHover: i => onEnemyHover(i, k) });
    });
  } catch (e) {
    views.own = null;
  }
}
const use3D = () => Boolean(views.own && slots[1].view && settings.view3d);
const viewOf = boardEl => (boardEl === el.ownBoard ? views.own : (slots.find(s => s.board === boardEl) || {}).view);

/* ---------- Effekte ---------- */
function fx(boardEl, i, type, duration = 900, area = false) {
  if (REDUCED || !boardEl) return;
  if (use3D()) {
    const v = viewOf(boardEl);
    if (v) v.effect(type, i, area);
    return;
  }
  const d = document.createElement('div');
  d.className = 'fx ' + type;
  if (area) gridPlaceArea(d, i); else gridPlace(d, rowOf(i), colOf(i));
  if (type.startsWith('boom')) {
    for (let k = 0; k < 8; k++) {                       // Funken in alle Richtungen
      const s = document.createElement('i');
      s.className = 'spark';
      s.style.setProperty('--a', (k * 45 + Math.random() * 30) + 'deg');
      s.style.setProperty('--dist', (650 + Math.random() * 500) + '%');
      d.appendChild(s);
    }
  } else if (type === 'splash') {
    const col = document.createElement('i');            // Wassersäule und Tropfen nach oben
    col.className = 'column';
    d.appendChild(col);
    for (let k = 0; k < 6; k++) {
      const s = document.createElement('i');
      s.className = 'drop';
      s.style.setProperty('--a', (-150 + k * 24 + Math.random() * 10) + 'deg');
      s.style.setProperty('--dist', (450 + Math.random() * 350) + '%');
      d.appendChild(s);
    }
  } else if (type === 'cratepop') {
    d.innerHTML = ICONS.crate;
  }
  boardEl.appendChild(d);
  setTimeout(() => d.remove(), duration);
}

function impactFx(boardEl, r) {
  if (r.result === 'miss') {
    fx(boardEl, r.i, 'splash');
    if (r.crate) fx(boardEl, r.i, 'cratepop', 1400);
  } else if (r.result === 'hit') {
    fx(boardEl, r.i, 'boom');
  } else if (r.result === 'sunk') {
    r.ship.cells.forEach((c, k) => setTimeout(() => fx(boardEl, c, 'boom big', 1000), k * 90));
  }
}

async function impactSequence(boardEl, action, results) {
  if (action.type === 'torpedo') {
    // Kielwasser des Torpedos bis zum Einschlag
    const path = torpedoPath(action.axis, action.index, action.from);
    const last = results.length ? results[results.length - 1].i : path[path.length - 1];
    for (const i of path) {
      fx(boardEl, i, 'wake', 800);
      if (T.step) await wait(T.step);
      if (i === last) break;
    }
  }
  results.forEach((r, k) => {
    const delay = action.type === 'salvo' ? k * 110 : 0;
    setTimeout(() => impactFx(boardEl, r), delay);
  });
  if (action.type === 'salvo' && !REDUCED) await wait(results.length * 110);
}

function shake(wrap) {
  if (REDUCED) return;
  if (use3D()) {
    const v = wrap === el.ownWrap ? views.own : (slots.find(s => s.wrap === wrap) || {}).view;
    if (v) v.shake();
    return;
  }
  wrap.classList.remove('shake');
  void wrap.offsetWidth;
  wrap.classList.add('shake');
  setTimeout(() => wrap.classList.remove('shake'), 500);
}

function vibrate(pattern) {
  try { if (navigator.vibrate) navigator.vibrate(pattern); } catch (e) { /* egal */ }
}

function confetti() {
  if (REDUCED) return;
  const colors = ['#c2375b', '#9e2a47', '#ebe8e4', '#8d929c', '#4f9d75'];
  el.confetti.innerHTML = '';
  for (let k = 0; k < 60; k++) {
    const p = document.createElement('i');
    p.style.left = Math.random() * 100 + 'vw';
    p.style.background = pick(colors);
    p.style.setProperty('--x', (Math.random() * 30 - 15) + 'vw');
    p.style.setProperty('--r', (Math.random() * 900 - 450) + 'deg');
    p.style.setProperty('--t', (1.6 + Math.random() * 1.4) + 's');
    p.style.setProperty('--d', (Math.random() * 0.5) + 's');
    el.confetti.appendChild(p);
  }
  setTimeout(() => { el.confetti.innerHTML = ''; }, 3800);
}

let toastTimer = null;
function showToast(text, ms = 2400) {
  el.toast.textContent = text;
  el.toast.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.toast.classList.remove('show'), ms);
}

/* ---------- Darstellung ---------- */
const SHOT_CLASS = { [MISS]: 'miss', [HIT]: 'hit', [SUNK]: 'sunk', [AUTO]: 'auto' };
const SHOT_LABEL = { [MISS]: ', Wasser', [AUTO]: ', Wasser', [HIT]: ', Treffer', [SUNK]: ', versenkt' };

function renderCells(cells, board, last, marks) {
  cells.forEach((b, i) => {
    const shot = board.shots[i];
    let cls = 'cell' + (SHOT_CLASS[shot] ? ' ' + SHOT_CLASS[shot] : ' open');
    if (board.found.has(i)) cls += ' crate';
    if (i === last) cls += ' last';
    const extra = marks.get(i);
    if (extra) cls += ' ' + extra;
    if (b.className !== cls) b.className = cls;
    b.setAttribute('aria-label', coord(i) + (SHOT_LABEL[shot] || '') + (board.found.has(i) ? ', Kiste' : ''));
  });
}

function shipLook(which, ship) {
  if (!ship) return null;
  if (ship.sunk) return 'wreck';
  if (which === 'own') return 'afloat';
  return state.phase === 'over' ? 'ghost' : null;   // Gegnerschiffe bleiben bis zum Versenken unsichtbar
}

function renderShips(boardEl, board, which) {
  const cache = boardEl._ships;
  FLEET.forEach((_, f) => {
    const ship = board.ships[f];
    const look = shipLook(which, ship);
    let node = cache.get(f);
    if (!look) {
      if (node) { node.remove(); cache.delete(f); }
      return;
    }
    const key = ship.cells.join(',');
    if (!node || node.dataset.key !== key) {
      if (node) node.remove();
      node = document.createElement('div');
      node.dataset.key = key;
      // Animation nur für frisch gesetzte Schiffe; beim Umschalten der Ansicht nicht erneut versenken
      node.dataset.anim = state.phase === 'setup' ? 'drop' : (look === 'wreck' && !state.freshSunk ? 'still' : '');
      node.innerHTML = shipSVG(f, ship.horiz);
      node.style.setProperty('--d', (-f * 0.7) + 's');
      gridPlace(node, rowOf(ship.cells[0]), colOf(ship.cells[0]), ship.horiz ? 1 : ship.len, ship.horiz ? ship.len : 1);
      boardEl.appendChild(node);
      cache.set(f, node);
    }
    let cls = `ship-model ${look}`;
    if (node.dataset.anim) cls += ' ' + node.dataset.anim;
    if (which === 'own' && state.phase === 'setup' && f === state.selected) cls += ' picked';
    if (node.className !== cls) node.className = cls;
  });
}

function renderSonar(boardEl, marks) {
  boardEl.querySelectorAll('.sonar-mark, .sonar-badge').forEach(n => n.remove());
  marks.forEach(m => {
    const area = document.createElement('div');
    area.className = 'sonar-mark' + (m.count ? '' : ' zero');
    gridPlaceArea(area, m.i);
    const badge = document.createElement('div');
    badge.className = 'sonar-badge' + (m.count ? '' : ' zero');
    badge.textContent = m.count;
    badge.title = `Sonar: ${plural(m.count, 'Schiffsteil', 'Schiffsteile')} im Gebiet`;
    gridPlace(badge, rowOf(m.i), colOf(m.i));
    boardEl.appendChild(area);
    boardEl.appendChild(badge);
  });
}

function renderFleet(container, board, inv) {
  container.innerHTML = '';
  FLEET.forEach((f, k) => {
    const s = board.ships[k];
    const sunk = s && s.sunk;
    const m = document.createElement('span');
    m.className = 'mini' + (sunk ? ' sunk' : '');
    m.title = f.name + (sunk ? ' (versenkt)' : '');
    for (let n = 0; n < f.len; n++) m.appendChild(document.createElement('i'));
    container.appendChild(m);
  });
  if (inv) {
    POWERUP_IDS.forEach(id => {
      if (!inv[id]) return;
      const chip = document.createElement('span');
      chip.className = 'inv-chip';
      chip.title = `${POWERUPS[id].name}: ${inv[id]}`;
      chip.innerHTML = ICONS[id] + `<b>${inv[id]}</b>`;
      container.appendChild(chip);
    });
  }
}

function renderPicker() {
  const board = meSide().board;
  el.picker.innerHTML = '';
  FLEET.forEach((s, f) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'ship-btn' + (state.selected === f ? ' selected' : '') + (board.ships[f] ? ' placed' : '');
    b.innerHTML = `<span class="name">${s.name} <span class="chk">✓</span></span>` +
                  `<span class="thumb ship-model">${shipSVG(f, true)}</span>`;
    b.querySelector('.thumb').style.width = (s.len * 18) + 'px';
    b.addEventListener('click', () => {
      state.selected = f;
      if (board.ships[f]) state.horiz = board.ships[f].horiz;
      render();
    });
    el.picker.appendChild(b);
  });
  el.rotateLabel.textContent = state.horiz ? 'Waagerecht' : 'Senkrecht';
  el.btnStart.disabled = !allPlaced(board);
}

/* Power-up-Leiste: einmal aufbauen, danach nur aktualisieren */
const powerButtons = {};
let axisButton = null, powerHint = null;
(function buildPowerBar() {
  const row = document.createElement('div');
  row.className = 'power-row';
  POWERUP_IDS.forEach(id => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'power-btn';
    b.dataset.id = id;
    b.innerHTML = ICONS[id] + `<span class="pname">${POWERUPS[id].name}</span><span class="count">0</span>`;
    b.addEventListener('click', () => armPowerup(id));
    row.appendChild(b);
    powerButtons[id] = b;
  });
  axisButton = document.createElement('button');
  axisButton.type = 'button';
  axisButton.className = 'btn axis-btn';
  axisButton.addEventListener('click', () => {
    state.axis = state.axis === 'row' ? 'col' : 'row';
    state.pending = null;
    render();
  });
  powerHint = document.createElement('p');
  powerHint.className = 'power-hint';
  el.powerBar.append(row, axisButton, powerHint);
})();

function renderPowerBar() {
  const show = state.rules.powerups && (state.phase === 'play' || state.phase === 'over');
  el.powerBar.hidden = !show;
  if (!show) return;
  const inv = meSide().inv;
  const active = canAct();
  POWERUP_IDS.forEach(id => {
    const b = powerButtons[id];
    b.querySelector('.count').textContent = inv[id];
    b.disabled = !active || inv[id] === 0;
    b.classList.toggle('has', inv[id] > 0);
    b.classList.toggle('armed', state.armed === id);
  });
  axisButton.hidden = state.armed !== 'torpedo';
  axisButton.textContent = state.axis === 'row' ? '↔ Torpedo läuft waagerecht' : '↕ Torpedo läuft senkrecht';
  powerHint.classList.toggle('armed', Boolean(state.armed));
  if (state.armed) {
    powerHint.textContent = state.pending
      ? 'Nochmal auf das markierte Ziel tippen zum Auslösen – oder ein anderes Ziel wählen.'
      : POWERUPS[state.armed].hint;
  } else {
    const total = POWERUP_IDS.reduce((s, id) => s + inv[id], 0);
    powerHint.textContent = total ? 'Power-up antippen, um es einzusetzen.' : 'Triff versteckte Kisten im Meer, um Power-ups zu bekommen.';
  }
}

function setStatus(text, mode) {
  el.statusText.textContent = text;
  el.status.classList.remove('mine', 'theirs');
  if (mode) el.status.classList.add(mode);
}

function flashStatus(text) {
  setStatus(text);
  el.status.classList.remove('flash');
  void el.status.offsetWidth;
  el.status.classList.add('flash');
}

function canAct() {
  return state.phase === 'play' && !state.busy && state.turn === state.me &&
         meSide().kind === 'human' && !meSide().out && !state.handoverFn &&
         state.view !== state.me && !foeSide().out;
}

const effectCells = action =>
  action.type === 'sonar' ? areaCells(action.i)
  : action.type === 'salvo' ? plusCells(action.i)
  : torpedoPath(action.axis, action.index, action.from);

function previewMaps() {
  const own = new Map(), enemy = new Map();
  if (!canAct() || !state.armed) return { own, enemy };
  const action = state.pending || (state.hover >= 0 ? actionFor(state.armed, state.hover) : null);
  if (action) effectCells(action).forEach(i => enemy.set(i, state.pending ? 'pv sure' : 'pv'));
  return { own, enemy };
}

function render() {
  el.game.dataset.phase = state.phase;
  el.game.dataset.mode = state.mode || '';
  if (state.sides.length < 2 || state.phase === 'menu' || state.phase === 'lobby') return;

  ensureView();
  const me = meSide();
  const pv = previewMaps();
  const three = use3D();
  const many = state.sides.length > 2;
  const playing = state.phase === 'play' || state.phase === 'over';
  const looks = (which, board) => FLEET.map((_, f) => shipLook(which, board.ships[f]));
  el.game.dataset.players = state.sides.length;
  el.game.classList.toggle('three', three);

  // Eigenes Feld verdecken (Sitznachbar soll nicht mitlesen): Dann sieht man das, was die Gegner auch
  // wissen – Treffer, Wasser, Wracks, Effekte –, nur unentdeckte Schiffe bleiben versteckt.
  // Beim Aufstellen und sobald ein Power-up gewählt ist, ist das Feld offen.
  const coverOn = isCovering();
  const covered = coverOn && !coverPeek;
  const ownLook = covered ? 'enemy' : 'own';
  // Sonar-Scans der Gegner auf meinem Feld
  const scansOnMe = state.sides.flatMap((s, k) => (k === state.me ? [] : s.sonarMarks.filter(m => m.target === state.me)));

  renderCells(ownCells, me.board, me.lastIn, pv.own);
  renderShips(el.ownBoard, me.board, ownLook);
  renderSonar(el.ownBoard, scansOnMe);
  el.ownBoard.classList.toggle('placing', state.phase === 'setup');
  el.ownWrap.classList.toggle('turn', state.phase === 'play' && state.turn === state.me);
  el.ownArea.classList.toggle('covered', coverOn);
  renderTurnBar();
  el.btnCover.hidden = !['play', 'over', 'wait'].includes(state.phase);
  el.btnCover.setAttribute('aria-pressed', String(Boolean(settings.coverOwn)));
  el.btnCover.classList.toggle('on', Boolean(settings.coverOwn));
  el.coverLabel.textContent = settings.coverOwn ? 'Aufdecken' : 'Verdecken';
  el.ownCover.hidden = !coverOn;
  el.ownCover.classList.toggle('peek', coverPeek);
  if (views.own) views.own.setEnabled(three);
  if (three) {
    views.own.update({
      board: me.board, which: ownLook, looks: looks(ownLook, me.board), last: me.lastIn, marks: pv.own,
      sonar: scansOnMe, phase: state.phase, selected: state.selected, radar: false, fresh: state.freshSunk,
      clickable: state.phase === 'setup',
    });
  }

  // Gegnerfelder: das Ziel ist groß, ein zweiter Gegner klein daneben
  const foes = others();
  slots.forEach((slot, k) => {
    const p = foes[k];
    slot.wrap.hidden = p === undefined;
    if (p === undefined) { if (slot.view) slot.view.setEnabled(false); return; }
    const s = state.sides[p];
    const isTarget = p === state.view;
    const marks = isTarget ? pv.enemy : new Map();
    const sonar = me.sonarMarks.filter(m => m.target === p);
    slot.wrap.classList.toggle('focus', many && isTarget);
    slot.wrap.classList.toggle('side', many && !isTarget);
    slot.wrap.classList.toggle('out', s.out);
    slot.wrap.classList.toggle('turn', state.phase === 'play' && state.turn === p);
    renderCells(slot.cells, s.board, s.lastIn, marks);
    renderShips(slot.board, s.board, 'enemy');
    renderSonar(slot.board, sonar);
    slot.board.classList.toggle('clickable', isTarget && canAct());
    slot.board.classList.toggle('scanning', state.phase === 'play' && !s.out);
    if (slot.view) slot.view.setEnabled(three);
    if (three) {
      slot.view.update({
        board: s.board, which: 'enemy', looks: looks('enemy', s.board), last: s.lastIn, marks,
        sonar, phase: state.phase, selected: -1, radar: state.phase === 'play' && !s.out && isTarget, fresh: state.freshSunk,
        clickable: isTarget && canAct(),
      });
    }
    renderFleet(slot.fleet, s.board, state.rules.powerups && playing ? s.inv : null);
    slot.title.textContent = nameOf(p) + (s.out ? ' – ausgeschieden' : many && isTarget && playing ? ' – Ziel' : '');
  });
  state.freshSunk = false;

  if (state.phase === 'setup') renderPicker();
  renderFleet(el.ownFleet, me.board, null);
  renderPowerBar();

  el.ownTitle.textContent = state.mode === 'local' ? `Deine Flotte (${me.name})` : 'Deine Flotte' + (me.out ? ' (versenkt)' : '');

  const quote = me.shots ? Math.round((me.hits / me.shots) * 100) : 0;
  const modeName = state.mode === 'ai'
    ? 'Computer: ' + { leicht: 'Leicht', normal: 'Normal', schwer: 'Schwer' }[settings.difficulty]
    : state.mode === 'local' ? 'Zu zweit' : 'Online';
  el.score.textContent = `Schüsse: ${me.shots} · Treffer: ${me.hits} · Quote: ${quote} % · ${modeName}`;
}

// Eigenes Feld verdecken: Knopf schaltet um, Abdeckung gedrückt halten zeigt kurz die Flotte
let coverPeek = false;
el.btnCover.addEventListener('click', () => {
  settings.coverOwn = !settings.coverOwn;
  store.set('settings', settings);
  coverPeek = false;
  render();
});
// Ist das eigene Feld gerade verdeckt? (nicht beim Aufstellen, nicht während ein Power-up gewählt ist)
const isCovering = () => Boolean(settings.coverOwn) && ['play', 'over', 'wait'].includes(state.phase) && !state.armed;
const setPeek = on => {
  if (coverPeek === on) return;
  coverPeek = on;
  if (!on && views.own) views.own.down = null;   // 3D-Feld hat das Loslassen nicht mitbekommen
  render();
};
// Gedrückt halten auf dem verdeckten Feld zeigt kurz die ganze Flotte
el.ownArea.addEventListener('pointerdown', e => {
  if (!isCovering()) return;
  try { el.ownArea.setPointerCapture(e.pointerId); } catch (err) { /* egal */ }
  setPeek(true);
}, true);
['pointerup', 'pointercancel', 'lostpointercapture'].forEach(t => el.ownArea.addEventListener(t, () => setPeek(false)));
el.ownArea.addEventListener('contextmenu', e => { if (isCovering()) e.preventDefault(); });   // langes Drücken: kein Menü

// Zugleiste: alle Spieler in Zugreihenfolge, wer dran ist, steht hervorgehoben da
function renderTurnBar() {
  const show = state.phase === 'play' || state.phase === 'over';
  el.turnBar.hidden = !show;
  if (!show) return;
  el.turnBar.innerHTML = '';
  state.sides.forEach((s, k) => {
    const pill = document.createElement('span');
    const active = state.phase === 'play' && k === state.turn && !s.out;
    pill.className = 'turn-pill' + (active ? ' active' : '') + (s.out ? ' out' : '') + (k === state.me ? ' me' : '');
    const name = document.createElement('b');
    name.textContent = k === state.me && state.mode !== 'local' ? 'Du' : s.name;
    pill.appendChild(name);
    if (active) {
      const tag = document.createElement('small');
      tag.textContent = 'am Zug';
      pill.appendChild(tag);
    }
    el.turnBar.appendChild(pill);
    if (k < state.sides.length - 1) {
      const arrow = document.createElement('i');
      arrow.className = 'turn-arrow';
      arrow.setAttribute('aria-hidden', 'true');
      el.turnBar.appendChild(arrow);
    }
  });
}

// Kleines Gegnerfeld antippen = neues Ziel
function selectSlot(k) {
  const p = others()[k];
  if (p === undefined || p === state.view || state.sides[p].out || state.phase !== 'play') return false;
  state.view = p;
  state.pending = null;
  render();
  return true;
}

/* ---------- Menü ---------- */
function renderMenu() {
  el.optPowerups.checked = settings.powerups;
  el.optPlayers.querySelectorAll('button').forEach(b => b.classList.toggle('active', Number(b.dataset.n) === settings.players));
  const ok = onlineAvailable();
  el.modeOnline.classList.toggle('off', !ok);
  el.onlineHint.textContent = ok ? 'Spielcode teilen, jeder am eigenen Handy' : 'Kommt bald – Server wird noch eingerichtet';
}

function showMenu() {
  leaveOnline();
  hideHandover();
  state.gameId++;
  state.mode = null;
  state.phase = 'menu';
  state.sides = [];
  setStatus('');
  renderMenu();
  render();
}

el.menuPanel.querySelectorAll('.mode-btn').forEach(b => b.addEventListener('click', () => startMode(b.dataset.mode)));

el.optPowerups.addEventListener('change', () => {
  settings.powerups = el.optPowerups.checked;
  store.set('settings', settings);
});

el.optPlayers.querySelectorAll('button').forEach(b => b.addEventListener('click', () => {
  settings.players = Number(b.dataset.n);
  store.set('settings', settings);
  renderMenu();
}));

function startMode(mode) {
  if (mode === 'online' && !onlineAvailable()) {
    showToast('Online-Modus ist noch nicht eingerichtet.');
    return;
  }
  if (mode === 'local' && settings.players === 3) showToast('Zu zweit an einem Handy gibt es nur mit 2 Spielern.');
  state.gameId++;
  state.mode = mode;
  state.rules = { powerups: settings.powerups, bonusShot: settings.bonusShot };
  if (mode === 'ai') {
    state.sides = settings.players === 3
      ? [makeSide('Du', 'human'), makeSide('Computer 1', 'ai'), makeSide('Computer 2', 'ai')]
      : [makeSide('Du', 'human'), makeSide('Computer', 'ai')];
    enterSetup(0);
  } else if (mode === 'local') {
    const names = settings.localNames || [];
    state.sides = [makeSide(names[0] || 'Spieler 1', 'human'), makeSide(names[1] || 'Spieler 2', 'human')];
    enterSetup(0);
  } else {
    state.sides = [];
    state.me = 0;
    state.phase = 'lobby';
    showLobbyStart();
    render();
  }
}

el.btnMenu.addEventListener('click', () => {
  if (state.phase === 'play' && !confirm('Laufendes Spiel verlassen?')) return;
  showMenu();
});

/* ---------- Aufstellen ---------- */
let hoverCell = -1;

function enterSetup(sideIdx, keepText) {
  state.me = sideIdx;
  state.phase = 'setup';
  state.busy = false;
  state.armed = null;
  state.pending = null;
  state.horiz = true;
  state.selected = nextUnplaced();
  const name = meSide().name;
  const local = state.mode === 'local';
  el.setupTitle.textContent = local ? `${name}: Flotte aufstellen` : 'Stell deine Flotte auf';
  // Zu zweit an einem Handy: jeder trägt beim Aufstellen seinen Namen ein
  el.setupNameRow.hidden = !local;
  if (local) el.setupName.value = /^Spieler \d$/.test(name) ? '' : name;
  if (local) el.setupName.placeholder = `Spieler ${sideIdx + 1}`;
  el.btnStart.textContent = state.mode === 'online' ? 'Bereit'
    : local && sideIdx === 0 ? 'Fertig – Handy weitergeben'
    : 'Spiel starten';
  if (!keepText) {
    setStatus(state.mode === 'local' ? `${name}, stell deine Flotte auf. Die andere Person schaut nicht hin!` : 'Stell deine Flotte auf.');
  }
  render();
  window.scrollTo({ top: 0, behavior: REDUCED ? 'auto' : 'smooth' });
}

function anchoredCells(i, len, horiz) {
  let r = rowOf(i), c = colOf(i);
  if (horiz) c = Math.min(c, SIZE - len);
  else r = Math.min(r, SIZE - len);
  return shipCells(r, c, len, horiz);
}

function nextUnplaced() {
  const ships = meSide().board.ships;
  const n = ships.findIndex(s => !s);
  return n === -1 ? state.selected : n;
}

function clearPreview() {
  ownCells.forEach(b => b.classList.remove('prev-ok', 'prev-bad'));
  if (views.own) views.own.setPreview(null);
}

function onOwnCell(i) {
  if (state.phase === 'play') {
    return;
  }
  if (state.phase !== 'setup') return;
  clearPreview();
  const board = meSide().board;
  const f = board.grid[i];
  if (f !== -1) {
    // Gesetztes Schiff wieder aufnehmen
    state.horiz = board.ships[f].horiz;
    removeShip(board, f);
    state.selected = f;
    setStatus(`${FLEET[f].name} aufgenommen – neu platzieren.`);
    render();
    return;
  }
  const sel = state.selected;
  const previous = board.ships[sel];
  if (previous) removeShip(board, sel); // ausgewähltes Schiff umsetzen
  const cells = anchoredCells(i, FLEET[sel].len, state.horiz);
  if (!canPlace(board, cells)) {
    if (previous) placeShip(board, sel, previous.cells, previous.horiz);
    flashStatus('Passt da nicht hin – Schiffe dürfen sich nicht berühren.');
    render();
    return;
  }
  placeShip(board, sel, cells, state.horiz);
  state.selected = nextUnplaced();
  setStatus(allPlaced(board) ? 'Alles aufgestellt – los geht’s!' : `Weiter mit: ${FLEET[state.selected].name}`);
  render();
}

function onOwnHover(i) {
  hoverCell = i;
  if (state.phase !== 'setup') return;
  clearPreview();
  const board = meSide().board;
  if (i < 0 || board.grid[i] !== -1) return;
  const sel = state.selected;
  // Vorschau ohne das ausgewählte Schiff selbst
  const saved = board.ships[sel];
  if (saved) removeShip(board, sel);
  const cells = anchoredCells(i, FLEET[sel].len, state.horiz);
  const ok = canPlace(board, cells);
  if (saved) placeShip(board, sel, saved.cells, saved.horiz);
  (cells || []).forEach(c => ownCells[c].classList.add(ok ? 'prev-ok' : 'prev-bad'));
  if (views.own && cells) views.own.setPreview(cells, ok);
}

el.btnRotate.addEventListener('click', () => {
  state.horiz = !state.horiz;
  render();
  if (hoverCell >= 0) onOwnHover(hoverCell);
});

el.btnRandom.addEventListener('click', () => {
  clearPreview();
  randomFleet(meSide().board);
  state.selected = 0;
  setStatus('Flotte zufällig aufgestellt. Passt? Dann los!');
  render();
});

el.btnClear.addEventListener('click', () => {
  clearPreview();
  clearBoard(meSide().board);
  state.selected = 0;
  setStatus('Stell deine Flotte auf.');
  render();
});

el.btnStart.addEventListener('click', finishSetup);

function finishSetup() {
  const side = meSide();
  if (state.phase !== 'setup' || !allPlaced(side.board)) return;
  clearPreview();
  resetShots(side.board);
  if (state.rules.powerups) placeCrates(side.board);

  if (state.mode === 'ai') {
    state.sides.forEach(s => {
      if (s.kind !== 'ai') return;
      s.board = createBoard();
      randomFleet(s.board);
      if (state.rules.powerups) placeCrates(s.board);
    });
    startPlay(0);
  } else if (state.mode === 'local') {
    side.name = cleanName(el.setupName.value) || `Spieler ${state.me + 1}`;
    settings.localNames = state.sides.map(s => s.name);
    store.set('settings', settings);
    const [p1, p2] = state.sides;
    if (state.me === 0) {
      showHandover(`${p2.name} ist dran`, `Gib das Handy an ${p2.name} zum Aufstellen der Flotte. ${p1.name} bitte nicht hinschauen.`, `Ich bin ${p2.name}`, () => enterSetup(1));
    } else {
      showHandover(`${p1.name} beginnt`, `Gib das Handy an ${p1.name}. ${p2.name} bitte nicht hinschauen.`, `Ich bin ${p1.name}`, () => startPlay(0));
    }
  } else {
    onlineReady();
  }
}

/* ---------- Weitergeben (zu zweit an einem Handy) ---------- */
function showHandover(title, text, button, fn) {
  el.handoverTitle.textContent = title;
  el.handoverText.textContent = text;
  el.btnHandover.textContent = button;
  state.handoverFn = fn;
  el.handover.hidden = false;
  render();
}

function hideHandover() {
  el.handover.hidden = true;
  state.handoverFn = null;
}

el.btnHandover.addEventListener('click', () => {
  const fn = state.handoverFn;
  hideHandover();
  if (fn) fn();
});

/* ---------- Spielablauf ---------- */
function startPlay(first) {
  state.gameId++;
  state.phase = 'play';
  state.turn = first;
  state.busy = false;
  state.armed = null;
  state.pending = null;
  state.lastFoeText = '';
  state.sides.forEach(s => {
    s.shots = 0;
    s.hits = 0;
    s.lastIn = -1;
    s.sonarMarks = [];
    s.inv = emptyInventory();
    s.mem = {};
    s.out = false;
    s.lastTarget = null;
    s.extra = 0;
  });
  if (state.mode === 'local') state.me = first;
  state.view = -1;
  ensureView();
  const mine = first === state.me;
  setStatus(mine ? 'Du bist dran – tippe ein Feld beim Gegner an.' + targetHint() : `${nameOf(first)} beginnt …`, mine ? 'mine' : 'theirs');
  render();
  el.enemyWrap.scrollIntoView({ behavior: REDUCED ? 'auto' : 'smooth', block: 'nearest' });
  if (state.sides[first].kind === 'ai') scheduleAi(T.between + 300);
}

const targetHint = () => (foesOf(state.me).length > 1 ? ' Ziel wechseln: kleines Feld antippen.' : '');

function actionFor(type, i) {
  const board = foeSide().board;
  const action = type === 'torpedo' ? torpedoTarget(i, state.axis) : { type, i };
  action.target = state.view;
  if (type === 'sonar') return action;
  // Nur auslösen, wenn dabei noch unbekannte Felder getroffen werden können
  return effectCells(action).some(c => board.shots[c] === NONE) ? action : null;
}

function armPowerup(id) {
  if (!canAct() || meSide().inv[id] === 0) return;
  if (id === 'double') { submitMove(state.me, { type: 'double', target: state.me }); return; }   // wirkt sofort
  state.armed = state.armed === id ? null : id;
  state.pending = null;
  render();
}

function onEnemyHover(i, k = 0) {
  // Vorschau nur auf dem Feld des aktuellen Ziels
  state.hover = others()[k] === state.view ? i : -1;
  if (state.armed && canAct()) render();
}

function onEnemyCell(i, e, k = 0) {
  if (others()[k] !== state.view) { selectSlot(k); return; }   // kleines Feld: erst zum Ziel machen
  if (!canAct()) return;
  if (state.armed) {
    const action = actionFor(state.armed, i);
    if (!action) { flashStatus('Dort gibt es nichts mehr zu treffen – wähle ein anderes Ziel.'); return; }
    // Maus: Vorschau gab es schon beim Darüberfahren. Touch: erst Vorschau, zweites Tippen löst aus.
    const direct = e && e.pointerType === 'mouse';
    if (!direct && JSON.stringify(action) !== JSON.stringify(state.pending)) {
      state.pending = action;
      render();
      return;
    }
    submitMove(state.me, action);
    return;
  }
  if (foeSide().board.shots[i] !== NONE) return;
  submitMove(state.me, { type: 'shot', i, target: state.view });
}

// Zug ausführen: lokal sofort, online über das gemeinsame Zug-Protokoll
function submitMove(a, action) {
  if (state.mode === 'online') return onlineSubmit(action);
  const def = state.sides[action.target];
  return applyMove(a, action, () => resolveAttack(def.board, action));
}

// Gemeinsamer Ablauf eines Zuges für alle Modi. resolve() liefert das Ergebnis (lokal berechnet oder empfangen).
async function applyMove(a, action, resolve) {
  const game = state.gameId;
  const atk = state.sides[a];
  state.armed = null;
  state.pending = null;
  state.busy = true;
  if (action.type === 'leave') { applyLeave(a); return; }
  if (action.type === 'double') { applyDouble(a); return; }

  if (action.type !== 'shot') atk.inv[action.type] = Math.max(0, atk.inv[action.type] - 1);
  render();

  await preFx(a, action);
  if (game !== state.gameId) return;
  const res = await resolve();
  if (!res || game !== state.gameId) return;
  await present(a, action, res);
}

async function preFx(a, action) {
  const target = boardElOf(action.target);
  const mine = a === state.me;
  if (action.type === 'shot') {
    fx(target, action.i, mine ? 'incoming' : 'aim', (mine ? T.incoming : T.aim) + 60);
    await wait(mine ? T.incoming : T.aim);
  } else if (action.type === 'salvo') {
    fx(target, action.i, 'aim', T.aim + 60);
    await wait(T.aim);
  } else if (action.type === 'torpedo') {
    const first = torpedoPath(action.axis, action.index, action.from)[0];
    fx(target, first, 'launch', 700);
    await wait(T.aim / 2);
  } else if (action.type === 'sonar') {
    fx(target, action.i, 'ping', 1300, true);
    await wait(T.aim);
  }
}

// Text zu einem Angriff – aus Sicht von „viewer“ (Angreifer, Beschossener oder Zuschauer)
function describeAttack(a, d, action, results, sunkNames, crates, viewer) {
  const A = nameOf(a), D = nameOf(d);
  const mine = viewer === a, atMe = viewer === d;
  const many = state.sides.length > 2;
  const last = results[results.length - 1];
  const hits = results.filter(r => r.result !== 'miss').length;
  let text;
  if (action.type === 'shot') {
    const c = coord(action.i);
    const pre = many ? `${D}, ` : '';
    if (!last || last.result === 'miss') {
      text = mine ? `${pre}${c}: Wasser.` : atMe ? `${A} schießt auf ${c}: Wasser.` : `${A} schießt bei ${D} auf ${c}: Wasser.`;
    } else if (last.result === 'hit') {
      text = mine ? `${pre}${c}: Treffer!` : atMe ? `${A} trifft dich auf ${c}!` : `${A} trifft ${D} auf ${c}!`;
    } else {
      const ship = last.ship.name;
      text = mine ? `${pre}${c}: ${ship} versenkt!` : atMe ? `${A} versenkt ${POSSESSIVE[ship]} ${ship} (${c})!` : `${A} versenkt ${ship} von ${D} (${c})!`;
    }
  } else if (action.type === 'salvo') {
    const c = coord(action.i);
    const what = hits ? plural(hits, 'Treffer', 'Treffer') : 'nur Wasser';
    text = mine ? `Streufeuer auf ${many ? D + ', ' : ''}${c}: ${what}.` : atMe ? `${A} setzt Streufeuer auf ${c} ein: ${what}.` : `${A} setzt Streufeuer bei ${D} ein: ${what}.`;
  } else {
    const hit = last && last.result !== 'miss';
    if (mine) text = hit ? `Torpedo trifft auf ${coord(last.i)}!` : 'Torpedo läuft ins Leere.';
    else if (atMe) text = hit ? `${A} trifft dich mit einem Torpedo auf ${coord(last.i)}!` : `${A} feuert einen Torpedo – ins Leere.`;
    else text = hit ? `${A} trifft ${D} mit einem Torpedo!` : `${A} feuert einen Torpedo auf ${D} – ins Leere.`;
  }
  if (action.type !== 'shot' && sunkNames.length) {
    text += mine ? ` ${sunkNames.join(' und ')} versenkt!` : ` Versenkt: ${sunkNames.join(' und ')}.`;
  }
  if (crates.length) {
    text += mine ? ` Kiste gefunden: +1 ${crates.map(c => POWERUPS[c].name).join(', +1 ')}!` : ` ${A} findet eine Kiste.`;
  }
  return text;
}

// Ergebnis eines Angriffs zeigen und den Zug weitergeben
async function present(a, action, res) {
  const game = state.gameId;
  const d = action.target;
  const atk = state.sides[a], def = state.sides[d];
  const mine = a === state.me, atMe = d === state.me;

  if (action.type === 'sonar') {
    atk.sonarMarks.push({ target: d, i: res.sonar.i, count: res.sonar.count });
    if (atk.kind === 'ai') aiRemember(aiMem(atk, d), def.board, res.sonar);
    const c = coord(res.sonar.i), n = plural(res.sonar.count, 'Schiffsteil', 'Schiffsteile');
    setStatus(mine ? `Sonar um ${c}: ${n} im Gebiet. Du bist weiter dran.`
      : `${nameOf(a)} scannt ${atMe ? 'dein Feld' : 'bei ' + nameOf(d)} mit dem Sonar um ${c} (${n}).`, mine ? 'mine' : 'theirs');
    continueTurn(a);
    return;
  }

  await impactSequence(boardElOf(d), action, res.results);
  if (game !== state.gameId) return;

  const sunkNames = [], crates = [];
  let hits = 0;
  res.results.forEach(r => {
    atk.shots++;
    if (r.result !== 'miss') { atk.hits++; hits++; }
    if (r.result === 'sunk') sunkNames.push(r.ship.name);
    if (r.crate) { atk.inv[r.crate]++; crates.push(r.crate); }
  });
  def.lastIn = res.results.length ? res.results[res.results.length - 1].i : (action.i != null ? action.i : -1);
  if (sunkNames.length) state.freshSunk = true;

  if (hits && atMe) {
    shake(el.ownWrap);
    vibrate(sunkNames.length ? [80, 60, 120] : 60);
  } else if (hits && mine) {
    vibrate(sunkNames.length ? [40, 60, 90] : 35);
  }
  if (crates.length && mine) showToast(`Kiste gefunden: +1 ${crates.map(c => POWERUPS[c].name).join(', +1 ')}`);

  let text = describeAttack(a, d, action, res.results, sunkNames, crates, state.me);
  // Ausgeschieden?
  if (!def.out && allSunk(def.board)) {
    def.out = true;
    const rest = alive();
    if (rest.length <= 1) {
      setStatus(text, mine ? 'mine' : 'theirs');
      render();
      finish(rest.length ? rest[0] : a);
      return;
    }
    text += atMe ? ' Deine Flotte ist versenkt.' : ` ${nameOf(d)} ist ausgeschieden!`;
    if (atMe) showToast('Deine Flotte ist versenkt – du schaust jetzt zu.', 3500);
  }

  let keep = action.type === 'shot' && hits > 0 && state.rules.bonusShot;
  let extra = false;
  if (!keep && atk.extra > 0) { atk.extra--; keep = true; extra = true; }   // Doppelschuss
  if (keep) {
    if (sunkNames.length) await wait(T.sinkPause);
    if (game !== state.gameId) return;
    const more = extra ? (mine ? ' Doppelschuss: Du hast noch einen Schuss.' : ` ${nameOf(a)} hat noch einen Extraschuss …`)
      : (mine ? ' Du darfst nochmal.' : ` ${nameOf(a)} schießt nochmal …`);
    setStatus(text + more, mine ? 'mine' : 'theirs');
    continueTurn(a);
  } else {
    passTurn(a, text, describeAttack(a, d, action, res.results, sunkNames, crates, d));
  }
}

const aiDelay = () => (meSide().out ? Math.round(T.between / 2) : T.between);

// Gleiche Seite bleibt am Zug
function continueTurn(a) {
  const side = state.sides[a];
  state.busy = side.kind === 'ai';
  render();
  if (side.kind === 'ai') scheduleAi(aiDelay());
}

// Zug wechselt zum nächsten Spieler, der noch Schiffe hat
function passTurn(a, text, foeText) {
  const next = nextAlive(a);
  const nextSide = state.sides[next];
  state.turn = next;
  state.sides[a].extra = 0;                       // nicht genutzter Extraschuss verfällt
  Object.values(nextSide.mem).forEach(m => { m.sonarUsed = false; m.doubleUsed = false; });

  if (state.mode === 'local') {
    state.busy = true;
    state.lastFoeText = foeText;
    setStatus(text, 'mine');
    render();
    const game = state.gameId;
    setTimeout(() => {
      if (game !== state.gameId || state.phase !== 'play') return;
      showHandover(`${nextSide.name} ist dran`, `Gib das Handy an ${nextSide.name}.`, `Ich bin ${nextSide.name}`, () => {
        state.me = next;
        state.view = -1;
        state.busy = false;
        setStatus(`${state.lastFoeText} Du bist dran.`, 'mine');
        render();
      });
    }, T.handover);
    return;
  }

  const mineNext = next === state.me;
  setStatus(text + (mineNext ? ' Du bist dran.' + targetHint() : ` ${nameOf(next)} ist dran …`), mineNext ? 'mine' : 'theirs');
  state.busy = false;
  render();
  if (nextSide.kind === 'ai') scheduleAi(aiDelay() + 200);
}

// Doppelschuss: in diesem Zug einen Schuss extra (auch nach Wasser)
function applyDouble(a) {
  const side = state.sides[a];
  side.inv.double = Math.max(0, side.inv.double - 1);
  side.extra = (side.extra || 0) + 1;
  const mine = a === state.me;
  setStatus(mine ? 'Doppelschuss aktiv: Du hast in diesem Zug einen Schuss extra.' : `${nameOf(a)} setzt einen Doppelschuss ein.`,
    mine ? 'mine' : 'theirs');
  continueTurn(a);
}

// Online: jemand hat das Spiel verlassen (vom Ersteller als Zug verteilt, damit alle gleich weiterspielen)
function applyLeave(a) {
  const s = state.sides[a];
  s.out = true;
  s.left = true;
  showToast(`${s.name} hat das Spiel verlassen.`, 3500);
  const rest = alive();
  if (rest.length <= 1) {
    render();
    finish(rest.length ? rest[0] : state.me, true);
    return;
  }
  if (state.turn === a) {
    passTurn(a, `${s.name} hat das Spiel verlassen.`, '');
  } else {
    state.busy = false;
    render();
  }
}

/* ---------- Computer ---------- */
function aiMem(side, target) {
  if (!side.mem[target]) side.mem[target] = createAiMemory();
  return side.mem[target];
}

// Ziel des Computers: wer schon angeschossene Schiffe hat, wird weiter bearbeitet
function aiChooseTarget(a) {
  const foes = foesOf(a);
  const open = foes.filter(k => state.sides[k].board.shots.includes(HIT));
  const side = state.sides[a];
  if (open.includes(side.lastTarget)) return side.lastTarget;
  if (open.length) return pick(open);
  return pick(foes);
}

function scheduleAi(delay = T.between) {
  const game = state.gameId;
  setTimeout(() => aiTurn(game), delay);
}

async function aiTurn(game) {
  if (game !== state.gameId || state.phase !== 'play') return;
  const a = state.turn;
  const ai = state.sides[a];
  if (ai.kind !== 'ai' || ai.out) return;
  const target = aiChooseTarget(a);
  ai.lastTarget = target;
  const foe = state.sides[target];
  const mem = aiMem(ai, target);
  const action = state.rules.powerups
    ? aiDecide(foe.board, ai.inv, settings.difficulty, mem)
    : { type: 'shot', i: aiPickCell(foe.board, settings.difficulty, mem) };
  action.target = action.type === 'double' ? a : target;
  await submitMove(a, action);
}

/* ---------- Spielende ---------- */
function finish(winner, byLeave) {
  state.phase = 'over';
  state.busy = false;
  state.armed = null;
  const iWon = winner === state.me;
  const w = state.sides[winner];
  const many = state.sides.length > 2;

  if (state.mode === 'ai') {
    if (iWon) stats.wins++; else stats.losses++;
    store.set('stats', stats);
  }
  render();

  if (byLeave) {
    setStatus('Spiel beendet – die anderen haben das Spiel verlassen.');
    el.endFair.hidden = true;
    openEndDialog('Spiel beendet', 'Deine Mitspieler haben das Spiel verlassen.', 'Zum Menü', false, '');
    return;
  }

  const quote = s => (s.shots ? Math.round((s.hits / s.shots) * 100) : 0);
  let title, text;
  if (state.mode === 'local') {
    const [p1, p2] = state.sides;
    title = `${w.name} gewinnt!`;
    text = `${p1.name}: ${plural(p1.shots, 'Schuss', 'Schüsse')}, Quote ${quote(p1)} %. ` +
           `${p2.name}: ${plural(p2.shots, 'Schuss', 'Schüsse')}, Quote ${quote(p2)} %.`;
  } else {
    const me = meSide();
    title = iWon ? 'Gewonnen!' : many ? `${w.name} gewinnt` : 'Verloren';
    text = `${iWon ? (many ? 'Deine Flotte hat als einzige überlebt' : 'Alle gegnerischen Schiffe versenkt') : 'Deine Flotte ist gesunken'} – ` +
           `${plural(me.shots, 'Schuss', 'Schüsse')}, Trefferquote ${quote(me)} %.`;
    if (state.mode === 'ai') text += ` Bilanz: ${plural(stats.wins, 'Sieg', 'Siege')}, ${plural(stats.losses, 'Niederlage', 'Niederlagen')}.`;
  }
  setStatus(state.mode === 'local' ? `${w.name} gewinnt!` : iWon ? 'Gewonnen!' : `${title}.`);

  el.endFair.hidden = state.mode !== 'online';
  let again = 'Nochmal spielen';
  if (state.mode === 'online') {
    el.endFair.textContent = 'Flotten werden geprüft …';
    el.endFair.className = 'fair';
    onlineReveal();
    again = state.sides.some(s => s.left) ? 'Zum Menü' : 'Revanche';
  }
  openEndDialog(title, text, again, iWon || state.mode === 'local', iWon ? 'win' : 'lose');
}

let endAction = null;
function openEndDialog(title, text, againLabel, celebrate, tone) {
  el.endTitle.textContent = title;
  el.endTitle.className = tone || '';
  el.endText.textContent = text;
  el.btnAgain.textContent = againLabel;
  endAction = againLabel === 'Zum Menü' ? showMenu : playAgain;
  const game = state.gameId;
  if (celebrate) setTimeout(() => { if (game === state.gameId) confetti(); }, T.sinkPause);
  setTimeout(() => {
    if (game !== state.gameId) return;
    openDialog(el.endDlg);
  }, celebrate ? T.endDialog + 900 : T.endDialog);
}

function playAgain() {
  if (state.mode === 'ai') {
    const me = state.sides[0];
    resetShots(me.board);
    state.sides = state.sides.length > 2
      ? [me, makeSide('Computer 1', 'ai'), makeSide('Computer 2', 'ai')]
      : [me, makeSide('Computer', 'ai')];
    me.out = false;
    state.rules = { powerups: settings.powerups, bonusShot: settings.bonusShot };
    enterSetup(0, true);
    setStatus('Deine letzte Aufstellung ist noch da – anpassen oder direkt starten.');
  } else if (state.mode === 'local') {
    startMode('local');
  } else if (state.mode === 'online') {
    onlineRematch();
  }
}

/* ---------- Online ---------- */
// Alle Handys spielen dieselbe Zugliste ab: Jeder Zug hat eine Nummer und wird überall in gleicher
// Reihenfolge ausgeführt. Wer beschossen wird, wertet den Schuss mit seiner geheimen Flotte aus
// und verteilt das Ergebnis an alle. Fehlt jemandem ein Zug, fragt er nach („need“).
function newNetState(code, role, players) {
  return {
    code, role, players, link: null,
    roster: [], names: {}, seat: -1, configured: false,
    round: 1, ready: {}, myPayload: null, meReady: false, started: false, first: null,
    log: [], buffer: new Map(), pumping: false, resolving: false, waitingAct: null, sending: null,
    resultsBySeat: {}, reveals: {},
    leftTimers: {}, readyTimer: null, joinTimer: null, helloTimer: null, tickTimer: null, lastNeed: 0,
  };
}

function lobbyStatus(text) { el.lobbyStatus.textContent = text; }

function showLobbyStart() {
  el.lobbyStart.hidden = false;
  el.lobbyWait.hidden = true;
  lobbyStatus('');
  el.codeInput.value = '';
  el.nameInput.value = settings.name || '';
}

el.nameInput.addEventListener('input', () => {
  settings.name = cleanName(el.nameInput.value);
  store.set('settings', settings);
});

// Ohne Namen geht es online nicht los
function myOnlineName() {
  const name = cleanName(el.nameInput.value);
  if (!name) {
    lobbyStatus('Bitte gib zuerst deinen Namen ein.');
    el.nameInput.focus();
    return '';
  }
  settings.name = name;
  store.set('settings', settings);
  return name;
}

async function openLink(code, role, players) {
  leaveOnline();
  const n = state.net = newNetState(code, role, players);
  n.link = new OnlineLink(code, role, { message: onNetMessage, peers: onNetPeers, status: onNetStatus });
  try {
    await n.link.open();
  } catch (e) {
    if (state.net === n) state.net = null;
    lobbyStatus('Verbindung fehlgeschlagen. Prüfe dein Internet und versuche es nochmal.');
    return false;
  }
  return state.net === n;
}

el.btnHost.addEventListener('click', async () => {
  const myName = myOnlineName();
  if (!myName) return;
  const code = makeCode();
  el.btnHost.disabled = true;
  lobbyStatus('Verbinde …');
  const ok = await openLink(code, 'host', settings.players);
  el.btnHost.disabled = false;
  if (!ok) return;
  const n = state.net;
  n.roster = [n.link.id];
  n.names = { [n.link.id]: myName };
  n.seat = 0;
  el.lobbyStart.hidden = true;
  el.lobbyWait.hidden = false;
  el.codeShow.textContent = code;
  hostLobbyStatus();
});

function hostLobbyStatus() {
  const n = state.net;
  const names = n.roster.map(id => n.names[id]);
  lobbyStatus(`Spiel für ${n.players} Spieler – dabei: ${names.join(', ')}. ` +
    (n.roster.length < n.players ? 'Schick den Code oder den Link weiter.' : ''));
  n.link.send({ t: 'lobby', roster: n.roster, names, players: n.players });
}

async function joinGame(code) {
  code = cleanCode(code);
  const myName = myOnlineName();
  if (!myName) return;
  if (code.length !== 5) { lobbyStatus('Der Code hat 5 Zeichen.'); return; }
  el.btnJoin.disabled = true;
  lobbyStatus('Verbinde …');
  const ok = await openLink(code, 'guest', 0);
  el.btnJoin.disabled = false;
  if (!ok) return;
  const n = state.net;
  lobbyStatus('Suche Spiel …');
  const hello = () => n.link.send({ t: 'hello', v: ONLINE.protocol, id: n.link.id, name: myName });
  hello();
  n.helloTimer = setInterval(() => { if (state.net === n && !n.configured) hello(); else clearInterval(n.helloTimer); }, 2000);
  n.joinTimer = setTimeout(() => {
    if (state.net === n && !n.configured && !n.seenLobby) {
      lobbyStatus('Kein offenes Spiel mit diesem Code gefunden.');
      leaveOnline();
    }
  }, 9000);
}

el.btnJoin.addEventListener('click', () => joinGame(el.codeInput.value));
el.codeInput.addEventListener('input', () => { el.codeInput.value = cleanCode(el.codeInput.value); });
el.codeInput.addEventListener('keydown', e => { if (e.key === 'Enter') joinGame(el.codeInput.value); });

el.btnShare.addEventListener('click', async () => {
  const n = state.net;
  if (!n) return;
  const url = `${location.origin}${location.pathname}?spiel=${n.code}`;
  const text = `Spiel mit mir Schiffe versenken! Code: ${n.code}`;
  try {
    if (navigator.share) { await navigator.share({ title: 'Schiffe versenken', text, url }); return; }
    await navigator.clipboard.writeText(`${text} ${url}`);
    showToast('Link kopiert');
  } catch (e) { /* Teilen abgebrochen */ }
});

el.btnLobbyBack.addEventListener('click', showMenu);

function leaveOnline() {
  const n = state.net;
  if (!n) return;
  clearInterval(n.sending);
  clearInterval(n.readyTimer);
  clearInterval(n.helloTimer);
  clearInterval(n.tickTimer);
  clearTimeout(n.joinTimer);
  Object.values(n.leftTimers).forEach(clearTimeout);
  if (n.link) n.link.close();
  state.net = null;
}

window.addEventListener('pagehide', leaveOnline);

function sendConfig() {
  const n = state.net;
  n.link.send({ t: 'config', v: ONLINE.protocol, rules: state.rules, players: n.players, roster: n.roster, names: n.roster.map(id => n.names[id]) });
}

// Ersteller: Mitspieler aufnehmen, bis die Runde voll ist
function hostAddPlayer(id, rawName) {
  const n = state.net;
  if (n.roster.includes(id)) { if (n.configured) sendConfig(); return; }
  if (n.configured || n.roster.length >= n.players) { n.link.send({ t: 'full', id }); return; }
  let name = cleanName(rawName) || `Spieler ${n.roster.length + 1}`;
  const taken = new Set(Object.values(n.names));
  for (let k = 2; taken.has(name); k++) name = `${cleanName(rawName).slice(0, 13) || 'Spieler'} ${k}`;
  n.names[id] = name;
  n.roster.push(id);
  hostLobbyStatus();
  if (n.roster.length === n.players) {
    n.configured = true;
    sendConfig();
    startOnlineSetup();
  }
}

function onNetPeers(peers) {
  const n = state.net;
  if (!n) return;
  const present = new Set(peers.map(p => p.id));
  if (!n.configured) {
    // Lobby: wer weg ist, fliegt raus
    if (n.role === 'host') {
      const before = n.roster.length;
      n.roster = n.roster.filter((id, k) => k === 0 || present.has(id));
      if (n.roster.length !== before) hostLobbyStatus();
    }
    return;
  }
  // Im Spiel: kurz warten (Standby, Funkloch), dann als verlassen werten
  n.roster.forEach((id, seat) => {
    if (seat === n.seat) return;
    const gone = !present.has(id) && !(state.sides[seat] && state.sides[seat].left);
    if (gone && !n.leftTimers[seat]) {
      showToast(`${state.sides[seat] ? state.sides[seat].name : 'Ein Mitspieler'} ist gerade nicht verbunden …`, 4000);
      n.leftTimers[seat] = setTimeout(() => { if (state.net === n) peerGone(seat); }, 25000);
    } else if (!gone && n.leftTimers[seat]) {
      clearTimeout(n.leftTimers[seat]);
      delete n.leftTimers[seat];
    }
  });
}

function onNetStatus(status) {
  if (!state.net) return;
  if (status === 'error') showToast('Verbindung unterbrochen – versuche neu zu verbinden …', 4000);
  else if (status === 'ok') showToast('Wieder verbunden.');
}

// Ein Mitspieler ist weg
function peerGone(seat) {
  const n = state.net;
  if (!n || !n.configured) return;
  const s = state.sides[seat];
  if (!s || s.left) return;
  if (seat === 0 || n.players === 2) {
    endOnline(seat === 0 && n.seat !== 0 ? 'Der Ersteller hat das Spiel verlassen.' : 'Dein Gegner hat das Spiel verlassen.');
    return;
  }
  if (n.seat !== 0) return;                       // bei 3 Spielern regelt das der Ersteller
  if (state.phase === 'play') {
    let m = n.log.length;
    while (n.buffer.has(m)) m++;
    const rec = { from: seat, action: { type: 'leave', target: seat }, res: null };
    sendRec(m, rec);
    enqueueEntry(m, rec);
  } else if (state.phase !== 'over') {
    n.link.send({ t: 'abort', text: `${s.name} hat das Spiel verlassen.` });
    endOnline(`${s.name} hat das Spiel verlassen.`);
  }
}

function endOnline(text) {
  leaveOnline();
  if (state.phase === 'over') { showToast(text, 3500); return; }
  state.phase = 'over';
  state.busy = false;
  render();
  setStatus(text);
  el.endFair.hidden = true;
  openEndDialog('Spiel beendet', text, 'Zum Menü', false, '');
}

function startOnlineSetup() {
  const n = state.net;
  clearTimeout(n.joinTimer);
  clearInterval(n.helloTimer);
  state.sides = n.roster.map((id, k) => makeSide(n.names[id] || `Spieler ${k + 1}`, k === n.seat ? 'human' : 'remote'));
  state.me = n.seat;
  enterSetup(n.seat);
  setStatus(n.players > 2 ? 'Alle sind da! Stell deine Flotte auf und tippe auf „Bereit“.' : 'Gegner ist da! Stell deine Flotte auf und tippe auf „Bereit“.');
  clearInterval(n.tickTimer);
  n.tickTimer = setInterval(() => {
    // auch nach Spielende, damit Nachzügler den letzten Zug noch nachfordern können
    if (state.net === n && (state.phase === 'play' || state.phase === 'over')) n.link.send({ t: 'tick', round: n.round, len: n.log.length });
  }, 4000);
}

function onNetMessage(m) {
  const n = state.net;
  if (!n || !m || !m.t) return;
  switch (m.t) {
    case 'hello':
      if (n.role !== 'host') break;
      if (m.v !== ONLINE.protocol) { n.link.send({ t: 'version', id: m.id }); break; }
      hostAddPlayer(m.id, m.name);
      break;
    case 'version':
      if (m.id === n.link.id) { lobbyStatus('Unterschiedliche Spielversionen – bitte alle die Seite neu laden.'); leaveOnline(); }
      break;
    case 'lobby':
      if (n.role === 'guest' && !n.configured && m.roster.includes(n.link.id)) {
        n.seenLobby = true;
        lobbyStatus(`Verbunden – dabei: ${(m.names || []).map(cleanName).join(', ')}. Warte auf weitere Mitspieler …`);
      }
      break;
    case 'full':
      if (m.id === n.link.id && !n.configured) { lobbyStatus('Dieses Spiel ist schon voll.'); leaveOnline(); }
      break;
    case 'config': {
      if (n.role !== 'guest' || n.configured) break;
      const seat = m.roster.indexOf(n.link.id);
      if (seat < 0) break;
      n.configured = true;
      n.seat = seat;
      n.roster = m.roster;
      n.names = {};
      m.roster.forEach((id, k) => { n.names[id] = cleanName((m.names || [])[k]) || `Spieler ${k + 1}`; });
      n.players = m.players;
      state.rules = m.rules;
      startOnlineSetup();
      break;
    }
    case 'abort':
      endOnline(m.text || 'Das Spiel wurde beendet.');
      break;
    case 'ready':
      if (!n.ready[m.round]) n.ready[m.round] = {};
      n.ready[m.round][m.seat] = m.commit;
      if (n.role === 'host' && n.started && m.round === n.round) sendStart();
      updateWaitText();
      maybeStart();
      break;
    case 'start':
      if (n.role === 'guest' && m.round === n.round) {
        // Der Ersteller schickt alle Flotten-Fingerabdrücke mit – falls einzelne Nachrichten verloren gingen
        n.ready[m.round] = Object.assign(n.ready[m.round] || {}, m.commits || {});
        if (!n.started && n.meReady) startOnlinePlay(m.first);
      }
      break;
    case 'act':
      onAct(m);
      break;
    case 'rec':
      if (m.round === n.round) enqueueEntry(m.m, m.rec);
      break;
    case 'need':
      if (m.round === n.round && n.log[m.m]) sendRec(m.m, n.log[m.m]);
      break;
    case 'tick':
      if (m.round === n.round && m.len > n.log.length) requestNeed();
      break;
    case 'reveal':
      if (m.round === n.round) { n.reveals[m.seat] = m.payload; checkFair(); }
      break;
    case 'rematch':
      if (m.round > n.round) showToast('Revanche gewünscht – tippe auf „Revanche“!', 4000);
      break;
    case 'bye': {
      const seat = n.roster.indexOf(m.id);
      if (seat >= 0 && seat !== n.seat) {
        if (!n.configured && n.role === 'host') { n.roster.splice(seat, 1); hostLobbyStatus(); }
        else peerGone(seat);
      }
      break;
    }
  }
}

function updateWaitText() {
  const n = state.net;
  if (!n || state.phase !== 'wait') return;
  const others = Object.keys(n.ready[n.round] || {}).filter(s => Number(s) !== n.seat).length;
  $('waitText').textContent = n.players > 2
    ? `Warte auf die anderen … (${others} von ${n.players - 1} bereit)`
    : 'Warte, bis dein Gegner seine Flotte aufgestellt hat …';
}

async function onlineReady() {
  const n = state.net;
  if (!n) return;
  n.myPayload = fleetPayload(meSide().board);
  const commit = await fleetCommit(n.myPayload);
  n.meReady = true;
  state.phase = 'wait';
  setStatus('Bereit! Warte auf die anderen …');
  render();
  updateWaitText();
  const send = () => n.link.send({ t: 'ready', round: n.round, seat: n.seat, commit });
  send();
  if (!n.ready[n.round]) n.ready[n.round] = {};
  n.ready[n.round][n.seat] = commit;
  clearInterval(n.readyTimer);
  n.readyTimer = setInterval(() => { if (!n.started && state.net === n) send(); else clearInterval(n.readyTimer); }, 3000);
  maybeStart();
}

function maybeStart() {
  const n = state.net;
  if (!n || n.role !== 'host' || !n.meReady || n.started) return;
  const r = n.ready[n.round] || {};
  if (!n.roster.every((id, seat) => r[seat] !== undefined)) return;
  n.first = Math.floor(Math.random() * n.players);
  sendStart();
  startOnlinePlay(n.first);
}

function sendStart() {
  const n = state.net;
  n.link.send({ t: 'start', round: n.round, first: n.first, commits: n.ready[n.round] || {} });
}

function startOnlinePlay(first) {
  const n = state.net;
  n.started = true;
  n.first = first;
  clearInterval(n.readyTimer);
  n.log = [];
  n.buffer.clear();
  n.pumping = false;
  n.resolving = false;
  n.waitingAct = null;
  n.resultsBySeat = {};
  n.reveals = {};
  startPlay(first);
}

// Eigenen Zug abschicken – angewendet wird er erst, wenn er als nummerierter Zug zurückkommt
function onlineSubmit(action) {
  const n = state.net;
  if (!n) return;
  const m = n.log.length;
  state.busy = true;
  state.armed = null;
  state.pending = null;
  render();
  if (action.type === 'double') {                 // braucht keine Auswertung durch andere
    const rec = { from: n.seat, action, res: null };
    sendRec(m, rec);
    enqueueEntry(m, rec);
    return;
  }
  const msg = { t: 'act', round: n.round, m, from: n.seat, action };
  n.link.send(msg);
  clearInterval(n.sending);
  let tries = 0;
  n.sending = setInterval(() => {
    if (state.net !== n || n.log.length > m || n.round !== msg.round) { clearInterval(n.sending); return; }
    tries++;
    n.link.send(msg);
    if (tries === 3) setStatus('Verbindung hakt … warte auf Antwort.', 'theirs');
  }, 3000);
}

// Jemand schießt – nur wer beschossen wird, wertet aus
function onAct(msg) {
  const n = state.net;
  if (msg.round !== n.round) return;
  // Schon bekannter Zug (Antwort ging verloren): nochmal schicken – auch nach Spielende
  if (msg.m < n.log.length) { if (n.log[msg.m]) sendRec(msg.m, n.log[msg.m]); return; }
  if (state.phase !== 'play' || msg.action.target !== n.seat) return;
  if (msg.m > n.log.length) { requestNeed(); return; }
  if (n.pumping || n.buffer.size || n.resolving) { n.waitingAct = msg; return; }
  if (msg.from !== state.turn) return;
  n.resolving = true;
  enqueueEntry(msg.m, { from: msg.from, action: msg.action, res: null, resolveHere: true });
}

function sendRec(m, e) {
  const n = state.net;
  if (!n) return;
  const needsRes = !['double', 'leave'].includes(e.action.type);
  if (needsRes && !e.res) return;                 // noch nicht ausgewertet
  n.link.send({ t: 'rec', round: n.round, m, rec: { from: e.from, action: e.action, res: e.res || null } });
}

function requestNeed() {
  const n = state.net;
  if (!n || Date.now() - n.lastNeed < 1500) return;
  n.lastNeed = Date.now();
  n.link.send({ t: 'need', round: n.round, m: n.log.length });
}

function enqueueEntry(m, e) {
  const n = state.net;
  if (!n || m < n.log.length || n.buffer.has(m)) return;
  n.buffer.set(m, e);
  pump();
}

// Züge streng der Reihe nach abspielen
async function pump() {
  const n = state.net;
  if (!n || n.pumping) return;
  n.pumping = true;
  while (state.net === n && n.buffer.has(n.log.length)) {
    const m = n.log.length;
    const e = n.buffer.get(m);
    n.buffer.delete(m);
    n.log.push(e);
    await applyRecord(e, m);
  }
  if (state.net !== n) return;
  n.pumping = false;
  if (n.buffer.size) requestNeed();
  if (n.waitingAct) {
    const w = n.waitingAct;
    n.waitingAct = null;
    onAct(w);
  }
}

async function applyRecord(e, m) {
  const n = state.net;
  const action = e.action;
  if (action.type === 'leave' || action.type === 'double') return applyMove(e.from, action, null);
  const d = action.target;
  let resolve;
  if (e.resolveHere) {
    // Ich werde beschossen: jetzt (nach dem Anflug-Effekt) auswerten und das Ergebnis an alle schicken
    resolve = () => {
      e.res = resolveAttack(meSide().board, action);
      delete e.resolveHere;
      n.resolving = false;
      sendRec(m, e);
      return e.res;
    };
  } else if (d === state.me) {
    resolve = () => e.res;
  } else {
    resolve = () => {
      applyResultsToView(state.sides[d].board, e.res);
      if (!n.resultsBySeat[d]) n.resultsBySeat[d] = [];
      n.resultsBySeat[d].push(...e.res.results);
      return e.res;
    };
  }
  await applyMove(e.from, action, resolve);
}

function onlineReveal() {
  const n = state.net;
  if (!n) return;
  const msg = { t: 'reveal', round: n.round, seat: n.seat, payload: n.myPayload };
  n.link.send(msg);
  // Falls die Nachricht verloren geht: einmal nachschicken
  setTimeout(() => { if (state.net === n) n.link.send(msg); }, 2500);
  checkFair();
}

async function checkFair() {
  const n = state.net;
  if (!n || state.phase !== 'over') return;
  const commits = n.ready[n.round] || {};
  const bad = [], open = [], skipped = [];
  for (let seat = 0; seat < state.sides.length; seat++) {
    if (seat === n.seat) continue;
    const s = state.sides[seat];
    const payload = n.reveals[seat];
    if (!payload) { (s.left ? skipped : open).push(s.name); continue; }
    if (!commits[seat]) skipped.push(s.name);           // Fingerabdruck nie angekommen: nicht prüfbar
    else if (!(await verifyFleet(payload, commits[seat], n.resultsBySeat[seat] || []))) bad.push(s.name);
    // Restliche Schiffe zum Ansehen aufdecken
    const view = s.board;
    payload.s.forEach((cells, f) => {
      if (!view.ships[f] && Array.isArray(cells) && cells.length) {
        const horiz = cells.length < 2 || cells[1] - cells[0] === 1;
        view.ships[f] = { name: FLEET[f].name, len: cells.length, cells, horiz, hits: 0, sunk: false };
      }
    });
  }
  el.endFair.hidden = false;
  if (bad.length) {
    el.endFair.textContent = `⚠ Achtung: Bei ${bad.join(' und ')} passen die Antworten nicht zur aufgedeckten Flotte.`;
    el.endFair.className = 'fair bad';
  } else if (open.length) {
    el.endFair.textContent = 'Flotten werden geprüft …';
    el.endFair.className = 'fair';
  } else {
    el.endFair.textContent = '✓ Fair gespielt: Alle Antworten passen zu den Flotten.' +
      (skipped.length ? ` (${skipped.join(', ')}: nicht prüfbar.)` : '');
    el.endFair.className = 'fair ok';
  }
  render();
}

function onlineRematch() {
  const n = state.net;
  if (!n) { showMenu(); return; }
  n.round++;
  n.started = false;
  n.meReady = false;
  n.log = [];
  n.buffer.clear();
  n.resultsBySeat = {};
  n.reveals = {};
  n.waitingAct = null;
  n.resolving = false;
  n.link.send({ t: 'rematch', round: n.round });
  const me = state.sides[n.seat];
  resetShots(me.board);
  state.sides = state.sides.map((s, k) => (k === n.seat ? Object.assign(me, { out: false }) : makeSide(s.name, 'remote')));
  enterSetup(n.seat, true);
  setStatus('Revanche! Deine Aufstellung ist noch da – anpassen und „Bereit“ tippen.');
}

/* ---------- Dialoge ---------- */
function openDialog(dlg) {
  if (dlg.open) return;
  if (typeof dlg.showModal === 'function') dlg.showModal();
  else dlg.setAttribute('open', '');
}

function renderRecord() {
  el.record.textContent =
    `Bilanz gegen den Computer auf diesem Gerät: ${plural(stats.wins, 'Sieg', 'Siege')}, ${plural(stats.losses, 'Niederlage', 'Niederlagen')}`;
}

el.btnSettings.addEventListener('click', () => {
  const form = el.settingsDlg.querySelector('form');
  form.difficulty.value = settings.difficulty;
  form.bonusShot.checked = settings.bonusShot;
  form.view3d.checked = Boolean(views.own) && settings.view3d;
  form.view3d.disabled = !views.own;
  $('note3d').hidden = Boolean(views.own);
  renderRecord();
  openDialog(el.settingsDlg);
});

el.settingsDlg.addEventListener('change', () => {
  const form = el.settingsDlg.querySelector('form');
  settings.difficulty = form.difficulty.value;
  settings.bonusShot = form.bonusShot.checked;
  if (views.own) settings.view3d = form.view3d.checked;
  store.set('settings', settings);
  render();
});

el.btnResetStats.addEventListener('click', () => {
  if (!confirm('Bilanz wirklich auf 0 setzen?')) return;
  stats.wins = 0;
  stats.losses = 0;
  store.set('stats', stats);
  renderRecord();
});

// Direkt auf den Knopf reagieren (das „close“-Ereignis des Dialogs kommt je nach Browser verzögert)
el.btnAgain.addEventListener('click', e => {
  e.preventDefault();
  el.endDlg.close();
  if (endAction) endAction();
});

/* ---------- Start ---------- */
renderMenu();
render();

// Einladungslink: ?spiel=CODE
(function handleInvite() {
  const code = cleanCode(new URLSearchParams(location.search).get('spiel'));
  if (!code) return;
  history.replaceState(null, '', location.pathname);
  if (!onlineAvailable()) { showToast('Online-Modus ist noch nicht eingerichtet.'); return; }
  startMode('online');
  el.codeInput.value = code;
  if (!settings.name) { lobbyStatus('Gib deinen Namen ein und tippe auf „Beitreten“.'); el.nameInput.focus(); return; }
  joinGame(code);
})();

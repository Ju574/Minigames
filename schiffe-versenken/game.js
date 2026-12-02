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

const settings = Object.assign({ difficulty: 'normal', bonusShot: true, powerups: true, view3d: true }, store.get('settings', {}));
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
  repair: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M14.7 6.3a4 4 0 0 0-5.4 5.1L4 16.7 7.3 20l5.3-5.3a4 4 0 0 0 5.1-5.4l-2.5 2.5-2.6-.7-.7-2.6z"/></svg>',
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
  sides: [],           // [0] und [1]; online ist [0] immer man selbst
  me: 0,               // wessen Sicht gezeigt wird (zu zweit: wer gerade am Handy ist)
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
    board: createBoard(),       // online beim Gegner: nur das, was man über sein Feld weiß
    inv: emptyInventory(),
    shots: 0, hits: 0,
    lastShot: -1,
    sonarMarks: [],
    mem: kind === 'ai' ? createAiMemory() : null,
  };
}

const meSide = () => state.sides[state.me];
const foeSide = () => state.sides[1 - state.me];
// Name für Texte über Seite a, aus Sicht der anderen Seite
const nameOf = a => (state.mode === 'local' ? state.sides[a].name : state.mode === 'ai' ? 'Computer' : 'Gegner');

/* ---------- DOM ---------- */
const $ = id => document.getElementById(id);
const el = {
  game: $('game'),
  menuPanel: $('menuPanel'),
  optPowerups: $('optPowerups'),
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
const enemyCells = buildBoard(el.enemyBoard, onEnemyCell, onEnemyHover, true);

const boardElOf = a => (a === state.me ? el.ownBoard : el.enemyBoard);
const wrapOf = a => (a === state.me ? el.ownWrap : el.enemyWrap);

/* ---------- 3D-Ansicht (view3d.js); ohne WebGL oder ohne Bibliothek bleibt es bei 2D ---------- */
const views = { own: null, enemy: null };
if (can3D) {
  try {
    views.own = new Board3D(el.ownWrap, { onCell: onOwnCell, onHover: onOwnHover });
    views.enemy = new Board3D(el.enemyWrap, { onCell: onEnemyCell, onHover: onEnemyHover });
  } catch (e) {
    views.own = views.enemy = null;
  }
}
const use3D = () => Boolean(views.own && views.enemy && settings.view3d);
const viewOf = boardEl => (boardEl === el.ownBoard ? views.own : views.enemy);

/* ---------- Effekte ---------- */
function fx(boardEl, i, type, duration = 900, area = false) {
  if (REDUCED) return;
  if (use3D()) {
    viewOf(boardEl).effect(type, i, area);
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
    (wrap === el.ownWrap ? views.own : views.enemy).shake();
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
         meSide().kind === 'human' && !state.handoverFn;
}

const effectCells = action =>
  action.type === 'sonar' ? areaCells(action.i)
  : action.type === 'salvo' ? plusCells(action.i)
  : torpedoPath(action.axis, action.index, action.from);

function previewMaps() {
  const own = new Map(), enemy = new Map();
  if (!canAct() || !state.armed) return { own, enemy };
  if (state.armed === 'repair') {
    repairableCells(meSide().board).forEach(i => own.set(i, 'fix'));
    return { own, enemy };
  }
  const action = state.pending || (state.hover >= 0 ? actionFor(state.armed, state.hover) : null);
  if (action) effectCells(action).forEach(i => enemy.set(i, state.pending ? 'pv sure' : 'pv'));
  return { own, enemy };
}

function render() {
  el.game.dataset.phase = state.phase;
  el.game.dataset.mode = state.mode || '';
  if (state.sides.length !== 2 || state.phase === 'menu' || state.phase === 'lobby') return;

  const me = meSide(), foe = foeSide();
  const pv = previewMaps();
  renderCells(ownCells, me.board, foe.lastShot, pv.own);
  renderCells(enemyCells, foe.board, me.lastShot, pv.enemy);
  renderShips(el.ownBoard, me.board, 'own');
  renderShips(el.enemyBoard, foe.board, 'enemy');
  renderSonar(el.enemyBoard, me.sonarMarks);

  const three = use3D();
  el.game.classList.toggle('three', three);
  if (views.own) {
    views.own.setEnabled(three);
    views.enemy.setEnabled(three);
  }
  if (three) {
    const looks = (which, board) => FLEET.map((_, f) => shipLook(which, board.ships[f]));
    views.own.update({
      board: me.board, which: 'own', looks: looks('own', me.board), last: foe.lastShot, marks: pv.own,
      sonar: [], phase: state.phase, selected: state.selected, radar: false, fresh: state.freshSunk,
      clickable: state.phase === 'setup' || (canAct() && state.armed === 'repair'),
    });
    views.enemy.update({
      board: foe.board, which: 'enemy', looks: looks('enemy', foe.board), last: me.lastShot, marks: pv.enemy,
      sonar: me.sonarMarks, phase: state.phase, selected: -1, radar: state.phase === 'play', fresh: state.freshSunk,
      clickable: canAct() && state.armed !== 'repair',
    });
  }
  state.freshSunk = false;

  el.ownBoard.classList.toggle('placing', state.phase === 'setup');
  el.ownBoard.classList.toggle('repairing', canAct() && state.armed === 'repair');
  el.enemyBoard.classList.toggle('clickable', canAct() && state.armed !== 'repair');
  el.enemyBoard.classList.toggle('scanning', state.phase === 'play');

  if (state.phase === 'setup') renderPicker();
  renderFleet(el.ownFleet, me.board, null);
  renderFleet(el.enemyFleet, foe.board, state.rules.powerups && state.phase !== 'setup' ? foe.inv : null);
  renderPowerBar();

  el.enemyTitle.textContent = state.mode === 'local' ? foe.name : state.mode === 'ai' ? 'Computer' : 'Gegner';
  el.ownTitle.textContent = state.mode === 'local' ? `Deine Flotte (${me.name})` : 'Deine Flotte';

  const quote = me.shots ? Math.round((me.hits / me.shots) * 100) : 0;
  const modeName = state.mode === 'ai'
    ? 'Gegner: ' + { leicht: 'Leicht', normal: 'Normal', schwer: 'Schwer' }[settings.difficulty]
    : state.mode === 'local' ? 'Zu zweit' : 'Online';
  el.score.textContent = `Schüsse: ${me.shots} · Treffer: ${me.hits} · Quote: ${quote} % · ${modeName}`;
}

/* ---------- Menü ---------- */
function renderMenu() {
  el.optPowerups.checked = settings.powerups;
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

function startMode(mode) {
  if (mode === 'online' && !onlineAvailable()) {
    showToast('Online-Modus ist noch nicht eingerichtet.');
    return;
  }
  state.gameId++;
  state.mode = mode;
  state.rules = { powerups: settings.powerups, bonusShot: settings.bonusShot };
  if (mode === 'ai') {
    state.sides = [makeSide('Du', 'human'), makeSide('Computer', 'ai')];
    enterSetup(0);
  } else if (mode === 'local') {
    state.sides = [makeSide('Spieler 1', 'human'), makeSide('Spieler 2', 'human')];
    enterSetup(0);
  } else {
    state.sides = [makeSide('Du', 'human'), makeSide('Gegner', 'remote')];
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
  el.setupTitle.textContent = state.mode === 'local' ? `${name}: Flotte aufstellen` : 'Stell deine Flotte auf';
  el.btnStart.textContent = state.mode === 'online' ? 'Bereit'
    : state.mode === 'local' && sideIdx === 0 ? 'Fertig – weiter an Spieler 2'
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
    if (canAct() && state.armed === 'repair' && repairableCells(meSide().board).includes(i)) runRepair(state.me, i);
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
    const foe = state.sides[1];
    foe.board = createBoard();
    randomFleet(foe.board);
    if (state.rules.powerups) placeCrates(foe.board);
    startPlay(0);
  } else if (state.mode === 'local') {
    if (state.me === 0) {
      showHandover('Spieler 2 ist dran', 'Gib das Handy an Spieler 2 zum Aufstellen der Flotte. Spieler 1 bitte nicht hinschauen.', 'Ich bin Spieler 2', () => enterSetup(1));
    } else {
      showHandover('Spieler 1 beginnt', 'Gib das Handy an Spieler 1. Spieler 2 bitte nicht hinschauen.', 'Ich bin Spieler 1', () => startPlay(0));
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
    s.lastShot = -1;
    s.sonarMarks = [];
    s.inv = emptyInventory();
    if (s.mem) s.mem = createAiMemory();
  });
  if (state.mode === 'local') state.me = first;
  const mine = first === state.me;
  setStatus(mine ? 'Du bist dran – tippe ein Feld beim Gegner an.' : `${nameOf(first)} beginnt …`, mine ? 'mine' : 'theirs');
  render();
  el.enemyWrap.scrollIntoView({ behavior: REDUCED ? 'auto' : 'smooth', block: 'nearest' });
  if (state.sides[first].kind === 'ai') scheduleAi(T.between + 300);
}

function actionFor(type, i) {
  const board = foeSide().board;
  const action = type === 'torpedo' ? torpedoTarget(i, state.axis) : { type, i };
  if (type === 'sonar') return action;
  // Nur auslösen, wenn dabei noch unbekannte Felder getroffen werden können
  return effectCells(action).some(c => board.shots[c] === NONE) ? action : null;
}

function armPowerup(id) {
  if (!canAct() || meSide().inv[id] === 0) return;
  state.armed = state.armed === id ? null : id;
  state.pending = null;
  render();
}

function onEnemyHover(i) {
  state.hover = i;
  if (state.armed && state.armed !== 'repair' && canAct()) render();
}

function onEnemyCell(i, e) {
  if (!canAct()) return;
  if (state.armed && state.armed !== 'repair') {
    const action = actionFor(state.armed, i);
    if (!action) { flashStatus('Dort gibt es nichts mehr zu treffen – wähle ein anderes Ziel.'); return; }
    // Maus: Vorschau gab es schon beim Darüberfahren. Touch: erst Vorschau, zweites Tippen löst aus.
    const direct = e && e.pointerType === 'mouse';
    if (!direct && JSON.stringify(action) !== JSON.stringify(state.pending)) {
      state.pending = action;
      render();
      return;
    }
    runAction(state.me, action);
    return;
  }
  if (foeSide().board.shots[i] !== NONE) return;
  runAction(state.me, { type: 'shot', i });
}

// Eigener Angriff oder Computer-Angriff (Ergebnis lokal oder online vom Gegner)
async function runAction(a, action) {
  const game = state.gameId;
  const atk = state.sides[a], def = state.sides[1 - a];
  if (action.type !== 'shot') atk.inv[action.type]--;
  state.armed = null;
  state.pending = null;
  state.busy = true;
  render();

  await preFx(a, action);
  if (game !== state.gameId) return;

  let res;
  if (def.kind === 'remote') {
    res = await onlineRequest(action);
    if (!res || game !== state.gameId) return;
    applyResultsToView(def.board, res);
    state.net.log.push(...res.results);
  } else {
    res = resolveAttack(def.board, action);
  }
  await present(a, action, res);
}

async function preFx(a, action) {
  const target = boardElOf(1 - a);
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

function describeAttack(a, action, results, sunkNames, crates, mine) {
  const N = nameOf(a);
  const last = results[results.length - 1];
  const hits = results.filter(r => r.result !== 'miss').length;
  let text;
  if (action.type === 'shot') {
    const c = coord(action.i);
    if (!last || last.result === 'miss') text = mine ? `${c}: Wasser.` : `${N} schießt auf ${c}: Wasser.`;
    else if (last.result === 'hit') text = mine ? `${c}: Treffer!` : `${N} trifft auf ${c}!`;
    else text = mine ? `${c}: ${last.ship.name} versenkt!` : `${N} versenkt ${POSSESSIVE[last.ship.name]} ${last.ship.name} (${c})!`;
  } else if (action.type === 'salvo') {
    const c = coord(action.i);
    const what = hits ? plural(hits, 'Treffer', 'Treffer') : 'nur Wasser';
    text = mine ? `Streufeuer auf ${c}: ${what}.` : `${N} setzt Streufeuer auf ${c} ein: ${what}.`;
  } else {
    if (!last || last.result === 'miss') text = mine ? 'Torpedo läuft ins Leere.' : `${N} feuert einen Torpedo – ins Leere.`;
    else text = mine ? `Torpedo trifft auf ${coord(last.i)}!` : `${N} trifft dich mit einem Torpedo auf ${coord(last.i)}!`;
  }
  if (action.type !== 'shot' && sunkNames.length) {
    text += mine ? ` ${sunkNames.join(' und ')} versenkt!` : ` Versenkt: ${sunkNames.join(' und ')}.`;
  }
  if (crates.length) {
    text += mine
      ? ` Kiste gefunden: +1 ${crates.map(c => POWERUPS[c].name).join(', +1 ')}!`
      : ` ${N} findet eine Kiste.`;
  }
  return text;
}

// Ergebnis eines Angriffs zeigen und den Zug weitergeben
async function present(a, action, res) {
  const game = state.gameId;
  const atk = state.sides[a], def = state.sides[1 - a];
  const mine = a === state.me;

  if (action.type === 'sonar') {
    atk.sonarMarks.push(res.sonar);
    if (atk.mem) aiRemember(atk.mem, def.board, res.sonar);
    const c = coord(res.sonar.i), n = plural(res.sonar.count, 'Schiffsteil', 'Schiffsteile');
    setStatus(mine ? `Sonar um ${c}: ${n} im Gebiet. Du bist weiter dran.` : `${nameOf(a)} scannt mit dem Sonar um ${c} (${n}).`,
      mine ? 'mine' : 'theirs');
    continueTurn(a);
    return;
  }

  await impactSequence(boardElOf(1 - a), action, res.results);
  if (game !== state.gameId) return;

  const sunkNames = [], crates = [];
  let hits = 0;
  res.results.forEach(r => {
    atk.shots++;
    if (r.result !== 'miss') { atk.hits++; hits++; }
    if (r.result === 'sunk') sunkNames.push(r.ship.name);
    if (r.crate) { atk.inv[r.crate]++; crates.push(r.crate); }
  });
  atk.lastShot = res.results.length ? res.results[res.results.length - 1].i : (action.i != null ? action.i : -1);
  if (sunkNames.length) state.freshSunk = true;

  if (hits && 1 - a === state.me) {           // eigenes Feld getroffen
    shake(wrapOf(1 - a));
    vibrate(sunkNames.length ? [80, 60, 120] : 60);
  } else if (hits && mine) {
    vibrate(sunkNames.length ? [40, 60, 90] : 35);
  }
  if (crates.length && mine) showToast(`Kiste gefunden: +1 ${crates.map(c => POWERUPS[c].name).join(', +1 ')}`);

  const text = describeAttack(a, action, res.results, sunkNames, crates, mine);
  if (allSunk(def.board)) {
    setStatus(text, mine ? 'mine' : 'theirs');
    render();
    finish(a);
    return;
  }

  const keep = action.type === 'shot' && hits > 0 && state.rules.bonusShot;
  if (keep) {
    if (sunkNames.length) await wait(T.sinkPause);
    if (game !== state.gameId) return;
    setStatus(text + (mine ? ' Du darfst nochmal.' : ` ${nameOf(a)} schießt nochmal …`), mine ? 'mine' : 'theirs');
    continueTurn(a);
  } else {
    passTurn(a, text, describeAttack(a, action, res.results, sunkNames, crates, false));
  }
}

// Gleiche Seite bleibt am Zug
function continueTurn(a) {
  const side = state.sides[a];
  state.busy = side.kind !== 'human';
  if (side.kind === 'remote') state.busy = false;   // Eingaben sind ohnehin gesperrt, solange der Gegner dran ist
  render();
  if (side.kind === 'ai') scheduleAi();
}

// Zug wechselt zur anderen Seite
function passTurn(a, text, foeText) {
  const next = 1 - a;
  const nextSide = state.sides[next];
  state.turn = next;
  if (nextSide.mem) nextSide.mem.sonarUsed = false;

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
        state.busy = false;
        setStatus(`${state.lastFoeText} Du bist dran.`, 'mine');
        render();
      });
    }, T.handover);
    return;
  }

  const mineNext = next === state.me;
  setStatus(text + (mineNext ? ' Du bist dran.' : ` ${nameOf(next)} ist dran …`), mineNext ? 'mine' : 'theirs');
  state.busy = false;
  render();
  if (nextSide.kind === 'ai') scheduleAi(T.between + 200);
}

async function runRepair(a, i) {
  const game = state.gameId;
  const side = state.sides[a];
  if (side.inv.repair > 0) side.inv.repair--;
  state.armed = null;
  state.pending = null;
  state.busy = true;

  if (side.kind === 'remote') {
    side.board.shots[i] = NONE;                         // Gegner hat repariert: Treffer verschwindet aus meiner Ansicht
  } else {
    repairCell(side.board, i);
    if (state.mode === 'online' && a === state.me) {
      render();
      const ok = await onlineRequest({ type: 'repair', i });
      if (!ok || game !== state.gameId) return;
    }
  }
  fx(boardElOf(a), i, 'fixfx', 1000);
  render();
  await wait(REDUCED ? 100 : 600);
  if (game !== state.gameId) return;
  const mine = a === state.me;
  passTurn(a, mine ? `${coord(i)} repariert.` : `${nameOf(a)} hat ${coord(i)} repariert.`, `${nameOf(a)} hat ${coord(i)} repariert.`);
}

/* ---------- Computer ---------- */
function scheduleAi(delay = T.between) {
  const game = state.gameId;
  setTimeout(() => aiTurn(game), delay);
}

async function aiTurn(game) {
  if (game !== state.gameId || state.phase !== 'play') return;
  const a = state.turn;
  const ai = state.sides[a];
  if (ai.kind !== 'ai') return;
  const foe = state.sides[1 - a];
  const action = state.rules.powerups
    ? aiDecide(foe.board, ai.board, ai.inv, settings.difficulty, ai.mem)
    : { type: 'shot', i: aiPickCell(foe.board, settings.difficulty, ai.mem) };
  if (action.type === 'repair') return runRepair(a, action.i);
  await runAction(a, action);
}

/* ---------- Spielende ---------- */
function finish(winner) {
  state.phase = 'over';
  state.busy = false;
  state.armed = null;
  const iWon = winner === state.me;
  const w = state.sides[winner];

  if (state.mode === 'ai') {
    if (iWon) stats.wins++; else stats.losses++;
    store.set('stats', stats);
  }
  render();

  const quote = s => (s.shots ? Math.round((s.hits / s.shots) * 100) : 0);
  let title, text;
  if (state.mode === 'local') {
    const [p1, p2] = state.sides;
    title = `${w.name} gewinnt!`;
    text = `${p1.name}: ${plural(p1.shots, 'Schuss', 'Schüsse')}, Quote ${quote(p1)} %. ` +
           `${p2.name}: ${plural(p2.shots, 'Schuss', 'Schüsse')}, Quote ${quote(p2)} %.`;
  } else {
    const me = meSide();
    title = iWon ? 'Gewonnen!' : 'Verloren';
    text = `${iWon ? 'Alle gegnerischen Schiffe versenkt' : 'Deine Flotte ist gesunken'} – ` +
           `${plural(me.shots, 'Schuss', 'Schüsse')}, Trefferquote ${quote(me)} %.`;
    if (state.mode === 'ai') text += ` Bilanz: ${plural(stats.wins, 'Sieg', 'Siege')}, ${plural(stats.losses, 'Niederlage', 'Niederlagen')}.`;
  }
  setStatus(state.mode === 'local' ? `${w.name} gewinnt!` : iWon ? 'Gewonnen! Alle gegnerischen Schiffe versenkt.' : 'Verloren – deine Flotte ist gesunken.');

  el.endFair.hidden = state.mode !== 'online';
  if (state.mode === 'online') {
    el.endFair.textContent = 'Flotte des Gegners wird geprüft …';
    el.endFair.className = 'fair';
    onlineReveal();
  }
  openEndDialog(title, text, state.mode === 'online' ? 'Revanche' : 'Nochmal spielen', iWon || state.mode === 'local', iWon ? 'win' : 'lose');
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
    resetShots(state.sides[0].board);
    state.sides[1] = makeSide('Computer', 'ai');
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
function newNetState(code, role) {
  return {
    code, role, link: null,
    configured: false, started: false, meReady: false,
    round: 1, readyRound: {}, myPayload: null,
    seq: 0, pending: null, lastHandled: 0, lastRes: null,
    log: [], oppReveal: null, leftTimer: null, readyTimer: null, joinTimer: null,
  };
}

function lobbyStatus(text) { el.lobbyStatus.textContent = text; }

function showLobbyStart() {
  el.lobbyStart.hidden = false;
  el.lobbyWait.hidden = true;
  lobbyStatus('');
  el.codeInput.value = '';
}

async function openLink(code, role) {
  leaveOnline();
  const n = state.net = newNetState(code, role);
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
  const code = makeCode();
  el.btnHost.disabled = true;
  lobbyStatus('Verbinde …');
  const ok = await openLink(code, 'host');
  el.btnHost.disabled = false;
  if (!ok) return;
  el.lobbyStart.hidden = true;
  el.lobbyWait.hidden = false;
  el.codeShow.textContent = code;
  lobbyStatus('Warte auf Mitspieler … Schick den Code oder den Link weiter.');
});

async function joinGame(code) {
  code = cleanCode(code);
  if (code.length !== 5) { lobbyStatus('Der Code hat 5 Zeichen.'); return; }
  el.btnJoin.disabled = true;
  lobbyStatus('Verbinde …');
  const ok = await openLink(code, 'guest');
  el.btnJoin.disabled = false;
  if (!ok) return;
  const n = state.net;
  lobbyStatus('Suche Spiel …');
  n.link.send({ t: 'hello', v: ONLINE.protocol });
  n.joinTimer = setTimeout(() => {
    if (state.net === n && !n.configured) {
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
  if (n.pending) clearInterval(n.pending.timer);
  clearTimeout(n.leftTimer);
  clearInterval(n.readyTimer);
  clearTimeout(n.joinTimer);
  n.link && n.link.close();
  state.net = null;
}

window.addEventListener('pagehide', leaveOnline);

function sendConfig() {
  const n = state.net;
  n.link.send({ t: 'config', v: ONLINE.protocol, rules: state.rules });
}

function onNetPeers(peers) {
  const n = state.net;
  if (!n) return;
  const others = peers.filter(p => p.role === (n.role === 'host' ? 'guest' : 'host'));
  if (n.role === 'host' && others.length && !n.configured) {
    n.configured = true;
    sendConfig();
    startOnlineSetup();
  }
  if (n.role === 'guest' && peers.filter(p => p.role === 'guest').length && !n.configured) {
    lobbyStatus('Dieses Spiel ist schon voll.');
    leaveOnline();
    return;
  }
  // Gegner weg? Kurz warten (Handy im Standby, Funkloch), dann aufgeben
  clearTimeout(n.leftTimer);
  if (n.configured && !others.length && ['setup', 'wait', 'play'].includes(state.phase)) {
    showToast('Gegner ist gerade nicht verbunden …', 4000);
    n.leftTimer = setTimeout(() => { if (state.net === n) opponentLeft(); }, 30000);
  }
}

function onNetStatus(status) {
  if (!state.net) return;
  if (status === 'error') showToast('Verbindung unterbrochen – versuche neu zu verbinden …', 4000);
  else if (status === 'ok') showToast('Wieder verbunden.');
}

function startOnlineSetup() {
  const n = state.net;
  clearTimeout(n.joinTimer);
  state.sides = [makeSide('Du', 'human'), makeSide('Gegner', 'remote')];
  enterSetup(0);
  setStatus('Gegner ist da! Stell deine Flotte auf und tippe auf „Bereit“.');
}

function onNetMessage(m) {
  const n = state.net;
  if (!n || !m || !m.t) return;
  switch (m.t) {
    case 'hello':
      if (n.role === 'host' && n.configured) sendConfig();
      break;
    case 'config':
      if (n.role !== 'guest' || n.configured) break;
      if (m.v !== ONLINE.protocol) { lobbyStatus('Unterschiedliche Spielversionen – bitte beide die Seite neu laden.'); leaveOnline(); break; }
      n.configured = true;
      state.rules = m.rules;
      startOnlineSetup();
      break;
    case 'ready':
      n.readyRound[m.round] = m.commit;
      if (n.role === 'host' && n.started && m.round === n.round) n.link.send({ t: 'start', round: n.round, first: n.first });
      maybeStart();
      break;
    case 'start':
      if (n.role === 'guest' && m.round === n.round && !n.started && n.meReady) {
        n.started = true;
        clearInterval(n.readyTimer);
        startPlay(m.first === 'guest' ? 0 : 1);
      }
      break;
    case 'act':
      onRemoteAct(m);
      break;
    case 'res':
      if (n.pending && m.n === n.pending.n) {
        const p = n.pending;
        n.pending = null;
        clearInterval(p.timer);
        p.resolve(m.res || { results: [] });
      }
      break;
    case 'reveal':
      if (m.round === n.round) { n.oppReveal = m.payload; checkFair(); }
      break;
    case 'rematch':
      if (m.round > n.round) showToast('Dein Gegner möchte eine Revanche!', 4000);
      break;
    case 'bye':
      opponentLeft();
      break;
  }
}

async function onlineReady() {
  const n = state.net;
  if (!n) return;
  n.myPayload = fleetPayload(meSide().board);
  const commit = await fleetCommit(n.myPayload);
  n.meReady = true;
  state.phase = 'wait';
  setStatus('Bereit! Warte auf deinen Gegner …');
  render();
  const send = () => n.link.send({ t: 'ready', round: n.round, commit });
  send();
  clearInterval(n.readyTimer);
  n.readyTimer = setInterval(() => { if (!n.started && state.net === n) send(); else clearInterval(n.readyTimer); }, 3000);
  maybeStart();
}

function maybeStart() {
  const n = state.net;
  if (!n || n.role !== 'host' || !n.meReady || n.started || n.readyRound[n.round] === undefined) return;
  n.started = true;
  clearInterval(n.readyTimer);
  n.first = Math.random() < 0.5 ? 'host' : 'guest';
  n.link.send({ t: 'start', round: n.round, first: n.first });
  startPlay(n.first === 'host' ? 0 : 1);
}

// Eigenen Zug an den Gegner schicken und auf seine Antwort warten (mit Wiederholung)
function onlineRequest(action) {
  const n = state.net;
  if (!n) return Promise.resolve(null);
  const id = ++n.seq;
  const msg = { t: 'act', n: id, action };
  return new Promise(resolve => {
    const p = { n: id, resolve, timer: null, tries: 0 };
    n.pending = p;
    n.link.send(msg);
    p.timer = setInterval(() => {
      if (n.pending !== p || state.net !== n) { clearInterval(p.timer); return; }
      p.tries++;
      n.link.send(msg);
      if (p.tries === 3) setStatus('Verbindung hakt … warte auf Antwort des Gegners.', 'theirs');
    }, 3000);
  });
}

// Gegner greift an (oder repariert) – bei mir auflösen und Ergebnis zurückschicken
async function onRemoteAct(m) {
  const n = state.net;
  if (m.n <= n.lastHandled) {
    if (m.n === n.lastHandled && n.lastRes) n.link.send({ t: 'res', n: m.n, res: n.lastRes });
    return;
  }
  if (state.phase !== 'play' || state.turn !== 1) return;
  n.lastHandled = m.n;
  const action = m.action;
  const foe = state.sides[1];

  if (action.type === 'repair') {
    n.lastRes = { results: [] };
    n.link.send({ t: 'res', n: m.n, res: n.lastRes });
    runRepair(1, action.i);
    return;
  }
  if (action.type !== 'shot' && foe.inv[action.type] > 0) foe.inv[action.type]--;
  state.busy = true;
  const res = resolveAttack(meSide().board, action);
  n.lastRes = res;
  n.link.send({ t: 'res', n: m.n, res });
  await preFx(1, action);
  await present(1, action, res);
}

function onlineReveal() {
  const n = state.net;
  if (!n) return;
  n.link.send({ t: 'reveal', round: n.round, payload: n.myPayload });
  // Falls die Nachricht verloren geht: einmal nachschicken
  setTimeout(() => { if (state.net === n) n.link.send({ t: 'reveal', round: n.round, payload: n.myPayload }); }, 2500);
  checkFair();
}

async function checkFair() {
  const n = state.net;
  if (!n || !n.oppReveal || state.phase !== 'over') return;
  const payload = n.oppReveal;
  const ok = await verifyFleet(payload, n.readyRound[n.round], n.log);
  // Restliche Gegnerschiffe zum Ansehen aufdecken
  const view = state.sides[1].board;
  payload.s.forEach((cells, f) => {
    if (!view.ships[f] && Array.isArray(cells) && cells.length) {
      const horiz = cells.length < 2 || cells[1] - cells[0] === 1;
      view.ships[f] = { name: FLEET[f].name, len: cells.length, cells, horiz, hits: 0, sunk: false };
    }
  });
  el.endFair.hidden = false;
  el.endFair.textContent = ok
    ? '✓ Fair gespielt: Die Antworten des Gegners passen zu seiner Flotte.'
    : '⚠ Achtung: Die Antworten des Gegners passen nicht zu seiner aufgedeckten Flotte.';
  el.endFair.className = 'fair ' + (ok ? 'ok' : 'bad');
  render();
}

function onlineRematch() {
  const n = state.net;
  if (!n) { showMenu(); return; }
  n.round++;
  n.started = false;
  n.meReady = false;
  n.log = [];
  n.oppReveal = null;
  n.link.send({ t: 'rematch', round: n.round });
  resetShots(state.sides[0].board);
  state.sides[1] = makeSide('Gegner', 'remote');
  enterSetup(0, true);
  setStatus('Revanche! Deine Aufstellung ist noch da – anpassen und „Bereit“ tippen.');
}

function opponentLeft() {
  const n = state.net;
  if (!n) return;
  if (state.phase === 'lobby') return;
  leaveOnline();
  if (state.phase === 'over') { showToast('Dein Gegner hat das Spiel verlassen.', 3500); return; }
  state.phase = 'over';
  state.busy = false;
  render();
  setStatus('Dein Gegner hat das Spiel verlassen.');
  el.endFair.hidden = true;
  openEndDialog('Spiel beendet', 'Dein Gegner hat das Spiel verlassen oder die Verbindung verloren.', 'Zum Menü', false, '');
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
  joinGame(code);
})();

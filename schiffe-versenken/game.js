'use strict';

/* ============================================================
   Schiffe versenken – Spiel gegen den Computer
   Feld 10×10, Schiffe dürfen sich nicht berühren (auch nicht über Eck).
   ============================================================ */

const SIZE = 10;
const LETTERS = 'ABCDEFGHIJ';
const FLEET = [
  { name: 'Schlachtschiff', len: 5 },
  { name: 'Kreuzer', len: 4 },
  { name: 'Fregatte', len: 3 },
  { name: 'Zerstörer', len: 3 },
  { name: 'U-Boot', len: 2 },
];

// Schuss-Zustände pro Feld
const NONE = 0, MISS = 1, HIT = 2, SUNK = 3, AUTO = 4; // AUTO = Wasser neben versenktem Schiff

// Animationszeiten (bei "weniger Bewegung" im System deutlich kürzer)
const REDUCED = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const T = REDUCED
  ? { incoming: 0, aim: 120, between: 350, sinkPause: 200, endDialog: 400 }
  : { incoming: 280, aim: 420, between: 520, sinkPause: 450, endDialog: 1100 };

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

const settings = Object.assign({ difficulty: 'normal', bonusShot: true }, store.get('settings', {}));
const stats = Object.assign({ wins: 0, losses: 0 }, store.get('stats', {}));

/* ---------- Hilfsfunktionen ---------- */
const idx = (r, c) => r * SIZE + c;
const rowOf = i => Math.floor(i / SIZE);
const colOf = i => i % SIZE;
const inside = (r, c) => r >= 0 && r < SIZE && c >= 0 && c < SIZE;
const coord = i => LETTERS[colOf(i)] + (rowOf(i) + 1);
const pick = arr => arr[Math.floor(Math.random() * arr.length)];
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

function neighbors8(i) {
  const r = rowOf(i), c = colOf(i), out = [];
  for (let dr = -1; dr <= 1; dr++) {
    for (let dc = -1; dc <= 1; dc++) {
      if ((dr || dc) && inside(r + dr, c + dc)) out.push(idx(r + dr, c + dc));
    }
  }
  return out;
}

function neighbors4(i) {
  const r = rowOf(i), c = colOf(i), out = [];
  [[-1, 0], [1, 0], [0, -1], [0, 1]].forEach(([dr, dc]) => {
    if (inside(r + dr, c + dc)) out.push(idx(r + dr, c + dc));
  });
  return out;
}

function shipCells(r, c, len, horiz) {
  const cells = [];
  for (let k = 0; k < len; k++) {
    const rr = horiz ? r : r + k;
    const cc = horiz ? c + k : c;
    if (!inside(rr, cc)) return null;
    cells.push(idx(rr, cc));
  }
  return cells;
}

/* ---------- Spielfeld-Modell ---------- */
function createBoard() {
  return {
    ships: FLEET.map(() => null),             // pro Flottenplatz: {name,len,cells,horiz,hits,sunk}
    grid: new Array(SIZE * SIZE).fill(-1),    // Flottenindex oder -1
    shots: new Array(SIZE * SIZE).fill(NONE),
  };
}

function canPlace(board, cells) {
  if (!cells) return false;
  return cells.every(i =>
    board.grid[i] === -1 && neighbors8(i).every(n => board.grid[n] === -1)
  );
}

function placeShip(board, f, cells, horiz) {
  board.ships[f] = { name: FLEET[f].name, len: FLEET[f].len, cells, horiz, hits: 0, sunk: false };
  cells.forEach(i => { board.grid[i] = f; });
}

function removeShip(board, f) {
  const s = board.ships[f];
  if (!s) return;
  s.cells.forEach(i => { board.grid[i] = -1; });
  board.ships[f] = null;
}

function clearBoard(board) {
  FLEET.forEach((_, f) => removeShip(board, f));
}

function randomFleet(board) {
  for (let attempt = 0; attempt < 500; attempt++) {
    clearBoard(board);
    let ok = true;
    for (let f = 0; f < FLEET.length && ok; f++) {
      ok = false;
      for (let t = 0; t < 400; t++) {
        const horiz = Math.random() < 0.5;
        const len = FLEET[f].len;
        const r = Math.floor(Math.random() * (horiz ? SIZE : SIZE - len + 1));
        const c = Math.floor(Math.random() * (horiz ? SIZE - len + 1 : SIZE));
        const cells = shipCells(r, c, len, horiz);
        if (canPlace(board, cells)) { placeShip(board, f, cells, horiz); ok = true; break; }
      }
    }
    if (ok) return;
  }
}

const allPlaced = board => board.ships.every(Boolean);
const allSunk = board => board.ships.every(s => s && s.sunk);

function fire(board, i) {
  if (board.shots[i] !== NONE) return { result: 'already' };
  const f = board.grid[i];
  if (f === -1) {
    board.shots[i] = MISS;
    return { result: 'miss' };
  }
  const ship = board.ships[f];
  board.shots[i] = HIT;
  ship.hits++;
  if (ship.hits < ship.len) return { result: 'hit', ship };

  ship.sunk = true;
  ship.cells.forEach(c => { board.shots[c] = SUNK; });
  // Rund um ein versenktes Schiff kann nichts sein -> als Wasser markieren
  ship.cells.forEach(c => neighbors8(c).forEach(n => {
    if (board.shots[n] === NONE) board.shots[n] = AUTO;
  }));
  return { result: 'sunk', ship };
}

/* ---------- Computer-Gegner ---------- */
function aiPick(board, difficulty) {
  const unknown = [];
  const openHits = [];
  for (let i = 0; i < SIZE * SIZE; i++) {
    if (board.shots[i] === NONE) unknown.push(i);
    else if (board.shots[i] === HIT) openHits.push(i);
  }

  if (difficulty === 'leicht') return pick(unknown);
  if (difficulty === 'schwer') return densityPick(board, unknown, openHits);
  return huntTargetPick(board, unknown, openHits);
}

// Normal: zufällig im Schachbrettmuster suchen, nach einem Treffer gezielt drumherum
function huntTargetPick(board, unknown, openHits) {
  if (openHits.length) {
    const hitSet = new Set(openHits);
    let horizLine = false, vertLine = false;
    openHits.forEach(h => {
      if (colOf(h) < SIZE - 1 && hitSet.has(h + 1)) horizLine = true;
      if (hitSet.has(h + SIZE)) vertLine = true;
    });
    const candidates = [];
    openHits.forEach(h => neighbors4(h).forEach(n => {
      if (board.shots[n] !== NONE) return;
      const sameRow = rowOf(n) === rowOf(h);
      if (horizLine && !vertLine && !sameRow) return;
      if (vertLine && !horizLine && sameRow) return;
      candidates.push(n);
    }));
    if (candidates.length) return pick(candidates);
  }
  const parity = unknown.filter(i => (rowOf(i) + colOf(i)) % 2 === 0);
  return pick(parity.length ? parity : unknown);
}

// Schwer: für jedes freie Feld zählen, wie viele mögliche Schiffslagen es abdecken
function densityPick(board, unknown, openHits) {
  const hitSet = new Set(openHits);
  const remaining = board.ships.filter(s => !s.sunk).map(s => s.len);
  const score = new Array(SIZE * SIZE).fill(0);
  let anyCoveringHit = false;

  const tally = (onlyWithHits) => {
    remaining.forEach(len => {
      for (let r = 0; r < SIZE; r++) {
        for (let c = 0; c < SIZE; c++) {
          [true, false].forEach(horiz => {
            const cells = shipCells(r, c, len, horiz);
            if (!cells) return;
            let covered = 0;
            for (const i of cells) {
              const s = board.shots[i];
              if (s === HIT) covered++;
              else if (s !== NONE) return;
            }
            if (onlyWithHits && covered === 0) return;
            // Ein Schiff kann keinen fremden Treffer berühren
            const cellSet = new Set(cells);
            for (const i of cells) {
              for (const n of neighbors8(i)) {
                if (hitSet.has(n) && !cellSet.has(n)) return;
              }
            }
            if (covered) anyCoveringHit = true;
            const w = covered ? 1 + covered * 25 : 1;
            cells.forEach(i => { if (board.shots[i] === NONE) score[i] += w; });
          });
        }
      }
    });
  };

  tally(openHits.length > 0);
  if (openHits.length && !anyCoveringHit) tally(false);

  let best = -1, bestCells = [];
  unknown.forEach(i => {
    if (score[i] > best) { best = score[i]; bestCells = [i]; }
    else if (score[i] === best) bestCells.push(i);
  });
  return best > 0 ? pick(bestCells) : pick(unknown);
}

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

/* ---------- Spielzustand ---------- */
const state = {
  phase: 'setup',      // setup | play | over
  player: createBoard(),
  enemy: createBoard(),
  selected: 0,
  horiz: true,
  turn: 'player',
  busy: false,
  shots: 0,
  hits: 0,
  lastPlayerShot: -1,
  lastEnemyShot: -1,
  gameId: 0,           // verhindert, dass alte Computer-Züge in ein neues Spiel feuern
};

/* ---------- DOM ---------- */
const $ = id => document.getElementById(id);
const el = {
  game: $('game'),
  status: $('status'),
  statusText: $('statusText'),
  ownWrap: $('ownWrap'),
  enemyWrap: $('enemyWrap'),
  ownBoard: $('ownBoard'),
  enemyBoard: $('enemyBoard'),
  ownFleet: $('ownFleet'),
  enemyFleet: $('enemyFleet'),
  picker: $('shipPicker'),
  rotateLabel: $('rotateLabel'),
  btnRotate: $('btnRotate'),
  btnRandom: $('btnRandom'),
  btnClear: $('btnClear'),
  btnStart: $('btnStart'),
  btnNew: $('btnNew'),
  score: $('score'),
  btnSettings: $('btnSettings'),
  settingsDlg: $('settingsDlg'),
  record: $('record'),
  btnResetStats: $('btnResetStats'),
  endDlg: $('endDlg'),
  endTitle: $('endTitle'),
  endText: $('endText'),
  confetti: $('confetti'),
};

// Alles wird fest ins Raster gesetzt, damit Schiffe und Effekte darüber liegen können
function gridPlace(node, r, c, rowSpan = 1, colSpan = 1) {
  node.style.gridRow = `${r + 2} / span ${rowSpan}`;
  node.style.gridColumn = `${c + 2} / span ${colSpan}`;
}

/* Lichtreflexe im Wasser: einmal beim Start als nahtlos kachelbare Textur berechnet,
   danach nur noch per CSS verschoben (schont den Handy-Akku). */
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

  if (withRadar) {
    const radar = add('radar', '', '2 / span 10', '2 / span 10');
    radar.setAttribute('aria-hidden', 'true');
  }

  const cells = [];
  for (let r = 0; r < SIZE; r++) {
    for (let c = 0; c < SIZE; c++) {
      const i = idx(r, c);
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'cell';
      b.setAttribute('aria-label', coord(i));
      gridPlace(b, r, c);
      // Ebene für Rauch, Blasen und Wellenringe (versetzt, damit nicht alles im Takt pulsiert)
      const m = document.createElement('i');
      m.className = 'm';
      m.style.setProperty('--rd', (-((i * 0.37) % 3.2)).toFixed(2) + 's');
      b.appendChild(m);
      b.addEventListener('click', () => onCell(i));
      if (onHover) {
        b.addEventListener('pointerenter', e => { if (e.pointerType === 'mouse') onHover(i); });
      }
      container.appendChild(b);
      cells.push(b);
    }
  }
  if (onHover) container.addEventListener('pointerleave', () => onHover(-1));
  container._ships = new Map();
  return cells;
}

const ownCells = buildBoard(el.ownBoard, onOwnCell, onOwnHover);
const enemyCells = buildBoard(el.enemyBoard, onEnemyCell, null, true);

/* ---------- Effekte ---------- */
function fx(boardEl, i, type, duration = 900) {
  if (REDUCED) return;
  const d = document.createElement('div');
  d.className = 'fx ' + type;
  gridPlace(d, rowOf(i), colOf(i));
  if (type.startsWith('boom')) {
    // Funken in alle Richtungen
    for (let k = 0; k < 8; k++) {
      const s = document.createElement('i');
      s.className = 'spark';
      s.style.setProperty('--a', (k * 45 + Math.random() * 30) + 'deg');
      s.style.setProperty('--dist', (650 + Math.random() * 500) + '%');
      d.appendChild(s);
    }
  } else if (type === 'splash') {
    // Wassersäule und Tropfen nach oben
    const col = document.createElement('i');
    col.className = 'column';
    d.appendChild(col);
    for (let k = 0; k < 6; k++) {
      const s = document.createElement('i');
      s.className = 'drop';
      s.style.setProperty('--a', (-150 + k * 24 + Math.random() * 10) + 'deg');
      s.style.setProperty('--dist', (450 + Math.random() * 350) + '%');
      d.appendChild(s);
    }
  }
  boardEl.appendChild(d);
  setTimeout(() => d.remove(), duration);
}

function impactFx(boardEl, i, res) {
  if (res.result === 'miss') {
    fx(boardEl, i, 'splash');
  } else if (res.result === 'hit') {
    fx(boardEl, i, 'boom');
  } else if (res.result === 'sunk') {
    res.ship.cells.forEach((c, k) => setTimeout(() => fx(boardEl, c, 'boom big', 1000), k * 90));
  }
}

function shake(wrap) {
  if (REDUCED) return;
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

/* ---------- Darstellung ---------- */
const SHOT_CLASS = { [MISS]: 'miss', [HIT]: 'hit', [SUNK]: 'sunk', [AUTO]: 'auto' };
const SHOT_LABEL = { [MISS]: ', Wasser', [AUTO]: ', Wasser', [HIT]: ', Treffer', [SUNK]: ', versenkt' };

function renderCells(cells, board, last) {
  cells.forEach((b, i) => {
    const shot = board.shots[i];
    let cls = 'cell';
    cls += SHOT_CLASS[shot] ? ' ' + SHOT_CLASS[shot] : ' open';
    if (i === last) cls += ' last';
    if (b.className !== cls) b.className = cls;
    b.setAttribute('aria-label', coord(i) + (SHOT_LABEL[shot] || ''));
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
      node.dataset.anim = state.phase === 'setup' ? 'drop' : '';
      node.innerHTML = shipSVG(f, ship.horiz);
      node.style.setProperty('--d', (-f * 0.7) + 's');
      const [r, c] = [rowOf(ship.cells[0]), colOf(ship.cells[0])];
      gridPlace(node, r, c, ship.horiz ? 1 : ship.len, ship.horiz ? ship.len : 1);
      boardEl.appendChild(node);
      cache.set(f, node);
    }
    let cls = `ship-model ${look}`;
    if (node.dataset.anim && look === 'afloat') cls += ' ' + node.dataset.anim;
    if (which === 'own' && state.phase === 'setup' && f === state.selected) cls += ' picked';
    if (node.className !== cls) node.className = cls;
  });
}

function renderFleet(container, board) {
  container.innerHTML = '';
  board.ships.forEach(s => {
    if (!s) return;
    const m = document.createElement('span');
    m.className = 'mini' + (s.sunk ? ' sunk' : '');
    m.title = s.name + (s.sunk ? ' (versenkt)' : '');
    for (let k = 0; k < s.len; k++) m.appendChild(document.createElement('i'));
    container.appendChild(m);
  });
}

function renderPicker() {
  el.picker.innerHTML = '';
  FLEET.forEach((s, f) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'ship-btn' + (state.selected === f ? ' selected' : '') + (state.player.ships[f] ? ' placed' : '');
    b.innerHTML = `<span class="name">${s.name} <span class="chk">✓</span></span>` +
                  `<span class="thumb ship-model">${shipSVG(f, true)}</span>`;
    b.querySelector('.thumb').style.width = (s.len * 18) + 'px';
    b.addEventListener('click', () => {
      state.selected = f;
      if (state.player.ships[f]) state.horiz = state.player.ships[f].horiz;
      render();
    });
    el.picker.appendChild(b);
  });
  el.rotateLabel.textContent = state.horiz ? 'Waagerecht' : 'Senkrecht';
  el.btnStart.disabled = !allPlaced(state.player);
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

function render() {
  el.game.dataset.phase = state.phase;
  renderCells(ownCells, state.player, state.lastEnemyShot);
  renderCells(enemyCells, state.enemy, state.lastPlayerShot);
  renderShips(el.ownBoard, state.player, 'own');
  renderShips(el.enemyBoard, state.enemy, 'enemy');

  el.ownBoard.classList.toggle('placing', state.phase === 'setup');
  el.enemyBoard.classList.toggle('clickable', state.phase === 'play' && state.turn === 'player' && !state.busy);
  el.enemyBoard.classList.toggle('scanning', state.phase === 'play');

  if (state.phase === 'setup') renderPicker();
  renderFleet(el.ownFleet, state.player);
  renderFleet(el.enemyFleet, state.enemy);

  const quote = state.shots ? Math.round((state.hits / state.shots) * 100) : 0;
  const diffName = { leicht: 'Leicht', normal: 'Normal', schwer: 'Schwer' }[settings.difficulty];
  el.score.textContent = `Schüsse: ${state.shots} · Treffer: ${state.hits} · Quote: ${quote} % · Gegner: ${diffName}`;
}

/* ---------- Aufstellen ---------- */
let hoverCell = -1;

function anchoredCells(i, len, horiz) {
  let r = rowOf(i), c = colOf(i);
  if (horiz) c = Math.min(c, SIZE - len);
  else r = Math.min(r, SIZE - len);
  return shipCells(r, c, len, horiz);
}

function nextUnplaced() {
  const n = state.player.ships.findIndex(s => !s);
  return n === -1 ? state.selected : n;
}

function clearPreview() {
  ownCells.forEach(b => b.classList.remove('prev-ok', 'prev-bad'));
}

function onOwnCell(i) {
  if (state.phase !== 'setup') return;
  clearPreview();
  const board = state.player;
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
  setStatus(allPlaced(board) ? 'Alles aufgestellt – Spiel starten!' : `Weiter mit: ${FLEET[state.selected].name}`);
  render();
}

function onOwnHover(i) {
  hoverCell = i;
  if (state.phase !== 'setup') return;
  clearPreview();
  if (i < 0 || state.player.grid[i] !== -1) return;
  const sel = state.selected;
  const board = state.player;
  // Vorschau ohne das ausgewählte Schiff selbst
  const saved = board.ships[sel];
  if (saved) removeShip(board, sel);
  const cells = anchoredCells(i, FLEET[sel].len, state.horiz);
  const ok = canPlace(board, cells);
  if (saved) placeShip(board, sel, saved.cells, saved.horiz);
  (cells || []).forEach(c => ownCells[c].classList.add(ok ? 'prev-ok' : 'prev-bad'));
}

el.btnRotate.addEventListener('click', () => {
  state.horiz = !state.horiz;
  render();
  if (hoverCell >= 0) onOwnHover(hoverCell);
});

el.btnRandom.addEventListener('click', () => {
  clearPreview();
  randomFleet(state.player);
  state.selected = 0;
  setStatus('Flotte zufällig aufgestellt. Passt? Dann los!');
  render();
});

el.btnClear.addEventListener('click', () => {
  clearPreview();
  clearBoard(state.player);
  state.selected = 0;
  setStatus('Stell deine Flotte auf.');
  render();
});

el.btnStart.addEventListener('click', startGame);

/* ---------- Spielablauf ---------- */
function resetRound() {
  state.gameId++;
  state.turn = 'player';
  state.busy = false;
  state.shots = 0;
  state.hits = 0;
  state.lastPlayerShot = -1;
  state.lastEnemyShot = -1;
}

function startGame() {
  if (!allPlaced(state.player)) return;
  clearPreview();
  resetRound();
  state.enemy = createBoard();
  randomFleet(state.enemy);
  state.phase = 'play';
  setStatus('Du bist dran – tippe ein Feld beim Gegner an.', 'mine');
  render();
  el.enemyWrap.scrollIntoView({ behavior: REDUCED ? 'auto' : 'smooth', block: 'nearest' });
}

async function onEnemyCell(i) {
  if (state.phase !== 'play' || state.turn !== 'player' || state.busy) return;
  if (state.enemy.shots[i] !== NONE) return;
  const game = state.gameId;

  state.busy = true;
  render();
  fx(el.enemyBoard, i, 'incoming', T.incoming + 60);
  await wait(T.incoming);
  if (game !== state.gameId) return;

  const res = fire(state.enemy, i);
  state.shots++;
  state.lastPlayerShot = i;
  impactFx(el.enemyBoard, i, res);
  const where = coord(i);

  if (res.result === 'miss') {
    setStatus(`${where}: Wasser. Der Gegner ist dran …`, 'theirs');
    render();
    state.turn = 'enemy';
    scheduleAi(T.between + 200);
    return;
  }

  state.hits++;
  vibrate(res.result === 'sunk' ? [40, 60, 90] : 35);
  if (allSunk(state.enemy)) { render(); finish(true); return; }

  const text = res.result === 'sunk' ? `${where}: ${res.ship.name} versenkt!` : `${where}: Treffer!`;
  if (settings.bonusShot) {
    if (res.result === 'sunk') await wait(T.sinkPause);
    if (game !== state.gameId) return;
    state.busy = false;
    setStatus(`${text} Du darfst nochmal.`, 'mine');
    render();
  } else {
    setStatus(`${text} Der Gegner ist dran …`, 'theirs');
    render();
    state.turn = 'enemy';
    scheduleAi(T.between + 200);
  }
}

function scheduleAi(delay) {
  const game = state.gameId;
  setTimeout(() => aiTurn(game), delay);
}

async function aiTurn(game) {
  if (state.phase !== 'play' || game !== state.gameId) return;
  const i = aiPick(state.player, settings.difficulty);
  fx(el.ownBoard, i, 'aim', T.aim + 60);
  await wait(T.aim);
  if (state.phase !== 'play' || game !== state.gameId) return;

  const res = fire(state.player, i);
  state.lastEnemyShot = i;
  impactFx(el.ownBoard, i, res);
  const where = coord(i);

  if (res.result === 'miss') {
    state.turn = 'player';
    state.busy = false;
    setStatus(`Gegner schießt auf ${where}: Wasser. Du bist dran.`, 'mine');
    render();
    return;
  }

  shake(el.ownWrap);
  vibrate(res.result === 'sunk' ? [80, 60, 120] : 60);
  if (allSunk(state.player)) { render(); finish(false); return; }

  const text = res.result === 'sunk'
    ? `Gegner versenkt deinen ${res.ship.name} (${where})!`
    : `Gegner trifft auf ${where}!`;

  if (settings.bonusShot) {
    setStatus(`${text} Er schießt nochmal …`, 'theirs');
    render();
    scheduleAi(T.between + (res.result === 'sunk' ? T.sinkPause : 0));
  } else {
    state.turn = 'player';
    state.busy = false;
    setStatus(`${text} Du bist dran.`, 'mine');
    render();
  }
}

function finish(won) {
  state.phase = 'over';
  state.busy = false;
  if (won) stats.wins++; else stats.losses++;
  store.set('stats', stats);
  const quote = state.shots ? Math.round((state.hits / state.shots) * 100) : 0;
  setStatus(won ? 'Gewonnen! Alle gegnerischen Schiffe versenkt.' : 'Verloren – deine Flotte ist gesunken.');
  render();

  el.endTitle.textContent = won ? 'Gewonnen!' : 'Verloren';
  el.endTitle.className = won ? 'win' : 'lose';
  el.endText.textContent =
    `${won ? 'Alle gegnerischen Schiffe versenkt' : 'Der Gegner hat deine Flotte versenkt'} – ` +
    `${plural(state.shots, 'Schuss', 'Schüsse')}, Trefferquote ${quote} %. ` +
    `Bilanz: ${plural(stats.wins, 'Sieg', 'Siege')}, ${plural(stats.losses, 'Niederlage', 'Niederlagen')}.`;
  const game = state.gameId;
  // Konfetti zuerst sichtbar lassen, der Dialog kommt etwas später
  if (won) setTimeout(() => { if (game === state.gameId) confetti(); }, T.sinkPause);
  setTimeout(() => {
    if (game !== state.gameId || state.phase !== 'over') return;
    openDialog(el.endDlg);
  }, won ? T.endDialog + 900 : T.endDialog);
}

function newGame() {
  resetRound();
  state.phase = 'setup';
  state.enemy = createBoard();
  state.player.shots.fill(NONE);
  state.player.ships.forEach(s => { if (s) { s.hits = 0; s.sunk = false; } });
  state.selected = nextUnplaced();
  setStatus(allPlaced(state.player)
    ? 'Deine letzte Aufstellung ist noch da – anpassen oder direkt starten.'
    : 'Stell deine Flotte auf.');
  render();
}

el.btnNew.addEventListener('click', () => {
  if (state.phase === 'play' && state.shots > 0 && !confirm('Laufendes Spiel abbrechen?')) return;
  newGame();
});

/* ---------- Dialoge ---------- */
function openDialog(dlg) {
  if (dlg.open) return;
  if (typeof dlg.showModal === 'function') dlg.showModal();
  else dlg.setAttribute('open', '');
}

function renderRecord() {
  el.record.textContent =
    `Bilanz auf diesem Gerät: ${plural(stats.wins, 'Sieg', 'Siege')}, ${plural(stats.losses, 'Niederlage', 'Niederlagen')}`;
}

el.btnSettings.addEventListener('click', () => {
  const form = el.settingsDlg.querySelector('form');
  form.difficulty.value = settings.difficulty;
  form.bonusShot.checked = settings.bonusShot;
  renderRecord();
  openDialog(el.settingsDlg);
});

el.settingsDlg.addEventListener('change', () => {
  const form = el.settingsDlg.querySelector('form');
  settings.difficulty = form.difficulty.value;
  settings.bonusShot = form.bonusShot.checked;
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

el.endDlg.addEventListener('close', () => {
  if (el.endDlg.returnValue === 'again') newGame();
});

/* ---------- Start ---------- */
render();

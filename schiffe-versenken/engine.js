'use strict';

/* ============================================================
   Schiffe versenken – Spielregeln, Power-ups, Computergegner
   (keine Bildschirmlogik, die steckt in game.js)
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

// Power-ups: kommen aus versteckten Kisten im Wasser
const CRATE_COUNT = 5;
const POWERUPS = {
  sonar:   { name: 'Sonar',      free: true,  hint: 'Tippe die Mitte des Suchgebiets an (3×3). Kostet keinen Zug.' },
  torpedo: { name: 'Torpedo',    free: false, hint: 'Tippe ein Feld an – der Torpedo läuft vom näheren Rand los.' },
  salvo:   { name: 'Streufeuer', free: false, hint: 'Tippe die Mitte an – trifft 5 Felder in Kreuzform.' },
  repair:  { name: 'Reparatur',  free: false, hint: 'Tippe ein beschädigtes Feld deiner Flotte an.' },
};
const POWERUP_IDS = Object.keys(POWERUPS);
const emptyInventory = () => ({ sonar: 0, torpedo: 0, salvo: 0, repair: 0 });

/* ---------- Hilfsfunktionen ---------- */
const idx = (r, c) => r * SIZE + c;
const rowOf = i => Math.floor(i / SIZE);
const colOf = i => i % SIZE;
const inside = (r, c) => r >= 0 && r < SIZE && c >= 0 && c < SIZE;
const coord = i => LETTERS[colOf(i)] + (rowOf(i) + 1);
const pick = arr => arr[Math.floor(Math.random() * arr.length)];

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

// Wirkungsbereiche der Power-ups
const areaCells = i => [i, ...neighbors8(i)].sort((a, b) => a - b);          // Sonar 3×3
const plusCells = i => [i, ...neighbors4(i)];                                  // Streufeuer
function torpedoPath(axis, index, from) {                                      // Torpedo
  const path = [];
  for (let k = 0; k < SIZE; k++) path.push(axis === 'row' ? idx(index, k) : idx(k, index));
  return from === 'end' ? path.reverse() : path;
}
// Torpedo-Ziel aus einem angetippten Feld: startet am näheren Rand
function torpedoTarget(i, axis) {
  const along = axis === 'row' ? colOf(i) : rowOf(i);
  return { type: 'torpedo', axis, index: axis === 'row' ? rowOf(i) : colOf(i), from: along < SIZE / 2 ? 'start' : 'end' };
}

/* ---------- Spielfeld ---------- */
function createBoard() {
  return {
    ships: FLEET.map(() => null),             // pro Flottenplatz: {name,len,cells,horiz,hits,sunk}
    grid: new Array(SIZE * SIZE).fill(-1),    // Flottenindex oder -1
    shots: new Array(SIZE * SIZE).fill(NONE),
    crates: new Set(),                        // noch versteckte Kisten
    crateList: [],                            // alle Kisten zu Spielbeginn (für die Fairness-Prüfung)
    found: new Set(),                         // bereits gefundene Kisten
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

// Kisten nur auf Wasser, das kein Schiff berührt (sonst würden sie beim Versenken automatisch aufgedeckt)
function placeCrates(board, count = CRATE_COUNT) {
  const free = [];
  for (let i = 0; i < SIZE * SIZE; i++) {
    if (board.grid[i] === -1 && neighbors8(i).every(n => board.grid[n] === -1)) free.push(i);
  }
  board.crates = new Set();
  while (board.crates.size < Math.min(count, free.length)) board.crates.add(pick(free));
  board.crateList = [...board.crates].sort((a, b) => a - b);
  board.found = new Set();
}

function resetShots(board) {
  board.shots.fill(NONE);
  board.ships.forEach(s => { if (s) { s.hits = 0; s.sunk = false; } });
  board.crates = new Set();
  board.crateList = [];
  board.found = new Set();
}

const allPlaced = board => board.ships.every(Boolean);
const allSunk = board => board.ships.every(s => s && s.sunk);

/* ---------- Schießen ---------- */
// Ergebnis ist reines JSON (wird online so verschickt)
function fire(board, i) {
  if (board.shots[i] !== NONE) return null;
  const f = board.grid[i];
  if (f === -1) {
    board.shots[i] = MISS;
    const out = { i, result: 'miss' };
    if (board.crates.has(i)) {
      board.crates.delete(i);
      board.found.add(i);
      out.crate = pick(POWERUP_IDS);
    }
    return out;
  }
  const ship = board.ships[f];
  board.shots[i] = HIT;
  ship.hits++;
  if (ship.hits < ship.len) return { i, result: 'hit', ship: { f, name: ship.name } };

  ship.sunk = true;
  markSunk(board, ship.cells);
  return { i, result: 'sunk', ship: { f, name: ship.name, cells: ship.cells.slice() } };
}

function markSunk(board, cells) {
  cells.forEach(c => { board.shots[c] = SUNK; });
  // Rund um ein versenktes Schiff kann nichts sein -> als Wasser markieren
  cells.forEach(c => neighbors8(c).forEach(n => {
    if (board.shots[n] === NONE) board.shots[n] = AUTO;
  }));
}

// Angriff (Schuss, Streufeuer, Torpedo) oder Sonar auf ein Feld auflösen
function resolveAttack(board, action) {
  switch (action.type) {
    case 'shot': {
      const r = fire(board, action.i);
      return { results: r ? [r] : [] };
    }
    case 'salvo':
      return { results: plusCells(action.i).map(i => fire(board, i)).filter(Boolean) };
    case 'torpedo': {
      // läuft unter Wasser, überspringt Bekanntes, stoppt am ersten unbeschädigten Schiffsteil
      const results = [];
      for (const i of torpedoPath(action.axis, action.index, action.from)) {
        if (board.shots[i] !== NONE) continue;
        const r = fire(board, i);
        results.push(r);
        if (r.result !== 'miss') break;
      }
      return { results };
    }
    case 'sonar': {
      const count = areaCells(action.i).filter(i => board.grid[i] !== -1 && board.shots[i] === NONE).length;
      return { results: [], sonar: { i: action.i, count } };
    }
    default:
      return { results: [] };
  }
}

// Online: Ergebnisse des Gegners auf die eigene Ansicht seines Feldes übertragen
function applyResultsToView(view, res) {
  res.results.forEach(r => {
    if (r.result === 'miss') {
      view.shots[r.i] = MISS;
      if (r.crate) view.found.add(r.i);
    } else if (r.result === 'hit') {
      view.shots[r.i] = HIT;
    } else if (r.result === 'sunk') {
      const cells = r.ship.cells;
      const horiz = cells.length < 2 || cells[1] - cells[0] === 1;
      view.ships[r.ship.f] = { name: r.ship.name, len: cells.length, cells, horiz, hits: cells.length, sunk: true };
      cells.forEach(c => { view.grid[c] = r.ship.f; });
      markSunk(view, cells);
    }
  });
}

/* ---------- Reparatur ---------- */
function repairableCells(board) {
  const out = [];
  board.ships.forEach(s => {
    if (s && !s.sunk) s.cells.forEach(c => { if (board.shots[c] === HIT) out.push(c); });
  });
  return out;
}

function repairCell(board, i) {
  const f = board.grid[i];
  if (f === -1 || board.shots[i] !== HIT || !board.ships[f] || board.ships[f].sunk) return false;
  board.shots[i] = NONE;
  board.ships[f].hits--;
  return true;
}

/* ---------- Computer-Gegner ---------- */
function createAiMemory() {
  return { cleared: new Set(), focus: null, sonarUsed: false };
}

function scanBoard(board, mem) {
  const unknown = [], openHits = [];
  for (let i = 0; i < SIZE * SIZE; i++) {
    if (board.shots[i] === NONE && !(mem && mem.cleared.has(i))) unknown.push(i);
    else if (board.shots[i] === HIT) openHits.push(i);
  }
  return { unknown, openHits };
}

// Für jedes Feld zählen, wie viele mögliche Schiffslagen es abdecken (Treffer zählen stark)
function densityScores(board, mem, openHits) {
  const hitSet = new Set(openHits);
  const blocked = i => (board.shots[i] !== NONE && board.shots[i] !== HIT) || (mem && mem.cleared.has(i));
  // Längen der noch schwimmenden Schiffe (funktioniert auch, wenn nur versenkte Schiffe bekannt sind)
  const lens = FLEET.map((f, k) => (board.ships[k] && board.ships[k].sunk ? null : f.len)).filter(Boolean);
  const score = new Array(SIZE * SIZE).fill(0);
  let anyCovering = false;

  const tally = onlyWithHits => {
    lens.forEach(len => {
      for (let r = 0; r < SIZE; r++) {
        for (let c = 0; c < SIZE; c++) {
          for (const horiz of [true, false]) {
            const cells = shipCells(r, c, len, horiz);
            if (!cells || cells.some(blocked)) continue;
            const covered = cells.filter(i => hitSet.has(i)).length;
            if (onlyWithHits && !covered) continue;
            // Ein Schiff kann keinen fremden Treffer berühren
            const set = new Set(cells);
            if (cells.some(i => neighbors8(i).some(n => hitSet.has(n) && !set.has(n)))) continue;
            if (covered) anyCovering = true;
            const w = covered ? 1 + covered * 25 : 1;
            cells.forEach(i => { if (board.shots[i] === NONE) score[i] += w; });
          }
        }
      }
    });
  };
  tally(openHits.length > 0);
  if (openHits.length && !anyCovering) tally(false);
  return score;
}

function bestOf(candidates, scoreOf) {
  let best = -Infinity, bestCells = [];
  candidates.forEach(i => {
    const s = scoreOf(i);
    if (s > best) { best = s; bestCells = [i]; }
    else if (s === best) bestCells.push(i);
  });
  return pick(bestCells);
}

function aiPickCell(board, difficulty, mem) {
  const { unknown, openHits } = scanBoard(board, mem);
  const pool0 = unknown.length ? unknown : scanBoard(board, null).unknown;
  if (difficulty === 'leicht') return pick(pool0);

  // Nach einem Sonar-Fund im Suchgebiet bleiben
  let pool = pool0;
  if (mem.focus) {
    const f = mem.focus.filter(i => board.shots[i] === NONE);
    if (f.length && !openHits.length) pool = f; else if (!f.length) mem.focus = null;
  }

  if (difficulty === 'schwer') {
    const score = densityScores(board, mem, openHits);
    const cand = openHits.length ? pool0 : pool;
    return bestOf(cand, i => score[i] + Math.random() * 0.01);
  }

  // Normal: nach einem Treffer gezielt drumherum, sonst Schachbrettmuster
  if (openHits.length) {
    const hitSet = new Set(openHits);
    let horizLine = false, vertLine = false;
    openHits.forEach(h => {
      if (colOf(h) < SIZE - 1 && hitSet.has(h + 1)) horizLine = true;
      if (hitSet.has(h + SIZE)) vertLine = true;
    });
    const candidates = [];
    openHits.forEach(h => neighbors4(h).forEach(n => {
      if (board.shots[n] !== NONE || mem.cleared.has(n)) return;
      const sameRow = rowOf(n) === rowOf(h);
      if (horizLine && !vertLine && !sameRow) return;
      if (vertLine && !horizLine && sameRow) return;
      candidates.push(n);
    }));
    if (candidates.length) return pick(candidates);
  }
  const parity = pool.filter(i => (rowOf(i) + colOf(i)) % 2 === 0);
  return pick(parity.length ? parity : pool);
}

// Entscheidet den nächsten Zug des Computers (inklusive Power-ups)
function aiDecide(foeBoard, ownBoard, inv, difficulty, mem) {
  const { unknown, openHits } = scanBoard(foeBoard, mem);
  const chance = difficulty === 'leicht' ? 0.35 : 1;
  const use = id => inv[id] > 0 && Math.random() < chance;

  const damaged = repairableCells(ownBoard);
  if (damaged.length && use('repair')) return { type: 'repair', i: damaged[0] };

  if (!openHits.length && unknown.length) {
    const score = difficulty === 'schwer'
      ? densityScores(foeBoard, mem, [])
      : foeBoard.shots.map((s, i) => (s === NONE && !mem.cleared.has(i) ? 1 : 0));
    const sum = cells => cells.reduce((acc, i) => acc + score[i], 0);
    if (!mem.sonarUsed && !mem.focus && use('sonar')) {
      mem.sonarUsed = true;
      return { type: 'sonar', i: bestOf(unknown, i => sum(areaCells(i)) + Math.random() * 0.01) };
    }
    if (use('salvo')) {
      return { type: 'salvo', i: bestOf(unknown, i => sum(plusCells(i).filter(c => foeBoard.shots[c] === NONE)) + Math.random() * 0.01) };
    }
    if (use('torpedo')) {
      const options = [];
      for (const axis of ['row', 'col']) {
        for (let k = 0; k < SIZE; k++) {
          for (const from of ['start', 'end']) options.push({ type: 'torpedo', axis, index: k, from });
        }
      }
      const value = o => sum(torpedoPath(o.axis, o.index, o.from).filter(c => foeBoard.shots[c] === NONE)) + Math.random() * 0.01;
      let best = options[0];
      options.forEach(o => { if (value(o) > value(best)) best = o; });
      return best;
    }
  }
  return { type: 'shot', i: aiPickCell(foeBoard, difficulty, mem) };
}

// Sonar-Ergebnis merkt sich der Computer
function aiRemember(mem, board, sonar) {
  const cells = areaCells(sonar.i).filter(i => board.shots[i] === NONE);
  if (sonar.count === 0) cells.forEach(i => mem.cleared.add(i));
  else mem.focus = cells;
}

/* ---------- Fairness-Prüfung (online) ---------- */
// Vor dem Spiel wird nur ein Fingerabdruck der Flotte verschickt, am Ende die Flotte selbst.
function fleetPayload(board) {
  const salt = Array.from(crypto.getRandomValues(new Uint8Array(12)), b => b.toString(16).padStart(2, '0')).join('');
  return { s: board.ships.map(s => s.cells), c: board.crateList.slice(), salt };
}

// Fester Text für den Fingerabdruck – unabhängig davon, in welcher Reihenfolge der Server die Felder weitergibt
const fleetText = p => JSON.stringify([p.s, p.c, p.salt]);
const fleetCommit = p => sha256Hex(fleetText(p));

async function sha256Hex(text) {
  if (!window.crypto || !crypto.subtle) return '';
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(buf), b => b.toString(16).padStart(2, '0')).join('');
}

// Prüft, ob die Antworten des Gegners zu seiner aufgedeckten Flotte passen
async function verifyFleet(payload, commit, log) {
  if (!payload || !commit || !Array.isArray(payload.s) || !Array.isArray(payload.c)) return false;
  const hash = await fleetCommit(payload);
  if (!hash || hash !== commit) return false;
  const shipAt = new Set(payload.s.flat());
  const crates = new Set(payload.c);
  return log.every(r => {
    if (r.result === 'miss') return !shipAt.has(r.i) && (!r.crate || crates.has(r.i));
    return shipAt.has(r.i);
  });
}

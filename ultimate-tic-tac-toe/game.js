'use strict';

/* ============================================================
   Ultimate Tic-Tac-Toe – neun kleine Felder in einem großen.
   Wo du setzt, bestimmt, in welchem kleinen Feld der Gegner spielen muss.
   Gerüst: ../assets/shell.js
   ============================================================ */

const LINES = [[0, 1, 2], [3, 4, 5], [6, 7, 8], [0, 3, 6], [1, 4, 7], [2, 5, 8], [0, 4, 8], [2, 4, 6]];
const PLACE = ['oben links', 'oben Mitte', 'oben rechts', 'Mitte links', 'Mitte', 'Mitte rechts', 'unten links', 'unten Mitte', 'unten rechts'];
const DRAWN = 2;

function lineOf(arr, p, offset = 0) {
  for (const l of LINES) if (arr[offset + l[0]] === p && arr[offset + l[1]] === p && arr[offset + l[2]] === p) return l;
  return null;
}
const boardFull = (cells, b) => { for (let k = 0; k < 9; k++) if (cells[b * 9 + k] === -1) return false; return true; };

/* ---------- Regeln ---------- */
const engine = {
  init() {
    return { cells: new Array(81).fill(-1), small: new Array(9).fill(-1), turn: 0, next: -1, last: null, win: null, draw: false };
  },
  valid(s, seat, m) {
    if (s.win || s.draw || seat !== s.turn || !m || !Number.isInteger(m.i) || m.i < 0 || m.i > 80) return false;
    const b = Math.floor(m.i / 9);
    return s.cells[m.i] === -1 && s.small[b] === -1 && (s.next === -1 || s.next === b);
  },
  apply(s, m) {
    const cells = s.cells.slice(), small = s.small.slice();
    const b = Math.floor(m.i / 9), k = m.i % 9, p = s.turn;
    cells[m.i] = p;
    if (lineOf(cells, p, b * 9)) small[b] = p;
    else if (boardFull(cells, b)) small[b] = DRAWN;
    const big = lineOf(small, p);
    const decided = small.every(v => v !== -1);
    return {
      cells, small,
      turn: big ? p : 1 - p,
      next: small[k] === -1 ? k : -1,
      last: { i: m.i, seat: p, wonSmall: small[b] === p && s.small[b] === -1 },
      win: big ? { seat: p, line: big } : null,
      draw: !big && decided,
    };
  },
  result(s) {
    if (s.win) return { winners: [s.win.seat], text: 'Drei große Felder in einer Reihe.' };
    if (s.draw) return { winners: [], text: 'Alle Felder sind entschieden, keiner hat drei in einer Reihe.' };
    return null;
  },
  ai(s, seat, level) {
    const iters = { leicht: 120, normal: 1600, schwer: 9000 }[level] || 1600;
    return { i: mcts(s, iters, level === 'schwer' ? 900 : 400) };
  },
};

/* ---------- Computer: Monte-Carlo-Baumsuche ---------- */
function legal(cells, small, next) {
  const out = [];
  const boards = next !== -1 ? [next] : [0, 1, 2, 3, 4, 5, 6, 7, 8].filter(b => small[b] === -1);
  for (const b of boards) for (let k = 0; k < 9; k++) if (cells[b * 9 + k] === -1) out.push(b * 9 + k);
  return out;
}

// Ein Zug im Simulations-Zustand (veränderlich, schnell); liefert Sieger, 2 für unentschieden, -1 für weiter
function simPlay(sim, i) {
  const b = (i / 9) | 0, k = i % 9, p = sim.turn;
  sim.cells[i] = p;
  if (lineOf(sim.cells, p, b * 9)) sim.small[b] = p;
  else if (boardFull(sim.cells, b)) sim.small[b] = DRAWN;
  sim.next = sim.small[k] === -1 ? k : -1;
  sim.turn = 1 - p;
  if (lineOf(sim.small, p)) return p;
  if (sim.small.every(v => v !== -1)) return DRAWN;
  return -1;
}

function mcts(s, iterations, maxMs) {
  const root = { move: -1, parent: null, children: [], untried: legal(s.cells, s.small, s.next), visits: 0, wins: 0, mover: 1 - s.turn };
  if (root.untried.length === 1) return root.untried[0];
  const me = s.turn;
  // sofort gewinnen, wenn möglich
  for (const i of root.untried) {
    const sim = { cells: s.cells.slice(), small: s.small.slice(), next: s.next, turn: s.turn };
    if (simPlay(sim, i) === me) return i;
  }
  const t0 = performance.now();
  for (let it = 0; it < iterations; it++) {
    if ((it & 255) === 0 && performance.now() - t0 > maxMs) break;
    const sim = { cells: s.cells.slice(), small: s.small.slice(), next: s.next, turn: s.turn };
    let node = root, outcome = -1;
    // Auswahl
    while (!node.untried.length && node.children.length) {
      const logN = Math.log(node.visits);
      let best = null, bestU = -Infinity;
      for (const c of node.children) {
        const u = c.wins / c.visits + 1.25 * Math.sqrt(logN / c.visits);
        if (u > bestU) { bestU = u; best = c; }
      }
      node = best;
      outcome = simPlay(sim, node.move);
    }
    // Erweitern
    if (outcome === -1 && node.untried.length) {
      const idx = (Math.random() * node.untried.length) | 0;
      const mv = node.untried.splice(idx, 1)[0];
      const mover = sim.turn;
      outcome = simPlay(sim, mv);
      const child = { move: mv, parent: node, children: [], untried: outcome === -1 ? legal(sim.cells, sim.small, sim.next) : [], visits: 0, wins: 0, mover };
      node.children.push(child);
      node = child;
    }
    // Zufällig zu Ende spielen
    while (outcome === -1) {
      const moves = legal(sim.cells, sim.small, sim.next);
      if (!moves.length) { outcome = DRAWN; break; }
      outcome = simPlay(sim, moves[(Math.random() * moves.length) | 0]);
    }
    // Ergebnis zurückgeben
    for (let n = node; n; n = n.parent) {
      n.visits++;
      if (outcome === DRAWN) n.wins += 0.5;
      else if (outcome === n.mover) n.wins += 1;
    }
  }
  let best = root.children[0];
  for (const c of root.children) if (c.visits > best.visits) best = c;
  return best.move;
}

/* ---------- Darstellung ---------- */
const SVGNS = 'http://www.w3.org/2000/svg';
const markSVG = (p, big = false) => p === 0
  ? `<svg viewBox="0 0 40 40" class="mark x${big ? ' big' : ''}"><path d="M10 10L30 30"/><path d="M30 10L10 30"/></svg>`
  : `<svg viewBox="0 0 40 40" class="mark o${big ? ' big' : ''}"><circle cx="20" cy="20" r="11"/></svg>`;

const view = (() => {
  let ctx, root, boards = [], cells = [], overlays = [], current = null;

  function mount(el, c) {
    ctx = c;
    root = document.createElement('div');
    root.className = 'uttt';
    for (let b = 0; b < 9; b++) {
      const sb = document.createElement('div');
      sb.className = 'small';
      for (let k = 0; k < 9; k++) {
        const i = b * 9 + k;
        const cell = document.createElement('button');
        cell.type = 'button';
        cell.className = 'cell';
        cell.setAttribute('aria-label', `${PLACE[b]}, Feld ${PLACE[k]}`);
        cell.addEventListener('click', () => { if (current && current.ctx.canMove) ctx.move({ i }); });
        sb.appendChild(cell);
        cells[i] = cell;
      }
      const ov = document.createElement('div');
      ov.className = 'overlay';
      sb.appendChild(ov);
      overlays[b] = ov;
      root.appendChild(sb);
      boards[b] = sb;
    }
    el.appendChild(root);
    root.style.setProperty('--c0', ctx.colors[0]);
    root.style.setProperty('--c1', ctx.colors[1]);
  }

  function reset() {
    cells.forEach(c => { c.innerHTML = ''; c.dataset.p = ''; });
    overlays.forEach(o => { o.innerHTML = ''; o.dataset.p = ''; });
  }

  function render(s, c) {
    current = { s, ctx: c };
    const over = Boolean(s.win || s.draw);
    for (let i = 0; i < 81; i++) {
      const p = s.cells[i];
      const want = p === -1 ? '' : String(p);
      if (cells[i].dataset.p !== want) {
        cells[i].dataset.p = want;
        cells[i].innerHTML = p === -1 ? '' : markSVG(p);
      }
      cells[i].classList.toggle('last', Boolean(s.last && s.last.i === i));
    }
    for (let b = 0; b < 9; b++) {
      const v = s.small[b];
      const playable = !over && v === -1 && (s.next === -1 || s.next === b);
      boards[b].classList.toggle('playable', playable);
      boards[b].classList.toggle('mine', playable && c.canMove);
      boards[b].classList.toggle('decided', v !== -1);
      boards[b].classList.toggle('winline', Boolean(s.win && s.win.line.includes(b)));
      const want = v === -1 ? '' : String(v);
      if (overlays[b].dataset.p !== want) {
        overlays[b].dataset.p = want;
        overlays[b].innerHTML = v === 0 || v === 1 ? markSVG(v, true) : '';
      }
    }
    root.classList.toggle('active', c.canMove);
  }

  return { mount, render, reset };
})();

GameShell.start({
  id: 'uttt',
  title: 'Ultimate Tic-Tac-Toe',
  protocol: 1,
  counts: [2],
  modes: ['ai', 'local', 'online'],
  engine,
  view,
  aiDelay: 450,
  rulesHtml: `<p>Das Brett besteht aus <b>neun kleinen Tic-Tac-Toe-Feldern</b>. Wer in einem kleinen Feld drei in einer Reihe hat, gewinnt dieses Feld.
    Wer <b>drei kleine Felder in einer Reihe</b> gewinnt, gewinnt das Spiel.</p>
    <p>Der Haken: Die Position deines Zeichens im kleinen Feld bestimmt, in welchem kleinen Feld der Gegner als Nächstes spielen muss.
    Ist dieses Feld schon entschieden, darf er frei wählen. Erlaubte Felder sind hervorgehoben.</p>`,
  describe(prev, s, ctx) {
    if (!s.last) return '';
    const who = ctx.nameOf(s.last.seat);
    const b = Math.floor(s.last.i / 9);
    return s.last.wonSmall ? `${who === 'Du' ? 'Du gewinnst' : who + ' gewinnt'} das Feld ${PLACE[b]}!` : '';
  },
  hint(s) {
    return s.next === -1 ? 'Du darfst in jedem offenen Feld spielen.' : `Spiel im Feld ${PLACE[s.next]}.`;
  },
});

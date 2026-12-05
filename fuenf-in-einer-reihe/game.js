'use strict';

/* ============================================================
   Fünf in einer Reihe – 15×15-Brett, wer zuerst fünf (oder mehr)
   Steine in einer Linie hat, gewinnt. Gerüst: ../assets/shell.js
   ============================================================ */

const N = 15;
const DIRS = [[0, 1], [1, 0], [1, 1], [1, -1]];
const inside = (r, c) => r >= 0 && r < N && c >= 0 && c < N;
const LETTERS = 'ABCDEFGHJKLMNOP';
const coord = i => LETTERS[i % N] + (N - Math.floor(i / N));

/* ---------- Regeln ---------- */
function findLine(board, i, p) {
  const r0 = Math.floor(i / N), c0 = i % N;
  for (const [dr, dc] of DIRS) {
    const line = [i];
    for (const s of [1, -1]) {
      let r = r0 + dr * s, c = c0 + dc * s;
      while (inside(r, c) && board[r * N + c] === p) { line.push(r * N + c); r += dr * s; c += dc * s; }
    }
    if (line.length >= 5) return line.sort((a, b) => a - b);
  }
  return null;
}

const engine = {
  init() {
    return { board: new Array(N * N).fill(-1), turn: 0, moves: 0, last: null, win: null };
  },
  valid(s, seat, m) {
    return !s.win && s.moves < N * N && seat === s.turn && m && Number.isInteger(m.i) && m.i >= 0 && m.i < N * N && s.board[m.i] === -1;
  },
  apply(s, m) {
    const board = s.board.slice();
    board[m.i] = s.turn;
    const line = findLine(board, m.i, s.turn);
    return {
      board,
      moves: s.moves + 1,
      last: { i: m.i, seat: s.turn },
      win: line ? { seat: s.turn, line } : null,
      turn: line ? s.turn : 1 - s.turn,
    };
  },
  result(s) {
    if (s.win) return { winners: [s.win.seat], text: `Fünf in einer Reihe nach ${s.moves} Steinen.` };
    if (s.moves >= N * N) return { winners: [], text: 'Das Brett ist voll.' };
    return null;
  },
  ai(s, seat, level) {
    return aiMove(s.board, seat, level, s.moves);
  },
};

/* ---------- Computer ---------- */
// Bewertung eines Feldes: alle 5er-Fenster durch das Feld, in denen kein fremder Stein liegt
const W = [0, 2, 24, 320, 7000, 1e6];
function placeValue(board, i, p) {
  const r0 = Math.floor(i / N), c0 = i % N;
  let total = 0;
  for (const [dr, dc] of DIRS) {
    for (let start = -4; start <= 0; start++) {
      let own = 1, blocked = false;
      for (let k = 0; k < 5; k++) {
        const off = start + k;
        if (off === 0) continue;
        const r = r0 + dr * off, c = c0 + dc * off;
        if (!inside(r, c)) { blocked = true; break; }
        const v = board[r * N + c];
        if (v === p) own++;
        else if (v !== -1) { blocked = true; break; }
      }
      if (!blocked) total += W[Math.min(own, 5)];
    }
  }
  return total;
}

function candidates(board) {
  const out = [];
  for (let i = 0; i < N * N; i++) {
    if (board[i] !== -1) continue;
    const r0 = Math.floor(i / N), c0 = i % N;
    let near = false;
    for (let dr = -2; dr <= 2 && !near; dr++) {
      for (let dc = -2; dc <= 2 && !near; dc++) {
        const r = r0 + dr, c = c0 + dc;
        if (inside(r, c) && board[r * N + c] !== -1) near = true;
      }
    }
    if (near) out.push(i);
  }
  return out;
}

function scoreAll(board, p, defend = 0.9) {
  const center = (N - 1) / 2;
  return candidates(board).map(i => {
    const r = Math.floor(i / N), c = i % N;
    const central = 3 - (Math.abs(r - center) + Math.abs(c - center)) * 0.2;
    return { i, v: placeValue(board, i, p) + placeValue(board, i, 1 - p) * defend + central };
  }).sort((a, b) => b.v - a.v);
}

function aiMove(board, p, level, moves) {
  if (moves === 0) return { i: Math.floor(N / 2) * N + Math.floor(N / 2) };
  if (level === 'leicht') {
    const list = scoreAll(board, p, 0.5).slice(0, 7);
    // gewinnen oder verhindern tut auch der leichte Computer meistens
    if (list[0].v >= 9e5 && Math.random() < 0.85) return { i: list[0].i };
    return { i: list[Math.floor(Math.random() * list.length)].i };
  }
  const list = scoreAll(board, p);
  if (level === 'normal' || list[0].v >= 9e5) {
    const best = list.filter(x => x.v >= list[0].v * 0.97);
    return { i: best[Math.floor(Math.random() * best.length)].i };
  }
  // Schwer: erzwungene Siegfolge aus lauter Vierer-Drohungen suchen …
  const win = vcf(board, p, 9);
  if (win !== null) return { i: win };
  // … sonst den besten Zug nehmen, nach dem der Gegner keine solche Folge hat
  for (const cand of list.slice(0, 8)) {
    board[cand.i] = p;
    const bad = vcf(board, 1 - p, 7) !== null;
    board[cand.i] = -1;
    if (!bad) return { i: cand.i };
  }
  return { i: list[0].i };
}

// Felder, auf denen p mit einem Stein auf eine Vier kommt (Fenster mit 3 eigenen, 2 leeren, keinem fremden)
function fourMakers(board, p) {
  const set = new Set();
  for (const w of WINDOWS) {
    let mine = 0, empty = 0, other = false;
    for (const i of w) { const v = board[i]; if (v === p) mine++; else if (v === -1) empty++; else { other = true; break; } }
    if (!other && mine === 3 && empty === 2) w.forEach(i => { if (board[i] === -1) set.add(i); });
  }
  return [...set];
}
// Leere Felder, mit denen p sofort fünf hätte
function winCells(board, p) {
  const set = new Set();
  for (const w of WINDOWS) {
    let mine = 0, gap = -1, other = false;
    for (const i of w) { const v = board[i]; if (v === p) mine++; else if (v === -1) gap = i; else { other = true; break; } }
    if (!other && mine === 4 && gap >= 0) set.add(gap);
  }
  return [...set];
}
// Siegfolge aus Vierer-Drohungen: jeder Zug droht fünf, der Gegner muss genau dort blocken
function vcf(board, p, depth) {
  if (depth <= 0 || winCells(board, 1 - p).length) return null;   // Gegner hätte selbst schon eine Fünf
  for (const i of fourMakers(board, p)) {
    board[i] = p;
    const threats = winCells(board, p);
    let found = threats.length >= 2;                                 // doppelte Drohung: nicht zu halten
    if (!found && threats.length === 1) {
      const b = threats[0];
      board[b] = 1 - p;
      found = !findLine(board, b, 1 - p) && vcf(board, p, depth - 1) !== null;
      board[b] = -1;
    }
    board[i] = -1;
    if (found) return i;
  }
  return null;
}

const WINDOWS = (() => {
  const list = [];
  for (let r = 0; r < N; r++) {
    for (let c = 0; c < N; c++) {
      for (const [dr, dc] of DIRS) {
        const cells = [];
        for (let k = 0; k < 5; k++) {
          const rr = r + dr * k, cc = c + dc * k;
          if (!inside(rr, cc)) break;
          cells.push(rr * N + cc);
        }
        if (cells.length === 5) list.push(cells);
      }
    }
  }
  return list;
})();
/* ---------- Darstellung ---------- */
const SVGNS = 'http://www.w3.org/2000/svg';
const S = 40;                      // Abstand der Linien in SVG-Einheiten
const PAD = 30;
const SIZE = PAD * 2 + S * (N - 1);
const pos = i => [PAD + (i % N) * S, PAD + Math.floor(i / N) * S];
const svg = (tag, attrs = {}) => {
  const e = document.createElementNS(SVGNS, tag);
  Object.entries(attrs).forEach(([k, v]) => e.setAttribute(k, v));
  return e;
};

const view = (() => {
  let ctx, root, stonesG, ghost, lastRing, winLine, stones = [], pending = -1, hover = -1, current = null;

  function mount(el, c) {
    ctx = c;
    const wrap = document.createElement('div');
    wrap.className = 'goban-wrap';
    root = svg('svg', { viewBox: `0 0 ${SIZE} ${SIZE}`, class: 'goban', role: 'img', 'aria-label': 'Spielbrett' });
    const defs = svg('defs');
    ctx.colors.slice(0, 2).forEach((col, k) => {
      const g = svg('radialGradient', { id: `st${k}`, cx: '35%', cy: '30%', r: '70%' });
      g.append(svg('stop', { offset: '0', 'stop-color': '#ffffff', 'stop-opacity': '.85' }),
        svg('stop', { offset: '.18', 'stop-color': col }),
        svg('stop', { offset: '1', 'stop-color': '#0b0c0e' }));
      defs.appendChild(g);
    });
    root.appendChild(defs);
    root.appendChild(svg('rect', { x: 4, y: 4, width: SIZE - 8, height: SIZE - 8, rx: 18, class: 'board-bg' }));
    const lines = svg('g', { class: 'grid' });
    for (let k = 0; k < N; k++) {
      const a = PAD + k * S;
      lines.append(svg('line', { x1: PAD, y1: a, x2: SIZE - PAD, y2: a }), svg('line', { x1: a, y1: PAD, x2: a, y2: SIZE - PAD }));
    }
    root.appendChild(lines);
    [[3, 3], [3, 11], [11, 3], [11, 11], [7, 7]].forEach(([r, c]) => root.appendChild(svg('circle', { cx: PAD + c * S, cy: PAD + r * S, r: 5, class: 'star' })));
    stonesG = svg('g');
    root.appendChild(stonesG);
    ghost = svg('circle', { r: 16, class: 'ghost', visibility: 'hidden' });
    lastRing = svg('circle', { r: 7, class: 'last', visibility: 'hidden' });
    winLine = svg('line', { class: 'winline', visibility: 'hidden' });
    root.append(ghost, lastRing, winLine);
    wrap.appendChild(root);
    el.appendChild(wrap);

    const pick = e => {
      const pt = root.createSVGPoint();
      pt.x = e.clientX; pt.y = e.clientY;
      const p = pt.matrixTransform(root.getScreenCTM().inverse());
      const c = Math.round((p.x - PAD) / S), r = Math.round((p.y - PAD) / S);
      return inside(r, c) ? r * N + c : -1;
    };
    root.addEventListener('pointermove', e => { if (e.pointerType === 'mouse') { hover = pick(e); drawGhost(); } });
    root.addEventListener('pointerleave', () => { hover = -1; drawGhost(); });
    let lastType = 'touch';
    root.addEventListener('pointerdown', e => { lastType = e.pointerType || 'mouse'; });
    root.addEventListener('click', e => {
      const i = pick(e);
      if (i < 0 || !current || !current.ctx.canMove || current.state.board[i] !== -1) return;
      // Touch: erstes Antippen zeigt den Stein, zweites setzt ihn. Maus: direkt setzen.
      if (lastType !== 'mouse' && pending !== i) { pending = i; drawGhost(); return; }
      pending = -1;
      ctx.move({ i });
    });
  }

  function reset() {
    stonesG.innerHTML = '';
    stones = [];
    pending = -1;
  }

  function drawGhost() {
    const i = pending >= 0 ? pending : hover;
    const ok = current && current.ctx.canMove && i >= 0 && current.state.board[i] === -1;
    ghost.setAttribute('visibility', ok ? 'visible' : 'hidden');
    if (!ok) return;
    const [x, y] = pos(i);
    ghost.setAttribute('cx', x);
    ghost.setAttribute('cy', y);
    ghost.setAttribute('fill', ctx.colors[current.state.turn]);
    ghost.classList.toggle('sure', pending === i);
  }

  function render(state, c) {
    current = { state, ctx: c };
    if (!c.canMove) pending = -1;
    state.board.forEach((p, i) => {
      if (p === -1) {
        if (stones[i]) { stones[i].remove(); stones[i] = null; }
        return;
      }
      if (stones[i]) return;
      const [x, y] = pos(i);
      const st = svg('circle', { cx: x, cy: y, r: 17, fill: `url(#st${p})`, class: 'stone' + (state.last && state.last.i === i && !ctx.reduced ? ' drop' : '') });
      stonesG.appendChild(st);
      stones[i] = st;
    });
    if (state.last) {
      const [x, y] = pos(state.last.i);
      lastRing.setAttribute('cx', x);
      lastRing.setAttribute('cy', y);
      lastRing.setAttribute('visibility', 'visible');
    } else lastRing.setAttribute('visibility', 'hidden');
    if (state.win) {
      const a = pos(state.win.line[0]), b = pos(state.win.line[state.win.line.length - 1]);
      Object.entries({ x1: a[0], y1: a[1], x2: b[0], y2: b[1] }).forEach(([k, v]) => winLine.setAttribute(k, v));
      winLine.setAttribute('stroke', ctx.colors[state.win.seat]);
      winLine.setAttribute('visibility', 'visible');
    } else winLine.setAttribute('visibility', 'hidden');
    root.classList.toggle('active', c.canMove);
    drawGhost();
  }

  return { mount, render, reset };
})();

GameShell.start({
  id: 'fuenf',
  title: 'Fünf in einer Reihe',
  protocol: 1,
  counts: [2],
  modes: ['ai', 'local', 'online'],
  engine,
  view,
  rulesHtml: `<p>Abwechselnd setzt jeder einen Stein auf einen freien Kreuzungspunkt.
    Wer zuerst <b>fünf oder mehr Steine</b> in einer Reihe hat – waagerecht, senkrecht oder schräg – gewinnt.</p>
    <p>Am Handy: einmal tippen zeigt den Stein, nochmal tippen setzt ihn.</p>`,
  describe(prev, state, ctx) {
    if (!state.last) return '';
    const who = ctx.nameOf(state.last.seat);
    return `${who === 'Du' ? 'Du hast' : who + ' hat'} ${coord(state.last.i)} gesetzt.`;
  },
});

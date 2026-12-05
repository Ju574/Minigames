'use strict';

/* ============================================================
   Sternhalma – Sternbrett mit 121 Löchern, 2/3/4/6 Spieler, je 10 Figuren.
   Ziehen: ein Schritt zu einem freien Nachbarloch – oder Sprünge über eine
   direkt benachbarte Figur ins freie Loch dahinter, beliebig oft hintereinander.
   Wer zuerst das gegenüberliegende Dreieck füllt, gewinnt.
   Gerüst: ../assets/shell.js
   ============================================================ */

// Brett in axialen Sechseck-Koordinaten (q, r), s = -q - r.
// Stern = großes Dreieck (q,r,s ≥ -4) ∪ umgedrehtes Dreieck (q,r,s ≤ 4).
const DIRS = [[1, 0], [1, -1], [0, -1], [-1, 0], [-1, 1], [0, 1]];
// Spitzen im Uhrzeigersinn: 0 oben, 1 rechts oben, 2 rechts unten, 3 unten, 4 links unten, 5 links oben
const POINTS = [
  c => c.r <= -5, c => c.q >= 5, c => c.s <= -5,
  c => c.r >= 5, c => c.q <= -5, c => c.s >= 5,
];
// Fortschritt Richtung Spitze k: Achse und Vorzeichen
const AXIS = [['r', -1], ['q', 1], ['s', -1], ['r', 1], ['q', -1], ['s', 1]];
// Startspitzen je Spieleranzahl (Platz 0 startet immer unten)
const START = { 2: [3, 0], 3: [3, 5, 1], 4: [3, 5, 0, 2], 6: [3, 4, 5, 0, 1, 2] };
const SPITZE = ['oben', 'rechts oben', 'rechts unten', 'unten', 'links unten', 'links oben'];

const CELLS = [];
const IDX = new Map();
for (let r = -8; r <= 8; r++) {
  for (let q = -8; q <= 8; q++) {
    const s = -q - r;
    const t1 = q >= -4 && r >= -4 && s >= -4, t2 = q <= 4 && r <= 4 && s <= 4;
    if (!t1 && !t2) continue;
    const c = { q, r, s, x: Math.sqrt(3) * (q + r / 2), y: 1.5 * r, point: -1 };
    POINTS.forEach((f, k) => { if (f(c)) c.point = k; });
    IDX.set(q + ',' + r, CELLS.length);
    CELLS.push(c);
  }
}
const NB = CELLS.map(c => DIRS.map(([dq, dr]) => { const j = IDX.get((c.q + dq) + ',' + (c.r + dr)); return j === undefined ? -1 : j; }));
const POINT_CELLS = [0, 1, 2, 3, 4, 5].map(k => CELLS.map((c, i) => (c.point === k ? i : -1)).filter(i => i >= 0));
const hexDist = (a, b) => (Math.abs(CELLS[a].q - CELLS[b].q) + Math.abs(CELLS[a].r - CELLS[b].r) + Math.abs(CELLS[a].s - CELLS[b].s)) / 2;
const target = (st, seat) => (st.home[seat] + 3) % 6;

/* ---------- Regeln ---------- */
// Alle Ziele einer Figur: Schritte und Sprungketten (jeweils mit Weg)
function reachable(board, from) {
  const out = new Map();
  NB[from].forEach(n => { if (n >= 0 && board[n] === -1) out.set(n, [from, n]); });
  const seen = new Set([from]);
  const queue = [[from, [from]]];
  while (queue.length) {
    const [cur, path] = queue.shift();
    for (let d = 0; d < 6; d++) {
      const over = NB[cur][d];
      if (over < 0 || board[over] === -1) continue;
      const land = NB[over][d];
      if (land < 0 || board[land] !== -1 || seen.has(land)) continue;
      seen.add(land);
      const p = path.concat(land);
      if (!out.has(land)) out.set(land, p);
      queue.push([land, p]);
    }
  }
  return out;
}

function canAnyMove(board, seat) {
  for (let i = 0; i < board.length; i++) {
    if (board[i] !== seat) continue;
    if (NB[i].some(n => n >= 0 && board[n] === -1)) return true;
    if (reachable(board, i).size) return true;
  }
  return false;
}

// Gewonnen: alle 10 eigenen Figuren im Ziel. Gegen Blockieren: Ist das Ziel voll und stehen höchstens
// 3 fremde Figuren darin, zählt es auch (also mindestens 7 eigene).
const MIN_OWN = 7;
function hasWon(board, home, seat) {
  const t = POINT_CELLS[(home[seat] + 3) % 6];
  let own = 0;
  for (const i of t) { if (board[i] === -1) return false; if (board[i] === seat) own++; }
  return own >= MIN_OWN;
}

const MAX_MOVES_PER_PLAYER = 160;   // gegen endloses Hin- und Herziehen

const engine = {
  init(n) {
    const board = new Array(CELLS.length).fill(-1);
    const home = START[n] || START[2];
    home.forEach((pt, seat) => POINT_CELLS[pt].forEach(i => { board[i] = seat; }));
    return { board, home, n: home.length, turn: 0, moves: 0, last: null, win: null, end: null };
  },
  valid(st, seat, m) {
    if (st.win || st.end || seat !== st.turn || !m || !Number.isInteger(m.from) || st.board[m.from] !== seat) return false;
    return reachable(st.board, m.from).has(m.to);
  },
  apply(st, m) {
    const board = st.board.slice();
    const path = reachable(st.board, m.from).get(m.to);
    const seat = st.turn;
    board[m.from] = -1;
    board[m.to] = seat;
    const next = { board, home: st.home, n: st.n, turn: seat, moves: st.moves + 1, last: { seat, from: m.from, to: m.to, path }, win: null, end: null };
    // Sieger? Zuerst der Ziehende, dann (falls sein Zug ein fremdes Ziel vollmacht) die anderen
    for (let k = 0; k < st.n; k++) {
      const s = (seat + k) % st.n;
      if (hasWon(board, st.home, s)) { next.win = { seat: s }; next.turn = s; return next; }
    }
    if (next.moves >= MAX_MOVES_PER_PLAYER * st.n) {
      // Notbremse: wer die meisten Figuren im Ziel hat, gewinnt
      const counts = st.home.map((_, s) => POINT_CELLS[(st.home[s] + 3) % 6].filter(i => board[i] === s).length);
      const best = Math.max(...counts);
      next.end = { winners: counts.map((c, s) => (c === best ? s : -1)).filter(s => s >= 0) };
      return next;
    }
    // nächster Spieler, der ziehen kann (eingeklemmte Spieler setzen aus)
    for (let k = 1; k <= st.n; k++) {
      const s = (seat + k) % st.n;
      if (canAnyMove(board, s)) { next.turn = s; break; }
    }
    return next;
  },
  result(st) {
    if (st.win) {
      const w = st.win.seat;
      const own = POINT_CELLS[target(st, w)].filter(i => st.board[i] === w).length;
      const rounds = Math.ceil(st.moves / st.n);
      return { winners: [w], text: own === 10 ? `Alle Figuren im Ziel nach ${rounds} Zügen.` : `Ziel voll nach ${rounds} Zügen – ${own} eigene Figuren, der Rest war von fremden Figuren blockiert.` };
    }
    if (st.end) return { winners: st.end.winners, text: 'Zuglimit erreicht – es gewinnt, wer die meisten Figuren im Ziel hat.' };
    return null;
  },
  ai(st, seat, level) { return aiMove(st, seat, level); },
};

/* ---------- Computer ---------- */
const progress = (i, tgt) => AXIS[tgt][1] * CELLS[i][AXIS[tgt][0]];

// Bewertung für einen Spieler: Fortschritt aller Figuren, Nachzügler bestraft,
// Abstand zu noch freien Zielfeldern (damit keine Figur in einer Nachbarspitze hängen bleibt)
function evaluate(board, seat, tgt) {
  const free = POINT_CELLS[tgt].filter(i => board[i] !== seat);
  let sum = 0, worst = Infinity;
  for (let i = 0; i < board.length; i++) {
    if (board[i] !== seat) continue;
    const p = progress(i, tgt);
    sum += p;
    if (p < worst) worst = p;
    if (CELLS[i].point !== tgt && free.length) {
      let d = Infinity;
      for (const f of free) d = Math.min(d, hexDist(i, f));
      sum -= d * 0.35;
    }
  }
  return sum + worst * 0.8;
}

function allMoves(board, seat) {
  const out = [];
  for (let i = 0; i < board.length; i++) {
    if (board[i] !== seat) continue;
    reachable(board, i).forEach((path, to) => out.push({ from: i, to }));
  }
  return out;
}

function aiMove(st, seat, level) {
  const tgt = target(st, seat);
  const base = evaluate(st.board, seat, tgt);
  const moves = allMoves(st.board, seat).map(m => {
    const b = st.board.slice();
    b[m.from] = -1; b[m.to] = seat;
    return { m, b, v: hasWon(b, st.home, seat) ? 1e6 : evaluate(b, seat, tgt) - base };
  });
  if (!moves.length) return { from: -1, to: -1 };
  moves.sort((a, b) => b.v - a.v);
  if (moves[0].v >= 1e6) return moves[0].m;
  if (level === 'leicht') {
    // irgendein Zug nach vorn, selten der beste
    const fwd = moves.filter(x => x.v > 0);
    const pool = fwd.length >= 3 ? fwd.slice(Math.floor(fwd.length * 0.15)) : moves.slice(0, 3);
    return pool[Math.floor(Math.random() * pool.length)].m;
  }
  if (level === 'schwer') {
    // eigenen Folgezug mitdenken (Sprungketten vorbereiten)
    const top = moves.slice(0, 24);
    for (const x of top) {
      const now = evaluate(x.b, seat, tgt);
      let follow = 0;
      for (const y of allMoves(x.b, seat)) {
        const b2 = x.b.slice();
        b2[y.from] = -1; b2[y.to] = seat;
        const g = hasWon(b2, st.home, seat) ? 50 : evaluate(b2, seat, tgt) - now;
        if (g > follow) follow = g;
      }
      x.v2 = x.v + follow * 0.6 + Math.random() * 0.01;
    }
    top.sort((a, b) => b.v2 - a.v2);
    return top[0].m;
  }
  const best = moves.filter(x => x.v >= moves[0].v - 0.01);
  return best[Math.floor(Math.random() * best.length)].m;
}

/* ---------- Darstellung ---------- */
const SVGNS = 'http://www.w3.org/2000/svg';
const SP = 30;                                   // Lochabstand
const GROW = 1.13;                               // Sternfläche etwas größer als die Löcher
const HALF_W = 6 * Math.sqrt(3) * GROW * SP + 4, HALF_H = 12 * GROW * SP + 4;
const PEG_R = 12;
let screenRot = 0;                               // um wie viele Spitzen das Brett gedreht ist
const svg = (tag, attrs = {}) => {
  const e = document.createElementNS(SVGNS, tag);
  Object.entries(attrs).forEach(([k, v]) => e.setAttribute(k, v));
  return e;
};

const view = (() => {
  let ctx, root, zones = [], holes = [], pegsG, marksG, pathEl, mover, current = null;
  let selected = -1, animHide = -1, animToken = 0, lastKey = '', lastMoves = -1;
  let PX = [], PY = [];

  function layout(rot) {
    screenRot = rot;
    const a = rot * Math.PI / 3, ca = Math.cos(a), sa = Math.sin(a);
    PX = CELLS.map(c => (c.x * ca - c.y * sa) * SP);
    PY = CELLS.map(c => (c.x * sa + c.y * ca) * SP);
    holes.forEach((h, i) => { h.setAttribute('cx', PX[i]); h.setAttribute('cy', PY[i]); });
    zones.forEach((z, k) => [...z.children].forEach((ci, j) => {
      const i = POINT_CELLS[k][j];
      ci.setAttribute('cx', PX[i]); ci.setAttribute('cy', PY[i]);
    }));
  }

  function mount(el, c) {
    ctx = c;
    const wrap = document.createElement('div');
    wrap.className = 'halma-wrap';
    root = svg('svg', { viewBox: `${-HALF_W} ${-HALF_H} ${2 * HALF_W} ${2 * HALF_H}`, class: 'halma', role: 'img', 'aria-label': 'Sternbrett' });
    const defs = svg('defs');
    ctx.colors.forEach((col, k) => {
      const g = svg('radialGradient', { id: `pg${k}`, cx: '35%', cy: '30%', r: '75%' });
      g.append(svg('stop', { offset: '0', 'stop-color': '#ffffff', 'stop-opacity': '.85' }),
        svg('stop', { offset: '.22', 'stop-color': col }), svg('stop', { offset: '1', 'stop-color': '#101114' }));
      defs.appendChild(g);
    });
    root.appendChild(defs);
    // Stern als zwei Dreiecke (sechsfach symmetrisch, muss beim Drehen nicht neu gezeichnet werden)
    const tri = pts => pts.map(([q, r]) => `${Math.sqrt(3) * (q + r / 2) * GROW * SP},${1.5 * r * GROW * SP}`).join(' ');
    root.append(
      svg('polygon', { points: tri([[-4, 8], [8, -4], [-4, -4]]), class: 'star-bg' }),
      svg('polygon', { points: tri([[4, -8], [-8, 4], [4, 4]]), class: 'star-bg' }));
    for (let k = 0; k < 6; k++) {
      const g = svg('g', { class: 'zone' });
      POINT_CELLS[k].forEach(() => g.appendChild(svg('circle', { r: SP * 0.6 })));
      root.appendChild(g);
      zones[k] = g;
    }
    CELLS.forEach((c, i) => {
      const h = svg('circle', { r: 5.5, class: 'hole' });
      root.appendChild(h);
      holes[i] = h;
    });
    pathEl = svg('polyline', { class: 'path', fill: 'none', visibility: 'hidden' });
    marksG = svg('g');
    pegsG = svg('g');
    mover = svg('circle', { r: PEG_R, class: 'peg moving', visibility: 'hidden' });
    root.append(pathEl, pegsG, marksG, mover);
    root.addEventListener('click', onTap);
    wrap.appendChild(root);
    el.appendChild(wrap);
    layout(0);
  }

  function reset() { selected = -1; lastKey = ''; lastMoves = -1; animToken++; animHide = -1; mover && mover.setAttribute('visibility', 'hidden'); }

  // Antippen: nächstgelegenes passendes Loch suchen – so sind die Ziele viel größer als die Löcher
  function nearest(x, y, list, maxD) {
    let best = -1, bd = maxD * maxD;
    for (const i of list) {
      const d = (PX[i] - x) ** 2 + (PY[i] - y) ** 2;
      if (d < bd) { bd = d; best = i; }
    }
    return best;
  }

  function onTap(e) {
    if (!current || !current.c.canMove) return;
    const m = root.getScreenCTM();
    if (!m) return;
    const pt = new DOMPoint(e.clientX, e.clientY).matrixTransform(m.inverse());
    const st = current.st;
    const own = [];
    st.board.forEach((p, i) => { if (p === st.turn) own.push(i); });
    if (selected >= 0) {
      const dests = [...reachable(st.board, selected).keys()];
      const exact = nearest(pt.x, pt.y, dests.concat(own), SP * 0.5);
      const d = exact >= 0 ? exact : nearest(pt.x, pt.y, dests, SP * 1.0);
      if (d >= 0 && st.board[d] === -1) { const from = selected; selected = -1; ctx.move({ from, to: d }); return; }
      const p = exact >= 0 ? exact : nearest(pt.x, pt.y, own, SP * 0.8);
      selected = p >= 0 && p !== selected ? p : -1;
      draw();
      return;
    }
    const p = nearest(pt.x, pt.y, own, SP * 0.9);
    if (p >= 0) { selected = p; draw(); }
  }

  function render(st, c) {
    current = { st, c };
    // online: eigene Startspitze unten; sonst fest (Platz 0 unten)
    const rot = c.mode === 'online' ? (3 - st.home[c.me] + 6) % 6 : 0;
    if (rot !== screenRot) layout(rot);
    if (!c.canMove || st.moves !== lastMoves) selected = -1;
    lastMoves = st.moves;
    zones.forEach(z => { z.style.fill = 'rgba(255,255,255,.035)'; z.style.stroke = 'none'; });
    st.home.forEach((pt, seat) => {
      zones[pt].style.fill = ctx.colors[seat] + '26';
      zones[(pt + 3) % 6].style.stroke = ctx.colors[seat] + '99';
    });
    root.classList.toggle('active', c.canMove);
    const key = st.last ? `${st.moves}:${st.last.from}>${st.last.to}` : '';
    if (key && key !== lastKey && !ctx.reduced && st.last.path) {
      lastKey = key;
      animate(st);
    } else {
      lastKey = key;
      draw();
    }
  }

  // animHide: Zielloch der gerade hüpfenden Figur bleibt leer, bis sie ankommt
  function draw() {
    const { st, c } = current;
    pegsG.innerHTML = '';
    st.board.forEach((p, i) => {
      if (p === -1 || i === animHide) return;
      const cls = 'peg' + (i === selected ? ' sel' : '') + (c.canMove && p === st.turn ? ' own' : '');
      pegsG.appendChild(svg('circle', { cx: PX[i], cy: PY[i], r: PEG_R, fill: `url(#pg${p})`, class: cls }));
    });
    marksG.innerHTML = '';
    if (selected >= 0) {
      reachable(st.board, selected).forEach((path, to) => {
        marksG.appendChild(svg('circle', { cx: PX[to], cy: PY[to], r: 7, class: 'dest' + (hexDist(path[0], path[1]) > 1 ? ' jump' : '') }));
      });
    }
    if (st.last && st.last.path && animHide < 0) {
      pathEl.setAttribute('points', st.last.path.map(i => `${PX[i]},${PY[i]}`).join(' '));
      pathEl.setAttribute('stroke', ctx.colors[st.last.seat]);
      pathEl.setAttribute('visibility', 'visible');
    } else pathEl.setAttribute('visibility', 'hidden');
  }

  // Figur hüpft den Weg entlang
  function animate(st) {
    const token = ++animToken;
    const path = st.last.path;
    animHide = st.last.to;
    draw();
    mover.setAttribute('fill', `url(#pg${st.last.seat})`);
    mover.setAttribute('visibility', 'visible');
    let k = 0;
    const hop = () => {
      if (token !== animToken) return;
      if (k >= path.length - 1) {
        mover.setAttribute('visibility', 'hidden');
        animHide = -1;
        draw();
        return;
      }
      const a = path[k], b = path[k + 1];
      const jump = hexDist(a, b) > 1;
      const t0 = performance.now(), dur = jump ? 190 : 150;
      const step = now => {
        if (token !== animToken) return;
        const t = Math.min(1, (now - t0) / dur);
        const e = t < .5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2;
        const lift = Math.sin(t * Math.PI) * (jump ? 14 : 4);
        mover.setAttribute('cx', PX[a] + (PX[b] - PX[a]) * e);
        mover.setAttribute('cy', PY[a] + (PY[b] - PY[a]) * e - lift);
        mover.setAttribute('r', PEG_R + lift * 0.18);
        if (t < 1) requestAnimationFrame(step); else { k++; hop(); }
      };
      requestAnimationFrame(step);
    };
    hop();
  }

  return { mount, render, reset };
})();

GameShell.start({
  id: 'halma',
  title: 'Sternhalma',
  protocol: 1,
  counts: [2, 3, 4, 6],
  modes: ['ai', 'local', 'online'],
  fillAi: true,                 // freie Plätze spielt der Computer
  engine,
  view,
  aiDelay: 550,
  playerInfo(st, seat) {
    const inT = POINT_CELLS[target(st, seat)].filter(i => st.board[i] === seat).length;
    return { sub: `${inT}/10` };
  },
  rulesHtml: `<p>Jeder startet mit <b>10 Figuren</b> in einer Spitze des Sterns und muss sie in die <b>gegenüberliegende Spitze</b> bringen.</p>
    <ul><li><b>Schritt:</b> eine Figur in ein freies Nachbarloch.</li>
    <li><b>Sprung:</b> über eine direkt benachbarte Figur (egal welche Farbe) ins freie Loch dahinter – beliebig viele Sprünge hintereinander, auch im Zickzack.</li></ul>
    <p>Wer zuerst alle Figuren im Zieldreieck hat, gewinnt. Gegen Blockieren: Bleiben dort fremde Figuren stehen, zählt das Ziel trotzdem, sobald alle Löcher besetzt sind und mindestens 7 eigene Figuren darin stehen.</p>
    <p>Bedienung: eigene Figur antippen, dann eines der markierten Löcher. Die Zahl neben dem Namen zeigt, wie viele Figuren schon im Ziel sind.
    Online steht deine Startspitze immer unten.</p>
    <p>Gespielt wird zu 2, 3, 4 oder 6. Fehlen Leute, übernimmt der Computer die freien Plätze – online automatisch, an einem Handy per Knopf „Mensch/Computer“.</p>`,
  describe(prev, st, ctx) {
    if (!st.last || !st.last.path) return '';
    const p = st.last.path;
    if (hexDist(p[0], p[1]) <= 1) return '';
    const who = ctx.nameOf(st.last.seat);
    const hops = p.length - 1;
    return `${who === 'Du' ? 'Du springst' : who + ' springt'} ${hops === 1 ? 'einmal' : hops + '-mal'}.`;
  },
  hint(st, ctx) {
    return `Dein Ziel: die Spitze ${SPITZE[(target(st, ctx.me) + screenRot) % 6]}.`;
  },
});

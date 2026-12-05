'use strict';

/* ============================================================
   Schwimmen (31) – Kartenspiel für 2 bis 6, 32 Karten (7 bis Ass).
   Jeder hat 3 Karten, 3 liegen offen auf dem Tisch. Wer dran ist, tauscht
   eine oder alle Karten, schiebt oder klopft. Zählt: höchste Summe einer Farbe,
   Drilling = 30½, drei Asse = Feuer. Wer am Rundenende am wenigsten hat,
   verliert ein Leben; nach drei Leben „schwimmt“ man, danach ist man raus.
   Gerüst: ../assets/shell.js (Gastgeber kennt alle Karten, Gäste nur ihre eigenen)
   ============================================================ */

const SUITS = ['♠', '♥', '♦', '♣'];
const SUIT_NAMES = ['Pik', 'Herz', 'Karo', 'Kreuz'];
const RANKS = ['7', '8', '9', '10', 'B', 'D', 'K', 'A'];
const VALUES = [7, 8, 9, 10, 10, 10, 10, 11];
const LIVES = 3;
const suitOf = c => (c >> 3);
const rankOf = c => (c & 7);

// Wert einer Hand: höchste Summe einer Farbe; Drilling 30,5; drei Asse 33 (Feuer)
function handValue(h) {
  if (rankOf(h[0]) === rankOf(h[1]) && rankOf(h[1]) === rankOf(h[2])) return rankOf(h[0]) === 7 ? 33 : 30.5;
  const sum = [0, 0, 0, 0];
  h.forEach(c => { sum[suitOf(c)] += VALUES[rankOf(c)]; });
  return Math.max(...sum);
}
const bestSuit = h => {
  const sum = [0, 0, 0, 0];
  h.forEach(c => { sum[suitOf(c)] += VALUES[rankOf(c)]; });
  return sum.indexOf(Math.max(...sum));
};
const valueText = v => (v === 30.5 ? '30½' : v === 33 ? '33' : String(v));

function shuffle() {
  const d = Array.from({ length: 32 }, (_, i) => i);
  const rnd = new Uint32Array(32);
  crypto.getRandomValues(rnd);
  for (let i = d.length - 1; i > 0; i--) {
    const j = rnd[i] % (i + 1);
    [d[i], d[j]] = [d[j], d[i]];
  }
  return d;
}

const aliveSeats = st => st.lives.map((l, s) => (l >= 0 ? s : -1)).filter(s => s >= 0);
function nextAlive(st, s) {
  for (let k = 1; k <= st.n; k++) { const t = (s + k) % st.n; if (st.lives[t] >= 0) return t; }
  return s;
}

/* ---------- Regeln ---------- */
function deal(st) {
  const deck = shuffle();
  st.hands = st.lives.map(l => (l >= 0 ? deck.splice(0, 3) : null));
  st.table = deck.splice(0, 3);
  st.deck = deck;
  st.round++;
  st.stage = 'play';
  st.knock = -1;
  st.passes = 0;
  st.roundEnd = null;
  st.turn = nextAlive(st, st.dealer);
  // Schon beim Austeilen 31 oder Feuer? Dann ist die Runde sofort vorbei.
  const al = aliveSeats(st);
  const fire = al.find(s => handValue(st.hands[s]) === 33);
  const s31 = al.find(s => handValue(st.hands[s]) === 31);
  if (fire !== undefined) endRound(st, 'feuer', fire);
  else if (s31 !== undefined) endRound(st, '31', s31);
  return st;
}

function endRound(st, reason, by) {
  const al = aliveSeats(st);
  const values = st.hands.map(h => (h ? handValue(h) : null));
  let losers;
  if (reason === 'feuer') losers = al.filter(s => s !== by);
  else {
    const min = Math.min(...al.map(s => values[s]));
    losers = al.filter(s => values[s] === min);
  }
  const livesBefore = st.lives.slice();
  losers.forEach(s => { st.lives[s]--; });
  st.roundEnd = { reason, by, hands: st.hands.map(h => (h ? h.slice() : null)), values, losers, livesBefore };
  const left = aliveSeats(st);
  if (left.length <= 1) {
    st.stage = 'over';
    st.winners = left.length ? left : al;   // alle gleichzeitig raus: Unentschieden der Letzten
  } else {
    st.stage = 'round';
    st.dealer = nextAlive(st, st.dealer);
    st.turn = st.dealer;                    // der neue Geber teilt aus
  }
}

const engine = {
  init(n) {
    const st = {
      n, lives: new Array(n).fill(LIVES), hands: [], table: [], deck: [], dealer: n - 1, turn: 0,
      stage: 'play', knock: -1, passes: 0, round: 0, moves: 0, last: null, roundEnd: null, winners: null,
    };
    return deal(st);
  },
  valid(st, seat, m) {
    if (!m || st.stage === 'over' || seat !== st.turn) return false;
    if (st.stage === 'round') return m.t === 'deal';
    if (!Array.isArray(st.hands[seat])) return false;
    const idx = x => Number.isInteger(x) && x >= 0 && x < 3;
    if (m.t === 'one') return idx(m.h) && idx(m.k);
    if (m.t === 'all' || m.t === 'pass') return true;
    if (m.t === 'knock') return st.knock === -1;
    return false;
  },
  apply(prev, m) {
    const st = JSON.parse(JSON.stringify(prev));
    const seat = st.turn;
    st.moves++;
    st.last = { seat, t: m.t };
    if (m.t === 'deal') return deal(st);
    const hand = st.hands[seat];
    if (m.t === 'one') {
      [hand[m.h], st.table[m.k]] = [st.table[m.k], hand[m.h]];
      st.last.h = m.h; st.last.k = m.k;
      st.passes = 0;
    } else if (m.t === 'all') {
      st.hands[seat] = st.table;
      st.table = hand;
      st.passes = 0;
    } else if (m.t === 'knock') {
      st.knock = seat;
      st.passes = 0;
    } else if (m.t === 'pass') {
      st.passes++;
      if (st.passes >= aliveSeats(st).length) {
        // alle haben geschoben: neue Tischkarten
        if (st.deck.length >= 3) {
          st.table = st.deck.splice(0, 3);
          st.passes = 0;
          st.last.newTable = true;
        } else { endRound(st, 'stapel', seat); return st; }
      }
    }
    if (m.t === 'one' || m.t === 'all') {
      const v = handValue(st.hands[seat]);
      if (v === 33) { endRound(st, 'feuer', seat); return st; }
      if (v === 31) { endRound(st, '31', seat); return st; }
    }
    const next = nextAlive(st, seat);
    if (st.knock !== -1 && next === st.knock) endRound(st, 'klopfen', st.knock);
    else st.turn = next;
    return st;
  },
  result(st) {
    if (st.stage !== 'over') return null;
    return { winners: st.winners, text: `Nach ${st.round} ${st.round === 1 ? 'Runde' : 'Runden'}.` };
  },
  // Gäste sehen nur ihre eigenen Karten (fremde Karten = -1, Stapel nur als Anzahl)
  mask(st, seat) {
    return Object.assign({}, st, {
      hands: st.hands.map((h, s) => (s === seat || !h ? h : h.map(() => -1))),
      deck: Array.isArray(st.deck) ? st.deck.length : st.deck,
    });
  },
  ai(st, seat, level) {
    if (st.stage === 'round') return new Promise(res => setTimeout(() => res({ t: 'deal' }), 3200));
    return aiDecide(st, seat, level);
  },
};

/* ---------- Computer (sieht nur eigene Karten und den Tisch) ---------- */
function suitCount(h) {
  const c = [0, 0, 0, 0];
  h.forEach(x => { c[suitOf(x)]++; });
  return Math.max(...c);
}
const score = h => handValue(h) + 0.1 * suitCount(h);

function aiDecide(st, seat, level) {
  const hand = st.hands[seat], table = st.table;
  const cur = handValue(hand), curS = score(hand);
  const options = [];
  for (let h = 0; h < 3; h++) for (let k = 0; k < 3; k++) {
    const nh = hand.slice();
    nh[h] = table[k];
    options.push({ move: { t: 'one', h, k }, v: handValue(nh), s: score(nh) });
  }
  options.push({ move: { t: 'all' }, v: handValue(table), s: score(table) });
  options.sort((a, b) => b.s - a.s);
  const best = options[0];
  if (best.v >= 31) return best.move;                       // 31 oder Feuer sofort nehmen
  const canKnock = st.knock === -1;
  if (level === 'leicht') {
    if (canKnock && cur >= 29 && Math.random() < 0.6) return { t: 'knock' };
    const better = options.filter(o => o.s > curS + 0.01);
    if (better.length && Math.random() < 0.75) return better[Math.floor(Math.random() * better.length)].move;
    return { t: 'pass' };
  }
  // Normal / Schwer: klopfen, wenn die Hand gut genug ist und Tauschen kaum noch etwas bringt
  // (Schwer klopft früher: Wer wenig hat, verliert – die anderen hatten dann kaum Zeit zum Verbessern.)
  const limit = level === 'schwer' ? 24 : 28;
  if (canKnock && cur >= limit && best.v - cur < 2.5) return { t: 'knock' };
  if (best.s > curS + 0.01) return best.move;
  return { t: 'pass' };
}

/* ---------- Darstellung ---------- */
const cardHTML = c => {
  if (c < 0) return '<span class="back-art"></span>';
  const s = suitOf(c);
  return `<span class="r">${RANKS[rankOf(c)]}</span><span class="s">${SUITS[s]}</span><span class="pip">${SUITS[s]}</span>`;
};
const cardLabel = c => (c < 0 ? 'verdeckte Karte' : `${SUIT_NAMES[suitOf(c)]} ${RANKS[rankOf(c)]}`);
const verb = (who, du, er) => (who === 'Du' ? `Du ${du}` : `${who} ${er}`);

const view = (() => {
  let ctx, root, el = {}, current = null, selH = -1, selT = -1, prevKey = null;

  function make(tag, cls, html) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (html !== undefined) e.innerHTML = html;
    return e;
  }

  function mount(host, c) {
    ctx = c;
    root = make('div', 'sw');
    el.info = make('div', 'sw-info');
    el.tableZone = make('section', 'sw-zone');
    el.tableHead = make('div', 'sw-head', '<b>Tisch</b><span class="deck"></span>');
    el.table = make('div', 'cards');
    el.tableZone.append(el.tableHead, el.table);
    el.handZone = make('section', 'sw-zone mine');
    el.handHead = make('div', 'sw-head', '<b>Deine Karten</b><span class="val"></span>');
    el.hand = make('div', 'cards');
    el.handZone.append(el.handHead, el.hand);
    el.tableCards = [0, 1, 2].map(k => {
      const b = make('button', 'card');
      b.type = 'button';
      b.addEventListener('click', () => tapTable(k));
      el.table.appendChild(b);
      return b;
    });
    el.handCards = [0, 1, 2].map(k => {
      const b = make('button', 'card');
      b.type = 'button';
      b.addEventListener('click', () => tapHand(k));
      el.hand.appendChild(b);
      return b;
    });
    el.actions = make('div', 'sw-actions');
    el.btnAll = make('button', 'btn', 'Alle tauschen');
    el.btnPass = make('button', 'btn', 'Schieben');
    el.btnKnock = make('button', 'btn primary', 'Klopfen');
    [el.btnAll, el.btnPass, el.btnKnock].forEach(b => { b.type = 'button'; el.actions.appendChild(b); });
    el.btnAll.addEventListener('click', () => act({ t: 'all' }));
    el.btnPass.addEventListener('click', () => act({ t: 'pass' }));
    el.btnKnock.addEventListener('click', () => act({ t: 'knock' }));
    el.round = make('section', 'sw-round');
    el.roundTitle = make('h3', 'sw-round-title');
    el.roundList = make('ul', 'sw-round-list');
    el.btnDeal = make('button', 'btn primary sw-deal', 'Austeilen');
    el.btnDeal.type = 'button';
    el.btnDeal.addEventListener('click', () => act({ t: 'deal' }));
    el.round.append(el.roundTitle, el.roundList, el.btnDeal);
    root.append(el.info, el.round, el.tableZone, el.handZone, el.actions);
    host.appendChild(root);
  }

  function reset() { selH = -1; selT = -1; prevKey = null; }

  function act(m) {
    if (!current || !current.c.canMove) return;
    selH = -1; selT = -1;
    ctx.move(m);
  }
  function tapHand(k) {
    if (!current || !current.c.canMove || current.st.stage !== 'play') return;
    if (selT >= 0) { act({ t: 'one', h: k, k: selT }); return; }
    selH = selH === k ? -1 : k;
    paintSelection();
  }
  function tapTable(k) {
    if (!current || !current.c.canMove || current.st.stage !== 'play') return;
    if (selH >= 0) { act({ t: 'one', h: selH, k }); return; }
    selT = selT === k ? -1 : k;
    paintSelection();
  }
  function paintSelection() {
    el.handCards.forEach((b, k) => b.classList.toggle('sel', k === selH));
    el.tableCards.forEach((b, k) => b.classList.toggle('sel', k === selT));
    root.classList.toggle('picking', selH >= 0 || selT >= 0);
  }

  // Karte setzen; geänderte Karten drehen sich neu auf
  function setCard(b, c, delay) {
    const id = String(c);
    if (b.dataset.c === id) return;
    b.dataset.c = id;
    b.className = 'card' + (c < 0 ? ' back' : ` suit${suitOf(c)}`);
    b.innerHTML = cardHTML(c);
    b.setAttribute('aria-label', cardLabel(c));
    if (!ctx.reduced) {
      b.style.animationDelay = `${delay || 0}ms`;
      b.classList.add('flip');
    }
  }

  function render(st, c) {
    current = { st, c };
    const me = c.me;
    if (!c.canMove) { selH = -1; selT = -1; }
    const playing = st.stage === 'play';
    el.round.hidden = playing;
    el.tableZone.hidden = !playing;
    el.handZone.hidden = !playing;
    el.actions.hidden = !playing;
    const key = `${st.round}`;
    const fresh = key !== prevKey;
    prevKey = key;
    if (playing) {
      st.table.forEach((card, k) => setCard(el.tableCards[k], card, fresh ? 80 * k : 0));
      const hand = st.hands[me];
      el.hand.hidden = !hand;
      if (hand) {
        hand.forEach((card, k) => setCard(el.handCards[k], card, fresh ? 240 + 80 * k : 0));
        const v = handValue(hand);
        el.handHead.querySelector('.val').textContent = v === 33 ? 'Feuer!' : v === 30.5 ? 'Drilling: 30½' : `Wert ${v} ${SUITS[bestSuit(hand)]}`;
        el.handHead.querySelector('b').textContent = 'Deine Karten';
      } else {
        el.handHead.querySelector('b').textContent = 'Du bist raus – schau zu';
        el.handHead.querySelector('.val').textContent = '';
      }
      const deckN = typeof st.deck === 'number' ? st.deck : st.deck.length;
      el.tableHead.querySelector('.deck').textContent = `Stapel: ${deckN}`;
      el.btnKnock.disabled = !c.canMove || st.knock !== -1;
      el.btnAll.disabled = !c.canMove;
      el.btnPass.disabled = !c.canMove;
      paintSelection();
    } else renderRound(st, c);
    // Hinweiszeile: wer hat geklopft, wie viele Leben
    const info = [];
    if (playing && st.knock !== -1) info.push(`${verb(ctx.nameOf(st.knock), 'hast', 'hat')} geklopft – jeder hat noch einen Zug.`);
    if (playing && st.hands[me] && st.lives[me] === 0) info.push('Du schwimmst – noch ein verlorenes Spiel und du bist raus.');
    el.info.textContent = info.join(' ');
    el.info.hidden = !info.length;
    root.classList.toggle('active', c.canMove);
  }

  function renderRound(st, c) {
    const r = st.roundEnd;
    if (!r) return;
    const byName = ctx.nameOf(r.by);
    el.roundTitle.textContent = r.reason === 'feuer' ? `Feuer! ${verb(byName, 'hast', 'hat')} drei Asse.`
      : r.reason === '31' ? `${verb(byName, 'hast', 'hat')} 31!`
      : r.reason === 'klopfen' ? `${verb(byName, 'hast', 'hat')} geklopft – Runde vorbei.`
      : 'Der Stapel ist leer – Runde vorbei.';
    el.roundList.innerHTML = '';
    r.hands.forEach((h, s) => {
      if (!h) return;
      const li = make('li', r.losers.includes(s) ? 'lost' : '');
      li.style.setProperty('--pc', ctx.colors[s]);
      const name = make('span', 'nm');
      name.textContent = ctx.nameOf(s);
      const cards = make('span', 'mini');
      h.forEach(card => {
        const m = make('span', `card small suit${suitOf(card)}`, cardHTML(card));
        m.setAttribute('aria-label', cardLabel(card));
        cards.appendChild(m);
      });
      const val = make('b', 'v', valueText(r.values[s]));
      const tag = make('span', 'tag');
      const after = st.lives[s];
      if (r.losers.includes(s)) tag.textContent = after < 0 ? 'raus' : after === 0 ? 'schwimmt jetzt' : '−1 Leben';
      else if (s === r.by && r.reason !== 'stapel') tag.textContent = r.reason === 'klopfen' ? 'klopfte' : r.reason === 'feuer' ? 'Feuer' : '31';
      li.append(name, cards, val, tag);
      el.roundList.appendChild(li);
    });
    el.btnDeal.hidden = !(st.stage === 'round' && c.canMove);
  }

  return { mount, render, reset };
})();

const livesText = l => (l < 0 ? 'raus' : l === 0 ? 'schwimmt' : '●'.repeat(l) + '○'.repeat(LIVES - l));

GameShell.start({
  id: 'schwimmen',
  title: 'Schwimmen',
  protocol: 1,
  counts: [2, 3, 4, 5, 6],
  modes: ['ai', 'online'],
  fillAi: true,
  engine,
  view,
  aiDelay: 950,
  playerInfo(st, seat) {
    return { out: st.lives[seat] < 0, sub: livesText(st.lives[seat]) };
  },
  rulesHtml: `<p>Jeder bekommt <b>3 Karten</b>, 3 weitere liegen offen auf dem Tisch. Ziel: möglichst viele Punkte in <b>einer Farbe</b>.
    Ass 11, Bube/Dame/König/10 je 10, sonst der Zahlenwert. Drei gleiche Karten (Drilling) zählen 30½.</p>
    <ul><li><b>Tauschen:</b> eine deiner Karten antippen, dann eine Tischkarte (oder umgekehrt) – oder <b>alle drei</b> auf einmal tauschen.</li>
    <li><b>Schieben:</b> nichts tauschen. Schieben alle hintereinander, kommen neue Karten auf den Tisch.</li>
    <li><b>Klopfen:</b> statt zu tauschen. Danach hat jeder andere noch genau einen Zug.</li></ul>
    <p>Wer <b>31</b> hat (z. B. Ass, König, 10 in einer Farbe), beendet die Runde sofort. <b>Feuer</b> (drei Asse) beendet sie auch – dann verlieren alle anderen ein Leben.</p>
    <p>Am Rundenende verliert, wer am wenigsten hat, ein Leben (bei Gleichstand alle). Jeder hat 3 Leben, danach <b>schwimmt</b> man –
    wer dann noch einmal verliert, ist raus. Wer zuletzt übrig bleibt, gewinnt.</p>
    <p>Nur gegen den Computer oder online, damit niemand fremde Karten sieht.</p>`,
  describe(prev, st, ctx) {
    const L = st.last;
    if (!L) return '';
    const who = ctx.nameOf(L.seat);
    if (st.stage === 'round') return '';
    if (st.stage !== 'play') return '';
    if (L.t === 'deal') return `Neue Runde – ${verb(who, 'teilst', 'teilt')} aus.`;
    if (L.t === 'one') return `${verb(who, 'tauschst', 'tauscht')} eine Karte.`;
    if (L.t === 'all') return `${verb(who, 'tauschst', 'tauscht')} alle drei Karten.`;
    if (L.t === 'knock') return `${verb(who, 'klopfst', 'klopft')}!`;
    if (L.t === 'pass') return `${verb(who, 'schiebst', 'schiebt')}.` + (L.newTable ? ' Alle haben geschoben – neue Karten auf dem Tisch.' : '');
    return '';
  },
  waitText(st, name) {
    return st.stage === 'round' ? `${name} teilt gleich neu aus …` : '';
  },
  hint(st) {
    if (st.stage === 'round') return 'Tippe auf „Austeilen“.';
    return st.knock !== -1 ? 'Letzter Zug: tauschen oder schieben.' : 'Tippe eine deiner Karten und eine Tischkarte zum Tauschen.';
  },
});

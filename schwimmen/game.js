'use strict';

/* ============================================================
   Schwimmen (31) – Kartenspiel für 2 bis 6, 32 Karten (7 bis Ass).
   Jeder hat 3 Karten, 3 liegen offen auf dem Tisch. Wer dran ist, tauscht
   eine oder alle Karten, schiebt oder klopft. Zählt: höchste Summe einer Farbe,
   Drilling = 30½, drei Asse = Feuer (33). Wer am Rundenende am wenigsten hat,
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

/* ---------- Darstellung: Spieltisch ---------- */
const cardHTML = c => {
  if (c < 0) return '<span class="back-art"></span>';
  const s = suitOf(c);
  return `<span class="r">${RANKS[rankOf(c)]}</span><span class="s">${SUITS[s]}</span><span class="pip">${SUITS[s]}</span>`;
};
const cardLabel = c => (c < 0 ? 'verdeckte Karte' : `${SUIT_NAMES[suitOf(c)]} ${RANKS[rankOf(c)]}`);
const verb = (who, du, er) => (who === 'Du' ? `Du ${du}` : `${who} ${er}`);
const livesText = l => (l < 0 ? 'raus' : l === 0 ? 'schwimmt' : '●'.repeat(l) + '○'.repeat(LIVES - l));
const handText = h => {
  const v = handValue(h);
  return v === 33 ? 'Feuer · 33' : v === 30.5 ? 'Drilling 30½' : `${v} ${SUITS[bestSuit(h)]}`;
};

const view = (() => {
  let ctx, root, felt, el = {}, seats = [], crowded = false, oppCount = 0, seatKey = '', current = null, prev = null;
  let selH = -1, selT = -1, flyers = [], resizeHooked = false;
  const bubbleTimers = {};

  function make(tag, cls, html) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (html !== undefined) e.innerHTML = html;
    return e;
  }
  function cardButton(onTap) {
    const b = make('button', 'card');
    b.type = 'button';
    b.addEventListener('click', onTap);
    return b;
  }
  // Karte zeichnen (nur wenn sie sich geändert hat)
  function paint(e, c) {
    const id = String(c);
    if (e.dataset.c === id) return;
    e.dataset.c = id;
    e.classList.remove('back', 'suit0', 'suit1', 'suit2', 'suit3');
    e.classList.add(c < 0 ? 'back' : `suit${suitOf(c)}`);
    e.innerHTML = cardHTML(c);
    e.setAttribute('aria-label', cardLabel(c));
  }

  function mount(host, c) {
    ctx = c;
    root = make('div', 'sw');
    felt = make('div', 'felt');
    el.seats = make('div', 'seats');
    el.center = make('div', 'center');
    el.deck = make('div', 'deck', '<span class="card back"><span class="back-art"></span></span><span class="card back top"><span class="back-art"></span></span><b></b>');
    el.table = make('div', 'table-cards');
    el.tableCards = [0, 1, 2].map(k => { const b = cardButton(() => tapTable(k)); el.table.appendChild(b); return b; });
    el.msg = make('div', 'center-msg');
    el.msgTitle = make('div', 'msg-title');
    el.msgSub = make('div', 'msg-sub');
    el.btnDeal = make('button', 'btn primary', 'Austeilen');
    el.btnDeal.type = 'button';
    el.btnDeal.addEventListener('click', () => act({ t: 'deal' }));
    el.msg.append(el.msgTitle, el.msgSub, el.btnDeal);
    el.center.append(el.deck, el.table, el.msg);
    el.me = make('div', 'me-area');
    el.meHead = make('div', 'me-head');
    el.meName = make('b');
    el.meLives = make('span', 'lv');
    el.meTag = make('span', 'tag');
    el.meVal = make('span', 'val');
    el.meHead.append(el.meName, el.meLives, el.meTag, el.meVal);
    el.hand = make('div', 'hand');
    el.handCards = [0, 1, 2].map(k => { const b = cardButton(() => tapHand(k)); el.hand.appendChild(b); return b; });
    el.out = make('div', 'me-out', 'Du bist raus – schau zu.');
    el.me.append(el.meHead, el.hand, el.out);
    felt.append(el.seats, el.center, el.me);
    el.actions = make('div', 'sw-actions');
    el.btnAll = make('button', 'btn');
    el.btnPass = make('button', 'btn', 'Schieben');
    el.btnKnock = make('button', 'btn primary', 'Klopfen');
    [el.btnAll, el.btnPass, el.btnKnock].forEach(b => { b.type = 'button'; el.actions.appendChild(b); });
    el.btnAll.addEventListener('click', () => act({ t: 'all' }));
    el.btnPass.addEventListener('click', () => act({ t: 'pass' }));
    el.btnKnock.addEventListener('click', () => act({ t: 'knock' }));
    root.append(felt, el.actions);
    host.appendChild(root);
    // Drehen/Fenstergröße: Platzverhältnisse neu bewerten
    if (!resizeHooked) {
      resizeHooked = true;
      addEventListener('resize', () => { if (current && root && root.isConnected) render(current.st, current.c); });
    }
  }

  // Gegner im Bogen über dem Tisch, in Zugreihenfolge nach mir
  function buildSeats(n, me) {
    el.seats.innerHTML = '';
    seats = [];
    const opp = [];
    for (let k = 1; k < n; k++) opp.push((me + k) % n);
    const m = opp.length;
    oppCount = m;
    crowded = false;
    el.seats.classList.remove('crowded');
    updateTight();
    // Außen sitzen die Gegner tiefer (Bogen) – den Platz dafür unten freihalten
    const arc = m > 2 ? 26 : 8;
    el.seats.style.paddingBottom = `${m > 1 ? arc : 0}px`;
    opp.forEach((s, i) => {
      const d = make('div', 'seat');
      d.style.setProperty('--pc', ctx.colors[s]);
      const t = m === 1 ? 0 : (i / (m - 1)) * 2 - 1;
      d.style.setProperty('--dy', `${Math.round(t * t * arc)}px`);
      const fan = make('div', 'mini-fan');
      const cards = [0, 1, 2].map(() => { const e = make('span', 'card mini'); fan.appendChild(e); return e; });
      const parts = { bubble: make('div', 'bubble'), nm: make('div', 'nm'), lv: make('div', 'lv'), tag: make('div', 'tag'), val: make('div', 'val') };
      d.append(parts.bubble, fan, parts.nm, parts.lv, parts.val, parts.tag);
      el.seats.appendChild(d);
      seats[s] = Object.assign({ d, cards }, parts);
    });
  }

  // Eng wird es erst, wenn pro Gegner weniger als ~100 px Breite bleiben (Handy mit 5–6 Spielern)
  function updateTight() {
    const w = el.seats.clientWidth;
    const tight = w ? w / Math.max(1, oppCount) < 100 : oppCount >= 4;
    if (tight === crowded) return;
    crowded = tight;
    el.seats.classList.toggle('crowded', tight);
  }

  // Bei wenig Platz: „Computer 5“ → „Comp. 5“
  function seatName(name) {
    if (!crowded || name.length <= 8) return name;
    const m = /^(\S+)\s+(\d+)$/.exec(name);
    return m ? `${m[1].slice(0, 4)}. ${m[2]}` : name;
  }

  function reset() { selH = -1; selT = -1; prev = null; seatKey = ''; clearFlyers(); }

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
  // Auswahl + Vorschau: welcher Wert entsteht beim Tausch?
  function paintSelection() {
    const st = current && current.st;
    const hand = st && st.hands[current.c.me];
    el.handCards.forEach((b, k) => {
      b.classList.toggle('sel', k === selH);
      if (selT >= 0 && hand) { const nh = hand.slice(); nh[k] = st.table[selT]; b.dataset.preview = valueText(handValue(nh)); } else delete b.dataset.preview;
    });
    el.tableCards.forEach((b, k) => {
      b.classList.toggle('sel', k === selT);
      if (selH >= 0 && hand) { const nh = hand.slice(); nh[selH] = st.table[k]; b.dataset.preview = valueText(handValue(nh)); } else delete b.dataset.preview;
    });
    root.classList.toggle('picking', selH >= 0 || selT >= 0);
  }

  function tagFor(st, reveal, s) {
    if (reveal) {
      if (reveal.losers.includes(s)) return st.lives[s] < 0 ? 'raus' : st.lives[s] === 0 ? 'schwimmt jetzt' : '−1 Leben';
      if (s === reveal.by && reveal.reason !== 'stapel') return reveal.reason === 'klopfen' ? 'klopfte' : reveal.reason === 'feuer' ? 'Feuer!' : '31!';
      return '';
    }
    return st.stage === 'play' && st.knock === s ? 'klopft' : '';
  }

  function roundTitle(st) {
    const r = st.roundEnd;
    if (!r) return '';
    const by = ctx.nameOf(r.by);
    if (r.reason === 'feuer') return `Feuer! ${verb(by, 'hast', 'hat')} drei Asse.`;
    if (r.reason === '31') return `${verb(by, 'hast', 'hat')} 31!`;
    if (r.reason === 'klopfen') return `${verb(by, 'hast', 'hat')} geklopft – Runde vorbei.`;
    return 'Der Stapel ist leer – Runde vorbei.';
  }

  function render(st, c) {
    const me = c.me;
    const key = `${st.n}:${me}`;
    if (key !== seatKey) { buildSeats(st.n, me); seatKey = key; prev = null; }
    const old = prev;
    const changed = !old || old.moves !== st.moves || old.stage !== st.stage || old.round !== st.round;
    prev = st;
    current = { st, c };
    if (!c.canMove) { selH = -1; selT = -1; }
    if (changed) { clearFlyers(); selH = -1; selT = -1; }
    const playing = st.stage === 'play';
    const reveal = playing ? null : st.roundEnd;

    // Gegner
    updateTight();
    for (let s = 0; s < st.n; s++) {
      const S = seats[s];
      if (!S) continue;
      const h = reveal ? reveal.hands[s] : st.hands[s];
      S.d.classList.toggle('out', !h);
      S.d.classList.toggle('active', playing && st.turn === s);
      S.d.classList.toggle('dealer', st.stage === 'round' && st.turn === s);
      S.d.classList.toggle('lost', Boolean(reveal && reveal.losers.includes(s)));
      S.d.classList.toggle('revealed', Boolean(reveal));
      S.nm.textContent = seatName(ctx.nameOf(s));
      S.nm.title = ctx.nameOf(s);
      S.lv.textContent = livesText(st.lives[s]);
      if (h) h.forEach((card, i) => paint(S.cards[i], card));
      S.val.textContent = reveal && h ? valueText(reveal.values[s]) : '';
      S.tag.textContent = tagFor(st, reveal, s);
    }

    // Mitte: Tisch und Stapel – oder Rundenergebnis
    el.table.hidden = !playing;
    el.deck.hidden = !playing;
    el.msg.hidden = playing;
    if (playing) {
      st.table.forEach((card, k) => paint(el.tableCards[k], card));
      const deckN = typeof st.deck === 'number' ? st.deck : st.deck.length;
      el.deck.querySelector('b').textContent = deckN;
      el.deck.classList.toggle('empty', deckN < 3);
    } else {
      el.msgTitle.textContent = roundTitle(st);
      el.msgSub.textContent = st.stage === 'round' ? (c.canMove ? 'Du teilst die nächste Runde aus.' : `${ctx.nameOf(st.turn)} teilt gleich neu aus …`) : '';
      el.btnDeal.hidden = !(st.stage === 'round' && c.canMove);
    }

    // Ich
    const myH = reveal ? reveal.hands[me] : st.hands[me];
    el.hand.hidden = !myH;
    el.out.hidden = Boolean(myH);
    el.meName.textContent = ctx.nameOf(me);
    el.meLives.textContent = livesText(st.lives[me]);
    el.meTag.textContent = tagFor(st, reveal, me);
    if (myH) {
      myH.forEach((card, k) => paint(el.handCards[k], card));
      el.meVal.textContent = reveal ? valueText(reveal.values[me]) : handText(myH);
    } else el.meVal.textContent = '';
    el.me.classList.toggle('active', playing && c.canMove);
    el.me.classList.toggle('lost', Boolean(reveal && reveal.losers.includes(me)));

    // Knöpfe
    el.actions.hidden = !playing || !st.hands[me];
    if (playing) {
      el.btnAll.innerHTML = `Alle tauschen <small>→ ${valueText(handValue(st.table))}</small>`;
      el.btnAll.disabled = !c.canMove;
      el.btnPass.disabled = !c.canMove;
      el.btnKnock.disabled = !c.canMove || st.knock !== -1;
    }
    root.classList.toggle('active', c.canMove);
    paintSelection();

    if (changed && !ctx.reduced) animate(old, st, me);
  }

  /* ---------- Bewegung: Karten fliegen ---------- */
  function clearFlyers() {
    flyers.forEach(x => { x.anim.cancel(); x.f.remove(); x.to.classList.remove('incoming'); });
    flyers = [];
  }
  function slot(seat, h) {
    if (seat === current.c.me) return el.handCards[h];
    return seats[seat] ? seats[seat].cards[h] : null;
  }
  function fly(from, to, face, delay) {
    if (!from || !to) return;
    const fr = felt.getBoundingClientRect(), a = from.getBoundingClientRect(), b = to.getBoundingClientRect();
    if (!a.width || !b.width) return;
    const f = make('div', 'card flyer');
    paint(f, face);
    Object.assign(f.style, { left: `${b.left - fr.left}px`, top: `${b.top - fr.top}px`, width: `${b.width}px`, height: `${b.height}px` });
    felt.appendChild(f);
    to.classList.add('incoming');
    const dx = a.left + a.width / 2 - (b.left + b.width / 2), dy = a.top + a.height / 2 - (b.top + b.height / 2);
    const anim = f.animate(
      [{ transform: `translate(${dx}px, ${dy}px) scale(${a.width / b.width})` }, { transform: 'translate(0, -14px) scale(1.06)', offset: 0.8 }, { transform: 'none' }],
      { duration: 460, delay, easing: 'cubic-bezier(.3,.6,.3,1)', fill: 'backwards' });
    const x = { f, to, anim };
    anim.onfinish = () => { f.remove(); to.classList.remove('incoming'); flyers = flyers.filter(y => y !== x); };
    flyers.push(x);
  }
  function bubble(seat, text) {
    const S = seats[seat];
    if (!S) return;
    S.bubble.textContent = text;
    S.bubble.classList.add('show');
    clearTimeout(bubbleTimers[seat]);
    bubbleTimers[seat] = setTimeout(() => S.bubble.classList.remove('show'), 1700);
  }

  function animate(old, st, me) {
    const L = st.last;
    if (st.stage !== 'play') return;               // Rundenende: Ergebnis gleich zeigen
    if (!old) { if (st.moves === 0) dealAnim(st, me); return; }
    if (!L || st.moves !== old.moves + 1) return;
    if (L.t === 'deal') { dealAnim(st, me); return; }
    if (L.t === 'one' || L.t === 'all') {
      const pairs = L.t === 'one' ? [[L.h, L.k]] : [[0, 0], [1, 1], [2, 2]];
      pairs.forEach(([h, k], i) => {
        fly(slot(L.seat, h), el.tableCards[k], st.table[k], i * 70);
        fly(el.tableCards[k], slot(L.seat, h), L.seat === me ? st.hands[me][h] : old.table[k], 90 + i * 70);
      });
      bubble(L.seat, L.t === 'one' ? 'tauscht' : 'alle drei!');
    } else if (L.t === 'pass') {
      bubble(L.seat, 'schiebt');
      if (L.newTable) st.table.forEach((card, k) => fly(el.deck, el.tableCards[k], card, 250 + k * 90));
    } else if (L.t === 'knock') bubble(L.seat, 'klopft!');
  }

  // Austeilen: reihum je eine Karte vom Stapel, dann der Tisch
  function dealAnim(st, me) {
    let delay = 0;
    const order = [];
    for (let k = 1; k <= st.n; k++) { const s = (st.dealer + k) % st.n; if (st.hands[s]) order.push(s); }
    for (let r = 0; r < 3; r++) order.forEach(s => { fly(el.deck, slot(s, r), s === me ? st.hands[me][r] : -1, delay); delay += 45; });
    st.table.forEach((card, k) => { fly(el.deck, el.tableCards[k], card, delay + 80); delay += 70; });
  }

  return { mount, render, reset };
})();


GameShell.start({
  id: 'schwimmen',
  title: 'Schwimmen',
  protocol: 1,
  counts: [2, 3, 4, 5, 6],
  modes: ['ai', 'online'],
  fillAi: true,
  turnBar: false,               // Spieler sitzen am Tisch
  engine,
  view,
  aiDelay: 950,
  playerInfo(st, seat) {
    return { out: st.lives[seat] < 0, sub: livesText(st.lives[seat]) };
  },
  rulesHtml: `<p>Jeder bekommt <b>3 Karten</b>, 3 weitere liegen offen auf dem Tisch. Ziel: möglichst viele Punkte in <b>einer Farbe</b>.
    Ass 11, Bube/Dame/König/10 je 10, sonst der Zahlenwert. Drei gleiche Karten (Drilling) zählen 30½, drei Asse (<b>Feuer</b>) zählen 33.</p>
    <ul><li><b>Tauschen:</b> eine deiner Karten antippen, dann eine Tischkarte (oder umgekehrt) – oder <b>alle drei</b> auf einmal tauschen.</li>
    <li><b>Schieben:</b> nichts tauschen. Schieben alle hintereinander, kommen neue Karten auf den Tisch.</li>
    <li><b>Klopfen:</b> statt zu tauschen. Danach hat jeder andere noch genau einen Zug.</li></ul>
    <p>Wer <b>31</b> hat (z. B. Ass, König, 10 in einer Farbe), beendet die Runde sofort. <b>Feuer</b> (drei Asse, 33) beendet sie auch – dann verlieren alle anderen ein Leben.</p>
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

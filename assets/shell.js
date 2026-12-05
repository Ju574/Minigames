'use strict';

/* ============================================================
   Gemeinsames Spielgerüst der Minigames
   Menü (Computer / an einem Handy / online), Spielernamen, Online-Lobby,
   Zugleiste, Statuszeile, Spielende und „Nochmal“.

   Ein Spiel liefert nur zwei Teile:
   - engine: init(n), valid(state, seat, move), apply(state, move), result(state),
             ai(state, seat, level), optional mask(state, seat) für verdeckte Infos
             (state.turn = wer am Zug ist; alles muss als JSON verschickbar sein)
   - view:   mount(el, ctx) einmalig, render(state, info) bei jeder Änderung
   Optional: settings: [{ id, label, choices: [[wert, text], …], def }] – zusätzliche
   Auswahl im Menü (z. B. Spieldauer), landet als opts[id] in engine.init(n, opts)
   ============================================================ */

const GameShell = (() => {
  const REDUCED = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const COLORS = ['#c2375b', '#3fa7b8', '#d9a441', '#5bb381', '#9a7be0', '#c9ced6'];
  const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
  const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
  const cleanName = text => String(text || '').replace(/[\u0000-\u001f<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, 16);
  const LEVELS = [['leicht', 'Leicht'], ['normal', 'Normal'], ['schwer', 'Schwer']];

  function storeFor(ns) {
    return {
      get(key, fallback) {
        try { const v = localStorage.getItem(`minigames.${ns}.${key}`); return v === null ? fallback : JSON.parse(v); } catch (e) { return fallback; }
      },
      set(key, value) {
        try { localStorage.setItem(`minigames.${ns}.${key}`, JSON.stringify(value)); } catch (e) { /* egal */ }
      },
    };
  }

  // Der eigene Name gilt für alle Minigames
  const common = storeFor('common');
  function savedName() {
    const n = common.get('name', '');
    if (n) return n;
    try { return cleanName((JSON.parse(localStorage.getItem('minigames.sv.settings')) || {}).name); } catch (e) { return ''; }
  }

  function start(cfg) {
    const engine = cfg.engine, view = cfg.view;
    const st = storeFor(cfg.id);
    const prefs = Object.assign({ count: cfg.counts[0], level: 'normal', localNames: [], localAi: [], settings: {} }, st.get('prefs', {}));
    if (!cfg.counts.includes(prefs.count)) prefs.count = cfg.counts[0];
    const stats = Object.assign({ wins: 0, losses: 0 }, st.get('stats', {}));
    const savePrefs = () => st.set('prefs', prefs);
    const modes = cfg.modes.filter(m => m !== 'online' || Online.available());

    /* ---------- Seitenaufbau ---------- */
    const app = document.getElementById('app');
    app.innerHTML = `
      <header class="topbar"><a class="back" href="../">‹ Minigames</a><h1></h1></header>
      <main class="shell" data-phase="menu">
        <section class="panel menu-panel">
          <h2>Wie willst du spielen?</h2>
          <div class="modes"></div>
          <div class="opt-row" data-opt="count"><span>Spieler</span><div class="seg" data-seg="count"></div></div>
          <div class="opt-row" data-opt="level"><span>Computer</span><div class="seg" data-seg="level"></div></div>
          <div class="opt-extra"></div>
          <details class="rules"><summary>Spielregeln</summary><div class="rules-body"></div></details>
        </section>
        <section class="panel lobby-panel">
          <div class="lobby-start">
            <h2>Online spielen</h2>
            <label class="name-field"><span>Dein Name</span><input class="name-input" maxlength="16" autocomplete="nickname" spellcheck="false" placeholder="z. B. Alex"></label>
            <button class="btn primary wide host-btn" type="button">Neues Spiel erstellen</button>
            <div class="or"><span>oder Code eingeben</span></div>
            <div class="join-row"><input class="code-input" maxlength="5" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="z. B. K7QX2" aria-label="Spielcode"><button class="btn join-btn" type="button">Beitreten</button></div>
          </div>
          <div class="lobby-wait" hidden>
            <h2>Spielcode</h2>
            <div class="code"></div>
            <button class="btn wide share-btn" type="button">Einladungslink teilen</button>
            <ul class="lobby-list"></ul>
            <button class="btn primary wide go-btn" type="button" hidden>Spiel starten</button>
          </div>
          <p class="hint lobby-status"></p>
          <button class="btn ghost wide back-btn" type="button">Zurück</button>
        </section>
        <div class="turnbar"></div>
        <div class="status"><span class="status-dot"></span><span class="status-text"></span></div>
        <section class="stage"></section>
        <section class="panel foot-panel"><button class="btn wide menu-btn" type="button">Zum Menü</button></section>
      </main>
      <dialog class="dlg names-dlg"><form method="dialog"><h2>Wer spielt mit?</h2><div class="names-list"></div>
        <div class="row end"><button class="btn" value="cancel">Abbrechen</button><button class="btn primary names-go" value="ok">Los geht's</button></div></form></dialog>
      <dialog class="dlg end-dlg"><form method="dialog"><h2 class="end-title"></h2><p class="end-text"></p><div class="end-extra" hidden></div>
        <div class="row end"><button class="btn end-menu" type="button">Zum Menü</button><button class="btn" value="view">Ansehen</button><button class="btn primary end-again" type="button">Nochmal</button></div></form></dialog>
      <div class="toast" role="status" aria-live="polite"></div>
      <div class="confetti" aria-hidden="true"></div>`;
    const $ = sel => app.querySelector(sel);
    const el = {
      root: $('.shell'), title: $('h1'), modes: $('.modes'), count: $('[data-seg="count"]'), level: $('[data-seg="level"]'),
      countRow: $('[data-opt="count"]'), levelRow: $('[data-opt="level"]'), extra: $('.opt-extra'), rules: $('.rules-body'),
      lobbyStart: $('.lobby-start'), lobbyWait: $('.lobby-wait'), nameInput: $('.name-input'), codeInput: $('.code-input'),
      hostBtn: $('.host-btn'), joinBtn: $('.join-btn'), code: $('.code'), share: $('.share-btn'), list: $('.lobby-list'),
      go: $('.go-btn'), lobbyStatus: $('.lobby-status'), back: $('.back-btn'),
      turn: $('.turnbar'), status: $('.status'), statusText: $('.status-text'), stage: $('.stage'), menuBtn: $('.menu-btn'),
      namesDlg: $('.names-dlg'), namesList: $('.names-list'), namesGo: $('.names-go'),
      endDlg: $('.end-dlg'), endTitle: $('.end-title'), endText: $('.end-text'), endAgain: $('.end-again'), endMenu: $('.end-menu'), endExtra: $('.end-extra'),
      toast: $('.toast'), confetti: $('.confetti'),
    };
    el.title.textContent = cfg.title;
    el.rules.innerHTML = cfg.rulesHtml || '';   // fester Text aus dem Spiel selbst, keine Eingaben

    /* ---------- Zustand ---------- */
    const S = {
      mode: null, phase: 'menu', players: [], state: null, vis: null, prevVis: null,
      me: 0, busy: false, gameId: 0, room: null, lastSeat: -1,
    };

    const MODE_INFO = {
      ai: ['Gegen den Computer', 'Leicht, Normal oder Schwer', '<rect x="5" y="8" width="14" height="11" rx="3"/><path d="M12 4v4M9 13h.01M15 13h.01M9.5 16.5h5"/>'],
      local: ['An einem Handy', 'Abwechselnd ziehen, Handy weitergeben', '<rect x="7" y="3" width="10" height="18" rx="2"/><path d="M3 9l2 2-2 2M21 9l-2 2 2 2"/>'],
      online: ['Online mit Freunden', 'Spielcode teilen, jeder am eigenen Handy', '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c2.5 2.6 3.8 5.6 3.8 9s-1.3 6.4-3.8 9c-2.5-2.6-3.8-5.6-3.8-9S9.5 5.6 12 3z"/>'],
    };
    modes.forEach(m => {
      const [title, sub, icon] = MODE_INFO[m];
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'mode-btn';
      b.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true">${icon}</svg><span><b>${title}</b><small>${sub}</small></span>`;
      b.addEventListener('click', () => chooseMode(m));
      el.modes.appendChild(b);
    });

    function renderMenu() {
      el.countRow.hidden = cfg.counts.length < 2;
      el.count.innerHTML = '';
      cfg.counts.forEach(n => {
        const b = document.createElement('button');
        b.type = 'button';
        b.textContent = String(n);
        b.className = n === prefs.count ? 'active' : '';
        b.addEventListener('click', () => { prefs.count = n; savePrefs(); renderMenu(); });
        el.count.appendChild(b);
      });
      el.levelRow.hidden = !modes.includes('ai');
      el.level.innerHTML = '';
      LEVELS.forEach(([id, label]) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.textContent = label;
        b.className = id === prefs.level ? 'active' : '';
        b.addEventListener('click', () => { prefs.level = id; savePrefs(); renderMenu(); });
        el.level.appendChild(b);
      });
      // Spielspezifische Auswahl (z. B. Spieldauer)
      el.extra.innerHTML = '';
      (cfg.settings || []).forEach(set => {
        const row = document.createElement('div');
        row.className = 'opt-row';
        const label = document.createElement('span');
        label.textContent = set.label;
        const seg = document.createElement('div');
        seg.className = 'seg';
        const cur = settingValue(set);
        set.choices.forEach(([value, text]) => {
          const b = document.createElement('button');
          b.type = 'button';
          b.textContent = text;
          b.className = value === cur ? 'active' : '';
          b.addEventListener('click', () => { prefs.settings = Object.assign({}, prefs.settings, { [set.id]: value }); savePrefs(); renderMenu(); });
          seg.appendChild(b);
        });
        row.append(label, seg);
        el.extra.appendChild(row);
      });
    }
    function settingValue(set) {
      const v = (prefs.settings || {})[set.id];
      return set.choices.some(c => c[0] === v) ? v : set.def;
    }
    const settingValues = () => Object.fromEntries((cfg.settings || []).map(set => [set.id, settingValue(set)]));

    /* ---------- Hilfen ---------- */
    let toastTimer = null;
    function toast(text, ms = 2600) {
      el.toast.textContent = text;
      el.toast.classList.add('show');
      clearTimeout(toastTimer);
      toastTimer = setTimeout(() => el.toast.classList.remove('show'), ms);
    }

    function confetti() {
      if (REDUCED) return;
      el.confetti.innerHTML = '';
      for (let k = 0; k < 60; k++) {
        const p = document.createElement('i');
        p.style.left = Math.random() * 100 + 'vw';
        p.style.background = COLORS[k % COLORS.length];
        p.style.setProperty('--x', (Math.random() * 30 - 15) + 'vw');
        p.style.setProperty('--r', (Math.random() * 900 - 450) + 'deg');
        p.style.setProperty('--t', (1.6 + Math.random() * 1.4) + 's');
        p.style.setProperty('--d', (Math.random() * 0.5) + 's');
        el.confetti.appendChild(p);
      }
      setTimeout(() => { el.confetti.innerHTML = ''; }, 3800);
    }

    const openDialog = d => { if (!d.open) { if (d.showModal) d.showModal(); else d.setAttribute('open', ''); } };
    // Verdeckte Infos (z. B. fremde Karten) nur für den eigenen Platz sichtbar; mask muss mehrfach anwendbar sein
    const visible = state => (state && engine.mask ? engine.mask(state, viewer()) : state);

    // Wessen Sicht wird gezeigt? Online: eigener Platz; gegen Computer: Platz 0; an einem Handy: wer dran ist
    function viewer() {
      if (S.mode === 'local') return S.state ? S.state.turn : 0;
      return S.me;
    }
    const isHost = () => S.mode !== 'online' || (S.room && S.room.role === 'host');
    const result = () => (S.state ? engine.result(S.state) : null);

    function canMove() {
      if (S.phase !== 'play' || S.busy || !S.state || result()) return false;
      const p = S.players[S.state.turn];
      if (!p || p.kind !== 'human') return false;
      return S.mode === 'local' || S.state.turn === S.me;
    }

    function nameOf(seat, forViewer = true) {
      const p = S.players[seat];
      if (!p) return '?';
      if (forViewer && seat === viewer() && S.mode !== 'local') return 'Du';
      return p.name;
    }

    /* ---------- Darstellung ---------- */
    function render() {
      el.root.dataset.phase = S.phase;
      el.root.dataset.mode = S.mode || '';
      if (S.phase !== 'play' && S.phase !== 'over') return;
      renderTurnBar();
      const ctx = { me: viewer(), canMove: canMove(), players: S.players, mode: S.mode, colors: COLORS, prev: S.prevVis, nameOf, over: !!result() };
      if (S.vis) view.render(S.vis, ctx);
      renderStatus(ctx);
    }

    function renderTurnBar() {
      el.turn.innerHTML = '';
      if (!S.state) return;
      S.players.forEach((p, k) => {
        const info = cfg.playerInfo ? cfg.playerInfo(S.vis || S.state, k) : {};
        const active = S.phase === 'play' && S.state.turn === k && !info.out && !result();
        const pill = document.createElement('span');
        pill.className = 'turn-pill' + (active ? ' active' : '') + (info.out ? ' out' : '') + (k === viewer() && S.mode !== 'local' ? ' me' : '');
        pill.style.setProperty('--pc', COLORS[k % COLORS.length]);
        const dot = document.createElement('i');
        const name = document.createElement('b');
        name.textContent = nameOf(k);
        pill.append(dot, name);
        if (info.sub) { const s = document.createElement('em'); s.textContent = info.sub; pill.appendChild(s); }
        if (active) { const t = document.createElement('small'); t.textContent = 'am Zug'; pill.appendChild(t); }
        el.turn.appendChild(pill);
      });
    }

    function renderStatus(ctx) {
      let text = '';
      if (S.phase === 'play' && S.state && !result()) {
        const last = cfg.describe && S.prevVis ? cfg.describe(S.prevVis, S.vis, ctx) : '';
        const seat = S.state.turn;
        let who;
        if (canMove()) who = S.mode === 'local' ? `${S.players[seat].name}, du bist dran.` : 'Du bist dran.';
        else if (S.busy && S.mode === 'online' && seat === S.me) who = 'Zug wird übertragen …';
        else who = (cfg.waitText && cfg.waitText(S.vis, nameOf(seat))) || `${nameOf(seat)} ist dran …`;
        const hint = canMove() && cfg.hint ? cfg.hint(S.vis, ctx) : '';
        text = [last, who, hint].filter(Boolean).join(' ');
        el.status.classList.toggle('mine', canMove());
        el.status.classList.toggle('theirs', !canMove());
      } else if (!S.state) {
        text = 'Warte auf den Spielstand …';
      }
      if (text) el.statusText.textContent = text;
    }

    /* ---------- Spielablauf ---------- */
    function newGame() {
      S.gameId++;
      S.state = engine.init(S.players.length, Object.assign(settingValues(), cfg.options ? cfg.options() : {}));
      S.vis = visible(S.state);
      S.prevVis = null;
      S.phase = 'play';
      S.busy = false;
      if (view.reset) view.reset(S.players.length);
      render();
      proceed();
    }

    function humanMove(move) {
      if (!canMove()) return false;
      if (S.mode === 'online' && S.room.role === 'guest') {
        if (!engine.valid(S.state, S.me, move)) return false;
        S.busy = true;
        S.room.intent(move);
        render();
        return true;
      }
      return doMove(S.state.turn, move);
    }

    function doMove(seat, move) {
      if (!engine.valid(S.state, seat, move)) return false;
      S.prevVis = S.vis;
      S.state = engine.apply(S.state, move);
      S.vis = visible(S.state);
      S.lastSeat = seat;
      if (S.mode === 'online') S.room.publish();
      render();
      proceed();
      return true;
    }

    function proceed() {
      const res = result();
      if (res) { finish(res); return; }
      // Gegen den Computer: Wer ausgeschieden ist, muss nicht bis zum Ende zuschauen
      if (S.mode === 'ai' && cfg.playerInfo && (cfg.playerInfo(S.state, S.me) || {}).out) {
        finish({ winners: [], title: 'Ausgeschieden', lost: true, text: 'Du bist raus.' });
        return;
      }
      const p = S.players[S.state.turn];
      if (p && p.kind === 'ai' && isHost()) scheduleAi();
    }

    function scheduleAi() {
      const game = S.gameId;
      const delay = REDUCED ? 200 : (cfg.aiDelay || 650);
      setTimeout(async () => {
        if (game !== S.gameId || S.phase !== 'play') return;
        const seat = S.state.turn;
        if (S.players[seat].kind !== 'ai') return;
        const move = await engine.ai(S.state, seat, S.players[seat].level || prefs.level);
        if (game !== S.gameId || S.state.turn !== seat) return;
        if (!doMove(seat, move)) console.warn('Computerzug ungültig', move);
      }, delay);
    }

    function finish(res) {
      S.phase = 'over';
      S.busy = false;
      render();
      const winners = res.winners || [];
      const iWon = S.mode !== 'local' && winners.includes(viewer());
      let title;
      if (res.title) title = res.title;
      else if (!winners.length) title = 'Unentschieden';
      else if (S.mode === 'local') title = `${winners.map(w => S.players[w].name).join(' & ')} gewinnt!`;
      else if (iWon) title = 'Gewonnen!';
      else title = `${winners.map(w => nameOf(w)).join(' & ')} gewinnt`;
      let text = res.text || '';
      if (S.mode === 'ai' && (winners.length || res.lost)) {
        if (iWon) stats.wins++; else stats.losses++;
        st.set('stats', stats);
        text += ` Bilanz gegen den Computer: ${plural(stats.wins, 'Sieg', 'Siege')}, ${plural(stats.losses, 'Niederlage', 'Niederlagen')}.`;
      }
      el.statusText.textContent = title + (res.text ? ' – ' + res.text : '');
      el.status.classList.remove('mine', 'theirs');
      openEnd(title, text.trim(), iWon || (S.mode === 'local' && winners.some(w => S.players[w].kind === 'human')));
    }

    function openEnd(title, text, celebrate, againLabel) {
      el.endTitle.textContent = title;
      el.endTitle.className = 'end-title ' + (title === 'Gewonnen!' ? 'win' : '');
      el.endText.textContent = text;
      const guest = S.mode === 'online' && S.room && S.room.role === 'guest';
      el.endAgain.hidden = guest || againLabel === null;
      el.endAgain.textContent = S.mode === 'online' ? 'Revanche' : 'Nochmal';
      if (guest) el.endText.textContent = (text + ' Eine Revanche startet der Gastgeber.').trim();
      // Ein Spiel kann unter dem Ergebnis eigene Inhalte zeigen (z. B. einen Rückblick auf die Partie)
      let extra = false;
      try { extra = Boolean(view.endExtra && view.endExtra(el.endExtra)); } catch (e) { console.error(e); }   // das Ergebnis kommt in jedem Fall
      if (!extra) el.endExtra.innerHTML = '';
      el.endExtra.hidden = !extra;
      el.endDlg.classList.toggle('has-extra', extra);
      const game = S.gameId;
      if (celebrate) setTimeout(() => { if (game === S.gameId) confetti(); }, 300);
      setTimeout(() => { if (game === S.gameId) { openDialog(el.endDlg); el.endDlg.scrollTop = 0; } }, celebrate ? 1500 : 900);
    }

    el.endAgain.addEventListener('click', () => {
      el.endDlg.close();
      if (S.mode === 'online') { if (S.room && S.room.role === 'host' && S.room.link) hostStartGame(); }
      else newGame();
    });
    el.endMenu.addEventListener('click', () => { el.endDlg.close(); showMenu(); });

    /* ---------- Menü und Modi ---------- */
    function showMenu() {
      if (S.room) { S.room.close(); S.room = null; }
      S.gameId++;
      S.mode = null;
      S.phase = 'menu';
      S.state = null;
      S.vis = null;
      renderMenu();
      render();
    }

    function chooseMode(mode) {
      S.mode = mode;
      const n = prefs.count;
      if (mode === 'ai') {
        const me = savedName() || 'Du';
        S.players = [{ name: me, kind: 'human' }];
        for (let k = 1; k < n; k++) S.players.push({ name: n === 2 ? 'Computer' : `Computer ${k}`, kind: 'ai' });
        S.me = 0;
        newGame();
      } else if (mode === 'local') {
        askNames(n);
      } else {
        S.phase = 'lobby';
        el.lobbyStart.hidden = false;
        el.lobbyWait.hidden = true;
        el.lobbyStatus.textContent = '';
        el.nameInput.value = savedName();
        el.codeInput.value = '';
        render();
      }
    }

    function askNames(n) {
      el.namesList.innerHTML = '';
      for (let k = 0; k < n; k++) {
        const row = document.createElement('label');
        row.className = 'name-row';
        row.style.setProperty('--pc', COLORS[k]);
        const dot = document.createElement('i');
        const input = document.createElement('input');
        input.maxLength = 16;
        input.placeholder = `Spieler ${k + 1}`;
        input.value = prefs.localNames[k] || '';
        row.append(dot, input);
        if (cfg.fillAi) {
          // Platz wahlweise vom Computer spielen lassen
          const kind = document.createElement('button');
          kind.type = 'button';
          kind.className = 'kind-btn';
          const set = ai => {
            kind.dataset.ai = ai ? '1' : '';
            kind.textContent = ai ? 'Computer' : 'Mensch';
            kind.setAttribute('aria-pressed', String(ai));
            input.disabled = ai;
          };
          set(Boolean(prefs.localAi[k]));
          kind.addEventListener('click', e => { e.preventDefault(); set(!kind.dataset.ai); });
          row.appendChild(kind);
        }
        el.namesList.appendChild(row);
      }
      el.namesDlg.returnValue = '';
      openDialog(el.namesDlg);
    }

    el.namesDlg.addEventListener('close', () => {
      if (el.namesDlg.returnValue !== 'ok') return;
      const rows = [...el.namesList.querySelectorAll('.name-row')];
      const names = rows.map((row, k) => cleanName(row.querySelector('input').value) || `Spieler ${k + 1}`);
      const ai = rows.map(row => Boolean(row.querySelector('.kind-btn[data-ai="1"]')));
      if (ai.every(Boolean)) ai[0] = false;   // mindestens ein Mensch
      prefs.localNames = names;
      prefs.localAi = ai;
      savePrefs();
      let c = 0;
      S.players = names.map((name, k) => (ai[k] ? { name: `Computer ${++c}`, kind: 'ai' } : { name, kind: 'human' }));
      S.me = 0;
      newGame();
    });

    el.menuBtn.addEventListener('click', () => {
      if (S.phase === 'play' && !confirm('Laufendes Spiel verlassen?')) return;
      showMenu();
    });
    el.back.addEventListener('click', showMenu);

    /* ---------- Online ---------- */
    function onlineName() {
      const name = cleanName(el.nameInput.value);
      if (!name) { el.lobbyStatus.textContent = 'Bitte gib zuerst deinen Namen ein.'; el.nameInput.focus(); return ''; }
      common.set('name', name);
      return name;
    }

    function newRoom() {
      if (S.room) S.room.close();
      S.room = new Online.Room({
        game: cfg.id, protocol: cfg.protocol || 1, max: Math.max(...cfg.counts), masked: Boolean(engine.mask),
        on: {
          lobby: names => showLobbyList(names),
          start: info => guestStart(info),
          state: (snap, names) => guestState(snap, names),
          intent: (seat, move) => hostIntent(seat, move),
          gone: seat => hostGone(seat),
          end: (text, inLobby) => roomEnded(text, inLobby),
          toast,
        },
      });
      return S.room;
    }

    el.hostBtn.addEventListener('click', async () => {
      const name = onlineName();
      if (!name) return;
      el.hostBtn.disabled = true;
      el.lobbyStatus.textContent = 'Verbinde …';
      const room = newRoom();
      try {
        await room.host(name);
      } catch (e) {
        el.lobbyStatus.textContent = 'Verbindung fehlgeschlagen. Prüfe dein Internet und versuche es nochmal.';
        el.hostBtn.disabled = false;
        return;
      }
      el.hostBtn.disabled = false;
      el.lobbyStart.hidden = true;
      el.lobbyWait.hidden = false;
      el.code.textContent = room.code;
      showLobbyList(room.nameList());
    });

    async function joinGame(code) {
      code = Online.cleanCode(code);
      const name = onlineName();
      if (!name) return;
      if (code.length !== 5) { el.lobbyStatus.textContent = 'Der Code hat 5 Zeichen.'; return; }
      el.joinBtn.disabled = true;
      el.lobbyStatus.textContent = 'Verbinde …';
      const room = newRoom();
      try {
        await room.join(code, name);
      } catch (e) {
        el.lobbyStatus.textContent = 'Verbindung fehlgeschlagen. Prüfe dein Internet und versuche es nochmal.';
        el.joinBtn.disabled = false;
        return;
      }
      el.joinBtn.disabled = false;
      el.lobbyStatus.textContent = 'Suche Spiel …';
    }

    el.joinBtn.addEventListener('click', () => joinGame(el.codeInput.value));
    el.codeInput.addEventListener('input', () => { el.codeInput.value = Online.cleanCode(el.codeInput.value); });
    el.codeInput.addEventListener('keydown', e => { if (e.key === 'Enter') joinGame(el.codeInput.value); });
    el.share.addEventListener('click', async () => {
      if (!S.room) return;
      const url = `${location.origin}${location.pathname}?spiel=${S.room.code}`;
      const text = `Spiel mit mir ${cfg.title}! Code: ${S.room.code}`;
      try {
        if (navigator.share) { await navigator.share({ title: cfg.title, text, url }); return; }
        await navigator.clipboard.writeText(`${text} ${url}`);
        toast('Link kopiert');
      } catch (e) { /* abgebrochen */ }
    });

    function showLobbyList(names) {
      const host = S.room && S.room.role === 'host';
      el.lobbyStart.hidden = true;
      el.lobbyWait.hidden = false;
      el.code.textContent = S.room ? S.room.code : '';
      el.list.innerHTML = '';
      names.forEach((name, k) => {
        const li = document.createElement('li');
        li.style.setProperty('--pc', COLORS[k]);
        li.textContent = name + (k === 0 ? ' (Gastgeber)' : '');
        el.list.appendChild(li);
      });
      const n = names.length;
      const ok = canStart(n);
      const max = Math.max(...cfg.counts);
      const fill = seatCount(n) - n;
      el.go.hidden = !host || cfg.counts.length === 1;
      el.go.disabled = !ok;
      if (host) {
        el.lobbyStatus.textContent = cfg.counts.length === 1
          ? `Warte auf Mitspieler … (${n} von ${max})`
          : !ok ? (cfg.fillAi ? 'Warte auf Mitspieler …' : `Möglich sind ${cfg.counts.join(', ')} Spieler. Warte auf weitere …`)
          : fill > 0 ? `${n} Spieler – beim Start ${fill === 1 ? 'kommt 1 Computer' : `kommen ${fill} Computer`} dazu. Du kannst starten oder auf weitere warten.`
          : `${n} Spieler – du kannst starten oder auf weitere warten.`;
        if (cfg.counts.length === 1 && n === max) hostStartGame();
      } else {
        el.lobbyStatus.textContent = 'Verbunden – warte, bis der Gastgeber startet …';
      }
    }

    // Online: Mit fillAi darf der Gastgeber mit 2 bis max Leuten starten, freie Plätze spielt der Computer
    const canStart = n => (cfg.fillAi ? n >= 2 && n <= Math.max(...cfg.counts) : cfg.counts.includes(n));
    const seatCount = n => (cfg.fillAi ? cfg.counts.find(c => c >= n) || n : n);
    const fillNames = (humans, seats) => Array.from({ length: seats - humans }, (_, i) => (seats - humans === 1 ? 'Computer' : `Computer ${i + 1}`));

    el.go.addEventListener('click', () => { if (S.room && canStart(S.room.roster.length)) hostStartGame(); });

    function hostStartGame() {
      const room = S.room;
      const names = room.nameList();
      const seats = seatCount(names.length);
      S.mode = 'online';
      S.players = names.map((name, k) => ({ name, kind: k === 0 ? 'human' : 'remote' }))
        .concat(fillNames(names.length, seats).map(name => ({ name, kind: 'ai', level: prefs.level })));
      S.me = 0;
      newGame();
      room.start(seat => (engine.mask && seat >= 0 ? engine.mask(S.state, seat) : S.state), { seats });
    }

    function hostIntent(seat, move) {
      if (S.phase !== 'play' || !S.state || S.state.turn !== seat || S.players[seat].kind !== 'remote') return false;
      return doMove(seat, move);
    }

    function hostGone(seat) {
      const p = S.players[seat];
      if (!p || p.kind !== 'remote') return;
      if (S.players.length === 2 || S.phase !== 'play') {
        S.room.abort(`${p.name} hat das Spiel verlassen.`);
        roomEnded(`${p.name} hat das Spiel verlassen.`, false);
        return;
      }
      // bei 3 und mehr Spielern übernimmt der Computer den Platz
      p.kind = 'ai';
      p.level = 'normal';
      p.name = `${p.name} (Computer)`;
      S.room.names[S.room.roster[seat]] = p.name;
      toast(`${p.name.replace(' (Computer)', '')} hat das Spiel verlassen – der Computer übernimmt.`, 4000);
      S.room.publish();
      render();
      if (S.state.turn === seat) scheduleAi();
    }

    function guestStart(info) {
      if (el.endDlg.open) el.endDlg.close();
      S.mode = 'online';
      S.gameId++;
      const seats = Math.min(8, Math.max(info.names.length, Number(info.extra && info.extra.seats) || 0));
      S.players = info.names.map((name, k) => ({ name, kind: k === info.seat ? 'human' : 'remote' }))
        .concat(fillNames(info.names.length, seats).map(name => ({ name, kind: 'remote' })));
      S.me = info.seat;
      S.state = null;
      S.vis = null;
      S.prevVis = null;
      S.phase = 'play';
      S.busy = false;
      if (view.reset) view.reset(S.players.length);
      render();
    }

    function guestState(snap, names) {
      names.forEach((name, k) => { if (S.players[k]) S.players[k].name = name; });
      S.prevVis = S.vis;
      S.state = snap;
      S.vis = visible(snap);
      S.busy = false;
      if (S.phase === 'over' && !engine.result(snap)) S.phase = 'play';
      render();
      const res = engine.result(snap);
      if (res && S.phase === 'play') finish(res);
    }

    function roomEnded(text, inLobby) {
      if (inLobby) {
        el.lobbyStatus.textContent = text;
        if (S.room) { S.room.close(); S.room = null; }
        el.lobbyStart.hidden = false;
        el.lobbyWait.hidden = true;
        return;
      }
      if (S.room) { S.room.close(); S.room = null; }
      if (S.phase === 'over') { toast(text, 3500); el.endAgain.hidden = true; return; }
      S.phase = 'over';
      render();
      el.statusText.textContent = text;
      openEnd('Spiel beendet', text, false, null);
      el.endAgain.hidden = true;
    }

    window.addEventListener('pagehide', () => { if (S.room) S.room.close(); });

    /* ---------- Start ---------- */
    if (cfg.turnBar === false) el.root.classList.add('no-turnbar');   // Spiel zeigt die Spieler selbst
    view.mount(el.stage, { move: humanMove, colors: COLORS, toast, reduced: REDUCED, nameOf });
    renderMenu();
    render();

    // Einladungslink: ?spiel=CODE
    const invite = Online.cleanCode(new URLSearchParams(location.search).get('spiel'));
    if (invite && modes.includes('online')) {
      history.replaceState(null, '', location.pathname);
      chooseMode('online');
      el.codeInput.value = invite;
      if (savedName()) joinGame(invite);
      else { el.lobbyStatus.textContent = 'Gib deinen Namen ein und tippe auf „Beitreten“.'; el.nameInput.focus(); }
    }

    return { state: () => S, toast };
  }

  return { start, COLORS, plural, wait, REDUCED, cleanName };
})();

'use strict';

/* ============================================================
   Gemeinsamer Online-Teil der Minigames
   Supabase-Echtzeitkanäle: nur „Broadcast“ (Nachrichten durchreichen) und
   „Presence“ (wer ist da). Keine Datenbank – es wird nichts gespeichert.

   Ablauf: Wer das Spiel erstellt („Gastgeber“), führt es. Die anderen schicken
   ihre Züge an den Gastgeber, der prüft sie und schickt allen den neuen Stand.
   Den aktuellen Stand wiederholt er regelmäßig, so heilen verlorene Nachrichten
   von selbst.
   ============================================================ */

const Online = (() => {
  const CFG = {
    // Öffentliche Projektdaten (für Browser-Apps vorgesehen, kein Geheimnis)
    url: 'https://hrbwjyosaebdmymbjwqb.supabase.co',
    key: 'sb_publishable_Xsp-zoluJ10qEMhVsCcguA_CAoxzP7x',
    lib: 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.45.4/dist/umd/supabase.js',
    integrity: 'sha384-0w2KAL2YHP6wKOkUDzkCDGgVvfmHnj02DHeQ6XcHOgTfFsGyonKOpShMH1x6nk9o',
  };

  const available = () => Boolean(CFG.url && CFG.key);

  // Spielcodes ohne leicht verwechselbare Zeichen (0/O, 1/I)
  const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const makeCode = () => Array.from(crypto.getRandomValues(new Uint8Array(5)), b => CODE_CHARS[b % CODE_CHARS.length]).join('');
  const cleanCode = text => (text || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 5);
  const cleanName = text => String(text || '').replace(/[\u0000-\u001f<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, 16);

  /* ---------- Verschlüsselung für verdeckte Infos (z. B. Handkarten) ----------
     Alle Nachrichten laufen über denselben Kanal und erreichen jeden Mitspieler.
     Damit niemand fremde Karten mitlesen kann, erzeugt jeder Browser ein Schlüsselpaar
     (ECDH P-256); der Gastgeber verschlüsselt den Stand je Platz mit AES-GCM.
     Der Gastgeber selbst kennt den ganzen Stand – er führt das Spiel. */
  const b64 = bytes => { let s = ''; for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]); return btoa(s); };
  const unb64 = str => Uint8Array.from(atob(str), ch => ch.charCodeAt(0));
  const Seal = {
    async pair() {
      if (!window.crypto || !crypto.subtle) throw new Error('Verschlüsselung nicht verfügbar (nur über HTTPS)');
      const kp = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, false, ['deriveKey']);
      return { kp, pub: b64(new Uint8Array(await crypto.subtle.exportKey('raw', kp.publicKey))) };
    },
    async shared(kp, pub) {
      const other = await crypto.subtle.importKey('raw', unb64(pub), { name: 'ECDH', namedCurve: 'P-256' }, false, []);
      return crypto.subtle.deriveKey({ name: 'ECDH', public: other }, kp.privateKey, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
    },
    // aad: Rahmendaten (Runde, Nummer, Platz), die mitgeprüft werden – gegen Wiedereinspielen
    async seal(key, obj, aad) {
      const iv = crypto.getRandomValues(new Uint8Array(12));
      const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: new TextEncoder().encode(aad) }, key, new TextEncoder().encode(JSON.stringify(obj))));
      const out = new Uint8Array(12 + ct.length);
      out.set(iv);
      out.set(ct, 12);
      return b64(out);
    },
    // Verbindungs-ID = Fingerabdruck des öffentlichen Schlüssels: niemand kann sich mit
    // fremdem Schlüssel als anderer Mitspieler ausgeben
    async idFor(pub) {
      const h = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(pub)));
      return b64(h.slice(0, 9)).replace(/[+/=]/g, 'x');
    },
    async open(key, str, aad) {
      const all = unb64(str);
      const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: all.slice(0, 12), additionalData: new TextEncoder().encode(aad) }, key, all.slice(12));
      return JSON.parse(new TextDecoder().decode(pt));
    },
  };

  let libPromise = null;
  function loadLib() {
    if (window.supabase && window.supabase.createClient) return Promise.resolve();
    if (!libPromise) {
      libPromise = new Promise((resolve, reject) => {
        const s = document.createElement('script');
        s.src = CFG.lib;
        s.integrity = CFG.integrity;
        s.crossOrigin = 'anonymous';
        s.onload = () => resolve();
        s.onerror = () => { libPromise = null; reject(new Error('Bibliothek konnte nicht geladen werden')); };
        document.head.appendChild(s);
      });
    }
    return libPromise;
  }

  /* ---------- Verbindung zu einem Kanal ---------- */
  class Link {
    constructor(channel, role, on, id) {
      this.name = channel;
      this.role = role;
      this.on = on;
      this.id = id || Math.random().toString(36).slice(2, 10);
      this.client = null;
      this.channel = null;
    }

    async open() {
      await loadLib();
      this.client = window.supabase.createClient(CFG.url, CFG.key, {
        auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
        realtime: { params: { eventsPerSecond: 20 } },
      });
      this.channel = this.client.channel(this.name, { config: { broadcast: { self: false }, presence: { key: this.id } } });
      this.channel.on('broadcast', { event: 'm' }, ({ payload }) => this.on.message(payload));
      this.channel.on('presence', { event: 'sync' }, () => this.on.peers(this.peers()));
      await new Promise((resolve, reject) => {
        let settled = false;
        // Fehlversuche bei wackligem Netz: die Bibliothek verbindet sich selbst neu – erst nach 20 s aufgeben
        const timer = setTimeout(() => { if (!settled) { settled = true; reject(new Error('Zeitüberschreitung')); } }, 20000);
        this.channel.subscribe(async status => {
          if (status === 'SUBSCRIBED') {
            await this.channel.track({ role: this.role });
            if (!settled) { settled = true; clearTimeout(timer); resolve(); } else this.on.status('ok');
          } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
            if (settled) this.on.status('error');
          }
        });
      });
    }

    peers() {
      if (!this.channel) return [];
      return Object.keys(this.channel.presenceState()).filter(k => k !== this.id);
    }

    send(msg) {
      if (this.channel) this.channel.send({ type: 'broadcast', event: 'm', payload: msg }).catch(() => {});
    }

    close() {
      if (!this.client || !this.channel) return;
      try {
        this.send({ t: 'bye', id: this.id });
        this.client.removeChannel(this.channel);
      } catch (e) { /* egal */ }
      this.channel = null;
    }
  }

  /* ---------- Spielraum: Lobby, Stand verteilen, Züge einsammeln ---------- */
  class Room {
    /**
     * @param {object} o  { game, protocol, max, on: { lobby, start, state, intent, gone, end, toast } }
     */
    constructor(o) {
      this.o = o;
      this.link = null;
      this.role = null;
      this.code = '';
      this.roster = [];      // Verbindungs-IDs in Platz-Reihenfolge (Gastgeber = 0)
      this.names = {};       // ID -> Name
      this.seat = -1;
      this.round = 0;
      this.n = 0;            // laufende Nummer des Spielstands
      this.k = 0;            // eigene Zugnummer (Gast)
      this.pending = null;   // Zug, auf dessen Bestätigung der Gast wartet
      this.lastK = {};       // Gastgeber: zuletzt bearbeitete Zugnummer je Platz
      this.snapFn = null;    // Gastgeber: liefert den Stand für einen Platz
      this.extra = null;
      this.timers = new Set();
      this.missing = {};
      this.lastHost = Date.now();
      this.closed = false;
      this.keys = {};        // Gastgeber: ID -> gemeinsamer Schlüssel (Promise)
      this.hostKeys = {};    // Gast: Gastgeber-Schlüssel -> gemeinsamer Schlüssel (Promise)
      this.me = null;        // eigenes Schlüsselpaar (nur bei verdeckten Infos)
    }

    get id() { return this.link ? this.link.id : null; }
    get started() { return this.round > 0; }
    nameList() { return this.roster.map(id => this.names[id]); }

    every(ms, fn) { const t = setInterval(fn, ms); this.timers.add(t); return t; }
    after(ms, fn) { const t = setTimeout(fn, ms); this.timers.add(t); return t; }

    async open(code, role) {
      this.code = code;
      this.role = role;
      let id;
      if (this.o.masked) {
        this.me = await Seal.pair();
        id = await Seal.idFor(this.me.pub);
      }
      this.link = new Link(`mg-${this.o.game}-${code}`, role, {
        message: m => this.onMessage(m),
        peers: p => this.onPeers(p),
        status: s => { if (s === 'error') this.o.on.toast('Verbindung unterbrochen – versuche neu zu verbinden …'); else if (s === 'ok') this.o.on.toast('Wieder verbunden.'); },
      }, id);
      await this.link.open();
    }

    async host(name) {
      await this.open(makeCode(), 'host');
      this.seat = 0;
      this.roster = [this.id];
      this.names = { [this.id]: name };
      this.sendLobby();
      return this.code;
    }

    async join(code, name) {
      await this.open(code, 'guest');
      this.myName = name;
      const pk = this.me ? this.me.pub : undefined;
      const hello = () => this.link.send({ t: 'hello', v: this.o.protocol, id: this.id, name, pk });
      hello();
      const t = this.every(2000, () => { if (!this.inLobby && !this.started) hello(); else clearInterval(t); });
      this.after(9000, () => {
        if (!this.inLobby && !this.started && !this.closed) this.o.on.end('Kein offenes Spiel mit diesem Code gefunden.', true);
      });
    }

    sendLobby() {
      this.link.send({ t: 'lobby', roster: this.roster, names: this.nameList(), max: this.o.max });
      this.o.on.lobby(this.nameList());
    }

    // Gastgeber: Mitspieler aufnehmen (gleiche Namen bekommen eine Nummer)
    addPlayer(id, raw) {
      if (this.roster.includes(id)) { this.sendLobby(); return; }
      if (this.started || this.roster.length >= this.o.max) { this.link.send({ t: 'full', id }); return; }
      let name = cleanName(raw) || `Spieler ${this.roster.length + 1}`;
      const taken = new Set(Object.values(this.names));
      for (let k = 2; taken.has(name); k++) name = `${(cleanName(raw) || 'Spieler').slice(0, 13)} ${k}`;
      this.names[id] = name;
      this.roster.push(id);
      this.sendLobby();
    }

    // Gastgeber: Runde starten (auch Revanche); snapFn(seat) liefert den Stand für einen Platz
    start(snapFn, extra) {
      this.round++;
      this.lastK = {};
      this.snapFn = snapFn;
      this.extra = extra || null;
      if (!this.beat) this.beat = this.every(4000, () => this.publish(false));   // verlorene Nachrichten heilen
      this.publish(true);
    }

    // Gastgeber: aktuellen Stand an alle schicken
    publish(bump = true) {
      if (!this.snapFn || this.role !== 'host') return;
      if (bump) this.n++;
      const acks = {};
      Object.entries(this.lastK).forEach(([s, k]) => { acks[s] = k; });
      const base = { t: 'state', round: this.round, n: this.n, roster: this.roster, names: this.nameList(), extra: this.extra, acks };
      if (this.o.masked) {
        // je Platz eigener, verschlüsselter Stand
        base.hpk = this.me.pub;
        this.roster.forEach((id, seat) => {
          if (seat === 0 || !this.keys[id]) return;
          const snap = this.snapFn(seat);
          this.keys[id].then(key => Seal.seal(key, snap, `s:${base.round}:${base.n}:${seat}`)).then(enc => {
            if (!this.closed) this.link.send(Object.assign({}, base, { to: seat, enc }));
          }).catch(() => {});
        });
      } else {
        this.link.send(Object.assign({}, base, { to: -1, snap: this.snapFn(-1) }));
      }
    }

    // Gast: Zug an den Gastgeber schicken, bis er bestätigt ist
    intent(move) {
      this.k++;
      const msg = { t: 'intent', round: this.round, seat: this.seat, k: this.k };
      this.pending = { k: this.k };
      const go = () => {
        this.link.send(msg);
        const t = this.every(2500, () => {
          if (!this.pending || this.pending.k !== msg.k || this.closed) { clearInterval(t); return; }
          this.link.send(msg);
        });
      };
      if (!this.o.masked) { msg.move = move; go(); return; }
      // verdeckte Spiele: Zug verschlüsselt – beweist dem Gastgeber, dass er wirklich von diesem Platz kommt
      const key = this.hostPk && this.hostKeys[this.hostPk];
      if (!key) return;
      key.then(k => Seal.seal(k, move, `i:${msg.round}:${msg.seat}:${msg.k}`)).then(enc => { msg.enc = enc; go(); }).catch(() => {});
    }

    onMessage(m) {
      if (!m || !m.t || this.closed) return;
      if (this.role === 'host') {
        if (m.t === 'hello') {
          if (m.v !== this.o.protocol || (this.o.masked && typeof m.pk !== 'string')) { this.link.send({ t: 'version', id: m.id }); return; }
          const welcome = () => {
            this.addPlayer(m.id, m.name);
            if (this.started && this.roster.includes(m.id)) this.publish(false);
          };
          if (!this.o.masked) { welcome(); return; }
          Seal.idFor(m.pk).then(id => {
            if (id !== m.id || this.closed) return;          // Schlüssel passt nicht zur ID
            if (!this.keys[m.id]) this.keys[m.id] = Seal.shared(this.me.kp, m.pk);
            welcome();
          }).catch(() => {});
        } else if (m.t === 'intent') {
          if (m.round !== this.round) return;
          if (!this.o.masked) { this.onIntent(m, m.move); return; }
          const key = this.keys[this.roster[m.seat]];
          if (!key || typeof m.enc !== 'string') return;
          key.then(k => Seal.open(k, m.enc, `i:${m.round}:${m.seat}:${m.k}`))
            .then(move => { if (!this.closed && m.round === this.round) this.onIntent(m, move); })
            .catch(() => {});                     // falscher Schlüssel: nicht von diesem Platz
        } else if (m.t === 'bye') {
          const seat = this.roster.indexOf(m.id);
          if (seat > 0) this.lose(seat);
        }
        return;
      }
      // Gast
      if (m.t === 'lobby' && m.roster.includes(this.id) && !this.started) {
        this.inLobby = true;
        this.o.on.lobby(m.names.map(cleanName));
      } else if (m.t === 'full' && m.id === this.id && !this.started) {
        this.o.on.end('Dieses Spiel ist schon voll oder hat schon begonnen.', true);
      } else if (m.t === 'version' && m.id === this.id) {
        this.o.on.end('Unterschiedliche Spielversionen – bitte alle die Seite neu laden.', true);
      } else if (m.t === 'state') {
        const seat = m.roster.indexOf(this.id);
        if (m.to !== -1 && m.to !== seat) return;            // für einen anderen Platz bestimmt
        if (m.enc) { this.unseal(m, seat); return; }
        if (this.o.masked) return;                           // unverschlüsselt hier nicht erwartet
        this.onState(m, seat);
      } else if (m.t === 'abort') {
        this.o.on.end(m.text || 'Das Spiel wurde beendet.', false);
      } else if (m.t === 'bye' && this.roster[0] === m.id) {
        this.o.on.end('Der Gastgeber hat das Spiel verlassen.', false);
      }
    }

    async unseal(m, seat) {
      if (!this.me || typeof m.hpk !== 'string') return;
      if (!this.hostKeys[m.hpk]) this.hostKeys[m.hpk] = Seal.shared(this.me.kp, m.hpk);
      try { m.snap = await Seal.open(await this.hostKeys[m.hpk], m.enc, `s:${m.round}:${m.n}:${m.to}`); } catch (e) { return; }
      this.hostPk = m.hpk;
      if (!this.closed) this.onState(m, seat);
    }

    // Gastgeber: Zug eines Gasts bearbeiten
    onIntent(m, move) {
      if ((this.lastK[m.seat] || 0) >= m.k) { this.publish(false); return; }   // schon bearbeitet: Bestätigung fehlte
      this.lastK[m.seat] = m.k;
      const handled = this.o.on.intent(m.seat, move);
      if (!handled) this.publish(true);       // ungültig: trotzdem bestätigen, damit der Gast aktuell ist
    }

    // Gast: neuen Stand übernehmen (neue Runde = Start, sonst nur neuere Stände)
    onState(m, seat) {
      this.lastHost = Date.now();
      if (m.round > this.round) {
        if (seat < 0) { this.o.on.end('Du bist nicht (mehr) in diesem Spiel.', false); return; }
        this.round = m.round;
        this.n = 0;
        this.roster = m.roster;
        this.seat = seat;
        this.o.on.start({ seat, names: m.names.map(cleanName), extra: m.extra });
      }
      if (m.round !== this.round || m.n <= this.n) return;
      this.n = m.n;
      if (this.pending && (m.acks[this.seat] || 0) >= this.pending.k) this.pending = null;
      this.o.on.state(m.snap, m.names.map(cleanName));
    }

    onPeers(peers) {
      const present = new Set(peers);
      if (this.role === 'host') {
        if (!this.started) {
          const before = this.roster.length;
          this.roster = this.roster.filter((id, k) => k === 0 || present.has(id));
          if (before !== this.roster.length) this.sendLobby();
          return;
        }
        // im Spiel: kurz warten (Standby, Funkloch), dann als verlassen werten
        this.roster.forEach((id, seat) => {
          if (seat === 0) return;
          if (!present.has(id) && !this.missing[seat] && !this.gone?.[seat]) {
            this.missing[seat] = this.after(25000, () => this.lose(seat));
          } else if (present.has(id) && this.missing[seat]) {
            clearTimeout(this.missing[seat]);
            delete this.missing[seat];
          }
        });
      } else if (this.started && this.roster[0] && !present.has(this.roster[0])) {
        if (!this.hostTimer) this.hostTimer = this.after(25000, () => {
          if (Date.now() - this.lastHost > 20000) this.o.on.end('Der Gastgeber ist nicht mehr verbunden.', false);
          this.hostTimer = null;
        });
      }
    }

    lose(seat) {
      this.gone = this.gone || {};
      if (this.gone[seat]) return;
      this.gone[seat] = true;
      if (this.started) this.o.on.gone(seat);
      else { this.roster.splice(seat, 1); this.sendLobby(); }
    }

    abort(text) { if (this.link) this.link.send({ t: 'abort', text }); }

    close() {
      this.closed = true;
      this.timers.forEach(t => { clearInterval(t); clearTimeout(t); });
      this.timers.clear();
      if (this.link) this.link.close();
    }
  }

  return { available, makeCode, cleanCode, cleanName, Room };
})();

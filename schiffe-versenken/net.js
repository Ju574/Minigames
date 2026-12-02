'use strict';

/* ============================================================
   Online-Verbindung über Supabase-Echtzeitkanäle
   Nur „Broadcast“ (Nachrichten durchreichen) und „Presence“ (wer ist da).
   Keine Datenbank, keine Tabellen – es wird nichts gespeichert.
   ============================================================ */

const ONLINE = {
  // Öffentliche Projektdaten (für Browser-Apps vorgesehen, kein Geheimnis).
  // Leer = Online-Modus ist ausgeschaltet.
  url: 'https://hrbwjyosaebdmymbjwqb.supabase.co',
  key: 'sb_publishable_Xsp-zoluJ10qEMhVsCcguA_CAoxzP7x',
  lib: 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.45.4/dist/umd/supabase.js',
  integrity: 'sha384-0w2KAL2YHP6wKOkUDzkCDGgVvfmHnj02DHeQ6XcHOgTfFsGyonKOpShMH1x6nk9o',
  protocol: 3,
};

const onlineAvailable = () => Boolean(ONLINE.url && ONLINE.key);

// Spielcodes ohne leicht verwechselbare Zeichen (0/O, 1/I)
const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
function makeCode() {
  return Array.from(crypto.getRandomValues(new Uint8Array(5)), b => CODE_CHARS[b % CODE_CHARS.length]).join('');
}
const cleanCode = text => (text || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 5);

let libPromise = null;
function loadSupabaseLib() {
  if (window.supabase && window.supabase.createClient) return Promise.resolve();
  if (!libPromise) {
    libPromise = new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = ONLINE.lib;
      s.integrity = ONLINE.integrity;
      s.crossOrigin = 'anonymous';
      s.onload = () => resolve();
      s.onerror = () => { libPromise = null; reject(new Error('Bibliothek konnte nicht geladen werden')); };
      document.head.appendChild(s);
    });
  }
  return libPromise;
}

class OnlineLink {
  /**
   * @param {string} code  Spielcode
   * @param {'host'|'guest'} role
   * @param {{message:Function, peers:Function, status:Function}} on
   */
  constructor(code, role, on) {
    this.code = code;
    this.role = role;
    this.on = on;
    this.id = Math.random().toString(36).slice(2, 10);
    this.client = null;
    this.channel = null;
  }

  async open() {
    await loadSupabaseLib();
    this.client = window.supabase.createClient(ONLINE.url, ONLINE.key, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
      realtime: { params: { eventsPerSecond: 20 } },
    });
    this.channel = this.client.channel('sv-' + this.code, {
      config: { broadcast: { self: false }, presence: { key: this.id } },
    });
    this.channel.on('broadcast', { event: 'm' }, ({ payload }) => this.on.message(payload));
    this.channel.on('presence', { event: 'sync' }, () => this.on.peers(this.peers()));

    await new Promise((resolve, reject) => {
      let settled = false;
      // Fehlversuche sind bei wackligem Netz normal – die Bibliothek verbindet sich selbst neu.
      // Erst wenn es nach 20 Sekunden immer noch nicht klappt, aufgeben.
      const timer = setTimeout(() => { if (!settled) { settled = true; reject(new Error('Zeitüberschreitung')); } }, 20000);
      this.channel.subscribe(async status => {
        if (status === 'SUBSCRIBED') {
          await this.channel.track({ role: this.role });
          if (!settled) { settled = true; clearTimeout(timer); resolve(); }
          else this.on.status('ok');
        } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
          if (settled) this.on.status('error');
        } else if (status === 'CLOSED') {
          this.on.status('closed');
        }
      });
    });
  }

  // Andere Teilnehmer im Kanal (ohne mich)
  peers() {
    if (!this.channel) return [];
    return Object.entries(this.channel.presenceState())
      .filter(([key]) => key !== this.id)
      .map(([key, metas]) => ({ id: key, role: metas && metas[0] ? metas[0].role : null }));
  }

  send(msg) {
    if (!this.channel) return;
    this.channel.send({ type: 'broadcast', event: 'm', payload: msg }).catch(() => {});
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

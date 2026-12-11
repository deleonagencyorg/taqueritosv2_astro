// RICOPOP — leaderboard (CodeCanyon edition). Replaces the original online ranking.
// Ranking score = sum of the best score of every level (same rule as always).
//   ranking.enabled = false (default) -> private board kept in this browser ("your best"), nothing is sent anywhere.
//   ranking.hide = true               -> no leaderboard button at all.
//   ranking.enabled = true            -> online board kept by api/ranking.php on YOUR server (PHP 7.4+).
//                                        If the PHP file does not answer, the game quietly uses the private board.
// Edit ricopop.config.js — no rebuild needed. / Edite ricopop.config.js — não precisa recompilar.

const LS_PID = 'ricopop.rank.pid';
const LS_NAME = 'ricopop.rank.name';
const LS_HALL = 'ricopop.rank.local.v1';
const memory = {};

function lsGet(key) {
  try { return window.localStorage.getItem(key); } catch { return memory[key] ?? null; }
}
function lsSet(key, value) {
  try { window.localStorage.setItem(key, value); } catch { memory[key] = value; }
}

// AbortSignal.timeout() does not exist in older browsers (Safari < 16): same thing by hand
function timeoutSignal(ms) {
  if (typeof AbortController === 'undefined') return undefined;
  const c = new AbortController();
  setTimeout(() => c.abort(), ms);
  return c.signal;
}

const cfg = () => (typeof window !== 'undefined' && window.RICOPOP_CONFIG?.ranking) || {};
export const rankingEnabled = () => cfg().enabled === true;
const apiUrl = () => (cfg().url === undefined ? './api/ranking.php' : cfg().url);

function playerId() {
  let id = lsGet(LS_PID);
  if (!id || !/^[A-Za-z0-9_-]{16,64}$/.test(id)) {
    const bytes = new Uint8Array(18);
    if (window.crypto?.getRandomValues) window.crypto.getRandomValues(bytes);
    else bytes.forEach((_, i) => { bytes[i] = Math.floor(Math.random() * 256); });
    id = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
    lsSet(LS_PID, id);
  }
  return id;
}

// ---- period keys (local board; the PHP file does the same on the server) ----
const pad = (n) => String(n).padStart(2, '0');
function periodInfo(period, now = new Date()) {
  const d = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  if (period === 'day') return { key: `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`, ends: new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1).getTime() };
  if (period === 'week') {
    const start = new Date(d.getFullYear(), d.getMonth(), d.getDate() - ((d.getDay() + 6) % 7));
    return { key: `${start.getFullYear()}-${pad(start.getMonth() + 1)}-${pad(start.getDate())}`, ends: new Date(start.getFullYear(), start.getMonth(), start.getDate() + 7).getTime() };
  }
  if (period === 'month') return { key: `${d.getFullYear()}-${pad(d.getMonth() + 1)}`, ends: new Date(d.getFullYear(), d.getMonth() + 1, 1).getTime() };
  return { key: 'all', ends: null };
}

// ---- private board (one row: this player) ----
function readHall() {
  try {
    const h = JSON.parse(lsGet(LS_HALL) || 'null');
    if (h && typeof h === 'object') return h;
  } catch { /* corrupted: start again */ }
  return { all: 0, b: {} };
}
function localScore(period) {
  const h = readHall();
  if (period === 'all') return h.all || 0;
  const b = h.b?.[period];
  return b && b[0] === periodInfo(period).key ? b[1] : 0;
}
function localSubmit(total) {
  const h = readHall();
  h.all = Math.max(h.all || 0, total);
  h.b = h.b || {};
  for (const p of ['day', 'week', 'month']) {
    const { key } = periodInfo(p);
    const cur = h.b[p];
    h.b[p] = !cur || cur[0] !== key ? [key, total] : [key, Math.max(cur[1], total)];
  }
  lsSet(LS_HALL, JSON.stringify(h));
}

// "Only on this device" note shown on the ranking screen when the online board is off.
const NOTE = {
  en: 'Online leaderboard is off: this board only shows your own best on this device.',
  pt: 'O ranking online está desligado: aqui aparece só o seu melhor neste aparelho.',
  es: 'El ranking en línea está desactivado: aquí solo ves tu mejor marca en este dispositivo.',
};
function setLocalNote(on) {
  const el = document.querySelector('#scr-rank .rank-note');
  if (!el) return;
  if (!el.dataset.orig) el.dataset.orig = el.textContent;
  const lang = (document.documentElement.lang || 'en').slice(0, 2);
  el.textContent = on ? `${NOTE[lang] || NOTE.en}` : el.dataset.orig;
}

export function createRanking() {
  // ranking.hide = true: no leaderboard button at all (and no champion/ranking screen)
  if (typeof window !== 'undefined' && cfg().hide === true) {
    const off = () => Promise.reject(Object.assign(new Error('off'), { reason: 'off' }));
    return { available: false, startRun: async () => null, endRun() {}, hasRun: () => false, submit: off, top: off, getName: () => '', setName() {}, saveName: async () => null };
  }
  let run = null;
  let mode = null; // 'php' | 'local', decided once by asking the PHP file
  let probing = null;

  const probe = () => {
    if (mode) return Promise.resolve(mode);
    if (!rankingEnabled() || !apiUrl()) return Promise.resolve((mode = 'local'));
    probing ||= fetch(apiUrl(), { cache: 'no-store', signal: timeoutSignal(5000) })
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => (mode = j && j.ok === true && j.ranking === 'ricopop' ? 'php' : 'local'))
      .catch(() => (mode = 'local'));
    return probing;
  };
  // check right away so the first screen already knows
  if (typeof window !== 'undefined') probe();

  const post = async (body) => {
    const res = await fetch(apiUrl(), {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ pid: playerId(), ...body }),
      signal: timeoutSignal(6000),
    });
    let j = null;
    try { j = await res.json(); } catch { /* not JSON */ }
    if (!res.ok || !j || j.ok !== true) throw Object.assign(new Error((j && j.error) || 'http'), { reason: (j && j.error) || 'network' });
    return j;
  };

  return {
    available: true,
    startRun: async () => { run = { at: Date.now() }; return null; },
    endRun() { run = null; },
    hasRun: () => !!run,
    getName: () => lsGet(LS_NAME) || '',
    setName: (n) => lsSet(LS_NAME, String(n || '').slice(0, 12)),

    // New nickname; in online mode it also changes the scores the player already has. null = could not (kept for the next send).
    async saveName(n) {
      const name = String(n || '').slice(0, 12);
      lsSet(LS_NAME, name);
      if ((await probe()) !== 'php') return name;
      try { const j = await post({ action: 'name', name }); lsSet(LS_NAME, j.name); return j.name; } catch { return null; }
    },

    // Rejects with { reason } when it did not work ('network' = no connection; anything else = the server said no).
    async submit({ total }) {
      const score = Math.max(0, Math.round(Number(total) || 0));
      if ((await probe()) !== 'php') {
        localSubmit(score);
        const rank = () => ({ rank: 1, score });
        return { name: this.getName(), score, day: rank(), week: rank(), month: rank(), all: rank() };
      }
      try {
        const j = await post({ action: 'submit', name: this.getName(), total: score });
        if (j.name) lsSet(LS_NAME, j.name);
        const none = { rank: 0, score };
        return { name: j.name, score: j.score, day: j.day || none, week: j.week || none, month: j.month || none, all: j.all || none };
      } catch (e) {
        throw Object.assign(new Error(e.reason || 'network'), { reason: e.reason && e.reason !== 'http' ? e.reason : 'network' });
      }
    },

    async top(period = 'day', limit = 50) {
      if ((await probe()) !== 'php') {
        setLocalNote(true);
        const score = localScore(period);
        const name = this.getName() || 'You';
        return { entries: score > 0 ? [{ rank: 1, name, score, me: true }] : [], me: score > 0 ? { rank: 1, score } : null, resetsAt: periodInfo(period).ends };
      }
      setLocalNote(false);
      try {
        const res = await fetch(`${apiUrl()}?period=${encodeURIComponent(period)}&limit=${limit}&pid=${playerId()}`, { cache: 'no-store', signal: timeoutSignal(6000) });
        const j = res.ok ? await res.json() : null;
        if (!j || j.ok !== true) throw new Error('network');
        return j;
      } catch {
        throw Object.assign(new Error('network'), { reason: 'network' });
      }
    },
  };
}

// Nickname: up to 12 characters, letters, numbers, space, _ and -.
export function cleanNickname(raw) {
  return String(raw || '').normalize('NFC').replace(/[^\p{L}\p{N} _-]/gu, '').replace(/\s+/g, ' ').trim().slice(0, 12);
}

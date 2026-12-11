// Audio: efeitos (ElevenLabs, em assets/sfx), notas musicais afinadas a partir do "tink" de cristal,
// falas do locutor por idioma e trilha (as musicas do Suno em assets/music, com crossfade).
// O primeiro toque (tela "toque para comecar") cria o AudioContext e abencoa os elementos de musica (iOS).

const PENTA = [-5, -3, 0, 2, 4, 7, 9, 12, 14, 16, 19, 21];

// volume base por efeito (os arquivos vem normalizados no pico; isto acerta o volume percebido)
const GAIN = {
  launch: 0.32, hit_glass: 0.42, hit_heavy: 0.5, break_glass: 0.55, break_heavy: 0.62, core_boom: 0.8,
  pulse_charge: 0.55, pulse_hit: 0.8, wall_tick: 0.16, ball_return: 0.26, descend: 0.45, danger: 0.42,
  win: 0.62, lose: 0.55, star: 0.55, unlock: 0.6, ui_click: 0.38, ui_back: 0.32, whoosh: 0.35, combo: 0.45, tap_start: 0.65,
};
// quantas copias do mesmo efeito podem tocar juntas
const POLY = { hit_glass: 6, hit_heavy: 3, break_glass: 4, break_heavy: 3, core_boom: 3, launch: 3, wall_tick: 2, ball_return: 3 };

// Trilha: uma faixa para os menus (titulo, fases, visuais, ranking e resultado) e as de jogo intercaladas a cada fase.
// Para trocar ou somar faixas: tools/loop-music.py prepara o loop, gen-audio.mjs music nivela, e o id entra aqui.
export const MUSIC = {
  menu: ['bouncy-arcade-groove'],
  game: ['neon-puzzle', 'neon-chain-reaction'],
  finale: ['neon-chain-reaction'],
};
// Tom de cada faixa, em semitons a partir de do: as notas dos impactos (pentatonica maior do "tink", que soa em do)
// sobem ou descem para tocar junto com a musica. Tom menor usa a pentatonica do relativo maior.
export const MUSIC_KEY = {
  'bouncy-arcade-groove': 0, // la menor (do maior)
  'neon-puzzle': -1, // si maior
  'neon-chain-reaction': -5, // mi menor (sol maior)
};

export class Sound {
  constructor(base = './assets/') {
    this.base = base;
    this.ctx = null;
    this.vol = { music: 0.55, sfx: 0.85, voice: 0.9 };
    this.buffers = {};
    this.voices = {};
    this.lang = 'en';
    this.playing = {};
    this.lastAt = {};
    this.muted = false;
    this.musicKind = null;
    this.musicLevel = 1;
    this.tracks = [];
    this.trackIdx = {};
    this.voiceSrc = null;
    this.voicePri = 0;
    this.voiceBusy = 0;
    this.manifest = null;
  }

  async loadManifest() {
    try {
      const r = await fetch(`${this.base}audio-manifest.json`);
      this.manifest = await r.json();
    } catch {
      this.manifest = { sfx: {}, voice: {}, music: [] };
    }
  }

  get ready() {
    return !!this.ctx && this.ctx.state === 'running';
  }

  /** Chamado dentro de um gesto do usuario. */
  unlock() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      const ctx = new AC({ latencyHint: 'interactive' });
      this.ctx = ctx;
      this.master = ctx.createGain();
      this.master.gain.value = this.muted ? 0 : 1;
      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -12;
      comp.knee.value = 8;
      comp.ratio.value = 4;
      comp.attack.value = 0.003;
      comp.release.value = 0.15;
      this.master.connect(comp).connect(ctx.destination);
      this.sfx = ctx.createGain();
      this.sfx.gain.value = this.vol.sfx;
      this.sfx.connect(this.master);
      this.voiceBus = ctx.createGain();
      this.voiceBus.gain.value = this.vol.voice;
      this.voiceBus.connect(this.master);
      this.musicDuck = ctx.createGain();
      this.musicUser = ctx.createGain();
      this.musicUser.gain.value = this.vol.music * 0.7;
      this.musicFilter = ctx.createBiquadFilter();
      this.musicFilter.type = 'lowpass';
      this.musicFilter.frequency.value = 20000;
      this.musicDuck.connect(this.musicUser).connect(this.musicFilter).connect(this.master);
      // buffer de silencio: destrava o iOS
      const b = ctx.createBuffer(1, 1, 22050);
      const src = ctx.createBufferSource();
      src.buffer = b;
      src.connect(ctx.destination);
      src.start(0);
      this.makeTracks();
      this.loadSfx();
      this.loadVoices(this.lang);
    }
    if (this.ctx.state === 'suspended' && !this.muted && !document.hidden) this.ctx.resume().catch(() => {});
    // abencoa os dois elementos de musica dentro do gesto (Safari so deixa tocar depois o que tocou num gesto)
    for (const t of this.tracks) {
      if (!t.blessed) {
        t.blessed = true;
        const p = t.el.play();
        if (p && p.then) p.then(() => { if (!t.active) t.el.pause(); }).catch(() => {});
      }
    }
    if (this.musicKind && !this.muted) this.resumeMusic();
  }

  makeTracks() {
    for (let i = 0; i < 2; i++) {
      const el = new Audio();
      el.preload = 'auto';
      el.crossOrigin = 'anonymous';
      el.setAttribute('playsinline', '');
      el.loop = false;
      el.src = this.trackUrl(i === 0 ? MUSIC.menu[0] : MUSIC.game[0]);
      const g = this.ctx.createGain();
      g.gain.value = 0;
      try {
        this.ctx.createMediaElementSource(el).connect(g);
      } catch { /* sem roteamento: toca direto */ }
      g.connect(this.musicDuck);
      const t = { el, g, id: null, active: false, blessed: false };
      el.addEventListener('ended', () => {
        if (t.active && !t.handoff) this.nextTrack();
      });
      this.tracks.push(t);
    }
    // a emenda acontece um pouco antes do fim: as faixas sao loops "assados" (o comeco continua o fim)
    setInterval(() => this.pollMusic(), 40);
  }

  pollMusic() {
    const cur = this.tracks.find((x) => x.active);
    if (!cur || cur.handoff || cur.el.paused) return;
    const d = cur.el.duration;
    if (!(d > 4)) return;
    const kind = this.musicKind || 'menu';
    const list = MUSIC[kind] || MUSIC.menu;
    const nextId = list[((this.trackIdx[kind] ?? 0) + 1) % list.length];
    const same = nextId === cur.id;
    const lead = same ? 0.05 : 1.6;
    if (d - cur.el.currentTime <= lead) {
      cur.handoff = true;
      this.trackIdx[kind] = ((this.trackIdx[kind] ?? 0) + 1) % list.length;
      this.crossfade(nextId, true, same ? 0.06 : 1.6);
    }
  }

  trackUrl(id) {
    const m = this.manifest?.music?.find((x) => x.id === id);
    return `${this.base}${m ? m.file : `music/${id}.mp3`}`;
  }

  /** Baixa os efeitos e as falas antes do toque (a decodificacao fica para depois, quando o audio for liberado). */
  async prefetch(onProgress) {
    const files = [
      ...Object.values(this.manifest?.sfx || {}).map((x) => x.file),
      ...Object.values(this.manifest?.voice?.[this.vlang] || {}).map((x) => x.file),
    ];
    this.raw ||= new Map();
    let done = 0;
    await Promise.all(files.map(async (f) => {
      try {
        const r = await fetch(this.base + f);
        if (r.ok) this.raw.set(this.base + f, await r.arrayBuffer());
      } catch { /* baixa de novo na hora de tocar */ }
      onProgress?.(++done, files.length);
    }));
  }

  async fetchBuf(url) {
    let ab = this.raw?.get(url);
    if (ab) this.raw.delete(url);
    else {
      const r = await fetch(url);
      if (!r.ok) throw new Error(url);
      ab = await r.arrayBuffer();
    }
    return await new Promise((res, rej) => this.ctx.decodeAudioData(ab, res, rej));
  }

  async loadSfx() {
    const list = Object.entries(this.manifest?.sfx || {});
    await Promise.all(list.map(async ([name, info]) => {
      try { this.buffers[name] = await this.fetchBuf(this.base + info.file); } catch { /* sem o arquivo: cai no sintetizado */ }
    }));
  }

  /** Idioma da fala: so en, pt e es tem locutor gravado; os outros idiomas usam a voz em ingles. */
  get vlang() {
    return this.manifest?.voice?.[this.lang] ? this.lang : 'en';
  }

  async loadVoices(lang) {
    if (!this.ctx) return;
    lang = this.manifest?.voice?.[lang] ? lang : 'en';
    if (this.voices[lang]) return;
    this.voices[lang] = {};
    const list = Object.entries(this.manifest?.voice?.[lang] || {});
    await Promise.all(list.map(async ([id, info]) => {
      try { this.voices[lang][id] = await this.fetchBuf(this.base + info.file); } catch { /* ignorado */ }
    }));
  }

  setLang(lang) {
    this.lang = lang;
    if (this.ctx) this.loadVoices(lang);
  }

  setVolume(kind, v) {
    this.vol[kind] = Math.max(0, Math.min(1, v));
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    if (kind === 'sfx') this.sfx.gain.setTargetAtTime(this.vol.sfx, t, 0.03);
    if (kind === 'voice') this.voiceBus.gain.setTargetAtTime(this.vol.voice, t, 0.03);
    if (kind === 'music') {
      this.musicUser.gain.setTargetAtTime(this.vol.music * 0.7, t, 0.05);
      if (this.vol.music > 0 && this.musicKind) this.resumeMusic();
    }
  }

  // ---------- efeitos ----------

  play(name, { rate = 1, vol = 1, when = 0, pan = 0 } = {}) {
    if (!this.ctx || this.muted) return null;
    const buf = this.buffers[name];
    if (!buf) return this.fallback(name, { rate, vol, when });
    const ctx = this.ctx;
    const poly = POLY[name] || 4;
    const list = (this.playing[name] ||= []);
    while (list.length >= poly) {
      const old = list.shift();
      try { old.g.gain.setTargetAtTime(0, ctx.currentTime, 0.01); old.src.stop(ctx.currentTime + 0.05); } catch { /* ja parou */ }
    }
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.playbackRate.value = rate;
    const g = ctx.createGain();
    g.gain.value = (GAIN[name] ?? 0.5) * vol;
    let node = src.connect(g);
    if (pan && ctx.createStereoPanner) {
      const p = ctx.createStereoPanner();
      p.pan.value = Math.max(-1, Math.min(1, pan));
      node = node.connect(p);
    }
    node.connect(this.sfx);
    const item = { src, g };
    list.push(item);
    src.onended = () => {
      const i = list.indexOf(item);
      if (i >= 0) list.splice(i, 1);
    };
    src.start(ctx.currentTime + when);
    return item;
  }

  /** Limita a frequencia de um efeito (ex.: muitos quiques no mesmo quadro). */
  throttle(name, ms) {
    const now = performance.now();
    if (now - (this.lastAt[name] || 0) < ms) return false;
    this.lastAt[name] = now;
    return true;
  }

  /** Nota musical da sequencia de impactos (k = indice do impacto na rajada). */
  hitNote(k, type = 'common', pan = 0) {
    if (!this.throttle('hitnote', 22)) return;
    const idx = k < PENTA.length ? k : PENTA.length - 3 + (k % 3);
    const semi = PENTA[idx] + (this.keyShift || 0);
    const rate = Math.pow(2, semi / 12);
    if (type === 'reinforced') {
      this.play('hit_heavy', { rate: 0.95 + Math.random() * 0.1, vol: 0.9, pan });
      this.play('hit_glass', { rate: rate * 0.5, vol: 0.45, pan });
    } else if (type === 'core') {
      this.play('hit_glass', { rate: rate * 1.5, vol: 0.85, pan });
      this.tone(160, 0.12, { type: 'triangle', vol: 0.12, end: 90 });
    } else {
      this.play('hit_glass', { rate, vol: 0.9, pan });
    }
  }

  launch(i) {
    this.play('launch', { rate: 1 + i * 0.018 + (Math.random() - 0.5) * 0.03, vol: 0.9 - i * 0.03 });
  }

  breakSound(type, combo, pan = 0, when = 0) {
    const rate = 1 + Math.min(combo, 14) * 0.022 + (Math.random() - 0.5) * 0.04;
    if (type === 'reinforced') this.play('break_heavy', { rate: rate * 0.95, pan, when });
    else this.play('break_glass', { rate, pan, when });
    if (combo >= 2) this.tone(330 * Math.pow(2, Math.min(combo, 16) / 12), 0.12, { type: 'sine', vol: 0.05, when });
  }

  boom(depth = 0, when = 0) {
    this.play('core_boom', { rate: 1 - Math.min(depth, 4) * 0.03 + (Math.random() - 0.5) * 0.05, vol: 1 - Math.min(depth, 4) * 0.08, when });
    this.duck(0.55, 0.4);
  }

  ballReturn(n) {
    if (!this.throttle('ret', 28)) return;
    this.play('ball_return', { rate: 0.9 + Math.min(n, 10) * 0.045, vol: 0.9 });
  }

  /** Resolucao de tres notas da vitoria (mi, sol, do). */
  winChord() {
    if (!this.ctx) return;
    const notes = [659.25, 783.99, 1046.5];
    notes.forEach((f, i) => {
      this.tone(f, 0.5 + i * 0.15, { type: 'triangle', vol: 0.12, when: i * 0.11 });
      this.tone(f * 2, 0.3, { type: 'sine', vol: 0.05, when: i * 0.11 });
    });
  }

  // sintetizado: reserva se um arquivo nao carregar
  fallback(name, { rate = 1, vol = 1, when = 0 }) {
    const f = {
      hit_glass: () => this.tone(1320 * rate, 0.18, { type: 'sine', vol: 0.12 * vol, when }),
      hit_heavy: () => this.tone(220 * rate, 0.16, { type: 'triangle', vol: 0.14 * vol, when }),
      break_glass: () => this.noise(0.2, { vol: 0.16 * vol, freq: 4200 * rate, when }),
      break_heavy: () => this.noise(0.3, { vol: 0.2 * vol, freq: 1800 * rate, when }),
      core_boom: () => { this.tone(120, 0.4, { type: 'sine', vol: 0.3 * vol, end: 40, when }); this.noise(0.35, { vol: 0.2 * vol, freq: 600, when }); },
      launch: () => this.tone(700 * rate, 0.07, { type: 'triangle', vol: 0.06 * vol, end: 1200, when }),
      ui_click: () => this.tone(880, 0.06, { type: 'triangle', vol: 0.08 * vol, when }),
      ui_back: () => this.tone(520, 0.06, { type: 'triangle', vol: 0.07 * vol, when }),
      ball_return: () => this.tone(990 * rate, 0.06, { type: 'sine', vol: 0.05 * vol, when }),
    }[name];
    if (f) f();
    return null;
  }

  tone(freq, dur, { type = 'sine', vol = 0.2, attack = 0.004, end = null, when = 0 } = {}) {
    if (!this.ctx || this.muted) return;
    const ctx = this.ctx;
    const t = ctx.currentTime + when;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (end) o.frequency.exponentialRampToValueAtTime(end, t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(vol, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(this.sfx);
    o.start(t);
    o.stop(t + dur + 0.05);
  }

  noise(dur, { vol = 0.2, freq = 1200, when = 0, q = 1 } = {}) {
    if (!this.ctx || this.muted) return;
    const ctx = this.ctx;
    if (!this.noiseBuf) {
      this.noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 0.5, ctx.sampleRate);
      const d = this.noiseBuf.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    }
    const t = ctx.currentTime + when;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    const f = ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.value = freq;
    f.Q.value = q;
    const g = ctx.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f).connect(g).connect(this.sfx);
    src.start(t);
    src.stop(t + dur + 0.05);
  }

  // ---------- locutor ----------

  /**
   * Fala do locutor. Para nao cansar: no maximo uma fala a cada 14 s e a mesma fala no maximo uma vez
   * a cada 90 s ("always" ignora isso: toque no titulo, previa do volume e o fim da campanha).
   */
  voice(id, { priority = 1, delay = 0, force = false, always = false } = {}) {
    if (!this.ctx || this.muted || this.vol.voice <= 0) return false;
    const buf = this.voices[this.vlang]?.[id];
    if (!buf) return false;
    const now = this.ctx.currentTime;
    if (!always) {
      this.voiceLast ||= {};
      if (now - (this.voiceAny ?? -99) < 14) return false;
      if (now - (this.voiceLast[id] ?? -999) < 90) return false;
    }
    if (!force && now < this.voiceBusy && priority <= this.voicePri) return false;
    this.voiceAny = now;
    (this.voiceLast ||= {})[id] = now;
    if (this.voiceSrc) try { this.voiceSrc.stop(); } catch { /* ja parou */ }
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    src.connect(this.voiceBus);
    src.start(now + delay);
    this.voiceSrc = src;
    this.voicePri = priority;
    this.voiceBusy = now + delay + buf.duration;
    this.duck(0.45, buf.duration + delay);
    return true;
  }

  // ---------- musica ----------

  /** kind: 'menu' | 'game' | 'finale'. Troca com crossfade; nao reinicia se ja for a mesma. */
  music(kind, { restart = false } = {}) {
    if (kind === 'menu') this.setDanger(false);
    if (this.musicKind === kind && !restart) return;
    this.musicKind = kind;
    if (!this.ctx) return;
    const list = MUSIC[kind] || MUSIC.menu;
    const i = (this.trackIdx[kind] ?? -1) + (restart || this.musicKindPrev !== kind ? 1 : 0);
    this.trackIdx[kind] = i % list.length;
    this.musicKindPrev = kind;
    this.crossfade(list[this.trackIdx[kind]]);
  }

  nextTrack() {
    const kind = this.musicKind || 'menu';
    const list = MUSIC[kind] || MUSIC.menu;
    this.trackIdx[kind] = ((this.trackIdx[kind] ?? 0) + 1) % list.length;
    this.crossfade(list[this.trackIdx[kind]], true, 0.3);
  }

  crossfade(id, fromEnd = false, fade = null) {
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const cur = this.tracks.find((x) => x.active);
    if (cur && cur.id === id && !fromEnd) return;
    const next = this.tracks.find((x) => x !== cur) || this.tracks[0];
    const fOut = fade ?? 1.2, fIn = fade ?? 1.4;
    if (cur) {
      cur.active = false;
      cur.g.gain.cancelScheduledValues(t);
      cur.g.gain.setValueAtTime(cur.g.gain.value, t);
      cur.g.gain.linearRampToValueAtTime(0, t + fOut);
      const el = cur.el;
      setTimeout(() => { if (!cur.active) el.pause(); }, fOut * 1000 + 100);
    }
    this.keyShift = MUSIC_KEY[id] ?? 0;
    next.active = true;
    next.handoff = false;
    next.id = id;
    const url = this.trackUrl(id);
    if (!next.el.src.endsWith(url.replace('./', ''))) next.el.src = url;
    next.el.currentTime = 0;
    next.g.gain.cancelScheduledValues(t);
    next.g.gain.setValueAtTime(0, t);
    next.g.gain.linearRampToValueAtTime(1, t + fIn);
    if (this.vol.music > 0 && !this.muted && !document.hidden) next.el.play().catch(() => {});
  }

  resumeMusic() {
    const cur = this.tracks.find((x) => x.active);
    if (!cur) {
      if (this.musicKind) {
        const k = this.musicKind;
        this.musicKind = null;
        this.music(k);
      }
      return;
    }
    if (cur.el.paused && this.vol.music > 0 && !this.muted && !document.hidden) cur.el.play().catch(() => {});
  }

  /** Corte do filtro da musica conforme o estado: pausa (abafada), perigo, mira (foco) ou aberta. */
  filterTarget() {
    return this.muffled ? 900 : this.danger ? 1300 : this.focused ? 3200 : 20000;
  }

  setMuffled(on) {
    this.muffled = on;
    if (this.musicFilter) this.musicFilter.frequency.setTargetAtTime(this.filterTarget(), this.ctx.currentTime, 0.25);
  }

  /** Mirando: a musica abafa um pouco (foco) e abre no disparo. */
  setFocus(on) {
    this.focused = on;
    if (this.musicFilter) this.musicFilter.frequency.setTargetAtTime(this.filterTarget(), this.ctx.currentTime, on ? 0.3 : 0.08);
  }

  /** Perigo (a proxima descida perde): musica fica abafada e tensa ate sair do perigo. */
  setDanger(on) {
    if (this.danger === on) return;
    this.danger = on;
    if (this.musicFilter) this.musicFilter.frequency.setTargetAtTime(this.filterTarget(), this.ctx.currentTime, 0.4);
  }

  /** Batida de coracao (tum-tum) para o perigo. */
  heartbeat() {
    if (!this.ctx || this.muted || this.vol.sfx <= 0) return;
    this.tone(62, 0.13, { type: 'sine', vol: 0.32, end: 38 });
    this.tone(56, 0.12, { type: 'sine', vol: 0.22, end: 36, when: 0.2 });
    // camada audivel em alto-falante de celular (o grave puro some)
    this.tone(140, 0.06, { type: 'triangle', vol: 0.18, end: 90 });
    this.tone(124, 0.05, { type: 'triangle', vol: 0.12, end: 84, when: 0.2 });
  }

  /** Abaixa a musica por um instante (fala, explosao grande). */
  duck(amount = 0.5, time = 0.5) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const g = this.musicDuck.gain;
    g.cancelScheduledValues(t);
    g.setValueAtTime(g.value, t);
    g.linearRampToValueAtTime(amount, t + 0.05);
    g.setTargetAtTime(1, t + time, 0.25);
  }

  /** Anuncio do portal ou mudo do portal: silencia tudo. */
  setMuted(m) {
    this.muted = m;
    if (!this.ctx) return;
    this.master.gain.setTargetAtTime(m ? 0 : 1, this.ctx.currentTime, 0.03);
    if (m) for (const t of this.tracks) t.el.pause();
    else this.resumeMusic();
  }

  suspend() {
    for (const t of this.tracks) t.el.pause();
    this.ctx?.suspend?.().catch(() => {});
  }

  resume() {
    if (!this.ctx || this.muted) return;
    if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
    this.resumeMusic();
  }

  click() { this.play('ui_click'); }
  back() { this.play('ui_back'); }
}

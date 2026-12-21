// Progresso salvo (versionado): fases liberadas, estrelas, recordes, replays dos recordes (ranking), visuais e ajustes.
import { LEVELS } from './levels.js';
import { SKINS } from './render/palette.js';

export const SAVE_VERSION = 1;

export function emptySave() {
  return {
    v: SAVE_VERSION,
    unlocked: 1, // quantas fases liberadas
    levels: {}, // id -> { stars, best, volleys, combo, shots, plays, clears }
    skins: ['spark'],
    skin: 'spark',
    adSkins: [],
    seenSkins: ['spark'],
    seenHints: {},
    finished: false,
  };
}

export class Progress {
  constructor(store) {
    this.store = store;
    this.data = this.load();
  }

  load() {
    const raw = this.store.get('save', null);
    if (!raw || typeof raw !== 'object' || raw.v !== SAVE_VERSION) return emptySave();
    const d = { ...emptySave(), ...raw };
    d.unlocked = Math.max(1, Math.min(LEVELS.length, d.unlocked | 0));
    // fases: so entradas validas (save corrompido nao pode travar o jogo)
    const levels = {};
    if (d.levels && typeof d.levels === 'object' && !Array.isArray(d.levels)) {
      for (const L of LEVELS) {
        const r = d.levels[L.id];
        if (!r || typeof r !== 'object') continue;
        // fase que mudou de versao (mapa novo): recorde e replay antigos nao valem mais; estrelas e progresso ficam
        const stale = (r.v || 1) !== (L.v || 1);
        levels[L.id] = {
          v: L.v || 1,
          stars: Math.max(0, Math.min(3, r.stars | 0)),
          best: stale ? 0 : Math.max(0, r.best | 0),
          volleys: stale ? 0 : Math.max(0, r.volleys | 0),
          combo: stale ? 0 : Math.max(0, r.combo | 0),
          shots: !stale && Array.isArray(r.shots) ? r.shots : null,
          plays: Math.max(0, r.plays | 0),
          clears: Math.max(0, r.clears | 0),
        };
      }
    }
    d.levels = levels;
    // campanha cresceu (15 -> 50): quem venceu ate a ultima fase antiga continua de onde parou
    let open = 0;
    while (open < LEVELS.length && levels[LEVELS[open].id]?.clears) open++;
    d.unlocked = Math.max(d.unlocked, Math.min(LEVELS.length, open + 1));
    d.finished = !!levels[LEVELS[LEVELS.length - 1].id]?.clears;
    if (!Array.isArray(d.adSkins)) d.adSkins = [];
    // saves antigos: o que ja era dele conta como visto (a revelacao e so para o que liberar daqui para frente)
    if (!Array.isArray(d.seenSkins)) d.seenSkins = Array.isArray(d.skins) ? d.skins.slice() : ['spark'];
    if (!d.seenHints || typeof d.seenHints !== 'object') d.seenHints = {};
    if (!Array.isArray(d.skins) || !d.skins.includes('spark')) d.skins = ['spark', ...(Array.isArray(d.skins) ? d.skins : [])];
    if (!SKINS.some((s) => s.id === d.skin)) d.skin = 'spark';
    return d;
  }

  save() {
    this.store.set('save', this.data);
  }

  level(id) {
    return this.data.levels[id] || null;
  }

  get totalStars() {
    return Object.values(this.data.levels).reduce((a, l) => a + (l.stars || 0), 0);
  }

  get totalScore() {
    return Object.values(this.data.levels).reduce((a, l) => a + (l.best || 0), 0);
  }

  /** Replays dos recordes de cada fase (o servidor do ranking recalcula a soma). */
  replayBundle() {
    const levels = {};
    for (const L of LEVELS) {
      const r = this.data.levels[L.id];
      if (r && r.shots && r.best > 0) levels[L.id] = r.shots;
    }
    return { v: SAVE_VERSION, levels };
  }

  recordPlay(id) {
    const L = LEVELS.find((l) => l.id === id);
    const r = (this.data.levels[id] ||= { v: L?.v || 1, stars: 0, best: 0, volleys: 0, combo: 0, shots: null, plays: 0, clears: 0 });
    r.plays++;
    this.save();
  }

  /** Fase vencida. Devolve o que mudou (para a tela de resultado). */
  recordWin(index, { score, stars, volleys, combo, shots, assisted = false }) {
    const L = LEVELS[index];
    const r = (this.data.levels[L.id] ||= { v: L.v || 1, stars: 0, best: 0, volleys: 0, combo: 0, shots: null, plays: 1, clears: 0 });
    r.v = L.v || 1;
    // com segunda chance (anuncio): estrelas e progresso valem; recorde e replay do ranking nao
    const out = { newBest: !assisted && score > r.best, firstClear: r.clears === 0, oldBest: r.best, starsBefore: this.totalStars, newSkins: [] };
    r.clears++;
    if (!assisted && score > r.best) {
      r.best = score;
      r.shots = shots.map((s) => s.slice());
    }
    r.stars = Math.max(r.stars, stars);
    r.volleys = r.volleys ? Math.min(r.volleys, volleys) : volleys;
    r.combo = Math.max(r.combo, combo);
    if (index + 2 > this.data.unlocked) this.data.unlocked = Math.min(LEVELS.length, index + 2);
    if (index === LEVELS.length - 1) {
      out.finishedNow = !this.data.finished;
      this.data.finished = true;
    }
    const stars2 = this.totalStars;
    for (const s of SKINS) if (!this.data.skins.includes(s.id) && stars2 >= s.stars) {
      this.data.skins.push(s.id);
      out.newSkins.push(s.id);
    }
    this.save();
    return out;
  }

  unlockSkin(id, byAd = false) {
    if (!this.data.skins.includes(id)) this.data.skins.push(id);
    if (byAd && !this.data.adSkins.includes(id)) this.data.adSkins.push(id);
    this.save();
  }

  /** Marca os visuais liberados como ja vistos (a revelacao na tela de visuais acontece uma vez). */
  markSkinsSeen() {
    let changed = false;
    for (const id of this.data.skins) if (!this.data.seenSkins.includes(id)) { this.data.seenSkins.push(id); changed = true; }
    if (changed) this.save();
  }

  setSkin(id) {
    if (!this.data.skins.includes(id)) return false;
    this.data.skin = id;
    this.save();
    return true;
  }
}

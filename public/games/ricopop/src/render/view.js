// Apresentacao da arena: fundo, cristais, lancador, bolas, mira e todos os efeitos.
// Le o estado da simulacao, reage aos eventos dela e nunca a altera.
import { CFG, DANGER_Y, FLOOR_Y, LAUNCH_X, LAUNCH_Y, W } from '../sim/config.js';
import { cosSinCd } from '../sim/dmath.js';
import { FX } from './fx.js';
import { drawFlip, explosionAtlas } from './flipbook.js';
import { CORE, INK, THEMES, armorGemFor, armorTier, gemFor, gemIndex, prismHex, skinById } from './palette.js';
import { Sprites, mix, octagon, rgb } from './sprites.js?v=taqueritos-empaques-1';
import { drawScorePopup, SCORE_POPUP_LIFE } from './score-popup.js';
import { Neon, gridOf, paintBlueprint } from './blueprint.js?v=taqueritos-20261121-7';

const { CELL, COLS, BALL_R } = CFG;
export const FR = 12; // moldura (unidades de mundo)
export const FB = 14;
export const AW = W + FR * 2;
export const AH = FLOOR_Y + FR + FB;
const FONT = '"Chakra Petch", "Trebuchet MS", system-ui, "Noto Sans", "Hiragino Sans", "Apple SD Gothic Neo", "PingFang SC", "Microsoft YaHei", "Malgun Gothic", "Yu Gothic", sans-serif';
// ritmo da cadeia (so apresentacao): vizinhos quebram logo depois do clarao, nucleo seguinte espera o pavio
const GAP_NEIGHBOR = 0.06;
const GAP_DIAG = 0.035;
const GAP_CORE = 0.22;

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const lerp = (a, b, t) => a + (b - a) * t;
const easeOutBack = (t) => { const c1 = 1.70158, c3 = c1 + 1; return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2); };
const easeOutCubic = (t) => 1 - Math.pow(1 - t, 3);
const easeOutBounce = (t) => {
  const n = 7.5625, d = 2.75;
  if (t < 1 / d) return n * t * t;
  if (t < 2 / d) return n * (t -= 1.5 / d) * t + 0.75;
  if (t < 2.5 / d) return n * (t -= 2.25 / d) * t + 0.9375;
  return n * (t -= 2.625 / d) * t + 0.984375;
};
const easeInOut = (t) => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2);

function seeded(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Rachaduras fixas por alvo (3 estagios), em coordenadas da casa: retas, saindo da borda, parando antes do numero. */
function makeCracks(id) {
  const r = seeded(id * 7919 + 13);
  const stages = [];
  const base = r() * Math.PI * 2;
  for (let s = 0; s < 3; s++) {
    const lines = [];
    const n = s === 0 ? 1 : 2;
    for (let i = 0; i < n; i++) {
      const a = base + s * 2.1 + i * 1.3 + (r() - 0.5) * 0.6;
      // comeca na borda e anda para dentro, com quebras de ate 25 graus
      let x = Math.cos(a) * 0.44, y = Math.sin(a) * 0.44;
      const pts = [[x, y]];
      let ang = a + Math.PI + (r() - 0.5) * 0.5;
      const segs = 3 + Math.floor(r() * 2);
      for (let k = 0; k < segs; k++) {
        ang += (r() - 0.5) * 0.87;
        const len = 0.06 + r() * 0.05;
        const nx = x + Math.cos(ang) * len, ny = y + Math.sin(ang) * len;
        if (Math.hypot(nx, ny) < 0.25) break; // nao invade o numero
        x = nx; y = ny;
        pts.push([x, y]);
      }
      if (pts.length > 1) lines.push(pts);
    }
    stages.push(lines);
  }
  return stages;
}

export class View {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d', { alpha: false });
    this.sprites = new Sprites();
    this.fx = new FX();
    this.dpr = 1;
    this.w = 0;
    this.h = 0;
    this.s = 1; // px por unidade de mundo
    this.ox = 0;
    this.oy = 0;
    this.time = 0;
    this.targets = new Map();
    this.trails = new Map();
    this.homing = [];
    this.later = [];
    this.skin = skinById('spark');
    this.theme = THEMES.geode;
    this.symbols = false; // modo para daltonicos: um simbolo por cor de gema
    this.amb = []; // particulas de ambiente dentro da arena (neve, brilhos, brasas)
    this.reduced = false;
    this.cam = { x: 0, y: 0, vx: 0, vy: 0, zoom: 1, zv: 0, fx: W / 2, fy: FLOOR_Y / 2 };
    this.fuses = []; // pavio correndo de um nucleo ao proximo
    this.flips = []; // explosoes quadro a quadro em andamento
    this.waves = []; // ondas de choque para o pos-processamento (distorcao)
    this.ca = 0; // separacao de cor curtinha nos impactos grandes
    this.blastCur = null;
    this.coreDelay = new Map();
    this.aggregate = false;
    this.pending = 0; // quebras agendadas que ainda nao apareceram (cadeia)
    this.launcher = { ang: 9000, target: 9000, recoil: 0, charge: 0, absorb: 0, lean: 0, ready: CFG.BALLS, armed: 0, flash: 0 };
    this.collected = 0;
    this.banner = null;
    this.combo = { n: 0, t: 0, shown: 0 };
    this.bg = null;
    this.neon = new Neon(); // pulsos de neon correndo pela grade da folha
    this.motes = [];
    for (let i = 0; i < 26; i++) this.motes.push({ x: Math.random(), y: Math.random(), z: 0.3 + Math.random() * 0.7, p: Math.random() * 6.28 });
    this.rails = []; // brilho local nas paredes
    this.hint = null;
    this.lastHit = null;
    this.idle = 0;
    this.dim = 0;
    this.shineT = 0;
    this.ballFlash = new Map();
    this.scoreAcc = null;
    this.scorePopup = null;
    this.blastPos = [];
    this.blastCount = 0;
    this.orbs = []; // faiscas voando ate o botao do Pulso (tela)
    this.pulseTarget = null; // () => [x, y] em px de tela
    this.onOrb = null;
    this.chainLabel = 'CHAIN';
    this.dangerT = 0;
    this.lastBallBack = 0;
    this.progress = 0;
    this.decals = [];
    this.shocks = [];
    this.flashArena = 0;
    this.geode = 0;
    this.lockT = 1;
    this.lockId = 0;
    this.trace = null;
    this.ballBounce = new Map();
    this.leadBall = 0;
    this.bankLabel = 'Bank shot!';
    this.pulseLabel = 'PULSE';
  }

  // ---------- layout ----------

  /** Calcula escala e posicao da arena para a tela. Devolve retangulos (CSS px) para o HUD. */
  layout(w, h, safe = { top: 0, right: 0, bottom: 0, left: 0 }) {
    this.w = w;
    this.h = h;
    const dpr = Math.min(window.devicePixelRatio || 1, this.maxDpr || 2.5);
    this.dpr = dpr;
    this.canvas.width = Math.round(w * dpr);
    this.canvas.height = Math.round(h * dpr);
    this.canvas.style.width = `${w}px`;
    this.canvas.style.height = `${h}px`;
    const landscape = w > h * 1.08;
    let s, ox, oy, hud;
    if (!landscape) {
      // escala da HUD: celular normal = 1; tablet em pe cresce junto (os controles nao ficam miudos).
      // As barras tem a largura da arena: se a arena ficar estreita (tela baixa), a escala cai para a barra
      // continuar com pelo menos ~340 px de desenho (senao o nome da fase nao cabe)
      let z = clamp((w - safe.left - safe.right) / 400, 1, 1.5);
      let m, mb, g, topH, botH, top, bottom, availW, availH, aw, ah;
      for (let pass = 0; pass < 2; pass++) {
        // margens: 10 px no celular, mais no tablet (32 em cima, 40 embaixo); HUD a 12 px da arena dos dois lados
        m = 10 + 22 * (z - 1) / 0.5;
        mb = 10 + 30 * (z - 1) / 0.5;
        g = 12 * z;
        // barra de baixo: cartoes de 60 px colados no topo da faixa + a legenda do Pulso embaixo do orbe
        topH = 64 * z;
        botH = 76 * z;
        top = safe.top + m + topH + g;
        bottom = safe.bottom + mb + botH + g;
        availW = w - 2 * m - safe.left - safe.right;
        availH = h - top - bottom;
        s = Math.max(0.2, Math.min(availW / AW, availH / AH));
        aw = AW * s;
        ah = AH * s;
        if (aw / z >= 340 || z <= 1) break;
        z = Math.max(1, aw / 340);
      }
      ox = Math.round((w - aw) / 2 + FR * s);
      // arena encostada nos controles de baixo (polegar perto do lancador); sobra fica em cima
      const spare = availH - ah;
      oy = Math.round(top + spare * 0.45 + FR * s);
      const left = (w - aw) / 2;
      const ay = oy - FR * s;
      // as barras usam exatamente a largura da moldura da arena (uma linha vertical so)
      hud = {
        mode: 'portrait',
        scale: z,
        top: { x: left, y: Math.max(safe.top + m, ay - g - topH), w: aw, h: topH },
        bottom: { x: left, y: ay + ah + g, w: aw, h: Math.min(botH, h - safe.bottom - (ay + ah + g)) },
      };
    } else {
      const panel = clamp(w * 0.19, 150, 250);
      const availH = h - 32 - safe.top - safe.bottom;
      const availW = w - panel * 2 - 60 - safe.left - safe.right;
      s = Math.max(0.2, Math.min(availW / AW, availH / AH));
      const aw = AW * s, ah = AH * s;
      ox = Math.round((w - aw) / 2 + FR * s);
      oy = Math.round(safe.top + 16 + (availH - ah) / 2 + FR * s);
      const ax = (w - aw) / 2;
      const ay = oy - FR * s;
      // telas grandes: os cartoes crescem com a arena (num monitor 1080p nao ficam miudos)
      const side = Math.min(ax - 12 - safe.left, w - (ax + aw) - 12 - safe.right) - 24;
      const z = clamp(Math.min(ah / 600, side / 250), 1, 1.7);
      const pw = Math.min(side, 250 * z);
      hud = {
        mode: 'landscape',
        scale: z,
        left: { x: Math.max(safe.left + 12, ax - pw - 24), y: ay, w: pw, h: ah },
        right: { x: ax + aw + 24, y: ay, w: pw, h: ah },
      };
    }
    this.s = s;
    // arena pequena na tela (janela baixa): textos da arena crescem para continuar legiveis
    this.labelK = clamp(0.75 / s, 1, 1.6);
    this.ox = ox;
    this.oy = oy;
    hud.arena = { x: ox - FR * s, y: oy - FR * s, w: AW * s, h: AH * s, s };
    this.hud = hud;
    this.sprites.setSize(CELL * s * dpr);
    this.bg = null;
    this.arenaPanel = null;
    this.txtCache = null;
    this.gridCache = null;
    return hud;
  }

  /** Tela (CSS px) -> mundo. */
  toWorld(px, py) {
    return [(px - this.ox) / this.s, (py - this.oy) / this.s];
  }

  toScreen(x, y) {
    return [this.ox + x * this.s, this.oy + y * this.s];
  }

  // ---------- fase ----------

  setLevel(sim, { intro = true } = {}) {
    this.stopWin();
    this.targets.clear();
    this.trails.clear();
    this.homing = [];
    this.later = [];
    this.pending = 0;
    this.won = false;
    this.fuses = [];
    this.flips = [];
    this.waves = [];
    this.ca = 0;
    this.fx.clear();
    this.collected = 0;
    this.launcher.ready = CFG.BALLS;
    this.launcher.recoil = 0;
    this.launcher.armed = 0;
    this.combo.n = 0;
    this.combo.t = 0;
    this.banner = null;
    this.lastHit = null;
    this.scoreAcc = null;
    this.scorePopup = null;
    this.orbs = [];
    this.blastPos = [];
    this.blastCount = 0;
    this.ballFlash.clear();
    this.decals = [];
    this.shocks = [];
    this.flashArena = 0;
    this.trace = null;
    this.fx.floor = FLOOR_Y - 3;
    this.fx.scale = 1;
    this.sweep = intro && !this.reduced ? { t: 0 } : null; // faixa de luz varrendo a arena na entrada
    const order = [...sim.targets].sort((a, b) => a.row - b.row || a.col - b.col);
    order.forEach((t) => this.targets.set(t.id, this.makeVisual(t, intro ? -(t.row * 0.6 + t.col * 0.4) * 0.07 - 0.05 : 1)));
    this.sim = sim;
  }

  /** Visual de um cristal. spawn < 1 = entrando (cai de cima com quique, como na abertura da fase). */
  makeVisual(t, spawn = 1) {
    return {
      id: t.id, type: t.type, maxHp: t.maxHp, hp: t.hp, col: t.col, row: t.row, variant: t.id % 3, shineCd: 0,
      x: t.col * CELL + CELL / 2, y: t.row * CELL + CELL / 2, fromY: 0, toY: 0, moveT: 1, moveDelay: 0,
      flash: 0, sqk: 0, sqx: 0, sqy: 0, pop: 0, spawn, dead: false, dieT: 0, shatterAt: 0, gone: false,
      cracks: makeCracks(t.id), stage: 0, stageT: 1, warn: false, phase: Math.random() * 6.28, tilt: 0, shine: 0, prevHp: t.hp, lit: 0,
    };
  }

  setSkin(id) {
    this.skin = skinById(id);
  }

  /** Cenario do capitulo (gelo, geodo, forja). */
  setTheme(theme) {
    if (!theme || theme === this.theme) return;
    this.theme = theme;
    this.bg = null;
    this.arenaPanel = null;
    this.amb = [];
  }

  showBanner(title, sub = '', { color = INK.text, life = 1.6, big = false } = {}) {
    this.banner = { title, sub, color, t: 0, life, big };
  }

  // ---------- eventos da simulacao ----------

  onEvent(e, ctx = {}) {
    const fx = this.fx;
    switch (e.type) {
      case 'launch': {
        const L = this.launcher;
        if (e.index === 0) { this.leadBall = e.ball; this.leadHit = false; this.ballBounce.clear(); }
        L.recoil = 1;
        L.ready = Math.max(0, CFG.BALLS - (e.index + 1));
        L.flash = 1;
        const [c, s] = cosSinCd(this.sim.angleCd);
        const mx = LAUNCH_X + c * 24, my = LAUNCH_Y - s * 24;
        if (!this.reduced) fx.burstSparks(mx, my, this.haloColor(e.index), 3, 160, 0.18, Math.atan2(-s, c), 0.9);
        fx.glow(mx, my, 22, rgb('#ffffff'), 0.12, 0.6);
        if (e.pulse) {
          fx.ring(mx, my, 6, 34, '#7fe9ff', 0.3, 3);
          fx.glow(mx, my, 40, rgb('#7fe9ff'), 0.3, 0.9);
        }
        break;
      }
      case 'wall': {
        this.ballBounce.set(e.ball, (this.ballBounce.get(e.ball) || 0) + 1);
        if (!this.reduced) fx.burstSparks(e.x - e.nx * BALL_R, e.y - e.ny * BALL_R, '#cfd6ff', 2, 90, 0.14, Math.atan2(e.ny, e.nx), 1.6);
        this.rails.push({ x: e.x - e.nx * BALL_R, y: e.y - e.ny * BALL_R, side: e.ceil ? 'top' : e.nx > 0 ? 'left' : 'right', t: 0, c: e.pulse ? '#7fe9ff' : this.haloColor(e.ball) });
        if (this.rails.length > 30) this.rails.shift();
        break;
      }
      case 'hit': {
        const v = this.targets.get(e.target);
        if (!v) break;
        v.flash = 1;
        v.sqk = 1;
        v.sqx = e.nx;
        v.sqy = e.ny;
        this.setHp(v, e.hp);
        v.pop = 1;
        const stage0 = v.stage;
        this.updateStage(v);
        const color = this.targetColor(v);
        if (v.type === 'reinforced' && !this.reduced) {
          // aco: faiscas curtas e quentes; quando a armadura perde um estagio, parafusos pulam
          const base = Math.atan2(-e.ny, -e.nx);
          for (let k = 0; k < 10; k++) {
            const a = base + (Math.random() - 0.5) * 1.3, sp = 260 + Math.random() * 260;
            fx.spark(e.x, e.y, Math.cos(a) * sp, Math.sin(a) * sp, k % 2 ? '#ffe08a' : '#ff8a3a', 0.22 + Math.random() * 0.12, 2.2, true);
          }
          if (v.stage > stage0) for (let k = 0; k < 2; k++) {
            const a = Math.atan2(-e.ny, -e.nx) + (Math.random() - 0.5) * 1.6;
            const sp = 120 + Math.random() * 90;
            fx.shard(v.x + (Math.random() - 0.5) * CELL * 0.6, v.y + (Math.random() - 0.5) * CELL * 0.6, Math.cos(a) * sp, Math.sin(a) * sp - 120, '#aab3d8', 6.5, 0.9, '#eef2ff');
          }
        }
        fx.burstSparks(e.x, e.y, color, this.reduced ? 2 : 4, 170, 0.2, Math.atan2(-e.ny, -e.nx), 1.4);
        if (v.type === 'core') fx.burstSparks(e.x, e.y, '#ffb84a', 4, 220, 0.3, Math.atan2(-e.ny, -e.nx), 2.2);
        fx.glow(e.x, e.y, 16, rgb('#ffffff'), 0.09, 0.7);
        this.ballFlash.set(e.ball, 1);
        this.lastHit = v;
        if (e.ball === this.leadBall && !this.leadHit) {
          this.leadHit = true;
          // tabela (bateu na parede antes): brilho dourado no lugar, sem texto
          if ((this.ballBounce.get(e.ball) || 0) >= 2 && !this.reduced) {
            fx.ring(e.x, e.y, 6, 30, '#ffd36e', 0.32, 3);
            fx.burstSparks(e.x, e.y, '#ffe7a0', 6, 260, 0.3);
          }
        }
        break;
      }
      case 'splash': {
        const v = this.targets.get(e.target);
        if (!v) break;
        const delay = this.chainDelay(e, v);
        e.vDelay = delay;
        this.after(delay, () => {
          v.flash = Math.max(v.flash, 0.85);
          v.sqk = Math.max(v.sqk, 0.7);
          v.sqx = 0;
          v.sqy = 0;
          v.pop = 1;
        });
        this.setHp(v, e.hp);
        this.updateStage(v);
        break;
      }
      case 'kill': {
        const v = this.targets.get(e.target);
        if (!v) break;
        const delay = this.chainDelay(e, v);
        e.vDelay = delay;
        if (v.type === 'core') {
          this.coreDelay.set(e.target, delay);
          const b = this.blastCur;
          if (e.cause === 'blast' && b && !this.reduced) {
            const fuse = { x0: b.x, y0: b.y, x1: v.x, y1: v.y, t: 0, dur: delay - b.delay };
            this.after(b.delay, () => this.fuses.push(fuse));
          }
        }
        v.dead = true;
        v.hp = 0;
        v.dieT = 0;
        v.killAt = this.time;
        v.chargeTint = e.cause === 'pulse' ? '#7cf7ff' : '#ffb347';
        v.shatterAt = this.time + delay;
        this.pending++;
        this.after(delay, () => {
          this.pending--;
          this.shatter(v, e, ctx.last);
          // o combo sobe quando o cristal quebra na tela (nao antes da explosao chegar nele)
          if (e.combo > this.combo.n || this.combo.t > 1.6) this.combo.n = e.combo;
          this.combo.t = 0;
        });
        if (ctx.pulseCharging) this.after(delay, () => this.sendOrb(v.x, v.y));
        break;
      }
      case 'blast': {
        const delay = this.coreDelay.get(e.target) ?? 0;
        e.vDelay = delay;
        const bx = e.col * CELL + CELL / 2, by = e.row * CELL + CELL / 2;
        this.blastCur = { x: bx, y: by, col: e.col, row: e.row, delay };
        // de qual nucleo veio (o mais perto no nivel anterior da cadeia)
        let src = null;
        for (const b of this.blastPos) if (b.depth === e.depth - 1 && (!src || Math.hypot(b.x - bx, b.y - by) < Math.hypot(src.x - bx, src.y - by))) src = b;
        this.blastPos.push({ x: bx, y: by, depth: e.depth });
        if (this.blastCount === 0) for (const q of fx.texts) if (q.on && q.tag === 'bank') q.life = Math.min(q.life, q.t + 0.12);
        this.blastCount++;
        const nChain = this.blastCount;
        this.after(delay, () => {
          const cx = bx, cy = by;
          // so o primeiro nucleo estoura em branco; os da cadeia ficam ambar (cada um legivel)
          if (e.depth === 0) fx.glow(cx, cy, CELL * 1.8, rgb('#ffffff'), 0.08, 0.6);
          fx.glow(cx, cy, CELL * 2.2, rgb('#ffb347'), 0.3, 0.3);
          fx.glow(cx, cy, CELL * 0.9, rgb('#fff1c8'), 0.12, 0.7);
          // bola de fogo desenhada quadro a quadro, com fumaca
          this.flips.push({ x: cx, y: cy, t: 0, life: 0.55, size: CELL * (this.reduced ? 2.6 : 3.4), rot: Math.random() * Math.PI * 2 });
          this.waves.push({ x: cx, y: cy, t: 0, life: 0.42, r: CELL * 3.2, s: 0.014 });
          if (nChain >= 2) this.ca = Math.max(this.ca, 0.006);
          this.shocks.push({ x: cx, y: cy, t: 0, life: 0.26, r0: CELL * 0.5, r1: CELL * 2.3, c: '255,200,110', square: false });
          fx.ring(cx, cy, CELL * 0.3, CELL * 1.45, '#ffb347', 0.22, 5);
          if (nChain >= 2) this.flashArena = Math.max(this.flashArena, 0.7);
          for (const [c, r] of e.cells) fx.cell(c * CELL, r * CELL, CELL, CELL, 'rgba(255,179,71,0.6)', 0.14, 0).stroke = true;
          fx.burstSparks(cx, cy, '#ffe7a0', 12, 820, 0.26);
          fx.burstSparks(cx, cy, '#ff8a3d', 8, 520, 0.3);
          if (!this.reduced) fx.burstEmbers(cx, cy, '#ffd27a', 8);
          this.decals.push({ x: cx, y: cy, t: 0 });
          if (nChain >= 3) this.geode = 1;
          if (!this.reduced && (nChain >= 2 || e.depth > 0)) {
            this.kick((Math.random() - 0.5) * 4, 8 + Math.min(nChain, 6) * 2, 0.015 + Math.min(nChain, 6) * 0.004);
            this.focus(cx, cy);
          }
          // grade "respira" a partir da explosao, e o neon da folha corre a partir dela
          this.wave = { x: cx, y: cy, t: 0 };
          if (!this.reduced && this.bgGrid) {
            const m = this.bgGrid.step / (CELL * this.s);
            this.neon.burst(Math.round(cx / (CELL * m)), Math.round(cy / (CELL * m)), nChain >= 2 ? 3 : 2);
          }
        });
        break;
      }
      case 'pulse': {
        const cx = e.col * CELL + CELL / 2, cy = e.row * CELL + CELL / 2;
        this.aggregate = true; // pontos do 3x3 viram um total so no centro
        this.pulseAt = { x: cx, y: cy };
        fx.glow(cx, cy, CELL * 1.6, rgb('#e9fdff'), 0.08, 0.8);
        // selo do 3x3: aparece na hora, segura 180 ms e some (tempo real, nao congela)
        this.shocks.push({ x: cx, y: cy, t: 0, life: 0.25, r0: CELL * 1.5, r1: CELL * 1.5, c: '124,247,255', square: true, sigil: true, real: true });
        this.shocks.push({ x: cx, y: cy, t: 0, life: 0.3, r0: CELL * 0.5, r1: CELL * 1.5, c: '233,253,255', square: true });
        fx.ring(cx, cy, 6, CELL * 1.3, '#bff9ff', 0.22, 4);
        this.waves.push({ x: cx, y: cy, t: 0, life: 0.38, r: CELL * 2.6, s: 0.012 });
        this.ca = Math.max(this.ca, 0.008);
        fx.glow(cx, cy, CELL * 2.2, rgb('#5fd8ff'), 0.4, 0.8);
        for (const [c, r] of e.cells) {
          fx.cell(c * CELL, r * CELL, CELL, CELL, 'rgba(124,247,255,0.5)', 0.06, 0);
          fx.cell(c * CELL, r * CELL, CELL, CELL, 'rgba(110,230,255,0.3)', 0.18, 0.05);
        }
        if (!this.reduced) {
          // raios eletricos saindo para as 8 casas
          for (const [c, r] of e.cells) if (c !== e.col || r !== e.row) fx.beam(cx, cy, c * CELL + CELL / 2, r * CELL + CELL / 2, '#bff4ff', 0.16);
          this.focus(cx, cy);
        }
        this.flashArena = Math.max(this.flashArena, 0.35);
        fx.burstSparks(cx, cy, '#bff4ff', 20, 420, 0.42);
        if (!this.reduced) this.kick(0, 14, 0.045);
        break;
      }
      case 'return': {
        this.trails.get(e.ball) && (this.trails.get(e.ball).fade = true);
        const from = e.x;
        const d = Math.abs(from - LAUNCH_X);
        this.homing.push({ x: from, y: FLOOR_Y - BALL_R, x0: from, y0: FLOOR_Y - BALL_R, t: 0, dur: Math.max(0.1, d / 900), kind: 'roll', id: e.ball });
        break;
      }
      case 'collect': {
        for (const b of e.balls) {
          const tr = this.trails.get(b.ball);
          if (tr) tr.fade = true;
          this.homing.push({ x: b.x, y: b.y, x0: b.x, y0: b.y, t: 0, dur: 0.32 + Math.random() * 0.12, kind: 'fly', id: b.ball });
        }
        this.launcher.ready = 0;
        break;
      }
      case 'advance': {
        for (const id of e.ids) {
          const v = this.targets.get(id);
          const t = this.sim.byId.get(id);
          if (!v || !t) continue;
          v.fromY = v.y;
          v.toY = t.row * CELL + CELL / 2;
          v.row = t.row;
          v.moveT = 0;
          v.landed = false;
          v.moveDelay = v.col * 0.018;
        }
        break;
      }
      case 'reinforce': {
        // reforco: a linha nova cai por cima (como na abertura), logo depois da descida, com um risco de luz no teto
        for (const id of e.ids) {
          const t = this.sim.byId.get(id);
          if (!t) continue;
          this.targets.set(id, this.makeVisual(t, -0.42 - t.col * 0.045));
        }
        this.reinforceT = 0;
        if (!this.reduced && this.bgGrid) {
          const m = this.bgGrid.step / (CELL * this.s);
          const iR = Math.round(COLS / m);
          for (const c of [0, iR]) this.neon.spawn(c, 0, c ? -1 : 1, 0, { speed: 6, len: 2.4, turn: 0, boost: 1.6 });
        }
        break;
      }
      case 'rescue': {
        // segunda chance: tudo sobe junto, com uma onda ciano saindo da linha de perigo
        for (const id of e.ids) {
          const v = this.targets.get(id);
          const t = this.sim.byId.get(id);
          if (!v || !t) continue;
          v.fromY = v.y;
          v.toY = t.row * CELL + CELL / 2;
          v.row = t.row;
          v.moveT = 0;
          v.landed = false;
          v.moveDelay = v.col * 0.012;
          v.flash = 0;
          v.sqk = 0;
        }
        if (!this.reduced) {
          for (let k = 0; k < 7; k++) this.fx.burstSparks(W * (k + 0.5) / 7, DANGER_Y, '#7fe9ff', 5, 380, 0.55, -Math.PI / 2, 0.9);
          this.flashArena = Math.max(this.flashArena || 0, 0.5);
        }
        this.kick?.(0, -10, 0.03);
        break;
      }
      case 'volleyEnd':
        this.flushScore(true);
        break;
      case 'won':
        this.trace = { t: 0 };
        this.won = true;
        this.aggregate = true; // o que ainda quebrar entra num total so
        for (const q of fx.texts) if (q.on) q.life = Math.min(q.life, q.t + 0.12);
        break;
      case 'volleyStart':
        this.collected = 0;
        this.blastPos = [];
        this.blastCount = 0;
        this.blastCur = null;
        this.coreDelay.clear();
        this.aggregate = false;
        this.won = false;
        this.combo.n = 0;
        this.launcher.ready = CFG.BALLS;
        this.launcher.armed = 0;
        break;
      default:
        break;
    }
  }

  setHp(v, hp) {
    if (hp === v.hp) return;
    v.prevHp = v.hp;
    v.hp = hp;
  }

  /** Pontos: individuais no comeco da rajada; na cadeia, um total somado no centro do estrago. */
  addScore(x, y, pts, combo, type = '') {
    if (combo <= 3 && this.blastCount === 0 && !this.aggregate && type !== 'core') {
      this.showScorePopup(x, y, pts);
      return;
    }
    const a = this.scoreAcc || (this.scoreAcc = { pts: 0, x: 0, y: 0, n: 0, t: 0, cores: 0 });
    a.pts += pts;
    a.x += x;
    a.y += y;
    a.n++;
    a.t = 0; // espera a cadeia terminar de quebrar: um total so
    if (type === 'core') a.cores++;
  }

  flushScore(force = false) {
    const a = this.scoreAcc;
    if (!a || !a.n) return;
    if (!force && (a.t < 0.06 || this.pending > 0)) return;
    this.showScorePopup(a.x / a.n, a.y / a.n, a.pts, a.cores);
    this.scoreAcc = null;
  }

  showScorePopup(x, y, points, cores = 0) {
    const p = this.scorePopup;
    if (p && p.volley === this.sim.volleys && p.age < 0.32) {
      p.points += points;
      p.cores += cores;
      p.age = 0;
      p.lang = null; // atualiza tambem a faixa de ganho se o total final ja estiver no HUD
      return;
    }
    this.scorePopup = { x, y, points, cores, age: 0, volley: this.sim.volleys };
  }

  /** Faisca que voa do cristal destruido ate o botao do Pulso. */
  sendOrb(x, y) {
    if (!this.pulseTarget) return;
    const [sx, sy] = this.toScreen(x, y);
    this.orbs.push({ x0: sx, y0: sy, t: 0, dur: 0.45 + Math.random() * 0.15, bend: (Math.random() - 0.5) * 120 });
  }

  /** Atraso visual de um dano em cadeia: vizinhos em onda (lados antes das diagonais), nucleos depois do pavio. */
  chainDelay(e, v) {
    if (e.cause === 'blast' && this.blastCur) {
      const b = this.blastCur;
      const diag = Math.abs(v.col - b.col) + Math.abs(v.row - b.row) === 2;
      const isCore = v.type === 'core' && e.type === 'kill';
      return b.delay + (isCore ? GAP_CORE : GAP_NEIGHBOR) + (diag ? GAP_DIAG : 0);
    }
    if (e.cause === 'pulse' && this.pulseAt) {
      const diag = Math.abs(v.x - this.pulseAt.x) > 1 && Math.abs(v.y - this.pulseAt.y) > 1;
      return 0.03 + (diag ? 0.03 : 0);
    }
    return 0;
  }

  /** A camera aproxima um pouco do ponto do estrago e volta sozinha. */
  focus(x, y) {
    if (this.reduced) return;
    this.cam.fx = x;
    this.cam.fy = y;
    this.cam.zv += 0.35;
  }

  after(delay, fn) {
    if (delay <= 0) fn();
    else this.later.push({ at: this.time + delay, fn });
  }

  kick(x, y, zoom = 0) {
    if (this.reduced) return;
    this.cam.vx += x * 22;
    this.cam.vy += y * 22;
    this.cam.zv += zoom * 14;
  }

  updateStage(v) {
    const ratio = v.hp / v.maxHp;
    const stage = v.hp <= 0 ? 3 : ratio > 0.99 ? 0 : ratio > 0.66 ? 1 : ratio > 0.33 ? 2 : 3;
    if (stage !== v.stage) {
      v.stage = stage;
      v.stageT = 0;
    }
  }

  targetColor(v) {
    if (v.type === 'core') return CORE.nucleus;
    if (v.type === 'reinforced') return armorGemFor(v.maxHp).glow;
    return gemFor(v.maxHp).glow;
  }

  haloColor(i = 0) {
    return this.skin.halo === 'prism' ? prismHex(this.time, i) : this.skin.halo;
  }

  shatter(v, e, isLast) {
    const fx = this.fx;
    const cx = v.x, cy = v.y;
    if (isLast) { this.lastShatterY = cy; this.lastShatterX = cx; }
    v.gone = true;
    const c = this.targetColor(v);
    const g = v.type === 'core' ? null : v.type === 'reinforced' ? armorGemFor(v.maxHp) : gemFor(v.maxHp);
    if (v.type === 'reinforced') {
      fx.burstShards(cx, cy, '#9aa6dc', 4, 190, 10, '#eef2ff');
      fx.burstShards(cx, cy, g.base, 4, 170, 8, g.light);
    } else if (v.type === 'core') {
      fx.burstShards(cx, cy, '#7a5bb8', 5, 210, 9, '#c9b2ff');
      fx.burstShards(cx, cy, '#ffb84a', 3, 240, 6, '#fff2c8');
    } else {
      fx.burstShards(cx, cy, g.base, 3, 170, 9, g.light);
      fx.burstShards(cx, cy, g.light, 3, 150, 7, '#ffffff');
    }
    if (!this.reduced) for (let i = 0; i < 4; i++) fx.mote(cx + (Math.random() - 0.5) * CELL * 0.6, cy + (Math.random() - 0.5) * CELL * 0.4, g ? g.light : '#ffd36e', 1.1);
    // a luz da quebra acende os vizinhos por um instante
    for (const o of this.targets.values()) {
      if (o === v || o.dead) continue;
      if (Math.abs(o.x - cx) <= CELL * 1.1 && Math.abs(o.y - cy) <= CELL * 1.1) o.lit = Math.max(o.lit, 0.6);
    }
    fx.burstSparks(cx, cy, c, 7, 280, 0.3);
    fx.burstSparks(cx, cy, '#ffffff', 2, 200, 0.18);
    fx.glow(cx, cy, CELL * 1.05, rgb(c.startsWith('#') ? c : '#ffffff'), 0.22, 0.85);
    fx.glow(cx, cy, CELL * 0.55, rgb('#ffffff'), 0.07, 0.9);
    if (!e || (e.cause !== 'blast' && e.cause !== 'pulse')) fx.ring(cx, cy, CELL * 0.4, CELL * 0.9, '#ffffff', 0.16, 5);
    if (e && e.pts) this.addScore(cx, cy, e.pts, e.combo || 1, v.type);
    if (isLast) {
      fx.ring(cx, cy, 12, CELL * 4, 'rgba(255,255,255,0.5)', 0.7, 2.5);
      fx.ring(cx, cy, 8, CELL * 2.6, c, 0.55, 4);
      fx.glow(cx, cy, CELL * 3, rgb(c.startsWith('#') ? c : '#ffd36e'), 0.5, 0.6);
      fx.glow(cx, cy, CELL * 1.1, rgb('#ffffff'), 0.1, 0.6);
      fx.burstSparks(cx, cy, '#ffffff', 26, 520, 0.6);
      fx.burstShards(cx, cy, g ? g.light : '#ffd36e', 8, 300, 10);
      this.kick(0, 16, 0.06);
      this.ca = Math.max(this.ca, 0.01);
      this.waves.push({ x: cx, y: cy, t: 0, life: 0.5, r: CELL * 4, s: 0.016 });
    }
  }

  /** Parametros do pos-processamento (WebGL) para este quadro. */
  postFx() {
    const out = { bloom: this.flips.length >= 2 ? 0.32 : 0.45, ca: this.reduced ? 0 : this.ca, waves: [] };
    if (this.reduced || !this.w) return out;
    for (const w of this.waves) {
      const p = w.t / w.life;
      const [sx, sy] = this.toScreen(w.x, w.y);
      out.waves.push({ x: sx / this.w, y: sy / this.h, r: ((CELL * 0.4 + p * w.r) * this.s) / this.w, s: w.s * (1 - p) * (1 - p) });
    }
    out.waves.sort((a, b) => b.s - a.s);
    return out;
  }

  // ---------- quadro ----------

  update(dt, state) {
    this.time += dt;
    this.dt = dt;
    const fx = this.fx;
    fx.reduced = this.reduced;
    // agendados
    if (this.later.length) {
      const now = this.time;
      const due = this.later.filter((l) => l.at <= now);
      if (due.length) {
        this.later = this.later.filter((l) => l.at > now);
        for (const l of due) l.fn();
      }
    }
    fx.update(dt);
    // camera: mola amortecida
    const cam = this.cam;
    const k = 220, d = 18;
    cam.vx += (-k * cam.x - d * cam.vx) * dt;
    cam.vy += (-k * cam.y - d * cam.vy) * dt;
    cam.x += cam.vx * dt;
    cam.y += cam.vy * dt;
    cam.zv += (-160 * (cam.zoom - 1) - 16 * cam.zv) * dt;
    cam.zoom += cam.zv * dt;
    cam.x = clamp(cam.x, -6, 6);
    cam.y = clamp(cam.y, -6, 6);
    cam.zoom = clamp(cam.zoom, 0.985, 1.05);
    if (Math.abs(cam.zoom - 1) < 0.003 && Math.abs(cam.zv) < 0.02) {
      cam.fx += (W / 2 - cam.fx) * Math.min(1, dt * 4);
      cam.fy += (FLOOR_Y / 2 - cam.fy) * Math.min(1, dt * 4);
    }
    // alvos
    this.shineT -= dt;
    if (this.shineT <= 0 && !this.reduced) {
      this.shineT = 1.4 + Math.random() * 1.4;
      const alive = [...this.targets.values()].filter((v) => !v.dead && v.spawn >= 1);
      if (alive.length) alive[Math.floor(Math.random() * alive.length)].shine = 1;
    }
    for (const v of this.targets.values()) {
      if (v.spawn < 1) {
        v.spawn = Math.min(1, v.spawn + dt * (this.reduced ? 3.2 : 2));
        if (v.spawn >= 1) {
          v.flash = Math.max(v.flash, 0.5); // brilho ao assentar
          if (!this.reduced) { v.sqk = Math.max(v.sqk, 0.6); v.sqx = 0; v.sqy = -1; }
        }
      }
      v.shine = Math.max(0, v.shine - dt * 1.6);
      v.lit = Math.max(0, v.lit - dt * 6);
      v.flash = Math.max(0, v.flash - dt * 14);
      v.sqk = Math.max(0, v.sqk - dt * 7.5);
      v.pop = Math.max(0, v.pop - dt * 6);
      v.stageT = Math.min(1, v.stageT + dt * 6);
      if (v.moveT < 1) {
        if (v.moveDelay > 0) v.moveDelay -= dt;
        else {
          v.moveT = Math.min(1, v.moveT + dt / 0.3);
          v.y = lerp(v.fromY, v.toY, easeOutBack(v.moveT));
          if (v.moveT >= 0.37 && !v.landed && !v.dead) {
            // primeiro toque no lugar novo: amassa e solta poeira de cristal
            v.landed = true;
            v.sqk = Math.max(v.sqk, 0.85);
            v.sqx = 0;
            v.sqy = -1;
            if (!this.reduced) this.fx.burstSparks(v.x, v.y + CELL * 0.42, '#c9d0ff', 6, 80, 0.28, -Math.PI / 2, 2.6);
          }
        }
      }
      if (v.dead) v.dieT += dt;
    }
    // trilhas
    const balls = state.balls || [];
    const alive = new Set();
    for (const b of balls) {
      alive.add(b.id);
      let tr = this.trails.get(b.id);
      if (!tr) {
        tr = { pts: [], fade: false, i: b.id, pulse: b.pulse };
        this.trails.set(b.id, tr);
      }
      tr.pulse = b.pulse;
      if (this.skin.id === 'ember' && !b.pulse && !this.reduced && Math.random() < 0.25) {
        this.fx.spark(b.rx, b.ry, -(b.vx || 0) * 40 + (Math.random() - 0.5) * 60, -(b.vy || 0) * 40 - 30 - Math.random() * 40, Math.random() < 0.5 ? '#ffb347' : '#ff7a45', 0.35, 2, true);
      }
      // pontos por distancia (nao por quadro): o comprimento nao muda com 30/60/120 fps nem com 2x
      const pts = tr.pts;
      const last = pts[pts.length - 1];
      if (!last || Math.hypot(last[0] - b.rx, last[1] - b.ry) >= 4) pts.push([b.rx, b.ry]);
      else pts[pts.length - 1] = [b.rx, b.ry];
      const maxLen = this.reduced ? 12 : b.pulse ? 70 : 26;
      let len = 0;
      for (let i = pts.length - 1; i > 0; i--) {
        const d = Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
        if (len + d > maxLen) {
          const k = (maxLen - len) / d;
          pts[i - 1] = [pts[i][0] + (pts[i - 1][0] - pts[i][0]) * k, pts[i][1] + (pts[i - 1][1] - pts[i][1]) * k];
          pts.splice(0, i - 1);
          break;
        }
        len += d;
      }
    }
    for (const [id, tr] of this.trails) {
      if (!alive.has(id)) {
        tr.fade = true;
        tr.pts.shift();
        if (tr.pts.length < 2) this.trails.delete(id);
      }
    }
    for (const [id, f] of this.ballFlash) {
      const n = f - dt * 10;
      if (n <= 0) this.ballFlash.delete(id); else this.ballFlash.set(id, n);
    }
    if (this.scoreAcc) {
      this.scoreAcc.t += dt;
      this.flushScore();
    }
    if (this.scorePopup && !state.paused) {
      this.scorePopup.age += dt;
      if (this.scorePopup.age >= SCORE_POPUP_LIFE) this.scorePopup = null;
    }
    // faiscas para o Pulso
    for (const o of this.orbs) {
      o.t += dt / o.dur;
      if (o.t >= 1 && !o.done) {
        o.done = true;
        this.onOrb && this.onOrb();
      }
    }
    this.orbs = this.orbs.filter((o) => !o.done);
    if (this.wave) {
      this.wave.t += dt;
      if (this.wave.t > 0.6) this.wave = null;
    }
    this.dangerT = state.threat === 2 ? this.dangerT + dt : 0;
    for (const d of this.decals) d.t += dt;
    for (const k of this.shocks) k.t += k.real ? dt : dt * this.fx.scale;
    for (const f of this.fuses) f.t += dt;
    for (const f of this.flips) f.t += dt * this.fx.scale;
    for (const w of this.waves) w.t += dt * this.fx.scale;
    if (this.waves.length) this.waves = this.waves.filter((w) => w.t < w.life);
    this.ca = Math.max(0, this.ca - dt * 0.05);
    if (this.flips.length) this.flips = this.flips.filter((f) => f.t < f.life);
    this.fuses = this.fuses.filter((f) => f.t < f.dur + 0.05);
    this.shocks = this.shocks.filter((k) => k.t < k.life);
    this.flashArena = Math.max(0, this.flashArena - dt / 0.07);
    this.decals = this.decals.filter((d) => d.t < 1.6);
    this.geode = Math.max(0, this.geode - dt * 2.5);
    this.lockT = Math.min(1, this.lockT + dt / 0.07);
    const pid = state.aiming && state.preview && state.preview.target ? state.preview.target.id : 0;
    if (pid !== this.lockId) { this.lockId = pid; this.lockT = 0; }
    if (this.trace) { this.trace.t += dt; if (this.trace.t > 0.8) this.trace = null; }
    // bolas voltando
    for (const hb of this.homing) {
      hb.t += dt / hb.dur;
      const t = Math.min(1, hb.t);
      if (hb.kind === 'roll') {
        hb.x = lerp(hb.x0, LAUNCH_X, easeInOut(t));
        hb.y = hb.y0 + Math.sin(t * Math.PI) * -3;
      } else {
        const e = t * t;
        hb.x = lerp(hb.x0, LAUNCH_X, e);
        hb.y = lerp(hb.y0, LAUNCH_Y, e) - Math.sin(t * Math.PI) * 30;
      }
      if (hb.t >= 1 && !hb.done) {
        hb.done = true;
        this.collected++;
        this.launcher.absorb = 1;
        if (this.collected >= CFG.BALLS) this.launcher.hop = 1;
        state.onAbsorb && state.onAbsorb(this.collected, hb.kind);
      }
    }
    this.homing = this.homing.filter((h) => !h.done);
    // lancador
    const L = this.launcher;
    L.target = state.phase === 'WON' || state.phase === 'LOST' ? 9000 : state.aimCd ?? L.target;
    L.ang += (L.target - L.ang) * Math.min(1, dt * (state.phase === 'WON' || state.phase === 'LOST' ? 6 : 22));
    L.recoil = Math.max(0, L.recoil - dt / 0.085);
    L.flash = Math.max(0, L.flash - dt * 10);
    L.absorb = Math.max(0, L.absorb - dt * 5);
    L.hop = Math.max(0, (L.hop || 0) - dt * 3.5);
    if (this.win) this.updateWin(dt);
    L.charge += ((state.aiming ? 1 : 0) - L.charge) * Math.min(1, dt * (state.aiming ? 4 : 8));
    L.armed += ((state.pulseArmed ? 1 : 0) - L.armed) * Math.min(1, dt * 8);
    if (state.phase === 'READY' && !state.aiming) L.ready = CFG.BALLS;
    // paredes
    for (const r of this.rails) r.t += dt;
    this.rails = this.rails.filter((r) => r.t < 0.35);
    // combo e faixa
    this.combo.t += dt;
    this.combo.shown += (this.combo.n - this.combo.shown) * Math.min(1, dt * 12);
    if (this.banner) {
      this.banner.t += dt;
      if (this.banner.fadeOut) this.banner.fadeOut += dt * 6;
      if (this.banner.t > this.banner.life || this.banner.fadeOut >= 1) this.banner = null;
    }
    this.idle = state.aiming || state.phase !== 'READY' ? 0 : this.idle + dt;
    // ultimo cristal vivo numa rajada (destaque)
    this.loneId = 0;
    if (state.phase === 'VOLLEY' && this.targets.size >= 4) {
      let n = 0, id = 0;
      for (const v of this.targets.values()) if (!v.dead) { n++; id = v.id; if (n > 1) break; }
      if (n === 1) this.loneId = id;
    }
  }

  draw(state) {
    const ctx = this.ctx;
    const dpr = this.dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
    this.drawBackground(ctx);
    // mundo com camera
    const s = this.s;
    const cam = this.cam;
    const cx = this.ox + (W / 2) * s, cy = this.oy + (FLOOR_Y / 2) * s;
    const z = cam.zoom;
    // zoom em volta do foco (centro da arena, ou do estrago recente)
    const fxw = cam.fx, fyw = cam.fy;
    const tx = this.ox + fxw * s * (1 - z) + cam.x * s, ty = this.oy + fyw * s * (1 - z) + cam.y * s;
    ctx.setTransform(dpr * s * z, 0, 0, dpr * s * z, dpr * tx, dpr * ty);
    this.drawArena(ctx, state);
    this.drawIncoming(ctx);
    this.drawAmbient(ctx, this.dt || 0.016);
    this.drawTargets(ctx, state);
    if (this.flashArena > 0) {
      ctx.globalCompositeOperation = 'lighter';
      ctx.fillStyle = `rgba(255,220,160,${(0.16 * this.flashArena).toFixed(3)})`;
      ctx.fillRect(0, 0, W, FLOOR_Y);
      ctx.globalCompositeOperation = 'source-over';
    }
    this.drawSpotlight(ctx, state);
    if (state.aiming && state.preview) this.drawGuide(ctx, state);
    else if (state.hint) this.drawHint(ctx, state);
    this.drawFxBack(ctx);
    this.drawLauncher(ctx, state);
    this.drawBalls(ctx, state);
    // efeitos da frente presos na arena (ondas grandes nao vazam pela moldura)
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, W, FLOOR_Y);
    ctx.clip();
    this.drawFxFront(ctx);
    ctx.restore();
    this.drawWin(ctx);
    this.drawTrace(ctx);
    if (this.scorePopup) {
      drawScorePopup(ctx, this.scorePopup, state.score ?? this.sim.score, this.targets, this.labelK || 1, this.reduced, this.chainLabel);
    }
    this.drawCombo(ctx);
    this.drawBanner(ctx);
    if (this.orbs.length && this.pulseTarget) {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const [tx, ty] = this.pulseTarget();
      ctx.globalCompositeOperation = 'lighter';
      for (const o of this.orbs) {
        const t = easeInOut(Math.min(1, o.t));
        const mx = (o.x0 + tx) / 2 + o.bend, my = Math.min(o.y0, ty) - 60;
        const x = (1 - t) * (1 - t) * o.x0 + 2 * (1 - t) * t * mx + t * t * tx;
        const y = (1 - t) * (1 - t) * o.y0 + 2 * (1 - t) * t * my + t * t * ty;
        const gl = this.sprites.glow(rgb('#ff9a95'), 24);
        ctx.globalAlpha = 0.9;
        ctx.drawImage(gl, x - 12, y - 12, 24, 24);
        ctx.fillStyle = '#fff0e9';
        ctx.beginPath();
        ctx.arc(x, y, 2.6, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'source-over';
    }
    if (this.dim > 0) {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.fillStyle = `rgba(34,8,10,${this.dim})`;
      ctx.fillRect(0, 0, this.w, this.h);
    }
  }

  // ---------- fundo ----------

  buildBackground() {
    const w = this.w, h = this.h, dpr = this.dpr;
    // reaproveita o mesmo canvas a cada fase (no iPhone a memoria de canvas antigo demora a ser liberada)
    const c = this.bgCanvas || (this.bgCanvas = document.createElement('canvas'));
    c.width = Math.round(w * dpr); // mudar a largura tambem limpa o canvas
    c.height = Math.round(h * dpr);
    const g = c.getContext('2d');
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.scale(dpr, dpr);
    const s = this.s;
    this.bgGrid = gridOf(this);
    paintBlueprint(g, w, h, this.theme, this.bgGrid, { x: this.ox - FR * s, y: this.oy - FR * s, w: AW * s, h: AH * s });
    this.bg = c;
  }

  drawBackground(ctx) {
    if (!this.bg) this.buildBackground();
    ctx.drawImage(this.bg, 0, 0, this.w, this.h);
    if (this.geode > 0) {
      ctx.globalCompositeOperation = 'lighter';
      const g = ctx.createRadialGradient(this.w / 2, this.h * 0.4, 10, this.w / 2, this.h * 0.45, Math.max(this.w, this.h) * 0.7);
      g.addColorStop(0, `${this.theme.light}${(0.28 * Math.sin(this.geode * Math.PI)).toFixed(3)})`);
      g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, this.w, this.h);
      ctx.globalCompositeOperation = 'source-over';
    }
    if (this.reduced) return;
    // pulsos de neon pela grade da folha (a arena, desenhada por cima, mostra os mesmos mais fracos)
    const G = this.bgGrid;
    this.neon.update(this.dt || 0.016, {
      i0: Math.floor(-G.x0 / G.step) - 1, i1: Math.ceil((this.w - G.x0) / G.step) + 1,
      j0: Math.floor(-G.y0 / G.step) - 1, j1: Math.ceil((this.h - G.y0) / G.step) + 1,
    });
    this.neon.draw(ctx, (i, j) => [G.x0 + i * G.step, G.y0 + j * G.step], G.step, 1, this.theme.neon, this.sprites.glow(rgb(this.theme.neon), 48));
  }

  // ---------- arena ----------

  /** Marca do capitulo dentro da arena: geada nos cantos (gelo), facetas (geodo), calor no fundo (forja). */
  drawArenaMotif(ctx) {
    const T = this.theme;
    ctx.save();
    if (T.kind === 'ice') {
      // geada nos cantos de cima: cristais de gelo em leque
      ctx.fillStyle = `rgba(${T.mote},0.12)`;
      for (const [cx, sx] of [[0, 1], [W, -1]]) {
        for (let k = 0; k < 6; k++) {
          const a = 0.12 + (k / 5) * (Math.PI / 2 - 0.24);
          const len = 46 + ((k * 37) % 5) * 9;
          const ex = cx + Math.cos(a) * len * sx, ey = Math.sin(a) * len;
          const nx = -Math.sin(a) * 5 * sx, ny = Math.cos(a) * 5;
          ctx.beginPath();
          ctx.moveTo(cx + nx, ny);
          ctx.lineTo(ex, ey);
          ctx.lineTo(cx - nx, -ny);
          ctx.closePath();
          ctx.fill();
        }
      }
      // fundo da arena com um brilho gelado subindo
      const ig = ctx.createLinearGradient(0, FLOOR_Y, 0, DANGER_Y - 60);
      ig.addColorStop(0, `rgba(${T.heat},0.06)`);
      ig.addColorStop(1, `rgba(${T.heat},0)`);
      ctx.fillStyle = ig;
      ctx.fillRect(0, DANGER_Y - 60, W, FLOOR_Y - DANGER_Y + 60);
    } else if (T.kind === 'forge' || T.kind === 'bubble') {
      const p = 0.5 + 0.5 * Math.sin(this.time * 1.1);
      const hg = ctx.createLinearGradient(0, FLOOR_Y, 0, DANGER_Y - 40);
      hg.addColorStop(0, `rgba(${T.heat},${(0.07 + p * 0.04).toFixed(3)})`);
      hg.addColorStop(1, `rgba(${T.heat},0)`);
      ctx.fillStyle = hg;
      ctx.fillRect(0, DANGER_Y - 40, W, FLOOR_Y - DANGER_Y + 40);
    } else {
      ctx.fillStyle = `rgba(${T.mote},0.035)`;
      for (const [cx, sx] of [[0, 1], [W, -1]]) {
        ctx.beginPath();
        ctx.moveTo(cx, 0);
        ctx.lineTo(cx + 70 * sx, 0);
        ctx.lineTo(cx, 110);
        ctx.closePath();
        ctx.fill();
        ctx.beginPath();
        ctx.moveTo(cx, 130);
        ctx.lineTo(cx + 34 * sx, 170);
        ctx.lineTo(cx, 230);
        ctx.closePath();
        ctx.fill();
      }
    }
    ctx.restore();
  }

  /**
   * Reforco a caminho: a proxima linha aparece como luzes no trilho de cima, uma por coluna, na cor do cristal
   * que vai entrar (piscando mais forte quando a rajada termina e ela esta para cair).
   */
  drawIncoming(ctx) {
    const sim = this.sim;
    if (!sim || !sim.nextWave || this.won) return;
    const wave = sim.nextWave;
    const vol = sim.phase === 'VOLLEY' || sim.phase === 'ADVANCE';
    const beat = 0.5 + 0.5 * Math.sin(this.time * (vol ? 7 : 2.6));
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (const c of wave) {
      const gem = c.type === 'reinforced' ? armorGemFor(c.hp) : c.type === 'core' ? { glow: CORE.glow, light: CORE.hot } : gemFor(c.hp);
      const x = c.col * CELL + CELL * 0.18, w = CELL * 0.64, y = -FR * 0.62, h = FR * 0.36;
      const gl = this.sprites.glow(rgb(gem.glow), 32);
      ctx.globalAlpha = 0.35 + 0.35 * beat;
      ctx.drawImage(gl, x - 6, y - 10, w + 12, h + 20);
      ctx.globalAlpha = 0.65 + 0.3 * beat;
      ctx.fillStyle = gem.light;
      roundRect(ctx, x, y, w, h, h / 2);
      ctx.fill();
    }
    ctx.restore();
  }

  /** Particulas do capitulo dentro da arena, bem discretas (atras dos cristais). */
  drawAmbient(ctx, dt) {
    if (this.reduced) return;
    const T = this.theme;
    const want = 24;
    while (this.amb.length < want) this.amb.push({ x: Math.random() * W, y: Math.random() * FLOOR_Y, z: 0.4 + Math.random() * 0.6, p: Math.random() * 6.28 });
    ctx.globalCompositeOperation = 'lighter';
    for (const m of this.amb) {
      if (T.kind === 'ice') { m.y += dt * 14 * m.z; m.x += Math.sin(this.time * 0.9 + m.p) * dt * 6; }
      else if (T.kind === 'forge') { m.y -= dt * 26 * m.z; m.x += Math.sin(this.time * 2 + m.p) * dt * 8; }
      else if (T.kind === 'bubble') { m.y -= dt * 16 * m.z; m.x += Math.sin(this.time * 1.6 + m.p) * dt * 10; }
      else m.y -= dt * 6 * m.z;
      if (m.y > FLOOR_Y) { m.y = 0; m.x = Math.random() * W; }
      if (m.y < 0) { m.y = FLOOR_Y; m.x = Math.random() * W; }
      const tw = T.kind === 'geode' ? Math.max(0, Math.sin(this.time * 1.4 + m.p * 2)) : 0.6 + 0.4 * Math.sin(this.time * (T.kind === 'forge' ? 8 : 1.5) + m.p);
      ctx.globalAlpha = 0.45 * m.z * tw;
      ctx.fillStyle = `rgb(${T.mote})`;
      if (T.kind === 'geode') star4(ctx, m.x, m.y, 3 + m.z * 3, `rgb(${T.mote})`);
      else if (T.kind === 'bubble') {
        // bolha: anel fino com um brilho no alto
        ctx.strokeStyle = `rgb(${T.mote})`;
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.arc(m.x, m.y, 2.2 + m.z * 2.4, 0, Math.PI * 2);
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(m.x - 1, m.y - 1.2, 0.9, 0, Math.PI * 2);
        ctx.fill();
      } else {
        if (T.kind === 'forge') {
          const gl = this.sprites.glow(`rgb(${T.mote})`, 16);
          ctx.globalAlpha = 0.35 * m.z * tw;
          ctx.drawImage(gl, m.x - 6, m.y - 6, 12, 12);
          ctx.globalAlpha = 0.45 * m.z * tw;
        }
        ctx.beginPath();
        ctx.arc(m.x, m.y, 1.8 + m.z, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
  }

  /**
   * Moldura da arena (painel com a sombra grande) e a folha de projeto fina por baixo do vidro: nao mudam de um quadro
   * para o outro, entao ficam pintadas uma vez num canvas (a sombra gaussiana de 30 px era o item mais caro do quadro).
   * Refeito quando muda o tamanho, a densidade de pixels ou o capitulo.
   */
  buildArenaPanel() {
    const T = this.theme, k = this.s * this.dpr;
    const blur = 30 * k;
    const M = Math.ceil(blur * 1.6);
    const c = this.arenaCanvas || (this.arenaCanvas = document.createElement('canvas'));
    c.width = Math.ceil((W + FR * 2) * k + M * 2);
    c.height = Math.ceil((FLOOR_Y + FR + FB) * k + M * 2);
    const g = c.getContext('2d');
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, c.width, c.height);
    g.setTransform(k, 0, 0, k, M + FR * k, M + FR * k); // mundo (-FR, -FR) vai para (M, M)
    g.save();
    g.shadowColor = 'rgba(0,0,0,0.5)';
    g.shadowBlur = blur;
    const panel = g.createLinearGradient(0, 0, 0, FLOOR_Y);
    panel.addColorStop(0, T.panel[0]);
    panel.addColorStop(0.75, T.panel[1]);
    panel.addColorStop(1, T.panel[2]);
    g.fillStyle = panel;
    chamferRect(g, -FR, -FR, W + FR * 2, FLOOR_Y + FR + FB, 16);
    g.fill();
    g.restore();
    // folha de projeto continua sob o vidro: linhas de cada casa e de cada quarto, bem apagadas
    g.save();
    g.beginPath();
    g.rect(0, 0, W, FLOOR_Y);
    g.clip();
    g.lineWidth = 1 / this.s;
    g.strokeStyle = `rgba(${T.ink},0.022)`;
    g.beginPath();
    for (let x = CELL / 4; x < W; x += CELL / 4) if (Math.round(x) % CELL) { g.moveTo(x, 0); g.lineTo(x, FLOOR_Y); }
    for (let y = CELL / 4; y < FLOOR_Y; y += CELL / 4) if (Math.round(y) % CELL) { g.moveTo(0, y); g.lineTo(W, y); }
    g.stroke();
    g.strokeStyle = `rgba(${T.ink},0.05)`;
    g.beginPath();
    for (let x = CELL; x < W; x += CELL) { g.moveTo(x, 0); g.lineTo(x, FLOOR_Y); }
    for (let y = CELL; y < FLOOR_Y; y += CELL) { g.moveTo(0, y); g.lineTo(W, y); }
    g.stroke();
    g.restore();
    this.arenaPanel = { c, M, k };
  }

  drawArena(ctx, state) {
    // painel + grade fina (em cache)
    const T = this.theme;
    if (!this.arenaPanel) this.buildArenaPanel();
    const P = this.arenaPanel;
    const inv = 1 / P.k;
    ctx.drawImage(P.c, -FR - P.M * inv, -FR - P.M * inv, P.c.width * inv, P.c.height * inv);
    this.drawArenaMotif(ctx);
    if (this.sweep) {
      this.sweep.t += this.dt || 0.016;
      const p = this.sweep.t / 0.7;
      if (p >= 1) this.sweep = null;
      else {
        const y = -40 + p * (FLOOR_Y + 80);
        const sg = ctx.createLinearGradient(0, y - 60, 0, y + 10);
        sg.addColorStop(0, `${this.theme.light}0)`);
        sg.addColorStop(0.85, `${this.theme.light}${(0.22 * (1 - p * 0.5)).toFixed(3)})`);
        sg.addColorStop(1, `${this.theme.light}0)`);
        ctx.globalCompositeOperation = 'lighter';
        ctx.fillStyle = sg;
        ctx.fillRect(0, y - 60, W, 70);
        ctx.globalCompositeOperation = 'source-over';
      }
    }
    ctx.strokeStyle = T.edge;
    ctx.lineWidth = 1.5;
    chamferRect(ctx, -FR + 0.75, -FR + 0.75, W + FR * 2 - 1.5, FLOOR_Y + FR + FB - 1.5, 16);
    ctx.stroke();
    // os pulsos de neon da folha passam por baixo do vidro, mais fracos (a grade fina fica no cache do painel)
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, W, FLOOR_Y);
    ctx.clip();
    if (!this.reduced && this.bgGrid) {
      const m = this.bgGrid.step / (CELL * this.s);
      this.neon.draw(ctx, (i, j) => [i * CELL * m, j * CELL * m], CELL * m, 0.4, T.neon, this.sprites.glow(rgb(T.neon), 48));
    }
    ctx.restore();
    // pontos da grade (respiram com a onda da ultima explosao)
    const wv = this.wave;
    for (let r = 1; r <= CFG.SAFE_ROWS; r++) {
      for (let c = 1; c < COLS; c++) {
        let a = 0.1, sz = 2;
        if (wv) {
          const d = Math.hypot(c * CELL - wv.x, r * CELL - wv.y);
          const front = wv.t * 520;
          const k = Math.max(0, 1 - Math.abs(d - front) / 50) * (1 - wv.t / 0.6);
          a += k * 0.6;
          sz += k * 2.5;
        }
        ctx.fillStyle = `rgba(${T.dot},${a.toFixed(3)})`;
        ctx.fillRect(c * CELL - sz / 2, r * CELL - sz / 2, sz, sz);
      }
    }
    // (o progresso da limpeza fica na HUD: anel da gema no celular, barra no computador)
    // zona de lancamento (abaixo da linha de perigo), levemente mais escura
    ctx.fillStyle = 'rgba(24,4,8,0.35)';
    ctx.fillRect(0, DANGER_Y, W, FLOOR_Y - DANGER_Y);
    // trilhos das paredes (refletem)
    const rail = ctx.createLinearGradient(0, 0, 0, FLOOR_Y);
    const heat = Math.min(1, Math.max(0, (this.combo.shown - 4) / 20));
    const [rr, rg, rb] = T.rail;
    rail.addColorStop(0, `rgba(${Math.round(rr + (255 - rr) * heat)},${Math.round(rg + (200 - rg) * heat)},${Math.round(rb + (135 - rb) * heat)},${(0.75 + heat * 0.25).toFixed(2)})`);
    rail.addColorStop(1, `rgba(${Math.round(rr * 0.47)},${Math.round(rg * 0.5)},${Math.round(rb * 0.7)},0.6)`);
    ctx.strokeStyle = rail;
    ctx.lineWidth = 3;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-1.5, FLOOR_Y);
    ctx.lineTo(-1.5, -1.5);
    ctx.lineTo(W + 1.5, -1.5);
    ctx.lineTo(W + 1.5, FLOOR_Y);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(255,255,255,0.18)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0.5, FLOOR_Y);
    ctx.lineTo(0.5, 0.5);
    ctx.lineTo(W - 0.5, 0.5);
    ctx.lineTo(W - 0.5, FLOOR_Y);
    ctx.stroke();
    // brilho onde a bola bateu na parede
    ctx.globalCompositeOperation = 'lighter';
    for (const r of this.rails) {
      const a = 1 - r.t / 0.35;
      const len = 26 * (0.6 + a * 0.6);
      ctx.strokeStyle = r.c;
      ctx.globalAlpha = a * 0.9;
      ctx.lineWidth = 4;
      ctx.beginPath();
      if (r.side === 'top') { ctx.moveTo(r.x - len, -1.5); ctx.lineTo(r.x + len, -1.5); }
      else { const x = r.side === 'left' ? -1.5 : W + 1.5; ctx.moveTo(x, r.y - len); ctx.lineTo(x, r.y + len); }
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    // linha de coleta
    ctx.fillStyle = 'rgba(160,170,255,0.12)';
    ctx.fillRect(0, FLOOR_Y, W, 2);
    // linha de perigo
    const threat = this.clean ? 0 : state.threat || 0; // 0 nada, 1 perto, 2 a proxima descida perde
    const pulse = 0.5 + 0.5 * Math.sin(this.time * (threat === 2 ? 9 : 5));
    const col = threat === 2 ? INK.danger : threat === 1 ? INK.warn : '#ff5c8a';
    ctx.save();
    if (threat) {
      const gl = ctx.createLinearGradient(0, DANGER_Y - 26, 0, DANGER_Y + 4);
      gl.addColorStop(0, 'rgba(255,61,110,0)');
      gl.addColorStop(1, threat === 2 ? `rgba(255,61,110,${0.18 + pulse * 0.2})` : `rgba(255,181,71,${0.08 + pulse * 0.08})`);
      ctx.fillStyle = gl;
      ctx.fillRect(0, DANGER_Y - 26, W, 30);
    }
    if (threat && this.dim === 0) {
      // perto do fim a linha vira um laser: nucleo branco, cor forte, brilho tremulando e faiscas correndo
      const rgbc = threat === 2 ? '255,61,110' : '255,181,71';
      const flick = this.reduced ? 1 : 0.82 + 0.18 * Math.sin(this.time * 47) * Math.sin(this.time * 13);
      const gl = ctx.createLinearGradient(0, DANGER_Y - 12, 0, DANGER_Y + 12);
      gl.addColorStop(0, `rgba(${rgbc},0)`);
      gl.addColorStop(0.5, `rgba(${rgbc},${(0.32 * flick).toFixed(3)})`);
      gl.addColorStop(1, `rgba(${rgbc},0)`);
      ctx.globalCompositeOperation = 'lighter';
      ctx.fillStyle = gl;
      ctx.fillRect(0, DANGER_Y - 12, W, 24);
      ctx.strokeStyle = `rgba(${rgbc},${(0.95 * flick).toFixed(3)})`;
      ctx.lineWidth = threat === 2 ? 3.5 : 2.5;
      ctx.beginPath();
      ctx.moveTo(0, DANGER_Y);
      ctx.lineTo(W, DANGER_Y);
      ctx.stroke();
      ctx.strokeStyle = 'rgba(255,255,255,0.85)';
      ctx.lineWidth = 1;
      ctx.stroke();
      if (!this.reduced) {
        const gs = this.sprites.glow(rgb(threat === 2 ? '#ff3d6e' : '#ffb547'), 24);
        for (let k = 0; k < 3; k++) {
          const x = (this.time * (threat === 2 ? 220 : 140) + (k * W) / 3) % W;
          ctx.drawImage(gs, x - 12, DANGER_Y - 12, 24, 24);
        }
      }
      ctx.globalCompositeOperation = 'source-over';
    } else {
      ctx.strokeStyle = col;
      ctx.globalAlpha = 0.5 * (this.dim > 0 || this.clean ? 0 : 1);
      ctx.lineWidth = 2;
      ctx.setLineDash([10, 8]);
      ctx.lineDashOffset = -this.time * 18;
      ctx.beginPath();
      ctx.moveTo(4, DANGER_Y);
      ctx.lineTo(W - 4, DANGER_Y);
      ctx.stroke();
      ctx.setLineDash([]);
    }
    ctx.restore();
    // quantas descidas ate a linha (so quando esta perto)
    let lowRow = -1;
    for (const v of this.targets.values()) if (!v.dead && v.row > lowRow) lowRow = v.row;
    const left = CFG.SAFE_ROWS - 1 - lowRow;
    if (lowRow >= 0 && left >= 0 && left <= 2 && this.dim === 0 && !this.clean) {
      const col2 = left === 0 ? INK.danger : INK.warn;
      // 0: a proxima descida perde (escrito por extenso); 1-2: quantas descidas ainda cabem
      ctx.font = `700 13px ${FONT}`;
      const label = left === 0 ? this.lastRowLabel || 'Last row' : (this.rowsLabel || ((n) => `${n} rows`))(left);
      const tw = ctx.measureText(label).width;
      const cw = tw + 34;
      // etiqueta pendurada embaixo da linha (nunca cobre a ultima fileira de cristais), fundo opaco
      const ty0 = DANGER_Y + 5, th = 22;
      ctx.fillStyle = '#0c0a2c';
      chamferRect(ctx, 6, ty0, cw, th, 6);
      ctx.fill();
      ctx.strokeStyle = col2;
      ctx.lineWidth = 1.5;
      ctx.stroke();
      ctx.fillStyle = col2;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(label, 13, ty0 + th / 2 + 0.5);
      // seta para cima, apontando a linha
      const ax = 13 + tw + 11, ay = ty0 + th / 2;
      ctx.beginPath();
      ctx.moveTo(ax - 4, ay + 2.5);
      ctx.lineTo(ax + 4, ay + 2.5);
      ctx.lineTo(ax, ay - 3.5);
      ctx.closePath();
      ctx.fill();
    }
    // vinheta vermelha quando a proxima descida perde
    if (threat === 2) {
      // a vinheta bate junto com o coracao (tum-tum)
      const db = this.time - (this.beat ?? -9);
      const hb = Math.exp(-((db / 0.08) ** 2)) + 0.7 * Math.exp(-(((db - 0.2) / 0.08) ** 2));
      const a = Math.min(1, this.dangerT * 3) * (0.22 + (this.reduced ? 0.1 : 0.28 * hb));
      const vg = ctx.createLinearGradient(0, DANGER_Y - 140, 0, DANGER_Y);
      vg.addColorStop(0, 'rgba(255,40,90,0)');
      vg.addColorStop(1, `rgba(255,40,90,${a.toFixed(3)})`);
      ctx.fillStyle = vg;
      ctx.fillRect(0, DANGER_Y - 140, W, 140);
      for (const side of [0, 1]) {
        const sg = ctx.createLinearGradient(side ? W : 0, 0, side ? W - 36 : 36, 0);
        sg.addColorStop(0, `rgba(255,40,90,${(a * 0.8).toFixed(3)})`);
        sg.addColorStop(1, 'rgba(255,40,90,0)');
        ctx.fillStyle = sg;
        ctx.fillRect(side ? W - 36 : 0, 0, 36, FLOOR_Y);
      }
    }
    // zona de cancelar, so enquanto mira
    if (state.aiming) {
      const on = state.cancel;
      ctx.fillStyle = on ? 'rgba(255,80,120,0.16)' : 'rgba(255,255,255,0.035)';
      ctx.fillRect(0, LAUNCH_Y + 2, W, FLOOR_Y - LAUNCH_Y - 2 + FB);
      ctx.strokeStyle = on ? 'rgba(255,120,150,0.9)' : 'rgba(255,255,255,0.12)';
      ctx.setLineDash([6, 6]);
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(0, LAUNCH_Y + 2);
      ctx.lineTo(W, LAUNCH_Y + 2);
      ctx.stroke();
      ctx.setLineDash([]);
      if (on) {
        ctx.fillStyle = 'rgba(255,140,170,0.95)';
        ctx.font = `600 13px ${FONT}`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(`✕  ${state.cancelLabel || 'Release to cancel'}`, W / 2, FLOOR_Y + 5);
      }
    }
  }

  // ---------- alvos ----------

  drawTargets(ctx, state) {
    const S = this.sprites;
    const B = S.box;
    const k = CELL / S.S; // pixels de sprite -> mundo
    const size = B * k;
    const shadow = S.shadow();
    const dangerRow = CFG.SAFE_ROWS - 1;
    const aimTarget = state.aiming && state.preview && state.preview.target ? state.preview.target.id : 0;
    const balls = state.balls || [];
    ctx.save();
    ctx.beginPath();
    ctx.rect(-FR, -FR, W + FR * 2, FLOOR_Y + FR + FB);
    ctx.clip();
    // sombras
    for (const v of this.targets.values()) {
      if (v.gone) continue;
      const sc = this.spawnScale(v);
      if (sc <= 0) continue;
      ctx.globalAlpha = 0.85 * Math.min(1, sc) * (v.spawn >= 1 ? 1 : Math.max(0.15, v.spawn));
      ctx.drawImage(shadow, v.x - (size * sc) / 2, v.y + 5 - (size * sc) / 2, size * sc, size * sc);
    }
    ctx.globalAlpha = 1;
    for (const v of this.targets.values()) {
      if (v.gone) continue;
      let sc = this.spawnScale(v);
      if (sc <= 0) continue;
      const dropY = this.dropOffset(v);
      ctx.save();
      ctx.translate(v.x, v.y + dropY);
      // amassado: comprime na direcao do impacto, alarga no outro eixo
      const q = v.sqk * v.sqk * (this.reduced ? 0.06 : 0.16);
      let sx = sc, sy = sc;
      if (q > 0) {
        const ax = Math.abs(v.sqx), ay = Math.abs(v.sqy);
        if (ax + ay < 0.1) { sx *= 1 - q * 0.6; sy *= 1 - q * 0.6; }
        else {
          sx *= 1 - q * ax + q * 0.5 * ay;
          sy *= 1 - q * ay + q * 0.5 * ax;
          ctx.translate(-v.sqx * q * 14, -v.sqy * q * 14);
        }
      }
      // morrendo: fica claro, transparente e encolhe ate estilhacar (nunca parece solido sem colisor)
      let alpha = 1;
      // esperando a vez na cadeia: inteiro, esquentando ate estilhacar (a onda fica legivel)
      let charge = 0;
      if (v.dead) {
        const span = Math.max(0.01, v.shatterAt - (v.killAt ?? v.shatterAt));
        charge = clamp(1 - (v.shatterAt - this.time) / span, 0, 1);
        if (!this.reduced) ctx.translate((Math.random() - 0.5) * 2 * charge, (Math.random() - 0.5) * 2 * charge);
        const p = charge * charge;
        sx *= 1 + p * 0.12;
        sy *= 1 + p * 0.12;
      }
      // o ultimo cristal da rajada pulsa (alvo obvio)
      const lone = this.loneId === v.id && !v.dead && !this.reduced;
      if (lone) {
        const b = 1 + 0.08 * (0.5 + 0.5 * Math.sin(this.time * Math.PI * 5));
        sx *= b;
        sy *= b;
      }
      // perigo: treme de leve
      const inDanger = !v.dead && v.row >= dangerRow;
      if (inDanger && !this.reduced) ctx.translate(Math.sin(this.time * 40 + v.phase) * 0.8, 0);
      ctx.scale(sx, sy);
      ctx.globalAlpha = alpha;
      const spr = S.forTarget(v);
      ctx.drawImage(spr, -size / 2, -size / 2, size, size);
      if (!v.dead && !this.reduced) this.drawMaterial(ctx, v);
      // nucleo pulsando
      if (v.type === 'core' && !v.dead) {
        ctx.globalCompositeOperation = 'lighter';
        const hot = v.hp <= 1;
        const p = 0.55 + 0.45 * Math.sin(this.time * (hot ? 11 : 4.2) + v.phase);
        ctx.globalAlpha = (hot ? 0.55 : 0.35) + p * 0.4;
        const gl = S.glow(rgb(hot ? '#ffb347' : '#ff9f2e'), 48);
        const gr = CELL * ((hot ? 0.4 : 0.32) + p * (hot ? 0.12 : 0.08));
        ctx.drawImage(gl, -gr, -gr, gr * 2, gr * 2);
        ctx.globalCompositeOperation = 'source-over';
        ctx.globalAlpha = 1;
      }
      // rachaduras (no reforcado, a moldura perde placas)
      if (v.stage > 0 && v.type === 'reinforced') this.drawPlates(ctx, v);
      if (v.stage > 0 && !v.dead) this.drawCracks(ctx, v);
      // luz das bolas que passam perto (o lado virado para a bola acende)
      if (!v.dead && balls.length && !this.reduced) this.drawBallLight(ctx, v, balls, sx, sy);
      // brilho ocioso: uma estrela passa pela gema
      if (v.shine > 0 && !v.dead) {
        const k2 = v.shine;
        const a = Math.sin(k2 * Math.PI);
        const sx2 = (0.25 - k2 * 0.5) * CELL, sy2 = (-0.2 + k2 * 0.05) * CELL;
        ctx.globalCompositeOperation = 'lighter';
        ctx.globalAlpha = a * 0.9;
        star4(ctx, sx2, sy2, CELL * 0.16 * (0.6 + a * 0.6), '#ffffff');
        ctx.globalCompositeOperation = 'source-over';
        ctx.globalAlpha = 1;
      }
      // flash branco
      if (v.dead && !v.gone) {
        // esquenta em ambar (nunca vira um bloco branco); branco so no ultimo instante
        // mantem a cor da gema: rachaduras acendem, aro interno laranja e brilho que sobe ate estourar
        const cyan = v.chargeTint === '#7cf7ff';
        this.drawCracks(ctx, v, cyan ? '#bff9ff' : '#ffc86b', charge);
        ctx.globalCompositeOperation = 'lighter';
        ctx.globalAlpha = 0.06 + charge * 0.3;
        ctx.drawImage(S.white(v.type, v.chargeTint || '#ffb347'), -size / 2, -size / 2, size, size);
        ctx.globalCompositeOperation = 'source-over';
        ctx.globalAlpha = 1;
        ctx.strokeStyle = cyan ? '#7cf7ff' : '#ff9a3c';
        ctx.lineWidth = 2;
        drawOct(ctx, CELL * 0.41);
        ctx.stroke();
        ctx.strokeStyle = cyan ? '#bff9ff' : '#ffd36e';
        ctx.lineWidth = 1 + charge * 2;
        drawOct(ctx, CELL * 0.47);
        ctx.stroke();
      }
      const fl = v.dead ? v.flash * 0.5 : Math.max(v.flash, v.lit * 0.5);
      if (fl > 0) {
        ctx.globalCompositeOperation = 'lighter';
        ctx.globalAlpha = Math.min(1, fl) * (v.dead ? 0.85 : 0.6);
        ctx.drawImage(S.white(v.type), -size / 2, -size / 2, size, size);
        ctx.globalCompositeOperation = 'source-over';
      }
      ctx.globalAlpha = 1;
      // destaque do primeiro alvo da mira
      if (v.id === aimTarget && !v.dead) {
        const lk = 1 + 0.18 * (1 - easeOutCubic(this.lockT));
        ctx.save();
        ctx.scale(lk / sx, lk / sy);
        ctx.strokeStyle = 'rgba(255,255,255,0.85)';
        ctx.lineWidth = 2;
        ctx.setLineDash([6, 5]);
        ctx.lineDashOffset = -this.time * 20;
        drawOct(ctx, CELL * 0.52);
        ctx.stroke();
        ctx.setLineDash([]);
        // cantoneiras
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 2.5;
        const q = CELL * 0.6, k3 = CELL * 0.16;
        for (const [ax, ay] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
          ctx.beginPath();
          ctx.moveTo(ax * q, ay * (q - k3));
          ctx.lineTo(ax * q, ay * q);
          ctx.lineTo(ax * (q - k3), ay * q);
          ctx.stroke();
        }
        ctx.restore();
      }
      if (lone) {
        ctx.strokeStyle = `rgba(255,255,255,${(0.55 + 0.35 * Math.sin(this.time * Math.PI * 5)).toFixed(3)})`;
        ctx.lineWidth = 2.5;
        drawOct(ctx, CELL * 0.5);
        ctx.stroke();
      }
      if (inDanger) {
        const p = 0.5 + 0.5 * Math.sin(this.time * 8);
        ctx.strokeStyle = `rgba(255,61,110,${0.55 + p * 0.45})`;
        ctx.lineWidth = 3;
        drawOct(ctx, CELL * 0.47);
        ctx.stroke();
      }
      ctx.restore();
      if (!v.dead || v.prevHp > 0) {
        ctx.save();
        ctx.translate(0, dropY);
        if (v.dead) ctx.globalAlpha = 0.7;
        this.drawHp(ctx, v, sc);
        if (this.symbols && !v.dead) this.drawSymbol(ctx, v);
        ctx.restore();
      }
      if (inDanger) this.drawDangerMark(ctx, v);
    }
    ctx.restore();
  }

  /** Um cristal sobrando na rajada: o resto escurece um pouco e ele ganha um brilho girando. */
  /** Vida dentro da gema: duas manchas de luz refratada passeando e dois pontinhos de poeira cintilando. */
  drawMaterial(ctx, v) {
    if (v.type === 'core') return;
    const g = v.type === 'reinforced' ? armorGemFor(v.maxHp) : gemFor(v.maxHp);
    const R = v.type === 'reinforced' ? 0.1 : 0.16;
    const t = this.time, ph = v.phase;
    ctx.globalCompositeOperation = 'lighter';
    const gl = this.sprites.glow(rgb(g.light), 32);
    const r = CELL * (v.type === 'reinforced' ? 0.14 : 0.2);
    ctx.globalAlpha = 0.16;
    for (let k = 0; k < 2; k++) {
      const x = Math.sin(t * (0.5 + k * 0.23) + ph * (1 + k)) * CELL * R;
      const y = Math.cos(t * (0.41 + k * 0.17) + ph * 1.7 + k) * CELL * R;
      ctx.drawImage(gl, x - r, y - r, r * 2, r * 2);
    }
    ctx.fillStyle = '#ffffff';
    for (let k = 0; k < 2; k++) {
      const a = Math.max(0, Math.sin(t * (1.3 + k * 0.7) + ph * 3 + k * 2));
      if (a < 0.05) continue;
      ctx.globalAlpha = a * 0.75;
      const x = (((ph * 97 + k * 31) % 1) - 0.5) * CELL * 0.5;
      const y = (((ph * 53 + k * 17) % 1) - 0.5) * CELL * 0.5;
      ctx.fillRect(x - 0.8, y - 0.8, 1.6, 1.6);
    }
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
  }

  /** A bola mais perto ilumina o cristal: brilho na cor dela do lado virado para ela e um fio de luz na borda. */
  drawBallLight(ctx, v, balls, sx, sy) {
    const RAD = CELL * 2.2;
    let best = null, bd = RAD;
    for (const b of balls) {
      const d = Math.hypot(b.rx - v.x, b.ry - v.y);
      if (d < bd) { bd = d; best = b; }
    }
    if (!best) return;
    const k = Math.pow(1 - bd / RAD, 1.6);
    // reflexo correndo na faceta quando passa bem perto
    if (bd < CELL * 0.95 && v.shine <= 0 && this.time > v.shineCd) {
      v.shine = 1;
      v.shineCd = this.time + 0.9;
    }
    const halo = this.ballHalo(best.id, best.pulse);
    const col = halo.startsWith('#') ? halo : '#cfe8ff';
    const lx = (best.rx - v.x) / sx, ly = (best.ry - v.y) / sy;
    ctx.save();
    drawOct(ctx, CELL * 0.46);
    ctx.clip();
    ctx.globalCompositeOperation = 'lighter';
    const g = ctx.createRadialGradient(lx, ly, 2, lx, ly, CELL * 1.15);
    g.addColorStop(0, hexA(col, (0.85 * k).toFixed(3)));
    g.addColorStop(1, hexA(col, 0));
    ctx.fillStyle = g;
    ctx.fillRect(-CELL / 2, -CELL / 2, CELL, CELL);
    ctx.restore();
    const d = Math.hypot(lx, ly) || 1;
    const ux = lx / d, uy = ly / d;
    const lg = ctx.createLinearGradient(ux * CELL * 0.5, uy * CELL * 0.5, -ux * CELL * 0.3, -uy * CELL * 0.3);
    lg.addColorStop(0, `rgba(255,255,255,${Math.min(1, 1.2 * k).toFixed(3)})`);
    lg.addColorStop(0.6, 'rgba(255,255,255,0)');
    ctx.globalCompositeOperation = 'lighter';
    ctx.strokeStyle = lg;
    ctx.lineWidth = 2.6;
    drawOct(ctx, CELL * 0.45);
    ctx.stroke();
    ctx.globalCompositeOperation = 'source-over';
  }

  drawSpotlight(ctx, state) {
    if (state.phase !== 'VOLLEY' || this.reduced) return;
    let last = null, n = 0;
    for (const v of this.targets.values()) if (!v.dead) { last = v; n++; }
    if (n !== 1 || this.targets.size < 4) return;
    const g = ctx.createRadialGradient(last.x, last.y, CELL * 1.2, last.x, last.y, CELL * 4);
    g.addColorStop(0, 'rgba(6,6,30,0)');
    g.addColorStop(1, 'rgba(6,6,30,0.65)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, FLOOR_Y);
    ctx.save();
    ctx.translate(last.x, last.y);
    ctx.rotate(this.time * 1.2);
    // cantoneiras ambar girando em volta (mesma linguagem da mira)
    const pz = 1 + 0.06 * Math.sin(this.time * 7);
    ctx.strokeStyle = '#ffd36e';
    ctx.lineWidth = 2.5;
    const q = CELL * 0.62 * pz, k3 = CELL * 0.2;
    for (const [ax, ay] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
      ctx.beginPath();
      ctx.moveTo(ax * q, ay * (q - k3));
      ctx.lineTo(ax * q, ay * q);
      ctx.lineTo(ax * (q - k3), ay * q);
      ctx.stroke();
    }
    ctx.restore();
  }

  /** Vitoria: um segmento de luz corre uma vez em volta da moldura. */
  drawTrace(ctx) {
    if (!this.trace || this.reduced) return;
    const f = Math.min(1, this.trace.t / 0.6);
    const P = 2 * (W + FLOOR_Y);
    const head = f * P;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.strokeStyle = '#fff3c4';
    ctx.lineCap = 'round';
    for (let k = 0; k < 12; k++) {
      const d0 = head - k * 6, d1 = d0 - 6;
      if (d1 < 0) break;
      const a = (1 - k / 12) * (1 - Math.max(0, f - 0.85) / 0.15);
      ctx.globalAlpha = a;
      ctx.lineWidth = 4 - k * 0.25;
      const [x0, y0] = perimeter(d0), [x1, y1] = perimeter(d1);
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.lineTo(x1, y1);
      ctx.stroke();
    }
    ctx.restore();
  }

  spawnScale(v) {
    if (v.spawn >= 1) return 1;
    if (v.spawn <= 0) return 0;
    return this.reduced ? easeOutBack(v.spawn) : 0.85 + 0.15 * Math.min(1, v.spawn * 2);
  }

  /** Entrada da fase: cada cristal cai do alto e quica no lugar. */
  dropOffset(v) {
    if (v.spawn >= 1 || v.spawn <= 0 || this.reduced) return 0;
    return -(1 - easeOutBounce(v.spawn)) * (v.y + CELL);
  }

  /** Reforcado: a cada estagio uma placa da moldura cai (fica a estrutura escura por baixo). */
  drawPlates(ctx, v) {
    const outer = octagon(0.46, 0.12), inner = octagon(0.29, 0.075);
    const order = v.cracks.order || (v.cracks.order = [0, 4, 2, 6, 1, 5, 3, 7].map((k) => (k + v.id) % 8));
    const lost = Math.min(8, v.stage * 2);
    for (let n = 0; n < lost; n++) {
      const i = order[n], j = (i + 1) % 8;
      const grow = n >= lost - 2 ? easeOutCubic(v.stageT) : 1;
      ctx.globalAlpha = grow;
      ctx.beginPath();
      ctx.moveTo(outer[i][0] * CELL, outer[i][1] * CELL);
      ctx.lineTo(outer[j][0] * CELL, outer[j][1] * CELL);
      ctx.lineTo(inner[j][0] * CELL, inner[j][1] * CELL);
      ctx.lineTo(inner[i][0] * CELL, inner[i][1] * CELL);
      ctx.closePath();
      ctx.fillStyle = '#1b1f4a';
      ctx.fill();
      ctx.strokeStyle = 'rgba(160,170,230,0.35)';
      ctx.lineWidth = 1;
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }

  drawCracks(ctx, v, ember = null, heat = 0) {
    // ember: cristal condenado na cadeia (todas as rachaduras acesas nessa cor)
    const n = ember ? 3 : v.stage;
    ctx.save();
    // recorta na gema (no reforcado, so na gema do meio: a moldura de aco nao racha)
    const h = v.type === 'reinforced' ? 0.28 : 0.43;
    const pts = octagon(h, h * 0.28);
    ctx.beginPath();
    pts.forEach(([x, y], i) => (i ? ctx.lineTo(x * CELL, y * CELL) : ctx.moveTo(x * CELL, y * CELL)));
    ctx.closePath();
    ctx.clip();
    const sc = v.type === 'reinforced' ? 0.62 : 1;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    const glowCol = this.targetColor(v);
    for (let s = 0; s < n; s++) {
      const grow = s === n - 1 && !ember ? easeOutCubic(v.stageT) : 1;
      for (const line of v.cracks[s]) {
        const segs = line.length - 1;
        const upto = segs * grow;
        const trace = (ox, oy) => {
          ctx.beginPath();
          for (let i = 0; i <= Math.ceil(upto); i++) {
            const p = line[Math.min(i, segs)];
            let x = p[0], y = p[1];
            if (i > upto && i > 0) {
              const a = line[i - 1], f = upto - (i - 1);
              x = a[0] + (p[0] - a[0]) * f;
              y = a[1] + (p[1] - a[1]) * f;
            }
            if (i === 0) ctx.moveTo(x * CELL * sc + ox, y * CELL * sc + oy); else ctx.lineTo(x * CELL * sc + ox, y * CELL * sc + oy);
          }
        };
        trace(0, 0);
        ctx.strokeStyle = ember ? 'rgba(14,8,40,0.45)' : 'rgba(14,8,40,0.75)';
        ctx.lineWidth = 2.6;
        ctx.stroke();
        if (ember || (n === 3 && !v.dead && v.type === 'common')) {
          ctx.globalCompositeOperation = 'lighter';
          ctx.strokeStyle = ember || glowCol;
          ctx.globalAlpha = ember ? 0.55 + 0.45 * heat : 0.35 + 0.25 * Math.sin(this.time * 7 + v.phase);
          ctx.lineWidth = ember ? 2.2 : 1.6;
          ctx.stroke();
          ctx.globalAlpha = 1;
          ctx.globalCompositeOperation = 'source-over';
        }
        if (ember) continue;
        trace(1, 1);
        ctx.strokeStyle = 'rgba(255,255,255,0.65)';
        ctx.lineWidth = 1.2;
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  /** A plaquinha e o numero compartilham o cache para evitar medir e pintar texto a cada quadro. */
  drawLabel(ctx, str, x, y, size, fill) {
    if (!this.fontOk) this.fontOk = !!(document.fonts && document.fonts.check('700 20px "Chakra Petch"'));
    const k = this.s * this.dpr;
    if (!this.fontOk || size > 44 || size < 6) {
      paintHpBadge(ctx, str, x, y, size, fill);
      return;
    }
    const B = Math.max(8, Math.round(size / 2) * 2); // tamanhos de 2 em 2: a animacao de "pop" reaproveita poucos canvases
    const key = `${str}|${B}|${fill}`;
    const cache = this.txtCache || (this.txtCache = new Map());
    let e = cache.get(key);
    if (!e) {
      const wW = Math.ceil(B * hpBadgeAspect(str) + 4), hW = Math.ceil(B + 4);
      const c = document.createElement('canvas');
      c.width = Math.ceil(wW * k);
      c.height = Math.ceil(hW * k);
      const g = c.getContext('2d');
      g.scale(c.width / wW, c.height / hW);
      paintHpBadge(g, str, wW / 2, hW / 2, B, fill);
      e = { c, wW, hW };
      cache.set(key, e);
    }
    const r = size / B;
    ctx.drawImage(e.c, x - (e.wW * r) / 2, y - (e.hW * r) / 2, e.wW * r, e.hW * r);
  }

  drawHp(ctx, v, sc) {
    const str = String(v.dead ? v.prevHp : v.hp);
    const base = 22 * Math.min(this.labelK || 1, 1.2);
    const size = sc * Math.min(base * (1 + 0.16 * v.pop * v.pop), CELL * 0.82 / hpBadgeAspect(str));
    const y = v.y + CELL * 0.19 * sc;
    this.drawLabel(ctx, str, v.x, y, size, v.pop > 0.3 || v.dead ? '#ffe689' : '#ffffff');
  }

  /** Modo para daltonicos: cada cor de gema ganha um simbolo no canto (forma, nao cor, diz a faixa de vida). */
  drawSymbol(ctx, v) {
    if (v.type === 'core') return;
    const k = v.type === 'reinforced' ? 6 + armorTier(v.maxHp) : gemIndex(v.maxHp);
    const x = v.x + CELL * 0.27, y = v.y - CELL * 0.27, r = 5.2;
    ctx.save();
    ctx.translate(x, y);
    ctx.fillStyle = '#ffffff';
    ctx.strokeStyle = 'rgba(12,8,40,0.95)';
    ctx.lineWidth = 2.6;
    ctx.lineJoin = 'round';
    ctx.beginPath();
    const poly = (n, rr, rot = -Math.PI / 2) => { for (let i = 0; i < n; i++) { const a = rot + (i * Math.PI * 2) / n; if (i) ctx.lineTo(Math.cos(a) * rr, Math.sin(a) * rr); else ctx.moveTo(Math.cos(a) * rr, Math.sin(a) * rr); } ctx.closePath(); };
    switch (k) {
      case 1: ctx.arc(0, 0, r * 0.8, 0, Math.PI * 2); break; // circulo
      case 2: poly(3, r); break; // triangulo
      case 3: ctx.rect(-r * 0.75, -r * 0.75, r * 1.5, r * 1.5); break; // quadrado
      case 4: poly(4, r, 0); break; // losango
      case 5: for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + (i * Math.PI) / 5, rr = i % 2 ? r * 0.45 : r; if (i) ctx.lineTo(Math.cos(a) * rr, Math.sin(a) * rr); else ctx.moveTo(Math.cos(a) * rr, Math.sin(a) * rr); } ctx.closePath(); break; // estrela
      case 6: poly(6, r); break; // hexagono
      default: { // reforcados: barras (1, 2 ou 3)
        const n = k - 5;
        for (let i = 0; i < n; i++) ctx.rect(-r + i * 3.6, -r * 0.8, 2.4, r * 1.6);
      }
    }
    ctx.stroke();
    ctx.fill();
    ctx.restore();
  }

  drawDangerMark(ctx, v) {
    const p = (this.time * 1.6) % 1;
    ctx.fillStyle = `rgba(255,61,110,${0.9 - p * 0.6})`;
    const x = v.x, y = v.y + CELL * 0.5 + 4 + p * 6;
    ctx.beginPath();
    ctx.moveTo(x - 6, y);
    ctx.lineTo(x + 6, y);
    ctx.lineTo(x, y + 6);
    ctx.closePath();
    ctx.fill();
  }

  // ---------- mira ----------

  drawGuide(ctx, state) {
    const pv = state.preview;
    const pts = pv.pts;
    const clampTint = state.clamped;
    const tt = pv.target;
    const col = state.pulseArmed ? '140,240,255' : clampTint ? '255,190,120' : tt && tt.type === 'core' ? '255,214,140' : '220,230,255';
    // pontos animados que andam no sentido do disparo
    const gap = 15;
    let carried = (this.time * 60) % gap;
    let total = 0;
    const segLens = [];
    for (let i = 1; i < pts.length; i++) segLens.push(Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
    const totalLen = segLens.reduce((a, b) => a + b, 0);
    const firstLen = segLens[0] || 0;
    for (let i = 1; i < pts.length; i++) {
      const [x0, y0] = pts[i - 1];
      const [x1, y1] = pts[i];
      const len = segLens[i - 1];
      for (let d = carried; d < len; d += gap) {
        const f = d / len;
        const x = x0 + (x1 - x0) * f, y = y0 + (y1 - y0) * f;
        const along = total + d;
        let a = 0.95;
        if (i >= 2) a = 0.95 * (1 - (along - firstLen) / Math.max(1, totalLen - firstLen)) + 0.12;
        if (along < 26) a *= along / 26;
        ctx.fillStyle = `rgba(${col},${a.toFixed(3)})`;
        ctx.beginPath();
        // pontos maiores perto do lancador, menores longe
        const rr = (i >= 2 ? 2.1 : 3.4 - Math.min(1.2, along / 420));
        ctx.arc(x, y, rr, 0, Math.PI * 2);
        ctx.fill();
      }
      carried = gap - ((len - carried) % gap);
      if (carried >= gap) carried -= gap;
      total += len;
    }
    // bola fantasma no ponto de contato (mostra o raio real da bola)
    const end = pts[pts.length - 1];
    if (pv.end === 'target' || pv.end === 'wall') {
      ctx.strokeStyle = `rgba(${col},0.9)`;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(end[0], end[1], BALL_R, 0, Math.PI * 2);
      ctx.stroke();
    }
    if (pts.length > 2) {
      // marca do ricochete
      const b = pts[1];
      ctx.strokeStyle = `rgba(${col},0.55)`;
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.arc(b[0], b[1], BALL_R, 0, Math.PI * 2);
      ctx.stroke();
    }
    // limite de 15 graus: marca no chao
    if (clampTint) {
      const [c0, s0] = cosSinCd(state.aimCd);
      ctx.strokeStyle = 'rgba(255,190,120,0.9)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(LAUNCH_X + c0 * 40, LAUNCH_Y - s0 * 40);
      ctx.lineTo(LAUNCH_X + c0 * 56, LAUNCH_Y - s0 * 56);
      ctx.stroke();
    }
    // area de explosao prevista
    const t = pv.target;
    const cells = [];
    let fill = null, stroke = null;
    if (state.pulseArmed && t) {
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) cells.push([t.col + dx, t.row + dy]);
      fill = 'rgba(92,242,255,0.14)';
      stroke = '#5cf2ff';
    } else if (t && t.type === 'core' && t.hp <= 1) {
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if (dx || dy) cells.push([t.col + dx, t.row + dy]);
      fill = 'rgba(255,170,60,0.12)';
      stroke = '#ffc14d';
    } else if (t && t.type === 'core') {
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if (dx || dy) cells.push([t.col + dx, t.row + dy]);
      fill = 'rgba(255,170,60,0.06)';
      stroke = 'rgba(255,193,77,0.5)';
    }
    if (cells.length && t) {
      const p = 0.7 + 0.3 * Math.sin(this.time * 6);
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      for (const [c, r] of cells) {
        if (c < 0 || c >= COLS || r < 0) continue;
        ctx.fillStyle = fill;
        chamferRect(ctx, c * CELL + 3, r * CELL + 3, CELL - 6, CELL - 6, 9);
        ctx.fill();
      }
      ctx.globalCompositeOperation = 'source-over';
      const c0 = Math.max(0, t.col - 1), c1 = Math.min(COLS - 1, t.col + 1), r0 = Math.max(0, t.row - 1), r1 = t.row + 1;
      ctx.strokeStyle = stroke;
      ctx.globalAlpha = p;
      ctx.lineWidth = 2.5;
      ctx.shadowColor = stroke;
      ctx.shadowBlur = 10 * this.s * this.dpr;
      chamferRect(ctx, c0 * CELL + 3, r0 * CELL + 3, (c1 - c0 + 1) * CELL - 6, (r1 - r0 + 1) * CELL - 6, 14);
      ctx.stroke();
      ctx.restore();
    }
  }


  drawHint(ctx, state) {
    // dedo fantasma ensinando a arrastar
    const h = state.hint;
    const t = (this.time % 2.4) / 2.4;
    if (t > 0.85) return;
    const p = easeInOut(Math.min(1, t / 0.7));
    const ax = LAUNCH_X + 6, ay = LAUNCH_Y - 70;
    const bx = h.x, by = h.y;
    const x = lerp(ax, bx, p), y = lerp(ay, by, p);
    const [c, s] = [bx - LAUNCH_X, by - LAUNCH_Y];
    const len = Math.hypot(c, s);
    ctx.strokeStyle = `rgba(220,230,255,${0.4 * p})`;
    ctx.setLineDash([3, 9]);
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(LAUNCH_X, LAUNCH_Y);
    ctx.lineTo(LAUNCH_X + (c / len) * len * p * 1.2, LAUNCH_Y + (s / len) * len * p * 1.2);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = 'rgba(255,255,255,0.22)';
    ctx.beginPath();
    ctx.arc(x, y, 16 + Math.sin(this.time * 8) * 1.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.7)';
    ctx.lineWidth = 2;
    ctx.stroke();
  }

  // ---------- lancador ----------

  drawLauncher(ctx, state) {
    const L = this.launcher;
    const skin = this.skin;
    const [c, s] = cosSinCd(Math.round(L.ang));
    const armed = L.armed > 0.5;
    const accent = armed ? '#7fe9ff' : skin.launcher;
    const breath = this.reduced ? 0 : Math.sin(this.time * 2.2) * 0.012;
    const hop = L.hop || 0;
    const R = 36; // raio da cupula
    const cy = -11; // centro do olho / pivo do cano (o lancamento sai daqui)
    ctx.save();
    ctx.translate(LAUNCH_X, FLOOR_Y + 2 - Math.sin(hop * Math.PI) * 6);
    // brilho de carga / armado
    if (L.charge > 0.02 || L.armed > 0.02) {
      ctx.globalCompositeOperation = 'lighter';
      const gl = this.sprites.glow(rgb(accent), 64);
      const r = 54 + L.charge * 12 + Math.sin(this.time * 10) * 2 * L.charge;
      ctx.globalAlpha = 0.28 * L.charge + 0.4 * L.armed;
      ctx.drawImage(gl, -r, cy - r, r * 2, r * 2);
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'source-over';
    }
    // anel de municao: 10 marcas que apagam quando as bolas saem e acendem quando voltam
    if (state.phase === 'VOLLEY') {
      const shown = L.ready + this.collected;
      for (let i = 0; i < CFG.BALLS; i++) {
        const an = Math.PI * (1.07 + (i / (CFG.BALLS - 1)) * 0.86);
        const on = i < shown;
        ctx.fillStyle = on ? (armed && i === 0 ? '#7fe9ff' : 'rgba(225,230,255,0.92)') : 'rgba(120,130,200,0.25)';
        ctx.beginPath();
        ctx.arc(Math.cos(an) * (R + 9), Math.sin(an) * (R + 9), on ? 2.4 : 1.7, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    if (armed && !this.reduced && Math.random() < 0.3) {
      const an = Math.PI * (1 + Math.random());
      this.fx.spark(LAUNCH_X + Math.cos(an) * R, FLOOR_Y + Math.sin(an) * R * 0.8, Math.cos(an) * 60, Math.sin(an) * 60 - 30, '#7fe9ff', 0.3, 1.6);
    }
    // o corpo todo inclina um pouco para o lado da mira
    ctx.rotate(this.reduced ? 0 : c * 0.07);
    // cano conico, girando no centro do olho (desenhado antes da cupula: nasce de dentro dela)
    ctx.save();
    ctx.translate(0, cy);
    ctx.rotate(Math.atan2(-s, c) + Math.PI / 2);
    const rec = (this.reduced ? 2 : 6) * easeOutCubic(L.recoil);
    ctx.translate(0, rec);
    const b0 = 11, b1 = 7.5, len = 48;
    const bg = ctx.createLinearGradient(-b0, 0, b0, 0);
    bg.addColorStop(0, '#2c3170');
    bg.addColorStop(0.42, '#d3d8ff');
    bg.addColorStop(1, '#23285e');
    ctx.fillStyle = bg;
    ctx.beginPath();
    ctx.moveTo(-b0, 0);
    ctx.lineTo(-b1, -len);
    ctx.lineTo(b1, -len);
    ctx.lineTo(b0, 0);
    ctx.closePath();
    ctx.fill();
    // faixa de energia no cano
    ctx.fillStyle = accent;
    ctx.globalAlpha = 0.55 + 0.45 * Math.max(L.charge, L.armed);
    ctx.beginPath();
    ctx.moveTo(-3.6, -13);
    ctx.lineTo(-2.6, -len + 7);
    ctx.lineTo(2.6, -len + 7);
    ctx.lineTo(3.6, -13);
    ctx.closePath();
    ctx.fill();
    ctx.globalAlpha = 1;
    // boca: anel na cor do visual
    ctx.fillStyle = accent;
    roundRect(ctx, -b1 - 3, -len - 4, (b1 + 3) * 2, 7, 2.5);
    ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.7)';
    roundRect(ctx, -b1 - 1.5, -len - 3.2, (b1 + 1.5) * 2, 2, 1);
    ctx.fill();
    if (L.flash > 0) {
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = L.flash;
      const gl = this.sprites.glow(rgb('#ffffff'), 32);
      ctx.drawImage(gl, -20, -len - 24, 40, 40);
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'source-over';
    }
    ctx.restore();
    // cupula
    const squash = 1 + L.absorb * 0.08 - easeOutCubic(L.recoil) * 0.04 + breath + hop * 0.06;
    ctx.scale(1 / squash, squash);
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = 0.5;
    const rimGlow = this.sprites.glow(rgb(accent), 48);
    ctx.drawImage(rimGlow, -R * 1.5, -R * 1.25, R * 3, R * 2);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    const dg = ctx.createLinearGradient(0, -R, 0, 0);
    dg.addColorStop(0, '#6068c4');
    dg.addColorStop(0.55, '#2c3278');
    dg.addColorStop(1, '#171a4a');
    ctx.fillStyle = dg;
    ctx.beginPath();
    ctx.arc(0, 0, R, Math.PI, 0);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = '#c9c2ff';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(0, 0, R, Math.PI, 0);
    ctx.stroke();
    // fora da arena (logo, cartoes): luz de contorno para a cupula escura nao sumir no fundo escuro
    if (L.rim) {
      ctx.save();
      ctx.strokeStyle = L.rim;
      ctx.lineWidth = 2;
      ctx.shadowColor = L.rim;
      ctx.shadowBlur = 10 * (ctx.getTransform().a || 1);
      ctx.beginPath();
      ctx.arc(0, 0, R + 2.4, Math.PI * 1.02, Math.PI * 1.98);
      ctx.stroke();
      ctx.restore();
    }
    // aro de cristal por dentro da cupula
    ctx.strokeStyle = accent;
    ctx.globalAlpha = 0.8;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(0, 0, R - 4, Math.PI * 1.08, Math.PI * 1.92);
    ctx.stroke();
    ctx.globalAlpha = 1;
    this.drawFace(ctx, L, state, accent);
    // olho: brilha conforme a municao; vazio vira brasa
    const ammo = state.phase === 'VOLLEY' ? (L.ready + this.collected) / CFG.BALLS : 1;
    ctx.fillStyle = '#0d1033';
    ctx.beginPath();
    ctx.arc(0, cy, 13, 0, Math.PI * 2);
    ctx.fill();
    const ready = L.ready > 0 && state.phase !== 'WON';
    if (ready) this.drawBall(ctx, 0, cy, armed ? 'pulse' : 0, 1.15, false, 0, 0, 0, true);
    else {
      // olho vazio: azul-escuro com aro ciano que acende conforme as bolas voltam
      ctx.fillStyle = '#1a2060';
      ctx.beginPath();
      ctx.arc(0, cy, 9, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = `rgba(127,233,255,${(0.25 + ammo * 0.5).toFixed(3)})`;
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }
    ctx.restore();
    // contador unico: bolas a sair; depois, bolas voltando (sobe uma a uma)
    const back = state.phase === 'VOLLEY' && L.ready === 0 && this.collected > 0;
    const n = state.phase === 'VOLLEY' ? (L.ready > 0 ? L.ready : this.collected) : CFG.BALLS;
    if (!this.clean && (state.phase === 'READY' || (state.phase === 'VOLLEY' && n > 0))) {
      const bump = back ? 1 + L.absorb * 0.25 : 1;
      // do lado oposto ao cano quando a mira desce para a direita (nunca encosta no cano)
      const flip = L.ang < 4000;
      ctx.save();
      ctx.translate(flip ? LAUNCH_X - R - 14 : LAUNCH_X + R + 14, FLOOR_Y - 10);
      ctx.scale(bump * (this.labelK || 1), bump * (this.labelK || 1));
      ctx.font = `700 18px ${FONT}`;
      ctx.textAlign = flip ? 'right' : 'left';
      ctx.textBaseline = 'middle';
      ctx.lineJoin = 'round';
      ctx.lineWidth = 4;
      ctx.strokeStyle = 'rgba(10,8,40,0.9)';
      // saindo: "×N" (municao); voltando: "N/10" em ciano com seta para baixo (nao parece municao)
      const label = back ? `${n}/${CFG.BALLS}` : `×${n}`;
      if (back) ctx.font = `700 16px ${FONT}`;
      ctx.strokeText(label, 0, 0);
      ctx.fillStyle = back ? (n >= CFG.BALLS ? '#ffd36e' : '#7fe9ff') : '#eef0ff';
      ctx.fillText(label, 0, 0);
      ctx.restore();
    }
  }

  /** O lancador e o mascote: dois olhos que seguem a mira, piscam e reagem ao jogo. */
  // ---------- vitoria (sem texto) ----------

  /** Raios no ultimo cristal, moldura acendendo, estrelas voando ate a HUD e o Rico pulando de alegria. */
  celebrate(stars) {
    const x = this.lastShatterX ?? W / 2, y = this.lastShatterY ?? FLOOR_Y * 0.3;
    this.win = { t: 0, x, y, stars, launched: 0, flights: [], hops: 0, burst: false, confetti: [] };
    // o medidor da HUD vira tres encaixes vazios: cada estrela que chega acende o seu
    this.onWinStart?.();
  }

  /** Confete de verdade saindo do Rico: losangos e fitas em ouro e na cor do capitulo, com gravidade. */
  winConfetti(w, n, power) {
    const [rr, rg, rb] = this.theme.rail;
    const acc = `rgb(${rr},${rg},${rb})`, accHi = `rgb(${Math.round((rr + 510) / 3)},${Math.round((rg + 510) / 3)},${Math.round((rb + 510) / 3)})`;
    const cols = ['#ffd36e', '#ffe9a8', acc, accHi, '#ffffff', '#ffb84a'];
    for (let k = 0; k < n; k++) {
      const a = -Math.PI / 2 + (Math.random() - 0.5) * 2.1;
      const v = (430 + Math.random() * 260) * power;
      w.confetti.push({
        x: LAUNCH_X + (Math.random() - 0.5) * 30, y: FLOOR_Y - 40, vx: Math.cos(a) * v, vy: Math.sin(a) * v,
        rot: Math.random() * 6.28, vr: (Math.random() - 0.5) * 14, spin: Math.random() * 6.28, vs: 8 + Math.random() * 10,
        size: 10 + Math.random() * 5, col: cols[k % cols.length], kind: k % 3 === 0 ? 1 : 0, t: 0, life: 1.1 + Math.random() * 0.4,
      });
    }
  }

  /** Para no meio (troca de fase, menu): some com as estrelas que ainda estavam voando. */
  stopWin() {
    if (this.win && this.win.flights.length) this.onStarFly?.(-1);
    this.win = null;
  }

  updateWin(dt) {
    const w = this.win;
    w.t += dt;
    // Rico pula duas vezes e solta confete
    if (!this.reduced && w.hops < 2 && w.t > 0.12 + w.hops * 0.42) { this.launcher.hop = 1; w.hops++; }
    if (!w.burst && w.t > 0.12) {
      w.burst = true;
      if (!this.reduced) {
        this.winConfetti(w, 26, 1);
        this.fx.burstSparks(LAUNCH_X, FLOOR_Y - 34, '#ffe9a8', 10, 420, 0.6, -Math.PI / 2, 1.8);
      }
    }
    for (const c of w.confetti) {
      c.t += dt;
      c.vy += 900 * dt;
      c.vx *= 1 - 1.4 * dt;
      c.x += c.vx * dt;
      c.y += c.vy * dt;
      c.rot += c.vr * dt;
      c.spin += c.vs * dt;
    }
    w.confetti = w.confetti.filter((c) => c.t < c.life);
    // estrelas: uma de cada vez, do ultimo cristal ate o medidor da HUD. Quem desenha e a UI (voam por cima da HUD),
    // mas o relogio e o do jogo: pausa junto e sai igual nas capturas
    // saem um pouco depois do estouro e acima do "+pontos" (nao nascem por cima do texto)
    const start = this.reduced ? 0 : 0.46;
    const FLY = this.reduced ? 0.01 : 0.56;
    while (w.launched < w.stars && w.t > start + w.launched * 0.15) {
      const [sx, sy] = this.toScreen(w.x, Math.max(20, w.y - 56));
      w.flights.push({ i: w.launched, t0: w.t, sx, sy });
      w.launched++;
    }
    for (const f of w.flights) this.onStarFly?.(f.i, f.sx, f.sy, Math.min(1, (w.t - f.t0) / FLY));
    // cada estrela que pousa: o Rico pula de novo e solta um punhado de confete (a arena nao morre ate o cartao)
    for (const f of w.flights) if (w.t - f.t0 >= FLY && !this.reduced) {
      this.launcher.hop = 1;
      this.winConfetti(w, 7, 0.75);
    }
    w.flights = w.flights.filter((f) => w.t - f.t0 < FLY);
    // a festa fica ate a fase mudar (raios baixos girando atras do cartao); quem limpa e setLevel/stopWin
  }

  /** Raios e moldura (coordenadas do mundo). */
  drawWin(ctx) {
    const w = this.win;
    if (!w || this.reduced) return;
    const T = this.theme;
    const [rr, rg, rb] = T.rail;
    // clarao branco curto na arena inteira (120 ms)
    if (w.t < 0.12) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.fillStyle = `rgba(255,255,255,${(0.08 * (1 - w.t / 0.12)).toFixed(3)})`;
      ctx.fillRect(0, 0, W, FLOOR_Y);
      ctx.restore();
    }
    // raios girando no lugar do ultimo cristal: miolo branco, raios na cor do capitulo (somando luz, sem lama)
    // pico e depois um brilho baixo (1/3) que fica girando ate o cartao abrir
    const ra = Math.min(1, w.t / 0.15) * Math.max(0.33, 1 - Math.max(0, w.t - 0.55) / 0.6);
    if (ra > 0) {
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, 0, W, FLOOR_Y);
      ctx.clip();
      ctx.globalCompositeOperation = 'lighter';
      ctx.translate(w.x, w.y);
      ctx.rotate(this.time * 0.6);
      const R = W * 0.8;
      const gr = ctx.createRadialGradient(0, 0, 0, 0, 0, R);
      gr.addColorStop(0, `rgba(255,255,255,${(0.45 * ra).toFixed(3)})`);
      gr.addColorStop(0.1, `rgba(${rr},${rg},${rb},${(0.42 * ra).toFixed(3)})`);
      gr.addColorStop(0.5, `rgba(${rr},${rg},${rb},${(0.15 * ra).toFixed(3)})`);
      gr.addColorStop(1, `rgba(${rr},${rg},${rb},0)`);
      ctx.fillStyle = gr;
      for (let k = 0; k < 12; k++) {
        ctx.rotate(Math.PI / 6);
        const wd = k % 2 ? 16 : 28;
        ctx.beginPath();
        ctx.moveTo(-2.5, 0);
        ctx.lineTo(-wd, -R);
        ctx.lineTo(wd, -R);
        ctx.lineTo(2.5, 0);
        ctx.closePath();
        ctx.fill();
      }
      // nucleo de luz
      const core = this.sprites.glow(rgb('#ffffff'), 64);
      ctx.globalAlpha = 0.85 * ra;
      ctx.drawImage(core, -46, -46, 92, 92);
      ctx.restore();
    }
    // confete do Rico (preso na arena)
    if (w.confetti.length) {
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, 0, W, FLOOR_Y);
      ctx.clip();
      for (const c of w.confetti) {
        ctx.globalAlpha = Math.min(1, (c.life - c.t) / 0.25);
        ctx.save();
        ctx.translate(c.x, c.y);
        ctx.rotate(c.rot);
        const flip = Math.cos(c.spin);
        ctx.scale(Math.max(0.15, Math.abs(flip)), 1);
        ctx.fillStyle = c.col;
        ctx.beginPath();
        if (c.kind) ctx.rect(-c.size * 0.6, -c.size * 0.22, c.size * 1.2, c.size * 0.44);
        else { ctx.moveTo(0, -c.size / 2); ctx.lineTo(c.size * 0.34, 0); ctx.lineTo(0, c.size / 2); ctx.lineTo(-c.size * 0.34, 0); ctx.closePath(); }
        ctx.fill();
        // lado de tras um pouco mais escuro quando a peca vira
        if (flip < 0) { ctx.fillStyle = 'rgba(0,0,30,0.28)'; ctx.fill(); }
        ctx.restore();
      }
      ctx.restore();
    }
    // moldura acende na cor do capitulo e um brilho corre em volta dela
    const fa = Math.max(0, 1 - w.t / 0.9);
    if (fa > 0) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.strokeStyle = `rgba(${rr},${rg},${rb},${(0.85 * fa).toFixed(3)})`;
      ctx.lineWidth = 2 + 5 * Math.min(1, w.t / 0.15) * fa;
      ctx.shadowColor = `rgb(${rr},${rg},${rb})`;
      ctx.shadowBlur = 18 * this.s * this.dpr;
      ctx.strokeRect(-3, -3, W + 6, FLOOR_Y + 6);
      ctx.restore();
    }
    const per = 2 * (W + FLOOR_Y);
    const p = Math.min(1, w.t / 0.85);
    if (p < 1) {
      const at = (d) => {
        d = ((d % per) + per) % per;
        if (d < W) return [d, -3];
        if (d < W + FLOOR_Y) return [W + 3, d - W];
        if (d < 2 * W + FLOOR_Y) return [W - (d - W - FLOOR_Y), FLOOR_Y + 3];
        return [-3, FLOOR_Y - (d - 2 * W - FLOOR_Y)];
      };
      const gl = this.sprites.glow(rgb('#ffffff'), 32);
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      for (const dir of [1, -1]) {
        for (let k = 0; k < 6; k++) {
          const [x, y] = at(W / 2 + dir * (p * per * 0.5 - k * 10));
          ctx.globalAlpha = (1 - p) * (1 - k / 6);
          ctx.drawImage(gl, x - 14, y - 14, 28, 28);
        }
      }
      ctx.restore();
    }
  }

  /**
   * O mascote fora da arena (logo, capas): desenha o lancador com um estado proprio M
   * ({ ang, look, hop, recoil, flash, happy, ... }) com a base em (x, baseY) e escala k.
   */
  drawMascotAt(ctx, x, baseY, k, M) {
    const keep = { launcher: this.launcher, won: this.won, clean: this.clean };
    this.launcher = Object.assign({ armed: 0, charge: 0, hop: 0, recoil: 0, absorb: 0, flash: 0, ready: CFG.BALLS, nextBlink: 0 }, M);
    this.won = !!M.happy;
    this.clean = true;
    ctx.save();
    ctx.translate(x, baseY);
    ctx.scale(k, k);
    ctx.translate(-LAUNCH_X, -(FLOOR_Y + 2));
    this.drawLauncher(ctx, { phase: M.sad ? 'LOST' : 'READY', threat: 0, pulseArmed: false, balls: [] });
    ctx.restore();
    M.nextBlink = this.launcher.nextBlink; // o piscar continua de onde estava
    Object.assign(this, keep);
  }

  drawFace(ctx, L, state, accent) {
    const t = this.time;
    // piscar de vez em quando
    if (!L.nextBlink || t > L.nextBlink + 0.14) L.nextBlink = t + 2.4 + Math.random() * 3.2;
    const blink = t > L.nextBlink && t < L.nextBlink + 0.14 ? 1 - Math.abs((t - L.nextBlink) / 0.07 - 1) : 0;
    // humor
    const lost = state.phase === 'LOST';
    const happy = this.won || (this.combo.n >= 10 && this.combo.t < 1.4);
    const worried = !happy && !lost && (state.threat === 2);
    // para onde olhar: a mira (pronto) ou a bola da frente (rajada)
    let lx = 0, ly = -1;
    const balls = state.balls || [];
    if (state.phase === 'VOLLEY' && balls.length) {
      const b = balls[0];
      const dx = b.rx - LAUNCH_X, dy = b.ry - (FLOOR_Y - 21);
      const m = Math.hypot(dx, dy) || 1;
      lx = dx / m; ly = dy / m;
    } else {
      const [c, s2] = cosSinCd(Math.round(L.ang));
      lx = c; ly = -s2;
    }
    if (L.look) [lx, ly] = L.look; // fora da arena (logo): olha para onde mandarem
    const pupil = state.pulseArmed ? '#7fe9ff' : '#141748';
    for (const side of [-1, 1]) {
      const ex = side * 19, ey = -21;
      if (lost || happy) {
        // fechados: tristes (derrota) ou ^ ^ (feliz); contorno escuro para ler no celular
        ctx.lineCap = 'round';
        ctx.beginPath();
        if (lost) ctx.arc(ex, ey - 5, 7, Math.PI * 0.22, Math.PI * 0.78);
        else ctx.arc(ex, ey + 3.5, 7.5, Math.PI * 1.12, Math.PI * 1.88);
        ctx.strokeStyle = '#0a0f30';
        ctx.lineWidth = 7;
        ctx.stroke();
        ctx.strokeStyle = lost ? '#d9dcff' : '#fff3c4';
        ctx.lineWidth = 4;
        ctx.stroke();
        continue;
      }
      const open = 1 - blink;
      ctx.save();
      ctx.translate(ex, ey);
      ctx.scale(1, Math.max(0.08, open * (worried ? 1.1 : 1)));
      ctx.fillStyle = '#0a0f30';
      ctx.beginPath();
      ctx.ellipse(0, 0, 7.9, 8.9, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#eef0ff';
      ctx.beginPath();
      ctx.ellipse(0, 0, 6.9, 7.9, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = pupil;
      ctx.beginPath();
      ctx.arc(lx * 3, ly * 3.3, worried ? 3 : 3.9, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(lx * 3 - 1.3, ly * 3.3 - 1.6, 1.3, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
      if (worried) {
        // sobrancelhas preocupadas
        ctx.strokeStyle = '#eef0ff';
        ctx.lineWidth = 3;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(ex - side * 7, ey - 14);
        ctx.lineTo(ex + side * 5, ey - 11);
        ctx.stroke();
      }
    }
    if (worried && !this.reduced) {
      // gotinha de suor
      const k = (t * 0.8) % 1;
      ctx.fillStyle = `rgba(127,233,255,${(0.95 - k * 0.6).toFixed(3)})`;
      ctx.strokeStyle = '#0a0f30';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(31, -33 + k * 7);
      ctx.quadraticCurveTo(36, -24 + k * 7, 31, -22 + k * 7);
      ctx.quadraticCurveTo(26, -24 + k * 7, 31, -33 + k * 7);
      ctx.fill();
      ctx.stroke();
    }
  }

  // ---------- bolas ----------

  /** Cor do halo da bola: esquenta para um branco-dourado conforme o combo cresce. */
  ballHalo(idx, pulse) {
    if (pulse) return '#7fe9ff';
    const base = this.haloColor(typeof idx === 'number' ? idx : 0);
    const n = this.combo.n;
    if (n < 6 || this.reduced) return base;
    const k = Math.min(1, (n - 6) / 14);
    return mix(base, '#fff1c1', Math.round(k * 6) / 6);
  }

  drawBall(ctx, x, y, idx, scale = 1, pulseOverride = false, vx = 0, vy = 0, flash = 0, docked = false) {
    const pulse = idx === 'pulse' || pulseOverride;
    const halo = this.ballHalo(idx, pulse);
    const r = BALL_R * scale * (pulse ? 1.5 : 1);
    // brilho (esticado na direcao do movimento; a colisao continua redonda)
    ctx.save();
    ctx.translate(x, y);
    const sp = Math.hypot(vx, vy);
    if (sp > 0.1 && !this.reduced) {
      ctx.rotate(Math.atan2(vy, vx));
      ctx.scale(1.45, 0.92);
    }
    ctx.globalCompositeOperation = 'lighter';
    const gl = this.sprites.glow(halo.startsWith('#') ? rgb(halo) : halo, 40);
    const gr = r * (pulse ? 3.6 : 2.7) * (1 + flash * 0.5);
    ctx.globalAlpha = Math.min(1, (pulse ? 0.95 : 0.8) + flash * 0.2);
    ctx.drawImage(gl, -gr, -gr, gr * 2, gr * 2);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    ctx.restore();
    // centro: forma propria de cada visual (a colisao continua sendo uma bolinha redonda)
    const cg = ctx.createRadialGradient(x - r * 0.3, y - r * 0.35, r * 0.1, x, y, r * 0.9);
    cg.addColorStop(0, '#ffffff');
    cg.addColorStop(0.7, flash > 0.3 ? '#ffffff' : pulse ? '#e9fdff' : this.skin.ball);
    cg.addColorStop(1, halo.startsWith('#') ? halo : '#dfe6ff');
    ctx.fillStyle = cg;
    const id = pulse ? 'spark' : this.skin.id;
    const spin = this.reduced ? 0 : this.time * 3 + (typeof idx === 'number' ? idx * 0.7 : 0);
    if (id === 'nova') {
      // estrela de 5 pontas girando
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(spin * 0.6);
      ctx.beginPath();
      for (let k = 0; k < 10; k++) {
        const a = -Math.PI / 2 + (k * Math.PI) / 5, rr = k % 2 ? r * 0.55 : r * 1.2;
        if (k) ctx.lineTo(Math.cos(a) * rr, Math.sin(a) * rr); else ctx.moveTo(Math.cos(a) * rr, Math.sin(a) * rr);
      }
      ctx.closePath();
      ctx.translate(-x, -y);
      ctx.fill();
      ctx.restore();
    } else if (id === 'gold') {
      // moeda girando (losango que estreita e alarga)
      const k = 0.35 + 0.65 * Math.abs(Math.cos(spin * 0.7));
      ctx.save();
      ctx.translate(x, y);
      ctx.scale(k, 1);
      ctx.beginPath();
      ctx.moveTo(0, -r * 1.05);
      ctx.lineTo(r * 0.95, 0);
      ctx.lineTo(0, r * 1.05);
      ctx.lineTo(-r * 0.95, 0);
      ctx.closePath();
      ctx.translate(-x, -y);
      ctx.fill();
      ctx.restore();
      ctx.strokeStyle = 'rgba(255,240,190,0.9)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(x, y - r * 0.6);
      ctx.lineTo(x, y + r * 0.6);
      ctx.stroke();
    } else if (id === 'prism') {
      // gema hexagonal com tres facetas coloridas
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(spin * 0.4);
      for (let k = 0; k < 6; k++) {
        const a0 = (k * Math.PI) / 3, a1 = ((k + 1) * Math.PI) / 3;
        ctx.fillStyle = k % 2 ? '#ffffff' : prismHex(this.time, k * 2);
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(Math.cos(a0) * r, Math.sin(a0) * r);
        ctx.lineTo(Math.cos(a1) * r, Math.sin(a1) * r);
        ctx.closePath();
        ctx.fill();
      }
      ctx.restore();
    } else {
      ctx.beginPath();
      ctx.arc(x, y, r * 0.86, 0, Math.PI * 2);
      ctx.fill();
      if (id === 'ember' && sp > 0.1 && !this.reduced) {
        // linguas de fogo tremulando atras
        const a = Math.atan2(vy, vx) + Math.PI;
        ctx.globalCompositeOperation = 'lighter';
        for (let k = -1; k <= 1; k++) {
          const len = r * (1.6 + 0.5 * Math.sin(this.time * 31 + k * 2 + (typeof idx === 'number' ? idx : 0)));
          const aa = a + k * 0.45;
          ctx.fillStyle = k ? 'rgba(255,122,69,0.75)' : 'rgba(255,214,120,0.9)';
          ctx.beginPath();
          ctx.moveTo(x + Math.cos(aa + 1.2) * r * 0.7, y + Math.sin(aa + 1.2) * r * 0.7);
          ctx.lineTo(x + Math.cos(aa) * (r + len), y + Math.sin(aa) * (r + len));
          ctx.lineTo(x + Math.cos(aa - 1.2) * r * 0.7, y + Math.sin(aa - 1.2) * r * 0.7);
          ctx.closePath();
          ctx.fill();
        }
        ctx.globalCompositeOperation = 'source-over';
      } else if (id === 'mint') {
        // semente/folhinha clara girando no centro
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(spin);
        ctx.fillStyle = 'rgba(255,255,255,0.85)';
        ctx.beginPath();
        ctx.ellipse(r * 0.18, 0, r * 0.42, r * 0.2, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
    }
    if (pulse && !docked) {
      // identidade do Pulso: cantoneiras quadradas girando (eco do selo 3x3) + anel fino
      ctx.save();
      ctx.translate(x, y);
      ctx.globalCompositeOperation = 'lighter';
      ctx.strokeStyle = 'rgba(200,250,255,0.55)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(0, 0, r + 3, 0, Math.PI * 2);
      ctx.stroke();
      ctx.rotate(this.reduced ? 0.4 : this.time * 4);
      const q = r + 8 + (this.reduced ? 0 : Math.sin(this.time * 12) * 1.2), k = 5;
      ctx.strokeStyle = '#e9fdff';
      ctx.lineWidth = 2.6;
      ctx.lineCap = 'square';
      for (const [ax, ay] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
        ctx.beginPath();
        ctx.moveTo(ax * q, ay * (q - k));
        ctx.lineTo(ax * q, ay * q);
        ctx.lineTo(ax * (q - k), ay * q);
        ctx.stroke();
      }
      ctx.lineCap = 'butt';
      ctx.restore();
      ctx.globalCompositeOperation = 'source-over';
    }
  }

  drawBalls(ctx, state) {
    // trilhas: um poligono afinando por bola (aditivo)
    ctx.globalCompositeOperation = 'lighter';
    for (const tr of this.trails.values()) {
      const pts = tr.pts;
      const n = pts.length;
      if (n < 2) continue;
      const color = tr.pulse ? '#7fe9ff' : this.skin.trail === 'prism' ? prismHex(this.time, tr.i) : this.skin.trail;
      const kind = tr.pulse ? 'pulse' : this.skin.id;
      const wMax = BALL_R * (tr.pulse ? 1.6 : kind === 'mint' ? 1.1 : kind === 'nova' || kind === 'gold' ? 0.6 : 0.9);
      const left = [], right = [];
      for (let i = 0; i < n; i++) {
        const p = pts[i];
        const q = pts[Math.min(n - 1, i + 1)];
        const o = pts[Math.max(0, i - 1)];
        let dx = q[0] - o[0], dy = q[1] - o[1];
        const m = Math.hypot(dx, dy) || 1;
        dx /= m; dy /= m;
        let w = wMax * Math.pow(i / (n - 1), 0.7);
        if (kind === 'mint' && !this.reduced) w *= 0.55 + 0.45 * Math.sin(i * 0.9 - this.time * 14); // fita ondulando
        left.push([p[0] - dy * w, p[1] + dx * w]);
        right.push([p[0] + dy * w, p[1] - dx * w]);
      }
      ctx.beginPath();
      ctx.moveTo(left[0][0], left[0][1]);
      for (let i = 1; i < n; i++) ctx.lineTo(left[i][0], left[i][1]);
      for (let i = n - 1; i >= 0; i--) ctx.lineTo(right[i][0], right[i][1]);
      ctx.closePath();
      const tail = pts[0], head = pts[n - 1];
      const g = ctx.createLinearGradient(tail[0], tail[1], head[0], head[1]);
      const base = color.startsWith('#') ? hexA(color, 0) : 'rgba(255,255,255,0)';
      g.addColorStop(0, base);
      g.addColorStop(0.6, color.startsWith('#') ? hexA(color, tr.fade ? 0.18 : 0.35) : 'rgba(255,255,255,0.35)');
      g.addColorStop(1, color.startsWith('#') ? hexA(color, tr.fade ? 0.35 : 0.8) : 'rgba(255,255,255,0.8)');
      ctx.fillStyle = g;
      ctx.fill();
      if (!tr.pulse && n > 3 && !this.reduced) {
        if (kind === 'nova' || kind === 'gold') {
          // estrelinhas (nova) ou purpurina (ouro) caindo do rastro
          for (let i = 1; i < n - 1; i += 2) {
            const tw = Math.max(0, Math.sin(this.time * 12 + i * 1.7 + tr.i));
            if (tw < 0.3) continue;
            ctx.globalAlpha = tw * (i / n) * (tr.fade ? 0.4 : 0.9);
            if (kind === 'nova') star4(ctx, pts[i][0], pts[i][1], 3.2, '#e2d1ff');
            else { ctx.fillStyle = '#fff1c1'; ctx.fillRect(pts[i][0] - 1, pts[i][1] - 1, 2, 2); }
          }
          ctx.globalAlpha = 1;
        } else if (kind === 'prism') {
          // arco-iris: cada pedaco do rastro numa cor
          ctx.lineWidth = 3;
          ctx.lineCap = 'round';
          for (let i = 1; i < n; i++) {
            ctx.strokeStyle = prismHex(this.time * 0.5 + i * 0.08, i);
            ctx.globalAlpha = (i / n) * (tr.fade ? 0.35 : 0.8);
            ctx.beginPath();
            ctx.moveTo(pts[i - 1][0], pts[i - 1][1]);
            ctx.lineTo(pts[i][0], pts[i][1]);
            ctx.stroke();
          }
          ctx.globalAlpha = 1;
        }
      }
      if (tr.pulse && n > 2) {
        // nucleo branco tremido no rastro do Pulso
        ctx.strokeStyle = tr.fade ? 'rgba(235,253,255,0.35)' : 'rgba(235,253,255,0.85)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        const rnd = seeded(Math.floor(this.time * 20) + tr.i * 13);
        for (let i = 0; i < n; i++) {
          const j = i === n - 1 ? 0 : (rnd() - 0.5) * 5;
          if (i) ctx.lineTo(pts[i][0] + j, pts[i][1] + j); else ctx.moveTo(pts[i][0], pts[i][1]);
        }
        ctx.stroke();
      }
    }
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    for (const b of state.balls || []) this.drawBall(ctx, b.rx, b.ry, b.id, 1, b.pulse, b.vx || 0, b.vy || 0, this.ballFlash.get(b.id) || 0);
    for (const hb of this.homing) {
      const a = hb.kind === 'fly' ? 1 - Math.min(1, hb.t) * 0.5 : 1;
      ctx.globalAlpha = a;
      this.drawBall(ctx, hb.x, hb.y, hb.id, hb.kind === 'fly' ? 1 - Math.min(1, hb.t) * 0.35 : 0.9);
      ctx.globalAlpha = 1;
    }
  }

  // ---------- efeitos ----------

  drawFxBack(ctx) {
    const fx = this.fx;
    // marca de queimado no chao da arena depois de cada nucleo
    for (const d of this.decals) {
      const f = d.t / 1.6;
      const g = ctx.createRadialGradient(d.x, d.y, 2, d.x, d.y, CELL * 1.5);
      g.addColorStop(0, `rgba(12,8,44,${(0.35 * (1 - f)).toFixed(3)})`);
      g.addColorStop(1, 'rgba(12,8,44,0)');
      ctx.fillStyle = g;
      ctx.fillRect(d.x - CELL * 1.5, d.y - CELL * 1.5, CELL * 3, CELL * 3);
      if (d.t < 0.4) {
        ctx.globalCompositeOperation = 'lighter';
        const h = ctx.createRadialGradient(d.x, d.y, 2, d.x, d.y, CELL * 1.1);
        h.addColorStop(0, `rgba(255,122,46,${(0.25 * (1 - d.t / 0.4)).toFixed(3)})`);
        h.addColorStop(1, 'rgba(255,122,46,0)');
        ctx.fillStyle = h;
        ctx.fillRect(d.x - CELL * 1.1, d.y - CELL * 1.1, CELL * 2.2, CELL * 2.2);
        ctx.globalCompositeOperation = 'source-over';
      }
    }
    // fumaca das explosoes (por baixo das bolas)
    if (this.flips.length) {
      const A = explosionAtlas();
      for (const f of this.flips) {
        ctx.globalAlpha = 1;
        drawFlip(ctx, A.smoke, f.t / f.life, f.x, f.y - (f.t / f.life) * 10, f.size * 1.15, f.rot);
      }
    }
    // bandas de choque (explosao e Pulso): anel cheio que se abre e some
    ctx.globalCompositeOperation = 'lighter';
    for (const k of this.shocks) {
      const f = k.t / k.life;
      const r = k.r0 + (k.r1 - k.r0) * easeOutCubic(f);
      const a = Math.pow(1 - f, 1.5);
      if (k.sigil) {
        // selo fixo do 3x3: contorno + cantoneiras, segura e some
        const al = k.t < 0.18 ? 0.9 : 0.9 * Math.max(0, 1 - (k.t - 0.18) / 0.07);
        const h = k.r0;
        ctx.strokeStyle = `rgba(${k.c},${al.toFixed(3)})`;
        ctx.lineWidth = 3;
        chamferRect(ctx, k.x - h, k.y - h, h * 2, h * 2, h * 0.22);
        ctx.stroke();
        ctx.strokeStyle = `rgba(255,255,255,${al.toFixed(3)})`;
        ctx.lineWidth = 4;
        const q = h + 4, kk = CELL * 0.35;
        for (const [ax, ay] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
          ctx.beginPath();
          ctx.moveTo(k.x + ax * q, k.y + ay * (q - kk));
          ctx.lineTo(k.x + ax * q, k.y + ay * q);
          ctx.lineTo(k.x + ax * (q - kk), k.y + ay * q);
          ctx.stroke();
        }
      } else if (k.square) {
        ctx.strokeStyle = `rgba(${k.c},${a.toFixed(3)})`;
        ctx.lineWidth = 6 - 4 * f;
        chamferRect(ctx, k.x - r, k.y - r, r * 2, r * 2, r * 0.3);
        ctx.stroke();
        ctx.strokeStyle = `rgba(255,255,255,${(a * 0.7).toFixed(3)})`;
        ctx.lineWidth = 2;
        chamferRect(ctx, k.x - r + 3, k.y - r + 3, r * 2 - 6, r * 2 - 6, r * 0.3);
        ctx.stroke();
      } else {
        const g = ctx.createRadialGradient(k.x, k.y, r * 0.7, k.x, k.y, r);
        g.addColorStop(0, `rgba(${k.c},0)`);
        g.addColorStop(0.85, `rgba(${k.c},${(0.55 * a).toFixed(3)})`);
        g.addColorStop(1, `rgba(${k.c},0)`);
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(k.x, k.y, r, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    // pavio: uma brasa corre de um nucleo ao proximo antes de ele estourar
    for (const f of this.fuses) {
      const t = Math.min(1, f.t / Math.max(0.01, f.dur));
      const t0 = Math.max(0, t - 0.45);
      const hx = lerp(f.x0, f.x1, t), hy = lerp(f.y0, f.y1, t);
      const g = ctx.createLinearGradient(lerp(f.x0, f.x1, t0), lerp(f.y0, f.y1, t0), hx, hy);
      g.addColorStop(0, 'rgba(255,211,110,0)');
      g.addColorStop(1, 'rgba(255,211,110,0.95)');
      ctx.strokeStyle = g;
      ctx.lineWidth = 8;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(lerp(f.x0, f.x1, t0), lerp(f.y0, f.y1, t0));
      ctx.lineTo(hx, hy);
      ctx.stroke();
      const gl = this.sprites.glow(rgb('#ffb347'), 40);
      ctx.drawImage(gl, hx - 24, hy - 24, 48, 48);
      ctx.fillStyle = '#fff4d6';
      ctx.beginPath();
      ctx.arc(hx, hy, 4.5, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalCompositeOperation = 'lighter';
    for (const p of fx.cells) {
      if (!p.on || p.t < 0) continue;
      const f = p.t / p.life;
      const sc = 1 + 0.08 * easeOutCubic(Math.min(1, f / 0.6));
      ctx.globalAlpha = 1 - f;
      ctx.save();
      ctx.translate(p.x + p.w / 2, p.y + p.h / 2);
      ctx.scale(sc, sc);
      drawOct(ctx, CELL * 0.46);
      if (p.stroke) {
        ctx.strokeStyle = p.c;
        ctx.lineWidth = 2;
        ctx.stroke();
      } else {
        ctx.fillStyle = p.c;
        ctx.fill();
      }
      ctx.restore();
    }
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
  }

  drawFxFront(ctx) {
    if (this.flips.length) {
      const A = explosionAtlas();
      ctx.globalCompositeOperation = 'lighter';
      for (const f of this.flips) drawFlip(ctx, A.fire, 0.1 + 0.9 * (f.t / f.life), f.x, f.y, f.size, f.rot);
      ctx.globalCompositeOperation = 'source-over';
    }
    const fx = this.fx;
    // estilhacos
    for (const p of fx.shards) {
      if (!p.on) continue;
      const a = 1 - p.t / p.life;
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.a);
      const life = p.t / p.life;
      ctx.globalAlpha = life < 0.85 ? 1 : (1 - life) / 0.15;
      ctx.fillStyle = p.c;
      const s = p.s * (0.25 + a * 0.75);
      ctx.beginPath();
      ctx.moveTo(0, -s * p.k1);
      ctx.lineTo(s * p.k2, s * 0.6);
      ctx.lineTo(-s * p.k3, s * 0.4);
      ctx.closePath();
      ctx.fill();
      // face clara (vidro), piscando conforme gira
      ctx.globalAlpha *= 0.5 + 0.5 * Math.abs(Math.sin(p.a * 2));
      ctx.fillStyle = p.c2 || '#ffffff';
      ctx.beginPath();
      ctx.moveTo(0, -s * p.k1);
      ctx.lineTo(s * p.k2 * 0.5, s * 0.1);
      ctx.lineTo(-s * p.k3, s * 0.4);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'lighter';
    for (const p of fx.motes) {
      if (!p.on) continue;
      const f = p.t / p.life;
      ctx.globalAlpha = (f < 0.2 ? f / 0.2 : 1 - (f - 0.2) / 0.8) * 0.8;
      ctx.fillStyle = p.c;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
      ctx.fill();
    }
    for (const p of fx.beams) {
      if (!p.on) continue;
      const f = p.t / p.life;
      ctx.globalAlpha = 1 - f;
      ctx.strokeStyle = p.c;
      ctx.lineCap = 'round';
      ctx.lineWidth = 7 * (1 - f) + 1;
      ctx.beginPath();
      ctx.moveTo(p.x0, p.y0);
      ctx.lineTo(p.x1, p.y1);
      ctx.stroke();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2 * (1 - f) + 0.5;
      ctx.stroke();
    }
    for (const p of fx.glows) {
      if (!p.on) continue;
      const a = (1 - p.t / p.life) * p.a;
      const gl = this.sprites.glow(p.c, 64);
      const r = p.r * (0.8 + 0.2 * (p.t / p.life));
      ctx.globalAlpha = a;
      ctx.drawImage(gl, p.x - r, p.y - r, r * 2, r * 2);
    }
    for (const p of fx.rings) {
      if (!p.on) continue;
      const f = p.t / p.life;
      const r = p.r0 + (p.r1 - p.r0) * easeOutCubic(f);
      const lw = p.w * (1 - 0.55 * f);
      if (lw < 1.5) continue;
      ctx.globalAlpha = (1 - f) * (1 - f);
      ctx.strokeStyle = p.c;
      ctx.lineWidth = lw;
      ctx.beginPath();
      ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
      ctx.stroke();
    }
    for (const p of fx.sparks) {
      if (!p.on) continue;
      const a = 1 - p.t / p.life;
      if (p.ember) {
        ctx.globalAlpha = 1;
        ctx.fillStyle = p.c;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.w * a, 0, Math.PI * 2);
        ctx.fill();
        continue;
      }
      ctx.globalAlpha = a;
      ctx.strokeStyle = p.c;
      ctx.lineWidth = p.w;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(p.x, p.y);
      ctx.lineTo(p.x - p.vx * 0.03, p.y - p.vy * 0.03);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    // textos
    for (const p of fx.texts) {
      if (!p.on) continue;
      const left = p.life - p.t;
      ctx.globalAlpha = left < 0.2 ? left / 0.2 : 1;
      const sc = p.t < 0.07 ? 1.4 - 0.4 * (p.t / 0.07) : 1;
      ctx.font = `700 ${(p.size * sc).toFixed(1)}px ${FONT}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const x = clamp(p.x, 8 + p.w / 2, W - 8 - p.w / 2);
      const y = clamp(p.y, 12, FLOOR_Y - 12);
      ctx.lineJoin = 'round';
      ctx.lineWidth = 4.5;
      ctx.strokeStyle = '#0a0828';
      ctx.strokeText(p.str, x, y);
      ctx.fillStyle = p.c;
      ctx.fillText(p.str, x, y);
    }
    ctx.globalAlpha = 1;
  }

  drawCombo(ctx) {
    const n = this.combo.n;
    if (n < 3 || this.combo.t > 1.6 || this.clean) return;
    const f = this.combo.t;
    // vitoria: o contador sai de cena (ja nao conta nada e as estrelas passam por ali)
    const wf = this.win ? Math.max(0, 1 - this.win.t / 0.25) : 1;
    if (wf <= 0) return;
    const a = (f > 1.2 ? 1 - (f - 1.2) / 0.4 : 1) * wf;
    const pop = f < 0.12 ? 1 + (1 - f / 0.12) * 0.35 : 1;
    const x = W - 14, y = 20;
    ctx.save();
    ctx.globalAlpha = a;
    ctx.translate(x, y);
    ctx.scale(pop * (this.labelK || 1), pop * (this.labelK || 1));
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    const tier = n >= 24 ? 4 : n >= 16 ? 3 : n >= 10 ? 2 : n >= 6 ? 1 : 0;
    const colors = ['#cfe8ff', '#7fe9ff', '#4dffb8', '#ffd36e', '#ff7cc0'];
    ctx.font = `700 ${(22 + tier * 4 + Math.min(n, 30) * 0.25).toFixed(0)}px ${FONT}`;
    ctx.lineWidth = 7;
    ctx.lineJoin = 'round';
    ctx.strokeStyle = 'rgba(8,6,32,0.92)';
    ctx.strokeText(`×${n}`, 0, 0);
    ctx.fillStyle = colors[tier];
    ctx.fillText(`×${n}`, 0, 0);
    // "COMBO" nunca menor que ~12,5 px na tela (arena pequena em janela baixa)
    ctx.font = `700 ${Math.max(11, 12.5 / ((this.s || 1) * (this.labelK || 1))).toFixed(1)}px ${FONT}`;
    ctx.fillStyle = 'rgba(230,234,255,0.85)';
    ctx.fillText(this.comboLabel || 'COMBO', 0, 18);
    ctx.restore();
  }

  drawBanner(ctx) {
    const b = this.banner;
    if (!b) return;
    const f = b.t / b.life;
    const inT = Math.min(1, b.t / (b.big ? 0.28 : 0.22));
    const out = b.fadeOut ? Math.min(1, b.fadeOut) : f > 0.82 ? (f - 0.82) / 0.18 : 0;
    const a = (1 - out) * Math.min(1, inT * (b.big ? 4 : 1.4));
    if (a <= 0) return;
    // altura: no vao entre o cristal mais baixo e a linha de perigo (ou no meio, se nao houver vao)
    let low = 0;
    for (const v of this.targets.values()) if (!v.dead) low = Math.max(low, v.y + CELL / 2);
    const lastY = this.lastShatterY ?? FLOOR_Y * 0.3;
    const y = b.big ? (lastY < FLOOR_Y * 0.5 ? FLOOR_Y * 0.62 : FLOOR_Y * 0.32) : clamp((low + DANGER_Y) / 2, FLOOR_Y * 0.3, DANGER_Y - 50);
    ctx.save();
    ctx.globalAlpha = a;
    ctx.translate(W / 2, y + (b.big ? 0 : (1 - easeOutCubic(inT)) * 16));
    const hBand = b.big ? 92 : b.sub ? 74 : 54;
    if (b.big) {
      // raios girando atras do texto
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.rotate(this.time * 0.6);
      const rg = ctx.createRadialGradient(0, 0, 0, 0, 0, W * 0.55);
      rg.addColorStop(0, 'rgba(255,214,120,0.38)');
      rg.addColorStop(0.5, 'rgba(255,190,90,0.16)');
      rg.addColorStop(1, 'rgba(255,170,70,0)');
      ctx.fillStyle = rg;
      for (let k = 0; k < 12; k++) {
        ctx.rotate(Math.PI / 6);
        ctx.beginPath();
        ctx.moveTo(-3, 0);
        ctx.lineTo(-20, -W * 0.56);
        ctx.lineTo(20, -W * 0.56);
        ctx.lineTo(3, 0);
        ctx.closePath();
        ctx.fill();
      }
      ctx.restore();
      ctx.rotate(-0.07);
    } else {
      const g = ctx.createLinearGradient(-W / 2, 0, W / 2, 0);
      g.addColorStop(0, 'rgba(8,10,40,0)');
      g.addColorStop(0.2, 'rgba(8,10,40,0.72)');
      g.addColorStop(0.8, 'rgba(8,10,40,0.72)');
      g.addColorStop(1, 'rgba(8,10,40,0)');
      ctx.fillStyle = g;
      ctx.fillRect(-W / 2, -hBand / 2 - 6, W, hBand);
    }
    const sc = b.big ? (inT < 1 ? 1.6 - 0.6 * easeOutBack(inT) : 1) : 1;
    ctx.scale(sc, sc);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    // cabe na largura: diminui ate 16 px
    let size = b.big ? 64 : 26;
    ctx.font = `700 ${size}px ${FONT}`;
    while (ctx.measureText(b.title).width > W - 32 && size > 16) {
      size -= 1;
      ctx.font = `700 ${size}px ${FONT}`;
    }
    const ty = b.sub ? -12 : -6;
    ctx.lineJoin = 'round';
    ctx.lineWidth = b.big ? 7 : 5;
    ctx.strokeStyle = b.big ? '#2a1450' : 'rgba(10,8,40,0.95)';
    ctx.strokeText(b.title, 0, ty);
    if (b.big) {
      const tg = ctx.createLinearGradient(0, ty - size / 2, 0, ty + size / 2);
      tg.addColorStop(0, '#fff6c9');
      tg.addColorStop(1, '#ffc24a');
      ctx.fillStyle = tg;
      ctx.shadowColor = '#ffb84a';
      ctx.shadowBlur = 24 * this.s * this.dpr;
    } else ctx.fillStyle = b.color;
    ctx.fillText(b.title, 0, ty);
    ctx.shadowBlur = 0;
    if (b.big && !this.reduced) {
      // brilhos nas letras
      const wTxt = ctx.measureText(b.title).width;
      // brilhos so nas pontas e cantos (nunca dentro de uma letra)
      const spots = [[-wTxt / 2 - 12, ty - size * 0.42], [wTxt / 2 + 12, ty - size * 0.2], [wTxt / 2 - 6, ty + size * 0.48]];
      for (let k = 0; k < 3; k++) {
        const ph = (this.time * 1.3 + k * 0.33) % 1;
        const a2 = Math.sin(ph * Math.PI);
        ctx.globalCompositeOperation = 'lighter';
        ctx.globalAlpha = a * a2;
        star4(ctx, spots[k][0], spots[k][1], 8 + a2 * 6, '#ffffff');
        ctx.globalCompositeOperation = 'source-over';
      }
      ctx.globalAlpha = a;
    }
    if (b.sub) {
      ctx.font = `600 14px ${FONT}`;
      ctx.fillStyle = 'rgba(225,230,255,0.95)';
      wrapText(ctx, b.sub, 0, ty + 28, W - 40, 17);
    }
    ctx.restore();
  }
}


/** Ponto a distancia d no contorno da arena (sentido horario a partir do canto inferior esquerdo). */
function perimeter(d) {
  const P = 2 * (W + FLOOR_Y);
  d = ((d % P) + P) % P;
  if (d < FLOOR_Y) return [-1.5, FLOOR_Y - d];
  d -= FLOOR_Y;
  if (d < W) return [d, -1.5];
  d -= W;
  if (d < FLOOR_Y) return [W + 1.5, d];
  d -= FLOOR_Y;
  return [W - d, FLOOR_Y];
}

function hexA(hex, a) {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}

function chamferRect(ctx, x, y, w, h, c) {
  ctx.beginPath();
  ctx.moveTo(x + c, y);
  ctx.lineTo(x + w - c, y);
  ctx.lineTo(x + w, y + c);
  ctx.lineTo(x + w, y + h - c);
  ctx.lineTo(x + w - c, y + h);
  ctx.lineTo(x + c, y + h);
  ctx.lineTo(x, y + h - c);
  ctx.lineTo(x, y + c);
  ctx.closePath();
}

function star4(ctx, x, y, r, color) {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(x, y - r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.quadraticCurveTo(x, y, x, y + r);
  ctx.quadraticCurveTo(x, y, x - r, y);
  ctx.quadraticCurveTo(x, y, x, y - r);
  ctx.fill();
}

const hpBadgeAspect = str => 0.48 + 0.62 * str.length;

function paintHpBadge(ctx, str, x, y, size, fill) {
  const w = size * hpBadgeAspect(str), h = size * 0.97;
  roundRect(ctx, x - w / 2, y - h / 2, w, h, size * 0.24);
  ctx.fillStyle = '#15121a';
  ctx.fill();
  ctx.lineWidth = size * 0.052;
  ctx.strokeStyle = '#c4b6bd';
  ctx.stroke();
  ctx.font = `700 ${size}px ${FONT}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = fill;
  ctx.fillText(str, x, y + size * 0.045);
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function drawOct(ctx, half) {
  const pts = octagon(half / CELL, (half / CELL) * 0.28);
  ctx.beginPath();
  pts.forEach(([x, y], i) => (i ? ctx.lineTo(x * CELL, y * CELL) : ctx.moveTo(x * CELL, y * CELL)));
  ctx.closePath();
}

function breakLines(ctx, words, maxW) {
  const lines = [];
  let line = '';
  for (const w of words) {
    const test = line ? `${line} ${w}` : w;
    if (ctx.measureText(test).width > maxW && line) {
      lines.push(line);
      line = w;
    } else line = test;
  }
  if (line) lines.push(line);
  return lines;
}

/** Quebra equilibrada: mesmo numero de linhas, mas sem deixar uma palavra sozinha na ultima. */
function wrapText(ctx, text, x, y, maxW, lh) {
  const words = String(text).split(' ');
  let lines = breakLines(ctx, words, maxW);
  if (lines.length > 1) {
    let lo = maxW * 0.4, hi = maxW;
    for (let k = 0; k < 12; k++) {
      const mid = (lo + hi) / 2;
      if (breakLines(ctx, words, mid).length > lines.length) lo = mid; else hi = mid;
    }
    lines = breakLines(ctx, words, hi);
  }
  lines.forEach((l, i) => ctx.fillText(l, x, y + i * lh));
}

// Sprites desenhados uma vez (cristais facetados, silhuetas, sombras, brilhos) e reaproveitados a cada quadro.
// Tudo e refeito quando o tamanho da casa em pixels muda (resize, troca de densidade de tela).
import { ARMOR, CORE, GEM, armorGemFor, armorTier, gemIndex } from './palette.js';

const PAD = 0.32; // margem em volta da casa (brilho, sombra)
const LIGHT = [-0.62, -0.78];
// Mesmas faixas de vida de GEM. A embalagem depende da vida inicial e permanece ao levar dano.
const PACK_NAMES = [null, 'buffalo-ranch', 'chile-toreado', 'lava', 'dragon-de-fuego', 'dragon-de-hielo', 'queso-fusion'];
const ARMOR_PACKS = [5, 1, 3];
const packUrls = PACK_NAMES.map(name => name && new URL(`../../assets/empaques/${name}.webp`, import.meta.url).href);
const packImages = [];
let packLoad;

export function loadPacks() {
  if (!packLoad) {
    packLoad = Promise.all(packUrls.slice(1).map((url, i) => new Promise(done => {
      const img = new Image();
      img.onload = () => { packImages[i + 1] = img; done(); };
      img.onerror = () => done(); // a gema continua visivel se o arquivo faltar
      img.src = url;
    })));
  }
  return packLoad;
}

export function chapterPackUrl(kind) {
  return packUrls[kind === 'armor' ? ARMOR_PACKS[0] : kind];
}

function drawPack(ctx, S, index, height) {
  const img = packImages[index];
  if (!img) return;
  // Os seis originais medem 221 x 185. Este recorte so descarta margem transparente.
  const h = S * height, w = h * 162 / 175;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, 30, 4, 162, 175, -w / 2, -h / 2 - S * 0.018, w, h);
}

function canvas(w, h) {
  const c = typeof OffscreenCanvas !== 'undefined' && !/^((?!chrome|android).)*safari/i.test(navigator.userAgent)
    ? new OffscreenCanvas(w, h)
    : Object.assign(document.createElement('canvas'), { width: w, height: h });
  return c;
}

function hex(c) {
  const n = parseInt(c.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
function mix(a, b, t) {
  const A = hex(a), B = hex(b);
  const r = A.map((v, i) => Math.round(v + (B[i] - v) * t));
  return `rgb(${r[0]},${r[1]},${r[2]})`;
}

function toHex([r, g, b]) {
  return `#${[r, g, b].map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('')}`;
}
/** Gira o matiz de uma cor (graus): variacao discreta entre cristais iguais. */
function hueShift(c, deg) {
  let [r, g, b] = hex(c).map((v) => v / 255);
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2;
  let h = 0, s = 0;
  if (mx !== mn) {
    const d = mx - mn;
    s = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn);
    h = mx === r ? (g - b) / d + (g < b ? 6 : 0) : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
    h /= 6;
  }
  h = (h + deg / 360 + 1) % 1;
  const f = (p, q, t) => { t = (t + 1) % 1; return t < 1 / 6 ? p + (q - p) * 6 * t : t < 1 / 2 ? q : t < 2 / 3 ? p + (q - p) * (2 / 3 - t) * 6 : p; };
  if (!s) return toHex([l * 255, l * 255, l * 255]);
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s, p = 2 * l - q;
  return toHex([f(p, q, h + 1 / 3) * 255, f(p, q, h) * 255, f(p, q, h - 1 / 3) * 255]);
}
const VARIANT_DEG = [0, 7, -7];
function gemVariant(g, v) {
  const d = VARIANT_DEG[v % 3];
  if (!d) return g;
  return { ...g, base: hueShift(g.base, d), light: hueShift(g.light, d * 0.6), dark: hueShift(g.dark, d), glow: hueShift(g.glow, d) };
}

/** Octogono (quadrado chanfrado) em coordenadas da casa (-0.5..0.5). */
export function octagon(h, c) {
  return [[-h + c, -h], [h - c, -h], [h, -h + c], [h, h - c], [h - c, h], [-h + c, h], [-h, h - c], [-h, -h + c]];
}

function path(ctx, pts, S) {
  ctx.beginPath();
  pts.forEach(([x, y], i) => (i ? ctx.lineTo(x * S, y * S) : ctx.moveTo(x * S, y * S)));
  ctx.closePath();
}

function facetShade(p0, p1) {
  const mx = (p0[0] + p1[0]) / 2;
  const my = (p0[1] + p1[1]) / 2;
  const m = Math.hypot(mx, my) || 1;
  return (mx / m) * LIGHT[0] + (my / m) * LIGHT[1]; // -1..1
}

function shadeColor(g, s) {
  const t = 0.5 + 0.5 * s;
  return t > 0.5 ? mix(g.base, g.light, (t - 0.5) * 2 * 0.8) : mix(g.dark, g.base, t * 2);
}

/** Gema facetada: octogono externo, mesa interna e 8 facetas iluminadas de cima/esquerda. */
function drawGem(ctx, S, g, { h = 0.46, c = 0.13, k = 0.52, gloss = true } = {}) {
  const outer = octagon(h, c);
  const inner = octagon(h * k, c * k);
  for (let i = 0; i < 8; i++) {
    const j = (i + 1) % 8;
    ctx.beginPath();
    ctx.moveTo(outer[i][0] * S, outer[i][1] * S);
    ctx.lineTo(outer[j][0] * S, outer[j][1] * S);
    ctx.lineTo(inner[j][0] * S, inner[j][1] * S);
    ctx.lineTo(inner[i][0] * S, inner[i][1] * S);
    ctx.closePath();
    ctx.fillStyle = shadeColor(g, facetShade(outer[i], outer[j]));
    ctx.fill();
  }
  // mesa
  path(ctx, inner, S);
  const tg = ctx.createLinearGradient(-h * k * S, -h * k * S, h * k * S, h * k * S);
  tg.addColorStop(0, mix(g.base, g.light, 0.55));
  tg.addColorStop(0.55, g.base);
  tg.addColorStop(1, mix(g.base, g.dark, 0.35));
  ctx.fillStyle = tg;
  ctx.fill();
  // juntas das facetas
  ctx.strokeStyle = 'rgba(255,255,255,0.22)';
  ctx.lineWidth = Math.max(1, S * 0.012);
  for (let i = 0; i < 8; i++) {
    ctx.beginPath();
    ctx.moveTo(outer[i][0] * S, outer[i][1] * S);
    ctx.lineTo(inner[i][0] * S, inner[i][1] * S);
    ctx.stroke();
  }
  path(ctx, inner, S);
  ctx.strokeStyle = 'rgba(255,255,255,0.28)';
  ctx.stroke();
  if (gloss) {
    // faixa de brilho diagonal recortada na mesa
    ctx.save();
    path(ctx, inner, S);
    ctx.clip();
    ctx.fillStyle = 'rgba(255,255,255,0.22)';
    ctx.beginPath();
    ctx.moveTo(-h * S, -h * 0.1 * S);
    ctx.lineTo(-h * 0.1 * S, -h * S);
    ctx.lineTo(h * 0.15 * S, -h * S);
    ctx.lineTo(-h * S, h * 0.15 * S);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
    // brilho estrelado no canto de luz
    const sx = -h * 0.55 * S, sy = -h * 0.55 * S, r = S * 0.07;
    ctx.fillStyle = 'rgba(255,255,255,0.9)';
    ctx.beginPath();
    ctx.moveTo(sx, sy - r);
    ctx.quadraticCurveTo(sx, sy, sx + r, sy);
    ctx.quadraticCurveTo(sx, sy, sx, sy + r);
    ctx.quadraticCurveTo(sx, sy, sx - r, sy);
    ctx.quadraticCurveTo(sx, sy, sx, sy - r);
    ctx.fill();
  }
  // borda: clara em cima/esquerda, escura embaixo/direita
  path(ctx, outer, S);
  const eg = ctx.createLinearGradient(-h * S, -h * S, h * S, h * S);
  eg.addColorStop(0, 'rgba(255,255,255,0.75)');
  eg.addColorStop(0.5, 'rgba(255,255,255,0.18)');
  eg.addColorStop(1, 'rgba(0,0,20,0.45)');
  ctx.strokeStyle = eg;
  ctx.lineWidth = Math.max(1, S * 0.022);
  ctx.stroke();
}

function drawArmor(ctx, S, hp) {
  const h = 0.46, c = 0.12, hi = 0.29, ci = 0.075;
  const outer = octagon(h, c);
  const inner = octagon(hi, ci);
  const steel = { base: ARMOR.frameMid, light: ARMOR.frameLight, dark: ARMOR.frameDark };
  for (let i = 0; i < 8; i++) {
    const j = (i + 1) % 8;
    ctx.beginPath();
    ctx.moveTo(outer[i][0] * S, outer[i][1] * S);
    ctx.lineTo(outer[j][0] * S, outer[j][1] * S);
    ctx.lineTo(inner[j][0] * S, inner[j][1] * S);
    ctx.lineTo(inner[i][0] * S, inner[i][1] * S);
    ctx.closePath();
    ctx.fillStyle = shadeColor(steel, facetShade(outer[i], outer[j]) * 0.9);
    ctx.fill();
  }
  // ranhura no meio da moldura
  path(ctx, octagon((h + hi) / 2, (c + ci) / 2), S);
  ctx.strokeStyle = 'rgba(20,24,60,0.55)';
  ctx.lineWidth = Math.max(1, S * 0.018);
  ctx.stroke();
  path(ctx, octagon((h + hi) / 2 + 0.012, (c + ci) / 2), S);
  ctx.strokeStyle = 'rgba(255,255,255,0.25)';
  ctx.lineWidth = Math.max(1, S * 0.01);
  ctx.stroke();
  // rebites no meio de cada lado
  for (const [x, y] of [[0, -0.375], [0.375, 0], [0, 0.375], [-0.375, 0]]) {
    const r = S * 0.038;
    const g = ctx.createRadialGradient(x * S - r * 0.35, y * S - r * 0.35, r * 0.1, x * S, y * S, r);
    g.addColorStop(0, '#ffffff');
    g.addColorStop(0.6, ARMOR.frameMid);
    g.addColorStop(1, ARMOR.frameDark);
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x * S, y * S, r, 0, Math.PI * 2);
    ctx.fill();
  }
  // gema funda no centro
  drawGem(ctx, S, armorGemFor(hp), { h: hi - 0.012, c: ci, k: 0.5 });
  path(ctx, inner, S);
  ctx.strokeStyle = 'rgba(10,12,40,0.7)';
  ctx.lineWidth = Math.max(1, S * 0.02);
  ctx.stroke();
  path(ctx, outer, S);
  const eg = ctx.createLinearGradient(-h * S, -h * S, h * S, h * S);
  eg.addColorStop(0, 'rgba(255,255,255,0.85)');
  eg.addColorStop(1, 'rgba(0,0,20,0.6)');
  ctx.strokeStyle = eg;
  ctx.lineWidth = Math.max(1, S * 0.024);
  ctx.stroke();
}

function drawCore(ctx, S) {
  const h = 0.46, c = 0.17;
  const outer = octagon(h, c);
  const inner = octagon(0.27, 0.1);
  const shell = { base: CORE.shellLight, light: '#8f6cc8', dark: CORE.shellDark };
  for (let i = 0; i < 8; i++) {
    const j = (i + 1) % 8;
    ctx.beginPath();
    ctx.moveTo(outer[i][0] * S, outer[i][1] * S);
    ctx.lineTo(outer[j][0] * S, outer[j][1] * S);
    ctx.lineTo(inner[j][0] * S, inner[j][1] * S);
    ctx.lineTo(inner[i][0] * S, inner[i][1] * S);
    ctx.closePath();
    ctx.fillStyle = shadeColor(shell, facetShade(outer[i], outer[j]));
    ctx.fill();
  }
  path(ctx, inner, S);
  ctx.fillStyle = '#140c26';
  ctx.fill();
  // raios de ambar saindo do nucleo (silhueta propria, legivel sem cor)
  ctx.strokeStyle = CORE.rim;
  ctx.lineCap = 'round';
  for (let i = 0; i < 8; i++) {
    const a = (i * Math.PI) / 4;
    const r0 = i % 2 ? 0.29 : 0.27, r1 = i % 2 ? 0.37 : 0.42;
    ctx.lineWidth = Math.max(1, S * (i % 2 ? 0.022 : 0.034));
    ctx.beginPath();
    ctx.moveTo(Math.cos(a) * r0 * S, Math.sin(a) * r0 * S);
    ctx.lineTo(Math.cos(a) * r1 * S, Math.sin(a) * r1 * S);
    ctx.stroke();
  }
  // nucleo
  const r = 0.212 * S;
  const g = ctx.createRadialGradient(-r * 0.25, -r * 0.3, r * 0.05, 0, 0, r);
  g.addColorStop(0, CORE.hot);
  g.addColorStop(0.35, CORE.nucleus);
  g.addColorStop(0.8, CORE.glow);
  g.addColorStop(1, '#c2410f');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,240,200,0.8)';
  ctx.lineWidth = Math.max(1, S * 0.014);
  ctx.stroke();
  path(ctx, outer, S);
  ctx.strokeStyle = CORE.rim;
  ctx.lineWidth = Math.max(1.2, S * 0.03);
  ctx.stroke();
  path(ctx, octagon(h - 0.035, c - 0.02), S);
  ctx.strokeStyle = 'rgba(255,200,120,0.25)';
  ctx.lineWidth = Math.max(1, S * 0.012);
  ctx.stroke();
}

export class Sprites {
  constructor() {
    this.S = 0;
    this.cache = new Map();
  }

  /** S = tamanho da casa em pixels de tela. */
  setSize(S) {
    S = Math.max(8, Math.round(S));
    if (S === this.S) return false;
    this.S = S;
    this.cache.clear();
    return true;
  }

  get box() {
    return Math.ceil(this.S * (1 + PAD * 2));
  }

  _make(key, draw) {
    let c = this.cache.get(key);
    if (c) return c;
    const B = this.box;
    c = canvas(B, B);
    const ctx = c.getContext('2d');
    ctx.translate(B / 2, B / 2);
    draw(ctx, this.S);
    this.cache.set(key, c);
    return c;
  }

  common(hp, variant = 0) {
    return this.gem(gemIndex(hp), variant);
  }

  /** Gema pela cor (1 a 6), sem passar pela vida: cartoes da tela de fases. */
  gem(idx, variant = 0) {
    return this._make(`c${idx}v${variant % 3}`, (ctx, S) => {
      drawGem(ctx, S, gemVariant(GEM[idx], variant));
      drawPack(ctx, S, idx, 0.86);
    });
  }

  armor(hp) {
    const tier = armorTier(hp);
    return this._make(`a${tier}`, (ctx, S) => {
      drawArmor(ctx, S, hp);
      drawPack(ctx, S, ARMOR_PACKS[tier], 0.72);
    });
  }

  core() {
    return this._make('core', (ctx, S) => {
      drawCore(ctx, S);
      drawPack(ctx, S, 6, 0.76);
      // O raio permanece visivel acima do numero e distingue o nucleo mesmo sem cor.
      ctx.translate(S * 0.275, -S * 0.275);
      ctx.beginPath();
      ctx.arc(0, 0, S * 0.115, 0, Math.PI * 2);
      ctx.fillStyle = '#391a12';
      ctx.fill();
      ctx.lineWidth = S * 0.018;
      ctx.strokeStyle = CORE.rim;
      ctx.stroke();
      path(ctx, [[0.04, -0.081], [-0.059, 0.016], [-0.011, 0.016], [-0.035, 0.078], [0.062, -0.025], [0.014, -0.025]], S);
      ctx.fillStyle = '#fff1ac';
      ctx.fill();
    });
  }

  forTarget(t) {
    if (t.type === 'core') return this.core();
    if (t.type === 'reinforced') return this.armor(t.maxHp);
    return this.common(t.maxHp, t.variant || 0);
  }

  /** Silhueta branca (flash de impacto). */
  white(type, color = '#ffffff') {
    return this._make(`w${type}${color}`, (ctx, S) => {
      path(ctx, type === 'core' ? octagon(0.46, 0.17) : octagon(0.46, type === 'reinforced' ? 0.12 : 0.13), S);
      ctx.fillStyle = color;
      ctx.fill();
    });
  }

  /** Sombra suave embaixo do cristal. */
  shadow() {
    return this._make('shadow', (ctx, S) => {
      ctx.shadowColor = 'rgba(2,3,20,0.75)';
      ctx.shadowBlur = S * 0.18;
      ctx.shadowOffsetX = 0;
      ctx.shadowOffsetY = 4000;
      ctx.translate(0, -4000);
      path(ctx, octagon(0.44, 0.13), S);
      ctx.fillStyle = '#000';
      ctx.fill();
    });
  }

  /** Brilho radial (para composicao "lighter"); tamanho em pixels do raio. */
  glow(color, r = 64) {
    const key = `g${color}${r}`;
    let c = this.cache.get(key);
    if (c) return c;
    const D = Math.ceil(r * 2);
    c = canvas(D, D);
    const ctx = c.getContext('2d');
    const g = ctx.createRadialGradient(r, r, 0, r, r, r);
    g.addColorStop(0, color);
    g.addColorStop(0.25, color.replace(/rgb\(([^)]+)\)/, 'rgba($1,0.55)'));
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.globalAlpha = 1;
    ctx.fillRect(0, 0, D, D);
    this.cache.set(key, c);
    return c;
  }
}

/** Converte #rrggbb em rgb(r,g,b) (o gerador de brilho espera esse formato). */
export function rgb(hexColor) {
  const [r, g, b] = hex(hexColor);
  return `rgb(${r},${g},${b})`;
}
export { mix, PAD };

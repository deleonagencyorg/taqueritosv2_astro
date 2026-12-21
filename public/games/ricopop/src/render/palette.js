// Paleta e aparencias (skins). Cores de cristal vem da vida inicial: a identidade de cada pedra nao muda
// enquanto ela racha, entao o tabuleiro continua legivel.

export const INK = {
  bgTop: '#1a1450',
  bgMid: '#10123a',
  bgBottom: '#0a1430',
  arena: '#0f1238',
  arenaEdge: '#232a6b',
  rail: '#7f8cff',
  text: '#f4f1ff',
  soft: '#a9a6d6',
  danger: '#ff3d6e',
  warn: '#ffb547',
};

// Cenario por capitulo (5 fases cada). Fundo e moldura mudam; a arena continua escura para as gemas brilharem.
// kind = estilo das particulas e dos detalhes (ice: neve caindo e geada; forge: brasas subindo e calor; geode: brilhos;
// bubble: bolhas subindo). ink = linhas da folha de projeto; neon = pulsos que correm pela grade; heat = brilho do fundo.
export const THEMES = {
  ice: {
    id: 'ice', kind: 'ice', bg: ['#0e2a4c', '#0a1c3a', '#06112a'], panel: ['#0e2f4a', '#0b2238', '#091a2c'],
    edge: 'rgba(130,210,255,0.4)', rail: [140, 215, 255], dot: '150,210,255', shard: [195, 205, 185], mote: '200,235,255', light: 'rgba(150,220,255,', ink: '140,205,255', neon: '#4fdcff', heat: '120,220,255',
  },
  geode: {
    id: 'geode', kind: 'geode', bg: ['#1a1450', '#10123a', '#0a1430'], panel: ['#141748', '#0f1238', '#0c1030'],
    edge: 'rgba(120,130,230,0.35)', rail: [150, 160, 255], dot: '160,170,255', shard: [265, 300, 190], mote: '190,170,255', light: 'rgba(170,140,255,', ink: '165,155,255', neon: '#9d7dff', heat: '170,140,255',
  },
  forge: {
    id: 'forge', kind: 'forge', bg: ['#2a1230', '#1a0e26', '#120818'], panel: ['#2a1622', '#1d1020', '#140a18'],
    edge: 'rgba(255,170,110,0.4)', rail: [255, 180, 120], dot: '255,190,150', shard: [32, 18, 350], mote: '255,170,90', light: 'rgba(255,170,90,', ink: '255,185,150', neon: '#ff8a3d', heat: '255,120,50',
  },
  emerald: {
    id: 'emerald', kind: 'geode', bg: ['#0c2c28', '#082220', '#051815'], panel: ['#0d302b', '#0a2522', '#081c1a'],
    edge: 'rgba(110,240,190,0.38)', rail: [120, 240, 195], dot: '140,240,200', shard: [150, 165, 140], mote: '170,255,220', light: 'rgba(140,255,210,', ink: '130,235,195', neon: '#2bffb1', heat: '60,255,170',
  },
  coral: {
    id: 'coral', kind: 'bubble', bg: ['#0b2a3a', '#08202e', '#051622'], panel: ['#0c2e3e', '#0a2532', '#081c27'],
    edge: 'rgba(255,150,160,0.36)', rail: [255, 150, 160], dot: '150,230,240', shard: [350, 190, 10], mote: '200,245,255', light: 'rgba(140,235,255,', ink: '120,215,230', neon: '#ff6f8f', heat: '255,120,140',
  },
  amber: {
    id: 'amber', kind: 'geode', bg: ['#2a2111', '#1f180b', '#140f06'], panel: ['#2c2414', '#211a0e', '#18130a'],
    edge: 'rgba(255,205,120,0.4)', rail: [255, 205, 120], dot: '255,215,150', shard: [40, 30, 50], mote: '255,220,140', light: 'rgba(255,210,120,', ink: '255,210,140', neon: '#ffb92e', heat: '255,180,60',
  },
  obsidian: {
    id: 'obsidian', kind: 'forge', bg: ['#1f0a12', '#16070d', '#0d0408'], panel: ['#221017', '#190b11', '#12080c'],
    edge: 'rgba(255,110,130,0.38)', rail: [255, 110, 130], dot: '255,150,165', shard: [350, 340, 10], mote: '255,120,110', light: 'rgba(255,110,120,', ink: '255,140,155', neon: '#ff3355', heat: '255,60,80',
  },
  neon: {
    id: 'neon', kind: 'geode', bg: ['#1c0b30', '#140824', '#0c0518'], panel: ['#1e0e33', '#160a28', '#10071e'],
    edge: 'rgba(255,120,230,0.36)', rail: [255, 130, 230], dot: '230,160,255', shard: [310, 180, 280], mote: '120,255,250', light: 'rgba(255,120,230,', ink: '220,150,255', neon: '#ff4fd8', heat: '255,80,220',
  },
  storm: {
    id: 'storm', kind: 'ice', bg: ['#141d26', '#0f161d', '#0a0f14'], panel: ['#16202a', '#111921', '#0c1218'],
    edge: 'rgba(210,255,110,0.34)', rail: [210, 255, 120], dot: '200,230,255', shard: [70, 200, 210], mote: '190,220,255', light: 'rgba(220,255,120,', ink: '170,205,235', neon: '#d4ff3a', heat: '200,255,90',
  },
  prism: {
    id: 'prism', kind: 'geode', bg: ['#17123c', '#0f0c2a', '#08061b'], panel: ['#181440', '#120f30', '#0d0b24'],
    edge: 'rgba(255,220,140,0.4)', rail: [255, 220, 150], dot: '230,220,255', shard: [45, 190, 300], mote: '255,240,200', light: 'rgba(255,225,150,', ink: '220,205,255', neon: '#ffd36e', heat: '255,200,120',
  },
};

// Capitulos: 5 fases cada, na ordem da campanha. key = nome traduzido; gem = cor do cartao na tela de fases.
export const CHAPTER_SIZE = 5;
export const CHAPTERS = [
  { key: 'chIce', theme: 'ice', gem: 1 },
  { key: 'chGeode', theme: 'geode', gem: 3 },
  { key: 'chForge', theme: 'forge', gem: 6 },
  { key: 'chEmerald', theme: 'emerald', gem: 2 },
  { key: 'chCoral', theme: 'coral', gem: 4 },
  { key: 'chAmber', theme: 'amber', gem: 6 },
  { key: 'chObsidian', theme: 'obsidian', gem: 5 },
  { key: 'chNeon', theme: 'neon', gem: 3 },
  { key: 'chStorm', theme: 'storm', gem: 1 },
  { key: 'chPrism', theme: 'prism', gem: 'armor' },
];
export const chapterForLevel = (index) => CHAPTERS[Math.max(0, Math.min(CHAPTERS.length - 1, Math.floor(index / CHAPTER_SIZE)))];
export const themeForLevel = (index) => THEMES[chapterForLevel(index).theme];

// comum por vida inicial: ciano, menta, violeta, coral, rosa, ambar
export const GEM = [
  null,
  { h: 190, base: '#2fd8ff', light: '#b8f4ff', dark: '#0b6fa8', glow: '#45e3ff' },
  { h: 158, base: '#2ff0a8', light: '#c2ffe6', dark: '#0b8a63', glow: '#4dffb8' },
  { h: 265, base: '#a274ff', light: '#e2d1ff', dark: '#4b2aa8', glow: '#b48cff' },
  { h: 8, base: '#ff6f61', light: '#ffd0c8', dark: '#a8302a', glow: '#ff8a78' },
  { h: 330, base: '#ff5fae', light: '#ffd1ea', dark: '#a0236a', glow: '#ff7cc0' },
  { h: 40, base: '#ffc14d', light: '#fff0c4', dark: '#a8701a', glow: '#ffd36e' },
];

// cor pela faixa de vida inicial (com reforcos as vidas passam de 6): 1 ciano, 2-3 menta, 4-6 violeta,
// 7-10 coral, 11-15 rosa, 16+ ambar. A cor diz "quao duro" de relance, igual em todas as fases.
export function gemIndex(hp) {
  return hp <= 1 ? 1 : hp <= 3 ? 2 : hp <= 6 ? 3 : hp <= 10 ? 4 : hp <= 15 ? 5 : 6;
}

export function gemFor(hp) {
  return GEM[gemIndex(hp)];
}

// reforcado: tres faixas de gema funda
export function armorTier(hp) {
  return hp <= 10 ? 0 : hp <= 18 ? 1 : 2;
}

// reforcado: moldura de aco azulado e uma gema funda por faixa de vida
export const ARMOR = {
  frameLight: '#e3e9ff',
  frameMid: '#8f9bd0',
  frameDark: '#3a4277',
  rivet: '#f5f7ff',
  gems: [
    { base: '#3d63ff', light: '#c3d0ff', dark: '#1a2a8c', glow: '#5b7cff' },
    { base: '#20c7d8', light: '#bff8ff', dark: '#0b5f6f', glow: '#3fe0ee' },
    { base: '#b45cff', light: '#ead2ff', dark: '#5a1f9e', glow: '#c27bff' },
  ],
};

export function armorGemFor(hp) {
  return ARMOR.gems[armorTier(hp)];
}

export const CORE = {
  shellLight: '#5b3f8f',
  shellDark: '#1e1438',
  rim: '#ffb84a',
  nucleus: '#ffd36b',
  hot: '#fff6d8',
  glow: '#ff9f2e',
};

// Aparencias da bola e do lancador (so visual, nunca mudam a jogada)
export const SKINS = [
  { id: 'spark', ball: '#ffffff', halo: '#7fe9ff', trail: '#5fd8ff', launcher: '#7f8cff', stars: 0 },
  { id: 'ember', ball: '#fff4e8', halo: '#ff9a5c', trail: '#ff7a45', launcher: '#ff7a59', stars: 6 },
  { id: 'mint', ball: '#f2fff9', halo: '#4dffb8', trail: '#2fe0a0', launcher: '#2fd39a', stars: 12 },
  { id: 'nova', ball: '#fbf4ff', halo: '#c08bff', trail: '#a274ff', launcher: '#a274ff', stars: 20 },
  { id: 'gold', ball: '#fffbea', halo: '#ffd36e', trail: '#ffc14d', launcher: '#f2b13d', stars: 30 },
  { id: 'prism', ball: '#ffffff', halo: 'prism', trail: 'prism', launcher: '#ff5fae', stars: 40 },
];

export const skinById = (id) => SKINS.find((s) => s.id === id) || SKINS[0];

// 12 tons fixos (o cache de brilho guarda um sprite por cor)
const PRISM = Array.from({ length: 12 }, (_, i) => {
  const h = i * 30, s = 0.95, l = 0.66;
  const k = (n) => (n + h / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  const f = (n) => Math.round(255 * (l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)))));
  return '#' + [f(0), f(8), f(4)].map((v) => v.toString(16).padStart(2, '0')).join('');
});

/** Cor do arco-iris da skin prism no instante t (s) e no indice i. */
export function prismHex(t, i = 0) {
  return PRISM[((Math.floor(t * 3 + i * 1.3) % 12) + 12) % 12];
}

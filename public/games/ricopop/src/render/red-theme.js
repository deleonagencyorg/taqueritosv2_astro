// Identidade visual da campanha Taqueritos, compartilhada pelos 50 cenarios.
// Atualiza os mesmos objetos usados pelos modulos ja carregados pelo navegador.
import { GEM, INK, THEMES } from './palette.js';

// A demonstracao atras do intro aprovado conserva seu cenario original.
export const MENU_SCENERY = { ...THEMES.geode };

export const RED_SCENERY = {
  bg: ['#3a1016', '#25090e', '#160509'],
  panel: ['#40121b', '#2f0b12', '#21070d'],
  edge: 'rgba(255,134,134,0.42)',
  rail: [255, 145, 140],
  dot: '255,150,142',
  shard: [350, 0, 10],
  mote: '255,175,160',
  light: 'rgba(255,125,125,',
  ink: '255,125,125',
  neon: '#ff4d5d',
  heat: '255,65,80',
};

export function applyRedTheme() {
  // Dragón de Hielo usa o azul escuro na faixa de 11 a 15 pontos de vida.
  Object.assign(GEM[5], { h: 215, base: '#488df2', light: '#b9ddff', dark: '#17448c', glow: '#72b7ff' });
  Object.assign(INK, {
    bgTop: '#3a1016', bgMid: '#25090e', bgBottom: '#160509',
    arena: '#2f0b12', arenaEdge: '#8a2839', rail: '#ff918c',
    text: '#fff3f1', soft: '#dda8a8',
  });
  for (const theme of Object.values(THEMES)) Object.assign(theme, RED_SCENERY);
}

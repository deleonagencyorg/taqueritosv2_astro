// Tuning central da simulacao. Tudo que muda o resultado de uma jogada mora aqui.
// Mudou algo aqui? Rode `node tools/validate.mjs` (replays das 15 fases) e sincronize o verificador do ranking.

export const SIM_VERSION = 1;

export const CFG = {
  // arena logica (unidades de mundo, independentes da tela)
  COLS: 7,
  SAFE_ROWS: 9, // linhas 0..8; um alvo na linha 9 cruza a linha de perigo
  CELL: 60,
  DANGER_GAP: 8, // a linha de perigo fica 8 unidades abaixo do fundo da ultima linha segura
  LAUNCH_ZONE: 124, // espaco livre entre a linha de perigo e a linha de coleta

  // bolas
  BALL_R: 7,
  BALLS: 10,
  SPEED: 510, // unidades por segundo de simulacao (8,5 casas/s)
  HZ: 120, // passos de simulacao por segundo
  LAUNCH_EVERY: 8, // passos entre bolas (66,7 ms)
  MIN_ANGLE_CD: 1500, // 15 graus acima da horizontal, em centesimos de grau
  MIN_VY_FRAC: 0.2588, // depois de um ricochete em quina, a bola nunca fica mais horizontal que 15 graus (igual ao disparo)
  MAX_ITER: 10, // colisoes resolvidas por bola por passo
  EPS: 0.01, // separacao apos colisao
  SEP: 0.5, // distancia que conta como "separou" do alvo (novo contato = novo dano)

  // tempo de uma rajada (em passos)
  END_SHOT_AFTER: 240, // 2 s
  AUTO_FAST_AFTER: 480, // 4 s
  BUDGET: 1440, // 12 s a partir do primeiro lancamento

  // dano
  CORE_HP: 3,
  BLAST_DMG: 3,
  PULSE_DMG: 3,
  PULSE_KILLS: 6, // alvos destruidos para encher a carga

  // pontuacao (deterministica: o servidor do ranking recalcula igual)
  PTS_HP: 50, // por ponto de vida inicial do alvo
  PTS_REINFORCED: 200, // extra por alvo reforcado
  PTS_CORE: 300, // nucleo vale fixo
  PTS_COMBO: 25, // k-esima destruicao da rajada vale +25*(k-1)
  PTS_COMBO_CAP: 40,
  PTS_CLEAR: 1000,
  PTS_SPARE_VOLLEY: 500, // por rajada sobrando abaixo de par+3
};

export const W = CFG.COLS * CFG.CELL; // 420
export const DANGER_Y = CFG.SAFE_ROWS * CFG.CELL + CFG.DANGER_GAP; // 548
export const FLOOR_Y = DANGER_Y + CFG.LAUNCH_ZONE; // 672
export const LAUNCH_X = W / 2;
export const LAUNCH_Y = FLOOR_Y - CFG.BALL_R - 1; // 664
export const STEP_SPEED = CFG.SPEED / CFG.HZ; // 4.25 unidades por passo

export const TYPE = { COMMON: 'common', REINFORCED: 'reinforced', CORE: 'core' };

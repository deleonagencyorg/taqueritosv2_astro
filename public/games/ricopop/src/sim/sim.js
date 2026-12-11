// Simulacao pura do Ricopop (sem navegador). Deterministica: mesmo nivel + mesmos disparos = mesmo resultado,
// em qualquer velocidade de reproducao e em qualquer motor JavaScript. O servidor do ranking roda este arquivo.
//
// Ciclo: READY -> fire() -> VOLLEY -> (RESOLVE) -> ADVANCE (+ reforco) -> finishAdvance() -> READY | LOST
//        Em qualquer momento da rajada, sem alvos vivos e sem reforcos pendentes -> WON (cancela lancamentos,
//        recolhe as bolas sem dano). Sem alvos vivos mas com reforcos: recolhe e o proximo reforco ja entra.
import { CFG, DANGER_Y, FLOOR_Y, LAUNCH_X, LAUNCH_Y, STEP_SPEED, TYPE, W } from './config.js';
import { cosSinCd } from './dmath.js';
import { CEIL, FLOOR, distToBox, makeHit, reflect, sweepBox, sweepWalls } from './physics.js';

export const PHASE = { READY: 'READY', VOLLEY: 'VOLLEY', ADVANCE: 'ADVANCE', WON: 'WON', LOST: 'LOST' };

const { COLS, CELL, BALL_R } = CFG;
const GRID_ROWS = CFG.SAFE_ROWS + 3;
const NEIGHBORS = [[-1, -1], [0, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [0, 1], [1, 1]];
const FOOTPRINT = [[-1, -1], [0, -1], [1, -1], [-1, 0], [0, 0], [1, 0], [-1, 1], [0, 1], [1, 1]];

/**
 * Le o mapa da fase. Cada linha tem 7 casas separadas por espaco:
 *   .   vazio          3   cristal comum com 3 de vida (1 a 9; N12 = comum com 12)
 *   R8  reforcado com 8 de vida          C   nucleo explosivo (vida padrao)   C4  nucleo com 4 de vida
 */
export function parseMap(map) {
  const targets = [];
  let id = 1;
  map.forEach((line, row) => {
    for (const c of parseRow(line, row)) targets.push({ id: id++, ...c, row });
  });
  return targets;
}

/** Uma linha do mapa (7 casas): [{ type, col, hp, maxHp }]. Comum vai de 1 a 9; com dois digitos use N12 etc. */
export function parseRow(line, row = 0) {
  const out = [];
  const cells = line.trim().split(/\s+/);
  if (cells.length !== COLS) throw new Error(`linha ${row} com ${cells.length} casas (precisa ${COLS}): "${line}"`);
  for (let col = 0; col < COLS; col++) {
    const tok = cells[col];
    if (tok === '.') continue;
    let type, hp;
    if (/^[1-9]$/.test(tok)) { type = TYPE.COMMON; hp = +tok; }
    else if (/^N\d{1,2}$/.test(tok)) { type = TYPE.COMMON; hp = +tok.slice(1); }
    else if (/^R\d{1,2}$/.test(tok)) { type = TYPE.REINFORCED; hp = +tok.slice(1); }
    else if (/^C\d{0,2}$/.test(tok)) { type = TYPE.CORE; hp = tok.length > 1 ? +tok.slice(1) : CFG.CORE_HP; }
    else throw new Error(`casa desconhecida "${tok}" na linha ${row}`);
    if (!(hp > 0 && hp <= 30)) throw new Error(`vida invalida "${tok}" na linha ${row}`);
    out.push({ type, col, hp, maxHp: hp });
  }
  return out;
}

export function targetPoints(t) {
  if (t.type === TYPE.CORE) return CFG.PTS_CORE;
  return CFG.PTS_HP * t.maxHp + (t.type === TYPE.REINFORCED ? CFG.PTS_REINFORCED : 0);
}

export function starsFor(volleys, par) {
  if (volleys <= par) return 3;
  if (volleys <= par + 2) return 2;
  return 1;
}

export class Sim {
  /**
   * level: { id, map, par, pulse: { enabled, charged } }
   */
  constructor(level) {
    this.level = level;
    this.targets = parseMap(level.map).map((t) => ({ ...t, alive: true, exploded: false }));
    this.byId = new Map(this.targets.map((t) => [t.id, t]));
    // reforcos: linhas que entram por cima, uma a cada rajada (depois da descida); a fase so termina sem elas
    this.waves = (level.waves || []).map((line, i) => parseRow(line, i));
    this.waveIdx = 0;
    this.nextTargetId = this.targets.length + 1;
    this.totalTargets = this.targets.length + this.waves.reduce((n, w) => n + w.length, 0);
    this.grid = new Array(COLS * GRID_ROWS).fill(null);
    for (const t of this.targets) this.grid[t.row * COLS + t.col] = t;
    this.alive = this.targets.length;
    this.phase = PHASE.READY;
    this.balls = [];
    this.nextBallId = 1;
    this.launched = 0;
    this.volleyStep = 0;
    this.totalSteps = 0;
    this.volleys = 0;
    this.angleCd = 9000;
    this.vx0 = 0;
    this.vy0 = 0;
    this.pulseBall = false;
    const p = level.pulse || {};
    this.pulse = { enabled: !!p.enabled, charged: !!p.enabled && !!p.charged, progress: p.enabled && p.charged ? CFG.PULSE_KILLS : 0, armed: false };
    this.kills = 0;
    this.combo = 0;
    this.bestCombo = 0;
    this.score = 0;
    this.stars = 0;
    this.lostIds = [];
    this.log = []; // [angulo cd, pulse 0/1, passo do End Shot ou -1]
    this.events = [];
    this.quiet = false;
    this.anomalies = { overlap: 0, repeat: 0, iter: 0 };
    this.queue = [];
    this._hit = makeHit();
    this._v = { vx: 0, vy: 0 };
  }

  emit(type, data) {
    if (this.quiet) return;
    data.type = type;
    data.step = this.totalSteps;
    this.events.push(data);
  }

  drain() {
    const e = this.events;
    this.events = [];
    return e;
  }

  get ballsLeft() {
    return CFG.BALLS - this.launched;
  }

  /** Reforcos que ainda vao entrar. */
  get wavesLeft() {
    return this.waves.length - this.waveIdx;
  }

  /** Cristais que ainda faltam quebrar: os vivos + os dos reforcos que nao entraram. */
  get remaining() {
    let n = this.alive;
    for (let i = this.waveIdx; i < this.waves.length; i++) n += this.waves[i].length;
    return n;
  }

  /** A proxima linha de reforco (para o aviso na tela) ou null. */
  get nextWave() {
    return this.waveIdx < this.waves.length ? this.waves[this.waveIdx] : null;
  }

  rect(t) {
    const x0 = t.col * CELL;
    const y0 = t.row * CELL;
    return [x0, y0, x0 + CELL, y0 + CELL];
  }

  at(col, row) {
    if (col < 0 || col >= COLS || row < 0 || row >= GRID_ROWS) return null;
    const t = this.grid[row * COLS + col];
    return t && t.alive ? t : null;
  }

  // ---------- comandos ----------

  validAngle(cd) {
    return Number.isInteger(cd) && cd >= CFG.MIN_ANGLE_CD && cd <= 18000 - CFG.MIN_ANGLE_CD;
  }

  setPulseArmed(on) {
    if (this.phase !== PHASE.READY || !this.pulse.enabled || !this.pulse.charged) return false;
    this.pulse.armed = !!on;
    return true;
  }

  fire(angleCd, usePulse = this.pulse.armed) {
    if (this.phase !== PHASE.READY || !this.validAngle(angleCd)) return false;
    const pulse = !!usePulse && this.pulse.enabled && this.pulse.charged;
    if (usePulse && !pulse) return false;
    if (pulse) {
      this.pulse.charged = false;
      this.pulse.progress = 0;
    }
    this.pulse.armed = false;
    this.pulseBall = pulse;
    this.angleCd = angleCd;
    const [c, s] = cosSinCd(angleCd);
    this.vx0 = c * STEP_SPEED;
    this.vy0 = -s * STEP_SPEED;
    this.phase = PHASE.VOLLEY;
    this.volleys++;
    this.launched = 0;
    this.volleyStep = 0;
    this.combo = 0;
    this.log.push([angleCd, pulse ? 1 : 0, -1]);
    this.emit('volleyStart', { angle: angleCd, pulse, volley: this.volleys });
    return true;
  }

  canEndShot() {
    return this.phase === PHASE.VOLLEY && this.volleyStep >= CFG.END_SHOT_AFTER;
  }

  endShot() {
    if (!this.canEndShot()) return false;
    this.log[this.log.length - 1][2] = this.volleyStep;
    this.collect('endShot');
    this.endVolley();
    return true;
  }

  /**
   * Segunda chance (anuncio recompensado; a fase continuada fica fora do recorde e do ranking):
   * depois de perder, todos os cristais sobem ate 3 linhas e a fase continua do mesmo ponto.
   */
  rescue() {
    if (this.phase !== PHASE.LOST) return false;
    let top = Infinity;
    for (const t of this.targets) if (t.alive) top = Math.min(top, t.row);
    if (!(top >= 1)) return false;
    const k = Math.min(3, top);
    this.grid.fill(null);
    const ids = [];
    for (const t of this.targets) {
      if (!t.alive) continue;
      t.row -= k;
      this.grid[t.row * COLS + t.col] = t;
      ids.push(t.id);
    }
    this.lostIds = [];
    this.rescues = (this.rescues || 0) + 1;
    this.phase = PHASE.READY;
    this.emit('rescue', { ids, shift: k });
    this.emit('ready', {});
    return true;
  }

  /** Depois da animacao de descida: volta a READY ou perde. */
  finishAdvance() {
    if (this.phase !== PHASE.ADVANCE) return;
    if (this.lostIds.length) {
      this.phase = PHASE.LOST;
      this.emit('lost', { ids: this.lostIds.slice() });
    } else {
      this.phase = PHASE.READY;
      this.emit('ready', {});
    }
  }

  // ---------- passo fixo ----------

  step() {
    if (this.phase !== PHASE.VOLLEY) return;
    while (this.launched < CFG.BALLS && this.volleyStep >= this.launched * CFG.LAUNCH_EVERY) this.launch();
    for (let i = 0; i < this.balls.length && this.phase === PHASE.VOLLEY; i++) {
      const b = this.balls[i];
      this.moveBall(b);
      if (b.done) {
        this.balls.splice(i, 1);
        i--;
      }
    }
    this.totalSteps++;
    if (this.phase !== PHASE.VOLLEY) return;
    this.volleyStep++;
    if (this.volleyStep >= CFG.BUDGET) {
      this.collect('budget');
      this.endVolley();
      return;
    }
    if (this.launched >= CFG.BALLS && this.balls.length === 0) this.endVolley();
  }

  launch() {
    const b = {
      id: this.nextBallId++,
      x: LAUNCH_X,
      y: LAUNCH_Y,
      vx: this.vx0,
      vy: this.vy0,
      pulse: this.pulseBall && this.launched === 0,
      contact: 0,
      done: false,
      bounces: 0,
    };
    this.launched++;
    this.balls.push(b);
    this.emit('launch', { ball: b.id, index: this.launched - 1, x: b.x, y: b.y, vx: b.vx, vy: b.vy, pulse: b.pulse });
  }

  /** Recolhe as bolas em voo (sem dano) e cancela as que faltam lancar. */
  collect(reason) {
    const balls = this.balls.map((b) => ({ ball: b.id, x: b.x, y: b.y, pulse: b.pulse }));
    const cancelled = CFG.BALLS - this.launched;
    this.launched = CFG.BALLS;
    this.balls = [];
    this.emit('collect', { reason, balls, cancelled });
  }

  endVolley() {
    if (this.phase !== PHASE.VOLLEY) return;
    this.emit('volleyEnd', { combo: this.combo, volley: this.volleys });
    // RESOLVE: a fila de dano ja foi processada a cada impacto; vitoria antes de qualquer descida
    if (this.alive === 0 && this.wavesLeft === 0) return this.win();
    // ADVANCE: desce uma linha, uma vez
    const lost = [];
    const moved = [];
    this.grid.fill(null);
    for (const t of this.targets) {
      if (!t.alive) continue;
      t.row++;
      this.grid[t.row * COLS + t.col] = t;
      moved.push(t.id);
      if ((t.row + 1) * CELL >= DANGER_Y) lost.push(t.id);
    }
    this.lostIds = lost;
    this.phase = PHASE.ADVANCE;
    this.emit('advance', { ids: moved, lost });
    // reforco: a proxima linha entra na linha de cima, que acabou de ficar livre
    if (this.wavesLeft > 0 && !lost.length) {
      const wave = this.waves[this.waveIdx++];
      const ids = [];
      for (const c of wave) {
        const t = { id: this.nextTargetId++, type: c.type, col: c.col, row: 0, hp: c.hp, maxHp: c.maxHp, alive: true, exploded: false, wave: this.waveIdx };
        this.targets.push(t);
        this.byId.set(t.id, t);
        this.grid[t.col] = t;
        this.alive++;
        ids.push(t.id);
      }
      this.emit('reinforce', { ids, wave: this.waveIdx, left: this.wavesLeft });
    }
  }

  win() {
    this.phase = PHASE.WON;
    if (this.balls.length || this.launched < CFG.BALLS) this.collect('won');
    const par = this.level.par || 3;
    const spare = Math.max(0, par + 3 - this.volleys);
    const bonus = CFG.PTS_CLEAR + spare * CFG.PTS_SPARE_VOLLEY;
    this.score += bonus;
    this.stars = starsFor(this.volleys, par);
    this.emit('won', { volleys: this.volleys, bonus, score: this.score, stars: this.stars });
  }

  // ---------- movimento e colisao ----------

  moveBall(b) {
    const hit = this._hit;
    const v = this._v;
    v.vx = b.vx;
    v.vy = b.vy;
    let rem = 1;
    let iter = 0;
    this.fixOverlap(b);
    while (rem > 1e-12 && iter < CFG.MAX_ITER) {
      iter++;
      const dx = v.vx * rem;
      const dy = v.vy * rem;
      hit.t = Infinity;
      sweepWalls(b.x, b.y, dx, dy, hit, true);
      this.sweepTargets(b.x, b.y, dx, dy, hit);
      if (hit.t > 1) {
        b.x += dx;
        b.y += dy;
        rem = 0;
        break;
      }
      b.x += dx * hit.t;
      b.y += dy * hit.t;
      if (hit.id === FLOOR) {
        b.done = true;
        b.vx = v.vx;
        b.vy = v.vy;
        this.emit('return', { ball: b.id, x: b.x, y: FLOOR_Y - BALL_R });
        return;
      }
      rem *= 1 - hit.t;
      const nx = hit.nx;
      const ny = hit.ny;
      b.x += nx * CFG.EPS;
      b.y += ny * CFG.EPS;
      reflect(v, nx, ny, STEP_SPEED);
      b.bounces++;
      if (hit.id < 0) {
        this.emit('wall', { ball: b.id, x: b.x, y: b.y, nx, ny, ceil: hit.id === CEIL, pulse: b.pulse });
      } else {
        const t = this.byId.get(hit.id);
        if (b.contact === t.id) {
          this.anomalies.repeat++; // mesmo contato resolvido de novo: reflete, sem dano extra
        } else {
          b.contact = t.id;
          this.impact(b, t, nx, ny, hit.corner);
          if (this.phase !== PHASE.VOLLEY) return; // venceu no meio do passo
        }
      }
    }
    if (iter >= CFG.MAX_ITER && rem > 1e-12) this.anomalies.iter++;
    b.vx = v.vx;
    b.vy = v.vy;
    if (b.contact) {
      const t = this.byId.get(b.contact);
      if (!t.alive) b.contact = 0;
      else {
        const [x0, y0, x1, y1] = this.rect(t);
        if (distToBox(b.x, b.y, x0, y0, x1, y1) > BALL_R + CFG.SEP) b.contact = 0;
      }
    }
  }

  sweepTargets(px, py, dx, dy, hit) {
    const minX = Math.min(px, px + dx) - BALL_R;
    const maxX = Math.max(px, px + dx) + BALL_R;
    const minY = Math.min(py, py + dy) - BALL_R;
    const maxY = Math.max(py, py + dy) + BALL_R;
    const c0 = Math.max(0, Math.floor(minX / CELL));
    const c1 = Math.min(COLS - 1, Math.floor(maxX / CELL));
    const r0 = Math.max(0, Math.floor(minY / CELL));
    const r1 = Math.min(GRID_ROWS - 1, Math.floor(maxY / CELL));
    for (let row = r0; row <= r1; row++) {
      for (let col = c0; col <= c1; col++) {
        const t = this.grid[row * COLS + col];
        if (!t || !t.alive) continue;
        const x0 = col * CELL;
        const y0 = row * CELL;
        sweepBox(px, py, dx, dy, x0, y0, x0 + CELL, y0 + CELL, hit, t.id);
      }
    }
  }

  /** Salvaguarda: bola dentro de um alvo nunca deveria acontecer. Empurra pelo menor caminho e conta a anomalia. */
  fixOverlap(b) {
    const col = Math.floor(b.x / CELL);
    const row = Math.floor(b.y / CELL);
    for (let r = row - 1; r <= row + 1; r++) {
      for (let c = col - 1; c <= col + 1; c++) {
        const t = this.at(c, r);
        if (!t) continue;
        const [x0, y0, x1, y1] = this.rect(t);
        if (distToBox(b.x, b.y, x0, y0, x1, y1) >= BALL_R - 1e-6) continue;
        this.anomalies.overlap++;
        const opts = [
          [x0 - BALL_R - CFG.EPS - b.x, 0],
          [x1 + BALL_R + CFG.EPS - b.x, 0],
          [0, y0 - BALL_R - CFG.EPS - b.y],
          [0, y1 + BALL_R + CFG.EPS - b.y],
        ];
        let best = opts[0];
        for (const o of opts) if (Math.abs(o[0]) + Math.abs(o[1]) < Math.abs(best[0]) + Math.abs(best[1])) best = o;
        b.x += best[0];
        b.y += best[1];
      }
    }
  }

  // ---------- dano e cadeias ----------

  impact(b, t, nx, ny, isCorner) {
    const x = b.x - nx * BALL_R;
    const y = b.y - ny * BALL_R;
    this.damage(t, 1, 'hit', 0, { ball: b.id, x, y, nx, ny, corner: isCorner });
    if (b.pulse) {
      b.pulse = false;
      const cells = [];
      for (const [ox, oy] of FOOTPRINT) {
        const c = t.col + ox;
        const r = t.row + oy;
        if (c < 0 || c >= COLS || r < 0) continue;
        cells.push([c, r]);
      }
      this.emit('pulse', { ball: b.id, target: t.id, col: t.col, row: t.row, x, y, cells });
      for (const [c, r] of cells) {
        const n = this.at(c, r);
        if (n) this.damage(n, CFG.PULSE_DMG, 'pulse', 1, null);
      }
    }
    this.processQueue();
    if (this.alive === 0 && this.phase === PHASE.VOLLEY) {
      if (this.wavesLeft === 0) this.win();
      else {
        // tabuleiro limpo antes dos reforcos acabarem: recolhe as bolas e o proximo reforco ja entra
        this.collect('clear');
        this.endVolley();
      }
    }
  }

  damage(t, amount, cause, depth, info) {
    if (!t.alive) return;
    t.hp -= amount;
    if (cause === 'hit') this.emit('hit', { target: t.id, hp: Math.max(0, t.hp), dmg: amount, ...info });
    else this.emit('splash', { target: t.id, hp: Math.max(0, t.hp), dmg: amount, cause, depth });
    if (t.hp <= 0) this.kill(t, cause, depth);
  }

  kill(t, cause, depth) {
    t.alive = false;
    t.hp = 0;
    this.alive--;
    this.kills++;
    this.combo++;
    if (this.combo > this.bestCombo) this.bestCombo = this.combo;
    const pts = targetPoints(t) + CFG.PTS_COMBO * Math.min(this.combo - 1, CFG.PTS_COMBO_CAP);
    this.score += pts;
    const p = this.pulse;
    if (p.enabled && !p.charged) {
      p.progress++;
      if (p.progress >= CFG.PULSE_KILLS) {
        p.progress = CFG.PULSE_KILLS;
        p.charged = true;
        this.emit('pulseCharged', {});
      }
    }
    this.emit('kill', { target: t.id, ttype: t.type, col: t.col, row: t.row, cause, depth, combo: this.combo, pts, alive: this.alive, remaining: this.remaining });
    if (t.type === TYPE.CORE && !t.exploded) {
      t.exploded = true;
      this.queue.push({ t, depth });
    }
  }

  processQueue() {
    while (this.queue.length) {
      const { t, depth } = this.queue.shift();
      const cells = NEIGHBORS.map(([ox, oy]) => [t.col + ox, t.row + oy]).filter(([c, r]) => c >= 0 && c < COLS && r >= 0);
      this.emit('blast', { target: t.id, col: t.col, row: t.row, depth, cells });
      for (const [c, r] of cells) {
        const n = this.at(c, r);
        if (n) this.damage(n, CFG.BLAST_DMG, 'blast', depth + 1, null);
      }
    }
  }

  // ---------- mira ----------

  /**
   * Caminho do primeiro disparo: trecho inicial e no maximo um ricochete em parede/teto; para no primeiro alvo.
   * Usa a mesma varredura e o mesmo reflexo da simulacao.
   */
  preview(angleCd, maxLen2 = 300) {
    const [c, s] = cosSinCd(angleCd);
    const v = { vx: c * STEP_SPEED, vy: -s * STEP_SPEED };
    const pts = [[LAUNCH_X, LAUNCH_Y]];
    const hit = makeHit();
    let x = LAUNCH_X;
    let y = LAUNCH_Y;
    let bounces = 0;
    for (let seg = 0; seg < 2; seg++) {
      const len = seg === 0 ? 4000 : maxLen2;
      const sc = len / STEP_SPEED;
      const dx = v.vx * sc;
      const dy = v.vy * sc;
      hit.t = Infinity;
      sweepWalls(x, y, dx, dy, hit, true);
      this.sweepTargets(x, y, dx, dy, hit);
      if (hit.t > 1) {
        pts.push([x + dx, y + dy]);
        return { pts, target: null, end: 'open', bounces };
      }
      x += dx * hit.t;
      y += dy * hit.t;
      pts.push([x, y]);
      if (hit.id === FLOOR) return { pts, target: null, end: 'floor', bounces };
      if (hit.id > 0) {
        const t = this.byId.get(hit.id);
        return { pts, target: t, end: 'target', nx: hit.nx, ny: hit.ny, bounces };
      }
      if (seg === 1) return { pts, target: null, end: 'wall', bounces };
      x += hit.nx * CFG.EPS;
      y += hit.ny * CFG.EPS;
      reflect(v, hit.nx, hit.ny, STEP_SPEED);
      bounces++;
    }
    return { pts, target: null, end: 'open', bounces };
  }

  // ---------- estado ----------

  /** Copia barata de um estado READY (sem bolas em voo). Para o solver e testes. */
  cloneReady() {
    if (this.phase !== PHASE.READY) throw new Error('cloneReady fora de READY');
    const c = new Sim(this.level);
    c.quiet = this.quiet;
    c.targets = this.targets.map((t) => ({ ...t }));
    c.byId = new Map(c.targets.map((t) => [t.id, t]));
    c.grid.fill(null);
    for (const t of c.targets) if (t.alive) c.grid[t.row * COLS + t.col] = t;
    c.waveIdx = this.waveIdx;
    c.nextTargetId = this.nextTargetId;
    c.alive = this.alive;
    c.volleys = this.volleys;
    c.totalSteps = this.totalSteps;
    c.nextBallId = this.nextBallId;
    c.pulse = { ...this.pulse };
    c.kills = this.kills;
    c.bestCombo = this.bestCombo;
    c.score = this.score;
    c.log = this.log.map((l) => l.slice());
    return c;
  }

  /** Roda a rajada inteira sem apresentacao (solver, validador). */
  runVolley(angleCd, usePulse = false) {
    if (!this.fire(angleCd, usePulse)) return false;
    while (this.phase === PHASE.VOLLEY) this.step();
    if (this.phase === PHASE.ADVANCE) this.finishAdvance();
    this.events.length = 0;
    return true;
  }

  /** Resumo do estado logico (para comparar 1x com 2x e para salvar). */
  snapshot() {
    return {
      phase: this.phase,
      volleys: this.volleys,
      kills: this.kills,
      score: this.score,
      bestCombo: this.bestCombo,
      pulse: { ...this.pulse },
      waveIdx: this.waveIdx,
      targets: this.targets.map((t) => [t.id, t.col, t.row, t.hp, t.alive ? 1 : 0]),
      balls: this.balls.map((b) => [b.id, b.x, b.y, b.vx, b.vy]),
      log: this.log.map((l) => l.slice()),
    };
  }
}

export { W, DANGER_Y, FLOOR_Y, LAUNCH_X, LAUNCH_Y };

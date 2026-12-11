// Controlador de uma fase: roda a simulacao em passo fixo, traduz eventos em imagem e som, cuida da mira,
// da velocidade, do End Shot, da descida animada e das telas de vitoria/derrota.
// Fichas de tentativa (attempt) impedem que callbacks atrasados de uma tentativa mexam na seguinte.
import { CFG, DANGER_Y, LAUNCH_X, LAUNCH_Y, W } from './sim/config.js';
import { PHASE, Sim } from './sim/sim.js';
import { LEVELS } from './levels.js';
import { t } from './i18n.js';
import { themeForLevel } from './render/palette.js';

const MAX_STEPS_FRAME = 30;

export class Game {
  constructor({ view, sound, hooks = {} }) {
    this.view = view;
    this.sound = sound;
    this.hooks = hooks;
    this.sim = null;
    this.index = 0;
    this.attempt = 0;
    this.mode = 'idle'; // idle | intro | play | won | lost
    this.paused = false;
    this.acc = 0;
    this.speed = 1; // escolha manual
    this.autoFast = false;
    this.forceNormal = false;
    // mira: "point" = aponta para o dedo/mouse; "drag" = o rumo do arraste (celular, comecando perto do lancador)
    this.aim = { active: false, cd: 9000, cdf: 9000, goal: 9000, cancel: false, clamped: false, pointer: null, key: false, keyT: 0, mode: 'point', sx: 0, sy: 0, moved: false, t0: 0, hover: false };
    this.prev = new Map();
    this.introT = 0;
    this.advanceT = -1;
    this.endT = 0;
    this.hitCount = 0;
    this.blasts = 0;
    this.pulseAnnounce = false;
    this.warned = false;
    this.lastOneSaid = false;
    this.comboSaid = 0;
    this.stats = null;
    this.reduced = false;
    this.haptics = true;
    this.hintOn = false;
    this.clock = 0;
    this.timers = [];
  }

  /** Agenda algo no relogio do jogo: para na pausa, morre se a tentativa mudar (reiniciar nao herda nada). */
  later(ms, fn) {
    this.timers.push({ at: this.clock + ms / 1000, fn, attempt: this.attempt });
  }

  runTimers() {
    if (!this.timers.length) return;
    const due = this.timers.filter((x) => x.at <= this.clock);
    if (!due.length) return;
    this.timers = this.timers.filter((x) => x.at > this.clock);
    for (const x of due) if (x.attempt === this.attempt) x.fn();
  }

  get level() {
    return LEVELS[this.index];
  }

  // O HUD e a mensagem de pontos acompanham as quebras visiveis, inclusive em cadeias atrasadas.
  get displayedScore() {
    return this.sim.phase === PHASE.VOLLEY && this.shown ? this.shown.score : this.sim.score;
  }

  start(index) {
    this.assisted = false;
    this.index = index;
    this.attempt++;
    this.sim = new Sim(LEVELS[index]);
    this.mode = 'intro';
    this.paused = false;
    this.acc = 0;
    this.autoFast = false;
    this.forceNormal = false;
    this.cancelAim();
    this.aim.cd = 9000;
    this.prev.clear();
    this.introT = 0;
    this.advanceT = -1;
    this.endT = 0;
    this.hitCount = 0;
    this.blasts = 0;
    this.pulseAnnounce = false;
    this.warned = false;
    this.lastOneSaid = false;
    this.comboSaid = 0;
    this.timers = [];
    this.hitStop = 0;
    this.frozen = 0;
    this.slowUntil = 0;
    this.view.fx.scale = 1;
    this.view.setTheme(themeForLevel(index));
    this.view.setLevel(this.sim, { intro: true });
    this.view.comboLabel = t('combo');
    const n = index + 1;
    this.hintOn = index === 0;
    this.hud();
    // intro: cristais aparecendo com notas subindo
    const count = this.sim.targets.length;
    for (let i = 0; i < count; i += 2) {
      this.later(i * 35 + 60, () => this.sound.play('hit_glass', { rate: Math.pow(2, ((i / 2) % 8) / 12 * 2 - 0.4), vol: 0.35 }));
    }
    if (index === LEVELS.length - 1) this.sound.voice('finale', { priority: 3, delay: 0.3 });
  }

  // ---------- estado para o HUD ----------

  threat() {
    if (!this.sim) return 0;
    let low = -1;
    for (const tt of this.sim.targets) if (tt.alive && tt.row > low) low = tt.row;
    if (low >= CFG.SAFE_ROWS - 1) return 2;
    if (low >= CFG.SAFE_ROWS - 2) return 1;
    return 0;
  }

  hud() {
    const s = this.sim;
    if (!s || !this.hooks.onHud) return;
    this.hooks.onHud({
      level: this.index + 1,
      attempt: this.attempt,
      alive: s.phase === PHASE.VOLLEY && this.shown ? this.shown.alive : s.remaining,
      total: s.totalTargets,
      waves: s.wavesLeft,
      wavesTotal: s.waves.length,
      // durante a rajada o placar acompanha o que ja quebrou na tela (a cadeia chega aos poucos)
      score: this.displayedScore,
      volley: s.volleys,
      phase: s.phase,
      mode: this.mode,
      pulse: s.pulse,
      speed: this.effectiveSpeed(),
      manualSpeed: this.speed,
      auto: this.autoFast && !this.forceNormal && this.speed === 1,
      canEnd: s.phase === PHASE.VOLLEY && s.canEndShot() && this.mode === 'play',
      par: s.level.par,
      threat: this.threat(),
    });
  }

  effectiveSpeed() {
    if (this.forceNormal) return 1;
    return this.speed === 2 || this.autoFast ? 2 : 1;
  }

  // ---------- comandos ----------

  canAim() {
    return !this.paused && this.sim && this.sim.phase === PHASE.READY && (this.mode === 'play' || (this.mode === 'intro' && this.introT > this.introReady()));
  }

  introReady() {
    return Math.min(0.9, this.sim.targets.length * 0.035 * 0.5 + 0.25);
  }

  /**
   * Comeca a mirar. Mouse, ou toque no alto da arena: aponta direto (mira = do lancador ate o ponto).
   * Toque na parte de baixo (onde o polegar fica): a mira nao pula; ela segue o RUMO do arraste a partir do
   * ponto onde o dedo encostou, e quanto mais longe o dedo vai, mais fino fica o ajuste.
   * sx, sy: posicao na tela (px), para o arraste nao depender da escala da arena.
   */
  aimStart(wx, wy, pointer, { touch = false, sx = 0, sy = 0 } = {}) {
    if (!this.canAim()) return false;
    if (this.mode === 'intro') this.mode = 'play';
    const a = this.aim;
    a.active = true;
    a.pointer = pointer;
    a.key = false;
    a.hover = false;
    a.cancel = false;
    a.moved = false;
    a.t0 = this.clock;
    a.sx = sx;
    a.sy = sy;
    a.mode = touch && wy > DANGER_Y - 40 ? 'drag' : 'point';
    a.goal = a.cdf = a.cd;
    this.aimMove(wx, wy, sx, sy);
    this.hintOn = false;
    this.fadeBanner();
    this.sound.setFocus?.(true);
    return true;
  }

  /** Angulo (centesimos de grau) do vetor (dx para a direita, dy para cima), preso entre os limites. */
  aimAngle(dx, up) {
    let deg = (Math.atan2(up, dx) * 180) / Math.PI;
    if (up < 2) deg = dx >= 0 ? 0 : 180;
    const cd = Math.round(deg * 100);
    this.aim.clamped = cd < CFG.MIN_ANGLE_CD || cd > 18000 - CFG.MIN_ANGLE_CD;
    return Math.max(CFG.MIN_ANGLE_CD, Math.min(18000 - CFG.MIN_ANGLE_CD, cd));
  }

  /** Mouse parado em cima da arena (computador): a mira acompanha sem precisar segurar o botao. */
  aimHover(wx, wy) {
    const a = this.aim;
    if (a.active || !this.canAim()) { a.hover = false; return; }
    a.hover = wy < LAUNCH_Y - 6 && wx > -20 && wx < W + 20;
    if (!a.hover) return;
    a.mode = 'point';
    a.cd = a.cdf = a.goal = this.aimAngle(wx - LAUNCH_X, LAUNCH_Y - wy);
    this.hintOn = false;
  }

  hoverOff() {
    this.aim.hover = false;
  }

  /** A faixa de abertura sai da frente assim que o jogador comeca a mirar. */
  fadeBanner() {
    const b = this.view.banner;
    if (b && !b.big && !b.fadeOut) b.fadeOut = 0.001;
  }

  aimMove(wx, wy, sx = 0, sy = 0) {
    const a = this.aim;
    if (!a.active) return;
    if (a.mode === 'drag') {
      const dx = sx - a.sx, up = a.sy - sy, len = Math.hypot(dx, up);
      // zona morta: encostar o dedo nao mexe na mira
      if (len < 12 && !a.moved) { a.cancel = false; return; }
      a.moved = true;
      // cancelar: voltar o dedo para onde encostou, ou puxar para baixo (solta ali e nao dispara)
      a.cancel = len < 12 || (up < -24 && -up > Math.abs(dx) * 0.7);
      if (a.cancel) return;
      a.goal = this.aimAngle(dx, up);
      return;
    }
    a.cancel = wy > LAUNCH_Y + 4;
    if (a.cancel) return;
    a.moved = true;
    a.cd = a.cdf = a.goal = this.aimAngle(wx - LAUNCH_X, LAUNCH_Y - wy);
  }

  aimEnd() {
    const a = this.aim;
    if (!a.active) return;
    this.sound.setFocus?.(false);
    // arraste: dispara no angulo que a guia mostra; um toque rapido sem arrastar nao dispara sem querer
    if (a.mode === 'drag') a.cd = Math.round(a.cdf = a.goal);
    const deliberate = a.mode === 'point' || a.moved || this.clock - a.t0 > 0.25;
    const fire = !a.cancel && deliberate;
    a.active = false;
    a.pointer = null;
    if (fire) this.fire();
    else if (deliberate) this.sound.back();
  }

  cancelAim() {
    if (this.aim.active && !this.aim.cancel) this.sound?.back();
    if (this.aim.active) this.sound?.setFocus?.(false);
    this.aim.active = false;
    this.aim.pointer = null;
    this.aim.cancel = false;
    this.aim.key = false;
    this.aim.hover = false;
  }

  keyAim(delta) {
    if (!this.canAim()) return;
    if (this.mode === 'intro') this.mode = 'play';
    this.aim.key = true;
    this.aim.keyT = 2.5;
    this.aim.cd = this.aim.cdf = this.aim.goal = Math.max(CFG.MIN_ANGLE_CD, Math.min(18000 - CFG.MIN_ANGLE_CD, this.aim.cd + delta));
    this.aim.clamped = false;
    this.aim.cancel = false;
    this.hintOn = false;
    this.fadeBanner();
  }

  keyFire() {
    if (!this.canAim()) return;
    if (this.mode === 'intro') this.mode = 'play';
    this.aim.key = false;
    this.fire();
  }

  fire() {
    const s = this.sim;
    if (!s || s.phase !== PHASE.READY || this.paused) return false;
    const armed = s.pulse.armed;
    if (!s.fire(this.aim.cd, armed)) return false;
    this.mode = 'play';
    this.autoFast = false;
    this.forceNormal = false;
    this.acc = 0;
    this.hitCount = 0;
    this.blasts = 0;
    this.comboSaid = 0;
    this.endT = 0;
    this.pulseOrbs = s.pulse.charged ? CFG.PULSE_KILLS : s.pulse.progress;
    this.frozen = 0;
    this.hitStop = 0;
    this.oneLeftStep = -1;
    this.shown = { score: s.score, alive: s.remaining, epoch: (this.shown?.epoch || 0) + 1 };
    if (armed) this.sound.play('pulse_charge', { vol: 0.8 });
    this.vibrate(8);
    this.hooks.onFire?.();
    this.handle(s.drain());
    this.hud();
    return true;
  }

  togglePulse() {
    const s = this.sim;
    if (!s || s.phase !== PHASE.READY || this.paused || !s.pulse.charged) return;
    s.setPulseArmed(!s.pulse.armed);
    this.fadeBanner();
    this.sound.play(s.pulse.armed ? 'pulse_charge' : 'ui_back', { vol: s.pulse.armed ? 0.7 : 1 });
    this.hud();
  }

  toggleSpeed() {
    const s = this.sim;
    if (this.effectiveSpeed() === 2) {
      this.speed = 1;
      if (s && s.phase === PHASE.VOLLEY) this.forceNormal = true;
    } else {
      this.speed = 2;
      this.forceNormal = false;
    }
    this.sound.click();
    this.hooks.onSpeed?.(this.speed);
    this.hud();
  }

  endShot() {
    const s = this.sim;
    if (!s || this.paused || !s.canEndShot()) return;
    s.endShot();
    this.sound.play('whoosh');
    this.handle(s.drain());
    this.hud();
  }

  setPaused(p) {
    this.paused = p;
    if (p) this.cancelAim();
    this.acc = 0;
  }

  vibrate(ms) {
    if (!this.haptics) return;
    try { navigator.vibrate?.(ms); } catch { /* sem vibracao */ }
  }

  // ---------- quadro ----------

  update(dt) {
    const s = this.sim;
    const view = this.view;
    if (!s) return;
    // arraste no celular: a mira escorrega ate o rumo do dedo (tira o tremido do dedo sem atrasar o jogador)
    const am = this.aim;
    if (am.active && am.mode === 'drag' && !am.cancel) {
      am.cdf += (am.goal - am.cdf) * (1 - Math.exp(-dt / 0.035));
      if (Math.abs(am.goal - am.cdf) < 2) am.cdf = am.goal;
      am.cd = Math.round(am.cdf);
    }
    if (!this.paused) {
      this.clock += dt;
      this.runTimers();
      if (this.mode === 'intro') {
        this.introT += dt;
        if (this.introT > 1.2) this.mode = 'play';
      }
      if (s.phase === PHASE.VOLLEY) this.runSteps(dt);
      else if (this.hitStop > 0) this.hitStop -= dt;
      // perigo: coracao batendo e musica abafada enquanto a proxima descida perde
      const inDanger = this.mode === 'play' && (s.phase === PHASE.READY || s.phase === PHASE.VOLLEY) && this.threat() === 2;
      this.sound.setDanger?.(inDanger);
      if (inDanger !== this.wasDanger) { this.wasDanger = inDanger; this.hud(); } // HUD fica vermelha no perigo
      if (inDanger) {
        this.hbT = (this.hbT ?? 0.7) + dt;
        if (this.hbT >= 0.7) { this.hbT = 0; this.sound.heartbeat?.(); this.view.beat = this.view.time; }
      } else this.hbT = 0.7;
      this.view.fx.scale = this.hitStop > 0 ? 0.04 : this.clock < (this.slowUntil || 0) ? 0.35 : 1;
      if (s.phase === PHASE.ADVANCE && this.advanceT >= 0) {
        this.advanceT += dt;
        if (this.advanceT > 0.42) {
          this.advanceT = -1;
          s.finishAdvance();
          this.handle(s.drain());
          this.hud();
        }
      }
      if (this.mode === 'won' || this.mode === 'lost') this.endT += dt;
      if (this.aim.keyT > 0) this.aim.keyT -= dt;
    }
    // interpolacao das bolas entre passos
    const a = s.phase === PHASE.VOLLEY ? Math.min(1, this.acc) : 1;
    const balls = s.balls.map((b) => {
      const p = this.prev.get(b.id);
      const rx = p ? p[0] + (b.x - p[0]) * a : b.x;
      const ry = p ? p[1] + (b.y - p[1]) * a : b.y;
      return { id: b.id, rx, ry, pulse: b.pulse, vx: b.vx, vy: b.vy };
    });
    const aiming = (this.aim.active && !this.aim.cancel) || (this.aim.key && this.aim.keyT > 0 && s.phase === PHASE.READY) || (this.aim.hover && s.phase === PHASE.READY && this.canAim());
    const preview = aiming ? s.preview(this.aim.cd) : null;
    // alvo previsto mudou: tique e vibracao curtinha (sente a mira "encaixar")
    const pid = preview && preview.target ? preview.target.id : 0;
    if (aiming && pid !== this.lastPreviewId) {
      if (pid) {
        this.sound.play('wall_tick', { rate: 1.7, vol: 1.6 });
        this.vibrate(4);
      }
    }
    this.lastPreviewId = aiming ? pid : -1;
    const state = {
      phase: s.phase,
      score: this.displayedScore,
      paused: this.paused,
      balls,
      aiming,
      aimCd: s.phase === PHASE.READY ? this.aim.cd : s.angleCd,
      preview,
      clamped: this.aim.clamped,
      cancel: this.aim.active && this.aim.cancel,
      cancelLabel: t('releaseCancel'),
      pulseArmed: s.pulse.armed,
      threat: this.threat(),
      progress: s.totalTargets ? 1 - s.remaining / s.totalTargets : 0,
      hint: this.hintOn && s.phase === PHASE.READY && !aiming && this.mode !== 'intro' ? this.hintTarget() : null,
      onAbsorb: (n) => this.sound.ballReturn(n),
    };
    if (this.aim.active && this.aim.cancel) state.aiming = true;
    if (state.aiming && !preview) state.preview = null;
    this.lastState = state;
    view.update(dt, state);
    if (this.aim.active && this.aim.cancel) state.preview = null;
    view.draw(state);
  }

  hintTarget() {
    // aponta para o cristal mais facil (o mais baixo e central)
    let best = null;
    for (const tt of this.sim.targets) if (tt.alive && (!best || tt.row > best.row || (tt.row === best.row && Math.abs(tt.col - 3) < Math.abs(best.col - 3)))) best = tt;
    if (!best) return null;
    return { x: best.col * CFG.CELL + CFG.CELL / 2, y: best.row * CFG.CELL + CFG.CELL + 30 };
  }

  runSteps(dt) {
    const s = this.sim;
    if (this.hitStop > 0) {
      this.hitStop -= dt;
      return;
    }
    const mult = this.effectiveSpeed();
    this.acc += dt * CFG.HZ * mult;
    let steps = Math.floor(this.acc);
    this.acc -= steps;
    if (steps > MAX_STEPS_FRAME) {
      steps = MAX_STEPS_FRAME; // sem rajada de recuperacao depois de um travamento
      this.acc = 0;
    }
    for (let i = 0; i < steps && s.phase === PHASE.VOLLEY; i++) {
      if (i === steps - 1) for (const b of s.balls) this.prev.set(b.id, [b.x, b.y]);
      s.step();
      this.handle(s.drain());
      // so falta um cristal: depois de 1 s procurando, acelera sozinho (sem espera morta)
      if (s.remaining === 1 && s.totalTargets > 3 && this.oneLeftStep < 0) this.oneLeftStep = s.volleyStep;
      const lonely = this.oneLeftStep >= 0 && s.volleyStep - this.oneLeftStep >= CFG.HZ;
      // (so com a rajada ainda no ar: no passo que fecha a rajada o 2x automatico nao religa)
      if (!this.autoFast && s.phase === PHASE.VOLLEY && (s.volleyStep >= CFG.AUTO_FAST_AFTER || lonely)) {
        this.autoFast = true;
        this.hud();
      }
      if (s.volleyStep === CFG.END_SHOT_AFTER) this.hud();
    }
  }

  // ---------- eventos ----------

  handle(events) {
    const s = this.sim;
    const sound = this.sound;
    const view = this.view;
    let hudDirty = false;
    for (const e of events) {
      const last = e.type === 'kill' && e.remaining === 0;
      // conta por evento (o estado do Pulso na simulacao ja pode estar cheio quando o evento chega aqui)
      view.onEvent(e, { last, pulseCharging: s.pulse.enabled && this.pulseOrbs < CFG.PULSE_KILLS });
      if (e.type === 'kill' && s.pulse.enabled) this.pulseOrbs++;
      const pan = e.x !== undefined ? ((e.x / W) * 2 - 1) * 0.5 : 0;
      switch (e.type) {
        case 'launch':
          sound.launch(e.index);
          break;
        case 'wall':
          if (sound.throttle('wall', 45)) sound.play('wall_tick', { rate: 0.9 + Math.random() * 0.3, pan });
          break;
        case 'hit': {
          const tt = s.byId.get(e.target);
          sound.hitNote(this.hitCount++, tt ? tt.type : 'common', pan);
          if (this.hitCount % 3 === 0) this.vibrate(4);
          break;
        }
        case 'kill': {
          const delay = e.vDelay ?? (e.depth || 0) * 0.07;
          const x = e.col * CFG.CELL + CFG.CELL / 2;
          if (this.shown) {
            const sh = this.shown, ep = sh.epoch;
            const apply = () => { if (this.shown && this.shown.epoch === ep) { this.shown.score += e.pts; this.shown.alive -= 1; this.hud(); } };
            if (delay > 0.01) this.later(delay * 1000, apply);
            else { sh.score += e.pts; sh.alive -= 1; }
          }
          sound.breakSound(e.ttype, e.combo, ((x / W) * 2 - 1) * 0.5, delay);
          hudDirty = true;
          this.comboVoice(e.combo);
          if (e.remaining === 1 && !this.lastOneSaid && s.totalTargets > 3) this.lastOneSaid = true;
          if (e.remaining === 0) this.finalBlow(e);
          break;
        }
        case 'blast':
          this.blasts++;
          sound.boom(e.depth, e.vDelay ?? e.depth * 0.07);
          if (this.blasts === 3) sound.voice('chain', { priority: 4, delay: 0.2 });
          this.vibrate(this.blasts >= 2 ? [10, 30, 10] : 12);
          this.freeze(0.045 + Math.min(e.depth, 3) * 0.015);
          break;
        case 'pulse':
          sound.play('pulse_hit');
          sound.duck(0.5, 0.5);
          this.vibrate(24);
          this.freeze(0.08);
          break;
        case 'pulseCharged':
          this.pulseAnnounce = true;
          hudDirty = true;
          break;
        case 'collect':
          if (e.balls.length) sound.play('whoosh', { vol: 0.7 });
          break;
        case 'volleyEnd':
          // o 2x automatico vale so para a rajada que demorou
          this.autoFast = false;
          hudDirty = true;
          break;
        case 'advance': {
          this.advanceT = 0;
          this.later(40, () => sound.play('descend', { vol: 0.8 }));
          // um "passo" por coluna que desce, no ritmo da onda
          const cols = new Set(e.ids.map((id) => s.byId.get(id)?.col));
          [...cols].sort((a, b) => a - b).forEach((c, k) => this.later(70 + c * 18, () => sound.play('wall_tick', { rate: 0.7 + k * 0.05, vol: 1.2 })));
          break;
        }
        case 'reinforce':
          // a linha nova cai: notas de vidro subindo, uma por cristal
          e.ids.forEach((id, k) => this.later(260 + k * 45, () => sound.play('hit_glass', { rate: Math.pow(2, (k % 7) / 12 * 2 - 0.2), vol: 0.32 })));
          this.later(420, () => sound.play('wall_tick', { rate: 0.6, vol: 1.4 }));
          hudDirty = true;
          break;
        case 'ready': {
          hudDirty = true;
          const th = this.threat();
          if (th === 2) {
            sound.play('danger');
            if (!this.warned) {
              this.warned = true;
              sound.voice('careful', { priority: 3, delay: 0.15 });
            }
            this.vibrate(30);
          }
          if (this.pulseAnnounce) {
            this.pulseAnnounce = false;
            sound.play('pulse_charge', { vol: 0.6 });
            if (th !== 2) sound.voice('pulse', { priority: 2, delay: 0.1 });
            this.hooks.onPulseReady?.();
          }
          break;
        }
        case 'won':
          this.onWon(e);
          hudDirty = true;
          break;
        case 'lost':
          this.onLost(e);
          hudDirty = true;
          break;
        default:
          break;
      }
    }
    if (hudDirty) this.hud();
  }

  /** Pausa curta da simulacao (so apresentacao: o resultado nao muda). Limite de 120 ms por rajada. */
  freeze(sec) {
    if (this.reduced) return;
    const room = Math.max(0, 0.12 - (this.frozen || 0));
    const add = Math.min(room, sec);
    this.frozen = (this.frozen || 0) + add;
    this.hitStop = Math.max(this.hitStop || 0, add);
  }

  comboVoice(n) {
    // so combos grandes ganham voz (o "Boa!" a cada 6 cansava)
    const tiers = [[24, 'unstoppable', 6], [16, 'awesome', 5], [10, 'great', 4], [6, null, 3]];
    for (const [min, id, pri] of tiers) {
      if (n >= min && this.comboSaid < min) {
        this.comboSaid = min;
        if (id) this.sound.voice(id, { priority: pri });
        this.sound.play('combo', { vol: 0.8, rate: 1 + Math.min(n, 30) * 0.01 });
        this.hooks.onHappy?.();
        break;
      }
    }
  }

  finalBlow() {
    // camera lenta so nos efeitos: o ultimo cristal ganha destaque
    if (this.reduced) return;
    this.hitStop = 0.09;
    this.slowUntil = this.clock + 0.42;
  }

  onWon(e) {
    this.mode = 'won';
    this.cancelAim();
    const s = this.sim;
    const sound = this.sound;
    sound.winChord();
    this.later(120, () => sound.play('win'));
    const perfect = e.stars === 3;
    // o "Perfeito!" e revelado no cartao, quando a 3a estrela bate
    this.later(380, () => sound.voice('clear', { priority: 9, force: true }));
    // festa sem texto: espera o ultimo cristal estourar na tela (a cadeia chega com atraso)
    this.later(260, () => this.view.celebrate(e.stars));
    this.vibrate(perfect ? [20, 40, 60] : 40);
    this.hooks.onHappy?.();
    const result = { index: this.index, won: true, score: s.score, stars: e.stars, volleys: s.volleys, combo: s.bestCombo, kills: s.kills, shots: s.log.map((l) => l.slice()), bonus: e.bonus, par: s.level.par, assisted: !!this.assisted };
    // o cartao so entra depois que a ultima estrela pousa no medidor da HUD (o pagamento da festa aparece);
    // a festa anda no tempo da camera lenta, entao espera por ela (no maximo ~3 s)
    const t0 = this.clock;
    const go = () => {
      const w = this.view.win;
      const busy = !!w && (w.launched < w.stars || w.flights.length > 0);
      if (busy && this.clock - t0 < 2.2) { this.later(60, go); return; }
      this.later(busy ? 0 : 260, () => this.hooks.onWin?.(result));
    };
    this.later(1050, go);
  }

  /** Segunda chance depois do anuncio: cristais sobem, a fase continua (marcada como "com ajuda"). */
  rescue() {
    const s = this.sim;
    if (this.assisted || !s || s.phase !== PHASE.LOST || !s.rescue()) return false;
    this.assisted = true;
    this.mode = 'play';
    this.endT = 0;
    this.warned = false;
    this.wasDanger = false;
    this.sound.play('pulse_charge', { vol: 0.8 });
    this.later(120, () => this.sound.play('unlock', { vol: 0.6 }));
    this.vibrate([20, 30, 20]);
    this.handle(s.drain());
    this.hud();
    return true;
  }

  onLost(e) {
    this.mode = 'lost';
    this.cancelAim();
    const s = this.sim;
    this.sound.play('lose');
    this.later(500, () => this.sound.voice('tryagain', { priority: 9, force: true }));
    for (const id of e.ids) {
      const v = this.view.targets.get(id);
      if (v) { v.flash = 1; v.sqk = 1; }
    }
    this.view.kick(0, 12, 0.02);
    this.vibrate(60);
    // segunda chance: uma por tentativa (e so se os cristais ainda tem para onde subir)
    let top = Infinity;
    for (const t of s.targets) if (t.alive) top = Math.min(top, t.row);
    const result = { index: this.index, won: false, score: s.score, volleys: s.volleys, combo: s.bestCombo, kills: s.kills, alive: s.remaining, total: s.totalTargets, par: s.level.par, canRescue: !this.assisted && top >= 1 };
    this.later(1200, () => this.hooks.onLose?.(result));
  }
}

// Refaz uma tentativa a partir dos disparos. Usado pelo validador das fases e pelo verificador do ranking.
import { CFG } from './config.js';
import { PHASE, Sim } from './sim.js';

/**
 * shots: [[anguloCd, pulse 0|1, passoDoEndShot | -1], ...]
 * chunk: quantos passos por "quadro" (1 = normal, 2 = 2x...). O resultado nao pode depender disso.
 * Devolve { valid, won, lost, score, stars, volleys, kills, bestCombo, sim }.
 */
export function replay(level, shots, { chunk = 1, keepSim = false } = {}) {
  const sim = new Sim(level);
  sim.quiet = true;
  const bad = (reason) => ({ valid: false, reason, won: false, score: 0, stars: 0, volleys: sim.volleys, sim: keepSim ? sim : null });
  if (!Array.isArray(shots) || shots.length === 0 || shots.length > 60) return bad('shots');
  for (const s of shots) {
    if (!Array.isArray(s) || s.length !== 3 || !s.every(Number.isInteger)) return bad('shape');
    const [angle, pulse, endStep] = s;
    if (sim.phase !== PHASE.READY) return bad('not_ready');
    if (pulse !== 0 && pulse !== 1) return bad('pulse');
    if (endStep !== -1 && (endStep < CFG.END_SHOT_AFTER || endStep >= CFG.BUDGET)) return bad('end_step');
    if (!sim.fire(angle, pulse === 1)) return bad('fire');
    let guard = 0;
    while (sim.phase === PHASE.VOLLEY) {
      for (let k = 0; k < chunk && sim.phase === PHASE.VOLLEY; k++) {
        if (endStep >= 0 && sim.volleyStep === endStep) {
          if (!sim.endShot()) return bad('end_shot');
          break;
        }
        sim.step();
      }
      if (++guard > CFG.BUDGET + 10) return bad('stall');
    }
    if (endStep >= 0 && sim.log[sim.log.length - 1][2] !== endStep) return bad('end_step_late');
    sim.events.length = 0;
    if (sim.phase === PHASE.ADVANCE) sim.finishAdvance();
    if (sim.phase === PHASE.WON || sim.phase === PHASE.LOST) break;
  }
  if (sim.log.length !== shots.length) return bad('extra_shots');
  const won = sim.phase === PHASE.WON;
  return {
    valid: true,
    won,
    lost: sim.phase === PHASE.LOST,
    score: won ? sim.score : 0,
    rawScore: sim.score,
    stars: won ? sim.stars : 0,
    volleys: sim.volleys,
    kills: sim.kills,
    bestCombo: sim.bestCombo,
    anomalies: sim.anomalies,
    sim: keepSim ? sim : null,
  };
}

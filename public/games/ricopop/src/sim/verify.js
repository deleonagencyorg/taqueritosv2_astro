// Verificacao do ranking: o servidor refaz cada fase com os disparos gravados e soma os pontos dele.
// Entrada (o que o jogo manda em replay): { v: 1, levels: { [idDaFase]: [[anguloCd, pulso, passoEndShot], ...] } }
// Este arquivo, levels.js e sim/*.js sao copiados para o projeto do ranking (npm run sync:ricopop la).
import { LEVELS } from '../levels.js';
import { replay } from './replay.js';

export function verifyBundle(bundle) {
  if (!bundle || typeof bundle !== 'object' || bundle.v !== 1 || !bundle.levels || typeof bundle.levels !== 'object' || Array.isArray(bundle.levels)) {
    return { valid: false, reason: 'replay_invalido' };
  }
  const ids = Object.keys(bundle.levels);
  if (!ids.length || ids.length > LEVELS.length) return { valid: false, reason: 'replay_invalido' };
  let score = 0;
  for (const id of ids) {
    const L = LEVELS.find((l) => l.id === id);
    if (!L) return { valid: false, reason: 'fase_desconhecida' };
    const r = replay(L, bundle.levels[id]);
    if (!r.valid || !r.won) return { valid: false, reason: 'jogada_impossivel' };
    score += r.score;
  }
  return { valid: true, score, levels: ids.length };
}

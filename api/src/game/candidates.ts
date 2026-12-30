import { Chess } from 'chess.js';
import { MATE_SCORE, type ScoredMove } from '../engine/search.ts';
import type { Level } from '../levels.ts';
import type { MoveInput } from './game.ts';

export interface CandidateMove {
  san: string;
  score: number;
  move: MoveInput;
}

/**
 * Aqui o nível vira força de jogo: nos fáceis entram lances bem piores que o melhor;
 * nos difíceis, só os quase iguais. `scored` já vem do melhor para o pior.
 */
export function selectCandidates(
  chess: Chess,
  scored: ScoredMove[],
  level: Pick<Level, 'maxLoss' | 'maxCandidates'>,
): CandidateMove[] {
  const best = scored[0];
  if (!best) return [];

  // Com mate à vista não se aceita nada pior, senão a IA poderia adiar o mate para sempre.
  const seesMate = best.score > MATE_SCORE - 100;
  const maxLoss = seesMate ? 0 : level.maxLoss;
  const close = scored.filter(({ score }) => best.score - score <= maxLoss);
  return pickSpread(close, level.maxCandidates).map(({ from, to, promotion, score }) => {
    const move = { from, to, promotion };
    const san = chess.move(move).san;
    chess.undo();
    return { san, score, move };
  });
}

/** Escolhe lances espalhados pela lista, do melhor ao pior, em vez de só os primeiros. */
function pickSpread<T>(items: T[], count: number): T[] {
  if (items.length <= count) return items;
  const step = (items.length - 1) / (count - 1);
  return Array.from({ length: count }, (_, i) => items[Math.round(i * step)] as T);
}

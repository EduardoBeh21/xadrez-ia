import type { Color } from 'chess.js';
import { winChance, type PositionScore } from './review.ts';

/** Nulo quando a pessoa fez poucos lances para uma estimativa. */
export type Ratings = Record<Color, number | null>;

const MIN_MOVES = 10;
const LOWEST = 400;
const HIGHEST = 2200;

/**
 * Estima o rating pela chance de vitória que cada lado perdeu, em média, por lance.
 *
 * Os dois números da fórmula vieram de um ajuste com 764 atuações em partidas públicas do
 * Lichess (rating de 431 a 2567), avaliadas por este motor. Uma partida só diz pouco: o erro
 * médio foi de 340 pontos, quase o mesmo de chutar um valor fixo (356). Serve de curiosidade.
 */
export function estimateRatings(scores: ReadonlyMap<number, PositionScore>): Ratings {
  const losses: Record<Color, number[]> = { w: [], b: [] };
  for (const [ply, { best, played }] of scores) {
    if (!best || played === null) continue;
    losses[ply % 2 === 0 ? 'w' : 'b'].push(winChance(best.score) - winChance(played));
  }
  return { w: estimate(losses.w), b: estimate(losses.b) };
}

function estimate(losses: number[]): number | null {
  if (losses.length < MIN_MOVES) return null;
  const average = losses.reduce((sum, loss) => sum + loss, 0) / losses.length;
  const rating = 2220 - 564 * Math.log(1 + average);
  // De 50 em 50, para não sugerir uma precisão que não existe.
  return Math.round(Math.min(HIGHEST, Math.max(LOWEST, rating)) / 50) * 50;
}

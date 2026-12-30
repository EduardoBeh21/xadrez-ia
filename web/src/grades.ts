import type { MoveGrade, MoveReview } from './api';

export const GRADES: Record<MoveGrade, { name: string; symbol: string }> = {
  brilliant: { name: 'Brilhante', symbol: '!!' },
  best: { name: 'Melhor lance', symbol: '★' },
  good: { name: 'Bom', symbol: '✓' },
  bad: { name: 'Ruim', symbol: '?!' },
  mistake: { name: 'Erro', symbol: '?' },
  missed: { name: 'Chance perdida', symbol: '✕' },
  blunder: { name: 'Erro grave', symbol: '??' },
};

export const GRADE_ORDER = Object.keys(GRADES) as MoveGrade[];

/** Quantos lances de cada nota as brancas e as pretas fizeram. */
export function countGrades(reviews: Iterable<MoveReview>) {
  const counts = { w: emptyCount(), b: emptyCount() };
  for (const { ply, grade } of reviews) counts[ply % 2 === 0 ? 'w' : 'b'][grade]++;
  return counts;
}

function emptyCount(): Record<MoveGrade, number> {
  return { brilliant: 0, best: 0, good: 0, bad: 0, mistake: 0, missed: 0, blunder: 0 };
}

import type { Color, PieceSymbol } from 'chess.js';
import type { SearchBoard } from './search-board.ts';

/** Valor das peças em centésimos de peão. */
export const PIECE_VALUE: Record<PieceSymbol, number> = {
  p: 100,
  n: 320,
  b: 330,
  r: 500,
  q: 900,
  k: 0,
};

/**
 * Nota da posição para quem tem a vez: material mais um bônus de colocação.
 * Positivo é bom para quem vai jogar.
 */
export function evaluate(board: SearchBoard): number {
  let white = 0;
  for (let square = 0; square < 128; square++) {
    if (square & 0x88) continue;
    const piece = board.squares[square];
    if (!piece) continue;
    const value = PIECE_VALUE[piece.type] + placementBonus(piece.type, piece.color, square);
    white += piece.color === 'w' ? value : -value;
  }
  return board.turn === 'w' ? white : -white;
}

function placementBonus(type: PieceSymbol, color: Color, square: number): number {
  const file = square & 7;
  const row = square >> 4;
  // Quantas fileiras a peça já andou, vista pelo lado dela (0 = fileira inicial).
  const advance = color === 'w' ? 7 - row : row;
  // 0 na borda, 6 nas quatro casas do centro.
  const center = Math.min(file, 7 - file) + Math.min(row, 7 - row);

  switch (type) {
    case 'p':
      return advance * 4 + (file === 3 || file === 4 ? advance * 5 : 0);
    case 'n':
      return center * 8 - (advance === 0 ? 15 : 0);
    case 'b':
      return center * 4 - (advance === 0 ? 10 : 0);
    case 'r':
      return advance === 6 ? 20 : 0;
    case 'q':
      return center;
    case 'k':
      // Rei nas colunas do roque ganha bônus; sair da primeira fileira perde.
      return advance === 0 ? (file === 6 || file === 2 ? 40 : 0) : -20;
  }
}

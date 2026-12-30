import { Chess, type Color, type PieceSymbol } from 'chess.js';

/** Lance no formato interno do chess.js: casas numeradas de 0 a 119 (0x88). */
export interface BoardMove {
  from: number;
  to: number;
  piece: PieceSymbol;
  captured?: PieceSymbol;
  promotion?: PieceSymbol;
}

interface ChessInternals {
  _board: ({ type: PieceSymbol; color: Color } | undefined)[];
  _turn: Color;
  _moves(options: { legal: boolean }): BoardMove[];
  _makeMove(move: BoardMove): void;
  _undoMove(): void;
  _isKingAttacked(color: Color): boolean;
}

/**
 * Tabuleiro usado só pela busca do motor.
 *
 * A API pública do chess.js monta notação e FEN a cada lance, o que é ótimo para
 * a partida e lento demais para olhar milhares de posições. Aqui usamos os métodos
 * internos da biblioteca. Eles podem mudar sem aviso, por isso a versão do chess.js
 * está fixa no package.json, o acesso fica só neste arquivo e há um teste que
 * compara o resultado com a API pública.
 */
export class SearchBoard {
  private readonly chess: ChessInternals;

  constructor(fen: string) {
    this.chess = new Chess(fen) as unknown as ChessInternals;
  }

  get turn(): Color {
    return this.chess._turn;
  }

  get squares(): ChessInternals['_board'] {
    return this.chess._board;
  }

  legalMoves(): BoardMove[] {
    return this.chess._moves({ legal: true });
  }

  /** Confere a legalidade só das capturas, o que é bem mais barato que conferir tudo. */
  legalCaptures(): BoardMove[] {
    const us = this.turn;
    return this.chess._moves({ legal: false }).filter((move) => {
      if (!move.captured) return false;
      this.make(move);
      const legal = !this.chess._isKingAttacked(us);
      this.undo();
      return legal;
    });
  }

  make(move: BoardMove): void {
    this.chess._makeMove(move);
  }

  undo(): void {
    this.chess._undoMove();
  }

  inCheck(): boolean {
    return this.chess._isKingAttacked(this.turn);
  }
}

/** Converte 0x88 para o nome da casa: 0 é a8 e 119 é h1. */
export function squareName(square: number): string {
  const file = 'abcdefgh'[square & 7];
  const rank = 8 - (square >> 4);
  return `${file}${rank}`;
}

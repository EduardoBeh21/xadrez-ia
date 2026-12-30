import { evaluate, PIECE_VALUE } from './evaluate.ts';
import { SearchBoard, squareName, type BoardMove } from './search-board.ts';

export interface SearchLimits {
  maxDepth: number;
  timeLimitMs: number;
}

export interface ScoredMove {
  from: string;
  to: string;
  promotion?: string;
  /** Centésimos de peão, do ponto de vista de quem joga. */
  score: number;
}

export const MATE_SCORE = 100_000;

/** Até quantas capturas seguidas a busca acompanha depois da profundidade pedida. */
const MAX_CAPTURES = 6;

class TimeIsUp extends Error {}

/**
 * Dá uma nota a cada lance legal, do melhor para o pior.
 *
 * Aprofundamento iterativo: busca com profundidade 1, depois 2, e assim por diante.
 * Quando o tempo acaba, vale o resultado da última profundidade completa. A primeira
 * nunca é interrompida, então sempre há resposta.
 */
export function analyse(fen: string, limits: SearchLimits): ScoredMove[] {
  const deadline = performance.now() + limits.timeLimitMs;
  let ranked = new SearchBoard(fen).legalMoves().map((move) => ({ move, score: 0 }));

  for (let depth = 1; depth <= limits.maxDepth; depth++) {
    const search = new Search(fen, depth === 1 ? Infinity : deadline);
    try {
      // Começar pelos melhores lances da rodada anterior aumenta os cortes.
      ranked = ranked
        .map(({ move }) => ({ move, score: search.scoreRootMove(move, depth) }))
        .sort((a, b) => b.score - a.score);
    } catch (error) {
      if (error instanceof TimeIsUp) break;
      throw error;
    }
  }

  return ranked.map(({ move, score }) => ({
    from: squareName(move.from),
    to: squareName(move.to),
    promotion: move.promotion,
    score,
  }));
}

class Search {
  private readonly board: SearchBoard;
  private readonly deadline: number;
  private nodes = 0;

  constructor(fen: string, deadline: number) {
    this.board = new SearchBoard(fen);
    this.deadline = deadline;
  }

  /** Na raiz a janela é aberta: precisamos da nota exata de cada lance, não só do melhor. */
  scoreRootMove(move: BoardMove, depth: number): number {
    this.board.make(move);
    const score = -this.negamax(depth - 1, 1, -Infinity, Infinity);
    this.board.undo();
    return score;
  }

  /**
   * Minimax escrito para um lado só: a nota de quem joga é o oposto da nota do adversário.
   * alpha = o que já garantimos; beta = o máximo que o adversário vai permitir.
   */
  private negamax(depth: number, ply: number, alpha: number, beta: number): number {
    this.checkTime();

    // No último nível, a lista completa só é necessária para reconhecer um xeque-mate.
    if (depth === 0 && !this.board.inCheck()) return this.captures(MAX_CAPTURES, alpha, beta);

    const moves = this.board.legalMoves();
    if (moves.length === 0) {
      // Somar "ply" faz o motor preferir o mate mais rápido.
      return this.board.inCheck() ? -MATE_SCORE + ply : 0;
    }
    if (depth === 0) return this.captures(MAX_CAPTURES, alpha, beta);

    for (const move of orderMoves(moves)) {
      this.board.make(move);
      const score = -this.negamax(depth - 1, ply + 1, -beta, -alpha);
      this.board.undo();
      if (score >= beta) return beta;
      if (score > alpha) alpha = score;
    }
    return alpha;
  }

  /**
   * No fim da busca, segue só as capturas até a posição acalmar. Sem isso o motor
   * pararia no meio de uma troca e acharia que ganhou uma peça.
   */
  private captures(remaining: number, alpha: number, beta: number): number {
    this.checkTime();

    const standPat = evaluate(this.board);
    if (standPat >= beta) return beta;
    if (standPat > alpha) alpha = standPat;
    if (remaining === 0) return alpha;

    for (const move of orderMoves(this.board.legalCaptures())) {
      this.board.make(move);
      const score = -this.captures(remaining - 1, -beta, -alpha);
      this.board.undo();
      if (score >= beta) return beta;
      if (score > alpha) alpha = score;
    }
    return alpha;
  }

  private checkTime(): void {
    this.nodes++;
    if (this.nodes % 256 === 0 && performance.now() > this.deadline) throw new TimeIsUp();
  }
}

/** Capturas primeiro, de preferência peça valiosa tomada por peça barata. */
function orderMoves(moves: BoardMove[]): BoardMove[] {
  return moves.sort((a, b) => priority(b) - priority(a));
}

function priority(move: BoardMove): number {
  const capture = move.captured ? 10 * PIECE_VALUE[move.captured] - PIECE_VALUE[move.piece] : 0;
  const promotion = move.promotion ? PIECE_VALUE[move.promotion] : 0;
  return capture + promotion;
}

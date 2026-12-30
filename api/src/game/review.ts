import { Chess, type Move, type PieceSymbol } from 'chess.js';
import { PIECE_VALUE } from '../engine/evaluate.ts';
import { MATE_SCORE, type ScoredMove } from '../engine/search.ts';
import type { PlayedMove } from './game.ts';

export type MoveGrade = 'brilliant' | 'best' | 'good' | 'bad' | 'mistake' | 'blunder' | 'missed';

/** O que o motor achou de uma posição da partida. É o que fica guardado. */
export interface PositionScore {
  /** Melhor lance. Nulo se a partida acabou nesta posição. */
  best: ScoredMove | null;
  /** Nota do segundo melhor lance. Nula quando só havia um. */
  second: number | null;
  /** Nota do lance jogado. Nula na última posição. */
  played: number | null;
}

export interface MoveReview {
  /** Índice do lance na partida, a partir de zero. */
  ply: number;
  grade: MoveGrade;
  reason: string;
  /** Avaliação depois do lance, em peões. Positiva é boa para as brancas. */
  evaluation: string;
  fen: string;
  /** Casas do lance que o motor preferia. Nulo quando não havia nada melhor. */
  better: { from: string; to: string } | null;
}

/** Quanto de chance de vitória, em pontos percentuais, cada nota tolera perder. */
const MAX_LOSS = { good: 5, bad: 10, mistake: 20 };
/** A partir desta perda, o adversário deixou uma chance de verdade. */
const REAL_CHANCE = 10;

const PIECES: Record<PieceSymbol, string> = {
  p: 'o peão',
  n: 'o cavalo',
  b: 'o bispo',
  r: 'a torre',
  q: 'a dama',
  k: 'o rei',
};

export function summarise(scored: ScoredMove[], played: PlayedMove | undefined): PositionScore {
  const [best = null, second = null] = scored;
  const same = scored.find(
    ({ from, to, promotion }) =>
      from === played?.from &&
      to === played.to &&
      (!promotion || played.san.includes(`=${promotion.toUpperCase()}`)),
  );
  return { best, second: second?.score ?? null, played: same?.score ?? null };
}

/**
 * Dá a nota de um lance e explica o motivo. `scores` traz a posição do lance e, quando
 * existem, a anterior (o adversário tinha errado?) e a seguinte (qual é a resposta?).
 */
export function reviewMove(
  moves: PlayedMove[],
  ply: number,
  scores: { before?: PositionScore; current: PositionScore; after?: PositionScore },
): MoveReview {
  const { best, second, played } = scores.current;
  const playedMove = moves[ply];
  if (!best || played === null || !playedMove) throw new Error('Posição sem análise.');

  const chess = new Chess();
  for (const { san } of moves.slice(0, ply)) chess.move(san);
  const bestMove = chess.move(best);
  chess.undo();
  const move = chess.move(playedMove.san);

  const loss = winChance(best.score) - winChance(played);
  const facts: Facts = {
    chess,
    move,
    bestMove,
    best: best.score,
    played,
    second,
    loss,
    reply: scores.after?.best ?? null,
  };

  const whiteScore = move.color === 'w' ? played : -played;
  const grade = readGrade(facts, scores.before);
  return {
    ply,
    grade,
    reason: explain(grade, facts),
    evaluation: chess.isCheckmate() ? 'xeque-mate' : formatScore(whiteScore),
    fen: chess.fen(),
    better: played < best.score ? { from: best.from, to: best.to } : null,
  };
}

interface Facts {
  /** Posição logo depois do lance. */
  chess: Chess;
  move: Move;
  bestMove: Move;
  best: number;
  played: number;
  second: number | null;
  loss: number;
  reply: ScoredMove | null;
}

function readGrade(facts: Facts, before: PositionScore | undefined): MoveGrade {
  const { best, played, second, loss, chess, move } = facts;
  if (played >= best) {
    // Já ganhando de qualquer jeito, entregar uma peça não tem nada de brilhante.
    const otherwiseWinning = second === null || winChance(second) > 90;
    const sacrifice = !otherwiseWinning && winChance(played) >= 50 && offeredPiece(chess, move);
    return sacrifice ? 'brilliant' : 'best';
  }
  if (loss < MAX_LOSS.good) return 'good';
  if (missedChance(facts, before)) return 'missed';
  if (loss < MAX_LOSS.bad) return 'bad';
  if (loss < MAX_LOSS.mistake) return 'mistake';
  return 'blunder';
}

/** O adversário errou e quem jogou não aproveitou, mas também não ficou pior do que estava. */
function missedChance(facts: Facts, before: PositionScore | undefined): boolean {
  const { chess, move, played, loss } = facts;
  if (loss < REAL_CHANCE || !before?.best || before.played === null) return false;
  // Entregar uma peça é um erro próprio, não só uma chance que passou.
  if (offeredPiece(chess, move)) return false;
  const opponentLoss = winChance(before.best.score) - winChance(before.played);
  const chanceBeforeTheirMove = 100 - winChance(before.best.score);
  return opponentLoss >= REAL_CHANCE && winChance(played) >= chanceBeforeTheirMove - MAX_LOSS.good;
}

/** Peça que o adversário pode tomar com lucro. Peões não contam como sacrifício. */
function offeredPiece(chess: Chess, move: Move): PieceSymbol | undefined {
  const alreadyWon = move.captured ? PIECE_VALUE[move.captured] : 0;
  for (const capture of chess.moves({ verbose: true })) {
    if (!capture.captured || capture.captured === 'p') continue;
    chess.move(capture);
    const canRetake = chess.moves({ verbose: true }).some(({ to }) => to === capture.to);
    chess.undo();
    const theyWin = PIECE_VALUE[capture.captured] - (canRetake ? PIECE_VALUE[capture.piece] : 0);
    if (theyWin - alreadyWon >= 200) return capture.captured;
  }
  return undefined;
}

function explain(grade: MoveGrade, facts: Facts): string {
  const { chess, move, bestMove, best, played, second } = facts;
  const change = `A avaliação de quem jogou foi de ${formatScore(best)} para ${formatScore(played)}.`;

  switch (grade) {
    case 'brilliant': {
      const piece = PIECES[offeredPiece(chess, move) ?? 'n'];
      const result = isMate(played)
        ? `leva a ${mateText(played)}`
        : 'a posição continua boa mesmo se o adversário tomar';
      return `Oferece ${piece}, e ainda assim é o melhor lance: ${result}.`;
    }
    case 'best':
      if (chess.isCheckmate()) return 'Dá xeque-mate.';
      if (second === null) return 'Era o único lance possível.';
      if (isMate(played) && played > 0) return `É o caminho mais curto: ${mateText(played)}.`;
      if (winChance(best) - winChance(second) >= REAL_CHANCE) {
        return `Era o único lance bom. O segundo melhor deixaria a avaliação em ${formatScore(second)}.`;
      }
      return `Nenhum outro lance teve nota maior do motor${whatItDoes(move, played, 'e')}.`;
    case 'good':
      return isMate(best) && best > 0
        ? `Também é bom, mas ${bestMove.san} dava ${mateText(best)}.`
        : `Quase igual ao melhor lance, ${bestMove.san}. A diferença é pequena.`;
    case 'missed':
      return `O adversário tinha acabado de errar, e ${bestMove.san} aproveitava${whatItDoes(bestMove, best, ':')}. ${change}`;
    default:
      return `${bestMove.san} era melhor${whatItDoes(bestMove, best, ':')}. ${change}${consequence(facts)}`;
  }
}

/** O efeito mais visível de um lance, para a explicação não ser só um número. */
function whatItDoes(move: Move, score: number, link: 'e' | ':'): string {
  const [verbs, glue] =
    link === 'e' ? [['toma', 'dá'], '. Além disso, '] : [['tomava', 'dava'], ': '];
  if (isMate(score) && score > 0) return `${glue}${verbs[1]} ${mateText(score)}`;
  if (move.captured) return `${glue}${verbs[0]} ${PIECES[move.captured]}`;
  if (move.san.includes('+')) return `${glue}${verbs[1]} xeque`;
  return '';
}

function consequence({ chess, reply, loss }: Facts): string {
  if (!reply) return '';
  const answer = chess.move(reply);
  chess.undo();
  if (isMate(reply.score) && reply.score > 0) {
    return ` Agora o adversário tem ${mateText(reply.score)}, a partir de ${answer.san}.`;
  }
  if (loss >= MAX_LOSS.bad && answer.captured && answer.captured !== 'p') {
    return ` Agora ${answer.san} toma ${PIECES[answer.captured]}.`;
  }
  return ` A melhor resposta é ${answer.san}.`;
}

/**
 * Converte a nota do motor em chance de vitória (0 a 100), com a curva publicada pelo
 * Lichess. Perder um peão em posição igual pesa; com uma dama a mais, quase nada.
 */
export function winChance(score: number): number {
  const limited = Math.max(-1000, Math.min(1000, score));
  return 100 / (1 + Math.exp(-0.00368208 * limited));
}

function isMate(score: number): boolean {
  return Math.abs(score) > MATE_SCORE - 100;
}

function mateText(score: number): string {
  return `mate em ${Math.ceil((MATE_SCORE - Math.abs(score)) / 2)}`;
}

function formatScore(score: number): string {
  if (isMate(score)) return score > 0 ? mateText(score) : `${mateText(score)} contra`;
  const pawns = (Math.abs(score) / 100).toFixed(1).replace('.', ',');
  if (pawns === '0,0') return pawns;
  return `${score > 0 ? '+' : '−'}${pawns}`;
}

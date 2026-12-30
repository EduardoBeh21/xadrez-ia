import { randomUUID } from 'node:crypto';
import { Chess, type Color } from 'chess.js';
import type { LevelId } from '../levels.ts';

export type GameStatus =
  | 'waiting'
  | 'playing'
  | 'checkmate'
  | 'stalemate'
  | 'threefold'
  | 'insufficient'
  | 'fifty-moves'
  | 'resigned'
  | 'timeout'
  | 'cancelled';

export type MoveAuthor = 'player' | 'llm' | 'engine';

export interface MoveInput {
  from: string;
  to: string;
  promotion?: string;
}

export interface PlayedMove {
  san: string;
  from: string;
  to: string;
  author: MoveAuthor;
  comment?: string;
}

/** O que é guardado. O tabuleiro não entra: ele é refeito a partir dos lances. */
interface BaseGame {
  id: string;
  version: number;
  status: GameStatus;
  winner: Color | null;
  moves: PlayedMove[];
}

/** Uma pessoa contra a IA. */
export interface AiGame extends BaseGame {
  mode: 'ai';
  level: LevelId;
  playerColor: Color;
}

/** Duas pessoas, cada uma no seu navegador. */
export interface OnlineGame extends BaseGame {
  mode: 'online';
  minutes: number;
  /** Partida rápida: quem espera está na fila, e não com um convite. */
  quick: boolean;
  /** Hash da chave de cada jogador. Vazio enquanto ninguém ocupou o lugar. */
  seats: Record<Color, string | null>;
  /** Tempo que restava a cada um, em ms, quando a vez atual começou. */
  clock: Record<Color, number>;
  /** Quando a vez atual começou. Nulo com o relógio parado. */
  turnStartedAt: number | null;
}

export type Game = AiGame | OnlineGame;

/** O que se calcula da partida para a tela. */
export interface BoardView {
  fen: string;
  turn: Color;
  inCheck: boolean;
  legalMoves: MoveInput[];
}

/** Erro causado pelo pedido de quem joga; vira resposta HTTP 4xx. */
export class GameError extends Error {
  readonly statusCode: number;

  constructor(statusCode: number, message: string) {
    super(message);
    this.statusCode = statusCode;
  }
}

export function createGame(playerColor: Color, level: LevelId): AiGame {
  return {
    id: randomUUID(),
    version: 1,
    mode: 'ai',
    level,
    playerColor,
    status: 'playing',
    winner: null,
    moves: [],
  };
}

/**
 * Refaz a partida lance a lance. Guardar só a posição (FEN) não bastaria:
 * o empate por tripla repetição depende do histórico.
 */
export function replay(game: Game): Chess {
  const chess = new Chess();
  for (const move of game.moves) chess.move(move.san);
  return chess;
}

export function turnOf(game: Game): Color {
  return game.moves.length % 2 === 0 ? 'w' : 'b';
}

export function isAiTurn(game: Game): game is AiGame {
  return game.mode === 'ai' && game.status === 'playing' && turnOf(game) !== game.playerColor;
}

/** Aplica um lance e devolve uma nova partida. Lance ilegal vira GameError. */
export function applyMove<T extends Game>(
  game: T,
  input: MoveInput,
  author: MoveAuthor,
  comment?: string,
): T {
  if (game.status !== 'playing') throw new GameError(409, 'Esta partida já terminou.');

  const chess = replay(game);
  let san: string;
  try {
    san = chess.move(input).san;
  } catch {
    throw new GameError(422, 'Lance ilegal nesta posição.');
  }

  const move: PlayedMove = { san, from: input.from, to: input.to, author };
  if (comment) move.comment = comment;

  const status = readStatus(chess);
  return {
    ...game,
    version: game.version + 1,
    status,
    winner: status === 'checkmate' ? opposite(chess.turn()) : null,
    moves: [...game.moves, move],
  };
}

export function resign<T extends Game>(game: T, color: Color): T {
  if (game.status !== 'playing') throw new GameError(409, 'Esta partida já terminou.');
  return {
    ...game,
    version: game.version + 1,
    status: 'resigned',
    winner: opposite(color),
  };
}

export function readBoard(game: Game): BoardView {
  const chess = replay(game);
  const waitsForPerson = game.status === 'playing' && !isAiTurn(game);
  return {
    fen: chess.fen(),
    turn: chess.turn(),
    inCheck: chess.inCheck(),
    legalMoves: waitsForPerson
      ? chess.moves({ verbose: true }).map(({ from, to, promotion }) => ({ from, to, promotion }))
      : [],
  };
}

function readStatus(chess: Chess): GameStatus {
  if (chess.isCheckmate()) return 'checkmate';
  if (chess.isStalemate()) return 'stalemate';
  if (chess.isThreefoldRepetition()) return 'threefold';
  if (chess.isInsufficientMaterial()) return 'insufficient';
  if (chess.isDrawByFiftyMoves()) return 'fifty-moves';
  return 'playing';
}

export function opposite(color: Color): Color {
  return color === 'w' ? 'b' : 'w';
}

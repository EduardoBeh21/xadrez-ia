import { randomUUID } from 'node:crypto';
import { Chess, type Color } from 'chess.js';
import type { LevelId } from '../levels.ts';

export type GameStatus =
  | 'playing'
  | 'checkmate'
  | 'stalemate'
  | 'threefold'
  | 'insufficient'
  | 'fifty-moves'
  | 'resigned';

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
export interface Game {
  id: string;
  version: number;
  level: LevelId;
  playerColor: Color;
  status: GameStatus;
  winner: Color | null;
  moves: PlayedMove[];
}

/** O que a tela recebe: a partida guardada mais o que se calcula dela. */
export interface GameView extends Game {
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

export function createGame(playerColor: Color, level: LevelId): Game {
  return {
    id: randomUUID(),
    version: 1,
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

export function isAiTurn(game: Game): boolean {
  const turn: Color = game.moves.length % 2 === 0 ? 'w' : 'b';
  return game.status === 'playing' && turn !== game.playerColor;
}

/** Aplica um lance e devolve uma nova partida. Lance ilegal vira GameError. */
export function applyMove(
  game: Game,
  input: MoveInput,
  author: MoveAuthor,
  comment?: string,
): Game {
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

export function resign(game: Game): Game {
  if (game.status !== 'playing') throw new GameError(409, 'Esta partida já terminou.');
  return {
    ...game,
    version: game.version + 1,
    status: 'resigned',
    winner: opposite(game.playerColor),
  };
}

export function toView(game: Game): GameView {
  const chess = replay(game);
  const playerCanMove = game.status === 'playing' && chess.turn() === game.playerColor;
  return {
    ...game,
    fen: chess.fen(),
    turn: chess.turn(),
    inCheck: chess.inCheck(),
    legalMoves: playerCanMove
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

function opposite(color: Color): Color {
  return color === 'w' ? 'b' : 'w';
}

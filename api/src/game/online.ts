import { createHash, randomBytes, randomUUID } from 'node:crypto';
import type { Color } from 'chess.js';
import {
  applyMove,
  GameError,
  opposite,
  replay,
  resign,
  turnOf,
  type MoveInput,
  type OnlineGame,
} from './game.ts';

/** Um lugar na partida. A chave só é mostrada uma vez, a quem ocupou o lugar. */
export interface Seat {
  game: OnlineGame;
  color: Color;
  token: string;
}

export function createOnlineGame(color: Color, minutes: number, quick: boolean): Seat {
  const { token, hash } = newToken();
  const time = minutes * 60_000;
  const game: OnlineGame = {
    id: randomUUID(),
    version: 1,
    mode: 'online',
    minutes,
    quick,
    status: 'waiting',
    winner: null,
    moves: [],
    seats: { w: null, b: null, [color]: hash },
    clock: { w: time, b: time },
    turnStartedAt: null,
  };
  return { game, color, token };
}

/** Ocupa o lugar livre e liga o relógio das brancas. */
export function joinGame(game: OnlineGame, now: number): Seat {
  if (game.status === 'cancelled') throw new GameError(409, 'Esta partida foi cancelada.');
  if (game.status !== 'waiting') throw new GameError(409, 'Esta partida já tem dois jogadores.');
  const color: Color = game.seats.w ? 'b' : 'w';
  const { token, hash } = newToken();
  const joined: OnlineGame = {
    ...game,
    version: game.version + 1,
    status: 'playing',
    seats: { ...game.seats, [color]: hash },
    turnStartedAt: now,
  };
  return { game: joined, color, token };
}

/** Descobre quem está pedindo. O código da partida é público; a chave, não. */
export function colorOf(game: OnlineGame, token: string | undefined): Color {
  const hash = token && hashToken(token);
  if (hash && hash === game.seats.w) return 'w';
  if (hash && hash === game.seats.b) return 'b';
  throw new GameError(403, 'Você não joga nesta partida.');
}

export function playOnline(game: OnlineGame, color: Color, input: MoveInput, now: number) {
  if (game.status === 'waiting') throw new GameError(409, 'Espere o adversário entrar.');
  const expired = expire(game, now);
  if (expired) return expired;
  if (game.status === 'playing' && turnOf(game) !== color) {
    throw new GameError(409, 'Espere o adversário jogar.');
  }
  const next = applyMove(game, input, 'player');
  return {
    ...next,
    clock: timeLeft(game, now),
    turnStartedAt: next.status === 'playing' ? now : null,
  };
}

/** Sair antes de o adversário entrar cancela; depois, conta como desistência. */
export function leaveOnline(game: OnlineGame, color: Color, now: number): OnlineGame {
  if (game.status === 'waiting') {
    return { ...game, version: game.version + 1, status: 'cancelled' };
  }
  return (
    expire(game, now) ?? { ...resign(game, color), clock: timeLeft(game, now), turnStartedAt: null }
  );
}

/**
 * Encerra a partida se o tempo de quem joga acabou; senão, não devolve nada.
 * O horário de início fica guardado, então qualquer réplica faz esta conta e
 * nenhuma precisa manter um temporizador ligado.
 */
export function expire(game: OnlineGame, now: number): OnlineGame | undefined {
  const clock = timeLeft(game, now);
  const loser = turnOf(game);
  if (game.status !== 'playing' || clock[loser] > 0) return undefined;

  const winner = opposite(loser);
  // Só com o rei não dá para vencer: a regra manda declarar empate.
  const canWin = replay(game)
    .board()
    .flat()
    .some((piece) => piece?.color === winner && piece.type !== 'k');
  return {
    ...game,
    version: game.version + 1,
    status: 'timeout',
    winner: canWin ? winner : null,
    clock,
    turnStartedAt: null,
  };
}

export function timeLeft(game: OnlineGame, now: number): Record<Color, number> {
  if (game.turnStartedAt === null) return game.clock;
  const turn = turnOf(game);
  // Os relógios das réplicas podem divergir um pouco: ninguém ganha tempo com isso.
  const spent = Math.max(0, now - game.turnStartedAt);
  return { ...game.clock, [turn]: Math.max(0, game.clock[turn] - spent) };
}

function newToken() {
  const token = randomBytes(24).toString('base64url');
  return { token, hash: hashToken(token) };
}

function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

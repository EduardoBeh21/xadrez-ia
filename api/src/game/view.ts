import { readBoard, type AiGame, type BoardView, type Game, type OnlineGame } from './game.ts';
import { timeLeft } from './online.ts';

export type OnlineGameView = Omit<OnlineGame, 'seats' | 'turnStartedAt'>;

/** O que a tela recebe. */
export type GameView = (AiGame | OnlineGameView) & BoardView;

export function toView(game: Game): GameView {
  const board = readBoard(game);
  if (game.mode === 'ai') return { ...game, ...board };

  // Campo a campo de propósito: o hash dos lugares não pode sair do servidor.
  const { id, version, mode, status, winner, moves, minutes, quick } = game;
  // O tempo vai já descontado, para não depender de a hora do navegador estar certa.
  const clock = timeLeft(game, Date.now());
  return { id, version, mode, status, winner, moves, minutes, quick, clock, ...board };
}

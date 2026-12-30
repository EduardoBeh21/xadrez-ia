import type { Game } from '../game/game.ts';

export type GameListener = (game: Game) => void;

/** Onde as partidas ficam. Duas versões: memória (desenvolvimento e testes) e Redis. */
export interface GameStore {
  create(game: Game): Promise<void>;
  get(id: string): Promise<Game | undefined>;
  /**
   * Grava e avisa quem acompanha a partida, só se ninguém gravou antes: a versão
   * guardada precisa ser a anterior à de `game`. Devolve false se perdeu a corrida.
   */
  update(game: Game): Promise<boolean>;
  /** Reserva a vez da IA, para que só uma réplica calcule cada lance. */
  claimAiTurn(game: Game): Promise<boolean>;
  /** Chama `listener` a cada gravação, venha ela de qual réplica vier. */
  subscribe(id: string, listener: GameListener): () => void;
  /** Falha se o armazenamento não responde. Usado pela probe de prontidão. */
  ping(): Promise<void>;
  close(): Promise<void>;
}

/**
 * Se a réplica cair pensando, outra pode assumir a vez depois deste prazo.
 * Precisa ser maior que o tempo do motor somado ao tempo limite da IA.
 */
export const AI_TURN_TTL_MS = 15_000;

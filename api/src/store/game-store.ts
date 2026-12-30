import type { Game } from '../game/game.ts';
import type { PositionScore } from '../game/review.ts';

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
  /**
   * Fila da partida rápida, em um passo só: devolve a partida de quem já espera ou,
   * se não há ninguém, põe `id` na fila. Assim duas pessoas que chegam juntas a
   * réplicas diferentes não ficam as duas esperando.
   */
  pairOrWait(queue: string, id: string): Promise<string | undefined>;
  /** Renova a espera. Sem renovação, quem fechou a página sai da fila sozinho. */
  keepWaiting(queue: string, id: string): Promise<void>;
  /** Posições já analisadas de uma partida terminada, pelo número do lance. */
  readScores(id: string): Promise<Map<number, PositionScore>>;
  saveScore(id: string, ply: number, score: PositionScore): Promise<void>;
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

/** Maior que o intervalo em que o WebSocket renova a espera. */
export const WAITING_TTL_MS = 45_000;

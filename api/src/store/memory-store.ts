import { EventEmitter } from 'node:events';
import type { Game } from '../game/game.ts';
import type { PositionScore } from '../game/review.ts';
import { AI_TURN_TTL_MS, WAITING_TTL_MS, type GameListener, type GameStore } from './game-store.ts';

/** Partidas na memória do processo: somem ao reiniciar e não servem para várias réplicas. */
export class MemoryStore implements GameStore {
  private readonly games = new Map<string, Game>();
  private readonly claims = new Map<string, number>();
  /** Fila → partida → até quando vale a espera. */
  private readonly queues = new Map<string, Map<string, number>>();
  private readonly scores = new Map<string, Map<number, PositionScore>>();
  private readonly updates = new EventEmitter().setMaxListeners(0);

  async create(game: Game): Promise<void> {
    this.games.set(game.id, game);
  }

  async get(id: string): Promise<Game | undefined> {
    return this.games.get(id);
  }

  async update(game: Game): Promise<boolean> {
    if (this.games.get(game.id)?.version !== game.version - 1) return false;
    this.games.set(game.id, game);
    this.claims.delete(game.id);
    this.updates.emit(game.id, game);
    return true;
  }

  async claimAiTurn(game: Game): Promise<boolean> {
    if ((this.claims.get(game.id) ?? 0) > Date.now()) return false;
    this.claims.set(game.id, Date.now() + AI_TURN_TTL_MS);
    return true;
  }

  async pairOrWait(queue: string, id: string): Promise<string | undefined> {
    const waiting = this.queues.get(queue) ?? new Map<string, number>();
    this.queues.set(queue, waiting);
    for (const [other, expiresAt] of waiting) {
      waiting.delete(other);
      if (expiresAt > Date.now()) return other;
    }
    waiting.set(id, Date.now() + WAITING_TTL_MS);
    return undefined;
  }

  async keepWaiting(queue: string, id: string): Promise<void> {
    const waiting = this.queues.get(queue);
    if (waiting?.has(id)) waiting.set(id, Date.now() + WAITING_TTL_MS);
  }

  async readScores(id: string): Promise<Map<number, PositionScore>> {
    return new Map(this.scores.get(id));
  }

  async saveScore(id: string, ply: number, score: PositionScore): Promise<void> {
    const scores = this.scores.get(id) ?? new Map<number, PositionScore>();
    this.scores.set(id, scores.set(ply, score));
  }

  subscribe(id: string, listener: GameListener): () => void {
    this.updates.on(id, listener);
    return () => this.updates.off(id, listener);
  }

  async ping(): Promise<void> {}

  async close(): Promise<void> {}
}

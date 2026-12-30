import { EventEmitter } from 'node:events';
import type { Game } from '../game/game.ts';
import { AI_TURN_TTL_MS, type GameListener, type GameStore } from './game-store.ts';

/** Partidas na memória do processo: somem ao reiniciar e não servem para várias réplicas. */
export class MemoryStore implements GameStore {
  private readonly games = new Map<string, Game>();
  private readonly claims = new Map<string, number>();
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

  subscribe(id: string, listener: GameListener): () => void {
    this.updates.on(id, listener);
    return () => this.updates.off(id, listener);
  }

  async ping(): Promise<void> {}

  async close(): Promise<void> {}
}

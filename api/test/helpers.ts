import type { FastifyInstance } from 'fastify';
import { buildApp, type AppDeps } from '../src/app.ts';
import { loadConfig } from '../src/config.ts';
import type { Engine } from '../src/engine/engine.ts';
import type { ScoredMove } from '../src/engine/search.ts';
import type { GameView } from '../src/game/view.ts';
import { MemoryStore } from '../src/store/memory-store.ts';

/** Motor que joga uma lista pronta de lances. */
export class ScriptedEngine implements Engine {
  private readonly script: ScoredMove[];

  constructor(moves: string[]) {
    this.script = moves.map((move) => ({ from: move.slice(0, 2), to: move.slice(2, 4), score: 0 }));
  }

  async analyse(): Promise<ScoredMove[]> {
    const move = this.script.shift();
    return move ? [move] : [];
  }

  async close(): Promise<void> {}
}

export function buildTestApp(deps: Partial<AppDeps> = {}): Promise<FastifyInstance> {
  return buildApp({
    config: loadConfig({}),
    store: new MemoryStore(),
    engine: new ScriptedEngine([]),
    reviewEngine: new ScriptedEngine([]),
    ...deps,
  });
}

export async function newGame(app: FastifyInstance, color = 'w', level = 'iniciante') {
  const response = await app.inject({
    method: 'POST',
    url: '/api/games',
    payload: { color, level },
  });
  return response.json<GameView>();
}

export function play(app: FastifyInstance, id: string, move: string) {
  return app.inject({
    method: 'POST',
    url: `/api/games/${id}/moves`,
    payload: { from: move.slice(0, 2), to: move.slice(2, 4), promotion: move[4] },
  });
}

export async function readGame(app: FastifyInstance, id: string): Promise<GameView> {
  return (await app.inject(`/api/games/${id}`)).json<GameView>();
}

/** Espera a partida chegar ao estado pedido. */
export async function waitFor(
  app: FastifyInstance,
  id: string,
  condition: (game: GameView) => boolean,
): Promise<GameView> {
  for (let attempt = 0; attempt < 500; attempt++) {
    const game = await readGame(app, id);
    if (condition(game)) return game;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error('A partida não chegou ao estado esperado.');
}

import { afterAll, describe, expect, it } from 'vitest';
import { createGame, type Game } from '../src/game/game.ts';
import type { GameStore } from '../src/store/game-store.ts';
import { MemoryStore } from '../src/store/memory-store.ts';
import { RedisStore } from '../src/store/redis-store.ts';

// O CI define REDIS_URL e roda os mesmos testes contra um Redis de verdade.
const redisUrl = process.env.REDIS_URL;

describe('armazenamento em memória', () => testStore(() => new MemoryStore()));

describe.skipIf(!redisUrl)('armazenamento no Redis', () =>
  testStore(() => new RedisStore(redisUrl!, console.error)),
);

function testStore(createStore: () => GameStore) {
  const stores: GameStore[] = [];
  const open = () => {
    const store = createStore();
    stores.push(store);
    return store;
  };
  afterAll(() => Promise.all(stores.map((store) => store.close())));

  const next = (game: Game): Game => ({ ...game, version: game.version + 1 });

  it('guarda e devolve a partida', async () => {
    const store = open();
    const game = createGame('w', 'avancado');
    await store.create(game);
    expect(await store.get(game.id)).toEqual(game);
    expect(await store.get('nao-existe')).toBeUndefined();
  });

  it('não deixa gravar por cima de uma versão mais nova', async () => {
    const store = open();
    const game = createGame('w', 'avancado');
    await store.create(game);
    const results = await Promise.all([store.update(next(game)), store.update(next(game))]);
    expect(results.sort()).toEqual([false, true]);
  });

  it('reserva a vez da IA uma vez só', async () => {
    const store = open();
    const game = createGame('b', 'avancado');
    await store.create(game);
    const claims = await Promise.all([store.claimAiTurn(game), store.claimAiTurn(game)]);
    expect(claims.sort()).toEqual([false, true]);
  });

  it('forma pares na fila e não chama ninguém duas vezes', async () => {
    const store = open();
    const queue = `teste-${crypto.randomUUID()}`;
    expect(await store.pairOrWait(queue, 'a')).toBeUndefined();
    expect(await store.pairOrWait(queue, 'b')).toBe('a');
    expect(await store.pairOrWait(queue, 'c')).toBeUndefined();
    const results = await Promise.all([
      store.pairOrWait(queue, 'd'),
      store.pairOrWait(queue, 'e'),
      store.pairOrWait(queue, 'f'),
    ]);
    expect(results.filter(Boolean)).toHaveLength(2);
  });

  it('guarda as posições analisadas', async () => {
    const store = open();
    const id = crypto.randomUUID();
    const score = { best: { from: 'e2', to: 'e4', score: 30 }, second: 20, played: 30 };
    await store.saveScore(id, 3, score);
    expect(await store.readScores(id)).toEqual(new Map([[3, score]]));
    expect(await store.readScores('nao-existe')).toEqual(new Map());
  });

  it('avisa quem acompanha, até a assinatura ser cancelada', async () => {
    const store = open();
    await store.ping();
    const game = createGame('w', 'avancado');
    await store.create(game);
    const seen: number[] = [];
    const unsubscribe = store.subscribe(game.id, ({ version }) => seen.push(version));

    const second = next(game);
    await store.update(second);
    await expect.poll(() => seen).toEqual([2]);

    unsubscribe();
    await store.update(next(second));
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(seen).toEqual([2]);
  });
}

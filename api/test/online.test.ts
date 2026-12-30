import type { FastifyInstance } from 'fastify';
import { afterEach, describe, expect, it } from 'vitest';
import {
  createOnlineGame,
  expire,
  joinGame,
  leaveOnline,
  playOnline,
  timeLeft,
} from '../src/game/online.ts';
import type { OnlineGame } from '../src/game/game.ts';
import type { GameView } from '../src/game/view.ts';
import { MemoryStore } from '../src/store/memory-store.ts';
import { buildTestApp } from './helpers.ts';

const MINUTE = 60_000;
const START = 1_000_000;

function startedGame(): OnlineGame {
  return joinGame(createOnlineGame('w', 5, false).game, START).game;
}

describe('relógio', () => {
  it('só começa quando o adversário entra e desconta de quem joga', () => {
    const waiting = createOnlineGame('w', 5, false).game;
    expect(timeLeft(waiting, START + MINUTE)).toEqual({ w: 5 * MINUTE, b: 5 * MINUTE });

    const game = playOnline(startedGame(), 'w', { from: 'e2', to: 'e4' }, START + 10_000);
    expect(game.clock).toEqual({ w: 5 * MINUTE - 10_000, b: 5 * MINUTE });
    expect(timeLeft(game, START + 15_000).b).toBe(5 * MINUTE - 5_000);
  });

  it('quem passa do tempo perde, mesmo mandando um lance', () => {
    const late = START + 5 * MINUTE;
    expect(expire(startedGame(), late - 1)).toBeUndefined();
    const game = playOnline(startedGame(), 'w', { from: 'e2', to: 'e4' }, late);
    expect(game).toMatchObject({ status: 'timeout', winner: 'b', moves: [] });
    // Desistir depois de o tempo acabar também não muda o resultado.
    expect(leaveOnline(startedGame(), 'b', late)).toMatchObject({ status: 'timeout', winner: 'b' });
  });
});

const apps: FastifyInstance[] = [];
async function start(store = new MemoryStore()) {
  const app = await buildTestApp({ store });
  apps.push(app);
  return app;
}
afterEach(async () => {
  await Promise.all(apps.splice(0).map((app) => app.close()));
});

interface SeatReply {
  game: GameView;
  color: 'w' | 'b';
  token: string;
}

function post(app: FastifyInstance, url: string, payload?: object, token?: string) {
  const headers = token ? { authorization: `Bearer ${token}` } : {};
  return app.inject({ method: 'POST', url, payload, headers });
}

async function invite(app: FastifyInstance): Promise<SeatReply> {
  return (await post(app, '/api/online/invite', { color: 'w', minutes: 5 })).json();
}

async function join(app: FastifyInstance, id: string): Promise<SeatReply> {
  return (await post(app, `/api/games/${id}/join`)).json();
}

describe('partida por convite', () => {
  it('duas pessoas jogam até o mate, cada uma em uma réplica', async () => {
    const store = new MemoryStore();
    const [replicaA, replicaB] = [await start(store), await start(store)];
    const white = await invite(replicaA);
    const black = await join(replicaB, white.game.id);
    expect([white.color, black.color]).toEqual(['w', 'b']);
    expect(black.game.status).toBe('playing');

    const url = `/api/games/${white.game.id}/moves`;
    let last: GameView | undefined;
    for (const [i, move] of ['f2f3', 'e7e5', 'g2g4', 'd8h4'].entries()) {
      const [app, seat] = i % 2 === 0 ? [replicaA, white] : [replicaB, black];
      const body = { from: move.slice(0, 2), to: move.slice(2, 4) };
      const response = await post(app, url, body, seat.token);
      expect(response.statusCode).toBe(200);
      last = response.json();
    }
    expect(last).toMatchObject({ status: 'checkmate', winner: 'b' });
  });

  it('só quem tem a chave joga, e só na sua vez', async () => {
    const app = await start();
    const white = await invite(app);
    const url = `/api/games/${white.game.id}/moves`;
    const move = { from: 'e2', to: 'e4' };
    expect((await post(app, url, move, white.token)).statusCode).toBe(409);

    const black = await join(app, white.game.id);
    expect((await post(app, url, move)).statusCode).toBe(403);
    expect((await post(app, url, move, 'inventada')).statusCode).toBe(403);
    expect((await post(app, url, move, black.token)).statusCode).toBe(409);
    expect((await post(app, url, move, white.token)).statusCode).toBe(200);
    expect((await post(app, `/api/games/${white.game.id}/resign`)).statusCode).toBe(403);
  });

  it('se duas pessoas aceitam o convite ao mesmo tempo, só uma entra', async () => {
    const app = await start();
    const { game } = await invite(app);
    const url = `/api/games/${game.id}/join`;
    const replies = await Promise.all([post(app, url), post(app, url)]);
    expect(replies.map(({ statusCode }) => statusCode).sort()).toEqual([200, 409]);
  });

  it('nunca mostra as chaves nem os hashes a quem acompanha', async () => {
    const store = new MemoryStore();
    const app = await start(store);
    const white = await invite(app);
    const black = await join(app, white.game.id);
    const saved = (await store.get(white.game.id)) as OnlineGame;
    const { body } = await app.inject(`/api/games/${white.game.id}`);
    for (const secret of [white.token, black.token, saved.seats.w!, saved.seats.b!]) {
      expect(body).not.toContain(secret);
    }
  });

  it('sair antes de o adversário chegar cancela; depois, é desistência', async () => {
    const app = await start();
    const first = await invite(app);
    const cancelled = await post(app, `/api/games/${first.game.id}/resign`, undefined, first.token);
    expect(cancelled.json()).toMatchObject({ status: 'cancelled', winner: null });
    expect((await post(app, `/api/games/${first.game.id}/join`)).statusCode).toBe(409);

    const second = await invite(app);
    const black = await join(app, second.game.id);
    const left = await post(app, `/api/games/${second.game.id}/resign`, undefined, black.token);
    expect(left.json()).toMatchObject({ status: 'resigned', winner: 'w' });
  });

  it('avisar que o tempo acabou não funciona antes da hora', async () => {
    const store = new MemoryStore();
    const app = await start(store);
    const { game } = await invite(app);
    await join(app, game.id);
    const url = `/api/games/${game.id}/timeout`;
    expect((await post(app, url)).json()).toMatchObject({ status: 'playing' });

    const saved = (await store.get(game.id)) as OnlineGame;
    await store.update({
      ...saved,
      version: saved.version + 1,
      turnStartedAt: Date.now() - 6 * MINUTE,
    });
    expect((await post(app, url)).json()).toMatchObject({ status: 'timeout', winner: 'b' });
  });
});

describe('adversário online', () => {
  const match = (app: FastifyInstance, minutes = 5) => post(app, '/api/online/match', { minutes });

  it('junta quem escolheu o mesmo tempo', async () => {
    const app = await start();
    const first = (await match(app)).json<SeatReply>();
    const other = (await match(app, 10)).json<SeatReply>();
    const second = (await match(app)).json<SeatReply>();
    expect(first.game.status).toBe('waiting');
    expect(other.game.id).not.toBe(first.game.id);
    expect(second.game).toMatchObject({ id: first.game.id, status: 'playing' });
    expect(second.color).not.toBe(first.color);
  });

  it('com vários pedidos ao mesmo tempo, forma pares sem repetir ninguém', async () => {
    const store = new MemoryStore();
    const replicas = [await start(store), await start(store)];
    const replies = await Promise.all(Array.from({ length: 6 }, (_, i) => match(replicas[i % 2]!)));
    const seats = replies.map((reply) => reply.json<SeatReply>());
    const players = new Map<string, string[]>();
    for (const { game, color } of seats) {
      players.set(game.id, [...(players.get(game.id) ?? []), color]);
    }
    expect([...players.values()].map((colors) => colors.sort().join(''))).toEqual([
      'bw',
      'bw',
      'bw',
    ]);
  });

  it('quem cancelou não é chamado', async () => {
    const app = await start();
    const first = (await match(app)).json<SeatReply>();
    await post(app, `/api/games/${first.game.id}/resign`, undefined, first.token);
    expect((await match(app)).json<SeatReply>().game).toMatchObject({ status: 'waiting' });
  });
});

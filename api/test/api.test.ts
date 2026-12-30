import type { FastifyInstance } from 'fastify';
import { afterEach, describe, expect, it } from 'vitest';
import type { AppDeps } from '../src/app.ts';
import { loadConfig } from '../src/config.ts';
import { WorkerEngine } from '../src/engine/engine.ts';
import type { GameView } from '../src/game/game.ts';
import { MemoryStore } from '../src/store/memory-store.ts';
import { buildTestApp, newGame, play, readGame, ScriptedEngine, waitFor } from './helpers.ts';

const apps: FastifyInstance[] = [];
async function start(deps: Partial<AppDeps> = {}) {
  const app = await buildTestApp(deps);
  apps.push(app);
  return app;
}
afterEach(async () => {
  await Promise.all(apps.splice(0).map((app) => app.close()));
});

describe('partida pela API', () => {
  it('joga do primeiro lance ao xeque-mate', async () => {
    const app = await start({ engine: new ScriptedEngine(['e7e5', 'b8c6', 'g8f6']) });
    const { id } = await newGame(app);

    for (const [index, move] of ['e2e4', 'f1c4', 'd1h5'].entries()) {
      expect((await play(app, id, move)).statusCode).toBe(200);
      await waitFor(app, id, ({ moves }) => moves.length === (index + 1) * 2);
    }
    const last = (await play(app, id, 'h5f7')).json<GameView>();

    expect(last).toMatchObject({ status: 'checkmate', winner: 'w', legalMoves: [] });
    expect(last.moves.map(({ san }) => san).join(' ')).toBe('e4 e5 Bc4 Nc6 Qh5 Nf6 Qxf7#');
  });

  it('joga 15 lances contra o motor de verdade', async () => {
    const app = await start({ engine: new WorkerEngine() });
    let game = await newGame(app);
    for (let turn = 0; turn < 15 && game.status === 'playing'; turn++) {
      const { from, to, promotion = '' } = game.legalMoves[(turn * 7) % game.legalMoves.length]!;
      expect((await play(app, game.id, `${from}${to}${promotion}`)).statusCode).toBe(200);
      game = await waitFor(app, game.id, (g) => g.status !== 'playing' || g.turn === 'w');
    }
    expect(game.moves.length).toBeGreaterThan(5);
    expect(game.moves.filter((_, i) => i % 2 === 1).every((m) => m.author === 'engine')).toBe(true);
  });

  it('de pretas, a IA começa', async () => {
    const app = await start({ engine: new ScriptedEngine(['d2d4']) });
    const { id } = await newGame(app, 'b');
    const game = await waitFor(app, id, ({ moves }) => moves.length === 1);
    expect(game).toMatchObject({ turn: 'b', playerColor: 'b' });
    expect(game.legalMoves).toHaveLength(20);
  });

  it('responde com o erro certo a cada pedido ruim', async () => {
    const app = await start();
    const { id } = await newGame(app);
    expect((await play(app, id, 'e2e5')).statusCode).toBe(422);
    expect((await play(app, id, 'z9e5')).statusCode).toBe(400);
    expect((await app.inject('/api/games/nao-e-uuid')).statusCode).toBe(400);
    expect((await app.inject(`/api/games/${crypto.randomUUID()}`)).statusCode).toBe(404);
    // O motor de teste não tem lances: a vez fica com a IA.
    await play(app, id, 'e2e4');
    expect((await play(app, id, 'd2d4')).statusCode).toBe(409);
  });

  it('dois lances ao mesmo tempo: só um vale', async () => {
    const app = await start();
    const { id } = await newGame(app);
    const responses = await Promise.all([play(app, id, 'e2e4'), play(app, id, 'd2d4')]);
    expect(responses.map(({ statusCode }) => statusCode).sort()).toEqual([200, 409]);
    expect((await readGame(app, id)).moves).toHaveLength(1);
  });

  it('desistir enquanto a IA pensa descarta o lance dela', async () => {
    const store = new MemoryStore();
    const app = await start({ store, engine: new WorkerEngine() });
    const { id } = await newGame(app, 'b', 'avancado');
    const response = await app.inject({ method: 'POST', url: `/api/games/${id}/resign` });
    expect(response.json()).toMatchObject({ status: 'resigned', winner: 'w' });
    // O encerramento espera a IA terminar de pensar.
    await app.close();
    expect((await store.get(id))?.moves).toHaveLength(0);
  });

  it('a tela sabe se a IA está ligada, mas nunca recebe a chave', async () => {
    const off = await start();
    expect((await off.inject('/api/config')).json()).toMatchObject({ ai: null });
    const on = await start({ config: loadConfig({ AI_API_KEY: 'segredo' }) });
    const response = await on.inject('/api/config');
    expect(response.json()).toMatchObject({ ai: { name: 'Grok (xAI)' } });
    expect(response.body).not.toContain('segredo');
  });
});

describe('websocket', () => {
  /** Abre uma conexão de verdade, guardando as mensagens e o código de fechamento. */
  async function connect(app: FastifyInstance, id: string) {
    const address = app.server.listening
      ? app.listeningOrigin
      : await app.listen({ port: 0, host: '127.0.0.1' });
    const socket = new WebSocket(`${address.replace('http', 'ws')}/ws/games/${id}`);
    const received: GameView[] = [];
    socket.addEventListener('message', ({ data }) => received.push(JSON.parse(String(data))));
    const closed = new Promise<number>((resolve) =>
      socket.addEventListener('close', ({ code }) => resolve(code)),
    );
    await new Promise((resolve, reject) => {
      socket.addEventListener('open', resolve);
      socket.addEventListener('error', reject);
    });
    return { received, closed };
  }

  it('manda o estado ao conectar e a cada lance', async () => {
    const app = await start({ engine: new ScriptedEngine(['e7e5']) });
    const { id } = await newGame(app);
    const { received } = await connect(app, id);
    await play(app, id, 'e2e4');
    await expect.poll(() => received.map(({ moves }) => moves.length)).toEqual([0, 1, 2]);
  });

  it('avisa quem está conectado em outra réplica', async () => {
    const store = new MemoryStore();
    const replicaA = await start({ store, engine: new ScriptedEngine(['e7e5']) });
    const replicaB = await start({ store });
    const { id } = await newGame(replicaA);
    const { received } = await connect(replicaB, id);
    await play(replicaA, id, 'e2e4');
    await expect.poll(() => received.at(-1)?.moves.length).toBe(2);
  });

  it('partida inexistente fecha com o código 4404', async () => {
    const app = await start();
    const { closed } = await connect(app, crypto.randomUUID());
    expect(await closed).toBe(4404);
  });

  it('ao encerrar, fecha com 1012 para a tela reconectar', async () => {
    const app = await start();
    const { id } = await newGame(app);
    const { closed } = await connect(app, id);
    await app.close();
    expect(await closed).toBe(1012);
  });
});

describe('operação', () => {
  it('limita pedidos por IP e deixa as probes de fora', async () => {
    const app = await start({
      config: loadConfig({ RATE_LIMIT: '3', TRUSTED_PROXIES: 'uniquelocal' }),
    });
    const from = (ip: string, url = '/api/config') =>
      app.inject({ url, remoteAddress: '10.0.0.1', headers: { 'x-forwarded-for': ip } });

    for (let i = 0; i < 3; i++) expect((await from('200.1.1.1')).statusCode).toBe(200);
    const blocked = await from('200.1.1.1');
    expect(blocked.statusCode).toBe(429);
    expect(blocked.json().message).toContain('Muitos pedidos');
    // Inventar um IP na frente da lista não adianta: vale o que o proxy anotou por último.
    expect((await from('1.2.3.4, 200.1.1.1')).statusCode).toBe(429);
    expect((await from('200.2.2.2')).statusCode).toBe(200);
    expect((await from('200.1.1.1', '/healthz')).statusCode).toBe(200);
  });

  it('sem armazenamento, segue viva mas não fica pronta', async () => {
    const store = new MemoryStore();
    store.ping = async () => Promise.reject(new Error('fora do ar'));
    const app = await start({ store });
    expect((await app.inject('/healthz')).statusCode).toBe(200);
    expect((await app.inject('/readyz')).statusCode).toBe(503);
  });
});

import rateLimit from '@fastify/rate-limit';
import websocket from '@fastify/websocket';
import Fastify, { type FastifyInstance, type FastifyServerOptions } from 'fastify';
import type { Redis } from 'ioredis';
import type { MoveChooser } from './ai/llm-player.ts';
import type { Config } from './config.ts';
import type { Engine } from './engine/engine.ts';
import { GameService } from './game/game-service.ts';
import { ReviewService } from './game/review-service.ts';
import { gameRoutes } from './routes/games.ts';
import { healthRoutes } from './routes/health.ts';
import { liveRoutes } from './routes/live.ts';
import { onlineRoutes } from './routes/online.ts';
import { reviewRoutes } from './routes/review.ts';
import type { GameStore } from './store/game-store.ts';

export interface AppDeps {
  config: Config;
  store: GameStore;
  engine: Engine;
  /** Motor da análise, em outra thread: assim ela não atrasa quem está jogando. */
  reviewEngine: Engine;
  llm?: MoveChooser;
  /** Com Redis, o limite por IP vale para a soma das réplicas. */
  rateLimitRedis?: Redis;
  logger?: FastifyServerOptions['logger'];
}

export async function buildApp(deps: AppDeps): Promise<FastifyInstance> {
  const { config, store, engine, reviewEngine, llm } = deps;
  const app: FastifyInstance = Fastify({
    logger: deps.logger ?? false,
    trustProxy: config.trustedProxies ?? false,
    bodyLimit: 1024,
  });
  const service = new GameService({ store, engine, llm, log: app.log });

  app.setErrorHandler(
    (error: Error & { statusCode?: number; validation?: unknown }, request, reply) => {
      const status = error.statusCode ?? 500;
      if (status >= 500) request.log.error(error);
      const message =
        status >= 500 ? 'Erro interno.' : error.validation ? 'Pedido inválido.' : error.message;
      return reply.code(status).send({ message });
    },
  );
  app.setNotFoundHandler((_request, reply) =>
    reply.code(404).send({ message: 'Endereço não encontrado.' }),
  );

  await app.register(rateLimit, {
    max: config.rateLimit,
    timeWindow: '1 minute',
    redis: deps.rateLimitRedis,
    skipOnError: true,
    errorResponseBuilder: () => ({
      statusCode: 429,
      message: 'Muitos pedidos. Espere um minuto e tente de novo.',
    }),
  });

  await app.register(websocket, {
    options: { maxPayload: 1024 },
    // Código 1012 = "reiniciando": a tela reconecta e cai em outra réplica.
    preClose: async () => {
      for (const socket of app.websocketServer.clients) socket.close(1012);
    },
  });

  app.addHook('onClose', async () => {
    await service.waitForAiTurns();
    await engine.close();
    await reviewEngine.close();
    await store.close();
  });

  await app.register(healthRoutes, { store });
  await app.register(gameRoutes, { service, ai: config.ai });
  await app.register(onlineRoutes, { service });
  await app.register(reviewRoutes, { reviews: new ReviewService(store, reviewEngine) });
  await app.register(liveRoutes, { service });
  return app;
}

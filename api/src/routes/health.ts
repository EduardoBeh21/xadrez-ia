import type { FastifyInstance } from 'fastify';
import type { GameStore } from '../store/game-store.ts';

/**
 * Duas perguntas diferentes: "o processo está vivo?" e "pode receber tráfego?".
 * A primeira não olha o Redis: reiniciar a API não conserta um Redis fora do ar.
 */
export async function healthRoutes(app: FastifyInstance, { store }: { store: GameStore }) {
  const options = { config: { rateLimit: false }, logLevel: 'warn' } as const;

  app.get('/healthz', options, async () => ({ status: 'ok' }));

  app.get('/readyz', options, async (_request, reply) => {
    try {
      await store.ping();
      return { status: 'ok' };
    } catch {
      return reply.code(503).send({ status: 'sem acesso ao armazenamento' });
    }
  });
}

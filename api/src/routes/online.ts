import type { FastifyInstance } from 'fastify';
import type { GameService } from '../game/game-service.ts';
import type { Seat } from '../game/online.ts';
import { toView } from '../game/view.ts';
import { gameParams } from './games.ts';

/** Tempos de jogo oferecidos, em minutos para cada lado. */
export const MINUTES = [5, 10, 30];

const minutes = { enum: MINUTES };

const inviteBody = {
  type: 'object',
  properties: { color: { enum: ['w', 'b'] }, minutes },
  required: ['color', 'minutes'],
  additionalProperties: false,
};

const matchBody = {
  type: 'object',
  properties: { minutes },
  required: ['minutes'],
  additionalProperties: false,
};

const fewPerMinute = { rateLimit: { max: 20, timeWindow: '1 minute' } };

const seatView = ({ game, color, token }: Seat) => ({ game: toView(game), color, token });

/** Partidas entre duas pessoas. Lances e desistência usam as rotas de games.ts. */
export async function onlineRoutes(app: FastifyInstance, { service }: { service: GameService }) {
  app.post<{ Body: { color: 'w' | 'b'; minutes: number } }>(
    '/api/online/invite',
    { schema: { body: inviteBody }, config: fewPerMinute },
    async ({ body }, reply) =>
      reply.code(201).send(seatView(await service.invite(body.color, body.minutes))),
  );

  app.post<{ Body: { minutes: number } }>(
    '/api/online/match',
    { schema: { body: matchBody }, config: fewPerMinute },
    async ({ body }) => seatView(await service.quickMatch(body.minutes)),
  );

  app.post<{ Params: { id: string } }>(
    '/api/games/:id/join',
    { schema: { params: gameParams }, config: fewPerMinute },
    async ({ params }) => seatView(await service.join(params.id)),
  );

  app.post<{ Params: { id: string } }>(
    '/api/games/:id/timeout',
    { schema: { params: gameParams } },
    async ({ params }) => toView(await service.claimTimeout(params.id)),
  );
}

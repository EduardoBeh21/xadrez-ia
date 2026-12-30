import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { AiConfig } from '../config.ts';
import type { GameService } from '../game/game-service.ts';
import type { MoveInput } from '../game/game.ts';
import { toView } from '../game/view.ts';
import { LEVELS, type LevelId } from '../levels.ts';
import { MINUTES } from './online.ts';

interface GameParams {
  id: string;
}

export const gameParams = {
  type: 'object',
  properties: { id: { type: 'string', format: 'uuid' } },
  required: ['id'],
};

const newGameBody = {
  type: 'object',
  properties: {
    color: { enum: ['w', 'b'] },
    level: { enum: LEVELS.map(({ id }) => id) },
  },
  required: ['color', 'level'],
  additionalProperties: false,
};

const moveBody = {
  type: 'object',
  properties: {
    from: { type: 'string', pattern: '^[a-h][1-8]$' },
    to: { type: 'string', pattern: '^[a-h][1-8]$' },
    promotion: { enum: ['q', 'r', 'b', 'n'] },
  },
  required: ['from', 'to'],
  additionalProperties: false,
};

export async function gameRoutes(
  app: FastifyInstance,
  { service, ai }: { service: GameService; ai?: AiConfig },
) {
  app.get('/api/config', async () => ({
    ai: ai ? { name: ai.label, model: ai.model } : null,
    levels: LEVELS.map(({ id, name, description }) => ({ id, name, description })),
    minutes: MINUTES,
  }));

  app.post<{ Body: { color: 'w' | 'b'; level: LevelId } }>(
    '/api/games',
    {
      schema: { body: newGameBody },
      config: { rateLimit: { max: 20, timeWindow: '1 minute' } },
    },
    async (request, reply) => {
      const game = await service.create(request.body.color, request.body.level);
      return reply.code(201).send(toView(game));
    },
  );

  app.get<{ Params: GameParams }>(
    '/api/games/:id',
    { schema: { params: gameParams } },
    async (request) => toView(await service.get(request.params.id)),
  );

  app.post<{ Params: GameParams; Body: MoveInput }>(
    '/api/games/:id/moves',
    { schema: { params: gameParams, body: moveBody } },
    async (request) =>
      toView(await service.move(request.params.id, request.body, readToken(request))),
  );

  app.post<{ Params: GameParams }>(
    '/api/games/:id/resign',
    { schema: { params: gameParams } },
    async (request) => toView(await service.resign(request.params.id, readToken(request))),
  );
}

/** Só as partidas online têm chave. Ela vai no cabeçalho para não parar em logs de endereço. */
function readToken(request: FastifyRequest): string | undefined {
  return request.headers.authorization?.match(/^Bearer (\S+)$/i)?.[1];
}

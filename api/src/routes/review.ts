import type { FastifyInstance } from 'fastify';
import type { ReviewService } from '../game/review-service.ts';
import { gameParams } from './games.ts';

const query = {
  type: 'object',
  properties: { from: { type: 'integer', minimum: 0, maximum: 2000, default: 0 } },
};

export async function reviewRoutes(app: FastifyInstance, { reviews }: { reviews: ReviewService }) {
  app.get<{ Params: { id: string }; Querystring: { from: number } }>(
    '/api/games/:id/review',
    { schema: { params: gameParams, querystring: query } },
    async ({ params, query }) => reviews.review(params.id, query.from),
  );

  app.get<{ Params: { id: string } }>(
    '/api/games/:id/ratings',
    { schema: { params: gameParams } },
    async ({ params }) => reviews.ratings(params.id),
  );
}

import type { Engine } from '../engine/engine.ts';
import type { SearchLimits } from '../engine/search.ts';
import type { GameStore } from '../store/game-store.ts';
import { GameError, replay, type Game } from './game.ts';
import { estimateRatings, type Ratings } from './rating.ts';
import { reviewMove, summarise, type MoveReview, type PositionScore } from './review.ts';

/** O tempo é só uma proteção. Se cortasse a busca, a nota mudaria com a carga do servidor. */
const LIMITS: SearchLimits = { maxDepth: 3, timeLimitMs: 5000 };

/** Na posição final não há lance jogado: só interessa a melhor resposta. */
const NOWHERE = { from: '', to: '' };

/** Lances em cada pedido da tela. */
export const REVIEW_BLOCK = 8;

/**
 * Analisa partidas terminadas, um bloco de lances por pedido. A tela pede vários blocos
 * ao mesmo tempo e o balanceador os divide entre as réplicas. Cada posição analisada
 * fica guardada, então ninguém repete o trabalho de outra réplica.
 */
export class ReviewService {
  private readonly store: GameStore;
  private readonly engine: Engine;

  constructor(store: GameStore, engine: Engine) {
    this.store = store;
    this.engine = engine;
  }

  async review(id: string, from: number): Promise<{ total: number; moves: MoveReview[] }> {
    const game = await this.getFinished(id);
    const total = game.moves.length;
    const end = Math.min(from + REVIEW_BLOCK, total);
    // Uma posição a mais de cada lado: o erro anterior e a resposta também contam na nota.
    const scores = await this.scoreRange(game, Math.max(0, from - 1), end);

    const moves: MoveReview[] = [];
    for (let ply = from; ply < end; ply++) {
      moves.push(
        reviewMove(game.moves, ply, {
          before: scores.get(ply - 1),
          current: scores.get(ply)!,
          after: scores.get(ply + 1),
        }),
      );
    }
    return { total, moves };
  }

  async ratings(id: string): Promise<Ratings> {
    const game = await this.getFinished(id);
    return estimateRatings(await this.scoreRange(game, 0, game.moves.length - 1));
  }

  private async getFinished(id: string): Promise<Game> {
    const game = await this.store.get(id);
    if (!game) throw new GameError(404, 'Partida não encontrada.');
    // Durante a partida, a análise seria uma cola.
    if (game.status === 'playing' || game.status === 'waiting') {
      throw new GameError(409, 'A análise fica disponível quando a partida termina.');
    }
    return game;
  }

  /** Lê as posições prontas e calcula só as que faltam. */
  private async scoreRange(game: Game, first: number, last: number) {
    const known = await this.store.readScores(game.id);
    const scores = new Map<number, PositionScore>();
    for (let ply = first; ply <= last; ply++) {
      scores.set(ply, known.get(ply) ?? (await this.score(game, ply)));
    }
    return scores;
  }

  private async score(game: Game, ply: number): Promise<PositionScore> {
    const chess = replay({ ...game, moves: game.moves.slice(0, ply) });
    const played = game.moves[ply];
    const only = played && { from: played.from, to: played.to };
    const scored = await this.engine.analyse(chess.fen(), { ...LIMITS, only: only ?? NOWHERE });
    const score = summarise(scored, played);
    await this.store.saveScore(game.id, ply, score);
    return score;
  }
}

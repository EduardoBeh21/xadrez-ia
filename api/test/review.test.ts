import { Chess } from 'chess.js';
import { describe, expect, it } from 'vitest';
import { WorkerEngine } from '../src/engine/engine.ts';
import { analyse } from '../src/engine/search.ts';
import { applyMove, createGame, resign, type Game, type PlayedMove } from '../src/game/game.ts';
import { estimateRatings } from '../src/game/rating.ts';
import { reviewMove, summarise, type MoveReview } from '../src/game/review.ts';
import { MemoryStore } from '../src/store/memory-store.ts';
import { buildTestApp, newGame } from './helpers.ts';

/** Analisa uma partida inteira com o motor de verdade. */
function review(pgn: string): MoveReview[] {
  const chess = new Chess();
  const fens = [chess.fen()];
  const moves: PlayedMove[] = pgn.split(' ').map((text) => {
    const { san, from, to } = chess.move(text);
    fens.push(chess.fen());
    return { san, from, to, author: 'player' };
  });
  const scores = fens.map((fen, ply) =>
    summarise(analyse(fen, { maxDepth: 3, timeLimitMs: 60_000, only: moves[ply] }), moves[ply]),
  );
  return moves.map((_, ply) =>
    reviewMove(moves, ply, {
      before: scores[ply - 1],
      current: scores[ply]!,
      after: scores[ply + 1],
    }),
  );
}

describe('nota de cada lance', () => {
  // Morphy, 1858: a dama é entregue em Qb8+ e a torre dá mate.
  const opera =
    'e4 e5 Nf3 d6 d4 Bg4 dxe5 Bxf3 Qxf3 dxe5 Bc4 Nf6 Qb3 Qe7 Nc3 c6 Bg5 b5 Nxb5 cxb5 Bxb5+ Nbd7 ' +
    'O-O-O Rd8 Rxd7 Rxd7 Rd1 Qe6 Bxd7+ Nxd7 Qb8+ Nxb8 Rd8#';

  it('sacrifício que leva ao mate é brilhante, e o mate é o melhor lance', () => {
    const [sacrifice, forced, mate] = review(opera).slice(-3);
    expect(sacrifice).toMatchObject({ grade: 'brilliant', evaluation: 'mate em 2' });
    expect(sacrifice?.reason).toContain('Oferece a dama');
    expect(forced?.reason).toBe('Era o único lance possível.');
    expect(mate).toMatchObject({ grade: 'best', reason: 'Dá xeque-mate.', better: null });
  });

  it('entregar a dama é erro grave, e a explicação diz quem a toma', () => {
    const hangsQueen = review('e4 e5 Qh5 Nf6 Nc3').at(-1);
    expect(hangsQueen?.grade).toBe('blunder');
    expect(hangsQueen?.reason).toContain('Qxe5+ era melhor');
    expect(hangsQueen?.reason).toContain('Agora Nxh5 toma a dama');
    expect(hangsQueen?.better).toEqual({ from: 'h5', to: 'e5' });
  });

  it('não tomar a peça que o adversário entregou é chance perdida', () => {
    const missed = review('e4 e5 Qh5 Nf6 Nc3 Nc6').at(-1);
    expect(missed?.grade).toBe('missed');
    expect(missed?.reason).toContain('Nxh5 aproveitava: tomava a dama');
  });

  it('entregar a própria peça depois do erro do outro não é chance perdida', () => {
    expect(review('e4 e5 Qh5 Nf6 Nc3 Nc6 Qxe5+').at(-1)?.grade).toBe('blunder');
  });

  it('permitir mate aparece na explicação', () => {
    const last = review('f3 e5 g4').at(-1);
    expect(last?.grade).toBe('blunder');
    expect(last?.reason).toContain('mate em 1, a partir de Qh4#');
  });
});

describe('rating estimado', () => {
  /** Partida em que as brancas sempre perdem `white` centésimos de peão e as pretas, `black`. */
  function scores(plies: number, white: number, black: number) {
    return new Map(
      Array.from({ length: plies }, (_, ply) => {
        const best = { from: 'a2', to: 'a3', score: 0 };
        return [ply, { best, second: 0, played: ply % 2 === 0 ? -white : -black }] as const;
      }),
    );
  }

  it('quem erra mais recebe um número menor, dentro dos limites', () => {
    const { w, b } = estimateRatings(scores(40, 20, 150));
    expect(w).toBeGreaterThan(b!);
    expect(estimateRatings(scores(40, 0, 5000))).toEqual({ w: 2200, b: 400 });
  });

  it('não estima com poucos lances', () => {
    expect(estimateRatings(scores(19, 0, 0))).toEqual({ w: 2200, b: null });
  });
});

describe('análise pela API', () => {
  const url = (id: string, from = 0) => `/api/games/${id}/review?from=${from}`;

  function finishedGame(): Game {
    const moves = ['e2e4', 'e7e5', 'd1h5', 'g8f6', 'b1c3', 'b8c6', 'h5f7', 'e8f7', 'f1c4', 'f7e7'];
    const game = moves.reduce<Game>(
      (current, move) =>
        applyMove(current, { from: move.slice(0, 2), to: move.slice(2, 4) }, 'player'),
      createGame('w', 'iniciante'),
    );
    return resign(game, 'w');
  }

  it('não ajuda durante a partida', async () => {
    const app = await buildTestApp();
    const { id } = await newGame(app);
    expect((await app.inject(url(id))).statusCode).toBe(409);
    expect((await app.inject(`/api/games/${id}/ratings`)).statusCode).toBe(409);
    expect((await app.inject(url(crypto.randomUUID()))).statusCode).toBe(404);
    await app.close();
  });

  it('entrega a partida em blocos e não analisa a mesma posição de novo', async () => {
    const store = new MemoryStore();
    const engine = new WorkerEngine();
    let calls = 0;
    const app = await buildTestApp({
      store,
      reviewEngine: {
        analyse: (fen, limits) => {
          calls++;
          return engine.analyse(fen, limits);
        },
        close: () => engine.close(),
      },
    });
    const game = finishedGame();
    await store.create(game);

    const first = (await app.inject(url(game.id))).json();
    const second = (await app.inject(url(game.id, 8))).json();
    expect(first.total).toBe(10);
    expect([...first.moves, ...second.moves].map(({ ply }) => ply)).toEqual([
      0, 1, 2, 3, 4, 5, 6, 7, 8, 9,
    ]);
    // Dez lances e a posição final.
    expect(calls).toBe(11);
    expect((await app.inject(url(game.id))).json()).toEqual(first);
    // O rating aproveita as mesmas posições. Com cinco lances de cada lado, não há estimativa.
    const ratings = await app.inject(`/api/games/${game.id}/ratings`);
    expect(ratings.json()).toEqual({ w: null, b: null });
    expect(calls).toBe(11);
    await app.close();
  });
});

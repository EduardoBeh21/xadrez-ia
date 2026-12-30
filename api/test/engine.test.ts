import { Chess } from 'chess.js';
import { afterAll, describe, expect, it } from 'vitest';
import { WorkerEngine } from '../src/engine/engine.ts';
import { SearchBoard, squareName } from '../src/engine/search-board.ts';
import { analyse } from '../src/engine/search.ts';
import { selectCandidates } from '../src/game/candidates.ts';
import { getLevel } from '../src/levels.ts';

const NO_RUSH = 60_000;
const POSITIONS = {
  inicial: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',
  complicada: 'r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1',
  promocao: '8/P6k/8/8/8/8/7K/8 w - - 0 1',
  enPassant: '4k3/8/8/3pP3/8/8/8/4K3 w - d6 0 1',
};

const describeMove = (move: { from: string; to: string; promotion?: string }) =>
  `${move.from}${move.to}${move.promotion ?? ''}`;

describe('tabuleiro da busca', () => {
  // Protege o uso dos métodos internos do chess.js.
  it.each(Object.entries(POSITIONS))('gera os mesmos lances da API pública (%s)', (_name, fen) => {
    const board = new SearchBoard(fen);
    const actual = board
      .legalMoves()
      .map((move) =>
        describeMove({ ...move, from: squareName(move.from), to: squareName(move.to) }),
      );
    const expected = new Chess(fen).moves({ verbose: true }).map(describeMove);
    expect(actual.sort()).toEqual(expected.sort());
  });

  it('volta à posição original depois de fazer e desfazer', () => {
    const board = new SearchBoard(POSITIONS.complicada);
    const before = JSON.stringify(board.squares);
    for (const move of board.legalMoves()) {
      board.make(move);
      board.undo();
    }
    expect(JSON.stringify(board.squares)).toBe(before);
  });
});

describe('busca', () => {
  it('acha mate em um', () => {
    const [best] = analyse('6k1/5ppp/8/8/8/8/8/R6K w - - 0 1', {
      maxDepth: 2,
      timeLimitMs: NO_RUSH,
    });
    expect(best).toMatchObject({ from: 'a1', to: 'a8' });
  });

  it('acha mate em dois', () => {
    // Duas torres contra o rei: Rb7 prende o rei e Ra8 dá mate.
    const [best] = analyse('7k/8/8/8/8/8/1R6/R5K1 w - - 0 1', {
      maxDepth: 4,
      timeLimitMs: NO_RUSH,
    });
    expect(best?.score).toBeGreaterThan(99_000);
  });

  it('não toma um peão defendido com a dama', () => {
    const moves = analyse('4k3/2p5/3p4/8/8/8/3Q4/4K3 w - - 0 1', {
      maxDepth: 1,
      timeLimitMs: NO_RUSH,
    });
    const capture = moves.find(({ to }) => to === 'd6');
    expect(moves[0]?.to).not.toBe('d6');
    expect(capture?.score).toBeLessThan(0);
  });

  it.each(Object.entries(POSITIONS))(
    'com `only`, acerta os três lances que importam (%s)',
    (_, fen) => {
      const limits = { maxDepth: 2, timeLimitMs: NO_RUSH };
      const full = analyse(fen, limits);
      const asked = full.at(-1)!;
      const fast = analyse(fen, { ...limits, only: asked });
      expect(fast.slice(0, 2).map(({ score }) => score)).toEqual(
        full.slice(0, 2).map(({ score }) => score),
      );
      const find = (moves: typeof full) =>
        moves.find((move) => describeMove(move) === describeMove(asked))?.score;
      expect(find(fast)).toBe(asked.score);
    },
  );

  it('respeita o tempo máximo e ainda devolve todos os lances', () => {
    const started = performance.now();
    const moves = analyse(POSITIONS.complicada, { maxDepth: 30, timeLimitMs: 200 });
    expect(performance.now() - started).toBeLessThan(1000);
    expect(moves).toHaveLength(48);
  });
});

describe('candidatos por nível', () => {
  const scored = [0, -10, -60, -150, -190, -500].map((score, index) => ({
    from: `${'abcdef'[index]}2`,
    to: `${'abcdef'[index]}3`,
    score,
  }));

  it('níveis fáceis aceitam lances piores que os difíceis', () => {
    const scoresFor = (level: 'iniciante' | 'avancado') =>
      selectCandidates(new Chess(), scored, getLevel(level)).map(({ score }) => score);
    expect(scoresFor('iniciante')).toEqual([0, -10, -60, -150, -190]);
    expect(scoresFor('avancado')).toEqual([0, -10]);
  });

  it('com mate à vista, só oferece o mate mais rápido', () => {
    const chess = new Chess('6k1/5ppp/8/8/8/8/8/R6K w - - 0 1');
    const moves = analyse(chess.fen(), getLevel('avancado'));
    expect(selectCandidates(chess, moves, getLevel('avancado')).map(({ san }) => san)).toEqual([
      'Ra8#',
    ]);
  });
});

describe('thread do motor', () => {
  const engine = new WorkerEngine();
  afterAll(() => engine.close());

  it('não trava o event loop enquanto pensa', async () => {
    let ticks = 0;
    const timer = setInterval(() => ticks++, 10);
    await engine.analyse(POSITIONS.complicada, { maxDepth: 30, timeLimitMs: 400 });
    clearInterval(timer);
    expect(ticks).toBeGreaterThan(10);
  });

  it('responde certo a pedidos simultâneos', async () => {
    const limits = { maxDepth: 1, timeLimitMs: NO_RUSH };
    const [first, second] = await Promise.all([
      engine.analyse(POSITIONS.inicial, limits),
      engine.analyse(POSITIONS.enPassant, limits),
    ]);
    expect(first).toHaveLength(20);
    expect(second).toHaveLength(new Chess(POSITIONS.enPassant).moves().length);
  });

  it('cria outra thread se a atual cair', async () => {
    await engine.analyse(POSITIONS.inicial, { maxDepth: 1, timeLimitMs: NO_RUSH });
    await expect(engine.analyse('fen inválida', { maxDepth: 1, timeLimitMs: 1 })).rejects.toThrow();
    await expect(
      engine.analyse(POSITIONS.inicial, { maxDepth: 1, timeLimitMs: NO_RUSH }),
    ).resolves.toHaveLength(20);
  });
});

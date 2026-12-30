import { useEffect, useState } from 'react';
import { getRatings, getReview, type Game, type MoveReview, type Ratings } from './api';

/** Pedidos simultâneos. Cada um pode cair em uma réplica diferente da API. */
const PARALLEL_REQUESTS = 3;

interface Result {
  gameId: string;
  reviews: ReadonlyMap<number, MoveReview>;
  ratings: Ratings | null;
  error: string;
}

const emptyResult = (gameId: string): Result => ({
  gameId,
  reviews: new Map(),
  ratings: null,
  error: '',
});

/** Analisa a partida assim que ela termina. Cada lance aparece quando fica pronto. */
export function useReview(game: Game | null) {
  const finished = game !== null && !['waiting', 'playing', 'cancelled'].includes(game.status);
  const gameId = finished ? game.id : '';
  const total = finished ? game.moves.length : 0;
  const [result, setResult] = useState(() => emptyResult(''));
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (total === 0) return;
    let stopped = false;
    // O resultado de uma partida anterior é descartado na primeira atualização.
    const update = (change: (current: Result) => Partial<Result>) => {
      if (stopped) return;
      setResult((last) => {
        const current = last.gameId === gameId ? last : emptyResult(gameId);
        return { ...current, ...change(current) };
      });
    };

    async function load() {
      const first = await getReview(gameId, 0);
      const add = (moves: MoveReview[]) =>
        update(({ reviews }) => ({
          reviews: new Map([...reviews, ...moves.map((move) => [move.ply, move] as const)]),
        }));
      add(first.moves);

      const size = first.moves.length;
      const blocks: number[] = [];
      for (let from = size; size > 0 && from < total; from += size) blocks.push(from);
      const work = async () => {
        while (!stopped && blocks.length > 0) add((await getReview(gameId, blocks.shift()!)).moves);
      };
      await Promise.all(Array.from({ length: PARALLEL_REQUESTS }, work));
      if (stopped) return;
      const ratings = await getRatings(gameId);
      update(() => ({ ratings }));
    }

    load().catch((cause: Error) => {
      update(() => ({ error: cause.message }));
      stopped = true;
    });
    return () => {
      stopped = true;
    };
  }, [gameId, total, attempt]);

  function retry() {
    setResult((current) => ({ ...current, error: '' }));
    setAttempt((current) => current + 1);
  }

  const { reviews, ratings, error } = result.gameId === gameId ? result : emptyResult(gameId);
  return { reviews, ratings, error, retry };
}

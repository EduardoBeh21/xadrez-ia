import { useEffect, useState } from 'react';
import { getReview, type MoveReview } from './api';

/** Pedidos simultâneos. Cada um pode cair em uma réplica diferente da API. */
const PARALLEL_REQUESTS = 3;

/** Busca a análise em blocos e mostra cada lance assim que fica pronto. */
export function useReview(gameId: string, total: number) {
  const [reviews, setReviews] = useState<ReadonlyMap<number, MoveReview>>(new Map());
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let stopped = false;

    async function load() {
      const first = await getReview(gameId, 0);
      const add = (moves: MoveReview[]) => {
        if (stopped) return;
        setReviews((current) => new Map([...current, ...moves.map((m) => [m.ply, m] as const)]));
      };
      add(first.moves);

      const size = first.moves.length;
      const blocks: number[] = [];
      for (let from = size; size > 0 && from < total; from += size) blocks.push(from);
      const work = async () => {
        while (!stopped && blocks.length > 0) add((await getReview(gameId, blocks.shift()!)).moves);
      };
      await Promise.all(Array.from({ length: PARALLEL_REQUESTS }, work));
    }

    load().catch((cause: Error) => {
      if (!stopped) setError(cause.message);
      stopped = true;
    });
    return () => {
      stopped = true;
    };
  }, [gameId, total, attempt]);

  function retry() {
    setError('');
    setAttempt((current) => current + 1);
  }

  return { reviews, error, retry };
}

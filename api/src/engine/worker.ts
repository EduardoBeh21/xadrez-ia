import { parentPort } from 'node:worker_threads';
import { analyse, type ScoredMove, type SearchLimits } from './search.ts';

export interface EngineRequest {
  id: number;
  fen: string;
  limits: SearchLimits;
}

export interface EngineResponse {
  id: number;
  moves: ScoredMove[];
}

parentPort?.on('message', ({ id, fen, limits }: EngineRequest) => {
  const response: EngineResponse = { id, moves: analyse(fen, limits) };
  parentPort?.postMessage(response);
});

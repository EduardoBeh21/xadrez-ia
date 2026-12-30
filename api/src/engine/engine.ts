import { Worker } from 'node:worker_threads';
import type { ScoredMove, SearchLimits } from './search.ts';
import type { EngineRequest, EngineResponse } from './worker.ts';

export interface Engine {
  analyse(fen: string, limits: SearchLimits): Promise<ScoredMove[]>;
  close(): Promise<void>;
}

interface PendingRequest {
  resolve(moves: ScoredMove[]): void;
  reject(error: Error): void;
}

/**
 * Roda a busca em outra thread. O cálculo usa a CPU sem pausa; no event loop ele
 * travaria todas as outras partidas, os WebSockets e as probes do Kubernetes.
 */
export class WorkerEngine implements Engine {
  private worker?: Worker;
  private nextId = 1;
  private readonly pending = new Map<number, PendingRequest>();

  analyse(fen: string, limits: SearchLimits): Promise<ScoredMove[]> {
    const worker = (this.worker ??= this.startWorker());
    return new Promise((resolve, reject) => {
      const request: EngineRequest = { id: this.nextId++, fen, limits };
      this.pending.set(request.id, { resolve, reject });
      worker.postMessage(request);
    });
  }

  async close(): Promise<void> {
    await this.worker?.terminate();
  }

  private startWorker(): Worker {
    // Em desenvolvimento o Node executa o .ts direto; na imagem Docker existe só o .js.
    const extension = import.meta.url.endsWith('.ts') ? 'ts' : 'js';
    const worker = new Worker(new URL(`./worker.${extension}`, import.meta.url));

    worker.on('message', ({ id, moves }: EngineResponse) => {
      this.pending.get(id)?.resolve(moves);
      this.pending.delete(id);
    });
    // Um erro na thread também a encerra; o próximo pedido cria outra.
    worker.on('error', (error) => this.discard(worker, error as Error));
    worker.on('exit', () => this.discard(worker, new Error('A thread do motor foi encerrada.')));
    return worker;
  }

  private discard(worker: Worker, reason: Error): void {
    if (this.worker !== worker) return;
    this.worker = undefined;
    for (const request of this.pending.values()) request.reject(reason);
    this.pending.clear();
  }
}

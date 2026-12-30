import { EventEmitter } from 'node:events';
import { Redis } from 'ioredis';
import type { Game } from '../game/game.ts';
import { AI_TURN_TTL_MS, type GameListener, type GameStore } from './game-store.ts';

const GAME_TTL_SECONDS = 7 * 24 * 60 * 60;
const UPDATES_CHANNEL = 'game-updates';

/**
 * Compara a versão, grava e avisa em um passo só. O Redis executa o script inteiro
 * sem intercalar outros comandos, então duas réplicas não gravam por cima uma da outra.
 */
const UPDATE_SCRIPT = `
if redis.call('HGET', KEYS[1], 'version') ~= ARGV[1] then return 0 end
redis.call('HSET', KEYS[1], 'version', ARGV[2], 'data', ARGV[3])
redis.call('EXPIRE', KEYS[1], ARGV[4])
redis.call('PUBLISH', ARGV[5], ARGV[3])
return 1
`;

export class RedisStore implements GameStore {
  readonly client: Redis;
  /** Uma conexão que assina canais não aceita outros comandos, por isso são duas. */
  private readonly subscriber: Redis;
  private readonly subscribed: Promise<unknown>;
  private readonly updates = new EventEmitter().setMaxListeners(0);

  constructor(url: string, onError: (error: Error) => void) {
    // Poucas tentativas: melhor responder erro logo do que deixar o pedido pendurado.
    this.client = new Redis(url, { maxRetriesPerRequest: 2, connectTimeout: 2000 });
    this.subscriber = new Redis(url, { maxRetriesPerRequest: null });
    this.client.on('error', onError);
    this.subscriber.on('error', onError);

    this.subscriber.on('message', (_channel, data) => {
      const game = JSON.parse(data) as Game;
      this.updates.emit(game.id, game);
    });
    // Sem await: se o Redis ainda não subiu, a assinatura é feita quando ele conectar.
    this.subscribed = this.subscriber.subscribe(UPDATES_CHANNEL);
    this.subscribed.catch(onError);
  }

  async create(game: Game): Promise<void> {
    await this.client
      .multi()
      .hset(gameKey(game.id), { version: game.version, data: JSON.stringify(game) })
      .expire(gameKey(game.id), GAME_TTL_SECONDS)
      .exec();
  }

  async get(id: string): Promise<Game | undefined> {
    const data = await this.client.hget(gameKey(id), 'data');
    return data ? (JSON.parse(data) as Game) : undefined;
  }

  async update(game: Game): Promise<boolean> {
    const saved = await this.client.eval(
      UPDATE_SCRIPT,
      1,
      gameKey(game.id),
      game.version - 1,
      game.version,
      JSON.stringify(game),
      GAME_TTL_SECONDS,
      UPDATES_CHANNEL,
    );
    return saved === 1;
  }

  async claimAiTurn(game: Game): Promise<boolean> {
    const key = `ai-turn:${game.id}:${game.version}`;
    return (await this.client.set(key, '1', 'PX', AI_TURN_TTL_MS, 'NX')) === 'OK';
  }

  subscribe(id: string, listener: GameListener): () => void {
    this.updates.on(id, listener);
    return () => this.updates.off(id, listener);
  }

  /** Antes da assinatura, um aviso de outra réplica se perderia: ainda não está pronto. */
  async ping(): Promise<void> {
    await this.client.ping();
    await this.subscribed;
  }

  async close(): Promise<void> {
    this.client.disconnect();
    this.subscriber.disconnect();
  }
}

function gameKey(id: string): string {
  return `game:${id}`;
}

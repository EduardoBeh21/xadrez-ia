import { LlmPlayer } from './ai/llm-player.ts';
import { buildApp } from './app.ts';
import { loadConfig } from './config.ts';
import { WorkerEngine } from './engine/engine.ts';
import { MemoryStore } from './store/memory-store.ts';
import { RedisStore } from './store/redis-store.ts';

const config = loadConfig(process.env);

const redisStore = config.redisUrl
  ? new RedisStore(config.redisUrl, (error) => console.error(`redis: ${error.message}`))
  : undefined;

const app = await buildApp({
  config,
  store: redisStore ?? new MemoryStore(),
  engine: new WorkerEngine(),
  reviewEngine: new WorkerEngine(),
  llm: config.ai && new LlmPlayer(config.ai),
  rateLimitRedis: redisStore?.client,
  logger: { level: config.logLevel },
});

// O Kubernetes e o Docker pedem o encerramento com SIGTERM. app.close() para de aceitar
// conexões, fecha os WebSockets e espera os lances da IA que estão em andamento.
for (const signal of ['SIGTERM', 'SIGINT'] as const) {
  process.once(signal, async () => {
    app.log.info(`${signal} recebido, encerrando`);
    await app.close();
    process.exit(0);
  });
}

await app.listen({ port: config.port, host: config.host });
app.log.info(
  { ai: config.ai?.label ?? 'desligada', store: redisStore ? 'redis' : 'memória' },
  'API pronta',
);

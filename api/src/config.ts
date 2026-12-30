export type AiProvider = 'xai' | 'groq';

export interface AiConfig {
  provider: AiProvider;
  /** Nome mostrado na tela. */
  label: string;
  baseUrl: string;
  model: string;
  /** Vazio = não enviar o parâmetro. */
  reasoningEffort: string;
  apiKey: string;
  timeoutMs: number;
}

export interface Config {
  port: number;
  host: string;
  logLevel: string;
  /** Sem endereço, as partidas ficam na memória do processo. */
  redisUrl?: string;
  /**
   * Redes dos proxies em que a API confia para saber o IP de quem chama (X-Forwarded-For).
   * Aceita CIDRs separados por vírgula ou "uniquelocal" (redes privadas).
   */
  trustedProxies?: string;
  /** Pedidos por minuto, por IP. */
  rateLimit: number;
  /** Sem chave, fica indefinido e o jogo usa só o motor. */
  ai?: AiConfig;
}

/** Endereços e modelos conferidos na documentação oficial em dezembro de 2026. */
const PROVIDERS = {
  xai: {
    label: 'Grok (xAI)',
    baseUrl: 'https://api.grok.com/v1',
    model: 'grok-4.3',
    reasoningEffort: 'none',
  },
  groq: {
    label: 'Groq',
    baseUrl: 'https://api.groq.com/openai/v1',
    model: 'openai/gpt-oss-20b',
    reasoningEffort: 'low',
  },
};

export function loadConfig(env: NodeJS.ProcessEnv): Config {
  return {
    port: readNumber(env, 'PORT', 3000),
    host: env.HOST || '0.0.0.0',
    logLevel: env.LOG_LEVEL || 'info',
    redisUrl: env.REDIS_URL || undefined,
    trustedProxies: env.TRUSTED_PROXIES || undefined,
    rateLimit: readNumber(env, 'RATE_LIMIT', 120),
    ai: loadAiConfig(env),
  };
}

function loadAiConfig(env: NodeJS.ProcessEnv): AiConfig | undefined {
  const provider = env.AI_PROVIDER || 'xai';
  if (provider !== 'xai' && provider !== 'groq') {
    throw new Error('AI_PROVIDER deve ser "xai" ou "groq".');
  }
  if (!env.AI_API_KEY) return undefined;

  const defaults = PROVIDERS[provider];
  return {
    provider,
    label: defaults.label,
    baseUrl: (env.AI_BASE_URL || defaults.baseUrl).replace(/\/+$/, ''),
    model: env.AI_MODEL || defaults.model,
    // Com outro modelo, o valor padrão pode não ser aceito; nesse caso, não envia nada.
    reasoningEffort: env.AI_REASONING_EFFORT || (env.AI_MODEL ? '' : defaults.reasoningEffort),
    apiKey: env.AI_API_KEY,
    timeoutMs: readNumber(env, 'AI_TIMEOUT_MS', 6000),
  };
}

function readNumber(env: NodeJS.ProcessEnv, name: string, fallback: number): number {
  const raw = env[name];
  if (!raw) return fallback;
  const value = Number(raw);
  if (!Number.isInteger(value) || value < 0) {
    throw new Error(`${name} deve ser um número inteiro maior ou igual a zero.`);
  }
  return value;
}

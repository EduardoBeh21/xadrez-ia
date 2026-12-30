import { createServer, type IncomingHttpHeaders, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { LlmPlayer } from '../src/ai/llm-player.ts';
import { loadConfig } from '../src/config.ts';
import { WorkerEngine } from '../src/engine/engine.ts';
import { buildTestApp, newGame, play, waitFor } from './helpers.ts';

interface FakeReply {
  status?: number;
  body?: string;
  delayMs?: number;
}

interface AiRequest {
  model: string;
  store?: boolean;
  reasoning?: { effort: string };
  text: { format: { schema: { properties: { lance: { enum: string[] } } } } };
}

/** Provedor de IA falso, com o mesmo formato da Responses API. */
let server: Server;
let baseUrl: string;
let reply: (request: AiRequest) => FakeReply;
let received: { url?: string; headers: IncomingHttpHeaders; body: AiRequest }[];

const answer = (content: unknown): FakeReply => ({
  body: JSON.stringify({
    output: [
      { type: 'reasoning', summary: [] },
      { type: 'message', content: [{ type: 'output_text', text: JSON.stringify(content) }] },
    ],
  }),
});
const candidatesOf = (request: AiRequest) => request.text.format.schema.properties.lance.enum;

beforeEach(async () => {
  received = [];
  server = createServer(async (request, response) => {
    let raw = '';
    for await (const chunk of request) raw += chunk;
    const body = JSON.parse(raw) as AiRequest;
    received.push({ url: request.url, headers: request.headers, body });
    const { status = 200, body: text = '', delayMs = 0 } = reply(body);
    setTimeout(() => response.writeHead(status).end(text), delayMs);
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`;
});

afterEach(() => {
  server.closeAllConnections();
  server.close();
});

async function playOneMove(env: NodeJS.ProcessEnv = {}) {
  const logs: string[] = [];
  const config = loadConfig({
    AI_API_KEY: 'chave-de-teste',
    AI_BASE_URL: baseUrl,
    AI_TIMEOUT_MS: '200',
    ...env,
  });
  if (!config.ai) throw new Error('A IA deveria estar ligada.');
  const app = await buildTestApp({
    config,
    engine: new WorkerEngine(),
    llm: new LlmPlayer(config.ai),
    logger: { level: 'trace', stream: { write: (line: string) => logs.push(line) } },
  });
  const { id } = await newGame(app);
  await play(app, id, 'e2e4');
  const game = await waitFor(app, id, ({ moves }) => moves.length === 2);
  await app.close();
  return { move: game.moves[1], logs: logs.join('') };
}

describe('IA escolhendo entre os candidatos', () => {
  it('usa o lance e o comentário da IA', async () => {
    reply = (request) => answer({ lance: candidatesOf(request).at(-1), comentario: 'Boa  briga!' });
    const { move } = await playOneMove();
    expect(move).toMatchObject({ author: 'llm', comment: 'Boa briga!' });
    expect(move?.san).toBe(candidatesOf(received[0]!.body).at(-1));
  });

  it('por padrão fala com o Grok, no formato da xAI', async () => {
    reply = (request) => answer({ lance: candidatesOf(request)[0], comentario: 'Ok' });
    await playOneMove();
    expect(received[0]).toMatchObject({
      url: '/v1/responses',
      headers: { authorization: 'Bearer chave-de-teste' },
      body: { model: 'grok-4.3', store: false, reasoning: { effort: 'none' } },
    });
  });

  it('com a Groq não envia o campo que ela não aceita', async () => {
    reply = (request) => answer({ lance: candidatesOf(request)[0], comentario: 'Ok' });
    await playOneMove({ AI_PROVIDER: 'groq' });
    expect(received[0]!.body.model).toBe('openai/gpt-oss-20b');
    expect(received[0]!.body).not.toHaveProperty('store');
  });

  it('corta comentário longo demais', async () => {
    reply = (request) => answer({ lance: candidatesOf(request)[0], comentario: 'x'.repeat(5000) });
    const { move } = await playOneMove();
    expect(move?.comment).toHaveLength(200);
  });
});

describe('queda para o motor', () => {
  const failures: [string, FakeReply][] = [
    ['lance fora da lista', answer({ lance: 'Qxf7#', comentario: 'Mate!' })],
    ['texto que não é JSON', { body: 'olá' }],
    ['JSON em outro formato', { body: '{"output":[]}' }],
    ['resposta nula', { body: 'null' }],
    ['limite de uso (429)', { status: 429 }],
    ['erro do provedor (500)', { status: 500, body: 'chave-de-teste' }],
    ['demora', { delayMs: 1000 }],
  ];

  it.each(failures)('%s: o motor joga e a partida segue', async (_name, failure) => {
    reply = () => failure;
    const { move, logs } = await playOneMove();
    expect(move?.author).toBe('engine');
    expect(move?.comment).toBeUndefined();
    expect(logs).toContain('IA indisponível');
    expect(logs).not.toContain('chave-de-teste');
  });

  it('provedor fora do ar: o motor joga e a partida segue', async () => {
    const { move } = await playOneMove({ AI_BASE_URL: 'http://127.0.0.1:1' });
    expect(move?.author).toBe('engine');
  });
});

describe('configuração', () => {
  it('sem chave, a IA fica desligada', () => {
    expect(loadConfig({}).ai).toBeUndefined();
  });

  it('usa os endereços oficiais por padrão', () => {
    expect(loadConfig({ AI_API_KEY: 'x' }).ai?.baseUrl).toBe('https://api.grok.com/v1');
    expect(loadConfig({ AI_API_KEY: 'x', AI_PROVIDER: 'groq' }).ai?.baseUrl).toBe(
      'https://api.groq.com/openai/v1',
    );
  });

  it('recusa valores inválidos já na partida do servidor', () => {
    expect(() => loadConfig({ AI_PROVIDER: 'outro' })).toThrow('AI_PROVIDER');
    expect(() => loadConfig({ PORT: 'abc' })).toThrow('PORT');
  });
});

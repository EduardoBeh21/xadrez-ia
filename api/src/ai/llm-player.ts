import type { AiConfig } from '../config.ts';

export interface Candidate {
  san: string;
  score: number;
}

export interface Position {
  fen: string;
  history: string[];
  levelName: string;
  candidates: Candidate[];
}

export interface Choice {
  san: string;
  comment: string;
}

/** Quem escolhe entre os lances candidatos. Os testes usam uma versão falsa. */
export interface MoveChooser {
  choose(position: Position): Promise<Choice>;
}

const MAX_COMMENT_LENGTH = 200;

const INSTRUCTIONS = `Você joga uma partida de xadrez contra uma pessoa.
Escolha UM dos lances candidatos, que já foram conferidos por um motor. Nunca proponha outro lance.
"vantagem" é a nota do motor em peões, do seu ponto de vista. Jogue de acordo com o nível pedido.
Em "comentario", explique a ideia do seu lance em uma frase curta, em português do Brasil, falando com a pessoa.
Comente só o que dá para ver na posição e não cite a nota do motor.`;

/**
 * Cliente da Responses API, que tem o mesmo formato na xAI e na Groq.
 * Qualquer problema (rede, limite, demora, resposta fora do combinado) vira exceção,
 * e quem chama usa o lance do motor no lugar.
 */
export class LlmPlayer implements MoveChooser {
  private readonly config: AiConfig;

  constructor(config: AiConfig) {
    this.config = config;
  }

  async choose(position: Position): Promise<Choice> {
    const response = await fetch(`${this.config.baseUrl}/responses`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${this.config.apiKey}`,
      },
      body: JSON.stringify(this.buildRequest(position)),
      signal: AbortSignal.timeout(this.config.timeoutMs),
    });

    if (!response.ok) {
      // Só o código: o corpo do erro vem de fora e não deve ir para o log.
      await response.body?.cancel();
      throw new Error(`O provedor de IA respondeu ${response.status}.`);
    }
    return parseChoice(await response.json(), position.candidates);
  }

  private buildRequest(position: Position) {
    const { model, reasoningEffort, provider } = this.config;
    return {
      model,
      input: [
        { role: 'system', content: INSTRUCTIONS },
        {
          role: 'user',
          content: JSON.stringify({
            nivel: position.levelName,
            posicao_fen: position.fen,
            ultimos_lances: position.history.slice(-10),
            candidatos: position.candidates.map(({ san, score }) => ({
              lance: san,
              vantagem: score / 100,
            })),
          }),
        },
      ],
      text: {
        format: {
          type: 'json_schema',
          name: 'lance',
          strict: true,
          schema: {
            type: 'object',
            properties: {
              lance: { type: 'string', enum: position.candidates.map(({ san }) => san) },
              comentario: { type: 'string' },
            },
            required: ['lance', 'comentario'],
            additionalProperties: false,
          },
        },
      },
      max_output_tokens: 1000,
      ...(reasoningEffort && { reasoning: { effort: reasoningEffort } }),
      // A xAI guarda as respostas por padrão; a Groq não aceita este campo.
      ...(provider === 'xai' && { store: false }),
    };
  }
}

/** Mesmo pedindo um formato fixo, a resposta é tratada como dado não confiável. */
function parseChoice(body: unknown, candidates: Candidate[]): Choice {
  const answer = JSON.parse(readOutputText(body)) as { lance?: unknown; comentario?: unknown };

  const chosen = candidates.find(({ san }) => san === answer.lance);
  if (!chosen) throw new Error('A IA escolheu um lance fora da lista.');

  const comment = typeof answer.comentario === 'string' ? answer.comentario : '';
  return {
    san: chosen.san,
    comment: comment.replace(/\s+/g, ' ').trim().slice(0, MAX_COMMENT_LENGTH),
  };
}

interface ResponseBody {
  output?: { type?: string; content?: { type?: string; text?: string }[] }[];
}

function readOutputText(body: unknown): string {
  const output = (body as ResponseBody | null)?.output ?? [];
  const message = output.find((item) => item.type === 'message');
  const text = message?.content?.find((part) => part.type === 'output_text')?.text;
  if (!text) throw new Error('A resposta da IA veio sem texto.');
  return text;
}

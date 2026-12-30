export type Color = 'w' | 'b';

export interface Move {
  from: string;
  to: string;
  promotion?: string;
}

export interface PlayedMove {
  san: string;
  from: string;
  to: string;
  author: 'player' | 'llm' | 'engine';
  comment?: string;
}

/** Estado da partida, calculado sempre pelo servidor. */
export interface Game {
  id: string;
  version: number;
  level: string;
  playerColor: Color;
  status:
    | 'playing'
    | 'checkmate'
    | 'stalemate'
    | 'threefold'
    | 'insufficient'
    | 'fifty-moves'
    | 'resigned';
  winner: Color | null;
  moves: PlayedMove[];
  fen: string;
  turn: Color;
  inCheck: boolean;
  legalMoves: Move[];
}

export interface AppConfig {
  /** null quando o servidor não tem chave de IA. */
  ai: { name: string; model: string } | null;
  levels: { id: string; name: string; description: string }[];
}

export const getConfig = () => request<AppConfig>('/api/config');

export const createGame = (color: Color, level: string) =>
  request<Game>('/api/games', { color, level });

export const sendMove = (id: string, move: Move) => request<Game>(`/api/games/${id}/moves`, move);

export const resignGame = (id: string) => request<Game>(`/api/games/${id}/resign`, {});

export function gameSocketUrl(id: string): string {
  const protocol = location.protocol === 'https:' ? 'wss' : 'ws';
  return `${protocol}://${location.host}/ws/games/${id}`;
}

async function request<T>(url: string, body?: unknown): Promise<T> {
  let response: Response;
  try {
    response = await fetch(url, body === undefined ? undefined : {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
  } catch {
    throw new Error('Sem conexão com o servidor. Tente de novo.');
  }
  const data = await response.json().catch(() => null);
  if (!response.ok) throw new Error(data?.message ?? 'O servidor não respondeu como esperado.');
  return data as T;
}

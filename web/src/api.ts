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
export type Game = AiGame | OnlineGame;

export interface AiGame extends GameState {
  mode: 'ai';
  level: string;
  playerColor: Color;
}

export interface OnlineGame extends GameState {
  mode: 'online';
  minutes: number;
  /** Criada por "Adversário online", sem convite. */
  quick: boolean;
  /** Milissegundos que restavam a cada lado quando o servidor respondeu. */
  clock: Record<Color, number>;
}

interface GameState {
  id: string;
  version: number;
  status:
    | 'waiting'
    | 'playing'
    | 'checkmate'
    | 'stalemate'
    | 'threefold'
    | 'insufficient'
    | 'fifty-moves'
    | 'resigned'
    | 'timeout'
    | 'cancelled';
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
  /** Tempos oferecidos nas partidas online. */
  minutes: number[];
}

/** Lugar em uma partida online. A chave prova quem joga com cada cor. */
export interface Seat {
  game: Game;
  color: Color;
  token: string;
}

/** Rating estimado de cada lado. Nulo quando a pessoa fez poucos lances. */
export type Ratings = Record<Color, number | null>;

export type MoveGrade = 'brilliant' | 'best' | 'good' | 'bad' | 'mistake' | 'blunder' | 'missed';

export interface MoveReview {
  ply: number;
  grade: MoveGrade;
  reason: string;
  /** Em peões. Positiva é boa para as brancas. */
  evaluation: string;
  fen: string;
  better: { from: string; to: string } | null;
}

export const getConfig = () => request<AppConfig>('/api/config');

export const createGame = (color: Color, level: string) =>
  request<Game>('/api/games', { color, level });

export const getGame = (id: string) => request<Game>(`/api/games/${id}`);

export const sendMove = (id: string, move: Move, token?: string) =>
  request<Game>(`/api/games/${id}/moves`, move, token);

export const resignGame = (id: string, token?: string) =>
  request<Game>(`/api/games/${id}/resign`, {}, token);

export const createInvite = (color: Color, minutes: number) =>
  request<Seat>('/api/online/invite', { color, minutes });

export const findOpponent = (minutes: number) => request<Seat>('/api/online/match', { minutes });

export const joinGame = (id: string) => request<Seat>(`/api/games/${id}/join`, {});

export const claimTimeout = (id: string) => request<Game>(`/api/games/${id}/timeout`, {});

export const getRatings = (id: string) => request<Ratings>(`/api/games/${id}/ratings`);

export const getReview = (id: string, from: number) =>
  request<{ total: number; moves: MoveReview[] }>(`/api/games/${id}/review?from=${from}`);

export function gameSocketUrl(id: string): string {
  const protocol = location.protocol === 'https:' ? 'wss' : 'ws';
  return `${protocol}://${location.host}/ws/games/${id}`;
}

async function request<T>(url: string, body?: unknown, token?: string): Promise<T> {
  let response: Response;
  try {
    response = await fetch(
      url,
      body === undefined
        ? undefined
        : {
            method: 'POST',
            headers: {
              'content-type': 'application/json',
              ...(token && { authorization: `Bearer ${token}` }),
            },
            body: JSON.stringify(body),
          },
    );
  } catch {
    throw new Error('Sem conexão com o servidor. Tente de novo.');
  }
  const data = await response.json().catch(() => null);
  if (!response.ok) throw new Error(data?.message ?? 'O servidor não respondeu como esperado.');
  return data as T;
}

import { useEffect, useState } from 'react';
import { createGame, gameSocketUrl, resignGame, sendMove, type Color, type Game, type Move } from './api';

const STORAGE_KEY = 'xadrez-partida';
const CLOSE_NOT_FOUND = 4404;
const MAX_RETRY_DELAY_MS = 10_000;

/** Partida atual: abre, recupera depois de recarregar a página e mantém em dia. */
export function useGame() {
  const [gameId, setGameId] = useState(() => localStorage.getItem(STORAGE_KEY));
  const [game, setGame] = useState<Game | null>(null);
  const [online, setOnline] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!gameId) return;
    let socket: WebSocket;
    let retryTimer: number;
    let attempts = 0;
    let stopped = false;

    function connect() {
      socket = new WebSocket(gameSocketUrl(gameId!));
      socket.onopen = () => {
        attempts = 0;
        setOnline(true);
      };
      socket.onmessage = ({ data }) => receive(JSON.parse(data) as Game);
      socket.onclose = ({ code }) => {
        if (stopped) return;
        if (code === CLOSE_NOT_FOUND) {
          forget();
          setError('A partida anterior expirou. Comece uma nova.');
          return;
        }
        // Espera cada vez mais entre as tentativas, para não sobrecarregar um servidor que volta.
        setOnline(false);
        retryTimer = window.setTimeout(connect, Math.min(1000 * 2 ** attempts, MAX_RETRY_DELAY_MS));
        attempts++;
      };
    }

    connect();
    return () => {
      stopped = true;
      window.clearTimeout(retryTimer);
      socket.close();
    };
  }, [gameId]);

  /** A resposta HTTP e o WebSocket trazem o mesmo estado; vale sempre a versão mais nova. */
  function receive(next: Game) {
    setGame((current) =>
      current?.id === next.id && current.version >= next.version ? current : next,
    );
  }

  function forget() {
    localStorage.removeItem(STORAGE_KEY);
    setGameId(null);
    setGame(null);
  }

  async function run(action: () => Promise<Game>): Promise<boolean> {
    setError('');
    try {
      const next = await action();
      receive(next);
      localStorage.setItem(STORAGE_KEY, next.id);
      setGameId(next.id);
      return true;
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Algo deu errado.');
      return false;
    }
  }

  return {
    game,
    loading: gameId !== null && game === null,
    online,
    error,
    start: (color: Color, level: string) => run(() => createGame(color, level)),
    move: (move: Move) => run(() => sendMove(game!.id, move)),
    resign: () => run(() => resignGame(game!.id)),
  };
}

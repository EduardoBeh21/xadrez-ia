import { useEffect, useState } from 'react';
import {
  claimTimeout,
  createGame,
  createInvite,
  findOpponent,
  gameSocketUrl,
  joinGame,
  resignGame,
  sendMove,
  type Color,
  type Game,
  type Move,
  type Seat,
} from './api';
import { loadSession, saveSession, type Session } from './session';

const CLOSE_NOT_FOUND = 4404;
const MAX_RETRY_DELAY_MS = 10_000;

/** Partida atual: abre, recupera depois de recarregar a página e mantém em dia. */
export function useGame() {
  const [session, setSession] = useState(loadSession);
  const [game, setGame] = useState<Game | null>(null);
  const [connected, setConnected] = useState(true);
  const [error, setError] = useState('');
  const gameId = session?.id;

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
        setConnected(true);
      };
      socket.onmessage = ({ data }) => receive(JSON.parse(data) as Game);
      socket.onclose = ({ code }) => {
        if (stopped) return;
        if (code === CLOSE_NOT_FOUND) {
          saveSession(null);
          setSession(null);
          setGame(null);
          setError('A partida anterior expirou. Comece uma nova.');
          return;
        }
        // Espera cada vez mais entre as tentativas, para não sobrecarregar um servidor que volta.
        setConnected(false);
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

  /**
   * A resposta HTTP e o WebSocket trazem o mesmo estado; vale sempre a versão mais nova.
   * Com a mesma versão, a última resposta tem o relógio mais certo.
   */
  function receive(next: Game) {
    setGame((current) =>
      current?.id === next.id && current.version > next.version ? current : next,
    );
  }

  /** Executa uma ação e devolve se deu certo. O erro aparece na tela. */
  async function run(action: () => Promise<void>): Promise<boolean> {
    setError('');
    try {
      await action();
      return true;
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Algo deu errado.');
      return false;
    }
  }

  function enter(next: Game, seat: Omit<Session, 'id'> = {}) {
    const nextSession = { id: next.id, ...seat };
    saveSession(nextSession);
    setSession(nextSession);
    setGame(next);
  }

  const takeSeat = (request: Promise<Seat>) =>
    run(async () => {
      const { game, color, token } = await request;
      enter(game, { color, token });
    });

  return {
    game,
    /** Cor de quem está nesta tela. */
    color: (game?.mode === 'ai' ? game.playerColor : session?.color) ?? 'w',
    loading: session !== null && game === null,
    connected,
    error,
    startAi: (color: Color, level: string) =>
      run(async () => enter(await createGame(color, level))),
    invite: (color: Color, minutes: number) => takeSeat(createInvite(color, minutes)),
    match: (minutes: number) => takeSeat(findOpponent(minutes)),
    join: (id: string) => takeSeat(joinGame(id)),
    move: (move: Move) => run(async () => receive(await sendMove(game!.id, move, session?.token))),
    leave: () => run(async () => receive(await resignGame(game!.id, session?.token))),
    timeUp: () => run(async () => receive(await claimTimeout(game!.id))),
  };
}

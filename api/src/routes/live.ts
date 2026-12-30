import type { FastifyInstance } from 'fastify';
import type { GameService } from '../game/game-service.ts';
import { GameError, type Game } from '../game/game.ts';
import { toView } from '../game/view.ts';
import { gameParams } from './games.ts';

const HEARTBEAT_MS = 20_000;
const CLOSE_NOT_FOUND = 4404;
const CLOSE_ERROR = 1011;

/**
 * Canal que só envia: a tela manda lances por HTTP e recebe aqui o estado da partida.
 * Assim quem recebe o lance e quem está com o WebSocket podem ser réplicas diferentes.
 */
export async function liveRoutes(app: FastifyInstance, { service }: { service: GameService }) {
  app.get<{ Params: { id: string } }>(
    '/ws/games/:id',
    { websocket: true, schema: { params: gameParams } },
    (socket, request) => {
      const { id } = request.params;
      const send = (game: Game) => socket.send(JSON.stringify(toView(game)));

      const sendCurrent = async () => {
        try {
          const game = await service.get(id);
          send(game);
          // Retoma a vez da IA se a réplica que estava pensando caiu.
          service.startAiTurn(game);
          await service.keepWaiting(game);
        } catch (error) {
          if (error instanceof GameError) socket.close(CLOSE_NOT_FOUND);
          else socket.close(CLOSE_ERROR);
        }
      };

      let alive = true;
      socket.on('pong', () => (alive = true));
      const heartbeat = setInterval(() => {
        if (!alive) return socket.terminate();
        alive = false;
        socket.ping();
        void sendCurrent();
      }, HEARTBEAT_MS);

      // Assina antes de ler: um lance feito entre os dois passos não se perde.
      const unsubscribe = service.subscribe(id, send);
      socket.on('close', () => {
        clearInterval(heartbeat);
        unsubscribe();
      });
      socket.on('error', (error) => request.log.warn(error, 'erro no websocket'));

      void sendCurrent();
    },
  );
}

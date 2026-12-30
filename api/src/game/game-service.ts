import type { Color } from 'chess.js';
import type { FastifyBaseLogger } from 'fastify';
import type { MoveChooser } from '../ai/llm-player.ts';
import type { Engine } from '../engine/engine.ts';
import { getLevel, type LevelId } from '../levels.ts';
import type { GameListener, GameStore } from '../store/game-store.ts';
import { selectCandidates } from './candidates.ts';
import {
  applyMove,
  createGame,
  GameError,
  isAiTurn,
  replay,
  resign,
  type AiGame,
  type Game,
  type MoveInput,
  type OnlineGame,
} from './game.ts';
import {
  colorOf,
  createOnlineGame,
  expire,
  joinGame,
  leaveOnline,
  playOnline,
  type Seat,
} from './online.ts';

const PAIRING_ATTEMPTS = 5;

export interface GameServiceDeps {
  store: GameStore;
  engine: Engine;
  /** Indefinido quando não há chave de IA. */
  llm?: MoveChooser;
  log: FastifyBaseLogger;
}

export class GameService {
  private readonly deps: GameServiceDeps;
  /** Lances da IA em andamento; o encerramento espera por eles. */
  private readonly thinking = new Set<Promise<void>>();

  constructor(deps: GameServiceDeps) {
    this.deps = deps;
  }

  async create(playerColor: Color, level: LevelId): Promise<Game> {
    const game = createGame(playerColor, level);
    await this.deps.store.create(game);
    this.startAiTurn(game);
    return game;
  }

  async get(id: string): Promise<Game> {
    const game = await this.deps.store.get(id);
    if (!game) throw new GameError(404, 'Partida não encontrada.');
    return game;
  }

  /** Cria a partida e devolve o lugar de quem convidou. O outro entra pelo link. */
  async invite(color: Color, minutes: number): Promise<Seat> {
    const seat = createOnlineGame(color, minutes, false);
    await this.deps.store.create(seat.game);
    return seat;
  }

  /** Entra na partida de quem já espera ou passa a esperar. */
  async quickMatch(minutes: number): Promise<Seat> {
    const seat = createOnlineGame(randomColor(), minutes, true);
    await this.deps.store.create(seat.game);
    for (let attempt = 0; attempt < PAIRING_ATTEMPTS; attempt++) {
      const waitingId = await this.deps.store.pairOrWait(queueOf(seat.game), seat.game.id);
      if (!waitingId) return seat;
      try {
        return await this.join(waitingId);
      } catch (error) {
        // Quem esperava cancelou nesse instante: tenta o próximo da fila.
        if (!(error instanceof GameError)) throw error;
      }
    }
    throw new GameError(503, 'Não foi possível achar um adversário agora. Tente de novo.');
  }

  async join(id: string): Promise<Seat> {
    const seat = joinGame(await this.getOnline(id), Date.now());
    if (!(await this.deps.store.update(seat.game))) {
      throw new GameError(409, 'Esta partida já tem dois jogadores.');
    }
    return seat;
  }

  /** Quem percebe que o tempo acabou é a tela; quem confere é o servidor. */
  async claimTimeout(id: string): Promise<Game> {
    const game = await this.getOnline(id);
    const expired = expire(game, Date.now());
    if (!expired) return game;
    await this.save(expired);
    return expired;
  }

  /** Chamado enquanto a tela de quem espera continua conectada. */
  async keepWaiting(game: Game): Promise<void> {
    if (game.mode !== 'online' || !game.quick || game.status !== 'waiting') return;
    await this.deps.store.keepWaiting(queueOf(game), game.id);
  }

  async move(id: string, input: MoveInput, token?: string): Promise<Game> {
    const game = await this.get(id);
    if (game.mode === 'online') {
      const played = playOnline(game, colorOf(game, token), input, Date.now());
      await this.save(played);
      return played;
    }
    if (isAiTurn(game)) throw new GameError(409, 'Espere o adversário jogar.');
    const next = applyMove(game, input, 'player');
    await this.save(next);
    this.startAiTurn(next);
    return next;
  }

  async resign(id: string, token?: string): Promise<Game> {
    const game = await this.get(id);
    const next =
      game.mode === 'online'
        ? leaveOnline(game, colorOf(game, token), Date.now())
        : resign(game, game.playerColor);
    await this.save(next);
    return next;
  }

  subscribe(id: string, listener: GameListener): () => void {
    return this.deps.store.subscribe(id, listener);
  }

  /**
   * Dispara o lance da IA sem segurar a resposta HTTP. É seguro chamar de novo para a
   * mesma partida: a reserva garante um só cálculo. É assim que outra réplica retoma
   * a vez se a que estava pensando cair.
   */
  startAiTurn(game: Game): void {
    if (!isAiTurn(game)) return;
    const turn = this.playAiTurn(game)
      .catch((error: unknown) => {
        this.deps.log.error({ gameId: game.id, err: error }, 'falha no lance da IA');
      })
      .finally(() => this.thinking.delete(turn));
    this.thinking.add(turn);
  }

  async waitForAiTurns(): Promise<void> {
    await Promise.all(this.thinking);
  }

  private async getOnline(id: string): Promise<OnlineGame> {
    const game = await this.get(id);
    if (game.mode !== 'online') throw new GameError(409, 'Esta partida é contra a IA.');
    return game;
  }

  private async save(game: Game): Promise<void> {
    const saved = await this.deps.store.update(game);
    if (!saved) throw new GameError(409, 'A partida mudou enquanto você jogava. Tente de novo.');
  }

  private async playAiTurn(game: AiGame): Promise<void> {
    const { store, engine, log } = this.deps;
    if (!(await store.claimAiTurn(game))) return;

    const level = getLevel(game.level);
    const chess = replay(game);
    const scored = await engine.analyse(chess.fen(), level);
    const candidates = selectCandidates(chess, scored, level);

    const choice = await this.askLlm(game, chess.fen(), candidates);
    const chosen =
      candidates.find(({ san }) => san === choice?.san) ??
      candidates[Math.floor(Math.random() * candidates.length)];
    if (!chosen) throw new Error('O motor não devolveu nenhum lance.');

    const next = applyMove(game, chosen.move, choice ? 'llm' : 'engine', choice?.comment);
    // Se a pessoa desistiu enquanto a IA pensava, a versão mudou e o lance é descartado.
    if (!(await store.update(next))) log.info({ gameId: game.id }, 'lance da IA descartado');
  }

  private async askLlm(game: AiGame, fen: string, candidates: { san: string; score: number }[]) {
    const { llm, log } = this.deps;
    // Com um lance só não há o que escolher, mas a IA ainda faz o comentário.
    if (!llm || candidates.length === 0) return undefined;
    try {
      return await llm.choose({
        fen,
        history: game.moves.map(({ san }) => san),
        levelName: getLevel(game.level).name,
        candidates,
      });
    } catch (error) {
      const reason = error instanceof Error ? error.message : 'erro desconhecido';
      log.warn({ gameId: game.id, reason }, 'IA indisponível; o motor joga no lugar');
      return undefined;
    }
  }
}

/** Cada tempo de jogo tem a sua fila. */
function queueOf(game: OnlineGame): string {
  return String(game.minutes);
}

function randomColor(): Color {
  return Math.random() < 0.5 ? 'w' : 'b';
}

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
  type Game,
  type MoveInput,
} from './game.ts';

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

  async create(playerColor: 'w' | 'b', level: LevelId): Promise<Game> {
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

  async move(id: string, input: MoveInput): Promise<Game> {
    const game = await this.get(id);
    if (isAiTurn(game)) throw new GameError(409, 'Espere o adversário jogar.');
    const next = applyMove(game, input, 'player');
    await this.save(next);
    this.startAiTurn(next);
    return next;
  }

  async resign(id: string): Promise<Game> {
    const next = resign(await this.get(id));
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

  private async save(game: Game): Promise<void> {
    const saved = await this.deps.store.update(game);
    if (!saved) throw new GameError(409, 'A partida mudou enquanto você jogava. Tente de novo.');
  }

  private async playAiTurn(game: Game): Promise<void> {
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

  private async askLlm(game: Game, fen: string, candidates: { san: string; score: number }[]) {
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

import type { AiGame, AppConfig, PlayedMove } from '../api';

interface OpponentProps {
  game: AiGame;
  config: AppConfig;
}

/** Quem está do outro lado e o que disse sobre o último lance. */
export function Opponent({ game, config }: OpponentProps) {
  const level = config.levels.find(({ id }) => id === game.level)?.name;
  const lastMove = game.moves.findLast(({ author }) => author !== 'player');

  return (
    <section className="opponent" aria-label="Adversário">
      <h2>
        {config.ai?.name ?? 'Motor do projeto'} <span>{level}</span>
      </h2>
      <p className="comment" aria-live="polite">
        {readComment(lastMove, config)}
      </p>
    </section>
  );
}

function readComment(move: PlayedMove | undefined, { ai }: AppConfig) {
  if (!move) return ai ? 'Boa partida! Vou comentar cada lance meu.' : 'Boa partida!';
  if (move.comment) return `${move.san}: ${move.comment}`;
  if (move.author === 'engine' && ai) {
    return `${move.san}: a IA não respondeu, então este lance foi escolhido pelo motor.`;
  }
  return `Joguei ${move.san}.`;
}

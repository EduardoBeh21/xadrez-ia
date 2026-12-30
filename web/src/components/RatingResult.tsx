import type { Color, Ratings } from '../api';

interface RatingResultProps {
  color: Color;
  ratings: Ratings | null;
  progress: { done: number; total: number };
  error: string;
  onRetry(): void;
}

/** Estimativa de rating dos dois jogadores, pela qualidade dos lances desta partida. */
export function RatingResult({ color, ratings, progress, error, onRetry }: RatingResultProps) {
  const opponent = color === 'w' ? 'b' : 'w';
  return (
    <section className="rating" aria-label="Rating estimado" aria-live="polite">
      <h2>Rating estimado nesta partida</h2>
      {ratings && (
        <>
          <dl>
            <div>
              <dt>Você</dt>
              <dd>{formatRating(ratings[color])}</dd>
            </div>
            <div>
              <dt>Adversário</dt>
              <dd>{formatRating(ratings[opponent])}</dd>
            </div>
          </dl>
          <p className="detail">
            É uma aproximação. Com uma partida só, a estimativa costuma errar uns 350 pontos para
            mais ou para menos.
          </p>
        </>
      )}
      {!ratings && !error && (
        <p className="detail">
          Analisando os lances: {progress.done} de {progress.total}.
        </p>
      )}
      {!ratings && error && (
        <>
          <p role="alert">{error}</p>
          <button type="button" onClick={onRetry}>
            Tentar de novo
          </button>
        </>
      )}
    </section>
  );
}

function formatRating(rating: number | null): string {
  return rating === null ? 'Poucos lances' : `cerca de ${rating}`;
}

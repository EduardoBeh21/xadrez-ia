import { useEffect, useRef } from 'react';
import type { Color, Game, MoveReview } from '../api';
import { countGrades, GRADE_ORDER, GRADES } from '../grades';

interface ReviewPanelProps {
  game: Game;
  color: Color;
  reviews: ReadonlyMap<number, MoveReview>;
  error: string;
  onRetry(): void;
  ply: number;
  onSelect(ply: number): void;
  onClose(): void;
}

export function ReviewPanel(props: ReviewPanelProps) {
  const { game, color, reviews, error, onRetry, ply, onSelect, onClose } = props;
  const list = useRef<HTMLOListElement>(null);
  const last = game.moves.length - 1;
  const current = reviews.get(ply);

  // Rola só a lista, sem mexer na página.
  useEffect(() => {
    const item = list.current?.children[ply] as HTMLElement | undefined;
    if (!item || !list.current) return;
    const { offsetTop, offsetHeight } = item;
    const { scrollTop, clientHeight } = list.current;
    if (offsetTop < scrollTop) list.current.scrollTop = offsetTop;
    if (offsetTop + offsetHeight > scrollTop + clientHeight) {
      list.current.scrollTop = offsetTop + offsetHeight - clientHeight;
    }
  }, [ply]);

  return (
    <section className="review" aria-label="Análise da partida">
      <div className="review-move" aria-live="polite">
        <h2>
          {moveNumber(ply)} {game.moves[ply]?.san}
          {current && (
            <span className={`grade ${current.grade}`}>
              <b aria-hidden="true">{GRADES[current.grade].symbol}</b> {GRADES[current.grade].name}
            </span>
          )}
        </h2>
        <p>{current ? current.reason : error ? 'Lance sem análise.' : 'Analisando este lance…'}</p>
        {current && (
          <p className="detail">
            Avaliação para as brancas: {current.evaluation}.
            {current.better && ' O contorno azul no tabuleiro mostra o lance sugerido.'}
          </p>
        )}
      </div>

      <div className="review-steps">
        <button type="button" disabled={ply === 0} onClick={() => onSelect(ply - 1)}>
          Anterior
        </button>
        <button type="button" disabled={ply === last} onClick={() => onSelect(ply + 1)}>
          Próximo
        </button>
      </div>

      {error && (
        <div role="alert" className="error">
          <p>{error}</p>
          <button type="button" onClick={onRetry}>
            Tentar de novo
          </button>
        </div>
      )}
      {!error && reviews.size <= last && (
        <p className="detail" role="status">
          {reviews.size} de {last + 1} lances analisados
        </p>
      )}

      <ol className="review-list" ref={list}>
        {game.moves.map(({ san }, index) => {
          const review = reviews.get(index);
          return (
            <li key={index}>
              <button
                type="button"
                aria-current={index === ply ? 'true' : undefined}
                onClick={() => onSelect(index)}
              >
                <span className="number">{moveNumber(index)}</span>
                <span>{san}</span>
                {review && (
                  <span className={`grade ${review.grade}`}>
                    <b aria-hidden="true">{GRADES[review.grade].symbol}</b>{' '}
                    {GRADES[review.grade].name}
                  </span>
                )}
              </button>
            </li>
          );
        })}
      </ol>

      <Summary reviews={reviews} color={color} />
      <button type="button" onClick={onClose}>
        Fechar análise
      </button>
    </section>
  );
}

function Summary({ reviews, color }: { reviews: ReadonlyMap<number, MoveReview>; color: Color }) {
  const counts = countGrades(reviews.values());
  const opponent = color === 'w' ? 'b' : 'w';
  return (
    <table className="summary">
      <thead>
        <tr>
          <th scope="col">Lances</th>
          <th scope="col">Você</th>
          <th scope="col">Adversário</th>
        </tr>
      </thead>
      <tbody>
        {GRADE_ORDER.map((grade) => (
          <tr key={grade}>
            <th scope="row">
              <span className={`grade ${grade}`}>
                <b aria-hidden="true">{GRADES[grade].symbol}</b> {GRADES[grade].name}
              </span>
            </th>
            <td>{counts[color][grade]}</td>
            <td>{counts[opponent][grade]}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** 0 é "1." (brancas) e 1 é "1…" (pretas). */
function moveNumber(ply: number): string {
  return `${Math.floor(ply / 2) + 1}${ply % 2 === 0 ? '.' : '…'}`;
}

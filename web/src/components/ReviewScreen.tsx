import { useState } from 'react';
import type { Color, Game } from '../api';
import type { useReview } from '../useReview';
import { Board } from './Board';
import { ReviewPanel } from './ReviewPanel';

interface ReviewScreenProps {
  game: Game;
  color: Color;
  review: ReturnType<typeof useReview>;
  onClose(): void;
}

const NO_MOVES: never[] = [];

/** Percorre a partida terminada, com a nota e a explicação de cada lance. */
export function ReviewScreen({ game, color, review, onClose }: ReviewScreenProps) {
  const { reviews, error, retry } = review;
  const [ply, setPly] = useState(0);
  // Enquanto o lance pedido não chega, o tabuleiro fica no último que chegou.
  const [shown, setShown] = useState(0);
  const visible = reviews.has(ply) ? ply : shown;
  const current = reviews.get(visible);

  return (
    <main>
      <div className="board-area">
        <Board
          fen={current?.fen ?? game.fen}
          orientation={color}
          turn={visible % 2 === 0 ? 'b' : 'w'}
          inCheck={/[+#]$/.test(game.moves[visible]?.san ?? '')}
          legalMoves={NO_MOVES}
          lastMove={current && game.moves[visible]}
          grade={current?.grade}
          better={current?.better}
          onMove={() => undefined}
        />
      </div>
      <div className="panel">
        <ReviewPanel
          game={game}
          color={color}
          reviews={reviews}
          error={error}
          onRetry={retry}
          ply={ply}
          onSelect={(next) => {
            setShown(visible);
            setPly(next);
          }}
          onClose={onClose}
        />
      </div>
    </main>
  );
}

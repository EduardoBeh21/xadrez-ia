import { useState } from 'react';
import type { Color, Game } from '../api';
import { useReview } from '../useReview';
import { Board } from './Board';
import { ReviewPanel } from './ReviewPanel';

interface ReviewScreenProps {
  game: Game;
  color: Color;
  onClose(): void;
}

const NO_MOVES: never[] = [];

/** Percorre a partida terminada, com a nota e a explicação de cada lance. */
export function ReviewScreen({ game, color, onClose }: ReviewScreenProps) {
  const { reviews, error, retry } = useReview(game.id, game.moves.length);
  const [ply, setPly] = useState(0);
  // Enquanto o lance pedido não chega, o tabuleiro fica no último que chegou.
  const [shown, setShown] = useState(0);
  const visible = reviews.has(ply) ? ply : shown;
  const review = reviews.get(visible);

  return (
    <main>
      <div className="board-area">
        <Board
          fen={review?.fen ?? game.fen}
          orientation={color}
          turn={visible % 2 === 0 ? 'b' : 'w'}
          inCheck={/[+#]$/.test(game.moves[visible]?.san ?? '')}
          legalMoves={NO_MOVES}
          lastMove={review && game.moves[visible]}
          grade={review?.grade}
          better={review?.better}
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

import { useRef, useState, type KeyboardEvent } from 'react';
import type { Color, Move, MoveGrade } from '../api';
import { isDarkSquare, nextSquare, pieceImage, pieceName, readPieces, squaresFor } from '../board';
import { GRADES } from '../grades';
import { PromotionDialog } from './PromotionDialog';

interface BoardProps {
  fen: string;
  orientation: Color;
  turn: Color;
  inCheck: boolean;
  legalMoves: Move[];
  lastMove?: { from: string; to: string };
  /** Na análise: nota do lance mostrado e o lance que o motor preferia. */
  grade?: MoveGrade;
  better?: { from: string; to: string } | null;
  onMove(move: Move): void;
}

/** Toque, mouse e teclado usam o mesmo caminho: escolher a peça e depois a casa. */
export function Board(props: BoardProps) {
  const { fen, orientation, turn, inCheck, legalMoves, lastMove, grade, better, onMove } = props;
  const [selected, setSelected] = useState<string | null>(null);
  const [focused, setFocused] = useState(orientation === 'w' ? 'e2' : 'e7');
  const [promotion, setPromotion] = useState<Move | null>(null);
  const boardRef = useRef<HTMLDivElement>(null);

  const pieces = readPieces(fen);
  const squares = squaresFor(orientation);
  const targets = new Set(legalMoves.filter(({ from }) => from === selected).map(({ to }) => to));

  function choose(square: string) {
    setFocused(square);
    if (selected && targets.has(square)) {
      const move = { from: selected, to: square };
      const needsPromotion = legalMoves.some(
        ({ from, to, promotion }) => from === move.from && to === move.to && promotion,
      );
      setSelected(null);
      if (needsPromotion) setPromotion(move);
      else onMove(move);
      return;
    }
    const canMove = legalMoves.some(({ from }) => from === square);
    setSelected(canMove && square !== selected ? square : null);
  }

  function handleKey(event: KeyboardEvent) {
    if (event.key === 'Escape') setSelected(null);
    if (!event.key.startsWith('Arrow')) return;
    event.preventDefault();
    const next = nextSquare(focused, event.key, orientation);
    setFocused(next);
    boardRef.current?.querySelector<HTMLElement>(`[data-square="${next}"]`)?.focus();
  }

  return (
    <>
      <div
        className="board"
        role="grid"
        aria-label="Tabuleiro"
        ref={boardRef}
        onKeyDown={handleKey}
      >
        {Array.from({ length: 8 }, (_, row) => (
          <div role="row" className="board-row" key={row}>
            {squares.slice(row * 8, row * 8 + 8).map((square, column) => {
              const piece = pieces.get(square);
              const classes = ['square', isDarkSquare(square) ? 'dark' : 'light'];
              if (square === selected) classes.push('selected');
              if (square === lastMove?.from || square === lastMove?.to) classes.push('last');
              if (square === better?.from || square === better?.to) classes.push('better');
              if (targets.has(square)) classes.push(piece ? 'target capture' : 'target');
              if (inCheck && piece?.type === 'k' && piece.color === turn) classes.push('check');

              return (
                <button
                  key={square}
                  type="button"
                  role="gridcell"
                  data-square={square}
                  className={classes.join(' ')}
                  tabIndex={square === focused ? 0 : -1}
                  aria-selected={square === selected}
                  aria-label={
                    square +
                    (piece ? `, ${pieceName(piece)}` : '') +
                    (targets.has(square) ? ', lance possível' : '')
                  }
                  onClick={() => choose(square)}
                >
                  {column === 0 && <span className="rank">{square.charAt(1)}</span>}
                  {row === 7 && <span className="file">{square.charAt(0)}</span>}
                  {piece && <img src={pieceImage(piece)} alt="" draggable={false} />}
                  {grade && square === lastMove?.to && (
                    <span className={`badge ${grade}`} aria-hidden="true">
                      {GRADES[grade].symbol}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        ))}
      </div>
      {promotion && (
        <PromotionDialog
          color={orientation}
          onChoose={(piece) => {
            setPromotion(null);
            onMove({ ...promotion, promotion: piece });
          }}
          onCancel={() => setPromotion(null)}
        />
      )}
    </>
  );
}

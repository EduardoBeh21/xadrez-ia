import { useEffect, useRef } from 'react';
import type { Color } from '../api';
import { pieceImage, pieceName, type PieceType } from '../board';

const OPTIONS: PieceType[] = ['q', 'r', 'b', 'n'];

interface PromotionDialogProps {
  color: Color;
  onChoose(piece: PieceType): void;
  onCancel(): void;
}

export function PromotionDialog({ color, onChoose, onCancel }: PromotionDialogProps) {
  const dialog = useRef<HTMLDialogElement>(null);

  // showModal() prende o foco e fecha com Esc sem código extra.
  useEffect(() => dialog.current?.showModal(), []);

  return (
    <dialog ref={dialog} className="promotion" aria-labelledby="promotion-title" onClose={onCancel}>
      <h2 id="promotion-title">Promover o peão a</h2>
      <div className="promotion-options">
        {OPTIONS.map((type) => (
          <button
            key={type}
            type="button"
            aria-label={pieceName({ type, color })}
            onClick={() => onChoose(type)}
          >
            <img src={pieceImage({ type, color })} alt="" />
          </button>
        ))}
      </div>
    </dialog>
  );
}

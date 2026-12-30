import { useState } from 'react';
import type { Game } from '../api';

interface GameActionsProps {
  game: Game;
  onLeave(): Promise<unknown>;
  onNewGame(): void;
  onReview(): void;
}

export function GameActions({ game, onLeave, onNewGame, onReview }: GameActionsProps) {
  const [confirming, setConfirming] = useState(false);

  if (game.status === 'waiting') {
    return (
      <div className="actions">
        <button type="button" onClick={() => void onLeave()}>
          {game.mode === 'online' && game.quick ? 'Parar de procurar' : 'Cancelar convite'}
        </button>
      </div>
    );
  }

  if (confirming) {
    return (
      <div className="actions">
        <button type="button" className="danger" autoFocus onClick={() => void onLeave()}>
          Confirmar desistência
        </button>
        <button type="button" onClick={() => setConfirming(false)}>
          Continuar jogando
        </button>
      </div>
    );
  }

  const playing = game.status === 'playing';
  return (
    <div className="actions">
      {playing && (
        <button type="button" onClick={() => setConfirming(true)}>
          Desistir
        </button>
      )}
      {!playing && game.moves.length > 0 && (
        <button type="button" className="primary" onClick={onReview}>
          Analisar partida
        </button>
      )}
      {/* Contra outra pessoa, sair sem desistir deixaria o adversário esperando. */}
      {(!playing || game.mode === 'ai') && (
        <button type="button" onClick={onNewGame}>
          Nova partida
        </button>
      )}
    </div>
  );
}

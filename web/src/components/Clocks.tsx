import { useEffect, useEffectEvent, useState } from 'react';
import type { Color, OnlineGame } from '../api';
import { formatClock } from '../board';

interface ClocksProps {
  game: OnlineGame;
  color: Color;
  /** Chamado quando um relógio zera. Quem decide se o tempo acabou é o servidor. */
  onTimeUp(): void;
}

const TICK_MS = 200;
const CLAIM_INTERVAL_MS = 1000;

export function Clocks({ game, color, onTimeUp }: ClocksProps) {
  const left = useTimeLeft(game, onTimeUp);
  const rows: [Color, string][] = [
    [color === 'w' ? 'b' : 'w', 'Adversário'],
    [color, 'Você'],
  ];

  return (
    <dl className="clocks" aria-label="Relógios">
      {rows.map(([side, name]) => {
        const running = game.status === 'playing' && game.turn === side;
        const low = running && left[side] < 30_000;
        return (
          <div key={side} className={`clock${running ? ' running' : ''}${low ? ' low' : ''}`}>
            <dt>
              {name} <span>{side === 'w' ? 'brancas' : 'pretas'}</span>
            </dt>
            <dd>{formatClock(left[side])}</dd>
          </div>
        );
      })}
    </dl>
  );
}

function useTimeLeft(game: OnlineGame, onTimeUp: () => void): Record<Color, number> {
  const [tick, setTick] = useState({ game, elapsed: 0 });
  const timeUp = useEffectEvent(onTimeUp);

  useEffect(() => {
    const receivedAt = performance.now();
    let nextClaim = 0;
    const update = () => {
      const now = performance.now();
      const elapsed = now - receivedAt;
      setTick({ game, elapsed });
      if (elapsed >= game.clock[game.turn] && now >= nextClaim) {
        nextClaim = now + CLAIM_INTERVAL_MS;
        timeUp();
      }
    };
    if (game.status !== 'playing') return;
    const timer = window.setInterval(update, TICK_MS);
    return () => window.clearInterval(timer);
  }, [game]);

  if (game.status !== 'playing') return game.clock;
  // Logo depois de uma resposta nova, a contagem anterior já não vale.
  const elapsed = tick.game === game ? tick.elapsed : 0;
  return { ...game.clock, [game.turn]: Math.max(0, game.clock[game.turn] - elapsed) };
}

import { useEffect, useRef } from 'react';
import type { PlayedMove } from '../api';

/** Planilha da partida: uma linha para cada par de lances. */
export function MoveList({ moves }: { moves: PlayedMove[] }) {
  const container = useRef<HTMLDivElement>(null);

  useEffect(() => {
    container.current?.scrollTo({ top: container.current.scrollHeight });
  }, [moves.length]);

  if (moves.length === 0) return <p className="empty">Os lances aparecem aqui.</p>;

  const rows = Array.from({ length: Math.ceil(moves.length / 2) }, (_, index) => ({
    number: index + 1,
    white: moves[index * 2],
    black: moves[index * 2 + 1],
  }));

  return (
    <div className="moves" ref={container} tabIndex={0} role="region" aria-label="Lances da partida">
      <table>
        <thead>
          <tr>
            <th scope="col">Nº</th>
            <th scope="col">Brancas</th>
            <th scope="col">Pretas</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(({ number, white, black }) => (
            <tr key={number}>
              <th scope="row">{number}</th>
              <td>{white?.san}</td>
              <td>{black?.san}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

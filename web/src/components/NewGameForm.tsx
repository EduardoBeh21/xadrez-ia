import { useState } from 'react';
import type { AppConfig, Color } from '../api';

const COLORS = [
  { value: 'w', label: 'Brancas' },
  { value: 'b', label: 'Pretas' },
  { value: 'random', label: 'Sortear' },
];

interface NewGameFormProps {
  config: AppConfig;
  onStart(color: Color, level: string): Promise<unknown>;
}

export function NewGameForm({ config, onStart }: NewGameFormProps) {
  const [color, setColor] = useState('w');
  const [level, setLevel] = useState(config.levels[0]?.id ?? '');
  const [starting, setStarting] = useState(false);

  async function start() {
    setStarting(true);
    const drawn = Math.random() < 0.5 ? 'w' : 'b';
    await onStart(color === 'random' ? drawn : (color as Color), level);
    setStarting(false);
  }

  return (
    <form
      className="new-game"
      onSubmit={(event) => {
        event.preventDefault();
        void start();
      }}
    >
      <fieldset>
        <legend>Suas peças</legend>
        <div className="colors">
          {COLORS.map(({ value, label }) => (
            <label key={value} className="choice">
              <input
                type="radio"
                name="color"
                checked={color === value}
                onChange={() => setColor(value)}
              />
              <span>{label}</span>
            </label>
          ))}
        </div>
      </fieldset>
      <fieldset>
        <legend>Nível</legend>
        <div className="levels">
          {config.levels.map(({ id, name, description }) => (
            <label key={id} className="choice">
              <input
                type="radio"
                name="level"
                checked={level === id}
                onChange={() => setLevel(id)}
              />
              <span>
                <strong>{name}</strong>
                <small>{description}</small>
              </span>
            </label>
          ))}
        </div>
      </fieldset>
      <button type="submit" className="primary" disabled={starting}>
        Começar partida
      </button>
    </form>
  );
}

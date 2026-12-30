import { useState } from 'react';
import type { AppConfig, Color } from '../api';

const MODES = [
  { value: 'ai', label: 'Contra a IA', description: 'Quatro níveis, sem relógio' },
  { value: 'invite', label: 'Com um amigo', description: 'Você manda um link de convite' },
  { value: 'match', label: 'Adversário online', description: 'Quem estiver esperando agora' },
];

const COLORS = [
  { value: 'w', label: 'Brancas' },
  { value: 'b', label: 'Pretas' },
  { value: 'random', label: 'Sortear' },
];

interface NewGameFormProps {
  config: AppConfig;
  onStartAi(color: Color, level: string): Promise<unknown>;
  onInvite(color: Color, minutes: number): Promise<unknown>;
  onMatch(minutes: number): Promise<unknown>;
}

const SUBMIT: Record<string, string> = {
  ai: 'Começar partida',
  invite: 'Criar convite',
  match: 'Procurar adversário',
};

export function NewGameForm({ config, onStartAi, onInvite, onMatch }: NewGameFormProps) {
  const [mode, setMode] = useState('ai');
  const [color, setColor] = useState('w');
  const [level, setLevel] = useState(config.levels[0]?.id ?? '');
  const [minutes, setMinutes] = useState(String(config.minutes[1] ?? config.minutes[0]));
  const [starting, setStarting] = useState(false);

  async function start() {
    setStarting(true);
    const drawn = Math.random() < 0.5 ? 'w' : 'b';
    const chosen = color === 'random' ? drawn : (color as Color);
    if (mode === 'ai') await onStartAi(chosen, level);
    else if (mode === 'invite') await onInvite(chosen, Number(minutes));
    else await onMatch(Number(minutes));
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
      <Choices legend="Como jogar" name="mode" value={mode} options={MODES} onChange={setMode} />
      {mode === 'ai' && !config.ai && (
        <p className="notice">
          O Grok está desligado neste servidor, porque não há chave da xAI. Você joga contra o motor
          do projeto, sem comentários.
        </p>
      )}
      {mode !== 'match' && (
        <Choices
          legend="Suas peças"
          name="color"
          value={color}
          options={COLORS}
          onChange={setColor}
        />
      )}
      {mode === 'ai' ? (
        <Choices
          legend="Nível"
          name="level"
          value={level}
          options={config.levels.map(({ id, name, description }) => ({
            value: id,
            label: name,
            description,
          }))}
          onChange={setLevel}
        />
      ) : (
        <Choices
          legend="Tempo para cada lado"
          name="minutes"
          value={minutes}
          options={config.minutes.map((value) => ({
            value: String(value),
            label: `${value} min`,
          }))}
          onChange={setMinutes}
        />
      )}
      <button type="submit" className="primary" disabled={starting}>
        {SUBMIT[mode]}
      </button>
    </form>
  );
}

interface ChoicesProps {
  legend: string;
  name: string;
  value: string;
  options: { value: string; label: string; description?: string }[];
  onChange(value: string): void;
}

/** Opções curtas ficam lado a lado; as que têm descrição, uma embaixo da outra. */
function Choices({ legend, name, value, options, onChange }: ChoicesProps) {
  const detailed = options.some(({ description }) => description);
  return (
    <fieldset>
      <legend>{legend}</legend>
      <div className={detailed ? 'choices detailed' : 'choices'}>
        {options.map((option) => (
          <label key={option.value} className="choice">
            <input
              type="radio"
              name={name}
              checked={value === option.value}
              onChange={() => onChange(option.value)}
            />
            <span>
              <strong>{option.label}</strong>
              {option.description && <small>{option.description}</small>}
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

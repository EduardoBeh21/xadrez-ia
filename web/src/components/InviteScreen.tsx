import { useEffect, useState } from 'react';
import { getGame, type Game } from '../api';

interface InviteScreenProps {
  id: string;
  hasGame: boolean;
  onAccept(): Promise<unknown>;
  onDismiss(): void;
}

/** Tela de quem abriu um link de convite. */
export function InviteScreen({ id, hasGame, onAccept, onDismiss }: InviteScreenProps) {
  const [game, setGame] = useState<Game | null>(null);
  const [problem, setProblem] = useState('');
  const [joining, setJoining] = useState(false);

  useEffect(() => {
    getGame(id).then(setGame, () => setProblem('Este convite não existe ou já expirou.'));
  }, [id]);

  const closed =
    problem || (game && game.status !== 'waiting' && 'Este convite já foi usado ou cancelado.');

  return (
    <section className="invite">
      <h2>Convite para jogar</h2>
      {!game && !problem && <p>Abrindo o convite…</p>}
      {closed && <p role="alert">{closed}</p>}
      {game?.mode === 'online' && !closed && (
        <>
          <p>
            Partida de {game.minutes} minutos para cada lado. O relógio das brancas começa assim que
            você aceitar.
          </p>
          <button
            type="button"
            className="primary"
            disabled={joining}
            onClick={async () => {
              setJoining(true);
              await onAccept();
              setJoining(false);
            }}
          >
            Aceitar e jogar
          </button>
        </>
      )}
      <button type="button" onClick={onDismiss}>
        {hasGame ? 'Voltar à minha partida' : 'Jogar outra partida'}
      </button>
    </section>
  );
}

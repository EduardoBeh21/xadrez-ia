import { useState } from 'react';
import type { OnlineGame } from '../api';
import { inviteLink } from '../session';

/** O que fazer enquanto o adversário não chega. */
export function Waiting({ game }: { game: OnlineGame }) {
  const [copied, setCopied] = useState(false);
  const link = inviteLink(game.id);

  if (game.quick) {
    return (
      <p>
        Procurando alguém para uma partida de {game.minutes} minutos. Deixe esta página aberta: o
        jogo começa sozinho.
      </p>
    );
  }

  return (
    <div className="invite">
      <label htmlFor="invite-link">
        Mande este link para a outra pessoa. O jogo começa quando ela aceitar.
      </label>
      <input
        id="invite-link"
        readOnly
        value={link}
        onFocus={(event) => event.currentTarget.select()}
      />
      <button
        type="button"
        className="primary"
        onClick={() =>
          // Sem permissão para copiar, o link continua no campo, pronto para selecionar.
          navigator.clipboard?.writeText(link).then(
            () => setCopied(true),
            () => setCopied(false),
          )
        }
      >
        {copied ? 'Link copiado' : 'Copiar link'}
      </button>
    </div>
  );
}

import { useEffect, useState } from 'react';
import { getConfig, type AppConfig } from './api';
import { describeStatus } from './board';
import { Board } from './components/Board';
import { MoveList } from './components/MoveList';
import { NewGameForm } from './components/NewGameForm';
import { Opponent } from './components/Opponent';
import { useGame } from './useGame';

const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

export function App() {
  const { game, loading, online, error, start, move, resign } = useGame();
  const { config, failed } = useConfig();
  const [choosing, setChoosing] = useState(false);
  const [confirming, setConfirming] = useState(false);

  const showForm = choosing || (!game && !loading);

  return (
    <div className="page">
      <header>
        <h1>Xadrez contra o Grok</h1>
        {config && !config.ai && (
          <p className="notice">
            O Grok está desligado neste servidor, porque não há chave da xAI. Você joga contra o
            motor do projeto, sem comentários.
          </p>
        )}
      </header>

      <main>
        <div className="board-area">
          <Board
            // Uma partida nova começa sem casa selecionada.
            key={game?.id}
            fen={game?.fen ?? START_FEN}
            orientation={game?.playerColor ?? 'w'}
            turn={game?.turn ?? 'w'}
            inCheck={game?.inCheck ?? false}
            legalMoves={showForm ? [] : (game?.legalMoves ?? [])}
            lastMove={game?.moves.at(-1)}
            onMove={move}
          />
        </div>

        <div className="panel">
          {error && (
            <p className="error" role="alert">
              {error}
            </p>
          )}
          {!online && (
            <p className="error" role="status">
              Conexão perdida. Reconectando…
            </p>
          )}

          {failed && <p role="alert">Não foi possível carregar o jogo. Recarregue a página.</p>}
          {loading && <p>Abrindo a sua partida…</p>}

          {config && showForm && (
            <>
              <NewGameForm
                config={config}
                onStart={async (color, level) => {
                  if (await start(color, level)) setChoosing(false);
                }}
              />
              {choosing && (
                <button type="button" onClick={() => setChoosing(false)}>
                  Voltar à partida
                </button>
              )}
            </>
          )}

          {config && game && !showForm && (
            <>
              <Opponent game={game} config={config} />
              <p className="status" role="status">
                {describeStatus(game)}
              </p>
              <MoveList moves={game.moves} />
              <div className="actions">
                {game.status === 'playing' && !confirming && (
                  <button type="button" onClick={() => setConfirming(true)}>
                    Desistir
                  </button>
                )}
                {game.status === 'playing' && confirming && (
                  <>
                    <button
                      type="button"
                      className="danger"
                      autoFocus
                      onClick={() => {
                        setConfirming(false);
                        void resign();
                      }}
                    >
                      Confirmar desistência
                    </button>
                    <button type="button" onClick={() => setConfirming(false)}>
                      Continuar jogando
                    </button>
                  </>
                )}
                {!confirming && (
                  <button
                    type="button"
                    className={game.status === 'playing' ? '' : 'primary'}
                    onClick={() => setChoosing(true)}
                  >
                    Nova partida
                  </button>
                )}
              </div>
            </>
          )}
        </div>
      </main>
    </div>
  );
}

function useConfig() {
  const [config, setConfig] = useState<AppConfig | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    getConfig().then(setConfig, () => setFailed(true));
  }, []);

  return { config, failed };
}

import { useEffect, useState } from 'react';
import { getConfig, type AppConfig } from './api';
import { describeStatus } from './board';
import { Board } from './components/Board';
import { Clocks } from './components/Clocks';
import { GameActions } from './components/GameActions';
import { InviteScreen } from './components/InviteScreen';
import { MoveList } from './components/MoveList';
import { NewGameForm } from './components/NewGameForm';
import { Opponent } from './components/Opponent';
import { RatingResult } from './components/RatingResult';
import { ReviewScreen } from './components/ReviewScreen';
import { Waiting } from './components/Waiting';
import { clearInvite, loadSession, readInvite } from './session';
import { useGame } from './useGame';
import { useReview } from './useReview';

const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
const TITLE = 'Xadrez online';

export function App() {
  const current = useGame();
  const { game, color, loading } = current;
  const review = useReview(game);
  const { config, failed } = useConfig();
  const [invite, setInvite] = useState(readPendingInvite);
  const [choosing, setChoosing] = useState(false);
  const [reviewing, setReviewing] = useState(false);

  const showForm = !invite && (choosing || (!game && !loading));
  const showGame = game !== null && !invite && !showForm;
  const myTurn = showGame && game.status === 'playing' && game.turn === color;

  // Avisa na aba do navegador, para quem está em outra página.
  useEffect(() => {
    document.title = myTurn && game?.mode === 'online' ? `Sua vez | ${TITLE}` : TITLE;
  }, [myTurn, game?.mode]);

  function dismissInvite() {
    clearInvite();
    setInvite(null);
  }

  return (
    <div className="page">
      <header>
        <h1>{TITLE}</h1>
      </header>

      {showGame && reviewing ? (
        <ReviewScreen
          game={game}
          color={color}
          review={review}
          onClose={() => setReviewing(false)}
        />
      ) : (
        <main>
          <div className="board-area">
            <Board
              // Uma partida nova começa sem casa selecionada.
              key={game?.id}
              fen={showGame ? game.fen : START_FEN}
              orientation={showGame ? color : 'w'}
              turn={game?.turn ?? 'w'}
              inCheck={showGame && game.inCheck}
              legalMoves={myTurn ? game.legalMoves : []}
              lastMove={showGame ? game.moves.at(-1) : undefined}
              onMove={current.move}
            />
          </div>

          <div className="panel">
            {current.error && (
              <p className="error" role="alert">
                {current.error}
              </p>
            )}
            {!current.connected && (
              <p className="error" role="status">
                Conexão perdida. Reconectando…
              </p>
            )}
            {failed && <p role="alert">Não foi possível carregar o jogo. Recarregue a página.</p>}
            {loading && !invite && <p>Abrindo a sua partida…</p>}

            {invite && (
              <InviteScreen
                id={invite}
                hasGame={game !== null}
                onAccept={async () => {
                  if (await current.join(invite)) dismissInvite();
                }}
                onDismiss={dismissInvite}
              />
            )}

            {config && showForm && (
              <>
                <NewGameForm
                  config={config}
                  onStartAi={async (...choice) => {
                    if (await current.startAi(...choice)) setChoosing(false);
                  }}
                  onInvite={async (...choice) => {
                    if (await current.invite(...choice)) setChoosing(false);
                  }}
                  onMatch={async (minutes) => {
                    if (await current.match(minutes)) setChoosing(false);
                  }}
                />
                {choosing && (
                  <button type="button" onClick={() => setChoosing(false)}>
                    Voltar à partida
                  </button>
                )}
              </>
            )}

            {config && showGame && (
              <>
                {game.mode === 'ai' && <Opponent game={game} config={config} />}
                {game.mode === 'online' && game.status !== 'cancelled' && (
                  <Clocks game={game} color={color} onTimeUp={current.timeUp} />
                )}
                <p className="status" role="status">
                  {describeStatus(game, color)}
                </p>
                {!['waiting', 'playing', 'cancelled'].includes(game.status) &&
                  game.moves.length > 0 && (
                    <RatingResult
                      color={color}
                      ratings={review.ratings}
                      progress={{ done: review.reviews.size, total: game.moves.length }}
                      error={review.error}
                      onRetry={review.retry}
                    />
                  )}
                {game.mode === 'online' && game.status === 'waiting' && <Waiting game={game} />}
                {game.status !== 'waiting' && game.status !== 'cancelled' && (
                  <MoveList moves={game.moves} />
                )}
                <GameActions
                  // Desfaz a confirmação aberta se a partida acabar nesse meio-tempo.
                  key={`${game.id}-${game.status}`}
                  game={game}
                  onLeave={current.leave}
                  onNewGame={() => setChoosing(true)}
                  onReview={() => setReviewing(true)}
                />
              </>
            )}
          </div>
        </main>
      )}
    </div>
  );
}

/** Quem criou o convite e abre o próprio link volta para a partida. */
function readPendingInvite(): string | null {
  const invite = readInvite();
  if (!invite || invite !== loadSession()?.id) return invite;
  clearInvite();
  return null;
}

function useConfig() {
  const [config, setConfig] = useState<AppConfig | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    getConfig().then(setConfig, () => setFailed(true));
  }, []);

  return { config, failed };
}

import { describe, expect, it } from 'vitest';
import { applyMove, createGame, resign, type Game } from '../src/game/game.ts';
import { toView } from '../src/game/view.ts';

function playAll(moves: string[], game: Game = createGame('w', 'iniciante')): Game {
  return moves.reduce(
    (current, move) =>
      applyMove(
        current,
        { from: move.slice(0, 2), to: move.slice(2, 4), promotion: move[4] },
        'player',
      ),
    game,
  );
}

describe('regras da partida', () => {
  it('recusa lance ilegal sem alterar a partida', () => {
    const game = createGame('w', 'iniciante');
    expect(() => playAll(['e2e5'], game)).toThrow('Lance ilegal');
    expect(game.moves).toHaveLength(0);
  });

  it('recusa um lance que deixa o próprio rei em xeque', () => {
    expect(() => playAll(['e2e4', 'e7e5', 'd1h5', 'f7f6'])).toThrow('Lance ilegal');
  });

  it('reconhece xeque-mate e quem venceu', () => {
    const game = playAll(['f2f3', 'e7e5', 'g2g4', 'd8h4']);
    expect(game).toMatchObject({ status: 'checkmate', winner: 'b' });
    expect(game.moves.at(-1)?.san).toBe('Qh4#');
  });

  it('reconhece empate por tripla repetição, que depende do histórico', () => {
    const shuffle = ['g1f3', 'g8f6', 'f3g1', 'f6g8'];
    expect(playAll([...shuffle, ...shuffle])).toMatchObject({ status: 'threefold', winner: null });
  });

  it('faz roque e en passant', () => {
    const castle = playAll(['e2e4', 'e7e5', 'g1f3', 'b8c6', 'f1c4', 'f8c5', 'e1g1']);
    expect(castle.moves.at(-1)?.san).toBe('O-O');
    const enPassant = playAll(['e2e4', 'a7a6', 'e4e5', 'd7d5', 'e5d6']);
    expect(enPassant.moves.at(-1)?.san).toBe('exd6');
  });

  it('exige a peça escolhida na promoção', () => {
    const almost = playAll(['a2a4', 'b7b5', 'a4b5', 'a7a6', 'b5a6', 'c8b7', 'a6b7', 'g8f6']);
    expect(() => playAll(['b7a8'], almost)).toThrow('Lance ilegal');
    expect(playAll(['b7a8n'], almost).moves.at(-1)?.san).toBe('bxa8=N');
  });

  it('só informa os lances possíveis na vez de quem joga', () => {
    const game = createGame('w', 'iniciante');
    expect(toView(game).legalMoves).toHaveLength(20);
    expect(toView(playAll(['e2e4'], game)).legalMoves).toEqual([]);
  });

  it('não aceita lance nem desistência depois do fim', () => {
    const game = resign(createGame('w', 'iniciante'), 'w');
    expect(game).toMatchObject({ status: 'resigned', winner: 'b' });
    expect(() => playAll(['e2e4'], game)).toThrow('já terminou');
    expect(() => resign(game, 'w')).toThrow('já terminou');
  });
});

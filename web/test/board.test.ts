import { describe, expect, it } from 'vitest';
import type { Game } from '../src/api';
import {
  describeStatus,
  formatClock,
  isDarkSquare,
  nextSquare,
  pieceName,
  readPieces,
  squaresFor,
} from '../src/board';

const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

describe('tabuleiro', () => {
  it('lê as peças da FEN', () => {
    const pieces = readPieces(START_FEN);
    expect(pieces.size).toBe(32);
    expect(pieces.get('e1')).toEqual({ color: 'w', type: 'k' });
    expect(pieces.get('d8')).toEqual({ color: 'b', type: 'q' });
    expect(pieces.has('e4')).toBe(false);
  });

  it('coloca o lado de quem joga embaixo', () => {
    expect(squaresFor('w').at(0)).toBe('a8');
    expect(squaresFor('w').at(-1)).toBe('h1');
    expect(squaresFor('b').at(0)).toBe('h1');
    expect(squaresFor('b').at(-1)).toBe('a8');
  });

  it('pinta a1 de escuro e h1 de claro', () => {
    expect(isDarkSquare('a1')).toBe(true);
    expect(isDarkSquare('h1')).toBe(false);
  });

  it('anda com as setas do ponto de vista de quem joga', () => {
    expect(nextSquare('e2', 'ArrowUp', 'w')).toBe('e3');
    expect(nextSquare('e7', 'ArrowUp', 'b')).toBe('e6');
    expect(nextSquare('h4', 'ArrowRight', 'w')).toBe('h4');
    expect(nextSquare('a1', 'ArrowDown', 'w')).toBe('a1');
  });

  it('concorda o nome da peça com a cor', () => {
    expect(pieceName({ type: 'q', color: 'w' })).toBe('dama branca');
    expect(pieceName({ type: 'p', color: 'b' })).toBe('peão preto');
  });
});

describe('situação da partida', () => {
  const game = { status: 'playing', turn: 'b', inCheck: false } as Game;

  it('descreve do ponto de vista de quem joga', () => {
    expect(describeStatus(game, 'b')).toBe('Sua vez.');
    expect(describeStatus({ ...game, inCheck: true }, 'b')).toBe('Xeque! Sua vez.');
    expect(describeStatus({ ...game, turn: 'w' }, 'b')).toContain('pensando');
    expect(describeStatus({ ...game, status: 'checkmate', winner: 'b' }, 'b')).toContain('venceu');
    expect(describeStatus({ ...game, status: 'checkmate', winner: 'w' }, 'b')).toContain('perdeu');
  });

  it('diz quem desistiu e de quem era o tempo', () => {
    const resigned: Game = { ...game, status: 'resigned', winner: 'w' };
    expect(describeStatus(resigned, 'b')).toBe('Você desistiu da partida.');
    expect(describeStatus(resigned, 'w')).toContain('O adversário desistiu');
    const timeout: Game = { ...game, status: 'timeout', winner: null };
    expect(describeStatus(timeout, 'w')).toContain('Empate');
  });

  it('mostra o relógio e só chega a zero no fim', () => {
    expect(formatClock(600_000)).toBe('10:00');
    expect(formatClock(61_200)).toBe('1:02');
    expect(formatClock(1)).toBe('0:01');
    expect(formatClock(0)).toBe('0:00');
  });
});

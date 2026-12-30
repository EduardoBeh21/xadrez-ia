import type { Color, Game } from './api';

export type PieceType = 'k' | 'q' | 'r' | 'b' | 'n' | 'p';

export interface Piece {
  color: Color;
  type: PieceType;
}

const FILES = 'abcdefgh';

const PIECE_NAMES: Record<PieceType, [name: string, feminine: boolean]> = {
  k: ['rei', false],
  q: ['dama', true],
  r: ['torre', true],
  b: ['bispo', false],
  n: ['cavalo', false],
  p: ['peão', false],
};

/** Lê a parte do tabuleiro de uma FEN: letras são peças, números são casas vazias. */
export function readPieces(fen: string): Map<string, Piece> {
  const pieces = new Map<string, Piece>();
  const [placement = ''] = fen.split(' ');
  placement.split('/').forEach((row, rowIndex) => {
    let column = 0;
    for (const char of row) {
      if (/\d/.test(char)) {
        column += Number(char);
        continue;
      }
      const type = char.toLowerCase() as PieceType;
      pieces.set(`${FILES[column]}${8 - rowIndex}`, { type, color: char === type ? 'b' : 'w' });
      column++;
    }
  });
  return pieces;
}

/** As 64 casas na ordem da tela, com o lado de quem joga embaixo. */
export function squaresFor(orientation: Color): string[] {
  const squares: string[] = [];
  for (let rank = 8; rank >= 1; rank--) {
    for (const file of FILES) squares.push(`${file}${rank}`);
  }
  return orientation === 'w' ? squares : squares.reverse();
}

/** Casa para onde o foco vai com as setas do teclado. Na borda, fica onde está. */
export function nextSquare(square: string, key: string, orientation: Color): string {
  const steps: Record<string, [column: number, row: number]> = {
    ArrowLeft: [-1, 0],
    ArrowRight: [1, 0],
    ArrowUp: [0, -1],
    ArrowDown: [0, 1],
  };
  const step = steps[key];
  if (!step) return square;

  const squares = squaresFor(orientation);
  const index = squares.indexOf(square);
  const column = (index % 8) + step[0];
  const row = Math.floor(index / 8) + step[1];
  const inside = column >= 0 && column < 8 && row >= 0 && row < 8;
  return inside ? (squares[row * 8 + column] ?? square) : square;
}

export function isDarkSquare(square: string): boolean {
  return (FILES.indexOf(square.charAt(0)) + Number(square.charAt(1))) % 2 === 1;
}

export function pieceName({ type, color }: Piece): string {
  const [name, feminine] = PIECE_NAMES[type];
  const ending = color === 'w' ? 'branc' : 'pret';
  return `${name} ${ending}${feminine ? 'a' : 'o'}`;
}

export function pieceImage({ type, color }: Piece): string {
  return `/pecas/${color}${type}.svg`;
}

/** Frase com a situação da partida. */
export function describeStatus(game: Game, color: Color): string {
  const playerWon = game.winner === color;
  switch (game.status) {
    case 'checkmate':
      return playerWon ? 'Xeque-mate. Você venceu!' : 'Xeque-mate. Você perdeu.';
    case 'resigned':
      return playerWon ? 'O adversário desistiu. Você venceu!' : 'Você desistiu da partida.';
    case 'timeout':
      if (!game.winner) return 'Empate: o tempo acabou, mas só sobrou o rei do outro lado.';
      return playerWon ? 'O tempo do adversário acabou. Você venceu!' : 'Seu tempo acabou.';
    case 'waiting':
      return 'Esperando o adversário…';
    case 'cancelled':
      return 'Partida cancelada.';
    case 'stalemate':
      return 'Empate: rei afogado, sem lances possíveis.';
    case 'threefold':
      return 'Empate: a mesma posição se repetiu três vezes.';
    case 'insufficient':
      return 'Empate: não sobraram peças para dar mate.';
    case 'fifty-moves':
      return 'Empate: cinquenta lances sem captura nem peão.';
    case 'playing':
      if (game.turn !== color) return 'O adversário está pensando…';
      return game.inCheck ? 'Xeque! Sua vez.' : 'Sua vez.';
  }
}

/** Minutos e segundos. Arredonda para cima, para só mostrar 0:00 quando o tempo acaba. */
export function formatClock(ms: number): string {
  const seconds = Math.ceil(ms / 1000);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

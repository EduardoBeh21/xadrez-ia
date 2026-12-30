import type { Color } from './api';

const STORAGE_KEY = 'xadrez-partida';

/** Partida que esta pessoa está jogando. Cor e chave só existem nas partidas online. */
export interface Session {
  id: string;
  color?: Color;
  token?: string;
}

export function loadSession(): Session | null {
  const saved = localStorage.getItem(STORAGE_KEY);
  if (!saved) return null;
  try {
    return JSON.parse(saved) as Session;
  } catch {
    // A primeira versão do jogo guardava só o código da partida.
    return { id: saved };
  }
}

export function saveSession(session: Session | null) {
  if (session) localStorage.setItem(STORAGE_KEY, JSON.stringify(session));
  else localStorage.removeItem(STORAGE_KEY);
}

export function inviteLink(id: string): string {
  return `${location.origin}/?partida=${id}`;
}

/** Código do convite no endereço, quando a pessoa abriu um link recebido. */
export function readInvite(): string | null {
  return new URLSearchParams(location.search).get('partida');
}

export function clearInvite() {
  history.replaceState(null, '', '/');
}

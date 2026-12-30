// Joga pela API de um ambiente que já está no ar e falha se algo não responder.
// Uso: node scripts/smoke.mjs http://localhost:8080 [id de uma partida existente]
import assert from 'node:assert/strict';
import { appendFileSync } from 'node:fs';

const [baseUrl = 'http://localhost:8080', existingId] = process.argv.slice(2);

const page = await waitFor('/');
assert.match(await page.text(), /<div id="root">/);
await waitFor('/api/config');

const game = existingId
  ? await call(`/api/games/${existingId}`)
  : await call('/api/games', { color: 'w', level: 'iniciante' });
assert.equal(game.turn, 'w', 'deveria ser a vez das brancas');
if (existingId) assert.ok(game.moves.length > 0, 'os lances anteriores deveriam estar guardados');

const socket = new WebSocket(`${baseUrl.replace('http', 'ws')}/ws/games/${game.id}`);
const movesAfterReply = game.moves.length + 2;
const reply = new Promise((resolve, reject) => {
  socket.onmessage = ({ data }) => {
    const update = JSON.parse(data);
    if (update.moves.length === movesAfterReply) resolve(update);
  };
  socket.onerror = () => reject(new Error('falha no WebSocket'));
  setTimeout(() => reject(new Error('a IA não respondeu em 30 segundos')), 30_000).unref();
});

const { from, to, promotion } = game.legalMoves[0];
await call(`/api/games/${game.id}/moves`, { from, to, promotion });
const { moves } = await reply;
socket.close();

console.log(`Partida ${game.id}: ${moves.map(({ san }) => san).join(' ')}`);
// Duas pessoas online. Cada pedido pode cair em uma réplica diferente.
const white = await call('/api/online/invite', { color: 'w', minutes: 5 });
const black = await call(`/api/games/${white.game.id}/join`, {});
const movesUrl = `/api/games/${white.game.id}/moves`;
await call(movesUrl, { from: 'f2', to: 'f3' }, white.token);
await call(movesUrl, { from: 'e7', to: 'e5' }, black.token);
await call(movesUrl, { from: 'g2', to: 'g4' }, white.token);
const mate = await call(movesUrl, { from: 'd8', to: 'h4' }, black.token);
assert.deepEqual([mate.status, mate.winner], ['checkmate', 'b']);

const review = await call(`/api/games/${white.game.id}/review`);
assert.deepEqual(review.moves.slice(-2).map(({ grade }) => grade), ['blunder', 'best']);
console.log(`Partida online analisada: ${review.moves.at(-2).reason}`);

const ratings = await call(`/api/games/${white.game.id}/ratings`);
assert.deepEqual(ratings, { w: null, b: null }, 'quatro lances são poucos para estimar');

// No GitHub Actions, o próximo passo continua esta mesma partida.
if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `game=${game.id}\n`);

/** O Ingress pode levar alguns segundos para conhecer a tela e a API de um cluster novo. */
async function waitFor(path) {
  for (let attempt = 0; attempt < 30; attempt++) {
    const response = await fetch(baseUrl + path).catch(() => null);
    if (response?.ok) return response;
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  throw new Error(`${path} não respondeu em 30 segundos`);
}

async function call(path, body, token = '') {
  const response = await fetch(baseUrl + path, body && {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
    body: JSON.stringify(body),
  });
  const data = await response.json();
  assert.ok(response.ok, `${path} respondeu ${response.status}: ${data.message}`);
  return data;
}

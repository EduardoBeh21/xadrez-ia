# Xadrez contra o Grok

Xadrez no navegador contra uma IA, com quatro níveis de dificuldade. Um motor de xadrez escrito
no projeto calcula os lances bons; o **Grok, da xAI**, escolhe entre eles e comenta a escolha em
uma frase. Sem chave de IA o jogo funciona do mesmo jeito, só com o motor.

É um projeto de estudo sobre Docker, Kubernetes e o uso de um modelo de linguagem com limites claros.

![Tela do jogo depois de um xeque-mate, com o Grok desligado](docs/tela.png)

## Arquitetura

```mermaid
flowchart LR
  N[Navegador] -->|HTTP e WebSocket| I[Ingress Traefik]
  I -->|/| W[Nginx com a tela em React]
  I -->|/api e /ws| A1[API réplica 1]
  I -->|/api e /ws| A2[API réplica 2]
  A1 & A2 <-->|partidas e avisos| R[(Redis)]
  A1 & A2 -->|lances candidatos| G[Grok, da xAI]
  subgraph pod [Dentro de cada réplica]
    T[Worker thread com o motor]
  end
  A1 -.-> T
```

O que acontece em cada lance:

1. A tela manda o lance por HTTP. O servidor confere se é legal com o chess.js, grava e responde.
2. A réplica que recebeu o lance reserva a vez da IA no Redis e chama o motor.
3. O motor dá uma nota a cada lance possível. O nível define até onde ele calcula e quais lances
   viram candidatos.
4. O Grok recebe a posição e os candidatos, escolhe um e escreve o comentário.
5. O lance é gravado, e o Redis avisa todas as réplicas. A que tem o WebSocket aberto atualiza a tela.

| Pasta | Conteúdo |
| --- | --- |
| `api/src/game` | regras da partida, candidatos por nível e a ordem dos passos acima |
| `api/src/engine` | motor: busca, avaliação e worker thread |
| `api/src/ai` | cliente do Grok e conferência da resposta |
| `api/src/store` | armazenamento, em memória ou no Redis |
| `api/src/routes` | HTTP, WebSocket e probes |
| `web/src` | tela em React |
| `k8s` | manifestos: `base` e o ambiente local em `overlays/local` |

## Como rodar

### Com npm

Precisa do Node.js 24 ou mais novo. As partidas ficam na memória, sem Redis.

```sh
cd api && npm install && npm run dev     # http://localhost:3000
cd web && npm install && npm run dev     # em outro terminal: http://localhost:5173
```

### Com Docker Compose

```sh
docker compose up --build                # http://localhost:8080
```

### Com Kubernetes (kind)

Precisa de Docker, kind, kubectl e Helm. O CI executa estes mesmos passos.

```sh
kind create cluster --name xadrez --config k8s/overlays/local/kind-cluster.yaml

docker build -t xadrez-api:local api
docker build -t xadrez-web:local web
kind load docker-image xadrez-api:local xadrez-web:local --name xadrez

helm install traefik traefik --repo https://traefik.github.io/charts --version 43.4.0 \
  --namespace traefik --create-namespace --values k8s/overlays/local/traefik-values.yaml --wait

kubectl apply -k k8s/overlays/local
kubectl -n xadrez get pods --watch       # quando estiver tudo pronto: http://localhost:8080
```

O kind não traz o metrics-server. Sem ele, o autoscaler mantém o mínimo de duas réplicas, mas não
aumenta com o uso de CPU. Para apagar tudo: `kind delete cluster --name xadrez`.

## Como ligar o Grok

Copie `.env.example` para `.env` e preencha `AI_API_KEY` com uma chave da xAI. O `.env` vale para o
npm e para o Compose. No Kubernetes, a chave vai em um Secret, como explica
`k8s/base/secret.example.yaml`.

| Variável | Padrão | Para que serve |
| --- | --- | --- |
| `AI_PROVIDER` | `xai` | `xai` (Grok) ou `groq` |
| `AI_API_KEY` | vazio | sem ela, só o motor joga |
| `AI_BASE_URL` | `https://api.grok.com/v1` | endereço da API |
| `AI_MODEL` | `grok-4.3` | modelo |
| `AI_REASONING_EFFORT` | `none` | quanto o modelo "pensa" antes de responder |
| `AI_TIMEOUT_MS` | `6000` | depois disso, o motor joga no lugar |
| `RATE_LIMIT` | `120` | pedidos por minuto, por IP |
| `REDIS_URL` | vazio | sem ela, as partidas ficam na memória |
| `TRUSTED_PROXIES` | vazio | redes de proxy confiáveis, para saber o IP de quem joga |

O padrão é o `grok-4.3` sem raciocínio: em dezembro de 2026 ele estava entre os modelos de texto mais
baratos da xAI e era o único que aceitava `none`. Modelos mais novos recusam esse valor; se trocar o
modelo, use `low` ou deixe a variável vazia. O uso da API é cobrado pela xAI.

Grok (da xAI) e Groq são empresas e produtos diferentes. A Groq é a alternativa configurável, com o
modelo `openai/gpt-oss-20b`. As duas oferecem a Responses API no mesmo formato, então um cliente
atende as duas.

Fontes: [modelos da xAI](https://docs.x.ai/docs/models),
[raciocínio na xAI](https://docs.x.ai/docs/guides/reasoning),
[modelos da Groq](https://console.groq.com/docs/models) e
[Responses API da Groq](https://console.groq.com/docs/responses-api).

## Decisões técnicas

**O modelo de linguagem não decide o que é legal.** Modelos de linguagem inventam lances. Aqui o Grok
só escolhe em uma lista já conferida, e a resposta é validada de novo. Lance fora da lista, erro,
limite de uso ou demora: o motor joga e a partida segue.

**Motor em worker thread.** A busca (minimax com poda alfa-beta) ocupa a CPU sem pausa. No event loop,
travaria as outras partidas e as probes. Ela aprofunda aos poucos e respeita um tempo máximo por nível.

**HTTP para mandar, WebSocket para receber.** Cada lance tem um código de resposta claro, e o Redis leva
o aviso até a réplica que está com o WebSocket. Nenhuma réplica guarda estado, então não é preciso
prender a pessoa a um pod.

**Versão em cada gravação.** Um script no Redis só grava se a versão não mudou. Dois lances ao mesmo
tempo, ou uma desistência enquanto a IA pensa, não se atropelam.

**Vida e prontidão são perguntas diferentes.** Sem Redis o pod sai do balanceamento, mas não reinicia,
porque reiniciar a API não conserta o Redis.

**Encerramento gracioso.** O pod espera sair do balanceamento, fecha os WebSockets com um código que
faz a tela reconectar e termina o lance em andamento. Se cair de repente, a reserva da vez vence em 15
segundos e outra réplica assume.

**Traefik como Ingress.** O ingress-nginx da comunidade foi aposentado em 2026. O Traefik atende a API
padrão de Ingress e encaminha WebSocket sem anotação.

**Segurança.** A chave fica só no servidor e não aparece na tela nem nos logs. Os contêineres rodam sem
root, com disco somente leitura e sem privilégios extras. A rede começa bloqueada e libera só os caminhos
necessários.

## Testes

```sh
cd api && npm run lint && npm run typecheck && npm test
cd web && npm run lint && npm test && npm run build
```

- **API:** regras, motor, armazenamento, partida completa por HTTP, WebSocket entre duas réplicas, limite
  por IP e cada tipo de falha da IA, com um provedor falso.
- **CI:** tudo isso com um Redis de verdade, validação dos manifestos, o Compose e um cluster kind. No
  cluster, `scripts/smoke.mjs` joga um lance pelo Ingress, o CI troca todos os pods da API e a mesma
  partida continua.

Os testes não chamam o Grok de verdade, porque isso exigiria uma chave paga no CI.

## Limitações

- O motor é simples: não tem livro de aberturas nem tabelas de finais, e não enxerga repetição de lances.
  Os nomes dos níveis não correspondem a um rating.
- O comentário do Grok pode errar. Ele não muda a partida.
- Não há login: quem tem o código da partida pode jogá-la. As partidas somem depois de sete dias paradas.
- O Redis tem uma instância só. Em produção, eu usaria um serviço gerenciado, com senha e TLS.
- A busca usa métodos internos do chess.js, porque a API pública é lenta para isso. A versão está fixa e
  um teste compara os dois caminhos.

## Licença

Código sob a licença [MIT](LICENSE). As peças são de Colin M.L. Burnett (Cburnett), do
[Wikimedia Commons](https://commons.wikimedia.org/wiki/Category:SVG_chess_pieces/Standard_transparent),
usadas sob a licença BSD de 3 cláusulas; o texto está em
[`web/public/pecas/LICENCA.txt`](web/public/pecas/LICENCA.txt).

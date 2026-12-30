# Xadrez online

Xadrez no navegador, de três jeitos:

- **Com um amigo:** você manda um link de convite e os dois jogam com relógio.
- **Adversário online:** o servidor junta duas pessoas que escolheram o mesmo tempo.
- **Contra a IA:** quatro níveis. Um motor de xadrez escrito no projeto calcula os lances bons; o
  **Grok, da xAI**, escolhe entre eles e comenta a escolha em uma frase. Sem chave de IA, joga só o motor.

No fim de qualquer partida, a **análise** dá uma nota a cada lance, explica o motivo e estima o rating de
cada jogador.

É um projeto de estudo sobre Docker, Kubernetes e o uso de um modelo de linguagem com limites claros.

![Análise de uma partida online: sacrifício de dama classificado como brilhante](docs/tela.png)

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

O que acontece em cada lance contra a IA:

1. A tela manda o lance por HTTP. O servidor confere se é legal com o chess.js, grava e responde.
2. A réplica que recebeu o lance reserva a vez da IA no Redis e chama o motor.
3. O motor dá uma nota a cada lance possível. O nível define até onde ele calcula e quais lances
   viram candidatos.
4. O Grok recebe a posição e os candidatos, escolhe um e escreve o comentário.
5. O lance é gravado, e o Redis avisa todas as réplicas. A que tem o WebSocket aberto atualiza a tela.

Entre duas pessoas é mais simples: a réplica confere a chave de quem joga, a vez, o relógio e o lance,
grava, e o Redis avisa a réplica do adversário. Os dois jogadores podem estar em pods diferentes.

| Pasta | Conteúdo |
| --- | --- |
| `api/src/game` | regras, partidas online e relógio, candidatos da IA e análise |
| `api/src/engine` | motor: busca, avaliação e worker thread |
| `api/src/ai` | cliente do Grok e conferência da resposta |
| `api/src/store` | armazenamento, em memória ou no Redis |
| `api/src/routes` | HTTP, WebSocket e probes |
| `web/src` | tela em React |
| `k8s` | manifestos: `base`, ambiente local em `overlays/local` e servidor em `overlays/servidor` |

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

### Em um servidor k3s

`k8s/overlays/servidor` é a configuração para um servidor pequeno, dividido com outros sistemas: HTTPS com
cert-manager, teto de CPU e memória para o namespace e prioridade baixa, para o xadrez nunca tirar recursos
dos vizinhos. Sem chave do Grok, a API também fica sem acesso à internet. Troque o domínio no
`kustomization.yaml` antes de usar. O CI testa essa configuração em um cluster ARM64.

## Como a análise dá as notas

O motor avalia cada posição e a nota vira chance de vitória, com a
[fórmula publicada pelo Lichess](https://lichess.org/page/accuracy). O que conta é quanta chance o lance
jogou fora: perder um peão em posição igual pesa, com uma dama a mais quase não muda nada.

| Nota | Quando aparece |
| --- | --- |
| Brilhante | é o melhor lance, entrega uma peça e a partida ainda não estava ganha de outro jeito |
| Melhor lance | nenhum outro recebeu nota maior |
| Bom | perde menos de 5 pontos de chance de vitória |
| Ruim | perde de 5 a 10 |
| Erro | perde de 10 a 20 |
| Erro grave | perde 20 ou mais |
| Chance perdida | o adversário tinha acabado de errar e o lance não aproveitou, sem entregar nada |

A explicação sai de fatos da posição, não de um modelo de linguagem: qual lance era melhor, o que ele
tomava, como a avaliação mudou e qual é a resposta do adversário.

### Rating estimado

A estimativa usa a chance de vitória perdida, em média, por lance. A fórmula foi ajustada com 764 atuações
em partidas públicas do Lichess, de jogadores entre 431 e 2567, avaliadas pelo motor do projeto.

É uma aproximação grosseira, e a tela avisa. Quem tem rating maior erra menos, mas uma partida só diz pouco:
em validação cruzada, o erro médio foi de 340 pontos, contra 356 de um chute fixo. O motor também não
entende sacrifícios longos, então quem ataca assim pode receber menos do que merece. Quem fez menos de dez
lances não recebe estimativa.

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

**Relógio sem temporizador.** A partida guarda a hora em que a vez começou, e qualquer réplica faz a
conta. Quando um relógio zera, a tela pede a conferência ao servidor, que decide. Assim um pod que cai
não leva nenhum relógio junto.

**Fila no Redis.** Procurar adversário e entrar na fila é um script só, então duas réplicas nunca chamam
a mesma pessoa. Quem fecha a página deixa de renovar a espera e sai da fila em 45 segundos.

**Uma chave por jogador.** O link do convite só serve para entrar. Depois disso, cada lance leva a chave
de quem joga, e o servidor guarda apenas o hash dela.

**Análise em blocos.** A tela pede oito lances por vez, com três pedidos em paralelo, e as réplicas dividem
o trabalho. Cada posição pronta fica no Redis. A análise roda em outra thread, para não atrasar a IA, e só
abre quando a partida termina, senão seria cola.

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

- **API:** regras, motor, armazenamento, partida completa por HTTP, duas pessoas em réplicas diferentes,
  relógio, fila de adversários, notas da análise em partidas conhecidas, WebSocket, limite por IP e cada
  tipo de falha da IA, com um provedor falso.
- **CI:** tudo isso com um Redis de verdade, validação dos manifestos, o Compose e um cluster kind. No
  cluster, `scripts/smoke.mjs` joga contra a IA e entre duas pessoas pelo Ingress e
  analisa a partida; depois o CI troca todos os pods da API e a mesma
  partida continua.

Os testes não chamam o Grok de verdade, porque isso exigiria uma chave paga no CI.

## Limitações

- O motor é simples: não tem livro de aberturas nem tabelas de finais, e não enxerga repetição de lances.
  Os nomes dos níveis não correspondem a um rating.
- O comentário do Grok pode errar. Ele não muda a partida.
- A análise calcula três lances à frente. Ela pega peças entregues e mates curtos, mas não planos longos, e
  pode discordar de motores fortes como o Stockfish.
- Não há login nem rating. A chave da partida online fica no navegador: em outro aparelho, não dá para
  continuar. Nas partidas contra a IA, quem tem o código pode jogar. As partidas somem depois de sete dias paradas.
- O Redis tem uma instância só. Em produção, eu usaria um serviço gerenciado, com senha e TLS.
- A busca usa métodos internos do chess.js, porque a API pública é lenta para isso. A versão está fixa e
  um teste compara os dois caminhos.

## Licença

Código sob a licença [MIT](LICENSE). As peças são de Colin M.L. Burnett (Cburnett), do
[Wikimedia Commons](https://commons.wikimedia.org/wiki/Category:SVG_chess_pieces/Standard_transparent),
usadas sob a licença BSD de 3 cláusulas; o texto está em
[`web/public/pecas/LICENCA.txt`](web/public/pecas/LICENCA.txt).

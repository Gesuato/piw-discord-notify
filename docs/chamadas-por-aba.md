# O que o script pede ao jogo, por aba

Levantado em 26/09/2026 (v3.14.0) para responder "quantas chamadas cada funcionalidade faz e quando".
`socket` = mensagem pelo WebSocket do jogo (barata, o próprio cliente faz o tempo todo); `REST` = chamada
HTTP à API do jogo com o token da conta; `público` = arquivo estático sem token.

Regra do jogo desde 26/09/2026 (anúncio colado pelo usuário): **não** comprar/vender no NPC Mark, vender
Pokémon, usar o Mercado Global nem o Depot **durante a hunt**. Por isso toda venda/compra é uma
**viagem à cidade** (aba Sistema): sair da hunt → cidade → tarefas → voltar.

## Sempre ligado (qualquer aba)

| O quê | Como | Quando |
|---|---|---|
| Estoque de bolas | `balls-get` (socket) | a cada 5 min e 1,5 s após cada captura (só com alerta/compra de bolas ligado) |
| Lista de Pokémon (time, IV, box) | `pokes-get` (socket) | a cada 5 min e após cada captura (nível/rota, venda de Pokémon ou rota de captura ligadas) |
| Aviso no Discord | webhook (fora do jogo) | por evento |

## 🔔 Avisos

| O quê | Como | Quando |
|---|---|---|
| Detalhes da captura (IV/qualidade) | chega sozinho no `poke-delta`; `pokes-get` só se o delta vier incompleto | por captura |
| Cadeado no avisado | `POST /api/game/pokemon/lock` (REST) | por captura que passou nos filtros, se ligado |
| Depósito da família | `family-action` (socket) | idem, se ligado |

## 🛒 Compras

| O quê | Como | Quando |
|---|---|---|
| Compra de bolas | viagem à cidade → `GET /api/game/shop` + `POST /api/game/shop/buy` (REST) | uma vez por episódio de estoque abaixo do limite (bola zerada some do frame `balls`; vale 0) |
| Mochila (poções/revives) | `inv-get` (socket) | a cada 5 min, 4 s após o socket e no Salvar (só com refil ligado) |
| Refil de poção/revive (v3.21.0) | viagem à cidade → `GET /api/game/depot` + `GET /api/game/shop` + `POST /api/game/shop/buy { itemId, qty }` (REST) | uma vez por episódio abaixo do limite; carona em toda viagem enquanto estiver abaixo |

## 🌐 Mercado (v3.53.1)

| O quê | Como | Quando |
|---|---|---|
| Comprado → família (v3.59.0, `marketToFamily`) | viagem à cidade → tarefa `guardar` (`family-action item deposit` pelo socket) com os itens dos pedidos como lista da família (reserva 0) | carona `guardar` enquanto houver compra de item ainda não guardada (`pgDiscordNotifyMarketFamily`); sem outra tarefa, a viagem sai só para isso quando o relógio vence |
| Mercado Global (v3.53.0) | `GET /api/game/market?category=All` (v3.53.4; `Items` deixava bolas, pedras e TMs de fora) + `POST /api/game/market/action { action:'buy-stack', ... }` (REST, SEM viagem: o jogo deixa comprar na hunt); `GET /api/game/diamonds` antes de cada leitura com pedido em diamantes | intervalo sorteado em `marketEveryMin`–`marketEveryMaxMin` (padrão 3 min fixo) enquanto houver pedido pendente; 8 s após a carga; no Salvar; botão "Conferir agora"; 429 = espera 10 min |

## ⚡ Fast Buy (v3.87.0)

| O quê | Como | Quando |
|---|---|---|
| Compra na hora | viagem à cidade (tarefa `fastbuy`, primeira da viagem, sem esperar o intervalo mínimo) → `set-city cerulean` → `GET /api/game/shop` (gold) + `GET /api/game/diamonds` → `GET /api/game/market?category=All` → `POST /api/game/market/action { action:'buy-stack', ... }` do mais barato para o mais caro; relê o mercado até 4x se um anúncio sumiu no meio | só pelo botão "⚡ Comprar agora" (fora de hunt: na hora) |

## 💰 Venda

| O quê | Como | Quando |
|---|---|---|
| Mochila (lista do bloco "Mochila" e carga da viagem, v3.55.0) | `inv-get` → frame `inventory` | 4,5 s após o socket, a cada 5 min com a venda ligada, ao abrir o painel e no botão "Ler mochila" (mínimo 20 s entre pedidos); `field-kill` soma os drops até o próximo frame |
| Itens (regra "todo drop comum" + marcados − exceções, v3.55.0) | viagem → `GET /api/game/depot` + `GET /api/game/item/lock` + `POST /api/game/shop/sell` (decisão por item na cidade, pela mochila real) | vencido o intervalo (10–15 min sorteado, configurável) ou de carona em qualquer viagem com algo a vender |
| Pedras de evolução marcadas (v3.54.0) | mesma viagem, depois do Mark → `set-city shopping` (se a viagem foi a outra cidade) + `GET /api/game/flint` + `POST /api/game/flint/sell { itemId, qty }` por pedra + `inv-get` | junto com os itens (o Mark não compra pedras; o Stone Researcher fica só no Shopping) |
| Pokémon fora do time | viagem → `POST /api/game/pokemon/sell` (lotes de 50; lote recusado vira um por um) | vencido o intervalo (10–15 min sorteado, configurável) |
| Catálogo de itens | `GET /game/items.json` (público) | uma vez por carga |

Uma viagem faz tudo que estiver pendente; quem já tem o que vender/comprar vai junto ("carona"), mesmo
sem ter vencido o próprio intervalo. Intervalo mínimo entre viagens: 3 min (configurável).

## ⚔ Treino

| O quê | Como | Quando |
|---|---|---|
| Troca de líder | `poke-summon` (socket) + `pokes-get` para confirmar | quando o líder chega ao nível |
| Troca de hunt da rota | `leave-hunt` + `enter-hunt` + `pending-get` (socket) + `hunt-resume` sintético só para a tela | quando o time chega ao nível da etapa |
| Evolução | `GET /api/game/evolve?capturedId` + `POST /api/game/evolve { capturedId, useStone:true, destId? }` (REST, na viagem; `set-city cerulean` se a viagem foi para outra cidade) + `pokes-get`; pedra faltando (v3.39.0): `GET /api/game/depot` + `POST /api/game/depot/move { itemId, dir:'withdraw' }` e/ou `family-get` + `family-action { action:'item', dir:'withdraw', itemId, quantity }` | quando um Pokémon do time chega ao nível de evolução |
| Poke Slot Machine | `GET /api/game/golden-stars` (REST); na viagem: `POST .../roll { slot }` + `POST .../pick { slot, speciesId }` (`set-city shopping` se a viagem foi para outra cidade) | leitura quando um roll grátis/estrela vence ou a cada 30 min; roll e escolha só na viagem, com slot pronto |
| Ginásios | `GET /api/game/gyms` (REST); na viagem: `POST /api/game/gyms/challenge { gymId, mode:'badge' }` + `POST /api/game/gyms/bonus { gymId }` | leitura quando um cooldown/prazo de bônus/espera por derrota vence ou a cada 30 min; desafio e resgate só na viagem, com ginásio pronto |

## 🚀 Invasão (v3.50.0)

| O quê | Como | Quando |
|---|---|---|
| Energia Vermelha | `invasion-energy-get` (socket) | 4 s após o socket, 2–5 s após cada `invasion-state` com entrada aberta e antes de decidir a entrada (energia nunca lida ou com mais de 15 min) — só com a invasão ligada ou rodada em andamento |
| Entrar na invasão | `leave-hunt` + `field-teleport-city` sintético (tela) ou `set-city`, depois `enter-hunt { slug:'rocket_cerulean' }` + `pending-get` + `hunt-resume` sintético (socket) | uma vez por janela (hora par de Brasília), 20 s depois da abertura, se a hora está na lista, a energia passa da reserva e nada está em andamento |
| Fim da rodada | `invasion-end` (chega sozinho); volta = `leave-hunt` + `set-city cerulean` (+ `joy-heal` se o time caiu) + `enter-hunt` da hunt de origem | por rodada; sem `invasion-end`, 1 min fora da hunt ou 90 s depois do fim da janela |
| Officer Jenny | `GET /api/game/officer-jenny` (REST) a cada 2 h e após cada rodada; na viagem (Shopping): `set-city shopping` + `POST .../officer-jenny/exchange { offer }` por troca + `inv-get` + `balls-get` | só com a troca ligada e oferta escolhida; troca enquanto saldo − reserva ≥ custo (máx. 20 por viagem; outfit 1x) |

## 📖 Profissão (rota de captura)

| O quê | Como | Quando |
|---|---|---|
| Hunts e espécies | `GET /api/game/map-markers` + `GET /game/creatures.json` (públicos) | uma vez por carga |
| Pokédex (capturadas) | `GET /api/game/pokedex` (REST) | ao ligar e após cada captura (mín. 30 s) |
| Profissão (rank) | `GET /api/game/professions` (REST) | ao ligar, no "Atualizar Pokédex"/"Atualizar profissão" e, com o rank up ou a rota ligados, a cada 2 min (1 min com a rota) e 5 s após cada captura da rota (v3.52.0) |
| Rank up da profissão (v3.52.0) | `GET /api/game/depot` + `POST /api/game/depot/move { itemId: 59195, dir:'withdraw' }` + `family-get`/`family-action item withdraw` (socket) + `POST /api/game/professions/rankup {}` | só na viagem à cidade (tarefa `profissao`): urgente com `ok` (3 por rank, 5 min) ou só faltando pictures que a família tem; carona quando só faltam pictures |
| Rota da profissão (v3.52.0) | `leave-hunt` + `enter-hunt` + `pending-get` (socket) | a cada troca de tipo que falta derrotar (tique de 1 min) e na volta |
| Troca de hunt | `leave-hunt` + `enter-hunt` + `pending-get` (socket) | a cada espécie capturada |
| Bola automática | `catch` (socket) | quando a espécie da vez entra na fila, se ligada |

É a aba que mais gera tráfego enquanto está ligada: cada captura vira uma troca de hunt e uma leitura
da Pokédex. Fora disso, nada.

## ⚙ Sistema

| O quê | Como | Quando |
|---|---|---|
| Guardar na cidade | na viagem: `GET /api/game/depot`, `POST .../depot/move` por item; `family-get` + `family-action` (item/poke) + `pokes-get` | só dentro de uma viagem à cidade, como última tarefa |
| Clã | `GET /api/game/clans` (REST) + `inv-get` (socket); na viagem: `POST /api/game/convert`, `POST .../clans/rankup`; 1x: `POST .../clans/change` (entrar) | a cada 2 min (1 min com "Caçar o que falta"); só com o Clã ligado |
| Daily Kill | `GET /api/game/daily-kill` (REST); `POST .../claim` na meta; com "sozinho": `POST .../pick` (1x por dia, sem missão escolhida; só missão com hunt nas regiões aceitas, padrão kanto + outland), `poke-summon` na ida e na volta | a cada 30 s na hunt da missão, 2 min fora dela; só com a Daily ligada |
| Daily Gift | `GET /api/game/daily` (REST); `POST /api/game/daily` quando liberado; depois `GET /api/game/gifts` + `POST .../gifts/{id}/claim` (só o do dia, tudo ou nada, conforme a opção) | a cada 30 min (5 min enquanto o dia não liberou); só com o Daily Gift ligado |
| Breeding (v3.29.0) | `GET /api/game/breeding?action=center` (REST) a cada 2 min; `?action=quote` quando há comida no box; `family-get` (socket) a cada 10 min; na viagem: `family-action` withdraw, `pokes-get`, `quote` ×2, `POST breeding { action:'breed' }`; `POST { action:'hatch' }` quando o ovo fica pronto | só com o módulo ligado |
| Guild (v3.31.0) | `guild-get` (socket) 6 s após o socket, a cada 30 min, até 30 s após `guild-dirty`, até 1x/5 min por drop do item do tributo; `guild-action donate`/`tribute` quando o frame mostra espaço (1 h de pausa por erro); rota (v3.32.0): `leave-hunt`/`enter-hunt` pelo `switchHunt`, `GET /api/game/fishing-tier` (10 min de cache) + `POST { tierId }` antes de pescar | sempre lê; só age com a aba ligada |
| Farm por lista (v3.33.0, aba 🎒) | `GET /api/game/map-markers` + `GET /game/creatures.json` (públicos, 1x por carga) para achar a hunt do monstro; `leave-hunt`/`enter-hunt` pelo `switchHunt` a cada etapa e na volta; conta os drops pelo `field-kill` que já chega | tique de 1 min; só com a aba ligada e lista não vazia |
| Recarga do painel | reload da página + `enter-hunt` na volta | intervalo configurável |
| Viagem à cidade | `leave-hunt`, `field-teleport-city` sintético (tela), `set-city` se a tela não viajar, tarefas, `enter-hunt` + `hunt-resume` sintético | quando há venda/compra pendente |

## Ideias para pedir ainda menos (não feitas)

- Sortear os timers de 5 min por conta, para os 4 painéis não baterem juntos.
- Juntar `balls-get`/`pokes-get` pós-captura numa leitura a cada 10 s durante a rota de captura.
- Daily: ler só depois de um abate da espécie da missão, com mínimo de 1 min.
- Pausa de descanso sorteada (5–15 min a cada 1–2 h) e janela de sono.

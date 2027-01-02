# CLAUDE.md

Orientações para o Claude Code ao trabalhar neste repositório.

## O que é este projeto

Userscript único (`piw-discord-notify.user.js`) que notifica um webhook do Discord quando o
jogador captura um Pokémon no Poke Idle World (https://poke.idleworld.online/play). O alvo
principal é o injetor de scripts do **PokeGrid** (app Electron, https://github.com/soufoka/PokeGrid),
com compatibilidade secundária com Tampermonkey. Não há build, dependências nem testes
automatizados — é um arquivo JS vanilla, IIFE, sem módulos.

## Restrições do ambiente de injeção (PokeGrid) — IMPORTANTES

Estas regras vêm do código-fonte do PokeGrid (`index.html`, funções `injectScripts`/`runUS`):

- **Injeção acontece no `dom-ready` do webview**, NUNCA em `document-start`. O cabeçalho
  `@run-at` é ignorado (só `@name`, `@version` e `@author` são lidos do bloco `==UserScript==`).
  Consequência: o WebSocket do jogo pode já estar aberto quando o script roda. Por isso o
  script intercepta TANTO o construtor `WebSocket` quanto `WebSocket.prototype.send` (este
  último descobre sockets pré-existentes). Não remover nenhuma das duas frentes.
- O código é embrulhado em `(async function(){ ... })()` pelo PokeGrid — `return`/`await` no
  topo funcionam, mas nada fica no escopo global a menos que se atribua a `window`.
- **Uma execução por documento** (marcada em `window.__pgUS`) — reinjeções por navegação SPA
  não rodam o script de novo no mesmo documento.
- Scripts nunca são injetados em telas de login/cadastro.
- O download por URL só aceita `github.com` e `raw.githubusercontent.com` (Gist NÃO funciona).
  O link de instalação é o blob do GitHub: o PokeGrid converte para raw sozinho.
- Cada painel do PokeGrid é um `<webview>` com partição própria (`persist:conta1..4`) —
  `localStorage` é **por painel**; a config do usuário não é compartilhada entre painéis.

## Fatos sobre o jogo (confirmados via piwdex e poke-standalone-scripts, set/2026)

- Comunicação por WebSocket (URL contém `/ws`) com mensagens JSON puras `{type, ...}` — não é
  socket.io, não há prefixo numérico.
- `pending` → `{ type:'pending', list:[{ id, pokeId, name, level, shiny, at }] }`. Fila de Pokémon
  capturáveis, chega a cada abate e SUBSTITUI a anterior. `pokeId` é a espécie; `id` é o pendingId.
- `catch-result` → `{ type:'catch-result', success, speciesName, shiny, ballName, pendingId?, auto? }` (desde 18/10/2026 vem também
  `row`, `col` — posição no grid; o script não usa).
  Não traz nível — o script cruza com a última fila `pending`. `auto: true` = autocatch VIP
  (também conta como captura). Falha vem com `success: false`; cooldown vem como `catch-cooldown`.
- No sucesso também chega `poke-delta` (CONFIRMADO no log em 23/09/2026) com o indivíduo completo:
  `poke.{ id, speciesId, name, level, shiny, team, slot, leader, starter, sellValue, looktype, xp: 0,
  hp, maxHp, type1, type2, stats{hp,atk,def,spAtk,spDef,speed}, quality, ivTotal, power,
  hasEvolution, evolveNeedLevel, evolvesToName }`. É a fonte primária de IV/qualidade do script.
- Nomenclatura na mensagem: o jogo exibe `ivTotal` como **"Poder X/192"** (o usuário confirmou); o
  campo `power` do payload é outra coisa (sistema "Power" da pokepedia) e NÃO é mostrado, para não
  confundir. A pokepedia chama o valor por atributo de "Growth".
- IV e qualidade do indivíduo SÓ existem no frame `pokes` (resposta a `{type:'pokes-get'}`):
  `list[]` com `id, speciesId, name, level, shiny, team, ivTotal (0..192), quality (multiplicador
  1.0/1.3/1.7...), power, xp, stats{hp,atk,def,spAtk,spDef,speed}`. Faixas oficiais de qualidade:
  <1.0 Weak, 1.0 Common, 1.1 Uncommon, 1.3 Rare, 1.5 Epic, 1.7 Legendary, 2.0 Mythic, 3.0 Ancient,
  4.0 Divine (fonte: poke.idleworld.online/pokepedia/systems/quality via piwdex `src/lib/rarity.ts`).
- Fluxo do script para IV/qualidade (módulo `// ---- IV e qualidade do indivíduo capturado`, teste
  `node test/details.test.js` via `loadDetailsModule`): `catch-result` ok → espera até 20 s
  (`DETAILS_TIMEOUT_MS`) por `poke-delta`, que normalmente chega no mesmo segundo, MAS em 02/10/2026 o
  jogo lento mandou 5–8 s depois e, com a espera antiga de 4 s, o aviso saía "sem dados de qualidade"
  (sem filtro) — não voltar a encurtar. Plano B: sem delta em 4 s (`DETAILS_POKES_MS`) ou delta sem
  `ivTotal`/`quality`, envia `pokes-get` e casa o recém-capturado na lista `pokes` pelo `id` do delta ou,
  senão, pelo ÚNICO indivíduo novo da espécie (`xp === 0`, sem delta visto em `seenDeltaIds`, ausente do
  frame `pokes` anterior à captura); 0 ou 2+ candidatos = segue esperando (nunca chuta o IV de outro
  exemplar). Delta de líder/time (`xp > 0`) não fecha a fila. Estourou: com filtro de qualidade ligado NÃO avisa
  (v3.24.6, pedido do usuário; fica no log `decisao`); sem filtro nenhum, avisa sem os campos com ⚠ no embed
  (`info.detailsTimeout`). v3.24.4: o jogo também manda o `poke-delta` ANTES do `catch-result` (mesmo
  ms, visto em 02/10/2026 16:50Z): delta novo sem captura esperando fica em `pendingDeltas` por 3 s
  (`DETAILS_PRE_MS`) e a captura que chegar o pega na hora (log `poke-delta-antes`). Não existe "órfã" (delta
  depois do timeout ia para a captura encerrada): nesse cenário ela roubava o delta da captura seguinte.
  v3.24.5: o delta de UMA captura pode nunca vir (17:34:11Z); o par delta↔captura é pelo TEMPO (captura mais nova
  com menos de `DETAILS_PAIR_MS` 1,5 s), e só sem captura recente o delta é tratado como atrasado e vai para a mais
  antiga. Com FIFO puro, um delta perdido deslocava todos os seguintes para a captura errada. Hoje o servidor também
  NÃO responde ao `pokes-get` durante a hunt (15 pedidos sem frame `pokes`); o plano B só vale quando responde. Na hunt o
  frame `pokes` só chega por conta do servidor quando o líder sobe de nível (log `time` a cada level up nas contas 1–3,
  04/10/2026); na cidade o `pokes-get` é respondido (`venda-pokes-lista { fresca: true }`). v3.27.1: com venda de Pokémon
  ligada e lista nunca lida (`pokeSellListUnread`), `tripAugment` leva a tarefa `pokes` só para ler a lista na cidade —
  antes a conta4 (líder parado de nível na hunt de Phanpy) ficava "Time ainda não lido" e sem vender para sempre.
  v3.27.2: sem venda mas com outro módulo usando a lista (`pokesListUsed`, mesmo gate do `requestPokes`), a viagem leva a
  tarefa `time` (só `pokeSellRefreshList`, nunca vende); `set-city` mandado pela mão do usuário (fora da viagem) pede a lista
  3 s depois (`pokesOnSetCity`); o frame `pokes` entra no log como `pokes-frame { total, time, hunt }` e todo `pokes-get`
  tem `motivo` (botão, cidade, delta atrasado). Conta4 em 04/10/2026: líder Golem lv 346 com 396 XP/abate — nunca sobe.
  CAUSA REAL (confirmada em 04/10/2026): o servidor NÃO manda o frame `pokes` quando o box está grande demais (conta4 com
  centenas de Phanpy sem vender): nem ao carregar, nem ao `pokes-get` na cidade, sem frame `error`; os outros painéis recebem
  em < 0,5 s. Depois que o usuário vendeu os Pokémon na mão, a lista voltou a chegar. Não há REST para a lista (a tela do
  jogo usa o mesmo `pokes-get`). Sintoma: "Time ainda não lido" + `pokes-get` com `enviado: true` e nenhum `pokes-frame`.
  DEFESAS (v3.28.0, módulo `// ---- Box` dentro da venda de Pokémon, aba Venda → "Avisar com box acima de", `cfg.boxAlertAt`
  padrão 200, 0 = desligado): (1) `boxEstimate()` = total do último frame + capturas (`boxNoteCapture`, chamado em
  `handlePokeDelta` para xp 0) − vendidas; no limite `boxCheck` pede `tripRequest('pokes')` e avisa 1x/h (`box-alerta`);
  `boxMaxSeen` = maior lista lida (log `box`). (2) `pokesNoteSilent` conta pedidos na cidade sem frame (refresh da viagem e
  chegada manual); 2 seguidos = alerta `pokes-mudo` 1x/h. (3) Plano B: `captureQueue` (dados do `poke-delta`, chave
  `localStorage.pgDiscordNotifyBox`, máx. 3000) — `runPokeSellCycle` sem lista fresca soma `pokeSellQueueCandidates`
  (mesmas regras, ≥ 2 min pelo `at`, nunca quem `lockPokemon` travou via `boxNoteLocked`); o frame poda a fila para quem
  ele mostra como vendável; a venda tira da fila. Nunca exportar a fila (é da conta). Teste: `node test/pokesell.test.js`.
- Cliente envia `{ type:'catch', pendingId, ballId }` para capturar.
- `balls` → `{ type:'balls', counts:{ '<ballId>': qty } }`, resposta a `{ type:'balls-get' }`. O frame OMITE as bolas
  zeradas (CONFIRMADO em 26/09/2026: a Ultra Ball some de `counts` ao acabar); use `ballQty(id)` (ausente = 0 depois
  do 1º frame), nunca `ballCounts[id]` direto — a compra automática ficou muda por isso até a v3.13.6. IDs:
  Poke Ball 1, Great Ball 2, Super Ball 3, Ultra Ball 4, Idle Ball 6. O `catch-result` traz `ballId`
  e `ballName` da bola em uso (o script usa isso como bola "automática" do alerta de estoque).
- Troca da bola do Auto-Catch (v3.97.0, aba Compras → 🔁 Bola do Auto-Catch, `cfg.ballSwitchEnabled`/`ballSwitchFirst` (padrão 6 Idle
  Ball)/`ballSwitchSecond` (padrão 4 Ultra Ball); módulo `// ---- Troca da bola do Auto-Catch` dentro do recorte do `loadBallsModule`;
  pedido do usuário em 25/12/2026, conta2: "switch de pokebola quando acabar a Idle Ball; voltar para a Ultra Ball"; bundle de
  25/12/2026, formatos ainda NÃO vistos no log — `autohelper-campos`, `bola-troca`): o Auto-Catch VIP do jogo NÃO troca sozinho (bola
  zerada = para, a janela ⚙️ Auto Helper mostra `ballGoneWarn`). Estado: `autohelper-get` (socket) → frame `autohelper { isVip, autoCatch,
  autoCatchBallId, autoCatchNames, autoCatchShiny, autoCatchShinyBallId, balls[{ id, name, quantity, infinite }], autoPotion,
  autoPotionThreshold, autoPotionItemId, potions[], pokeCount, pokeCapacity }`; troca: `POST /api/game/auto-helper { autoCatchBallId }`
  (campos parciais; devolve o estado) + `autohelper-refresh` no socket, como a tela. `ballSwitchCheck` (em todo frame `balls` e
  `autohelper`): preferida com estoque = ela; zerada = a reserva; preferida de volta = volta; sem as duas, sem VIP ou com o Auto-Catch
  desligado NÃO mexe (nunca liga o Auto-Catch nem toca na bola do shiny). `catch-result { auto: true }` corrige a bola em uso
  (`ballSwitchOnCatch`); mesma troca de novo só depois de 1 min (5 min após erro). Com a troca ligada o `balls-get` roda mesmo com o
  alerta desligado e também depois de captura que falhou. Sem aviso no Discord (só log e status no painel). Casos 6 do `test/balls.test.js`.
- Refil de poções e revives (v3.21.0, aba Compras, módulo `// ---- Refil de poções e revives` entre a compra de bolas e a
  venda de drops): mochila pelo frame `inventory` (`supplyOnInventory`, ausente = 0 depois do 1º frame), compra na viagem
  (tarefa `suprimentos`, `supplyCityWork`) com `POST /api/game/shop/buy { itemId, qty }` via `buyFromShop('item', ...)`
  (confirmado no bundle em 29/09/2026; bolas usam `buyFromShop('ball', ...)` com `{ ballId }`). Ids: poções 200–204,
  Revive 205 (SAIU da loja do jogo em 14/12/2026; removido da lista na v3.87.1 — config com 205 vira Max Revive 206 DESLIGADO, sem trocar
  sozinho para o item caro), Max Revive 206. Limite 0 = compra quando acabar. Uma viagem pedida por episódio (`supplyAttempted`).
  v3.87.1: resposta "não está à venda na loja" = o item sai do refil por 24 h (`supplyIsUnsold`, `localStorage.pgDiscordNotifySupplyUnsold`,
  log `refil-fora-da-loja`): antes a carona do `supplyLow` levava a conta à cidade a cada ~4 min para tentar de novo (4 contas, 14/12/2026).
- Mercado Global (v3.53.0, aba própria 🌐 Mercado desde a v3.53.1 (`TABS` id `mercado`, badge e linha do resumo próprios), `cfg.marketEnabled`/`marketList [{ item, qty, max, cur:'GOLD'|'DIAMONDS', got }]`/`marketEveryMin`–`marketEveryMaxMin` (sorteado,
  v3.53.1)/`marketKeepGold`/`marketKeepDiamonds`; módulo `// ---- Mercado Global` entre o Refil e a Venda de drops; bundle de 03/11/2026; LISTA confirmada no log em 03/11/2026 16:50Z (conta1: id da pilha
  `st:item:59195:5000:GOLD`, `ids`, `sellers`, `category`, `belowNpc`), resposta do buy-stack ainda NÃO vista): pedido do usuário em 03/11/2026 ("comprar um certo item caso o preço seja x"; o jogo
  DEIXA usar o Mercado Global durante a hunt, então NÃO passa pela viagem; só VIP). `GET /api/game/market?category=All` (v3.53.4: as categorias
  da janela são All | Items | Stones | TMs | Poke Balls | Diamonds | Pokemon — com `Items` as bolas/pedras/TMs ficavam de fora e "1 ultra ball
  300 gold" dava 0 anúncios em 4.295 lidos, teste do usuário em 03/11/2026 16:52Z; `catalog{ items[], balls[] }` [{ kind, refId, name }] também
  resolve nomes, `marketNoteCatalog` — o items.json público NÃO tem o Bronze Boss Token 70000, que o usuário quis comprar em diamantes; `_`/`-`
  no nome valem como espaço, `marketNameKey`) →
  `{ listings[{ id, kind:'item'|'ball'|'diamonds'|'pokemon', refId, name, price (por unidade), currency:'GOLD'|'DIAMONDS', quantity (pilha),
  ids?[] (anúncios agrupados), sellers? }], mine[{ id, quantity }], requests, myRequests, history, catalog }`; compra =
  `POST /api/game/market/action { action:'buy-stack', kind, refId, price, currency, quantity, ids }` (o que a janela manda para item/bola;
  resposta não vista: `ok:false` = nada, `bought` vale, senão conta o pedido). Linha do painel "quantidade item preço moeda"
  (`parseMarketLine`; ex. "1 poke ball 300 gold", 5.000/5k/1,5m; a MOEDA é obrigatória no fim — `gold` ou `diamantes` — e NÃO há
  "até": formato pedido pelo usuário na v3.53.2 ("o texto 1 Poke Ball até 300 é ruim"); "até"/"<=" antes do preço ainda são aceitos
  para listas antigas; sem moeda a linha é inválida), nome resolvido no `items.json` ou em
  `BALL_NAMES` (`marketResolve`). `marketScan` num intervalo sorteado em `marketEveryMin`–`marketEveryMaxMin` (padrão 3, fixo; 429 =
  espera 10 min): mais barato primeiro, na MOEDA do pedido, nunca o próprio anúncio (`mine`), reserva por moeda (`marketGold` vem do
  frame `balls`, que traz `gold`, e da resposta; `marketDiamonds` de `GET /api/game/diamonds` antes de toda leitura com pedido em
  diamantes), até 6 compras por leitura; `got` fica no cfg (`saveCfg`).
  `marketKeepsItem` tira os itens da lista da venda. v3.59.0 (pergunta do usuário em 10/11/2026, "por que o comprado não vai para a
  família?"): `cfg.marketToFamily` (aba Mercado, "Guardar o que comprar no depósito da família", padrão LIGADO) — os itens dos pedidos
  (kind `item`; bola não) entram no Guardar na cidade como lista da família com reserva 0 (`marketFamilyEntries` → `depositList` no
  módulo Guardar; `depositWanted` passa a valer só com isso); as outras travas (consumível, clã, profissão, guild, farm, boss, invasão)
  seguem. Compra de item ainda não guardada fica em `localStorage.pgDiscordNotifyMarketFamily` (fora do cfg; `marketFamilyNoteBought`/
  `marketFamilyDeposited`/`marketFamilyWanted`) e pede a carona `guardar` em `tripAugment`; `tripTasksFor` aceita viagem SÓ com o guardar
  (antes só ia no fim de outra tarefa). Desligado = comportamento antigo (fica na mochila, nunca vende). Casos: deposit.test 8,
  market.test 12, trip.test (último). Botões "Conferir agora" (vale desligado) e "Zerar contagem". v3.53.3:
  "🧾 Últimas compras" na aba (compras e falhas, 30 por conta, em `localStorage.pgDiscordNotifyMarket` — FORA do cfg, não entra no
  Exportar/Importar; `marketHistAdd`/`marketHistory`; botão "Limpar últimas compras"). Logs
  `mercado-campos`, `mercado`, `mercado-compra`, `mercado-erro`, `mercado-zerado`. Teste: `node test/market.test.js` (`loadMarketModule`).
  v3.102.0 (pedido do usuário em 02/01/2027: "sempre comprar Bronze Boss Token se o preço for x ou menor, sem limite de quantidade"):
  `tudo`/`sempre` no lugar da quantidade (`tudo Bronze Boss Token 8m gold`) = pedido SEM LIMITE (`{ all: true, qty: 0 }`, `marketAll`;
  chave `…|tudo`): nunca conclui (`marketEntryDone` falso), compra todo anúncio até o preço a cada leitura (ainda 6 compras por leitura);
  o único freio é a reserva — pedido sem limite em gold lê `GET /api/game/shop` antes e NÃO compra com saldo desconhecido
  (`ofertas[key].semSaldo`). O Fast Buy ignora `all` do `parseMarketLine` (tem o `tudo` dele). Caso 15 do `test/market.test.js`.
  v3.103.0 (usuário em 02/01/2027: "tudo Diamantes 12000000 gold"): diamante vale como item da lista (`marketIsDiamondName` →
  `marketResolve` devolve `{ kind:'diamonds', refId:null }`; anúncio `kind:'diamonds'` em GOLD, `buy-stack` com o refId do anúncio;
  linha em diamantes = erro "só se compra com gold"). Caso 16 do `test/market.test.js`.
  v3.103.1 (usuário em 02/01/2027, compra de 8 tokens em diamantes sem saber de qual linha veio: "precisamos trackear de onde veio as
  coisas"): a linha do pedido (`marketLineText(e)`) vai em `mercado-compra { linha }`, nas "Últimas compras" (`h.linha`, registro que
  dura: o log de 200 eventos perde a compra em ~1 h) e no aviso ("↳ pedido da lista: …"); Salvar com a lista mudada = log `mercado-lista`.
  v3.69.0 **Revenda em ciclo** (pedido do usuário em 04/12/2026: "compro Boss Token por 1 diamante, vendo por 109.999.999 gold, compro
  diamante a ~7.000.000 gold e compro mais token, em loop"): bloco "🔁 Revenda em ciclo" da aba Mercado, `cfg.marketFlipEnabled`/
  `marketFlipItem`/`marketFlipBuyMax` (diamonds por unidade)/`marketFlipSellPrice` (gold por unidade)/`marketFlipDiamondMax` (gold por
  diamond, 0 = não compra diamond)/`marketFlipKeep` (fica na mochila). Roda DENTRO do `marketScan` (mesmo relógio, mesma lista; o tique
  lê com o ciclo ligado mesmo sem pedidos): `marketFlipRun` 1) compra o item em DIAMONDS até o preço; 2) sobrou item barato → `GET
  /api/game/shop` (gold) e compra diamond (anúncio kind `diamonds` em GOLD) só o que falta, e SÓ com lucro (`marketFlipProfit` = venda × 0,97
  − buyMax × diamondMax > 0); repete 1; 3) mochila por `GET /api/game/depot` e `sell { kind, refId, quantity: 1, price, currency:'GOLD' }`
  v3.72.1 (pedido do usuário em 06/12/2026: "10 Boss Token = 10 ofertas, quero 1"): UM anúncio com toda a quantidade acima de `marketFlipKeep`
  (`MARKET_FLIP_LIST_MAX` 10.000). Preço é POR UNIDADE — confirmado no bundle de 06/12/2026: a janela manda `sell { quantity, price }`, mostra
  total = quantidade × preço e "preço/unidade" na confirmação (até a v3.72.0 era 1 unidade por POST, até 5 por leitura).
  (A v3.72.2 comprou diamond sem token barato até um estoque; o usuário pediu para VOLTAR a comprar diamond só o que falta — removido na v3.73.0.)
  v3.73.0 (pedido do usuário em 06/12/2026: "Boss Token por 8 milhões: comprar e colocar pelo preço do mercado"): `cfg.marketFlipBuyGold`
  (painel "Comprar também em gold por até", 0 = só em diamonds) — passo 2b compra o item anunciado em GOLD (de outros) até
  `marketFlipGoldCap` = min(teto, mínimo de venda × 0,97 − 1), nunca no prejuízo; depois o preço do anúncio é recalculado pelo mais barato
  que SOBROU − 1 (nunca abaixo do mínimo). `marketFlipReady` aceita só a compra em gold. Caso 13 do teste.
  Reservas `marketKeepGold`/`marketKeepDiamonds` valem; até 10 compras por leitura. `marketFlipKeepsItem` tira o item da venda no NPC e do
  guardar. Logs `mercado-ciclo { fase: compra|anuncio|fim|item }`, `mercado-ciclo-erro`; histórico da aba marca anúncios (`venda: true`).
  Caso 13 do `test/market.test.js`. v3.71.0 (pedido do usuário em 04/12/2026): o preço de venda do painel é o MÍNIMO — anuncia pelo menor
  anúncio de OUTRO jogador em gold − 1 (`marketFlipListPrice`), nunca abaixo do mínimo; sem concorrente = o mínimo. Anúncio já feito não é
  remarcado (não há cancelamento no script). Log `mercado-ciclo { fase:'anuncio', preco, piso, menorOutro }`.
  v3.91.0 **Aviso de venda** (pedido do usuário em 20/12/2026: "coloco itens manualmente à venda, quero aviso quando venderem"): bloco
  "💰 Minhas vendas" da aba Mercado, `cfg.marketSoldAlert` (padrão desligado). O GET da lista traz `history[{ id, at, bought, name, amount,
  price, currency, offer }]` (formato CONFIRMADO no log em 21/12/2026 04:54Z: `at` é texto ISO, 64 entradas, 53 vendas; a base saiu sem aviso; o aviso de uma venda nova ainda NÃO foi visto); `bought` falso = venda desta
  conta. `marketSoldCheck` (dentro do `marketScan`; o tique lê só com o aviso ligado, no mesmo intervalo): 1ª leitura = base sem aviso,
  depois cada venda nova avisa em `postWebhook('buy')` e entra em "Últimas compras" (`vendido: true`). Vistos em
  `localStorage.pgDiscordNotifyMarketSold` (fora do cfg; ligar no Salvar zera a base, `marketSoldReset`). Logs `mercado-vendas { fase:
  base|vendeu }`. Caso 14 do `test/market.test.js`.
- Fast Buy (v3.87.0, aba própria ⚡ Fast Buy (`TABS` id `fastbuy`), módulo `// ---- Fast Buy (v3.87.0)` logo antes da Interceptação do
  WebSocket, fora dos recortes dos harness; pedido do usuário em 13/12/2026: "viajar para Cerulean e em seguida para o mercado e comprar o
  que eu pedir; max price; sempre o mais barato do mercado de jogadores", + "por gold ou diamantes", "comprar diamantes com gold", "comprar
  tudo até ficar com x mínimo" e "comprar x número de item"). SÓ pelo botão "⚡ Comprar agora" (grava SÓ esta aba: `fastBuyFormCfg()` →
  `saveCfg`): na hunt = `tripRequest('fastbuy')` (a tarefa vai primeiro em `tripTasksFor` e `tripTick` não espera `tripMinGapMs`); fora de
  hunt = `fastBuyCityWork()` na hora. Na cidade: `set-city cerulean`, saldos (`/api/game/shop` gold, `/api/game/diamonds`), lista do mercado
  e `buy-stack` (mesmo POST do Mercado Global; reusa `marketResolve`/`marketBalance`/`marketBoughtFrom`) do MAIS BARATO para o mais caro, até a
  quantidade ou o teto; relê até `FB_MAX_ROUNDS` 4 só quando um anúncio sumiu no meio. Linha: `quantidade item` (moeda padrão `fastBuyCur`,
  sem teto), `quantidade item gold|diamantes`, `quantidade item preço gold|diamantes` (teto por unidade) e `tudo …` no lugar da quantidade
  (`all: true`: compra até o saldo chegar ao mínimo `fastBuyKeepGold`/`fastBuyKeepDiamonds`). Diamantes com gold: bloco próprio
  (`fastBuyDiamondQty`/`fastBuyDiamondAll`/`fastBuyDiamondMax` gold por diamante) ou a linha "100 diamantes 7m gold"; anúncio `kind:'diamonds'`
  em GOLD com o refId do anúncio; diamantes vêm ANTES dos itens (servem para as linhas em diamantes na mesma ida). O comprado fica fora da
  venda e do guardar por 2 h (`fastBuyKeepsItem`). Último resultado em `localStorage.pgDiscordNotifyFastBuy` (fora do cfg). Aviso no canal
  Compras (`postWebhook('buy')`). CONFIRMADO no log em 14/12/2026 (contas 1, 2, 4, "tudo de diamantes"): `buy-stack` responde `{ ok, name,
  bought, total, currency }` e o anúncio de diamante tem `refId: 0`; a viagem saiu em ~10 s e parou em "chegou ao mínimo de gold". Logs `fastbuy-pedido`, `fastbuy-cidade`, `fastbuy-compra`, `fastbuy-erro`, `fastbuy-fim`, `fastbuy-cancelado`.
  v3.88.0 (pedido do usuário em 14/12/2026): `cfg.fastBuyRepeat` ("Repetir em toda viagem à cidade") = tarefa `fastbuy` de CARONA em
  `tripAugment` (`fastBuyRepeatWanted`); sem viagem urgente própria, mas conta como "algo a levar" na viagem do relógio. Saldo conhecido
  (`marketGold`/`marketDiamonds`) já no mínimo em todas as moedas dos pedidos = sem carona (`fastBuyNothingAffordable`). A carona roda DEPOIS
  da venda (só o Fast Buy do botão vai primeiro, `t.carona`), só avisa quando comprou e nunca conta como falha da viagem.
  Teste: `node test/fastbuy.test.js` (loader próprio: Mercado Global + Fast Buy; servidor falso de anúncios).
- Cura na Joy (v3.22.0, aba Compras → 💊 Nurse Joy, `cfg.healJoyEnabled`, módulo `// ---- Cura na Joy` antes da Lógica
  principal; bundle em 29/09/2026, campos ainda não vistos no log): `field` traz `fainted`, `reviveInMs`, `noRevive` (time
  inteiro), `heroHp`; sem Revive o servidor manda `field-teleport-city` (a tela vai a Cerulean e envia `set-city`, mas NÃO
  `leave-hunt`: `healOnTeleport` zera a hunt). Cura = `{ type:'joy-heal' }` (grátis, sem resposta; conferir pelo `hp` do líder
  no `pokes`). Líder em hp 0 = a tela recusa viajar para hunt. Fluxo `healStart` → `healFlow` → `switchHunt(slug, 1, 'cura')`;
  módulos que trocam de hunt checam `healBusy()` (com `typeof`, por causa dos harness). SEMPRE volta para a hunt: a
  proteção "3 quedas em 30 min = fica na cidade" foi REMOVIDA na v3.24.3 a pedido do usuário (raiumundo ficou parado em
  magneton); `healDeaths` só conta para o log `cura` e para avisar 1x por janela. Não reintroduzir sem pedido.
- Parada na cidade (v3.23.0, aba Compras → 🏙️ Parada na cidade, `cfg.cityIdleEnabled` LIGADO por padrão, `cityIdleMin` 10;
  módulo `// ---- Volta da cidade` entre a Cura na Joy e a Lógica principal): pedido do usuário, "mais de 10 min na cidade = a
  conta bugou". Parada = hunt do script nula/cidade sem `field`/`field-kill` no período, ou hunt pedida sem frame nenhum
  (`idleSinceAt`). `idleGoBack`: (`leave-hunt` + `set-city` se era hunt morta) → `joy-heal` → `pokes-get` confere o hp →
  `switchHunt(slug, 1, 'cidade')`. Destino: alvo do clã > etapa da rota > `lastRealHunt` (desde a v3.24.3 as quedas da
  cura não excluem a hunt).
  Espera viagem/cura/troca/venda/recarga; a rota de captura tem volta própria. 3 voltas em 1 h sem frame = desiste e avisa.
  v3.33.1: "parada" TAMBÉM é hunt preenchida no script sem nenhum frame (`field`/`field-init`/`field-kill`/`poke-xp`) há
  `cityIdleMin` — antes um único frame depois da entrada fazia `idleSinceAt` devolver 0 para sempre, e a conta que o servidor
  tirou da hunt sem a tela mandar `leave-hunt` (reconexão que caiu na cidade) ficava parada sem `cidade-parada` no log
  (10/10/2026). Status/aviso dizem onde parou ("em <hunt> sem abates" / "fora de hunt"); o log `inicio` traz `ultimoFrame`.
  v3.36.0: `cfg.cityIdleHunt` (painel "Hunt padrão", nome ou slug via `huntSlugFromName`; `idleDefaultSlug(d)`) é o destino
  de ÚLTIMO recurso da parada na cidade, da volta da viagem (`tripReturnSlug`) e da cura (`healStart`), depois de clã > rota
  > última hunt. Pedido do usuário em 11/10/2026: "o personagem nunca deve ficar parado; NÃO PODEMOS PERDER TEMPO PARADO".
  Sintoma sem ela (visto na 3.35.0 no outro PC, 11/10/2026): conta recém-atualizada parada na cidade, sem hunt lembrada,
  status "não sei de que hunt veio" para sempre.
- Esperar na cidade (v3.44.0, aba Sistema → "⏸ Esperar na cidade", botão imediato fora do Salvar; módulo `// ---- Esperar na
  cidade` entre a Lógica principal e a Interceptação do WebSocket, fora de todo recorte dos harness): pedido do usuário em
  21/10/2026 ("peguei emprestado o Pokémon em outra conta e gostaria que ele ficasse esperando na cidade"). Estado `holdRun`
  em `localStorage.pgDiscordNotifyHold` (FORA do cfg: é da conta, não entra no Exportar/Importar; sobrevive à recarga —
  `holdLoad()` roda antes de `loadResume()`). `holdActive()`/`holdReason()` (sempre com `typeof`, por causa dos harness):
  `switchHunt` recusa toda entrada e devolve `false` (log `espera-cidade { fase:'bloqueou' }`, 1x por origem a cada 5 min),
  `idleBusyReason` devolve o motivo, as rotas (captura/daily sozinha/farm/guild/clã) esperam, `healStart` é pulada, `armResume`
  não volta, a viagem zera `volta` quando recusada. `holdOnHuntChange` (em `setHunt`): a tela religou a hunt → `leave-hunt`
  de novo 2 s depois (1x/30 s; arena `*_boss` não conta). Desligar = `joy-heal` + `switchHunt(idleTarget().slug, 1, 'cidade')`.
  Badge ⚠ na aba Sistema enquanto ligado. Teste: `node test/hold.test.js` (`loadHoldModule`), caso 9 do `idle.test.js`.
- REST do jogo (usado pela compra automática; confirmado no auto-refill de referência e no piwdex):
  tokens em `sessionStorage['pokeweb:tokens']` (`{accessToken, refreshToken}`), header
  `Authorization: Bearer`, renovação em `POST /api/auth/refresh {refreshToken}` quando vier 401.
  `GET /api/game/shop` → `{ gold, balls:[{id,name,priceGold,catchRate,iconUrl}], items:[...] }`;
  `POST /api/game/shop/buy {ballId, qty}` → `{ ok?, bought, gold }`, máx. 1000 por request.
  NUNCA logar tokens nem gravá-los no `pgDiscordNotifyLog`.
- Venda: `GET /api/game/depot` → `{ inventory:[{id,name,quantity,npcPrice,category}] }`;
  `GET /api/game/item/lock` → `{ locked:[id] }`; `POST /api/game/shop/sell {items:[{itemId,qty}]}` →
  `{ ok, soldCount, goldGained, gold }`. Catálogo público `GET /game/items.json` → `{ items:[{id,name,
  category,npcPrice,rare,icon}] }` (667 itens; categorias: loot, stone, heal, revive, clan, misc, card,
  addon, tm, berry, held). `field-kill` → `{ speciesName, shiny, xpGained, level, loot:[{itemId,name,qty}] }`.
  Cliente envia `enter-hunt {slug}` / `leave-hunt`.
  **Pedras de evolução (categoria `stone`) o Mark NÃO compra** (v3.54.0; conta2, 04/11/2026: `shop/sell` aceitou 4.734 Cocoon
  Stone e respondeu ok, mas elas continuaram na mochila na viagem seguinte). Quem compra é o **Stone Researcher** (NPC `flint`,
  SÓ na cidade `shopping`; `GET /api/game/city-npcs?slug=<cidade>` é público e lista os NPCs): `GET /api/game/flint` →
  `{ gold, gemQty, stones:[{ id, name, icon, quantity, unitPrice }], catalog:[{ id, name, icon }] }`; `POST /api/game/flint/sell
  { itemId, qty }` → `{ sold, item, goldGained }` (um POST por pedra; a tela manda `inv-get` depois); `POST /api/game/flint/convert
  { toStoneItemId }` troca 1 Rough Gemstone por 1 pedra (o script NÃO usa). `runSellCycle` separa as pedras do lote
  (`isStoneItem`) e, depois do Mark, `sellStonesAtResearcher` manda `set-city shopping` (se `tripCity()` for outra), lê a lista do
  NPC e vende o que está marcado (mesmas regras: reserva, cadeado, módulos que seguram o item). Logs `venda-pedras-cidade`,
  `venda-pedras-campos` (formato ainda não visto no log), `venda-pedras { itens, faltou, ganho, gold }`, `venda-pedras-erro`.
  Teste: `node test/sell.test.js` (`loadSellModule`: `// ---- Venda automática de drops` até `// ---- Venda automática de Pokémon`).
- **REGRA DO JOGO (anúncio de 26/09/2026): não comprar/vender no NPC Mark, vender Pokémon, usar o Mercado Global nem o
  Depot DURANTE a hunt.** Toda venda/compra do script passa pela viagem à cidade (módulo "Viagem à cidade", v3.14.0):
  `tripRequest(key, dados, motivo)` acumula, `tripTick` faz uma viagem só (`cityTrip`), com carona (`tripAugment`).
  Ida = `leave-hunt` + `field-teleport-city` sintético (a tela viaja e manda `set-city`; `tripOnSetCity` confirma) ou
  `set-city` manual após 10 s; volta = `switchHunt(slug, 1, 'viagem')`. v3.36.3: a tela pode mandar `enter-hunt` NO MEIO da viagem
  (conta2, 12/10/2026 23:12Z: o usuário foi à cidade na mão, a viagem começou já na cidade e 5 s depois a tela voltou à hunt; a retirada
  da comida do breeding na família falhou com "não está disponível durante a hunt"): antes de cada tarefa `tripInHunt()` = `tripLeaveHunt()`
  de novo (log `viagem-hunt-no-meio`); falha do breeding "durante a hunt" tenta em 3 min (`BREED_HUNT_RETRY_MS`), não em 30. No harness da
  viagem `leave-hunt` zera a hunt e `switchHunt` a preenche, como no script. `runSellCycle(manual, wantedIds, huntName)`
  decide NA CIDADE pela mochila real (`GET /depot` + `sellDecision`; `wantedIds` null = tudo, v3.55.0 — não existe mais lista congelada). NUNCA chamar `runSellCycle`,
  `runPokeSellCycle` ou `autoBuyBalls` direto de dentro da hunt de novo. Cidades: `CITY_SLUGS` (lista `o4` do bundle).
  Relógio ÚNICO (v3.15.0): `tripEveryMin`/`tripEveryMaxMin` (`drawTripDelay`/`restartTripCycle`/`tripDueAt`); vencido,
  `tripTick` leva tudo que `tripAugment` achar, ou só sorteia o próximo horário. Não existem mais intervalos próprios de
  venda de itens/Pokémon. A faixa `#pg-dn-trip` é um elemento só, movido para a aba ativa (Compras/Venda) em `showTab`;
  `tripStatus(d)` devolve `{ busy, pct, title, sub }` para ela. Venda = blocos `.dn-blk` (um aberto por vez).
  Chamadas por aba: `docs/chamadas-por-aba.md`. v3.45.1: pedido urgente que não sai (cura, Auto Boss, troca de hunt/líder, captura esperando
  detalhes, intervalo mínimo) vira log `viagem-espera { tarefas, motivo, pedidoHa }` 1x/5 min (`tripBlockedReason`) e aparece no título da
  faixa de viagem — "pedi a viagem e nada acontece" se lê direto no log.
- Venda de drops pela MOCHILA inteira (v3.55.0, aba Venda → bloco "Mochila"; pedido do usuário em 04/11/2026: "muito item ficando
  acumulado no inventário, as dailys etc. trocam de hunt"; mock escolhido em `docs/mockup-venda-mochila.html`, variante 2). Até a
  v3.54.0 a lista era POR HUNT (`sellProfiles[slug]`) e a viagem só levava o que tinha caído na hunt atual desde a entrada (`huntLoot`,
  zerado a cada troca e recarga): hunt da daily sem perfil = viagem sem a tarefa de itens (contas 3 e 4 no log de 04/11/2026). Agora:
  `cfg.sellItems` = marcados NA MÃO (uma lista por conta, `{ id: { keep } }`), `cfg.sellRule` (padrão ligada) = "vender todo drop
  comum" (`sellRuleCovers`: categoria `loot`, `rare !== true`, preço > 0, sem feromônio — Strange Pheromone é loot NÃO raro a 1.000.000 —
  e preço ≤ `cfg.sellRuleMaxPrice`, padrão 500, 0 = sem teto) e `cfg.sellNever` = exceções (a regra cobriria, o usuário desmarcou).
  `sellDecision(id, item, d)` → `{ sells, why, tag:'marcado'|'regra'|'exceção'|null, keep, locked }` é a ÚNICA fonte (painel, carga da
  viagem, venda na cidade, guardar, painel do clã via `sellWouldSell`). `sellHoldReason` vence qualquer marcação: preço 0, lista da
  família (`familyListEntry`), clã/profissão/guild/farm/mercado/boss/invasão (`*KeepsItem`, com `typeof`). Mochila NA HUNT pelo frame
  `inventory` (`sellOnInventory`; `sellRequestBag` 4,5 s após o socket, `sellBagTick` a cada 5 min com a venda ligada, botão "Ler
  mochila", ao abrir o painel; mínimo 20 s entre pedidos); `handleFieldKill` soma os drops até o próximo frame; `sellCandidates(d)` =
  o que a próxima viagem vende (`tripLoad.drops`, `sellWantedNow`). Etiqueta "novo" = id que nunca esteve em
  `localStorage.pgDiscordNotifyBagSeen` (zera no Salvar). Painel: busca, ordem (valor/quantidade/nome), chips Tudo/Loot/⚠ Atenção/Novos,
  "Marcar visíveis"/"Desmarcar" (só nas linhas visíveis, nunca nas protegidas), grupos "✔ Vende" (aberto) e "Fica na mochila"
  (recolhido); rascunho em `sellDraft` (marcados + exceções), lido por `sellFormCfg()` no `readForm` — a busca NÃO marca "não salvo" e
  Enter nela não salva. Desmarcar item da regra = exceção; marcar item fora da regra = marcado; "manter" > 0 em item da regra = vira
  marcado (0 = volta para a regra). `migrateCfg`: perfis antigos viram a união (maior reserva) e somem. Regras fixas desde a v3.1.0:
  só preço 0 e cadeado do jogo bloqueiam; raro, pedra, outra categoria e nome sensível só ganham ⚠ (`sellWarning`) e podem ser
  marcados — não voltar a bloquear sem o usuário pedir. EXCEÇÃO FIXA (v3.55.1, pedido do usuário em 04/11/2026): Strange Pheromone
  (44417) e Bronze Boss Token (70000) NUNCA vendem sozinhos — `SELL_FIXED_NEVER` por id + `SELL_FIXED_NEVER_NAME` pelo nome, checado em
  `sellFixedNever` antes de tudo em `sellHoldReason` (vence marcação, regra e lista de ids). Não tornar configurável. v3.86.5 (pedido do usuário em 13/12/2026): a mesma trava vale para os drops da Dungeon (Emerald 90322, Topaz 90323,
  Sapphire 90324, Dimensional Stone 90321) e as chaves (21287/21288/21289/25675), por id e pelo nome, com ou sem o Auto Dungeon. Teste: `node
  test/sell.test.js` (caso 1a); painel no `test/ui.smoke.js` (fase assíncrona, depois do catálogo).
- Referências: https://github.com/edulanzarin/piwdex (`src/lib/robo/motor/sessao.ts`, cases
  `catch-result`/`pending`) e https://github.com/luishferreira/poke-standalone-scripts (`AGENTS.md`).
- Venda de Pokémon (v3.11.0, aba Venda → "Pokémon fora do time"): desde a v3.12.0 UM limite por raridade em
  `cfg.pokeSellLimits[tierKey]` (vende se ivTotal < limite; ausente = não vende; escolhido pelo usuário no mock
  `docs/mockup-venda-pokemon.html`, alternativa B; `migrateCfg` converte as duas faixas antigas). Ver `pokeSellReason`;
  `migrateCfg` roda ANTES de `TIERS` existir (TDZ), por isso não usa `tierByKey`. v3.34.0: `cfg.pokeSellKeepQuality`
  (painel "Guardar com qualidade a partir de", ex.: 1.79; `pokeSellKeepQ(d)`, aceita vírgula) = `quality` ≥ piso NUNCA vende,
  antes de qualquer regra por raridade (pedido do usuário em 10/10/2026). Intervalo sorteado em
  `pokeSellEveryMin`–`pokeSellEveryMaxMin` (v3.13.0, padrão 10–15 min; `restartPokeSellCycle` na carga, no Salvar e
  após cada venda; `pokeSellTick` pede `pokes-get` quando vence). Lote recusado pelo jogo (ex.: "anunciados no mercado",
  flag `listed` na lista) é retentado um por um; recusados ficam em `pokeSellRejected` na sessão (log `venda-pokes-recusado`
  com os campos; `pokes-campos` registra as chaves do frame na 1ª leitura). Nunca vende time/líder, inicial, shiny, nível > 1 (v3.38.0, regra fixa, pedido em 16/10/2026), `locked`, `listed`, `sellValue` 0, sem IV ou
  capturado há < 2 min (`recentCaptureIds`, alimentado pelo `poke-delta`). Usa o frame `pokes` (por isso
  `requestPokes` roda mesmo sem alvo de nível quando `pokeSellEnabled`) e `POST /api/game/pokemon/sell { pokeIds }`.
  v3.24.7: `runPokeSellCycle` pede `pokes-get` e espera a lista fresca até 5 s (`pokeSellRefreshList`, log
  `venda-pokes-lista { fresca }`) antes de decidir, porque o último frame pode ser velho (Pokémon posto no time na mão).
  Sem resposta segue com a última lista. Harness: `init.freshPokes` responde ao `pokes-get`; timers avançam o relógio.
  A aba de id `bolas` chama-se "🛒 Compras" desde a v3.11.0 (id mantido por causa do `pgDiscordNotifyUi`).
- Codex (v3.72.0, aba Venda → bloco "📜 Codex", `cfg.codexEnabled`/`codexSpecies` (nomes por vírgula, vazio = todas)/`codexLevel` (1 Bronze, 2 Prata,
  3 Ouro; padrão 3)/`codexMaxQuality` (só queima quality ABAIXO disso, padrão 1.3, 0 = qualquer); módulo `// ---- Codex (v3.72.0)` antes das Dungeons;
  bundle de 05/12/2026, `docs/mensagens-do-jogo.md` → "Codex"; formatos ainda NÃO vistos no log — `codex-campos`, `codex-lista-campos`,
  `codex-queima-campos`): pedido do usuário em 05/12/2026 ("sacrificar certos Pokémon aumenta a XP ganha daquele Pokémon"). O bônus da página vale
  ao MATAR/capturar AQUELA espécie (Bronze +1% XP, Prata +2% XP e loot, Ouro +3% XP, loot e captura) + pontos de Codex (marcos globais). REST:
  `GET /api/game/codex` (`protocol`, `points`, `milestone`, `pokes[{ id=espécie, name, burned, targets[3], eligible, protected }]`), `GET
  /api/game/codex/pokemon?species=<id>` (`pokemon[{ id, level, quality, ivTotal, tms, addons, rareCandies, medals }]`, o jogo já tira shiny/time/🔒/
  anunciado/troca/held/família/Breeding Box), `POST /api/game/codex/burn { kind:'poke', ref, pokeIds (máx. 200), requestId, seenBurned, protocol }` →
  `{ burnedNow, levelBefore, levelAfter, duplicate? }`; 409 "progresso/desatualizada" = relê e tenta 1x. Queima SÓ na cidade: tarefa `codex` da
  viagem, sempre ANTES de `pokes` (`tripTasksFor` reordena); carona quando uma página da lista ganhou Pokémon (`eligible` > `codexSeen` da última
  passada), quando a viagem vai vender Pokémon, ou nunca lido (1x/30 min). Regras do script (`codexReason`): nunca nível > 1, TM/costume/Rare
  Candy/medalha, capturado há < 2 min, quality ≥ `codexMaxQuality` ou ≥ piso da venda (`pokeSellKeepQ`), breeding/Raid/clã; piores primeiro, até a
  meta, no máx. 15 espécies por viagem. Página subiu ou marco novo = aviso em Alertas. Logs `codex`, `codex-queima { foraDasRegras }`, `codex-erro`.
  Teste: `node test/codex.test.js` (loader próprio no teste: `init.pages`, `init.lists`, `init.burn`).
  v3.100.0 (pedido do usuário em 28/12/2026: "só temos sacrifício do Pokémon e não de itens também"): **queima de ITENS**,
  `cfg.codexItemsEnabled` ("Queimar itens também", independe do `codexEnabled`: `codexOn` = Pokémon OU itens, `codexPokesOn`/`codexItemsOn`)
  + `cfg.codexItems` (nomes por vírgula; VAZIO = só o que a venda automática venderia, `sellDecision().sells`; com lista = só eles, mesmo
  que a venda não venda). `codexState.items` do mesmo GET (chave `items` vista no log em 28/12/2026; campos de cada item só do bundle:
  `owned`, `locked`, `protected`, `burned`, `targets`, `value` — log `codex-item-campos`). `codexItemPlan(it, d)` → `{ qty, why }`:
  min(falta para a meta `codexLevel`, `owned` − "manter" da venda); nunca `sellFixedNever`, 🔒, protegido, lista da família nem os
  `*KeepsItem` (`codexItemHold`). POST burn `{ kind:'item', ref, qty, requestId, seenBurned, protocol }` (um por item por viagem, até 30
  itens; resposta ainda NÃO vista — `codex-queima-item-campos`), depois `inv-get`. A tarefa `codex` passa a ir antes da venda de ITENS
  também (`tripTasksFor`); carona quando `owned` cresceu desde a última passada (`codexItemSeen`). Página de item = +1/2/3% de drop
  daquele item + 1 ponto por nível. Log `codex-queima-item`. Caso 6 do teste (`init.items`, `init.sells`, `init.familyIds`).
- Time e líder (v3.2.0): `pokes.list[]` traz `team`, `slot` (0-based), `leader`, `level`, `id` (cuid string).
  Líder = `leader: true` ou o 1º por slot. `poke-xp { id, speciesId, xpGained, xp, level, leveledUp }` chega a
  cada abate (CONFIRMADO 24/09/2026; `id`/`level` são do líder); `field-kill` também traz `level` e `leveledUp`.
  Trocar o líder: `{ type:'poke-summon', pokeId }` — é o que o botão "⚔ summon" do time do próprio jogo
  envia (bundle do cliente); o HUD bloqueia durante boss. Confirmar com `pokes-get` (piwdex `trocarLider`). Mover box↔time: `poke-store` /
  `poke-withdraw { pokeId }`. O script só decide pelo frame `pokes`, nunca direto pelo `poke-xp`.
- A TELA do jogo reafirma a hunt escolhida na mão (`field-none` da antiga e reconexões religam a antiga). Desde a
  v3.13.5 `switchHunt` injeta no socket um `hunt-resume { slug, name, synthetic: true }` (evento `message` sintético;
  `nudgeClientToHunt`) logo após o `enter-hunt`: é o handler que o cliente usa para seguir a hunt do servidor
  (viaja no mapa e reenvia `enter-hunt`). `handleGameMessage` ignora mensagens com `synthetic`.
- Trocar de hunt (rota, v3.3.0): `leave-hunt` → ~600 ms → `enter-hunt { slug }` + `pending-get`; confirmar
  pela chegada de `field`/`field-init` (piwdex `cacar()`, auto-reconnect). O script guarda `lastFieldAt`.
  Com `routeEnabled`, `levelTarget()` devolve o nível da etapa atual (`cfg.route[cfg.routeStage]`), não
  `levelAlertAt`, e `swapEnabled()` é true. Sempre usar essas duas funções, não os campos diretos.
  v3.89.0 (pedido do usuário em 16/12/2026): `cfg.routeSwapMode` (select "Troca de líder na rota" da aba Treino). Padrão
  `'fim'`: o líder faz TODAS as etapas (`routeLeaderReached`: fechou a etapa = segue com ele para a próxima que ainda está acima
  do nível dele, `routeStageFor`); só no fim da última o próximo do time abaixo do nível final vira líder (`poke-summon`) e a rota
  recomeça da etapa do nível DELE; ninguém abaixo = rota concluída. `'etapa'` = comportamento antigo (troca o líder dentro da etapa
  até todo o time chegar ao nível, depois a próxima hunt). Caso "modo 'fim'" do `test/route.test.js`.
  v3.98.0 (pedido do usuário em 28/12/2026: "Pokémon lv 1000 e treinador lv 1; seguir a rota de acordo com o nível do treinador"):
  `cfg.routeBy` (select "Nível que conta na rota" da aba Treino; `'lider'` padrão | `'treinador'`). Pelo treinador o nível de cada etapa
  é o do TREINADOR: `trainerRouteCheck` avança para a 1ª etapa acima do nível dele (`routeStageFor`, pula as já passadas) e troca de hunt;
  NÃO troca o líder (`leaderRouteStep()` nulo → `levelTarget()` volta a ser `levelAlertAt`, `swapEnabled()` só com `levelSwap`). Nível por
  REST `GET /api/characters/me` → `character.level` (`trainerRead`: a cada 2 min com a rota ligada, 1,5 s depois de abate com `leveledUp`,
  no Salvar; `trainerLevelNow` = maior entre a leitura e o `__poke.api` da tela). O `level` do `field-kill` NÃO decide (não confirmado se
  é do treinador ou do líder; log `treinador-abate` 1x para conferir). Espera hold/boss/invasão/viagem/cura/troca/Daily
  (`rota-treinador-espera`). Formato do GET ainda NÃO visto no log — `treinador-campos`; logs `treinador-nivel`, `treinador-erro`,
  `rota { modo:'treinador' }`. Casos "pelo nível do TREINADOR" do `test/route.test.js`. v3.100.1 (conta com a etapa em delibird
  seguia em geodude: Daily Kill/hunt padrão devolviam para lá): pelo treinador a rota MANDA na hunt — `trainerEnsureHunt` entra na hunt da
  etapa atual quando a conta está em outra (1x/3 min, 3 sem chegar = 30 min; espera os mesmos bloqueios; log `rota-treinador-entra`).
  v3.99.0 (pedido do usuário em 28/12/2026: "coloco target lvl 150 para o treinador e a rota se cria sozinha"): linha "Criar sozinho até
  o nível N" + regiões (`.pg-dn-route-auto-area`, padrão kanto + outland) + botão "⚙ Criar rota" (`#pg-dn-route-auto`, imediato, fora do
  Salvar, como o Importar rota; NÃO liga "Seguir a rota"). `routeAutoBuild(alvo, regiões, cfg.routeBy)` (no módulo do Teste de hunts, usa
  `htCatalog`/`htScore`) → `routeAutoPlan`: do nível atual (treinador ou líder, conforme `routeBy`) até o alvo, em cada nível em que uma
  hunt abre (nível da hunt ≤ nível que conta) fica a de maior nota `htScore` entre as abertas; etapa vale até a melhor mudar. É
  ESTIMATIVA (a `htScore` já errou: Minun em 8º) — não mede; o painel diz isso. Cria/refaz a rota "Auto treinador|líder até N"
  (`createRoute`). Log `rota-auto { pelo, de, ate, regioes, etapas, detalhe }`. Caso v3.99.0 do `test/hunttest.test.js`.
- Rotas salvas (v3.9.0): `cfg.routes[nome] = { route, stage }` e `cfg.routeName`; `cfg.route`/`cfg.routeStage` seguem
  sendo a rota ATIVA (padrão de `sellItems`/`sellProfiles`). `saveCfg()` espelha a ativa em `routes[routeName]`;
  `migrateCfg()` (loadCfg e Importar config) transforma config antiga em "Rota 1". Trocar/criar/renomear/excluir
  pelo menu da aba Treino é imediato (`activateRoute`/`createRoute`/`renameRoute`/`deleteRoute`, módulo de nível);
  só o texto das etapas passa pelo Salvar. Não voltar a tratar `route` como única fonte.
- Recarga do painel (v3.4.0): o "⟳ Atualizar tudo" do PokeGrid é só `webview.reloadIgnoringCache()` por painel.
  Quem tira a conta da hunt no reload é a SPA do jogo: ela nasce em Cerulean e envia `set-city` ao montar; o
  servidor volta a farmar ao receber `enter-hunt { slug }` de novo (o PokeGrid tem um "↩ Voltar pra hunt"
  experimental que faz isso 12 s depois, no máx. 3 vezes; a tela pode seguir mostrando a cidade). O script
  guarda `localStorage.pgDiscordNotifyResume` antes do `location.reload()` e, na carga nova, `loadResume()` +
  `armResume()` reenviam `enter-hunt` via `switchHunt(slug, 1, 'recarga')` 3 s após o `set-city`. Slugs de cidade
  (`cerulean`, `pewter`, `viridian`, `cassino`, `arena_pvp`) nunca são reenviados.
  v3.35.0 (pedido do usuário em 11/10/2026: "após atualizar a página no PokeGrid ele não volta para a hunt e fica parado"):
  o registro de retomada também é gravado em `pagehide`/`beforeunload` (`saveResume('tela')`), então a recarga MANUAL
  (⟳ do PokeGrid, F5) volta para a hunt como a automática — antes só o `location.reload()` do script gravava, e a conta
  nascia em Cerulean sem `resumeHunt` nem `lastRealHunt`. Recarga no meio de viagem/cura/volta da cidade guarda a hunt de
  volta (`resumeSlugNow`); parado na cidade por vontade própria = sem hunt. `loadResume()` arma um fallback de 45 s
  (`RESUME_FALLBACK_MS`): sem socket nem `set-city`, `resumeHunt` ficava pendurado e a parada na cidade esperava "volta da
  recarga pendente" para sempre. A última hunt também fica em `localStorage.pgDiscordNotifyLastHunt` (`saveLastHunt` em
  `noteHuntChange`, `loadLastHunt` até 24 h, log `hunt-lembrada`): com o registro velho (PokeGrid fechado por horas) a
  parada na cidade ainda tem destino em vez de "não sei de que hunt veio". Logs `recarga-retomada { origem }`,
  `recarga-hunt { enviando | jaNaHunt | cura | trocando }`. Teste: `node test/reload.test.js` (casos 8–12) e `daily.test.js`.
  v3.95.0 (medição de 22/12/2026 no PokeGrid: a memória que cresce em sessão longa é a da placa de vídeo, e 3 recargas devolveram
  ~2,3 GB): recarga PEDIDA de fora. `window.__pgDnPedeRecarga(origem)` → `requestReload`: vale com a recarga agendada desligada, usa o
  mesmo `doReload` (guarda a hunt e volta). Ocupada (`reloadBusyReason`), espera pelo `reloadTick` e DESISTE depois de
  `RELOAD_REQUEST_MAX_MS` (10 min) em vez de recarregar à força (pedido do usuário: conta em boss não pode ser recarregada); quem pediu
  (o PokeGrid, na medição seguinte) pede de novo. Logs `recarga-pedida`, `recarga-pedida-desistiu`. Caso 13 do `reload.test.js`.
- Guardar o Pokémon avisado (v3.6.0, levantado no bundle em 24/09/2026): a aba "Pokémon" da loja do NPC vende
  os Pokémon FORA do time (`!team && !starter && !shiny && sellValue > 0`) que não estejam `locked`, via
  `POST /api/game/pokemon/sell { pokeIds }`. O cadeado é `POST /api/game/pokemon/lock { id, locked }` (mesmo
  `gameApi` da compra). `poke-store` só tira do time para o box comum e NÃO protege da venda. O depósito da
  FAMÍLIA é outro lugar: `family-action { action:'poke', dir:'deposit'|'withdraw', capturedId }` pelo socket,
  resposta no frame `family { family:{ name, movesUsed, movesCap, frozen, members }, depot:{ items, pokes } }`
  ou `error { message }`; limite diário de movimentos, líder/starter não vão, o que entra vira da família.
  `cfg.lockNotified`/`cfg.familyNotified` aplicam isso (`keepNotified`) a quem passa nos filtros, ANTES do
  aviso; o id vem do `poke-delta` (`info.pokeId`). Sem id, avisa sem guardar (log `guardar`).
- Rota do PIW Tools (v3.7.0): https://piwtools.com.br/hunt (aba "Rota otimizada", de Rakupo / bar) calcula a rota
  NO NAVEGADOR (React + `/creatures.json`, `/map-markers.json`, simulador de batalha próprio); não há API, e o
  "Copiar link" do site não carrega as etapas (só `routeChoices`/`routeBreaks` quando editadas à mão). Por isso
  o script importa o TEXTO copiado da página: blocos "<Pokémon> / De / n / Até / n / Hunt desta etapa / <hunt>"
  (`parsePiwToolsRoute` na aba Treino → "Importar do PIW Tools"). Nível da nossa etapa = "De" da etapa seguinte
  (última: "Até"); slug da hunt = nome normalizado com `_` (confere nas 347 hunts do `map-markers.json`).
  "Copiar link do PIW Tools" monta a URL com o líder atual. Não reimplementar o cálculo do site (é autoral).
- Daily Kill (v3.8.0, bundle em 25/09/2026): missão diária "derrote N de X" (1 de 3 opções), só por REST:
  `GET /api/game/daily-kill` → `{ locked, claimed, pickedIdx, resetAt, reward:{xp,items}, options:[{ name, speciesId,
  have, qty, done, xp }] }`; `POST /api/game/daily-kill/claim` → `{ state, payout:{ xp, level, leveledUp, items:[{label}] } }`.
  Sem `dailyAuto` o script NÃO escolhe missão; `/reroll` nunca é usado. Com `dailyEnabled`, `dailyTick` consulta (30 s na
  hunt da daily, 2 min fora), conta `field-kill` da espécie e, na meta, resgata (`dailyClaim`) e volta via
  `switchHunt(slug, 1, 'daily')` para `dailyReturnSlug` > etapa da rota > `prevHuntSlug` (hunt anterior, guardada em
  `setHunt`/`noteHuntChange` e no registro da recarga). Slug de hunt a partir de nome: `huntSlugFromName()` (global).
  Daily sozinha (v3.16.0, `cfg.dailyAuto`, ROADMAP #21): escolhe a missão (`POST /pick { idx }`) só se o usuário não
  escolheu, põe de líder o Pokémon do TIME com melhor efetividade (`TYPE_CHART` = `CHART` do Tierlist do PokeGrid) ×
  nível e entra via `switchHunt(slug, 1, 'daily-ida')`; origem e líder em `localStorage.pgDiscordNotifyDaily`
  (`dailyRun`); na meta devolve o líder (`dailyRestoreLeader`) e volta para `dailyRun.from`. `dailyHoldsLeader()` pausa
  `checkLeaderLevel` enquanto a ida vale (guardado com `typeof`, porque o harness do nível não tem o módulo da daily).
  v3.37.0 (pedido do usuário em 12/10/2026: "bloquear os monstros da daily em Orre, só Outland ou Kanto"): `cfg.dailyAreas`
  (painel "Regiões aceitas" na Daily Kill; padrão kanto + outland; vazio = padrão) — `dailyHuntFor` só devolve hunt dessas
  regiões (`dailyHuntsFor` lista todas as hunts da espécie; a de menor nível permitida ganha). Missão sem hunt permitida não é
  escolhida; escolhida na mão, a ida não acontece e o status diz "fica em orre (região bloqueada)". Mudar as regiões no Salvar
  zera `dailyPickTried`. Hunt sem `area` (catálogo de teste) passa. Casos 5–8 do `test/dailyauto.test.js`.
- Daily Gift (v3.24.0, aba Treino → 🎁 Daily Gift, `cfg.giftEnabled` + `cfg.giftCenterMode` 'daily'|'all'|''; módulo
  `// ---- Daily Gift` entre a Daily Kill e o Clã; bundle em 30/09/2026, campos ainda não vistos no log): calendário de 28 dias
  por REST: `GET /api/game/daily` → `{ canClaim, claimedToday, blockedByVip, nextDay, total, rewards[{ day, label, qty, tag,
  claimed, current, locked }] }`; `POST /api/game/daily {}` → estado + `claimed:{ label }`. O presente cai no Gift Center
  (correio): `GET /api/game/gifts` → `{ gifts[{ id, label, icon, grantedBy }] }` e `POST /api/game/gifts/{id}/claim {}` →
  `{ granted }`. `giftTick` a cada 1 min relê a cada 30 min (5 min enquanto não liberou), resgata e entrega pelo Gift Center
  o do dia (mesmo `label`) ou tudo; '' = deixa no correio (boosts começam a contar na entrega). Aviso em `alert`;
  logs `gift`, `gift-resgate`, `gift-center`, `gift-erro`. Teste: `node test/gift.test.js` (`loadGiftModule`).
- Boosts do Gift Center (v3.101.0, aba Treino → Boosts do Gift Center, `cfg.boostEnabled` + `cfg.boostKeys` (xp, pokexp, loot, capture,
  shinycharm; padrão SÓ xp e pokexp desde a v3.101.1, pedido do usuário); módulo `// ---- Boosts do Gift Center (v3.101.0)` entre o Daily Gift e o Passe, DENTRO do recorte do
  `loadGiftModule`; pedido do usuário em 29/12/2026: "resgatar os boosts selecionados após acabar o que já tem ou não tiver, no gift
  center"; bundle de 29/12/2026, formatos ainda NÃO vistos no log — `boosts-campos`, `boost-correio`): a tela manda `boosts-refresh` e o
  servidor responde `boosts { boosts[{ key, pct, until, frozen?, remainingMs?, live?, extra? }] }` (chaves da loja: xp, pokexp, loot,
  capture, shinycharm; outras: borage, shinylock, discord, stream, cast, album, completion, raidwin). O presente do correio NÃO traz o
  tipo (`{ id, label, icon, grantedBy }`): `boostGiftKey` classifica pelo rótulo ("XP Boost 1h", "XP Boost Pokémon", "Loot Boost",
  "Capture Boost", "Shiny Secret Lure") e, sem bater, pelo ícone (exp.png, boost.png, loot.png, catch.png, shinysecretlure.png).
  `boostTick` (1 min, SÓ dentro de hunt, `tripInHunt`, ou com o ciclo do Auto Dungeon aberto, `dgBusy`, desde a v3.101.2 — pedido do usuário; frame `boosts` CONFIRMADO no log em 30/12/2026, conta1) pede o frame; `boostOnFrame` → `boostCheck`: tipo marcado sem boost ativo (ativo,
  `frozen` com tempo ou `live` = não mexe) → lê o correio (sem presente do tipo, relê a cada 5 min) e entrega UM, o de menos horas;
  espera 2 min pelo frame antes de outro do mesmo tipo; 2 entregas que não ativaram o tipo = 6 h parado (`boost-nao-ativou`), para não
  esvaziar o correio por classificação errada. Com o módulo ligado o Daily Gift (modos `daily`/`all`) deixa no correio os boosts dos
  tipos marcados (`boostHoldsGift`, log `gift-center { guardadoParaBoost }`). Sem aviso no Discord. Logs `boosts-campos`, `boosts`,
  `boost-correio`, `boost-resgate`, `boost-erro`, `boost-nao-ativou`. Casos 10–15 do `test/gift.test.js` (`state.sent`, `state.inHunt`).
- Passe de Temporada (v3.90.0, aba Treino → Passe de Temporada, `cfg.passEnabled` (v3.90.1: LIGADO por padrão, pedido do usuário; `loadCfg` liga 1x
  config sem `passDefaultOn`) + `cfg.passPremium`; módulo `// ---- Passe de Temporada`
  entre o Daily Gift e o Breeding; bundle de 18/12/2026, formato ainda NÃO visto no log — `passe-campos`): pedido do usuário ("resgatar a
  recompensa do passe de batalha grátis automaticamente"). Só REST: `GET /api/game/season-pass` → `{ serverNow, level, points, ppPerLevel,
  premium, levels[{ level, reached, milestone, freeClaimed, premClaimed, free[{ kind, label, looktype? }], prem[] }], today, weekly, prices, … }`;
  `POST /api/game/season-pass { action:'claim', level, premium }` → o mesmo estado (um nível por POST, como o botão da tela). `passTick` (1 min)
  relê a cada 20 min e resgata todo `reached && !freeClaimed` (premium só com `passPremium` E `premium` da conta); falha = para e espera 30 min.
  NUNCA usa as ações pagas (`buy-double`, `buy-skip`, `recover`, `reroll`, `reroll-weekly`). Aviso único em Alertas; dispara os eventos da tela
  (`pw:boosts-changed`, `pw:mail-badge`, `pw:invasion-energy`, `pw:pass-changed`). Logs `passe-campos`, `passe`, `passe-resgate`, `passe-erro`.
  Teste: `node test/pass.test.js` (`loadPassModule`; o `loadGiftModule` agora termina no marcador do passe).
- Evolução automática (v3.25.0, aba Treino → 🧬 Evolução, `cfg.evolveEnabled`; módulo `// ---- Evolução automática` antes do
  Daily Gift; bundle em 02/10/2026, formatos ainda não vistos no log): `GET /api/game/evolve?capturedId=<id>[&destId]` →
  `{ name, level, needLevel, canEvolve, hasStones, keepLevel, destName, destId?, itemOnly, stones[{ itemId, name, need, have,
  icon }], branches[{ destId, destName, needLevel, canEvolve, hasStones, stones }] }`; `POST /api/game/evolve { capturedId,
  useStone, destId? }` → `{ name }`. `useStone:true` gasta as pedras e mantém o nível; `false` é grátis mas volta ao Lv.1 —
  o script SÓ usa pedra (pedido do usuário). O jogo só deixa evoluir em Cerulean: é tarefa da viagem (`evoluir`, pedida
  por `evolveOnPokes` quando um Pokémon do TIME tem `level >= evolveNeedLevel`, uma vez por Pokémon por episódio em
  `evolveAttempted`; carona via `evolveWanted`). Com `tripCity` ≠ cerulean manda `set-city cerulean` antes. Linha ramificada
  só evolui com pedra para UM destino. Sem pedra: aviso 1x por motivo (`evolveFailed`), tenta nas próximas viagens.
  Logs `evolucao { campos }`, `evolucao-cidade`. Teste: `node test/evolve.test.js` (`loadEvolveModule`).
  v3.39.0 (pedido do usuário em 16/10/2026: "ir buscar no depot pessoal ou família as pedras necessárias"): pedra que falta
  na mochila é buscada NA CIDADE, nessa ordem, no Depot comum (`GET /api/game/depot` → `depot[]`; `POST /api/game/depot/move
  { itemId, dir:'withdraw' }` traz a PILHA inteira; `cfg.evolveFromDepot`, padrão ligado) e no depósito da família (`family-get`
  → `depot.items`; `familyItemWithdraw` com a quantidade exata; `cfg.evolveFromFamily`, padrão ligado). Só busca com `canEvolve`
  (nível ok) e quando as duas fontes JUNTAS completam a conta (nunca tira pedra à toa); linha ramificada só se completam UM
  destino; depois relê a janela e só evolui com `hasStones`. Helpers `familyDepotItems()`/`familyDepotAt()` ao lado de
  `lastFamilyDepot` (o harness da evolução não enxerga as variáveis). Log `evolucao-pedras { item, doDepot, daFamilia }`;
  `evolucao` traz `buscouPedras`. Casos 7–12 do `test/evolve.test.js`.
- Poke Slot Machine (v3.26.0, aba Treino → Poke Slot Machine, `cfg.slotEnabled` + `cfg.slotWanted` lista por vírgula em ordem de
  preferência; módulo `// ---- Poke Slot Machine` entre a Evolução e o Daily Gift; bundle em 02/10/2026, formato CONFIRMADO no log em
  03/10/2026 03:44Z: raiz traz também `now, gold, diamonds, level`, cada slot traz `rolls`; 1º giro real na conta4 às 03:47Z, viagem a
  Cerulean → `set-city shopping` → roll/pick em 14 s, o servidor aceitou): NPC `pokeslot` da cidade `shopping`; por dentro o jogo chama de "golden stars". `GET /api/game/golden-stars` → `{ cards, slots[{
  slot, unlocked, vipLocked, freeReady, freeRollAt, active{ name, speciesId, pct, bonusType, rarity, startedAt, expiresAt }, candidates[{
  speciesId, name }] }], config{ freeRollCooldownMs, candidates } }`; `POST .../roll { slot }` → `{ state, candidates }` (grátis só com
  `freeReady`; o script NUNCA gasta cards); `POST .../pick { slot, speciesId }` → `{ active, state }`. Bônus vale só contra a espécie
  escolhida (exp/loot/catch/damage/defense/critChance/critDamage/shiny). Texto "Como funciona" do jogo (colado pelo usuário em
  02/10/2026): roll grátis a cada 12 h por slot, depois 1 card; escolha direta 5 cards; faixas Comum +5–10%, Incomum +10–15%, Raro
  +15–20%, Épico +20–25%, Lendário +25–35%; o bônus dura ~2 h (usuário). Slot pronto = liberado, sem trava VIP, com sorteio pendente ou
  roll grátis sem estrela ativa de um pedido → `tripRequest('slot')` + carona (`slotWanted`); `slotCityWork` manda `set-city shopping`
  se `tripCity()` for outra, gira e escolhe o 1º pedido sorteado, senão um qualquer (pedido do usuário). Nomes comparados por `slotKey`
  (v3.26.1: espaço, `_` e `-` equivalentes, porque os outros campos do painel viram slug `ancient_pinsir`). Erro = 15 min por slot
  (`slotTriedAt`). Logs `slot-campos`, `slot`, `slot-roll`, `slot-erro`, `slot-cidade`. Teste: `node test/slot.test.js` (`loadSlotModule`).
- Breeding automático (v3.29.0, aba 🥚 Breeding, `cfg.breedEnabled`, `breedLines` (até 2 linhagens), `breedFoodIvMax`, `breedFamily`,
  `breedDouble`; módulo `// ---- Breeding automático` entre o Daily Gift e o Clã; REST `center`/`quote`/`breed`/`hatch` CONFIRMADOS no
  log em 09/10/2026 nas contas 2 e 3; formatos em `docs/mensagens-do-jogo.md` → "Breeding Center"; o farejador `rest-breeding` da
  v3.28.1 saiu na v3.29.1): os 2 pais são
  CONSUMIDOS; o filho nasce com o IV e a distribuição por stat do pai de MAIOR quality (`ivPreview.donorId`/`growth`) e quality =
  maior + Δ (Grátis 0,005–0,04); **a ordem dos slots NÃO decide o doador** (conta2: fraco no slot 1, `donorId` = slot 2). O que sobe é
  a LINHAGEM: "quem sobe" vira o ovo e o filho vira quem sobe (geração +1). Regras fixas do usuário ("SUPER IMPORTANTE"): quem sobe
  sempre em `parent1`; comida da mesma espécie com quality E IV menores (até 0,15 abaixo, IV < teto), nunca shiny/time/inicial/Ditto/
  travado; antes de todo breed a cotação (free=1) tem de dar `donorId` = quem sobe, `growth` somando o IV dele e `baseQuality` = Q
  dele (`breedCheckQuote`), senão NÃO cruza e avisa; quem sobe e, da espécie dele, quem ainda pode servir de comida ou é tão bom
  quanto ele (quality ≥ referência − 0,15; `breedLineQ` = quem sobe no box > `pendingChild` > `lastQ`) ficam fora da venda de Pokémon
  e do depósito na família (`breedKeepsPoke` em `pokeSellReason`/`depositPokeReason`); sem quality conhecida, protege. v3.36.1: antes
  a espécie INTEIRA era protegida e a conta1 (12/10/2026) juntou 312 Rhyhorn de Q 0,9–1,3 no box → 313 ≥ 200 → o servidor calou o
  frame `pokes` (40 `pokes-mudo` seguidos) → filho chocado nunca identificado ("filho não identificado — escolha abaixo") e venda
  sem lista: ciclo fechado. Status da linhagem diz quando a lista nunca veio. v3.47.0 (relato de 26/10/2026: quem sobe de Q baixa
  protegia quase toda captura e, sem stones, o box enchia sem parar): a proteção tem TETO por linhagem (`cfg.breedKeepMax`, painel
  "Fora da venda … até N da espécie", padrão 20, 0 = sem teto) — `breedKept(l, ref, max)` ranqueia box fora do time + `captureQueue`
  (comida que serve hoje primeiro, maior quality primeiro, depois quem é tão bom quanto quem sobe) e só os N primeiros passam em
  `breedKeepsPoke`; o resto vende pelas regras da aba Venda; desconhecido só é protegido com vaga. Caso 13 do teste.
  v3.48.0 (pedido do usuário em 26/10/2026: "quando o Pokémon chega a 1,96 já não dá para continuar subindo com Pokémon dropados;
  precisamos breedar a comida"): **comida em criação** (`cfg.breedFoodBreed`, painel "Criar comida quando nenhuma servir", padrão
  desligado). Quem sobe em Q 1,96 só come Q 1,81–1,96 e captura nunca chega lá. Sem NENHUMA comida que sirva, a linhagem ganha a
  sub-linhagem `line.food` (mesmo formato de uma linhagem; `breedUnits()` = linhagens + comidas em criação, usado em proteção, ovos,
  filho, hatch e cidade; `breedUnitInfo(u)` diz de quem é). `breedFoodTrunkPick(trunk)` escolhe quem VIRA comida: da espécie, ABAIXO
  da faixa de 0,15 (quem está na faixa já serve ou tem IV demais, e cruzar não baixa IV), IV (+1 de margem se dobrar) abaixo do de
  quem sobe e do teto, com comida própria que sirva (`breedFoodPick` dele); maior quality primeiro (menos gerações, `breedFoodGens`,
  Δ esperado 0,01). `breedPlanFood` cota (mesmo checklist, `donorId` = quem vira comida) e pede a viagem; o filho vira a comida em
  criação (geração +1) e repete até a quality entrar na faixa; aí `breedFoodReason` deixa a comida em criação da PRÓPRIA linhagem
  ser comida de quem sobe (as outras unidades nunca) e, consumida, `line.food = null`. Só cruza comida enquanto quem sobe está parado
  sem comida (usa o slot que ele não usa); quem vira comida pode estar na família (`food.familia`, retirado na viagem antes da cotação).
  Logs `breeding-comida { fase: escolhida | sumiu | consumida }`; `breeding-cotacao`/`breeding-cruzou` trazem `criacao: true`. Caso 14 do teste.
  v3.90.2 (pedido do usuário em 20/12/2026): a comida DA comida em criação pode ter IV MAIOR que ela (só a quality precisa ser menor; o filho
  herda o IV de quem tem maior quality e o checklist da cotação confere) — `breedFoodReason` passa `criacao` (unidade `food` ou candidato
  marcado `criacao: true` em `breedFoodTrunkList`) para `breedFoodReasonQ`; o teto `breedFoodIvMax` segue valendo. Antes a comida em
  criação, de IV baixo de propósito, quase nunca tinha "comida própria que sirva".
  v3.90.3 (pedido do usuário: "como seleciono a de IV 88?"): menus "Comida em criação · linhagem N" (`#pg-dn-breed-f1/f2`, bloco 🍖 da aba
  Breeding; `renderBreedFoodSelect`/`readBreedFood`). Automático = o script escolhe; um Pokémon = vira `line.food` com `manual: true`
  (geração 0) no Salvar; candidatos = `breedFoodTrunkList` de quem sobe no menu ao lado (aceita "sem comida própria" e "abaixo do piso");
  ovo/filho da comida em andamento trava o menu ('keep'); Automático solta a escolha manual.
  v3.90.4 (conta3, 20/12/2026: o usuário sobe a PRÓPRIA comida de IV 88 como linhagem, sem quem sobe na conta): toggle "Linhagem N cria
  comida" (`#pg-dn-breed-lf1/2` → `line.foodLine`) faz `breedFoodReason` tratar quem sobe como comida em criação (aceita comida de IV maior).
  v3.51.0 (pedido do usuário em 27/10/2026: "qualidade mínima da food a ser criada, ex.: 1.7"): `cfg.breedFoodMinQ` (painel "Só vira comida
  quem já tem quality a partir de", `breedFoodMinQ(d)`, aceita vírgula, 0 = qualquer) — em `breedFoodTrunkReason` o candidato com
  quality abaixo do piso não vira comida em criação (motivo "abaixo do piso"), para não gastar gold e stones subindo um Q baixo por
  dezenas de gerações. Vale só para QUEM VIRA comida; a comida própria dele segue as regras de sempre. Fim do caso 14 do teste.
  v3.57.0 (pedido do usuário em 06/11/2026: "um max quality: se eu colocar 1,95, só faz o breeding até atingir 1,95 e para"): `cfg.breedMaxQ`
  (painel "Parar quando quem sobe chegar a quality", `breedMaxQ(d)`, aceita vírgula, 0 = sem teto). `breedLineDone(l)` = `breedLineQ(l)` ≥ teto
  → linhagem CONCLUÍDA: `breedPlan` pula (sem "parado"; as outras seguem), não cria comida, a cidade pula plano velho, avisa 1x por teto
  (`breedLineConcluded`, `line.teto` no cfg, apagado quando o teto sobe; log `breeding-concluida`) e `breedKeepsPoke` guarda só quem sobe.
  Caso 16 do teste.
  v3.74.0 (pedido do usuário em 08/12/2026: "ir farmar o Pokémon do breeding caso não tenha disponível no inventário"): **caça da
  comida** (`cfg.breedHuntFood`, painel "Caçar a espécie quando nenhuma comida servir", padrão desligado; `breedHuntBall` 'auto'|id|'off'
  = Auto-Catch do jogo; `breedHuntMax` padrão 100, 0 = nunca desiste). A 1ª linhagem que o `breedPlan` deixa "sem comida que sirva" vira
  `breedHuntNeed` (`breedHuntSetNeed` no fim de todo plano); `breedHuntTick` (1 min) vai para a hunt da espécie até o nível do time
  (`breedHuntFor`: nome igual antes da variante, menor nível; sem `_boss`/`rocket_`/`raid_`; acima do time = espera com o motivo),
  `switchHunt(slug, 1, 'breeding')`; `breedHuntOnPending` joga a bola em quem é da espécie; `breedHuntOnCapture` (em `handlePokeDelta`,
  xp 0, depois do `boxNoteCapture`) confere cada captura com `breedFoodReason`. Serviu = aviso, volta para a origem
  (`localStorage.pgDiscordNotifyBreedHunt` { from, sp, n, gaveUp }, 24 h; senão `idleDefaultSlug`; `switchHunt(…, 'breeding-volta')`,
  pendente enquanto viagem/cura seguram) e replaneja: com a opção ligada `breedFoodList` inclui a `captureQueue` (marcada `fila`, "captura
  recente") porque o servidor não manda `pokes` na hunt — o plano NÃO cota a fila (cota na cidade depois de reler o box). N capturas sem
  servir = desiste 6 h e avisa (Salvar a aba zera). Outra rota que manda na hunt (treino, captura, farm, guild, clã, profissão) tem
  prioridade — a caça espera com o motivo; também espera viagem/cura/boss/invasão/hold/troca/Daily. Logs `breeding-caca { fase }`,
  `breeding-caca-bola` (LOG_NOISY 10). Caso 17 do teste (harness: `init.huntCatalog`, `init.huntSlug` + `api.setHuntSlug`, `init.levelCap`,
  `init.store`, `state.switches`).
  v3.74.1 (pedido do usuário): `cfg.breedHuntBack` (padrão LIGADO, "Voltar para a hunt de antes assim que a comida for encontrada").
  Desligado, comida encontrada (captura que serve ou o plano achando comida) só solta o alvo (log `breeding-caca { fase:'fica' }`) e a conta
  fica na hunt da espécie; desistir, desligar a caça e "sem hunt" voltam sempre.
  v3.74.2 (pedido do usuário em 09/12/2026): a volta vai para a **Hunt padrão** da aba Compras (`cityIdleHunt`, `breedHuntBackTarget`),
  não para a hunt de antes (podia ser a Daily ou a invasão); sem hunt padrão vale a de antes, nunca `rocket_`/`raid_`/`_boss`/`pesca`/hunt da Daily.
  v3.75.0 (pedido do usuário em 09/12/2026: "conta 3 captura, conta 4 faz breeding — a conta 3 deve guardar só o necessário"): **abastecer
  outra conta pela família**. Sem config compartilhada; o elo é o depósito da família (a conta do breeding precisa de `breedFamily`).
  Botão "📋 Copiar pedido de comida" (`breedSupplyText`: `comida <espécie> <Q> <IV> [teto]`, uma linha por linhagem não concluída) na conta
  do breeding; a que captura cola em `cfg.breedSupply` (bloco 🤝 da aba Breeding) com `cfg.breedSupplyStock` (padrão 5, 0 = desligado).
  `breedSupplyServes` = regras da comida contra o pedido; `breedSupplyWantedIds` = por pedido, os que faltam no estoque (conta o que já
  serve no último frame `family`), maior quality primeiro, do box + `captureQueue`. Esses ficam fora da venda (`pokeSellReason` →
  'comida para outra conta') e vão para a família no guardar mesmo com "Pokémon → família" desligado (`depositPokesOn`; com ele
  desligado `depositPokeReason` devolve 'guardar Pokémon desligado' para o resto); o resto segue as regras normais (decisão do usuário).
  Carona `guardar` em `tripAugment` (`breedSupplyTripWanted`, 30 min depois do último guardar). Caso 18 do teste.
  v3.76.0 (pedido do usuário: "vou ter que copiar o pedido a cada quanto tempo?" — conta2 faz o breeding e NUNCA caça, conta3 abastece):
  copia-se UMA vez. O pedido traz o teto de Q (`breedMaxQ`, 5º campo decimal) e a conta que abastece ESTIMA quem sobe
  (`breedSupplyEst`, `localStorage.pgDiscordNotifyBreedSupply` por pedido): Pokémon da espécie (IV ok) que some do depósito da família
  sem esta conta ter retirado (`breedSupplyNoteWithdraw` em `handleOutgoing`) = comida consumida = estimativa max(+0,01, Q da comida
  + 0,005) (`breedSupplyOnFamily`, chamado no frame `family`; log `breeding-pedido { fase:'consumida' }`). Estimativa no teto = pedido
  concluído. Comida parada na família há > 6 h não conta no estoque (máx. 2× o estoque parado). Caso 18 do teste.
  v3.77.0 (pedido do usuário: a conta3 vendia Aron de Q 1,14–1,21 com quem sobe em 1,089): **comida para o futuro** — `cfg.breedSupplyFuture`
  (padrão 5, 0 = não guarda): Q de [estimativa, estimativa + 0,15) e abaixo do teto do pedido (`breedSupplyFutOk`), menor Q primeiro, estoque
  próprio na família; o relógio das 6 h de "parada" só começa quando ela entra na faixa de agora (`seen[id].nowAt`).
  v3.78.0: com o breeding desta conta ligado, quem `breedKeepsPoke` protege (quem sobe e a comida própria) nunca entra no abastecimento.
  v3.79.0 (pedido do usuário: "a conta 4 fica na ancient pinsir; quando faltar Geodude vai buscar e volta?"): `cfg.breedSupplyHunt` (bloco 🤝)
  reusa a caça da comida (`breedHuntCur` = necessidade do próprio breeding, senão `breedSupplyHuntNeed`: comida DE AGORA faltando na família e
  o box/fila não cobre). Captura pelo `breedSupplyOnCapture`; cobriu = volta SEMPRE para a Hunt padrão (`breedHuntTarget.supply`); futuro
  entra no caminho. Funciona com o breeding da conta desligado; família relida a cada 10 min (`breedSupplyFamilyRead`). Caso 18 do teste.
  v3.80.0 (usuário: "as capturas são no máximo 1.8", conta4 caçando Omanyte para quem sobe em 1,803): `BREED_WILD_MAX_Q` 1,8 fixo —
  com Q de quem sobe − 0,15 ≥ 1,8 nenhuma captura serve e a caça (própria e do abastecimento) não sai (`breedHuntWildOk`; log
  `breeding-caca { fase:'captura-nao-alcanca' }`, painel manda criar comida). Abaixo disso caça normal (raro perto de 1,8: o limite é `breedHuntMax`).
  v3.81.0: a regra das 6 h SAIU — com 1 ovo a cada ~2–3 h e estoque 5, comida esperando na fila virava "parada" e a conta caçava com a
  família cheia. Parada agora = comida que o breeding PULOU 2x (consumiu uma de Q maior com ela lá; `seen[id].skip`, `BREED_SUPPLY_SKIPS`).
  v3.88.1 (pergunta do usuário em 14/12/2026: 3 linhagens de Aron = 3 pedidos da mesma espécie): faixas de pedidos da mesma espécie se
  sobrepõem; cada Pokémon conta para UM pedido só — família (`breedSupplyMissing`: agora vence futuro, maior estimativa com vaga) e box
  (`breedSupplyAlloc` → `byKey[r.key]{ now, fut }`, sem repetir id); consumo vai para o pedido de MENOR estimativa cuja faixa tinha a Q,
  senão o de maior estimativa abaixo dela (antes a comida Q 1,65 de 1,714 subia as estimativas de 1,214 e 1,314). Captura da caça vale
  para qualquer pedido da espécie. Fim do caso 18 do teste.
  v3.49.0 (mudança do JOGO, 26/10/2026, vista no outro PC: "Comida em criação … porém não tem nada sendo incubado" — cotação e última
  viagem falhando com "Os dois pais precisam estar na Breeding Box — separe-os na aba Breeding Box do Depósito"): o Depósito ganhou a
  aba 🥚 **Breeding Box** e só quem está nela cota/cruza no centro (`docs/mensagens-do-jogo.md` → "Breeding Box"). `pokes[].breedingBox`
  = está lá; socket `breedbox-move { dir, pokeIds }` → `breedbox-moved { moved, skipped }` | `error`. Na hunt a cotação que falha com
  esse texto NÃO para a linhagem (planeja sem cotar, log `breeding-box { fase:'cotacao-na-viagem' }`); na viagem `breedBoxMove([quem
  sobe, comida], 'in')` separa quem falta antes da cotação e confere pela lista nova (espera o frame `pokes` que o servidor manda, senão
  `pokes-get`; log `breeding-box { ok, moved, skipped, faltam }`). Lá dentro o jogo não vende nem deposita na família: `pokeSellReason`/
  `depositPokeReason` devolvem 'na Breeding Box'. Os filhotes nascem lá: `breedAdoptChild` prefere candidatos com `breedingBox`. Caso 15
  do teste. v3.36.2: cruzamento feito NA MÃO é adotado em
  `breedSyncLines` — linhagem com filho por identificar (ou quem sobe sumido de uma lista lida) + UM ovo livre da espécie no centro =
  o ovo é dela (`breeding-ovo-adotado`, geração +1 com Q/IV do `hatch`); 0 ou 2+ ovos livres = segue pendente. Grátis cobra 2.000.000 de gold + 20 stones (40 com dobrar);
  3000 abates para chocar. Fluxo: `breedTick` (1 min) lê o centro a cada 2 min, choca o `ready` (POST hatch → `{ ok, child{ quality,
  delta, ivTotal, growth, bqs } }` SEM id; o filho é achado no frame `pokes` por id novo, senão pela quality+IV do `child` (dica guardada
  em `pendingChild` para os frames seguintes), senão pelo IV igual/+1), planeja (comida mais fraca primeiro, cota se ela está no box) e
  `tripRequest('breeding')`;
  `breedCityWork` na viagem: tira stones/comida da família (`family-action … dir:'withdraw'`, CONFIRMADO no log em 09/10/2026 13:15Z,
  conta1: mesmos campos do depósito, `itemId`+`quantity` / `capturedId`; v3.29.2: todo `family-action` enviado pela tela ou pelo script
  vira log `familia-envio { action, dir, itemId, quantity, capturedId, campos }` em `handleOutgoing`), cota de novo, checklist e POST breed. Sem material: `breedWaitSet` avisa 1x por motivo e tenta a cada 30 min. Nunca
  usa cadeado do jogo em quem sobe (não se sabe se o servidor cruza Pokémon travado). Logs `breeding-centro`, `breeding-cotacao`,
  `breeding-cruzou`, `breeding-falhou`, `breeding-choca`, `breeding-filho`, `breeding-parado`. Teste: `node test/breeding.test.js`
  (`loadBreedModule`: do marcador até `// ---- Clã: subir de rank`; o Daily Gift agora termina no marcador do breeding).
- Farm por lista (v3.33.0, aba 🎒 Farm, `cfg.farmEnabled` + `cfg.farmList` `[{ item, qty, hunt, got }]`; módulo `// ---- Farm por
  lista` entre o Breeding e a Guild): pedido do usuário em 10/10/2026 ("coloco 1000 x item x e o nome do monstro; quando acabar vai para
  o próximo"). Linha do painel `quantidade item @ monstro` (`parseFarmLine`; monstro = slug da hunt ou nome da espécie, vazio = a hunt
  que mais dropa o item até o nível do time, `farmHuntFor`). `got` = drops do item contados no `field-kill` (`farmOnKill`, pelo NOME
  do loot, de qualquer hunt; NÃO é a mochila), persistido no cfg (gravação no máximo a cada 10 s, na hora ao fechar); `readForm`
  conserva o `got` por item+monstro (`parseFarmText`). Etapa atual = 1ª com `got < qty` não pulada; fechou → aviso em `alert` com a
  próxima e `farmTick` na hora; lista toda fechada → volta para `farmFrom`. 5ª rota excludente do Salvar (`farmOn`); espera viagem,
  cura, troca, líder e Daily Kill como a guild; `farmOnHuntChange` reentra 8 s depois; hunt inexistente ou `farmHuntFailed` sem outra
  hunt da espécie = etapa pulada na sessão (`farmSkipped`, aviso) e o Salvar/"Zerar contagem" (`farmReset`) tenta de novo. Itens da
  lista ficam fora da venda de drops e do guardar (`farmKeepsItem`, por nome no `items.json`). Botões "Pular item atual"
  (got = qty, persistido) e "Zerar contagem". Logs `farm-alvo`, `farm-espera`, `farm-etapa`, `farm-pulada`, `farm-volta`,
  `farm-reentrada`, `farm-hunt-falhou`, `farm-aviso`, `farm-zerado`. Teste: `node test/farm.test.js` (`loadFarmModule`).
- Guild (patch 1.9 do jogo, 09/10/2026; v3.30.0 = farejador, ROADMAP #32; protocolo completo em `docs/mensagens-do-jogo.md` →
  "Guild"): tudo pelo socket, sem REST. `guild-get { withList }` → frame `guild { guild, me{ gold, donatedToday, donateCap, buff },
  members, hunts (3 Caçadas do dia: kind kill/catch/fish/berry/evolve/egg/boss/orre/nightmare/photo), dailies (por região kanto/
  outland/orre/nightmare, verb kill/catch), tribute{ itemId, itemName, progress, goal, mine, done }, talents, history, invites, list }`;
  `guild-dirty` = releia; `guild-action { action, ... }` com donate{ amount } (gold, teto diário por membro), tribute{ amount } (item
  do dia, consumido), talent{ key } (só Presidente) etc. Módulo `// ---- Guild` antes do Clã: lê 6 s após o socket, a cada 30 min e
  30 s após `guild-dirty`; logs `guild-campos`, `guild`, `guild-get` e `guild-envio` (o que a tela manda). Frame CONFIRMADO no log em
  10/10/2026 01:25Z (4 contas; extras `lifetimeGold`, `daily.kind`, `tribute.id`/`buffKind`, `points{total,spent,available}`,
  `nextSlot.slot`); `donateCap` 500.000 POR MEMBRO (conta2 doou com a conta1 no teto; frame `guild` 170 ms depois, `flash` null);
  erros: "Você já doou o máximo de hoje (500.000 gold)." (v3.31.2: segura até `huntsEndAt`), "Você só pode doar mais N gold hoje."
  (refaz 1x com N), "Você só pode doar até 500.000 gold por dia."; `guild-dirty` chega a todo membro com a janela fechada. v3.31.0 (aba 🛡 Guild,
  ROADMAP #32 etapa 2): `guildDonateGold`/`guildDonateKeep` (doa min(quer − doado, teto − doado, gold − reserva) ao ler o frame),
  `guildTributeEnabled`/`guildTributeKeep` (deposita min(mine − guardar, meta − progresso); `guildKeepsItem` tira o item do dia da
  venda e do guardar), `guildAlerts` (transições entre frames; ligar em UM painel). Toda ação fica em `guildPending` até o frame
  `guild`/`error` (4 s; senão `guild-get` para conferir) e é conferida por `donatedToday`/`tribute.progress`; erro = 1 h sem insistir
  (`guildTriedAt`). Logs `guild-acao`, `guild-doacao`, `guild-tributo`, `guild-aviso`. Nunca automatizar talentos, convites, cargos,
  brasão ou dissolver. v3.32.0 (rota da guild, `// ---- rota da guild` dentro do módulo): `guildFarmTribute` (hunt que mais dropa o item
  do tributo, `lootPerKill`) → `guildHuntEnabled` (hunt da espécie do "Derrotar", até o nível do time) → `guildFishEnabled` (`GET/POST
  /api/game/fishing-tier` na faixa natural + `switchHunt('pesca', 1, 'guild')`, reentra após `fishing-cooldown`); 4ª rota excludente do
  Salvar (treino/captura/clã); espera viagem/cura/troca/Daily; `guildFrom` = volta; `guildOnHuntChange` reentra 8 s depois; falha de
  entrada = `guildFailed` na sessão. Teste: `node test/guild.test.js` (`loadGuildModule`: `// ---- Guild` até `// ---- Clã`, inclui a Pesca).
  v3.42.0: a ordem tributo → Derrotar → pesca NÃO é mais fixa: `cfg.guildRouteOrder` (select "Prioridade" da aba Guild, lista de
  `tributo`/`fish`/`kill`; `guildRouteOrder(d)` normaliza texto/lista e completa com o padrão `GUILD_ORDER_DEFAULT` = tributo → pesca →
  "Derrotar", pedido do usuário em 19/10/2026). `guildPlan` monta as partes e ordena por ela; objetivo `done` ou com a parte no teto sai
  do plano e o próximo entra. Caso 7 do `test/guild.test.js`.
  v3.46.0 (relato do usuário em 24/10/2026, outro PC com 4 contas dedicadas às tarefas: "quando acaba de matar os monstros
  necessários ele não volta pra hunt de caçar"): `guildFrom` só era anotado na troca feita pelo script e vivia em memória — conta
  recarregada já dentro da hunt da guild (`recarga-retomada`) ou que começou na cidade fechava o objetivo com `guildFrom` nulo e
  `guildReturn` não ia a lugar nenhum (`guild-volta { volta: null }`). Agora a origem fica em `localStorage.pgDiscordNotifyGuild`
  (24 h, `guildSaveFrom`/`guildLoadFrom` no 1º `guildRouteTick`, log `guild-origem-lembrada`; é da conta, fora do Exportar/Importar) e
  `guildReturnTarget()` = origem > hunt padrão do painel (`cityIdleHunt`, `idleDefaultSlug`, aba Compras → Parada na cidade), o MESMO
  campo da parada na cidade/viagem/cura (sem campo novo na aba Guild). Plano vazio com origem lembrada também volta. Toda volta por
  objetivo fechado avisa em Alertas por conta (`guild-volta`, independe de `guildAlerts`: este é o aviso da guild inteira, só sai
  com o frame `guild` — 30 min ou `guild-dirty` — e deve ficar ligado em UM painel). Sem destino: fica, avisa o motivo, badge ⚠ e
  linha da rota "no fim volta para …". Caso 8 do `test/guild.test.js` (harness com `localStorage`/`idleDefaultSlug`, `init.store`).
  v3.39.1 (pedido em 16/10/2026: "cada personagem só pode matar 9600 e fica nessa quest"): cada caçada traz `mine` (parte do personagem)
  e `cap` (teto por membro, 40% da meta; bundle "Sua parte: n/cap — o resto precisa vir de outros membros"). `guildHuntCapped(h)` =
  `mine >= cap` com `done: false` → a caçada sai do plano desta conta (motivo `sua parte da caçada "…" fechou`), a rota segue para o
  próximo objetivo ou volta para `guildFrom`. `guildCountKill` soma os `field-kill` na hunt alvo e, na estimativa do teto, pede
  `guild-get` (motivo `parte da caçada no teto`, 1x/2 min) — quem decide é o frame. Aviso `◐ Sua parte … fechou` com `guildAlerts`;
  log `guild` traz `minha`/`teto`. Frame sem `cap` segue como antes. Caso 6 do `test/guild.test.js`.
  v3.62.0 (pedido do usuário em 13/11/2026: "quero o Derrotar das Dailies e não dos Objetivos, são muitos bichos"): a janela da guild
  tem as abas **Objetivos** (`hunts[]`, "Derrotar X & Y" = `guildHuntEnabled`, teto por membro) e **Dailies** (`dailies[{ region, verb,
  progress, goal, done }]`, soma de todos, sem teto). `cfg.guildRegionKill` ("Dailies: derrotar na região") = parte `regiao` do plano
  (`GUILD_ORDER_DEFAULT` ganhou `regiao` no fim; o select "Prioridade" lista as 24 ordens por `guildOrderOptions`). `guildRegionHunt`:
  fica na hunt atual / origem / hunt padrão se já forem da região aberta (a região da hunt atual vence); senão a de maior nível da
  região até o nível do time (sem `_boss`, `rocket_`, pesca); região `active:false` ou `lockedLevel` acima do time não conta. Alvo na
  hunt atual vira a origem (no fim não pula para a hunt padrão). Caso 9 do `test/guild.test.js`.
  v3.63.0 (relato em 14/11/2026: "personagens indo para Orre que não deveriam; só os selecionados"): `cfg.guildAreas` (painel "Regiões"
  da aba Guild, por conta; padrão kanto + outland, vazio = padrão; `guildAreas(d)`/`guildAreaOk(h)`) limita a hunt do tributo, do "Derrotar"
  (`guildHuntFor` devolve `foraDaRegiao`) e as dailies por região. Marcar Orre só nas contas que devem ir. Caso 10 do teste.
  v3.63.1: origem (`guildFrom`) numa região desmarcada é ignorada (`guildFromOk`) e a volta vai para a hunt padrão — a v3.62 gravava a
  hunt de Orre em que a conta já estava como origem, e com Orre desmarcado a rota "voltava" para Orre. Log `guild-volta.origemIgnorada`. Caso 10b.
- Pesca (v3.31.1, farejador; bundle em 10/10/2026, `docs/mensagens-do-jogo.md` → "Pesca"): NPC Pescador → `GET /api/game/fishing-tier`
  `{ skill, inLevel, forNext, selected, cooldownMs, tiers[{ id, unlocked, natural, minSkill, mobLevel, names, fish }] }`;
  `POST /api/game/fishing-tier { tierId }` e depois a tela faz `enter-hunt { slug:'pesca' }` (a pesca É uma hunt de slug fixo
  `pesca`, `FISH_SLUG`); `fishing-cooldown { ms }` = reentrar depois de ms; `fishing-levelup { level }`. Módulo `// ---- Pesca` antes
  do Clã só registra (`pesca-campos` 12 s após a carga, `pesca-cooldown`, `pesca-nivel`, `pesca-abate` = 1º `field-kill` em `pesca`).
  Caçada da guild kind `fish` conta peixes. CONFIRMADO no log em 10/10/2026 01:55Z (conta1): 10 faixas, hunt `pesca`, peixe = `field-kill`
  comum (xp 3, sem loot), `fishing-levelup { level }`. `fishing-cooldown` ainda não visto.
- Verificação humana (v3.40.0, Cloudflare Turnstile; bundle em 18/10/2026, `docs/mensagens-do-jogo.md` → "Verificação humana";
  campos ainda NÃO vistos no log; módulo `// ---- Verificação humana` antes da Cura na Joy, sem config): o jogo pede de vez em quando a
  prova "sou humano" (um clique). `GET /api/auth/human` → `{ mode, until, renewBeforeMs }`; a tela renova sozinha a cada 20 min
  (`POST /api/auth/human { token }`). O servidor exige fechando o socket com o código 4011 (a tela não reconecta até verificar) ou com
  403 `{ code:'human-check' }` no REST (evento `pw:human-check` na janela); janela "🧑 Confirme que você é humano" (`.win-window`),
  widget em `#pw-turnstile-host.on`. O script NÃO resolve o desafio (pedido de "auto resolve" em 18/10/2026 foi recusado: é burlar a
  prova de humano): `trackSocket` ouve o `close` (`humanOnSocketClose`, log `socket-fechado`), `gameApi` chama `humanOnRestForbidden`
  no 403 (e dispara `pw:human-check` para a tela abrir a janela), `humanWatchTick` (2 s) vigia janela/widget (widget `on` por 15 s =
  pendente). Pendente (`humanPending()`, segura `idleBusyReason`) → aviso no canal Captcha (`postWebhook('human')`, vazio = Alertas) em 20 s (`HUMAN_ALERT_DELAY_MS`), repete
  a cada 15 min, avisa ao resolver; resolve por socket religado (4011), `until` renovado no GET (`humanPoll` 20 s; 1º GET sem prazo
  anterior só guarda), janela/widget fechados ou `mode:'off'`. Status na linha do socket da aba Sistema. Logs `humano-campos`,
  `humano-pendente`, `humano-aviso`, `humano-ok`, `humano-desafio`, `humano-erro`. Teste: `node test/human.test.js` (`loadHumanModule`).
- Auto Boss (v3.43.0, aba Treino → Auto Boss, `cfg.bossResumeEnabled` LIGADO por padrão, `bossResumeOnLoss`, `bossAlerts`; módulo
  `// ---- Auto Boss` antes da Verificação humana; bundle em 19/10/2026, `docs/mensagens-do-jogo.md` → "Auto Boss"; frame `auto-boss`
  CONFIRMADO no log em 20/10/2026): o JOGO tem o Auto Boss (Bosses → ⟳, só numa cidade; 1 token por luta, ex. Bronze Boss Token 70000 para Giant Cruel
  `cruel`/Ancient Aero `aerodactyl2`). Socket: tela manda `auto-boss-get`/`auto-boss-start { bossKey, count }`/`auto-boss-stop`;
  servidor manda `auto-boss { active, phase, started, total, wins, losses, loot, fee, spent, reason }` com `reason` só inativo: `done`,
  `lost` (token perdido, PARA), `no-token`, `stopped`, `error`, `left` (qualquer `leave-hunt`/`enter-hunt` encerra) e `hunting`. Pedido do
  usuário em 19/10/2026 ("às vezes para e não continua; retomar o boss caso ele pare"): o script guarda a INTENÇÃO do start da tela
  (`localStorage.pgDiscordNotifyBoss`, 12 h) e, parado sem terminar (`error`/`left`/`hunting`/sem motivo depois de sessão ativa, ex.
  reconexão), sai da hunt, `joy-heal`, confere tokens (`inv-get`) e manda `auto-boss-start` com `total − wins − losses` (teto: tokens);
  4 tentativas por parada (10/20/40/60 s), 10 retomadas por sessão, depois desiste e avisa. `done`/`no-token`/`stopped` encerram; `lost` só
  retoma com `bossResumeOnLoss` (senão encerra e chama `healStart`). Recusa logo após o start na mão (sessão nunca ativa) não é retomada.
  `bossBusy()` (sessão ativa ou retomada pendente) segura viagem, parada na cidade, recarga, rotas (captura/guild/farm/clã/daily sozinha),
  troca de líder e cura — sair da arena mata a sessão. `bossIsArena(slug)` (= termina em `_boss`) tira a arena de `noteHuntChange`
  (`lastRealHunt`) e de `resumeSlugNow`. Logs `auto-boss-campos`, `auto-boss`, `auto-boss-envio`, `auto-boss-get`, `auto-boss-parado`,
  `auto-boss-retomada`, `auto-boss-fim`, `auto-boss-desisti`, `auto-boss-recusado`, `auto-boss-lembrado`. Teste: `node test/boss.test.js`.
  v3.43.1 (conta1, 20/10/2026 02:02–02:10Z: 10 retomadas aceitas, nenhuma luta): o servidor SÓ começa a luta com o personagem dentro da
  arena — no start manual é a TELA que viaja (`nS` → `nb(arena.map)`) e o componente da hunt manda `enter-hunt { slug:'cruel_boss' }`;
  o start do script não fazia a tela viajar (hunt nula, 30 s em `starting`, `error`). Aceito o start, `bossEnterArena` injeta o
  `hunt-resume` sintético (`nudgeClientToHunt`, como `switchHunt`) e, sem a hunt da arena em 4 s (`BOSS_ARENA_WAIT_MS`), manda o
  `enter-hunt` (arena = hunt `*_boss` vista na sessão ou `BOSS_ARENAS[bossKey]`; log `auto-boss-arena`). 3 retomadas seguidas sem a luta
  começar (`fought`/`noFight`, `BOSS_MAX_NO_FIGHT`) desistem antes das 10. `bossOnError` guarda o texto do `error` do jogo para o log
  ("Sua luta de boss anterior ainda está terminando"). `bossKeepsItem` tira o token (fee, 70000) da venda e do guardar na cidade com boss
  pendente/rodando e por 2 h depois de desistir — às 02:11Z a viagem depositou os 97 tokens na família. Casos 9–10 do teste.
  v3.60.0 (conta4 Bruenta, 10–11/11/2026, 100 fichas): a conexão cai (1006) várias vezes por hora e o servidor encerra a sessão, mas a
  LUTA em andamento segue até o fim (~72 s): toda retomada antes disso é recusada com "Sua luta de boss anterior ainda está terminando",
  e as 4 tentativas (10/20/40 s) acabavam antes — o usuário reiniciava na mão. Agora: queda com a última fase `fighting` = espera o que
  falta da luta (`bossFightLeftMs`: duração da última luta `last.durationMs` ou 75 s, + 8 s, entre 8 e 120 s); "ainda está terminando"
  (`BOSS_BUSY_RE`) NÃO conta tentativa (15 s, por até 3 min, log `auto-boss-retomada { fase:"espera" }`); retomada aceita sem a luta
  começar espera 30/60/90/120 s e 5 seguidas (`BOSS_MAX_NO_FIGHT`) pausam; o limite de 10 retomadas vale só para SEGUIDAS sem nenhuma
  luta terminar (`stuck`, zera a cada vitória/derrota); desistir vira PAUSA de 10 min (`BOSS_PAUSE_MS`, até 3, log `auto-boss-pausa`,
  avisa só a 1ª) — sem token desiste de vez (`bossGiveUp(..., true)`). Aba própria 👹 Boss (`TABS` id `boss`, saiu da Treino): iniciar
  pelo painel (`bossStartNow(bossKey, n)`: mesmo fluxo da retomada, motivo `painel`, não conta retomada nem avisa; boss e lutas em
  `pgDiscordNotifyUi`, fora do cfg; `BOSS_NAMES` = cruel/aerodactyl2, máx. 100), "🔁 Retomar agora" (`bossResumeNow`) e "■ Parar"
  (`bossStopNow`: stop do jogo com sessão ativa, senão cancela a retomada). Casos 11–12 do teste.
  v3.60.1 (conta4, 11/11/2026 02:03–02:06Z): retomada com a conta DENTRO da arena (saída só pelo socket: `leave-hunt` + `set-city`) era
  aceita, a tela mandava o enter-hunt da arena e a luta NUNCA começava (30 s em `starting` → `error`, 4x); as que funcionaram (01:31Z e o
  start na mão das 02:08Z) saíram com a TELA na cidade, logo depois de uma recarga. Agora a saída injeta o `field-teleport-city`
  sintético (`nudgeClientToCity`, como a viagem) e espera o `set-city` da tela (`bossOnSetCity`, 6 s; senão manda ele mesmo; log
  `auto-boss-saida { tela, chegouPelaTela }`); 2 retomadas aceitas sem luta (`BOSS_RELOAD_AFTER_NO_FIGHT`) = `doReload` (1x/15 min,
  `reloadAt` na intenção, log `auto-boss-recarga`); na carga nova (`fresh`) o 1º "nada rodando" não conta como luta que não começou.
  Caso 13 do teste.
  v3.61.0 (pedido do usuário em 11/11/2026, conta4 com 300 tokens): o jogo aceita no máx. 100 lutas por pedido. `cfg.bossRepeat` (aba Boss,
  "Repetir até acabar as fichas", padrão LIGADO): `done` vira fim de bloco (`bossNextBlock`: placar somado em `bossWanted.acc`, persistido;
  `bossLastActive` zerado) e o próximo bloco de 100 sai pelo fluxo da retomada com motivo `bloco` (`bossQuiet`: não conta retomada nem avisa)
  8 s depois; sem token na mochila ou `no-token` no bloco = `bossFinish('no-token')` limpo, sem "desisti". `cfg.bossReturnHunt` ("Voltar para a
  hunt quando acabar", padrão LIGADO): `bossGoBack` no fim (concluído, sem tokens, desistiu de vez; derrota só sem a cura na Joy; "Parar" não)
  manda `joy-heal` + `switchHunt(slug, 1, 'boss-volta')` 5 s depois para `from` (hunt de onde o Iniciar do painel saiu) ou `idleTarget()`;
  "Esperar na cidade" recusa. Logs `auto-boss-bloco`, `auto-boss-volta`; o aviso do fim diz "em N blocos". Caso 14 do teste (harness:
  `bossRepeat`/`bossReturnHunt` desligados por padrão, `init.idleSlug`, `state.switches`).
  v3.86.6 (pedido do usuário em 13/12/2026: "fazendo o boss na conta, não sair para fazer a venda/compras"): `tripBossReason()` (módulo da
  viagem) segura a viagem com o Auto Boss rodando/retomando, com o start apertado na tela e ainda sem `active` (`bossStarting`, até 2 min,
  entra em `bossBusy`) e com a conta numa arena `*_boss` feita na mão (sem frame `auto-boss`). Boss que começa NO MEIO da viagem (o
  Auto Boss só inicia na cidade) para as tarefas seguintes e a viagem NÃO volta para a hunt (o `enter-hunt` encerraria a sessão; o
  `tripInHunt` sairia da arena); log `viagem-boss-no-meio`. Casos no fim do `trip.test.js` (`state.boss`, `state.onItens`) e do `boss.test.js`.
- Raid Mundial (v3.64.0, aba própria 🌑 Raid (`TABS` id `raid`), `cfg.raidEnabled`/`raidAlerts` (v3.66.1: `raidReenterMax` REMOVIDO a pedido do usuário — sempre reentra); módulo
  `// ---- Raid Mundial` antes da Invasão Rocket; anúncio e bundle de 18/11/2026, `docs/mensagens-do-jogo.md` → "Raid Mundial"; `raid-state` CONFIRMADO no log em 19/11/2026 02:10Z (`id`,
  `startedAt`, `endsAt` 24 h depois, `participants`); os outros formatos ainda NÃO vistos no log — `raid-campos` registra as chaves): Darkrai em Cerulean, aberta/fechada pela administração (o script segue SÓ o
  `raid-state`, resposta ao `raid-state-get`). A Raid é a hunt de slug fixo `raid_cerulean` (botão RAID da cidade = só viaja + `enter-hunt`).
  `raidTick` (30 s): aberta há 20 s com > 2 min pela frente, dia não esgotado, `raidBlockedReason()` nulo (inclui `invRunActive()`) →
  `raidEnterFlow` (leave-hunt + `nudgeClientToCity`, `joy-heal`, `hunt-resume` sintético para a TELA mandar o único enter-hunt; sem a hunt em
  5 s manda ele). `raidOutgoingBlocked` (no interceptador do `send`, junto do `invOutgoingBlocked`) barra o enter-hunt repetido. `raid-end`
  → log `raid-fim`, aviso, fecha `.rdw-window`, cura e reentra (`wipe`/`restart`/saída sem frame, até `raidReenterMax` por Raid) ou volta
  com `switchHunt(from, 1, 'raid-volta')`; `time` ("Volte amanhã") marca o dia de Brasília (`raidDoneDay`), `defeated`/`ended` encerram a
  Raid; recusa = 5 min, 3 falhas desiste. Estado em `localStorage.pgDiscordNotifyRaid` (dia, tentativas, participação; fora do cfg).
  `invBusy()`/`invBusyReason()` respondem TAMBÉM pela Raid (todas as rotas, viagem, recarga, cura, troca de líder já esperam a invasão);
  só a invasão = `invRunActive()`. `raidIsSlug` entra nas mesmas exclusões do `invIsRaid` (lastRealHunt, retomada, espera, profissão).
  `raid-loot` (itens + buff) e `raid-achievement` viram aviso. Teste: `node test/raid.test.js` (`loadRaidModule`: `// ---- Raid Mundial`
  até `// ---- Invasão Rocket`; timers com prazo, `state.drain(ms)`; `state.env` liga os bloqueios; `init.lastRealHunt`; `init.dom`).
  v3.66.0 (19/11/2026): tempo de arena CONFIRMADO = 5 min por dia (CabralJ `raid-end { reason:"time", stayedMs:300065 }`) e o relógio
  NÃO para fora da arena (`field.raid.endsAt` = fim da estadia, igual depois de sair e voltar; `raid.damage` salvo). O usuário escolheu
  "focar só no líder" (família desligada nos painéis) e o mínimo de tempo morto: `raidCanReenter` reentra enquanto `t.stayEndsAt` (do
  HUD, persistido) − 15 s, sem limite de vezes; sem o tempo no HUD reentra sempre (v3.66.2: NENHUM limite de reentradas, pedido do usuário; quem encerra é o jogo). Queda →
  1 s, `set-city`, `joy-heal` (1,5 s), reentrada 1,5 s depois por `setTimeout(raidTick)` (sem esperar o tique) e a entrada não cura de
  novo (`raidHealedAt`); ~5 s fora da arena. Aviso `raid-fim` só no fim de verdade. v3.66.3 (outro PC: time caiu e a Daily Kill sozinha levou a conta em vez da reentrada): `raidReenterHoldUntil` (45 s)
  faz `raidHolding()` segurar a conta entre o fim da participação e a reentrada (antes ficava solta ~1,5 s; antes da v3.66.0, 30–60 s). v3.66.4: `raid-end.damage` = só a última entrada, `totalDamage` = o dia
  inteiro somando as entradas (CONFIRMADO na conta4 em 19/11/2026: 4 entradas, 3 quedas, 1.446.075 no total, 4–5 s fora da arena
  por queda); o aviso mostra o total. Formatos CONFIRMADOS: `raid-end { reason, bossName,
  bossLevel, look, portrait, damage, totalDamage, rank, participants, hpLeft, hpMax, stayedMs, top[{ name, damage }] }`; `field.raid {
  hpLeft, hpMax, endsAt, raidEndsAt, players, instance, damage, asleepUntil, bossName, bossLevel, look, portrait }`.
  v3.65.0 (pedido do usuário em 19/11/2026: "sequencial, 1 conta de cada vez da família, usando os Pokémon da família; quando acabar
  devolve e a próxima faz"): `cfg.raidFamilyEnabled`/`raidFamilyPokes [{ id, name, level, iv, q }]` (até 5; v3.65.2: o LÍDER DA CONTA fica no time e segue líder, pedido do usuário; o inicial não
  sai do time)/`raidQueuePos` (1..8). Fila SEM config compartilhada: o depósito da família é a trava (escolhidos fora do depósito = outra
  conta está com eles, espera); com eles de volta, a posição N espera (N−1) × 90 s (`raidFamTurn`). `raidFamEquip` na entrada (depois da
  cura): guarda o time original (ids + líder) em `raidFam` (RAID_KEY), `family-action withdraw` (vai para o BOX), `poke-withdraw` dos escolhidos ANTES de
  `poke-store` do resto do time (v3.65.1: o jogo recusa time vazio, "manter ao menos 1 Pokémon"; `raidSwapTeam`), `poke-summon` do líder da conta; v3.65.3: `raidOrderTeam` = depois do líder, do maior nível para o menor (não há mensagem
  de reordenar: guarda todos menos líder/inicial e devolve na ordem; na devolução volta a ordem original do time); outra conta pegou antes = `raidAbort(..., quiet, semFalha)` e
  devolve o que tirou. `raidFamRelease` no fim (sem reentrada), na entrada que falhou e no tique (vez encerrada): time original e líder
  de volta, `familyDeposit` dos escolhidos (só do box), devolução que falha avisa 1x e tenta a cada 2 min. Com `raidFam.held`,
  `raidHolding()` segura tudo (via `invBusy`) e `raidKeepsPoke(id)` tira time original e escolhidos da venda e do guardar; os
  escolhidos nunca viram comida do breeding. Helpers fora do módulo: `pokesSnapshot()`, `familyDepotPokes()`. Casos 11–12 do
  `test/raid.test.js` (`init.game = { pokes, family }`, `init.famFail`); seleção no painel no `test/ui.smoke.js`.
- Dungeons (v3.68.0, aba própria 🏰 Dungeon (`TABS` id `dungeon`), `cfg.dungeonEnabled`/`dungeonKeys { bronze, silver, golden, crystal }`/
  `dungeonPick { cat: dungeonKey }`/`dungeonTab` (kanto|outland|orre|nightmare|auto)/`dungeonFromFamily`/`dungeonReturnHunt`/`dungeonAlertRun`;
  módulo `// ---- Dungeons (v3.68.0)` antes da Raid Mundial; patch de 01/12/2026 + bundle de 03/12/2026, `docs/mensagens-do-jogo.md` → "Dungeons";
  respostas ainda NÃO vistas no log — `dungeon-campos`): pedido do usuário em 03/12/2026 ("não tem auto dungeon; pegar as chaves no estoque da
  família caso não tenha e voltar pra hunt caso não tenha mais chaves; escolher quais chaves rodar, só bronze ou todas na ordem sugerida").
  Tudo REST: `GET /api/dungeon` (estado, `keys{ itemId }`, `activeRunId`, `last`) e `POST /api/dungeon/action` (Solo = `create { dungeonKey, tab,
  difficulty, mode:'solo' }` + `start`; com equipe aberta, `update` + `start`; baú `chest { runId, index:0 }` na hora). A corrida é resolvida no
  servidor e o mapa `dungeon_*` é "cidade" para a tela (sem enter-hunt), então o CICLO roda da cidade: `dgTick` (20 s) → chave usável na mochila
  (ordem Bronze → Silver → Golden → Crystal desde a v3.101.5, pedido do usuário em 01/01/2027: acabar as Bronze antes das Silver etc.; até a v3.101.4 era o inverso; só as marcadas; nível do treinador ≥ mínimo da região) → `dgStartFlow` (leave-hunt +
  `nudgeClientToCity`, `joy-heal`, create+start) → espera `activeRunId` sumir → conta o `last` (`dgOnRunEnd`, só corridas que o ciclo começou) →
  próxima. Mochila sem chave: `dgFamilyKeys` (family-get se velho) e `dgFetchFromFamily` tira TODAS as chaves dos tipos marcados (1 movimento por
  tipo, `familyItemWithdraw`) — fora do ciclo a família é conferida no máx. a cada 30 min. Nada em lugar nenhum: `dgFinish` cura e
  `switchHunt(from, 1, 'dungeon-volta')` (origem lembrada em `localStorage.pgDiscordNotifyDungeon`, senão `idleTarget()`), aviso do fim do ciclo
  em Alertas (corridas, vitórias, baús). `dgBusy()` (ciclo aberto) entra em `invBusy()`/`invBusyReason()` (viagem, parada, recarga, rotas, troca
  de líder, cura esperam); `dgRunActive()` (corrida rodando, leitura < 60 s) segura a entrada da Invasão e da Raid, que passam na frente ENTRE
  corridas. Equipe Dupla/Trio aberta = não mexe. 3 recusas seguidas = encerra e espera 30 min. `dgKeepsItem` tira as chaves da venda e do guardar
  com o módulo ligado. Botões "▶ Jogar agora" (`dgNow`), "■ Parar" (`dgStop`: a corrida atual termina, depois volta) e "⟳ Ler estado". Logs
  `dungeon-campos`, `dungeon-ciclo`, `dungeon-cidade`, `dungeon-inicio`, `dungeon-fim`, `dungeon-bau`, `dungeon-chaves-familia`, `dungeon-volta`,
  `dungeon-espera`, `dungeon-erro`, `dungeon-desisti`. Teste: `node test/dungeon.test.js` (`loadDungeonModule`: `init.game` = servidor falso,
  `state.endRun(outcome)` termina a corrida, `state.env` liga bloqueios).
  v3.68.1 (conta4, 03/12/2026): **chave de Dungeon é ITEM PESSOAL** — o guardar levou "Bronze Dimensional Key: Este item é pessoal e não pode
  ser depositado no baú da família." Logo a família nunca tem chave: `dgStoredKeys` olha 1º o Depot comum (`GET /api/game/depot`, retirada
  `POST /api/game/depot/move { itemId, dir:'withdraw' }`, pilha inteira) e depois a família (`dgFetchStored`, log `dungeon-chaves-guardadas`).
  O usuário confirmou que a corrida SÓ sai na cidade (janela: "Online, em cidade, fora de hunt"); recusa do start que fala de cidade/hunt
  (`DG_CITY_ERR_RE`) = `leave-hunt` + `set-city` na marra e tenta de novo 1x sem contar falha (casos 12–13 do teste).
  v3.82.0 (pedido do usuário em 09/12/2026: "rodar x número de chaves somente e voltar para a hunt quando terminar"): `cfg.dungeonMaxRuns`
  ("Usar no máximo N chaves por ciclo", 0 = até acabarem) e `cfg.dungeonRepeatHours` ("outro ciclo a cada N h", 0 = só pelo "Jogar agora").
  `dgCycle.started` ≥ limite (checado em `dgStep` com a corrida terminada) = `dgFinish('limite de N chaves feito')` (cura, volta, aviso) e
  `dgDoneAt` (persistido em `pgDiscordNotifyDungeon`, sobrevive à recarga) segura ciclo novo (`dgDoneWait`/`dgDoneNote`) até "Jogar agora"
  (`dgNow` zera) ou o intervalo passar; limite 0 ignora `dgDoneAt`. Chaves que sobram ficam na mochila. Log `dungeon-limite`. Caso 14 do teste.
  v3.83.0 (pedido do usuário em 09/12/2026: "upar o Pokémon principal até o lv X" NAS DUNGEONS; ao chegar, parar e voltar): `cfg.dungeonLeaderLevel`
  (0 = desligado). Nível do líder pelo frame `pokes` (`pokesSnapshot()`; `dgLeaderFresh` manda `pokes-get` e espera até 6 s quando a lista é de
  antes do fim da última corrida — `dgLeaderNeedAt` — ou tem > 5 min). No ciclo, líder ≥ alvo = `dgFinish` (log `dungeon-nivel`); fora, não começa
  (espera "já está no lv"); trocar o líder por um mais baixo libera. Lista nunca lida/jogo mudo = segue. `dungeon-fim` traz `xp` (`last.xp { trainer, poke }`,
  CONFIRMADO em 10/12/2026: ~23 M de XP por corrida Bronze em Orre para o líder Rhydon lv 718; parou no alvo 719 e voltou para a hunt). Caso 15 do teste (harness: `init.team`/`state.team`, `init.pokesReply`).
- Golpes usados na hunt (v3.84.0, farejador sem config; módulo `// ---- Golpes usados na hunt` antes do Codex, fora dos recortes;
  pedido do usuário em 11/12/2026: "o Rhyperior usa o Rock Wrecker só a cada 50 s? valide pela conta 2" — o `creatures.json`
  diz 150 / 50 s, mas já errou na regra dos TMs: a Pokepedia só libera TM para o último estágio e o jogo deixou o Rhydon usar o
  Crumbling Rain). O frame `field` traz `hits[]` (bundle de 11/12/2026: `{ slot, move, type, amount, eff, crit, blocked, src, fx,
  dmgDelayMs, ... }`, slot >= 0 = selvagem de `mobs[]` com `hp`/`maxHp`, slot -1 = acerto no nosso Pokémon; formato ainda NÃO visto
  no log — `golpes-campos`). `movesOnField` conta por golpe usos (frames com o golpe; área = 1 uso, vários acertos), acertos, dano,
  % da vida máxima por acerto e o intervalo real entre usos; log `golpes { hunt, lider, minutos, golpes[{ golpe, usos, acertos,
  intervaloMedioS, intervaloMinS, vidaPorAcertoPct, parteDoDanoPct }], recebidos }` a cada 5 min ou na troca de hunt/líder.
  Teste: `node test/moves.test.js`.

  v3.85.0 (simulador de farm, pedido do usuário em 11/12/2026: "um segundo aplicativo que simule farms em Johto e diga a melhor XP"):
  o mesmo resumo `golpes` traz `abates`, `abatesPorMin`, `xpTreinador`/`xpPorAbate`/`xpTreinadorPorHora` (field-kill), `xpLider`/
  `xpLiderPorHora` (poke-xp), `selvagensMax`/`selvagensVivosMedia` e `vidaSelvagem` (maxHp por espécie) — `movesOnKill`/`movesOnPokeXp`;
  janela fecha também sem acerto lido. O app é `tools/simulador-farm.html` (gerado por `python tools/build-simulador.py` a partir do
  template `tools/simulador-farm.template.html`; dados públicos `creatures.json` + `map-markers` embutidos, abre em file://).
  FATOS da Pokepedia (bundle de 11/12/2026): XP por abate é FIXO por espécie (`experience`), e em Johto/Orre multiplicado por
  `johtoXpMul`/`orreXpMul` do catálogo (Gothita de Johto = 548 × 114,27 ≈ 62.620; o painel "XP por abate" da Pokepedia mostra só o
  `experience` cru); `johtoTier`/`orreTier` (0,667/0,8/1) ainda sem uso confirmado (o simulador usa como multiplicador dos stats do
  selvagem, opcional); selvagem da hunt tem vida ×5 e dano ×1,8; vantagem de tipo amplificada (×2→×2,5, ×4→×5,5, resistência ÷1,5);
  stat = round((base + 2×growth) × nível/100 × Qualidade^exp); XP total p/ nível L = round(50/3 × (L³ − 6L² + 17L − 12)). Respawn e
  cadência do líder NÃO são publicados: o app se calibra colando o log (`golpes`). ERRADO no app da v3.85.0 (provado pelo log em
  11/12/2026): vida do selvagem pela fórmula (~20× menor que a real), `range[4]` como nº de selvagens, recarga do catálogo e "mata em
  1 golpe". **Antes de recomendar hunt ou Pokémon para o time, ler `docs/combate-e-xp.md`** (fatos confirmados × hipóteses, medições
  reais por hunt, regras práticas e a lista de erros já cometidos). v3.85.1: log `time` traz `quality`/`ivTotal`/`stats` do time.

  v3.86.0 **Teste de hunts** (pedido do usuário em 11/12/2026: "mudar sozinho e analisar, 20 min por hunt, autônomo"; aba Treino → 🧪,
  botão imediato fora do Salvar; módulo `// ---- Teste de hunts (v3.86.0)` antes dos Golpes): a conta fica N min (padrão 20) em cada
  candidata, mede XP real (field-kill/poke-xp), abates e dano recebido (hits slot -1), volta para a de maior XP/h do treinador e manda a
  tabela em Alertas. Candidatas: lista do painel ou, vazia, hunt atual + 4 melhores da MESMA região até o nível do time pela estimativa
  `htScore` (XP base × √velocidade de matar do melhor golpe sem TM; só escolhe, quem decide é a medida). Durante o teste `switchHunt` de
  outra origem é redirecionado para a hunt do teste (`htRedirect`; já nela = não faz nada, senão as rotas que reentram fariam sair e
  voltar), exceto `invasao` e hunts especiais; o relógio pausa em viagem/cura/Boss/Invasão-Raid-Dungeon/espera/captcha/líder diferente;
  1º minuto não conta; cura = hunt marcada "caiu". Estado em `localStorage.pgDiscordNotifyHuntTest` (sobrevive à recarga), último
  resultado em `pgDiscordNotifyHuntTestLast`. Logs `teste-hunts { fase: candidatas|inicio|redirecionou|hunt-fim|caiu|nao-entrou|fim }`.
  v3.86.1 (pedido do usuário: "ir pelo LVL do jogador; mesmo usando poção às vezes ganha mais XP"): select "Hunts até o nível" do
  treinador (padrão; `htTrainerLevel` = `__poke.api['/api/characters/me'].character.level`, senão `dgLevel()`, senão o do time) ou do
  time; log `candidatas { teto, pelo, nivelTime, nivelTreinador }`. Hunts de Johto têm só 3 níveis: 1000, 1200, 1500.
  v3.86.2 ("só precisa não tomar muito dano"): a melhor = MENOS dano recebido entre as que fazem ≥ (100 − tol)% do maior XP/h
  (painel "Aceitar até N% menos XP/h", padrão 10, `htTol`; vale para teste em andamento); dano também em `vidasPorMin` (maxHp do líder
  no início, `htLeaderHp`). O jogo escolhe o golpe por hunt (log: Rhyperior usa Megahorn/Bug na Hatenna, Rock Wrecker no resto).
  v3.93.0 (pedido do usuário em 21/12/2026: "precisamos analisar Orre também"): toggles "Regiões" (`.pg-dn-ht-area`, `HT_AREAS_ALL`
  kanto/outland/johto/orre/nightmare; fora do Salvar, 5º parâmetro de `htStart`). Nenhuma = a região da hunt atual (4 melhores); uma =
  as 4 melhores dela; mais de uma = hunt atual + as 3 melhores de CADA (`HT_AUTO_MULTI`), a região atual primeiro. Região sem hunt até o
  nível = `semHunt` (aviso no painel). Log `candidatas { regioes, porRegiao, semHunt, estimativa[].regiao }`.
  v3.94.0 (pedido do usuário em 21/12/2026: "ver gold/h, xp/h, pot/h, captura/h" + exportar para virar página HTML): por hunt o teste mede
  também `goldDropsPorHora` (loot do `field-kill` × `npcPrice` do items.json; `goldVendaPorHora` = só o que `sellDecision` vende; o jogo NÃO
  manda gold direto no abate), `pocoesPorHora`/`custoPocoesPorHora`/`goldLiquidoPorHora` (queda do estoque de poções 200–204 entre dois frames
  `inventory` seguidos — `inv-get` a cada minuto medido, `htOnInventory`; pausa zera a base porque a viagem compra; < 2 min de mochila lida =
  `null` "não medido"), `capturasPorHora`/`tentativasCaptura`/`shinys` (`htOnCatch` no `catch-result`), `drops[]` (10 de maior valor) e
  `regiao`/`nivel`. Painel: tabela `#pg-dn-ht-result` (clique no título ordena; verde = melhor da coluna) e botão "📤 Exportar resultado"
  (`htExport`: JSON `_tipo:'piw-teste-hunts'`, sem config nem canais). O aviso no Discord do fim do teste não sai mais (canal Alertas removido
  na v3.92.0). Caso no `test/hunttest.test.js` e no `test/ui.smoke.js`.
  v3.94.1 (decisão do usuário: "o certo é somar tudo, vou vender os raros depois; Strange Pheromone, Boss Token etc. é lucky drop"): o
  Gold/h da tabela é `goldDropsPorHora` = TODO drop pelo preço do NPC, MENOS os de sorte (`htLucky`: `sellFixedNever` + feromônio, Boss
  Token e Rare Pokémon Picture pelo nome), que ficam à parte em `goldSorte`/`dropsSorte`. Não trocar a coluna para o gold da venda automática.
  v3.94.2 (relato do usuário em 21/12/2026: "em loop caindo, volta curar e volta para a hunt; vai ficar 20 minutos morrendo"): a queda só era
  vista pela Cura na Joy (desligada por padrão). Agora `fainted` no frame `field` na hunt do teste = `htFall` (hunt "caiu", mesmo que o
  Auto-Revive fosse levantar o líder) e o teste cura sozinho antes da próxima (`ht.heal`, `htHealStep`: leave-hunt + set-city → `joy-heal` →
  próxima, um passo por tique); com a Cura na Joy ligada ela cura e a volta dela é redirecionada. Última hunt caiu = `htEnd` (cura, depois a
  hunt escolhida; `htRedirect` desvia a volta da cura). Causa não confirmada no log (o teste rodou em outro PC).
  Teste: `node test/hunttest.test.js`.
- Drops de sorte (v3.96.0, aba Treino → 🍀 Drops de sorte, sem config; módulo `// ---- Drops de sorte (v3.96.0)` logo antes do Teste de
  hunts; pedido do usuário em 23/12/2026: "encontrar a hunt com o maior número de kills/h e maior chance de dropar Boss Token e Strange
  Pheromone"). A chance desses dois NÃO é publicada: no `creatures.json` (a MESMA fonte da Pokepedia, que mostra `chance / 1000` em % e só
  as espécies de `pokeId` < 10000) o feromônio vem com `chance: 0` em toda espécie e o Boss Token não está no loot de nenhuma — o catálogo
  NÃO prova onde cai (o usuário confirmou que os dois caem em Orre também). Só dá para medir: `luckOnKill` (no `field-kill`, em toda hunt
  que não seja cidade/pesca/`_boss`/`rocket_`/`raid_`/`dungeon_`) soma por hunt abates, tempo ativo (intervalos entre abates seguidos na
  mesma hunt de até 2 min) e feromônios/tokens (por id 44417/70000 ou pelo nome), em `localStorage.pgDiscordNotifyLuck` (da conta, fora do
  cfg; grava a cada 30 s, na hora em drop de sorte e no `pagehide`). Tabela ordenável (`luckRows`: abates/h, "1 a cada N abates", sorte/h;
  ◌ = menos de `LUCK_SMALL` 5.000 abates), status com a taxa geral e por região (`luckTotals`), "📤 Exportar contagem" (`luckExport`,
  `_tipo:'piw-drops-sorte'`) e "Zerar contagem" (2 cliques). `python tools/soma-drops-sorte.py` soma os 4 painéis pelo disco (`--extra`
  junta o export de outro PC). Log `sorte { hunt, item, qtd, abatesNaHunt }` a cada drop. PENDENTE (passo 4): com dados, ver se a chance
  muda por hunt/região — se não mudar, a melhor hunt é a de mais abates/h; pista não confirmada: 47 espécies de Orre listam o feromônio com
  quantidade 3–5 (nas outras regiões, 1). Teste: `node test/luck.test.js` (loader próprio) e bloco no `test/ui.smoke.js`.
  Na mesma versão: **loot regional** — Orre/Johto/Nightmare têm entrada própria no `creatures.json` (`pokeId` ≥ 10000, campo `area`, mesmo
  looktype e nome da espécie base) com OUTRO loot; `loadHuntCatalog` agora lê o loot delas (`regional(h)`: `huntLootBySlug` e o novo
  `lootId` do `huntCatalog`, usado por `lootPerKill` no farm, tributo da guild e clã; `speciesId` segue sendo a espécie da Pokédex).
  Ao cruzar hunt com espécie pelo `looktype`, SEMPRE filtrar pela `area`.
- Ginásios (v3.45.0, aba própria 🏟 Ginásio (`TABS` id `ginasio`), `cfg.gymEnabled`/`gymBonus`/`gymRedo`/`gymAlerts`; módulo `// ---- Ginásio` antes do
  Auto Boss; protocolo CONFIRMADO no log em 21/10/2026 na conta3, `docs/mensagens-do-jogo.md` → "Ginásio"): 18 ginásios (8 Kanto + 10
  Johto), tudo por REST — `GET /api/game/gyms` (`details[].owned/cooldownMs/bonus.state/npcTeam`, `badges/total`, `badgePerk` = +1% XP
  e +1% drop por insígnia), `POST /api/game/gyms/challenge { gymId, mode:'badge' }` com a luta JÁ RESOLVIDA pelo servidor com o time
  atual (`won`, `badgeEarned`, `log`, `snapshot`; cooldown de 10 min depois), `POST /api/game/gyms/bonus { gymId }` → `{ ok, itemId,
  name, qty, nextAvailableAt }` (pedras de evolução, a cada 48 h; `bonus.state` locked → claimable → cooldown → needWin). Pedido do usuário em 21/10/2026: coletar as
  insígnias que faltam e resgatar a recompensa depois de ganhar. É tarefa da VIAGEM (`ginasio` em `tripTasksFor`/`tripAugment`, pedida
  por `gymAsk` quando `gymPlan()` tem algo): o POST só foi visto com a conta na cidade. v3.45.4: conta JÁ na cidade (parada, "Esperar
  na cidade" pelo botão) = `gymAsk` roda `gymCityWork` na hora (`gymInCity`, log `ginasio-cidade`) em vez de esperar a viagem — relato do
  usuário: "travado em → viagem, o personagem já está parado na cidade"; botão "⚔ Desafiar agora" (`gymNow`) na aba. Derrota = `gymLoss[id]`, e o ginásio só é tentado de
  novo 1x por dia (v3.56.0, pedido do usuário em 03/11/2026: `GYM_LOSS_WAIT_MS` 24 h fixas, sem dobrar; até a v3.55.1 era 2 h dobrando). As
  derrotas ficam em `localStorage.pgDiscordNotifyGym` (`gymLossLoad`/`gymLossSave`, fora do cfg, 7 dias) porque a recarga automática do
  painel zerava a memória e desafiava de novo no mesmo dia; log `ginasio-derrota-lembrada` no 1º tique. Nunca usa `mode:'leader'` nem `/abandon`. O farejador da v3.43.2 (`ginasio-rest` etc.) saiu. Logs `ginasio-campos`,
  `ginasio`, `ginasio-desafio`, `ginasio-bonus-estado` (v3.45.2: estado do bônus de cada vitória, com releitura extra de 3 s; v3.45.3: o bônus é
  resgatado LOGO depois de cada vitória — a recarga da página no meio da viagem matava a passada final de resgates),
  `ginasio-bonus`, `ginasio-erro`, `ginasio-global`. v3.58.0 ("Desafiar todos", patch do jogo de 08/11/2026): `POST /api/game/gyms/challenge-all {}`
  → `{ fought, won, lost, skipped, badgesEarned, badges, total, championOutfit, entries[{ gymId, city, leader, type, status, won, badgeEarned,
  reason }] }` (bundle; formato ainda NÃO visto no log — `ginasio-todos-campos`) enfrenta TODO ginásio aberto; o script só o usa quando os abertos
  são exatamente o plano (`gymAllApplies`): aberto na espera de 24 h por derrota ou já conquistado fora do plano = um a um como antes (senão o
  "todos" desafiaria o perdido ontem ou refaria os conquistados a cada viagem). Erro no "todos" = falha da ida sem repetir um a um; 2 seguidos
  (`GYM_ALL_MAX_FAILS`) = um a um na carga. Logs `ginasio-todos-campos`, `ginasio-todos { pedidos, lutou, vitorias, derrotas, pulados, resultados }`.
  Casos 10/10b do teste. Teste: `node test/gym.test.js` (`loadGymModule`:
  `// ---- Ginásio (v3.45.0)` até `// ---- Auto Boss (v3.43.0)`; `init.api` responde GET/POST; `clock.now`).
- Invasão Rocket (v3.50.0, aba própria 🚀 Invasão (`TABS` id `invasao`), `cfg.invEnabled`/`invHours`/`invKeepEnergy`/`invAlerts` +
  `invJennyEnabled`/`invJennyOffer`/`invJennyKeep`; módulo `// ---- Invasão Rocket` antes do Ginásio; patch notes e bundle de 27/10/2026,
  `docs/mensagens-do-jogo.md` → "Invasão Rocket"; frames `invasion-*`/`field.wave` CONFIRMADOS no log em 28/10/2026 01:00Z (conta1);
  Officer Jenny ainda não vista — `jenny-campos` registra as chaves): evento do jogo a cada 2 h nas horas PARES de Brasília (10 min de entrada, 30 min de invasão, 1 Energia Vermelha
  por entrada — 2/dia, acumula 10; o script NUNCA compra energia com diamantes). A invasão é a hunt de slug fixo `rocket_cerulean`
  (o botão INVASÃO da tela só viaja e manda `enter-hunt`); `invIsRaid(slug)` a tira de `lastRealHunt`/retomada/espera, como
  `bossIsArena`. Fluxo: `invTick` (30 s) → janela pelo relógio (`invWindowAt`, corrigida pelo `invasion-state`) → `invasion-energy-get`
  → hora aceita + energia > reserva + `invBlockedReason()` nulo → `invEnterFlow` (guarda a hunt de volta em
  `localStorage.pgDiscordNotifyInvasion`, sai da hunt pela tela ou `set-city` e, v3.50.1, injeta o `hunt-resume` sintético para a TELA
  mandar o ÚNICO `enter-hunt` — sem a hunt da invasão em 5 s (`INV_TELA_WAIT_MS`) manda o `enter-hunt` direto). NUNCA mandar dois
  `enter-hunt rocket_cerulean`: na 1ª rodada real (conta1, 28/10/2026 01:00Z) o `switchHunt` mandava o nosso E o `hunt-resume` fazia a tela
  mandar outro 4 s depois → "Você já participou dessa invasão. Espere a próxima!" + `invasion-end { reason:'left' }`, energia gasta à toa.
  Dentro: `field.wave` e `field-kill` contam (`fieldSeen`); `invasion-end` → log `invasao-fim`, aviso em
  Alertas (wave, recorde, Rockets, XP, Plans, Nível de Invasão) e `invReturnFlow` (`set-city`, `joy-heal` se `wipe`, volta por
  `switchHunt(from, 1, 'invasao-volta')`). Sem `invasion-end`: 1 min fora da hunt ou janela + 90 s = encerra e volta (`semFrame`).
  Recusa (`invasion-refused`) ANTES do 1º frame ou `enter-hunt` sem frame em 60 s (`INV_CONFIRM_MS`, no tique) = `invAbort` (aviso + volta);
  recusa DEPOIS do 1º frame (enter-hunt duplicado) só loga `jaDentro` — o servidor encerra com `invasion-end`. v3.51.1 (janela da meia-noite
  de 28/10/2026, conta1): o servidor demorou ~20 s, o componente da hunt da tela REENVIOU o enter-hunt sozinho (10 s sem `field`), a recusa
  "já participou" (do reenvio) chegou 2 s ANTES da energia cair (a 1ª entrada valeu) e o script abortou com a conta já dentro. Agora
  `invOutgoingBlocked(m)`, chamado pelo interceptador do `send` ANTES de `handleOutgoing`, barra (não envia, não passa pelo `setHunt`) todo
  `enter-hunt rocket_cerulean` depois do primeiro da rodada (`sentAt`), durante a volta e por 20 s depois do fim (`INV_BLOCK_AFTER_MS`; log
  `invasao-enter-hunt-barrado`); o nosso enter-hunt direto sai com `sentAt` zerado e passa. "Já participou" antes do 1º frame espera 15 s
  (`INV_REFUSE_GRACE_MS`, `r.refusedAt`) por um frame antes de abortar (`invasao-recusa-ignorada` se ele vier); outras recusas abortam na hora.
  v3.51.2 (pedido do usuário em 28/10/2026, "apertar no botão Continuar" da janela de resultado): no bundle o "Continuar" da janela "Resultado
  da Invasão Rocket" é SÓ `onClose` — nada vai ao servidor e a recompensa já vem no `invasion-end`; mesmo assim `invCloseResultModal` aperta
  `button.irw-ok` 3 s depois de ela aparecer (`INV_MODAL_HOLD_MS`; senão Esc; log `invasao-resultado { fechada, como }`) para a janela não
  ficar cobrindo a tela, e o saldo da Jenny é relido 6 s depois de TODA rodada (`INV_JENNY_AFTER_END_MS`, mesmo sem a troca ligada; log
  `jenny { motivo:'fim da rodada', saldo }`, status "N Rocket Plans na Jenny"). Não existe passo de "coletar": não inventar um.
  Harness: `api.telaEnter(resume)` simula a tela mandando/reenviando o enter-hunt pelo filtro (`state.blocked`); `init.dom` é o `document` falso da janela de resultado. Entrada feita NA MÃO pelo botão da tela também é
  acompanhada (`invOnHuntChange`, origem `tela`) e volta para `idleTarget()`. `invBusy()`/`invBusyReason()` entram nos mesmos gates do
  `bossBusy` (viagem, parada na cidade, recarga, rotas, troca de líder, cura — a queda do time ENCERRA a rodada, quem cura é a volta).
  Rocket Plans = item 240 (`invKeepsItem`: fora da venda e do guardar). Officer Jenny (Shopping): `invJennyRead` a cada 2 h e após
  cada rodada; `invJennyAffordable()` = (saldo − reserva) ÷ custo da oferta escolhida (chave `key` da janela; nome também vale);
  tarefa `jenny` da viagem (`invJennyCityWork`: `set-city shopping`, exchange em série, outfit 1x, `inv-get` + `balls-get`). O select
  do painel lista as ofertas lidas (`renderInvOffers`). A medalha o script no máximo compra; usar é do jogador. Botões "Entrar agora"
  (`invNow`, ignora horas/reserva) e "Trocar agora" (`invJennyNow`). Horas no status são no fuso do PC; a lista `invHours` é em Brasília.
  Teste: `node test/invasion.test.js` (`loadInvasionModule`: `// ---- Invasão Rocket` até `// ---- Ginásio (v3.45.0)`).
- Guardar na cidade (v3.18.0, aba Venda, ROADMAP #23, módulo `// ---- Guardar na cidade` antes da Viagem): tarefa
  `guardar` no fim de toda viagem; drops → Depot (`POST /api/game/depot/move { itemId, dir:'store' }`, pilha inteira) ou
  família (`family-action item`); Pokémon não vendidos → só família (o box JÁ é o Depot comum de Pokémon). Lista escolhida
  `depositFamilyList [{ id, name, keep }]` (v3.19.0) vai primeiro, de qualquer origem; o guardar NUNCA gera viagem própria. Família via
  `familyAction(payload, evento, dados, check)`; limite diário em `lastFamily.movesCap`. O que entra na família é DELA.
  v3.24.2: sem resposta ao `family-get` em 5 s o guardar pede de novo (mais 15 s) e, ainda mudo, erra com "o jogo não
  respondeu" — antes `lastFamily` null virava "a conta não está numa família" (bobosky, 02/10/2026, jogo lento). O log
  `familia` traz `chaves` do frame quando vem sem `family`. Harness: `init.familyReply: false` = jogo mudo.
  v3.37.1: `familyAction` sem frame em 5 s (`KEEP_TIMEOUT_MS`) NÃO falha na hora: manda `family-get` (log `familia-confere`) e
  espera mais 10 s (`KEEP_CONFIRM_MS`); qualquer frame `family` passa pelo mesmo `check`, e o log da ação sai com `conferido: true`.
  Causa (14/10/2026, 4 contas, "Transaction API error: Unable to start a transaction in the given time."): a retirada/depósito
  respondeu 12–56 s depois e TINHA acontecido, mas o breeding desistia e esperava 30 min. No breeding, "sem resposta do jogo" é
  falha transitória como "durante a hunt" (retry em `BREED_HUNT_RETRY_MS` 3 min). Caso 12 do `test/breeding.test.js`.
  v3.71.2 (relato do usuário em 05/12/2026, outro PC sem log: "Boss Token e Strange Pheromone ficando no personagem, às vezes guarda e
  às vezes não"): o guardar era só carona de viagem com OUTRA tarefa — sem nada para vender/comprar, a viagem do relógio saía vazia e a
  lista da família ficava na mochila. Agora `depositFamilyListWanted()` (item da lista na mochila lida `sellBag`, acima da reserva, sem
  trava; 30 min depois do último guardar) põe a tarefa `guardar` em `tripAugment`; a mochila é lida na hunt também com a lista preenchida
  (`sellBagForFamily`). Travas da lista em `depositListHoldReason`, e o log `guardar-cidade.segurados` diz o motivo de cada item que
  ficou (ex.: Bronze Boss Token segura por `bossKeepsItem` com Auto Boss pendente/rodando ou 2 h depois de desistir, ou por ser o item
  da revenda em ciclo).
  v3.71.3 (CAUSA REAL, log da conta de 05/12/2026): a Bronze Dimensional Key estava na lista da família; o jogo recusa com "Este item
  é pessoal e não pode ser depositado no baú da família." e o texto casava com `FAMILY_STOP` pela palavra "família" → movimentos zerados
  e o Boss Token/Strange Pheromone, depois dela na mochila, nunca eram tentados (às vezes guardava = a Key não estava na mochila).
  Agora `DEPOSIT_PERSONAL_RE` (/pessoal/) não encerra a família; o id fica em `localStorage.pgDiscordNotifyPersonal` (log
  `guardar-item-pessoal`) e o item vai para o Depot comum (`depositPersonalToDepot`, pilha inteira; com reserva > 0 fica). Caso final do
  `test/deposit.test.js`.
- Clã (v3.17.0, aba Profissão, ROADMAP #22, módulo `// ---- Clã` antes da Viagem): `GET /api/game/clans` (tarefa em
  `nextTask`: items/caught/kills), `POST /clans/rankup`, `/clans/change { clan, targetRank }` (só a 1ª entrada, grátis;
  NUNCA trocar de clã, custa diamante), `POST /api/game/convert { baseItemId, packs }` (100 base = 1 item de clã, mapa
  `CLAN_CONVERT`), mochila pelo frame `inventory` do `inv-get`. Converter e subir de rank só na viagem (tarefa `cla`); a
  venda de itens e de Pokémon respeita `clanKeepsItem`/`clanKeepsSpecies`. `clanRoute` é a 3ª rota excludente do Salvar.
  v3.20.5: a rota do clã só espera a Daily enquanto ela está em andamento (`dailyWantsHunt`; feita/resgatada não segura);
  item pedido que já é drop vira `base.direto` (sem conversão); toda espera tem motivo em `clanWait` (painel "parado: …",
  log `cla-espera`), nunca mais "escolhendo a hunt…" mudo.
  v3.20.6: viagem urgente para subir de rank (`clanAskTrip`) confirma com o jogo antes e é refeita a cada 5 min enquanto
  a tarefa seguir pronta (máx. 3 por rank; antes era 1 por rank e a subida caía na viagem do relógio). `refreshClan(true)`
  com leitura em andamento espera e lê de novo. Na cidade, log `cla-cidade { ok, nivelOk, convertido, falta }`.
- Rota de captura / Pokédex (v3.10.0, aba Profissão): hunts em `GET /api/game/map-markers` (público, `hunts[{ slug,
  name, level, area, looktype }]`, level 0 = cidade), espécies em `GET /game/creatures.json` (público, `creatures[{
  pokeId, name, looktype }]`, pokeId < 10000 = normal), capturadas em `GET /api/game/pokedex` (auth, `species[{ id,
  caught }]`), profissão em `GET /api/game/professions` (`speciesCount`, `nextStep.species{have,need}`). Espécie da
  hunt = mesmo `looktype`. Espécie "feita" (v3.13.2) = `caught` na Pokédex OU exemplar na conta (frame `pokes`, `catchOnPokes`)
  OU no depósito da família (`catchOnFamily`, por nome): a Pokédex só registra capturas feitas por ela, e o usuário não
  quer repetir o que já tem (ver `speciesDone`). A rota MANDA na hunt (v3.13.3): a SPA reenvia `enter-hunt` da
  última hunt escolhida na tela a cada reconexão; `catchOnHuntChange` (chamado por `setHunt`) volta para a hunt do
  alvo 8 s depois de qualquer entrada em outra hunt, exceto a da Daily. O script joga bola com `{ type:'catch', pendingId, ballId }` só com `catchRouteAuto`;
  respeita `catch-cooldown { leftMs }` e `catch-result.cooldownMs`. `field-init { slug }` define a hunt atual se o
  script não viu o `enter-hunt`. Rota de captura e rota de treino são excludentes (Salvar desliga a outra).
- Profissão: subir de rank sozinho (v3.52.0, aba Profissão → bloco "Profissão", `cfg.profRankupEnabled`/`profFromDepot`/`profFromFamily`/
  `profRoute`; módulo `// ---- Profissão: subir de rank` entre o Clã e o Guardar na cidade; bundle de 02/11/2026, `docs/mensagens-do-jogo.md`
  → "Pokédex e mapa"; formatos de `pictures`/`kills`/`berries` ainda NÃO vistos no log — `profissao-campos` registra as chaves): pedido do
  usuário em 02/11/2026 ("auto subir o rank; pegar as Rare Pokémon Picture no depot da família se necessário"). `nextStep` do
  `GET /api/game/professions` traz `species`/`pictures`/`berries?`/`kills[{ type, have, need }]` e `ok`; quem conta os abates por tipo é o
  SERVIDOR (o script só estima no `field-kill`, `noteProfKill`). `profTick` (60 s) lê a cada 2 min (1 min com a rota) e pede viagem urgente
  com `ok` (3 por rank, 5 min; `profReadyAsk`) ou quando SÓ faltam pictures e a família (último frame) cobre; carona (`profWantsCity`) quando
  só faltam pictures (confere o Depot na cidade; sem nada, 1x/30 min). Na cidade (`profCityWork`, tarefa `profissao`): Rare Pokémon Picture
  (item 59195) buscada no Depot comum (pilha inteira) e na família (quantidade exata) SÓ quando as duas juntas completam a conta, relê e
  `POST /professions/rankup {}` com `ok`; conta parada na cidade pelo botão "Esperar na cidade" faz na hora. `profKeepsItem` tira a picture
  da venda e do guardar. `profRoute` ("Caçar o que falta") = 6ª rota excludente do Salvar: hunt cuja espécie tem o tipo que mais falta
  (nota 1/falta, até o nível do time, 80% para não trocar à toa), origem em `localStorage.pgDiscordNotifyProf` (24 h; plano vazio com origem
  lembrada também volta — lição da guild v3.46.0) e `cityIdleHunt` como último recurso. Botão "⬆ Subir agora" (`profNow`: na cidade faz na
  hora, na hunt pede a viagem; vale com o módulo desligado). Nunca escolhe/troca a profissão nem gasta talento. `refreshProfession` da rota de
  captura delega para `profRefresh`. Logs `profissao-campos`, `profissao`, `profissao-pictures`, `profissao-cidade`, `profissao-rank`,
  `profissao-espera`, `profissao-alvo`, `profissao-volta`, `profissao-hunt-falhou`, `profissao-origem-lembrada`, `profissao-erro`.
  Teste: `node test/prof.test.js` (`loadProfModule`; `state.env` liga hold/daily/inHunt, `init.family` o depósito da família).
  v3.52.1 (conta2 CabralJ, 03/11/2026 00:03–01:22Z, 1º log real: `nextStep.kills[{ type, have, need }]` e `pictures{ have, need }`
  CONFIRMADOS; `pictures.have` subiu 0→1 com o shiny da hunt = mochila; a rota foi a dratini pelo DRAGON, fechou e voltou): com os
  abates fechados sobraram "espécies 85/100" e "pictures 1/50" e a conta ficou parada em igglybuff ("nada a caçar") — a Rota de captura
  tinha sido DESLIGADA pela exclusividade do Salvar e ninguém caçava as espécies; e as pictures da família nunca eram buscadas porque
  a carona exigia "só faltam pictures". Agora (1) **espécies pela rota de captura**: `profWantsSpecies()` (rota ligada, faltam espécies
  e `profPlan()` vazio — abates primeiro) faz `catchRouteActive()` valer com o toggle da captura desligado (`catchForProf()`; áreas,
  nível máximo e bola do painel valem); nesse modo `speciesDone` só aceita a Pokédex (conta/família NÃO contam: a profissão conta as
  capturas do personagem); `profTick` chama `catchEnsure('profissão')` ('alvo' | 'carregando' | 'esgotada' = nada novo nas áreas, relê
  em 30 min), guarda `profFrom` antes de entregar a hunt e espera com "espécies pela rota de captura (alvo …)"; espécies fechadas ou
  rota desligada → `catchStop` (log `captura-solta`) e volta para a origem; `finishCatchRoute` pela profissão não mexe no toggle nem
  avisa (`captura-concluida { pelaProfissao }`); esgotada → volta com a dica "amplie as áreas ou o nível na Rota de captura".
  (2) **carona das pictures em qualquer viagem** (`profWantsCity` com `pictures > 0`, não mais `soPictures`): traz do Depot/família
  quando as duas completam a conta, mesmo faltando espécies — a picture fica na mochila protegida. Caso 9 do `test/prof.test.js`
  (`init.catch = { status, target }` simula a rota de captura) e caso 10 do `test/catch.test.js` (`init.profWantsSpecies`).
- Guarda de venda do PokeGrid (v3.13.4): o `index.html` do PokeGrid injeta `SELLGUARD`, que embrulha o `fetch` do
  painel e abre `window.confirm` ("PokeGrid: voce esta vendendo coisas valiosas") em `POST /api/game/pokemon/sell` com
  shiny ou qualidade ≥ 1.7 e em `POST /api/game/shop/sell` com item travado (Strange Pheromone, Rare Pokémon Picture e
  os da engrenagem). O confirm nativo trava a página. O script desliga a guarda SÓ durante os POSTs de venda via
  `withoutPokeGridSellGuard()` (interruptor oficial `window.__pgSellGuardOn`, restaurado no `finally`); nas vendas
  do script quem manda são as regras do painel. Marcador de presença: `window.__pgSellGuard`.
- Nome do personagem: `window.__poke.api['/api/characters/me'].character.name` (mesmo caminho
  que o PokeGrid usa para nomear abas). NÃO usar `.phud-name` — é o Pokémon ativo, não a conta.

## Diagnóstico sem console

- O script guarda até 200 eventos em `localStorage.pgDiscordNotifyLog` (v3.20.2: tipos barulhentos com cota própria em
  `LOG_NOISY`, ex. `catch-result` 25, para import/viagem/clã durarem horas; `script-carregado { versao }` a cada carga;
  `balls` no máximo 1x/min; socket rastreado,
  `catch-result` recebidos, decisão dos filtros, cooldown, resposta do webhook). A URL do socket é
  gravada SEM a query string (ela carrega o JWT da sessão). O botão
  **Copiar log** do painel copia esse JSON.
- O localStorage de cada painel do PokeGrid fica em disco em
  `%APPDATA%\pokegrid\Partitions\conta{1..4}\Local Storage\leveldb\`. Use
  **`python tools/read-panel-logs.py`** (ou o comando `/log`): é um leitor de LevelDB em Python puro
  (`.log` = write-ahead sem compressão, `.ldb` = blocos Snappy; a última gravação vence) que imprime a
  config e o log de cada painel com os webhooks redigidos. Não tente ler os arquivos "por texto": os
  `.ldb` são comprimidos e o JSON aparece picado. Ao usar, NUNCA copiar a URL do webhook para a
  conversa ou para arquivos do repo.
- Combate, XP e escolha de hunt/time (medido no log × hipótese): `docs/combate-e-xp.md`. Ler ANTES de recomendar hunt ou Pokémon.
- Referência de TODAS as mensagens do WebSocket (cliente→servidor e servidor→cliente) levantadas do
  bundle do jogo, com o passo a passo para refazer: `docs/mensagens-do-jogo.md`. Consultar antes de
  planejar feature nova; formatos só valem como confirmados depois de vistos no log.

## Regras do projeto

- **NUNCA commitar URLs de webhook do Discord** (nem em exemplos com IDs reais). O repo é
  público e o Discord desativa webhooks vazados. Toda config do usuário vive no `localStorage`
  (chave `pgDiscordNotifyCfg`), editada pelo painel 🔔 que o próprio script cria.
- **Painel 🔔 (v3.5.0, proposta em `docs/design-painel.md`, mockup em `docs/mockup-painel.html`)**: 5 abas
  por objetivo (Avisos, Bolas, Venda, Treino, Sistema), cabeçalho com 5 pontos de estado, rodapé fixo com
  `#pg-dn-msg` (tipos ok/info/warn/error; warn/error ficam até o próximo clique) + **Testar canais** +
  **Salvar**. CSS em `PANEL_CSS` (`<style id="pg-dn-style">`, tokens `--dn-*`, classes `.dn-*`), sem estilo
  inline. `readForm()` devolve o rascunho no formato do `cfg` e é a ÚNICA leitura do formulário: Salvar
  (global, com os mesmos efeitos colaterais de sempre) faz `Object.assign(cfg, draft)`; `moduleState(tab, d)`
  calcula o badge ('on'|'off'|'warn'|'danger') a partir do rascunho com o painel aberto e do `cfg` fechado.
  Edição marca `dirty` ("● Alterações não salvas"; reabrir o painel não chama `fill()` enquanto sujo).
  Aba ativa em `localStorage.pgDiscordNotifyUi` (fora do `cfg`, não entra no Exportar/Importar). Os ids
  `#pg-dn-*` e as chaves de `cfg` são os mesmos de antes; ao criar campo novo, adicionar em `fill()`,
  `readForm()` e, se for liga/desliga de módulo, em `moduleState`/`stateSummary`. A versão vem da const
  `VERSION` (manter igual ao `@version`). Reserva de gold (`autoBuyGoldReserve`) foi removida na v3.5.0.
- **v3.92.0 (pedido do usuário em 21/12/2026: "deixar somente o poke-captura e o canal de compras")**: o painel só tem DOIS canais,
  Capturas (`webhookUrl`, recebe também shiny) e Compras (`webhookBuy`: Mercado Global, Fast Buy e vendas). Os campos Shinys, Alertas,
  Nível e Captcha saíram; `migrateCfg` zera `webhookShiny/Alerts/Level/Human` (as chaves continuam no cfg, sempre vazias) e
  `postWebhook('alert'|'level'|'human')` só gera `webhook-sem-canal` no log. Os badges não ficam mais ⚠ por falta de Alertas/Nível.
  Os textos do painel que ainda citam "canal de Alertas" são de avisos que NÃO saem mais. Não recriar os campos sem pedido; o texto
  abaixo descreve o roteamento antigo, que segue no código.
- Webhooks por tipo de evento: `webhookUrl` (capturas, principal), `webhookShiny`, `webhookAlerts`,
  `webhookLevel` e `webhookHuman` (v3.41.0, canal "Captcha": verificação humana pendente/resolvida; vazio = cai em Alertas, pedido
  do usuário em 18/10/2026), e `webhookBuy` (v3.70.0, canal "Compras", pedido do usuário em 04/12/2026: SÓ o Mercado Global
  (pedidos e revenda em ciclo; v3.70.1 a pedido do usuário: bolas e refil voltaram para Alertas), `postWebhook('buy', ...)`; vazio = cai em Alertas; o alerta de estoque baixo segue em Alertas). Todo envio passa por `postWebhook(kind, payload, meta)` com `kind` em
  `capture|shiny|alert|level|human|buy`. **Sem fallback desde a v3.5.1** (pedido do usuário: só enviar se o canal
  estiver preenchido): `alert` e `level` com canal vazio NÃO são enviados (ficam só no log como
  `webhook-sem-canal`); a única exceção é `shiny`, que cai em `webhookUrl` por ser uma captura. Os badges
  do painel ficam ⚠ quando um módulo está ligado sem o canal dele, e o Salvar avisa. Eventos novos (ROADMAP)
  devem usar `postWebhook('alert', ...)`, nunca `fetch` direto.
- Semântica de filtro (duas etapas, ver `handleGameMessage` e `passesQualityFilter`):
  1. Nome: lista VAZIA ou `notifyEveryCapture` = qualquer Pokémon; lista preenchida = só os listados.
     Shiny com `notifyShiny` passa direto pelas duas etapas.
  2. Qualidade (decidida DEPOIS do `poke-delta`): `minTier` ('' = sem filtro; chave em minúsculas,
     ex. `legendary`), `minTierIv` (v3.4.1: poder mínimo exigido de quem passa pela raridade; 0 = qualquer)
     e `minIv` (0 = sem filtro; compara com `ivTotal` 0..192). Passa se (raridade ≥ mínima E poder ≥
     `minTierIv`) OU poder ≥ `minIv`. Nenhum configurado = passa tudo (inclusive sem dados). Sem dados (timeout do
     delta, 20 s) com algum filtro = NÃO passa (v3.24.6, "eu não quero receber notificação sem o IV"; até a v3.24.5
     passava para não perder um raro). Não voltar a passar sem pedido. `cooldownSeconds` (painel) é o intervalo mínimo entre
  avisos do mesmo Pokémon; padrão 0 = avisar todas. Configs anteriores a `cfgVersion: 2` tinham 30s
  fixos e são migradas para 0 no `loadCfg()`.
- Shiny do aviso (v3.101.4; conta4, 01/01/2027: 3 avisos de shiny e nenhum shiny no box nem na família): o `catch-result` do
  Auto-Catch pode vir sem `shiny` e sem `pendingId`; aí o shiny vinha da fila `pending` PELO NOME, e um shiny da espécie parado
  na fila marcava toda captura comum dela. Agora isso é palpite (`info.shinyGuess`): o `poke-delta` do capturado decide
  (`applyPokeDetails`), e sem delta não é shiny (log `shiny-palpite-errado`). `shiny` explícito ou casado por `pendingId` não muda.
  Log `familia-shinys { total, lista }` (v3.101.3) = shinys do depósito da família, 1x por carga e quando muda.
- Comparações de nome sempre via `normalize()` (minúsculas, sem acento).
- Exportar/Importar (v3.20.1): o PokeGrid LIBERA a escrita na área de transferência (`clipboard-sanitized-write` no
  `main.js`) e NEGA a leitura: Exportar copia, mas o Importar só funciona com Ctrl+V na caixa. Exportar leva o que está
  na tela (rascunho se houver alteração não salva) + `_drops` (ids de `pgDiscordNotifyDrops`); Importar registra
  `config-importada`/`config-import-falhou` no log e avisa quando a config veio de versão mais nova que a do painel
  (painel não recarregado). `test/config.roundtrip.js` exige que o fixture cubra TODA chave do cfg: feature nova com
  campo novo precisa entrar lá. v3.55.0: `sellProfiles` de um export antigo viram a lista única no `migrateCfg` (o import não soma mais: a lista que veio substitui);
  `test/config.live.js` importa num painel vivo (em hunt, com perfis próprios).
  Configs guardadas (v3.67.0, aba Sistema, pedido do usuário em 24/11/2026: "importar uma config nova e poder voltar para a
  antiga"): cópias inteiras do cfg em `localStorage.pgDiscordNotifyCfgSnaps` (FORA do cfg, por painel, não entra no Exportar).
  Manuais até 20 (mesmo nome substitui); antes de todo Importar e todo Carregar, `snapAdd(…, true)` guarda a atual como
  automática "antes de …" (5 últimas); sem conseguir guardar, NÃO troca. Importar e Carregar usam o mesmo `applyWholeCfg`.
  Excluir confirma com 2 cliques (nada de `window.confirm`). Coberto no `test/ui.smoke.js`. Cada PC tem a própria cópia do script no
  PokeGrid: "não importou" em outro PC costuma ser painel sem Atualizar/⟳ (a versão aparece no topo do 🔔).
- Colar com o botão direito (v3.15.1): o webview do PokeGrid não tem menu de contexto e o jogo captura teclas, então
  `pasteInto(el)` (contextmenu em qualquer input de texto/textarea do painel, e o botão "📋 Colar" do Importar) tenta
  `navigator.clipboard.readText()`, depois `execCommand('paste')`, senão avisa. Exportar carimba `_versao/_exportadoEm/
  _conta`; Importar apaga toda chave `_*`, e o `flash` resume o que entrou (round-trip testado em jsdom: sem perdas).
- Idioma: comentários, UI e mensagens em pt-BR (o usuário é brasileiro).

## Decisão: sem config compartilhada automática

O usuário descartou (set/2026) a sincronização de config entre painéis via sync-server local
(v3.0.0, revertida na v3.0.1) por ser complicada demais. Config é por painel; para copiar entre
contas existe Exportar/Importar no painel. Não reintroduzir sem pedido explícito.

## Roadmap e comando /feature

As features planejadas estão em `ROADMAP.md`, cada uma com mensagens do jogo envolvidas, config,
UI e pendências. O usuário invoca `/feature <número ou nome>` (comando em `.claude/commands/feature.md`)
para implementar uma delas. Ao concluir, marcar o status no ROADMAP e seguir o fluxo de release.

## Fluxo de release

1. Editar `piw-discord-notify.user.js` e **bumpar `@version`** no cabeçalho e a const `VERSION`
   (usada no `console.log` final e no cabeçalho do painel).
2. Commit + push para `main`. O usuário atualiza pelo botão "Atualizar" do PokeGrid, que
   rebaixa o arquivo do GitHub e pede reload dos painéis (a config em localStorage sobrevive).
3. Sem tags/releases por enquanto — o PokeGrid sempre baixa o `main`.

## Como testar

- **Testes isolados em Node** (sem DOM): `node test/level.test.js`, `node test/route.test.js`,
  `node test/reload.test.js`, `node test/daily.test.js`, `node test/catch.test.js`, `node test/pokesell.test.js` e
  `node test/huntloot.test.js` (tabela de drops por hunt, via `loadCatchModule`),
  `node test/deposit.test.js` (`loadDepositModule`: `// ---- Guardar na cidade` até `// ---- Viagem à cidade`),
  `node test/clan.test.js` (`loadClanModule`: `// ---- Clã: subir de rank` até `// ---- Viagem à cidade`),
  `node test/dailyauto.test.js` (daily sozinha, mesmo `loadDailyModule` com `init.team`/`init.huntCatalog`/`init.store`) e
  `node test/balls.test.js` (`loadBallsModule`: módulo de bolas + `checkBallStock`), `node test/supply.test.js`
  (`loadSupplyModule`: `// ---- Refil de poções e revives` até `// ---- Mercado Global`), `node test/sell.test.js` (`loadSellModule`:
  `// ---- Venda automática de drops` até `// ---- Venda automática de Pokémon`; decisão por item, migração dos perfis, mochila pelo frame
  `inventory`, venda na cidade com Mark + Stone Researcher; `init.familyListEntry`/`init.clanKeepsItem` seguram itens), `node test/market.test.js` (`loadMarketModule`:
  `// ---- Mercado Global` até `// ---- Venda automática de drops`; `init.api` responde GET lista/POST compra, `init.items` catálogo), `node test/heal.test.js`
  (`loadHealModule`: `// ---- Cura na Joy` até `// ---- Volta da cidade`), `node test/gift.test.js` (`loadGiftModule`:
  `// ---- Daily Gift` até `// ---- Clã: subir de rank`), `node test/idle.test.js` (`loadIdleModule`:
  `// ---- Volta da cidade` até `// ---- Lógica principal`; estado dos outros módulos em `init.env`), `node test/trip.test.js`
  (`loadTripModule`: `// ---- Viagem à cidade` até `// ---- Recarga automática do painel`; timers avançam o relógio falso) e
  `node test/details.test.js` (`loadDetailsModule`: `// ---- IV e qualidade do indivíduo capturado` até `// ---- Alerta de
  nível do líder`; timers ficam em `state.timers` e `state.fire(ms)` dispara os desse prazo) e `node test/evolve.test.js`
  (`loadEvolveModule`: `// ---- Evolução automática` até `// ---- Poke Slot Machine`; `init.api` responde GET/POST /evolve, `init.city`) e
  `node test/slot.test.js` (`loadSlotModule`: `// ---- Poke Slot Machine` até `// ---- Daily Gift`; `init.api` responde GET golden-stars e
  POST roll/pick, `init.city`; `clock.now` relógio, `clock.rnd` o Math.random) e `node test/breeding.test.js` (`loadBreedModule`:
  `// ---- Breeding automático` até `// ---- Clã: subir de rank`; `init.api` responde center/quote/breed/hatch, `init.pokes` lista do box
  mutável em `state.pokes`, `init.freshPokes(n)` resposta ao n-ésimo `pokes-get`, `init.family` depot, `init.familyAction(payload)`).
  `node test/farm.test.js` (`loadFarmModule`: `// ---- Farm por lista` até `// ---- Guild (v3.30.0)`; `init.huntCatalog`, `init.creatures`,
  `init.items`, `init.team`, `init.env` mutável em `state.env` para viagem/cura/troca/líder/daily).
  `node test/gym.test.js` (`loadGymModule`: `// ---- Ginásio (v3.45.0)` até `// ---- Auto Boss (v3.43.0)`; `init.api` responde GET
  /api/game/gyms e POST challenge/bonus; `state.calls`/`state.trips`/`state.hooks`; `clock.now`).
  `node test/boss.test.js` (`loadBossModule`: `// ---- Auto Boss` até `// ---- Verificação humana`; `state.sent` = enviados ao jogo,
  `state.onSend` reinjeta em `api.onOutgoing` como o `handleOutgoing`, `state.heals` = chamadas a `healStart`, `state.fire(ms)` timers).
  `node test/human.test.js` (`loadHumanModule`: `// ---- Verificação humana` até `// ---- Cura na Joy`; `state.api` responde ao GET
  /api/auth/human, `state.dom` simula janela/widget, `state.fire(ms)` dispara os timers do prazo, `state.events` guarda os `dispatchEvent`).
  `node test/invasion.test.js` (`loadInvasionModule`: `// ---- Invasão Rocket` até `// ---- Ginásio (v3.45.0)`; `state.switches` = chamadas a
  `switchHunt` (com `init.autoHunt !== false` a troca confirma na hora), `state.env` liga os bloqueios (tripRunning, hold, human, boss, heal),
  `init.api` responde GET/POST da Officer Jenny, `init.lastRealHunt` alimenta o `idleTarget` falso, `state.fire(ms)` dispara os timers).
  `test/harness.js` recorta módulos do userscript pelos marcadores (`loadLevelModule`: `// ---- Alerta de nível do
  líder` até `// ---- Alerta de estoque de bolas`; `loadPokeSellModule`: `// ---- Venda automática de Pokémon` até
  `// ---- Rota de captura`; `loadCatchModule`: `// ---- Rota de captura` até `// ---- Daily Kill`, com `init.fetchJson(url)` para os
  arquivos públicos e `init.api(url)` para o REST; `loadDailyModule`: `// ---- Daily Kill` até `// ---- Recarga
  automática do painel`, com `init.api(url, opts)`; `loadReloadModule`: `// ---- Recarga automática do painel` até
  `// ---- Log persistente`) e os roda com stubs de `sendGame`, `gameApi`, `fetch`, `postWebhook`, `logEvent`,
  `saveCfg`, `localStorage`, `location` e timers (curtos rodam na hora; >= 5 s ficam em `state.longTimers`;
  `clock.now` controla o `Date.now()`). Ao mexer num módulo, rode os seis; ao criar módulo novo, siga o mesmo
  padrão (marcadores + stubs).
- **Painel (DOM)**: `node test/ui.smoke.js` carrega o userscript inteiro no jsdom com WebSocket/fetch
  falsos, abre o painel, percorre as abas, edita, salva, testa canais, importa e simula hunt/drops/time/estoque
  chegando pelo socket; falha em qualquer erro de runtime. Precisa do jsdom (`npm i -g jsdom` + `NODE_PATH`
  apontando para o `node_modules` global, ou `npm i jsdom` numa pasta temporária e `NODE_PATH` para o
  `node_modules` dela); sem ele o teste é pulado. Rodar sempre que mexer em `buildUI`.
  Chrome headless não funciona neste ambiente (sai sem output); use o jsdom.
- Sempre `node --check piw-discord-notify.user.js` antes do commit.
- Verificação manual: instalar no PokeGrid (ou colar no console de um navegador logado no jogo), usar
  o botão **Testar canais** do painel 🔔 (salva SÓ os 4 canais e envia mensagem de teste a cada um preenchido,
  sem passar pelos filtros; não salva o resto do formulário nem dispara checagens) e, para capturas reais,
  ligar **Debug** na aba Sistema. Depois, ler o que o
  script viu com `python tools/read-panel-logs.py --panel N` (ver "Diagnóstico sem console").

# Combate, XP e escolha de hunt — o que é fato e o que é chute

Referência para escolher hunt e montar time. Separado em **CONFIRMADO** (visto no log do jogo ou escrito
pelo próprio jogo) e **HIPÓTESE** (modelo nosso, ainda sem prova). Antes de recomendar hunt ou Pokémon,
leia isto e prefira medir a calcular.

Histórico: em 11/12/2026 o simulador (`tools/simulador-farm.html`, v3.85.0) recomendou trocas com base em
fórmulas e errou feio — disse que o Rhyperior da conta2 estava numa das piores hunts de Johto (Fletchinder) e
que a Gothitelle renderia 33% a mais que a Gothita para o Tyranitar da conta1. O log real mostrou o contrário
(tabela abaixo). Os erros e as causas estão em "Erros que já cometemos".

## Medições reais (log `golpes`, v3.85.0, 11/12/2026)

| Conta / líder | Hunt | Min | Abates/min | XP/abate (treinador) | XP/h treinador | XP/h líder | Golpe usado | Acertos/uso | % da vida/acerto | Vida do selvagem | Dano recebido |
|---|---|---|---|---|---|---|---|---|---|---|---|
| conta2 Rhyperior 1112 | fletchinder (Fire/Flying) | 10 | 20,3–22,8 | 85.758 | 105–117 mi | 101–114 mi | Rock Wrecker ×5,5 | 3,7–3,9 | 49% (2 golpes) | ~70 mil | ~3.300/min |
| conta1 Tyranitar 1324 | gothita (Psychic) | 2 | 10,3 | 139.828 | 86 mi | 84 mi | Crunch ×2,5 | 3,5 | 27% (4 golpes) | ~51 mil | ~520/min |
| conta1 Tyranitar 1324 | gothitelle (Psychic) | 20 | 8,6–9,2 | 185.673 (o 1º bloco deu 162 mil) | 96–103 mi (estável ~101 mi) | 93–100 mi | Crunch ×2,5 | 3,0–3,2 | 9% (11 golpes) | ~87 mil | ~3.700/min, sem queda |

Leitura (20 min de Gothitelle, 11/12/2026 18:30–18:50Z): a Gothitelle ficou em ~101 mi/h de treinador contra ~86 mi/h
da Gothita (amostra da Gothita de só 2 min) — uns +15%, e não os +33% que o simulador previa: ela dá +33% de XP por
abate (185.673 / 83.151 = 2,23, o mesmo bônus da conta que na Gothita), mas mata ~11 golpes por selvagem em vez de ~4
e faz menos abates/min (9 contra 10,3). O líder leva ~7× mais dano e aguentou os 20 min sem cura. A Fletchinder é a melhor das duas contas porque o Rhyperior mata
em 2 golpes com ×5,5. **Velocidade de matar pesa tanto quanto XP por abate.**

O "hunt analyser" do jogo mostrou ~144 mi/h na Gothita (conta1, 3 h) contra 84–86 mi/h do log — ainda não
sabemos se ele soma treinador + Pokémon ou se pega bônus que o `field-kill` não traz. Não comparar os dois
números diretamente.

## Teste de hunts (v3.86.0), 11/12/2026 19:26–21:19Z, 20 min medidos por hunt

Medido pelo próprio script (log `teste-hunts`, fase `hunt-fim`); XP/h = treinador; dano = soma dos acertos no líder (repostos
por poção). Tyranitar lv1325 (Q 2,5, IV 183, HP 5.193); Rhyperior lv1113 (Q 2,517, IV 187, HP 4.793).

| Conta / líder | Hunt | Golpe do jogo | Abates/min | XP/h treinador | Dano recebido/min |
|---|---|---|---|---|---|
| conta1 Tyranitar | **Gothita** | Crunch | 17,6 | **147,7 mi** | **1.118** |
| conta1 | Hatenna | Crunch | 17,1 | 143,5 mi | 13.158 |
| conta1 | Archen | Stone Edge | 16,3 | 122,6 mi | 15.800 |
| conta1 | Fletchinder | Stone Edge | 23,7 | 119,3 mi | 3.100 |
| conta1 | Gothitelle | Crunch | 10,2 | 113,7 mi | 3.405 |
| conta2 Rhyperior | Hatenna | **Megahorn (Bug)** | 15,8 | 135,5 mi | 19.572 |
| conta2 | **Minun** | Earthquake (Ground) | 15,2 | 128,3 mi | **3.718** |
| conta2 | Archen | Rock Wrecker | 16,5 | 127,1 mi | 9.255 |
| conta2 | Vanillite | Rock Wrecker | 20,8 | 124,9 mi | 26.388 |
| conta2 | Fletchinder | Rock Wrecker | 22,7 | 116,6 mi | 6.174 |

Leituras:
- **O jogo escolhe o golpe POR HUNT** (o melhor contra a espécie, de qualquer tipo): o Rhyperior usou Megahorn na Hatenna e
  Rock Wrecker no resto. A estimativa deve olhar todos os golpes de dano, não só o STAB.
- **Dano recebido varia 20×** entre hunts de XP parecido (Hatenna 19,6k × Minun 3,7k no Rhyperior; Hatenna 13k × Gothita 1,1k no
  Tyranitar). Regra do usuário ("só precisa não tomar muito dano"): menos dano entre as que ficam até 10% abaixo do maior XP/h.
  Por ela: conta1 = **Gothita**; conta2 = **Minun** (−5% de XP, 5× menos dano).
- A Gothitelle (183k XP/abate) perde: 10 abates/min contra 17 da Gothita. XP base alto com vida alta não compensa.
- **A CONFIRMAR:** a Gothita fez 17,6 abates/min aqui e 10,3 na medição curta (2 min) de antes; as medições curtas enganam.
- A nota de escolha (`htScore`) ordenou mal: a Gothitelle nem entrava no top 8 do Tyranitar, e a Minun era a 5ª do Rhyperior.
  Serve só para escolher o que testar.

## XP

- **CONFIRMADO (Pokepedia → XP & Níveis):** XP total para o nível L = `round(50/3 × (L³ − 6L² + 17L − 12))`,
  sem teto. Lv 1111→1112 = 61,5 mi; 1323→1324 = 87,3 mi.
- **CONFIRMADO (Pokepedia):** cada abate dá XP FIXO por espécie, para o treinador E para o Pokémon ativo (dois
  níveis independentes). O nível do líder NÃO muda o XP do abate. Bônus (VIP, XP Boost, Streak +0,1%/ponto,
  slot, Codex) somam por cima. XP Boost do treinador e "Pokémon XP Boost" são boosts SEPARADOS.
- **CONFIRMADO (catálogo `creatures.json`):** espécies de Johto/Orre têm `johtoXpMul`/`orreXpMul`. XP base do
  abate = `experience × mul`. O "XP por abate" que a Pokepedia mostra é só o `experience` cru (Gothita 548),
  que em Johto vira 548 × 114,27 ≈ 62.620.
- **CONFIRMADO (log):** o XP real por abate é ~2,2–2,3× o base nas contas 1 e 2 (bônus da conta): Gothita
  139.828 / 62.620 = 2,23; Fletchinder 85.758 / 37.564 = 2,28. O fator é da CONTA, vale igual em toda hunt
  — não muda a ordem entre hunts. O XP do líder fica ~3% abaixo do do treinador.
- XP por abate variando dentro da mesma hunt (Gothitelle 162 mil → 186 mil) = provavelmente mais de uma
  espécie no spawn ou shiny. A Fletchinder deu sempre o mesmo valor.

## Combate na hunt

- **CONFIRMADO (log `golpes`):** o líder repete o MELHOR golpe a cada ~1,6 s (mediana). A recarga do catálogo
  (`cooldownMs`: Rock Wrecker 50 s, Crunch 22 s) NÃO vale na hunt. Na prática o líder usa 1 golpe só (às vezes
  2), o de maior dano contra aquele selvagem: Rhyperior → Rock Wrecker; Tyranitar → Crunch (e um pouco de
  Dark Pulse). Conclusão para time: **só o melhor golpe do Pokémon contra a hunt importa**, não o moveset.
- **CONFIRMADO (Pokepedia "Combate na Hunt" + log):** vantagem de tipo amplificada: ×2 vira ×2,5, ×4 vira ×5,5;
  resistência divide por 1,5 (×0,5 → ×0,33); imune e neutro não mudam. O campo `eff` dos acertos veio 2,5
  (Dark em Psychic) e 5,5 (Rock em Fire/Flying). Vale para os golpes DELES também.
- **CONFIRMADO (log):** com o TM AoE ("AoE TM Disk", o único que Tyranitar e Rhyperior têm), cada golpe acerta
  ~3–4 selvagens (`acertosPorUso` 3,0–3,9), não todos. Golpes de TM elemental (Crumbling Rain etc.) NÃO estão
  nessas contas — o catálogo lista, mas o Pokémon só usa se tiver o disco.
- **CONFIRMADO (Pokepedia):** selvagem da hunt tem vida ×5 e dano ×1,8 por golpe.
- **CONFIRMADO (log):** vida real dos selvagens (dano/acerto ÷ % da vida): Gothita ~51 mil, Fletchinder ~70 mil,
  Gothitelle ~87 mil. A fórmula de stat abaixo dava 2,6 mil para a Gothita — ~20× menos. **Não usar vida
  calculada; usar a medida.**
- **CONFIRMADO (log):** o frame `field` traz `mobs[]` do MAPA INTEIRO (~100–114 selvagens, `selvagensMax`), não
  os da tela. O `range[4]` do `map-markers` (3 a 9) NÃO é o número de selvagens. Abates/min reais: 9–23.
- **CONFIRMADO (Pokepedia → Power):** `stat = round((base + 2×growth) × nível/100 × Qualidade^exp)`, growth 1..32
  por stat, IV total 0..192. Qualidade pesa mais que IV. O expoente `exp` não é publicado.
- **HIPÓTESE:** dano pela fórmula clássica de Pokémon (nível, poder, Atk/Def, STAB 1,5). O simulador da v3.85.0
  usava isso e deu "1 golpe mata" onde o jogo precisa de 2 a 11 — a fórmula ou a vida estão erradas. Usar o
  `% da vida/acerto` medido no lugar.
- **HIPÓTESE:** `johtoTier`/`orreTier` (0,667 / 0,8 / 1) do catálogo como multiplicador de stats do selvagem.
- **CONFIRMADO (script):** as rotas do script só vão a hunts até o nível do time. Se o jogo bloqueia a entrada
  acima disso ainda não foi testado.

## Recarga dos golpes (cooldown) — importante

O usuário marcou este ponto como muito importante (11/12/2026): o catálogo traz `cooldownMs` por golpe e ele muda
a escolha de Pokémon se valer. O que se sabe:

- **Catálogo** (`creatures.json`, `attacks[].cooldownMs`): Rock Wrecker 50 s, Crunch 22 s, Dark Pulse 22 s, Stone Edge
  20 s, Earthquake 40 s, Hyper Beam/Giga Impact 50 s, Crumbling Rain (TM) 10 s. O simulador guarda esses valores (`mv[4]`).
- **CONFIRMADO na hunt (log `golpes`, contas 1 e 2):** a recarga do catálogo NÃO limita o golpe. Prova pelo balanço de
  dano (o dano somado bate com abates × vida, então os usos não estão contados em dobro):

  | Hunt | Golpe (recarga do catálogo) | Usos medidos | Máx. possível com a recarga | Dano medido | Abates × vida |
  |---|---|---|---|---|---|
  | fletchinder | Rock Wrecker (50 s) | 66 em 4,8 min | 6 | ~8,4 mi | ~6,8 mi |
  | gothitelle | Crunch (22 s) | 173 em 5 min | 14 | ~4,2 mi | ~3,9 mi |

  Intervalo mediano ~1,6 s para os dois golpes (mínimo 0,3–0,8 s), apesar das recargas de 50 s e 22 s: o ritmo é
  fixo e o líder repete o golpe de maior dano. O `intervaloMedioS` maior (3–6 s) vem das pausas sem selvagem perto.
- **NÃO MEDIDO:** se a recarga vale fora da hunt comum — Boss/Auto Boss, Ginásio (resolvido no servidor), Raid,
  Dungeon, Invasão, PvP. Antes de usar recarga para escolher Pokémon para esses modos, medir (o log `golpes` lê o
  frame `field`, então serve para Raid/Invasão/arena do boss; Ginásio e Dungeon não passam pelo `field`).
- **NÃO MEDIDO:** se o ritmo de ~1,6 s muda com Velocidade, nível ou item. Medir com líderes de Velocidade diferente
  na mesma hunt (`intervaloMedianaS`).
- Consequência para o time (enquanto o acima valer): na hunt, um golpe forte de recarga longa (Rock Wrecker 150) vale
  como se não tivesse recarga; compare golpes pelo dano, não pelo dano ÷ recarga.

## Como escolher hunt (regra prática)

1. XP/h ≈ abates/min × XP por abate. Os dois pesam igual.
2. Abates/min dependem de: **golpes para matar** (vida do selvagem ÷ dano do melhor golpe, onde ×5,5 / ×2,5
   decidem tudo) e de quantos selvagens o AoE alcança. Selvagem de vida/defesa alta derruba o ritmo mesmo
   com XP maior (Gothitelle).
3. Fraqueza dupla (×5,5) ao tipo do melhor golpe do líder é o que mais rende: Rhyperior × Fire/Flying, Bug/Flying,
   Ice/Flying.
4. Na dúvida, MEDIR: deixar 15–20 min na hunt e ler o log `golpes` (`python tools/read-panel-logs.py --panel N
   --kinds golpes`). Comparar `xpTreinadorPorHora` e `recebidos.dano`.

2º teste da conta2 (v3.86.3, candidatas até o nível do TREINADOR 1221, tolerância 10%), 11/12/2026 21:28–23:23Z, Rhyperior lv1115:

| Hunt | Abates/min | XP/h treinador | Dano recebido/min | Gold/h estimado (drops no NPC − poções) |
|---|---|---|---|---|
| Beartic | 12,3 | **140,4 mi** | **125.099** | 1,51 mi (poções 0,34 mi/h) |
| **Archen** (escolhida) | 16,8 | 129,6 mi | 6.294 | 1,82 mi |
| Fletchinder | **24,1** | 124,3 mi | 2.765 | 1,75 mi |
| Vanillite | 20,2 | 121,6 mi | 29.842 | 1,70 mi |
| Hatenna | 14,1 | 120,5 mi | 23.010 | 1,65 mi |
| Minun (3º teste, 23:30–23:50Z, só ela; o teste foi parado no painel antes da Archen) | 13,8 | 115,7 mi | 3.604 | 1,83 mi (1º teste) |

- A mesma hunt varia entre testes (Hatenna 135,5 → 120,5; Minun 128,3 → 115,7 mi/h): diferença < 10% entre testes diferentes
  não é conclusiva; comparar hunts no MESMO teste. O dano recebido repete bem (Minun 3.718 → 3.604).
- A Minun ficou de fora do teste automático: a nota `htScore` a pôs em 8º.
- **Poções:** Ultimate Potion cura 3.000 HP (conferido: na Archen o estoque caiu ~2/min com ~6.300 de dano/min). Beartic =
  ~42 por minuto, ~60 mil/dia, ~8 mi de gold/dia — o estoque de 1.770 dura ~42 min. XP a mais não paga.
- **Gold:** até a v3.93.0 o teste NÃO media gold (desde a v3.94.0 mede drops × preço no NPC, poções gastas e capturas por hunt;
  os números desta tabela são da estimativa antiga). Estimativa = chance × quantidade × `npcPrice` do loot da espécie de Johto (pokeId 15xxx no
  `creatures.json`) × abates. Quase tudo vem de 1 item raro de 25.000 por hunt (Permafrost Shard, Fossil Fragment/Gale Plume, Volt
  Capacitor, Mind Orb, Ember Core); a regra "todo drop comum" (teto 500) não os vende — ficam na mochila.
- `vidasPorMin` saía `null` (HP do líder desconhecido no início): corrigido na v3.86.4 (lido de novo no fim de cada hunt).
- Pendente na conta2: o refil pede Revive, que o jogo diz "não está à venda na loja" (viagem urgente toda vez que zera);
  webhook de Alertas da conta2 responde 404 (apagado?).
- O usuário deixou a conta2 na Fletchinder (11/12/2026 23:5xZ) para terminar os breedings.

## Time para o Nightmare (pedido do usuário em 11/12/2026, a analisar em outra sessão)

- No Nightmare **os 6 Pokémon do time lutam juntos** (não só o líder). Ideia do usuário: 1 tank (Aggron) + o resto dano de pedra.
- Omastar = dano de água e pedra; com ele no time, a hunt ideal seria de tipo fogo (fraco a água e a pedra).
- Pokémon atuais do usuário: Tyranitar, Aggron, Golem, Omastar, Archen, Rhyperior, Rhydon.
- **O Rhydon PODE ter o TM** (o usuário confirmou; a Pokepedia/site diz que TM é só para o último estágio, e está errado — o Rhydon
  já usou o Crumbling Rain no log). Não descartar pré-evolução por causa de TM.
- Nada disso foi medido ainda: o Teste de hunts mede só o líder (`hits` slot -1 e XP); no Nightmare, medir antes como o dano e o XP
  se dividem entre os 6.

## Como escolher Pokémon para o time

- O que importa é **o melhor golpe de dano** do Pokémon (poder × STAB × efetividade amplificada) contra as hunts
  boas da região, e a vida/defesa para aguentar o dano recebido (×1,8). Golpes de recarga longa contam igual,
  porque a recarga não vale na hunt.
- Procurar Pokémon cujo melhor golpe pegue ×5,5 (fraqueza dupla) em hunts de XP alto. Cobertura de tipos
  importa menos que um golpe muito forte contra o alvo certo.
- Qualidade > IV (Pokepedia). Uma espécie com golpe mais forte e Atk/SpAtk base alto ganha de uma com IV melhor.
- TM AoE multiplica os abates (3–4 selvagens por golpe). TM elemental só vale se o Pokémon tiver o disco.
- Golpe físico usa Atk do líder contra Def do selvagem; especial usa SpAtk contra SpDef (fórmula padrão,
  HIPÓTESE de pesos).

## Erros que já cometemos (não repetir)

1. Achar que o "XP por abate" da Pokepedia era o real (falta o `johtoXpMul` e o bônus da conta).
2. Calcular a vida do selvagem pela fórmula de stat (ficou ~20× menor) e concluir "mata em 1 golpe".
3. Usar o `range[4]` do mapa como número de selvagens.
4. Contar a recarga do catálogo na hunt (o líder repete o golpe a cada ~1,6 s; ver "Recarga dos golpes"). O erro
   oposto também é erro: estender isso a Boss/Ginásio/Raid/Dungeon sem medir.
5. Supor que o líder tem os TMs elementais do catálogo (só usa os que tem; estas contas só têm o AoE).
6. Avaliar a hunt só pelo XP por abate (Gothitelle) ou só pelo tipo, sem a velocidade de matar.
7. Comparar o XP/h do log com o do hunt analyser do jogo sem saber o que o analyser soma.
8. Calcular o "risco" pela vida do líder pela fórmula — dava "morre" em hunts onde a conta farma em paz. Usar
   `recebidos.dano` do log, comparado entre hunts.

## Onde os dados ficam

- Log `golpes` (v3.85.0): a cada 5 min por hunt — `abatesPorMin`, `xpPorAbate`, `xpTreinadorPorHora`,
  `xpLiderPorHora`, `selvagensMax`, `recebidos { acertos, dano }`, e por golpe `acertosPorUso`, `danoPorAcerto`,
  `vidaPorAcertoPct`, `intervaloMedianaS`.
- Log `time` (v3.85.1): `quality`, `ivTotal` e `stats` reais de cada Pokémon do time, e `campos` (chaves do
  líder no frame `pokes`).
- Simulador: `tools/simulador-farm.html` (gerado por `python tools/build-simulador.py`). Até ser refeito com os
  números medidos, use só a coluna "Medido" e o "Calibrar"; o ranking calculado tem os erros 2–4 acima.
- Fontes do jogo: Pokepedia (`/pokepedia/systems/combat`, `/xp`, `/power`, `/quality`) — os textos estão no chunk
  de i18n do Next.js (ver `docs/mensagens-do-jogo.md` para baixar), `GET /game/creatures.json`,
  `GET /api/game/map-markers`.

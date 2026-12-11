# Próxima sessão: montar um time para farmar no Nightmare

Briefing escrito em 11/12/2026 no fim da sessão do Teste de hunts. Quem abrir esta sessão: ler este arquivo inteiro,
depois `docs/combate-e-xp.md` (obrigatório, regra do `CLAUDE.md`) e só então começar.

## O pedido do usuário

"Fazer outra análise de qual seria um bom time para farmar o Nightmare. São 6 Pokémon que lutam juntos. Precisa de 1 mais
tank, que pensei o Aggron, e os outros dano de pedra. O Omastar é dano de água e pedra, então teoricamente com ele no time
teria que farmar fogo."

- Pokémon que o usuário já tem: **Tyranitar, Aggron, Golem, Omastar, Archen, Rhyperior, Rhydon**.
- **O Rhydon PODE ter o TM** (o usuário confirmou; o site/Pokepedia diz que TM é só do último estágio e está errado).
- Resultado esperado: sugestão de time (quem entra, quem é o tank, quem lidera), que hunt farmar com ele e por quê, e o que
  falta (Pokémon que valeria buscar/criar). Pode incluir Pokémon que ele ainda não tem, separado dos que já tem.

## Contas (para ler o log certo)

| Painel | Conta | Líder hoje | Treinador |
|---|---|---|---|
| conta1 | gesuato | Tyranitar lv1326 (Q 2,5, IV 183, HP 5.193) | lv 1396 |
| conta2 | cabral / CrabralJ | Rhyperior lv1117 (Q 2,517, IV 187, HP 4.793) | lv 1222 |
| conta3 | amandorosa | Tyranitar (lv ~868) | – |
| conta4 | bruneta | Typhlosion (lv ~924) | – |

Os Pokémon da lista acima estão espalhados pelas contas e pelo depósito da família. O frame `pokes` (log `time`, v3.85.1
traz `quality`/`ivTotal`/`stats` do time) e o depósito da família (log `familia`) dizem quem está onde. Ler com
`PYTHONIOENCODING=utf-8 python tools/read-panel-logs.py --panel N --no-cfg --kinds time,familia,golpes,teste-hunts`.

## Primeiro: esclarecer o que é "o Nightmare" (NÃO assumir)

Há dois lugares com esse nome no jogo, e a regra do combate pode ser diferente em cada um:

1. **Hunts da região Nightmare** (`map-markers`, `area: 'nightmare'`): 46 hunts de nível 2000 e 62 de nível 3000
   (ex.: `nightmare_cranidos`, `nightmare_rockruff`, `nightmare_litleo`, `nightmare_litwick`, `nightmare_magby`…). Os
   treinadores hoje estão em 1222 e 1396; conferir se o nível do treinador libera (nas hunts de Johto o teto que vale é o
   do treinador — ver "Teste de hunts" no `combate-e-xp.md`).
2. **Dungeon aba Nightmare** (módulo Dungeons, v3.68.0; dificuldade pelo nível do Pokémon mais forte, Nightmare 2000/3000;
   a corrida é resolvida pelo servidor com o time).

Nas hunts normais quem luta é só o líder (tudo o que foi medido até hoje é do líder). "6 lutam juntos" pode ser a Dungeon,
ou uma regra própria das hunts Nightmare. **Perguntar ao usuário qual dos dois** se não der para confirmar pelo bundle do
jogo (`docs/mensagens-do-jogo.md` → "Dungeons" e "Pokédex e mapa"; memória "Pesquisar no bundle do jogo").

## O que já se sabe (resumo de `docs/combate-e-xp.md`)

- XP por abate é FIXO por espécie (× `johtoXpMul`/`orreXpMul`; conferir se há multiplicador de Nightmare no catálogo).
- Vantagem de tipo amplificada: ×2 → ×2,5; ×4 → ×5,5; resistência ÷1,5. Selvagem da hunt: vida ×5, dano ×1,8.
- **O jogo escolhe o golpe por alvo**, de qualquer tipo (Rhyperior usa Megahorn/Bug na Hatenna, Earthquake na Minun,
  Rock Wrecker no resto). Avaliar todos os golpes de dano do Pokémon, não só o STAB.
- Recarga do catálogo NÃO vale na hunt (o líder repete o golpe a cada ~1,6 s). Não estender a Boss/Dungeon/Raid sem medir.
- Dano recebido varia 20× entre hunts de XP parecido; a regra do usuário é "só precisa não tomar muito dano"
  (menos dano entre as que ficam até 10% abaixo do maior XP/h). Ultimate Potion cura 3.000 HP, 135 de gold.
- A vida do selvagem pela fórmula sai ~20× menor que a real; as estimativas (`htScore`, simulador) já erraram a ordem das
  hunts. **Medir antes de recomendar** (memória "Combate/XP: medir antes de recomendar").
- Qualidade > IV. TM AoE multiplica os abates; TM elemental só vale se o Pokémon tiver o disco.

## Ferramentas prontas

- **Teste de hunts** (aba Treino → 🧪, v3.86.4): N min em cada hunt, mede XP real, abates e dano recebido do LÍDER,
  volta para a melhor e manda a tabela. Lista manual no campo "Hunts". Não mede o time inteiro nem gold.
- Log `golpes` (a cada 5 min): golpes usados, acertos, dano, XP/h, abates/min, `recebidos`.
- Catálogos públicos: `https://poke.idleworld.online/game/creatures.json` (stats base, tipos, `attacks`, `loot`; espécies
  ≥ 10000 = variantes de região), `/api/game/map-markers` (hunts), `/game/items.json` (preços).
- Simulador `tools/simulador-farm.html` (só Johto, modelo com erros conhecidos — não confiar na ordem que ele dá).
- Controle do PC: memória "Controlar o PC (pyautogui)". Só com o usuário fora do computador e avisando antes.

## Pendências que ficaram desta sessão (não são o foco)

- conta2: o refil pede Revive, que o jogo diz "não está à venda na loja" → viagem à cidade toda vez que zera.
- conta2: webhook de Alertas respondendo 404.
- conta2 ficou na Fletchinder (escolha do usuário) para terminar os breedings.

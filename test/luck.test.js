// Drops de sorte (v3.96.0): contador permanente por hunt de abates, tempo ativo, Strange Pheromone e Boss Token.
// Rodar: node test/luck.test.js
const fs = require('fs');
const path = require('path');

const SCRIPT = path.join(__dirname, '..', 'piw-discord-notify.user.js');
const START = '    // ---- Drops de sorte (v3.96.0)';
const END = '    // ---- Teste de hunts (v3.86.0)';

function load(init = {}) {
    const src = fs.readFileSync(SCRIPT, 'utf8').replace(/\r\n/g, '\n');
    const a = src.indexOf(START), b = src.indexOf(END);
    if (a < 0 || b < 0 || b < a) throw new Error('marcadores dos drops de sorte não encontrados');
    const clock = { now: 1_800_000_000_000 };
    const store = init.store || {};
    const state = { logs: [], hunt: init.hunt || 'aron', changes: 0 };
    const ctx = {
        normalize: (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').trim(),
        CITY_SLUGS: ['cerulean', 'pewter', 'viridian', 'shopping'],
        VERSION: 'teste',
        huntCatalog: init.catalog === undefined ? [{ slug: 'aron', area: 'orre', level: 470 }, { slug: 'rattata', area: 'kanto', level: 5 }] : init.catalog,
        logEvent: (k, d) => state.logs.push([k, d]),
        playerName: () => 'Treinador',
        localStorage: { getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: (k) => { delete store[k]; } },
        Date: class extends Date { static now() { return clock.now; } },
    };
    const factory = new Function(...Object.keys(ctx), 'S',
        'let huntSlug = S.hunt;' + src.slice(a, b) +
        'onLuckChange = () => { S.changes++; };' +
        'return { luckLoad, luckOnKill, luckRows, luckTotals, luckExport, luckReset, luckSave, setHunt: (s) => { huntSlug = s; }, SMALL: LUCK_SMALL, KEY: LUCK_KEY };');
    const api = factory.call({}, ...Object.values(ctx), state);
    return { api, state, clock, store };
}

let fails = 0;
function assert(c, msg) { if (!c) { fails++; console.error('FALHOU:', msg); } else console.log('ok -', msg); }

// n abates, um a cada `gapMs`; `loot(i)` devolve o loot do i-ésimo abate.
function kills(t, n, gapMs, loot) {
    for (let i = 0; i < n; i++) { t.clock.now += gapMs; t.api.luckOnKill({ type: 'field-kill', loot: loot ? loot(i) : [] }); }
}

// 1. conta abates, tempo ativo e os dois drops de sorte (por id e por nome); drop comum não conta
{
    const t = load();
    t.api.luckLoad();
    kills(t, 1200, 3000, (i) => i === 100 ? [{ itemId: 44417, name: 'Strange Pheromone', qty: 1 }, { itemId: 5, name: 'Iron Ore', qty: 3 }]
        : i === 700 ? [{ itemId: 44417, name: 'Strange Pheromone', qty: 4 }]
            : i === 900 ? [{ itemId: 99999, name: 'Bronze Boss Token', qty: 1 }] : [{ itemId: 5, name: 'Iron Ore', qty: 1 }]);
    const r = t.api.luckRows()[0];
    assert(r.hunt === 'aron' && r.abates === 1200, '1: 1200 abates na hunt atual');
    assert(r.feromonios === 5 && r.dropsFeromonio === 2 && r.abatesPorFeromonio === 600, '1: 5 feromônios em 2 drops = 1 a cada 600 abates');
    assert(r.tokens === 1 && r.abatesPorToken === 1200, '1: Boss Token reconhecido pelo nome');
    assert(r.abatesPorHora === 1201 || r.abatesPorHora === 1200, `1: ~1200 abates/h com um abate a cada 3 s (${r.abatesPorHora})`);
    assert(r.sortePorHora > 2.9 && r.sortePorHora < 3.1, `1: 3 drops de sorte em ~1 h (${r.sortePorHora})`);
    assert(r.regiao === 'orre' && r.nivel === 470, '1: região e nível pelo catálogo de hunts');
    assert(r.amostraPequena === true, '1: menos de 5.000 abates = amostra pequena');
    assert(t.state.logs.filter(l => l[0] === 'sorte').length === 3 && t.state.changes === 3, '1: cada drop de sorte vai para o log e avisa o painel');
    assert(JSON.parse(t.store[t.api.KEY]).hunts.aron.fer === 5, '1: drop de sorte grava na hora');
}

// 2. pausa longa (viagem, cura) não conta como tempo de hunt; troca de hunt também não
{
    const t = load();
    kills(t, 201, 3000);                 // 200 intervalos de 3 s = 10 min
    t.clock.now += 30 * 60 * 1000;       // meia hora na cidade
    kills(t, 200, 3000);                 // 1º abate depois da pausa não soma os 30 min
    let r = t.api.luckRows()[0];
    assert(Math.abs(r.horas - (399 * 3 / 3600)) < 0.02, `2: pausa de 30 min fica fora do tempo ativo (${r.horas} h)`);
    t.api.setHunt('rattata');
    kills(t, 10, 3000);
    const rat = t.api.luckRows().find(x => x.hunt === 'rattata');
    assert(rat.abates === 10 && rat.horas <= 0.01 && rat.abatesPorHora === null, '2: hunt nova começa do zero e abates/h fica "não medido" com menos de 10 min');
    assert(rat.regiao === 'kanto', '2: região da outra hunt');
}

// 3. cidade, pesca, arena de boss, invasão, raid e dungeon não entram
{
    const t = load();
    for (const s of ['cerulean', 'pesca', 'cruel_boss', 'rocket_cerulean', 'raid_cerulean', 'dungeon_x', '']) { t.api.setHunt(s); kills(t, 5, 3000, () => [{ itemId: 70000, name: 'Bronze Boss Token', qty: 1 }]); }
    assert(t.api.luckRows().length === 0 && t.api.luckExport() === null, '3: hunts especiais e cidade ficam fora da contagem');
}

// 4. sobrevive à recarga; o intervalo entre as cargas não vira tempo de hunt
{
    const t = load();
    kills(t, 300, 2000);
    t.api.luckSave(true);
    const u = load({ store: t.store });
    u.clock.now = t.clock.now + 60 * 1000;   // recarregou 1 min depois
    u.api.luckLoad();
    kills(u, 300, 2000);
    const r = u.api.luckRows()[0];
    assert(r.abates === 600, '4: contagem continua depois da recarga');
    assert(Math.abs(r.horas - (598 * 2 / 3600)) < 0.02, `4: o minuto da recarga não conta (${r.horas} h)`);
}

// 5. totais por região, exportar e zerar
{
    const t = load();
    kills(t, 6000, 1000, (i) => i % 2000 === 0 ? [{ itemId: 44417, name: 'Strange Pheromone', qty: 3 }] : []);
    t.api.setHunt('rattata');
    kills(t, 4000, 1000, (i) => i === 5 ? [{ itemId: 70000, name: 'Bronze Boss Token', qty: 1 }] : []);
    const rows = t.api.luckRows(), tot = t.api.luckTotals(rows);
    assert(rows[0].hunt === 'aron' && rows[0].amostraPequena === false && rows[1].amostraPequena === true, '5: 6.000 abates deixa de ser amostra pequena');
    assert(tot.geral.abates === 10000 && tot.geral.feromonios === 9 && tot.geral.abatesPorFeromonio === 3333 && tot.geral.abatesPorToken === 10000, '5: total geral');
    assert(tot.regioes.orre.abatesPorFeromonio === 2000 && tot.regioes.kanto.abatesPorFeromonio === null && tot.regioes.kanto.abatesPorToken === 4000, '5: taxa separada por região');
    const exp = t.api.luckExport(), txt = JSON.stringify(exp);
    assert(exp._tipo === 'piw-drops-sorte' && exp.hunts.length === 2 && exp._conta === 'Treinador' && !/webhook/i.test(txt), '5: exportar leva as hunts e nada da config');
    t.api.luckReset();
    assert(t.api.luckRows().length === 0 && Object.keys(JSON.parse(t.store[t.api.KEY]).hunts).length === 0, '5: zerar limpa a contagem gravada');
}

// 6. sem catálogo de hunts carregado e registro gravado corrompido
{
    const t = load({ catalog: null, store: { pgDiscordNotifyLuck: '{quebrado' } });
    t.api.luckLoad();
    kills(t, 3, 1000);
    const r = t.api.luckRows()[0];
    assert(r.abates === 3 && r.regiao === null && r.nivel === null, '6: sem catálogo a linha sai sem região; registro corrompido recomeça do zero');
}

if (fails) { console.error(`\n${fails} falha(s)`); process.exit(1); }
console.log('\nDrops de sorte: todos os casos passaram.');

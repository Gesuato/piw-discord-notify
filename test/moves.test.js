// Golpes usados na hunt (v3.84.0): conta usos, acertos, dano e intervalo entre usos pelos `hits[]` do frame `field`.
// Rodar: node test/moves.test.js
const fs = require('fs');
const path = require('path');

const SCRIPT = path.join(__dirname, '..', 'piw-discord-notify.user.js');
const START = '    // ---- Golpes usados na hunt';
const END = '    // ---- Codex (v3.72.0)';

function load(init) {
    const src = fs.readFileSync(SCRIPT, 'utf8');
    const a = src.indexOf(START), b = src.indexOf(END);
    if (a < 0 || b < 0) throw new Error('marcadores do módulo de golpes não encontrados');
    const clock = { now: 1_700_000_000_000 };
    const state = { logs: [], hunt: init.hunt || 'fletchinder', leader: { name: 'Rhyperior', level: 1109 } };
    const ctx = {
        logEvent: (k, d) => state.logs.push([k, d]),
        teamLeader: () => state.leader,
        Date: { now: () => clock.now },
    };
    const factory = new Function(...Object.keys(ctx), 'let huntSlug = arguments[arguments.length - 1].hunt;' + src.slice(a, b) +
        'return { onField: (m) => { huntSlug = arguments[arguments.length - 1].hunt; movesOnField(m); }, onKill: (m) => { huntSlug = arguments[arguments.length - 1].hunt; movesOnKill(m); }, onPokeXp: movesOnPokeXp, flush: movesFlush, MOVES_LOG_MS };');
    const api = factory(...Object.values(ctx), state);
    return { api, state, clock };
}

let fails = 0;
function assert(c, msg) { if (!c) { fails++; console.error('FALHOU:', msg); } else console.log('ok -', msg); }

{
    const { api, state, clock } = load({});
    const mobs = [{ slot: 0, hp: 500, maxHp: 1000 }, { slot: 1, hp: 1000, maxHp: 1000 }, { slot: 2, hp: 1000, maxHp: 1000 }];
    // t=0: Rock Wrecker num selvagem + Crumbling Rain em 3 (área)
    api.onField({ type: 'field', mobs, hits: [
        { slot: 0, move: 'Rock Wrecker', type: 'ROCK', amount: 510 },
        { slot: 0, move: 'Crumbling Rain', type: 'ROCK', amount: 300, fx: 'crumbling_rain' },
        { slot: 1, move: 'Crumbling Rain', type: 'ROCK', amount: 300 },
        { slot: 2, move: 'Crumbling Rain', type: 'ROCK', amount: 300 },
        { slot: -1, move: 'Ember', type: 'FIRE', amount: 40 },
    ] });
    assert(state.logs[0][0] === 'golpes-campos', 'registra as chaves do 1º acerto');
    clock.now += 10_000;
    api.onField({ type: 'field', mobs, hits: [{ slot: 1, move: 'Crumbling Rain', type: 'ROCK', amount: 300 }] });
    clock.now += 2_000;
    api.onField({ type: 'field', mobs, hits: [{ slot: 1, move: 'Rock Wrecker', type: 'ROCK', amount: 520 }] });
    api.onField({ type: 'field', mobs, hits: [] });   // frame sem acerto não conta
    api.flush('teste');
    const log = state.logs.find(l => l[0] === 'golpes')[1];
    const rw = log.golpes.find(g => g.golpe === 'Rock Wrecker');
    const cr = log.golpes.find(g => g.golpe === 'Crumbling Rain');
    assert(log.lider === 'Rhyperior lv1109' && log.hunt === 'fletchinder', 'hunt e líder no resumo');
    assert(rw.usos === 2 && rw.acertos === 2 && rw.intervaloMedioS === 12, 'Rock Wrecker: 2 usos, 12 s entre eles');
    assert(rw.vidaPorAcertoPct === 51.5, '% da vida por acerto pela maxHp do selvagem');
    assert(cr.usos === 2 && cr.acertos === 4 && cr.acertosPorUso === 2 && cr.intervaloMinS === 10, 'Crumbling Rain: área conta 1 uso e vários acertos');
    assert(log.recebidos.acertos === 1 && log.recebidos.dano === 40, 'acerto no nosso Pokémon fica à parte');
    assert(log.frames === 3, 'só frames com acerto contam');
}

{
    const { api, state, clock } = load({});
    api.onField({ type: 'field', mobs: [], hits: [{ slot: 0, move: 'Stone Edge', amount: 10 }] });
    clock.now += api.MOVES_LOG_MS;
    api.onField({ type: 'field', mobs: [], hits: [{ slot: 0, move: 'Stone Edge', amount: 10 }] });
    assert(state.logs.filter(l => l[0] === 'golpes').length === 1, 'fecha o resumo a cada período');
    state.leader = { name: 'Tyranitar', level: 900 };
    api.onField({ type: 'field', mobs: [], hits: [{ slot: 0, move: 'Bite', amount: 10 }] });
    const ult = state.logs.filter(l => l[0] === 'golpes').pop()[1];
    assert(state.logs.filter(l => l[0] === 'golpes').length === 2 && ult.motivo === 'troca de hunt ou líder', 'troca de líder fecha o resumo');
}

{
    // v3.85.0: ritmo real da hunt (abates, XP por abate e por hora, selvagens na tela)
    const { api, state, clock } = load({ hunt: 'gothita' });
    const mobs = (vivos) => Array.from({ length: 9 }, (_, i) => ({ slot: i, name: 'Gothita', hp: i < vivos ? 100 : 0, maxHp: 3850, dead: i >= vivos }));
    api.onField({ type: 'field', mobs: mobs(9), hits: [] });
    for (let i = 0; i < 20; i++) {
        clock.now += 6_000;
        api.onField({ type: 'field', mobs: mobs(i % 2 ? 9 : 5), hits: [] });
        api.onKill({ type: 'field-kill', xpGained: 62620 });
        api.onPokeXp({ type: 'poke-xp', xpGained: 62620 });
    }
    api.flush('teste');
    const g = state.logs.find(l => l[0] === 'golpes')[1];
    assert(g.abates === 20 && g.xpPorAbate === 62620, 'conta abates e XP por abate');
    assert(g.minutos === 2 && g.abatesPorMin === 10 && g.xpTreinadorPorHora === 62620 * 600 && g.xpLiderPorHora === 62620 * 600, 'abates por minuto e XP por hora');
    assert(g.selvagensMax === 9 && g.selvagensVivosMedia === 7.1 && g.vidaSelvagem.Gothita === 3850, 'selvagens na tela e vida máxima');
    assert(g.frames === 0 && g.golpes.length === 0, 'resumo sai mesmo sem acerto lido');
}

if (fails) { console.error(`${fails} falha(s)`); process.exit(1); }
console.log('moves.test: tudo ok');

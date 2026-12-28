// Teste de hunts (v3.86.0): candidatas, medição por hunt, pausa, líder caiu, redirecionamento e fim na melhor.
// Rodar: node test/hunttest.test.js
const fs = require('fs');
const path = require('path');

const SCRIPT = path.join(__dirname, '..', 'piw-discord-notify.user.js');
const START = '    // ---- Teste de hunts (v3.86.0)';
const END = '    // ---- Golpes usados na hunt';

const CAT = {
    hunts: [
        { slug: 'gothita', name: 'Gothita', level: 1000, area: 'johto', looktype: 1 },
        { slug: 'gothitelle', name: 'Gothitelle', level: 1200, area: 'johto', looktype: 2 },
        { slug: 'fletchinder', name: 'Fletchinder', level: 1000, area: 'johto', looktype: 3 },
        { slug: 'espeon', name: 'Espeon', level: 1500, area: 'johto', looktype: 4 },
        { slug: 'cerulean', name: 'Cerulean', level: 0, area: 'kanto', looktype: 9 },
        { slug: 'rattata', name: 'Rattata', level: 5, area: 'kanto', looktype: 5 },
        { slug: 'orre_a', name: 'Orre A', level: 900, area: 'orre', looktype: 6 },
        { slug: 'orre_b', name: 'Orre B', level: 1000, area: 'orre', looktype: 7 },
        { slug: 'orre_c', name: 'Orre C', level: 1100, area: 'orre', looktype: 8 },
        { slug: 'orre_d', name: 'Orre D', level: 1200, area: 'orre', looktype: 10 },
        { slug: 'orre_alta', name: 'Orre Alta', level: 1400, area: 'orre', looktype: 11 },
    ],
    creatures: [
        { pokeId: 248, name: 'Tyranitar', type1: 'ROCK', type2: 'DARK', baseHp: 100, baseAtk: 134, baseDef: 110, baseSpAtk: 95, baseSpDef: 100, attacks: [
            { name: 'Crunch', power: 80, type: 'DARK', category: 'PHYSICAL', learnLevel: 47 },
            { name: 'Stone Edge', power: 100, type: 'ROCK', category: 'PHYSICAL', learnLevel: 63 },
            { name: 'Crumbling Rain', power: 600, type: 'ROCK', category: 'PHYSICAL', learnLevel: 1, tm: 'ROCK' }] },
        { pokeId: 15574, name: 'Gothita', area: 'johto', looktype: 1, type1: 'PSYCHIC', baseHp: 45, baseDef: 50, baseSpDef: 65, experience: 548, johtoXpMul: 114.27, johtoTier: 0.667 },
        { pokeId: 15576, name: 'Gothitelle', area: 'johto', looktype: 2, type1: 'PSYCHIC', baseHp: 70, baseDef: 95, baseSpDef: 110, experience: 6008, johtoXpMul: 13.84, johtoTier: 0.8 },
        { pokeId: 15662, name: 'Fletchinder', area: 'johto', looktype: 3, type1: 'FIRE', type2: 'FLYING', baseHp: 62, baseDef: 55, baseSpDef: 52, experience: 1508, johtoXpMul: 24.91, johtoTier: 0.667 },
        { pokeId: 15196, name: 'Espeon', area: 'johto', looktype: 4, type1: 'PSYCHIC', baseHp: 65, baseDef: 60, baseSpDef: 95, experience: 2168, johtoXpMul: 50.84, johtoTier: 1 },
        { pokeId: 19, name: 'Rattata', looktype: 5, type1: 'NORMAL', baseHp: 30, baseDef: 35, baseSpDef: 35, experience: 50 },
        { pokeId: 20001, name: 'Orre A', area: 'orre', looktype: 6, type1: 'FIRE', baseHp: 50, baseDef: 50, baseSpDef: 50, experience: 100, orreXpMul: 10 },
        { pokeId: 20002, name: 'Orre B', area: 'orre', looktype: 7, type1: 'FIRE', baseHp: 50, baseDef: 50, baseSpDef: 50, experience: 400, orreXpMul: 10 },
        { pokeId: 20003, name: 'Orre C', area: 'orre', looktype: 8, type1: 'FIRE', baseHp: 50, baseDef: 50, baseSpDef: 50, experience: 300, orreXpMul: 10 },
        { pokeId: 20004, name: 'Orre D', area: 'orre', looktype: 10, type1: 'FIRE', baseHp: 50, baseDef: 50, baseSpDef: 50, experience: 200, orreXpMul: 10 },
        { pokeId: 20005, name: 'Orre Alta', area: 'orre', looktype: 11, type1: 'FIRE', baseHp: 50, baseDef: 50, baseSpDef: 50, experience: 900, orreXpMul: 10 },
    ],
};

function load(init = {}) {
    const src = fs.readFileSync(SCRIPT, 'utf8').replace(/\r\n/g, '\n');
    const a = src.indexOf(START), b = src.indexOf(END);
    if (a < 0 || b < 0) throw new Error('marcadores do teste de hunts não encontrados');
    const clock = { now: 1_800_000_000_000 };
    const store = {};
    const state = { logs: [], hooks: [], switches: [], sent: [], env: { heal: false, trip: false }, hunt: init.hunt || 'gothita', switching: null,
        team: init.team || [{ name: 'Tyranitar', level: 1324, leader: true, speciesId: 248 }] };
    const ctx = {
        normalize: (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').trim(),
        huntSlugFromName: (n) => String(n).toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, ''),
        CITY_SLUGS: ['cerulean', 'pewter', 'viridian', 'shopping'],
        MAP_MARKERS_URL: '/mm', CREATURES_URL: '/cr',
        TYPE_CHART: { DARK: { PSYCHIC: 2, FIGHTING: .5, DARK: .5 }, ROCK: { FIRE: 2, FLYING: 2, ICE: 2, BUG: 2 } },
        fetch: async (u) => ({ ok: true, json: async () => (u === '/mm' ? { hunts: CAT.hunts } : { creatures: CAT.creatures }) }),
        logEvent: (k, d) => state.logs.push([k, d]),
        postWebhook: (kind, payload) => state.hooks.push([kind, payload]),
        playerName: () => 'Treinador',
        healBusy: () => state.env.heal,
        sendGame: (m) => { state.sent.push(m); return true; },
        itemsCatalog: new Map([[1, { id: 1, name: 'Mind Orb', npcPrice: 25000 }], [2, { id: 2, name: 'Fur', npcPrice: 100 }], [44417, { id: 44417, name: 'Strange Pheromone', npcPrice: 1000000 }], [90322, { id: 90322, name: 'Emerald', npcPrice: 5000 }]]),
        sellFixedNever: (id) => Number(id) === 90322,
        sellDecision: (id) => ({ sells: Number(id) === 2 }),
        SUPPLY_ITEMS: { heal: [{ id: 203, name: 'Hyper Potion', price: 55 }, { id: 204, name: 'Ultimate Potion', price: 135 }] },
        localStorage: { getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: (k) => { delete store[k]; } },
        Date: class extends Date { static now() { return clock.now; } },
        window: { __poke: { api: { '/api/characters/me': { character: { level: init.trainerLevel || 0 } } } } },
    };
    const body = src.slice(a, b);
    const factory = new Function(...Object.keys(ctx), 'S',
        'const teamLeader = () => S.team.find(p => p.leader) || S.team[0] || null;' +
        'let team = S.team; let huntSlug = S.hunt; let huntSwitch = null; let tripRunning = false;' +
        'const switchHunt = (slug, t, origem) => { const alvo = htRedirect(slug, origem); if (alvo) { if (huntSlug === alvo && !huntSwitch) return true; slug = alvo; } S.switches.push([slug, origem]); huntSlug = slug; return true; };' +
        body +
        'return { routeAutoBuild, routeAutoPlan, htStart, htTick, htStop, htActive, htTarget, htOnKill, htOnPokeXp, htOnField, htOnInventory, htOnCatch, htExport, htRedirect, htStatus, htLoad, switchHunt,' +
        ' setHunt: (s) => { huntSlug = s; }, getHunt: () => huntSlug, setTrip: (v) => { tripRunning = v; }, last: htLast, TICK: HT_TICK_MS };');
    const api = factory.call({}, ...Object.values(ctx), state);
    return { api, state, clock, store };
}

let fails = 0;
function assert(c, msg) { if (!c) { fails++; console.error('FALHOU:', msg); } else console.log('ok -', msg); }

// Avança o relógio em passos do tique, com `kpm` abates por minuto de `xpk` XP cada (só conta o que o módulo aceita).
function play(api, clock, minutes, kpm, xpk, dmgPorMin = 0) {
    const steps = Math.round(minutes * 60000 / api.TICK);
    for (let i = 0; i < steps; i++) {
        clock.now += api.TICK;
        api.htTick();
        if (!api.htActive()) return;
        const k = kpm * api.TICK / 60000;
        // abates fracionários: acumula
        play.acc = (play.acc || 0) + k;
        while (play.acc >= 1) { play.acc -= 1; api.htOnKill({ xpGained: xpk }); api.htOnPokeXp({ xpGained: xpk * 0.97 }); }
        if (dmgPorMin) api.htOnField({ hits: [{ slot: -1, amount: dmgPorMin * api.TICK / 60000 }] });
    }
}

(async () => {
    {
        const { api, state, clock, store } = load({});
        const r = await api.htStart('', 20);
        assert(r.ok, 'iniciou no automático');
        assert(r.list[0] === 'gothita', 'a hunt atual é a 1ª candidata');
        assert(!r.list.includes('espeon'), 'hunt acima do nível do time fica de fora');
        assert(!r.list.includes('rattata') && !r.list.includes('cerulean'), 'só a região da hunt atual, sem cidade');
        assert(r.list.includes('gothitelle') && r.list.includes('fletchinder'), 'as outras hunts da região entram');
        const cand = state.logs.find(l => l[0] === 'teste-hunts' && l[1].fase === 'candidatas')[1];
        assert(cand.estimativa.every(e => e.golpe !== 'Crumbling Rain'), 'TM do catálogo não conta na estimativa');

        // gothita: já está nela; 1º minuto não conta
        play(api, clock, 1, 10, 140000);
        assert(api.htTarget() === 'gothita', 'segue na gothita');
        // redireciona troca de outro módulo e não sai/volta quando já está na hunt
        const n0 = state.switches.length;
        api.switchHunt('fletchinder', 1, 'guild');
        assert(state.switches.length === n0 && api.getHunt() === 'gothita', 'outra rota pedindo outra hunt: fica na do teste');
        // pausa em viagem não conta tempo nem abate
        api.setTrip(true);
        play(api, clock, 5, 10, 140000);
        api.setTrip(false);
        play(api, clock, 21, 10, 140000);
        // passou para a próxima
        assert(api.htTarget() !== 'gothita', 'depois de 20 min medidos vai para a próxima');
        const fimG = state.logs.filter(l => l[0] === 'teste-hunts' && l[1].fase === 'hunt-fim')[0][1];
        assert(fimG.hunt === 'gothita' && Math.abs(fimG.minutos - 20) <= 0.2, 'mediu 20 min (pausa da viagem fora)');
        assert(Math.abs(fimG.abatesPorMin - 10) <= 0.3 && fimG.xpPorAbate === 140000, 'abates/min e XP por abate');
        assert(Math.abs(fimG.xpTreinadorPorHora - 84e6) / 84e6 < 0.03, 'XP/h do treinador');
        assert(store.pgDiscordNotifyHuntTest, 'estado salvo (sobrevive à recarga)');

        // 2ª hunt: o script manda para ela; o líder cai → marca e segue
        const second = api.htTarget();
        assert(state.switches.some(s => s[0] === second && s[1] === 'teste'), 'trocou para a 2ª hunt pelo teste');
        play(api, clock, 3, 9, 185000, 4000);
        state.env.heal = true;
        api.htTick();
        state.env.heal = false;
        const caiu = state.logs.find(l => l[0] === 'teste-hunts' && l[1].fase === 'hunt-fim' && l[1].hunt === second)[1];
        assert(caiu.caiu === true, 'líder caiu: hunt marcada e o teste segue');

        // demais hunts
        while (api.htActive()) play(api, clock, 25, 22, 85000, 3000);
        const last = api.last();
        const fimLog = state.logs.find(l => l[0] === 'teste-hunts' && l[1].fase === 'fim')[1];
        assert(last && last.melhor === fimLog.melhor, 'resultado guardado para o painel');
        const ok = last.resultados.filter(x => !x.caiu);
        const topo = Math.max(...ok.map(x => x.xpTreinadorPorHora));
        const melhor = ok.filter(x => x.xpTreinadorPorHora >= topo * 0.9).sort((a, b) => a.danoRecebidoPorMin - b.danoRecebidoPorMin)[0];
        assert(fimLog.melhor === melhor.hunt && api.getHunt() === melhor.hunt, 'no fim volta para a de menos dano perto do maior XP/h');
        assert(state.hooks.length === 1 && state.hooks[0][0] === 'alert' && /melhor/.test(state.hooks[0][1].content), 'manda a tabela no canal de Alertas');
        assert(!store.pgDiscordNotifyHuntTest, 'estado apagado no fim');
        assert(api.htRedirect('gothita', 'guild') === null, 'sem teste não redireciona nada');
    }
    {
        // v3.94.2: queda vista pelo `fainted` do field, com a Cura na Joy DESLIGADA: fecha a hunt, cura sozinho e vai para a próxima
        const { api, state, clock } = load({});
        const r = await api.htStart('gothita, gothitelle, fletchinder', 20);
        assert(r.ok && r.list.length === 3, 'lista manual de 3 hunts');
        play(api, clock, 3, 10, 140000);
        const s0 = state.sent.length;
        api.htOnField({ fainted: true, hits: [] });
        const fimG = state.logs.find(l => l[0] === 'teste-hunts' && l[1].fase === 'hunt-fim' && l[1].hunt === 'gothita')[1];
        assert(fimG.caiu === true && api.htTarget() === 'gothitelle', 'desmaio no field: hunt marcada "caiu" e o alvo vira a próxima');
        assert(api.getHunt() === 'gothita' && !state.switches.some(s => s[0] === 'gothitelle'), 'não entra na próxima antes de curar');
        assert(state.sent.slice(s0).some(m => m.type === 'leave-hunt') && state.sent.slice(s0).some(m => m.type === 'set-city'), 'sai da hunt para a cidade');
        api.setHunt(null);
        clock.now += api.TICK; api.htTick();
        assert(state.sent.slice(s0).some(m => m.type === 'joy-heal'), 'cura na Joy');
        assert(!state.switches.some(s => s[0] === 'gothitelle'), 'ainda esperando a cura');
        clock.now += api.TICK; api.htTick();
        assert(state.switches.some(s => s[0] === 'gothitelle' && s[1] === 'teste'), 'curado: entra na próxima hunt');
        api.htOnField({ fainted: true, hits: [] });
        assert(api.htTarget() === 'fletchinder', 'caiu de novo na 2ª: passa para a 3ª');
        api.setHunt(null);
        clock.now += api.TICK; api.htTick(); clock.now += api.TICK; api.htTick();
        // última hunt também derruba: o teste acaba, cura e volta para a hunt de origem (nenhuma válida)
        assert(api.getHunt() === 'fletchinder', 'entrou na 3ª');
        const n = state.switches.length;
        api.htOnField({ fainted: true, hits: [] });
        assert(!api.htActive() && state.switches.length === n, 'todas caíram: teste encerrado, sem trocar de hunt com o líder caído');
        assert(api.htRedirect('fletchinder', 'cura') === 'gothita', 'a volta da cura vai para a hunt escolhida, não para a que derrubou');
        api.setHunt(null);
        clock.now += api.TICK; api.htTick(); clock.now += api.TICK; api.htTick();
        assert(api.getHunt() === 'gothita', 'curado: volta para a hunt de origem');
        assert(api.last().resultados.every(x => x.caiu) && api.last().melhor === null, 'resultado: todas marcadas como caiu');
    }
    {
        // lista manual, parar no meio
        const { api, state, clock } = load({ hunt: 'gothitelle' });
        const r = await api.htStart('Gothita, gothitelle, nao_existe', 20);
        assert(r.ok && r.list.join() === 'gothita,gothitelle', 'lista do painel por nome ou slug, ignora a que não existe');
        assert(state.switches[0] && state.switches[0][0] === 'gothita', 'vai para a 1ª da lista');
        play(api, clock, 8, 10, 140000);
        api.htStop();
        const fim = state.logs.find(l => l[0] === 'teste-hunts' && l[1].fase === 'fim')[1];
        assert(fim.parado && fim.resultados.length === 1 && fim.resultados[0].motivo === 'interrompido', 'parar guarda o que mediu');
        assert(fim.melhor === null, 'menos da metade do tempo não vira "melhor"');
        assert(!api.htActive(), 'parado');
    }
    {
        // recarga no meio: htLoad continua
        const a1 = load({});
        await a1.api.htStart('gothita, fletchinder', 20);
        play(a1.api, a1.clock, 10, 10, 140000);
        const saved = a1.store.pgDiscordNotifyHuntTest;
        const a2 = load({});
        a2.store.pgDiscordNotifyHuntTest = saved;
        a2.api.htLoad();
        assert(a2.api.htActive() && a2.api.htTarget() === 'gothita', 'recarga: o teste continua de onde parou');
        a2.clock.now = a1.clock.now;
        play(a2.api, a2.clock, 13, 10, 140000);
        assert(a2.api.htTarget() === 'fletchinder', 'completou os 20 min somando antes e depois da recarga (1º minuto de novo não conta)');
    }
    {
        // v3.99.0: rota criada sozinha até o nível alvo
        const a = load({ team: [{ name: 'Tyranitar', level: 1000, leader: true, speciesId: 248 }], trainerLevel: 1 });
        const r = await a.api.routeAutoBuild(1150, ['orre'], 'treinador');
        assert(r.route.length >= 2 && r.route[r.route.length - 1].level === 1150, 'pelo treinador lv 1: rota até o alvo: ' + JSON.stringify(r.route));
        assert(r.route.every((e, i) => i === 0 || e.level > r.route[i - 1].level), 'níveis das etapas crescem');
        assert(!r.route.some(e => e.slug === 'orre_alta' || e.slug === 'orre_d'), 'hunt acima do alvo não entra');
        assert(r.route[r.route.length - 1].slug === 'orre_b', 'depois que a de maior XP abre, fica nela (orre_c rende menos): ' + JSON.stringify(r.route));
        assert(a.state.logs.some(l => l[0] === 'rota-auto' && l[1].pelo === 'treinador' && l[1].de === 1), 'log rota-auto');
        const b = await a.api.routeAutoBuild(1450, ['orre'], 'lider');
        assert(b.from === 1000 && b.route[b.route.length - 1].slug === 'orre_alta' && b.route[b.route.length - 1].level === 1450, 'pelo líder lv 1000 até 1450 termina na de maior XP: ' + JSON.stringify(b.route));
        const c = await a.api.routeAutoBuild(900, ['orre'], 'lider');
        assert(!c.route.length && /maior que o nível atual/.test(c.motivo), 'alvo abaixo do nível atual: recusa');
        const d = await a.api.routeAutoBuild(1500, [], 'lider');
        assert(!d.route.length && /região/.test(d.motivo), 'sem região: recusa');
        const e = load({ team: [], trainerLevel: 0 });
        const e1 = await e.api.routeAutoBuild(100, ['kanto'], 'treinador');
        assert(!e1.route.length && /treinador/.test(e1.motivo), 'treinador não lido: recusa');
    }
    {
        // v3.86.1: teto pelo nível do treinador (padrão) ou do time
        const t1 = load({ team: [{ name: 'Tyranitar', level: 1100, leader: true, speciesId: 248 }], trainerLevel: 1250 });
        const r1 = await t1.api.htStart('', 20, 'treinador');
        assert(r1.ok && r1.list.includes('gothitelle'), 'treinador lv1250 com líder 1100: hunt 1200 entra');
        const c1 = t1.state.logs.find(l => l[1].fase === 'candidatas')[1];
        assert(c1.teto === 1250 && c1.pelo === 'treinador' && c1.nivelTime === 1100, 'log diz o teto e por quê');
        const t2 = load({ team: [{ name: 'Tyranitar', level: 1100, leader: true, speciesId: 248 }], trainerLevel: 1250 });
        const r2 = await t2.api.htStart('', 20, 'time');
        assert(r2.ok && !r2.list.includes('gothitelle'), 'pelo time: hunt acima do líder fica de fora');
        const t3 = load({ team: [{ name: 'Tyranitar', level: 1100, leader: true, speciesId: 248 }] });
        const r3 = await t3.api.htStart('', 20, 'treinador');
        assert(r3.ok && !r3.list.includes('gothitelle'), 'sem nível do treinador lido: cai no do time');
    }
    {
        // v3.86.2: menos dano dentro da tolerância; fora dela vence o XP
        const run = async (tol, dmgA, xpA, dmgB, xpB) => {
            const t = load({});
            await t.api.htStart('gothita, fletchinder', 20, 'treinador', tol);
            play(t.api, t.clock, 22, 10, xpA, dmgA);
            play(t.api, t.clock, 25, 10, xpB, dmgB);
            return t.api.last().melhor;
        };
        assert(await run(10, 13000, 145000, 1100, 140000) === 'fletchinder', '3% menos XP com 12× menos dano: fica com a de menos dano');
        assert(await run(10, 13000, 145000, 1100, 120000) === 'gothita', '17% menos XP: o XP vence');
        assert(await run(0, 13000, 145000, 1100, 140000) === 'gothita', 'tolerância 0 = maior XP/h');
    }
    {
        // v3.93.0: regiões marcadas — a hunt atual + as 3 melhores de cada região
        const t = load({});
        const r = await t.api.htStart('', 20, 'time', 10, ['johto', 'orre']);
        assert(r.ok && r.list[0] === 'gothita', 'duas regiões: a hunt atual segue em 1º');
        assert(r.list.includes('gothitelle') && r.list.includes('fletchinder'), 'as de Johto entram');
        const orre = r.list.filter(s => s.startsWith('orre_'));
        assert(orre.join() === 'orre_b,orre_c,orre_d', 'Orre: as 3 de maior nota, em ordem; a 4ª fica de fora');
        assert(!r.list.includes('orre_alta'), 'Orre acima do nível fica de fora');
        assert(r.list.indexOf('orre_b') > r.list.indexOf('fletchinder'), 'a região atual é testada antes (menos viagem)');
        const c = t.state.logs.find(l => l[1].fase === 'candidatas')[1];
        assert(c.regioes.join() === 'johto,orre' && c.porRegiao === 3 && c.estimativa.some(e => e.regiao === 'orre'), 'log traz as regiões e a estimativa de cada uma');
        const t2 = load({});
        const r2 = await t2.api.htStart('', 20, 'time', 10, ['orre']);
        assert(r2.ok && r2.list.join() === 'gothita,orre_b,orre_c,orre_d,orre_a', 'só Orre marcada: hunt atual + as 4 melhores de Orre');
        const t3 = load({});
        const r3 = await t3.api.htStart('', 20, 'time', 10, ['johto', 'nightmare', 'inexistente']);
        assert(r3.ok && r3.semHunt.join() === 'nightmare' && !r3.list.includes('rattata'), 'região sem hunt é avisada; nome inválido é ignorado');
        const t4 = load({});
        const r4 = await t4.api.htStart('', 20, 'time', 10, []);
        assert(r4.ok && r4.list.every(s => !s.startsWith('orre_')), 'nenhuma marcada = só a região da hunt atual');
    }
    {
        // v3.94.0: gold dos drops, poções gastas, capturas e export
        const t = load({});
        await t.api.htStart('gothita, fletchinder', 20);
        const step = () => { t.clock.now += t.api.TICK; t.api.htTick(); };
        for (let i = 0; i < 13; i++) step();                      // chegada + 1º minuto
        assert(t.state.sent.some(m => m.type === 'inv-get'), 'medindo: pede a mochila');
        let pot = 1000;
        t.api.htOnInventory([{ itemId: 204, quantity: pot }, { itemId: 206, quantity: 5 }]);
        for (let min = 0; min < 10; min++) {
            for (let i = 0; i < 12; i++) {
                step();
                t.api.htOnKill({ xpGained: 1000, loot: i === 0 ? [{ itemId: 2, name: 'Fur', qty: 3 }] : [] });
            }
            if (min === 4) t.api.htOnKill({ xpGained: 1000, loot: [{ itemId: 1, name: 'Mind Orb', qty: 1 }, { itemId: 44417, name: 'Strange Pheromone', qty: 1 }, { itemId: 90322, name: 'Emerald', qty: 2 }, { itemId: 70000, name: 'Bronze Boss Token', qty: 1 }] });
            pot -= 2;
            t.api.htOnInventory([{ itemId: 204, quantity: pot }, { itemId: 206, quantity: 5 }]);
            t.api.htOnCatch({ success: min % 2 === 0, shiny: min === 0 });
        }
        // viagem no meio: comprou poção, não pode virar "poção negativa" nem contar o intervalo
        t.api.setTrip(true); step(); pot += 500; t.api.setTrip(false);
        step();
        t.api.htOnInventory([{ itemId: 204, quantity: pot }]);
        t.api.htStop();
        const r = t.api.last().resultados[0];
        assert(r.hunt === 'gothita' && r.regiao === 'johto' && r.nivel === 1000, 'resultado traz região e nível da hunt');
        assert(Math.abs(r.pocoesPorHora - 120) <= 2 && Math.abs(r.custoPocoesPorHora - 120 * 135) <= 300, 'poções/h pela queda do estoque (2/min = 120/h) e o custo');
        assert(r.pocoes['Ultimate Potion'] === 20 && r.revivesUsados === 0, 'detalhe por poção; compra na viagem não conta');
        const goldEsperado = (25000 + 10 * 3 * 100) * 60 / r.minutos;
        assert(Math.abs(r.goldDropsPorHora - goldEsperado) / goldEsperado < 0.02, 'gold/h = drops × preço no NPC');
        assert(Math.abs(r.goldVendaPorHora - 3000 * 60 / r.minutos) < 200, 'goldVenda = só o que a venda automática vende');
        assert(r.goldLiquidoPorHora === r.goldDropsPorHora - r.custoPocoesPorHora, 'líquido = drops − poções');
        assert(r.capturas === 5 && r.tentativasCaptura === 10 && r.shinys === 1 && Math.abs(r.capturasPorHora - 5 * 60 / r.minutos) < 0.2, 'capturas/h');
        assert(r.drops[0].nome === 'Mind Orb' && r.drops[0].vende === false && r.drops[1].qtd === 30 && r.drops[1].vende === true, 'drops por valor, com a marca do que vende');
        assert(r.goldSorte === 1010000 && r.dropsSorte.map(d => d.nome).sort().join() === 'Bronze Boss Token,Emerald,Strange Pheromone' && r.drops.every(d => !/Pheromone|Emerald|Token/.test(d.nome)), 'drops de sorte ficam fora do gold/h, à parte');
        const e = t.api.htExport();
        assert(e && e._tipo === 'piw-teste-hunts' && e._conta === 'Treinador' && e.resultados.length === 1 && JSON.stringify(e).length > 100, 'export leva o resultado inteiro');
        // sem mochila lida = poções não medidas (null), não zero
        const u = load({});
        await u.api.htStart('gothita', 20);
        play(u.api, u.clock, 6, 10, 1000);
        u.api.htStop();
        const ru = u.api.last().resultados[0];
        assert(ru.pocoesPorHora === null && ru.goldLiquidoPorHora === null && ru.goldDropsPorHora === 0, 'mochila nunca lida: poções "não medido"');
        assert(load({}).api.htExport() === null, 'sem teste feito não há o que exportar');
    }
    {
        // time não lido
        const { api } = load({ team: [] });
        const r = await api.htStart('', 20);
        assert(!r.ok && /time/.test(r.motivo), 'sem time lido não começa no automático');
    }
    if (fails) { console.error(`${fails} falha(s)`); process.exit(1); }
    console.log('hunttest.test: tudo ok');
})();

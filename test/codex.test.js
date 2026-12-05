// Codex (v3.72.0): queima de Pokémon na página da espécie, na viagem à cidade.
// Recorta `// ---- Codex (v3.72.0)` até `// ---- Dungeons (v3.68.0)` e roda com um servidor falso.
const fs = require('fs');
const path = require('path');

const SCRIPT = path.join(__dirname, '..', 'piw-discord-notify.user.js');
const START = '    // ---- Codex (v3.72.0)';
const END = '    // ---- Dungeons (v3.68.0)';

function assert(cond, msg) {
    if (!cond) { console.error('FALHOU:', msg); process.exitCode = 1; throw new Error(msg); }
}

// init.pages = páginas do GET /api/game/codex; init.lists[speciesId] = Pokémon da espécie; init.burn(body) = resposta do POST.
function loadCodexModule(cfg, init) {
    const src = fs.readFileSync(SCRIPT, 'utf8');
    const a = src.indexOf(START), b = src.indexOf(END);
    if (a < 0 || b < 0) throw new Error('marcadores do módulo do Codex não encontrados');
    const mod = src.slice(a, b);
    const state = { calls: [], logs: [], hooks: [], burns: [], pokesReq: 0 };
    const server = { pages: JSON.parse(JSON.stringify(init.pages || [])), lists: JSON.parse(JSON.stringify(init.lists || {})), points: init.points || 0 };
    const gameApi = async (url, opts) => {
        state.calls.push([opts?.method || 'GET', url]);
        if (init.fail && init.fail(url, opts)) throw new Error(init.fail(url, opts));
        if (url === '/api/game/codex') return { protocol: 7, points: server.points, milestone: null, pokes: JSON.parse(JSON.stringify(server.pages)), items: [] };
        const m = url.match(/\/api\/game\/codex\/pokemon\?species=(\d+)/);
        if (m) return { pokemon: server.lists[m[1]] || [] };
        if (url === '/api/game/codex/burn') {
            const body = JSON.parse(opts.body);
            state.burns.push(body);
            if (init.burn) { const r = init.burn(body, server); if (r) return r; }
            const page = server.pages.find(p => String(p.id) === String(body.ref));
            const before = lvl(page);
            page.burned += body.pokeIds.length; page.eligible -= body.pokeIds.length;
            server.lists[body.ref] = (server.lists[body.ref] || []).filter(p => !body.pokeIds.includes(p.id));
            server.points += lvl(page) - before;
            return { kind: 'poke', refId: body.ref, refName: page.name, burnedNow: body.pokeIds.length, levelBefore: before, levelAfter: lvl(page) };
        }
        throw new Error('url inesperada ' + url);
    };
    const lvl = (p) => p.burned >= p.targets[2] ? 3 : p.burned >= p.targets[1] ? 2 : p.burned >= p.targets[0] ? 1 : 0;
    const ctx = {
        cfg,
        gameApi,
        logEvent: (k, d) => state.logs.push([k, d]),
        postWebhook: (k, p) => { state.hooks.push({ kind: k, content: p.content || '', desc: p.embeds?.[0]?.description || '' }); return Promise.resolve(true); },
        playerName: () => 'Teste',
        normalize: (n) => String(n || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').trim(),
        fmtNum: (n) => Number(n).toLocaleString('pt-BR'),
        requestPokes: () => { state.pokesReq++; },
        breedKeepsPoke: (p) => Boolean(init.breedKeeps && init.breedKeeps(p)),
        setTimeout: (fn) => { fn(); return 1; },
        Date,
    };
    const factory = new Function(...Object.keys(ctx), mod + `
        return { codexRead, codexCityWork, codexWanted, codexReason, codexPages, codexStatus, codexRows, codexSpecies, codexGoal, codexMaxQ,
            get state() { return codexState; } };`);
    const api = factory(...Object.values(ctx));
    return { api, state, server };
}

const mon = (id, q, extra) => Object.assign({ id, level: 1, quality: q, ivTotal: Math.round(q * 50), tms: 0, addons: 0, rareCandies: 0, medals: 0 }, extra || {});

(async () => {
    // 1. Regras: o que nunca queima.
    {
        const cfg = { codexEnabled: true, codexSpecies: '', codexLevel: 3, codexMaxQuality: 1.3, pokeSellKeepQuality: 0 };
        const { api } = loadCodexModule(cfg, { breedKeeps: (p) => p.id === 'breed' });
        assert(api.codexReason(mon('a', 1.0), cfg, 111) === null, 'Common 1.0 queima');
        assert(/qualidade/.test(api.codexReason(mon('b', 1.3), cfg, 111)), 'qualidade no teto não queima');
        assert(/nível/.test(api.codexReason(mon('c', 1.0, { level: 5 }), cfg, 111)), 'nível > 1 não queima');
        assert(/TM/.test(api.codexReason(mon('d', 1.0, { tms: 1 }), cfg, 111)), 'com TM não queima');
        assert(api.codexReason(mon('e', 1.0, { shiny: true }), cfg, 111) === 'shiny', 'shiny não queima');
        assert(api.codexReason(mon('breed', 1.0), cfg, 111) === 'breeding', 'breeding segura');
        assert(api.codexReason(mon('f', NaN), cfg, 111) === 'sem qualidade', 'sem qualidade não queima');
        const semTeto = Object.assign({}, cfg, { codexMaxQuality: 0 });
        assert(api.codexReason(mon('g', 1.9), semTeto, 111) === null, 'teto 0 = qualquer qualidade');
    }

    // 2. Carona e queima na cidade: só a espécie da lista, pior primeiro, até a meta; alerta quando a página sobe.
    {
        const cfg = { codexEnabled: true, codexSpecies: 'Rhyhorn', codexLevel: 1, codexMaxQuality: 1.3 };
        const pages = [
            { id: 111, name: 'Rhyhorn', rarity: 'COMMON', burned: 98, targets: [100, 500, 2000], eligible: 5, protected: false },
            { id: 231, name: 'Phanpy', rarity: 'COMMON', burned: 0, targets: [100, 500, 2000], eligible: 50, protected: false },
        ];
        const lists = { 111: [mon('r1', 1.2), mon('r2', 0.9), mon('r3', 1.5), mon('r4', 1.0), mon('r5', 1.1)], 231: [mon('p1', 1.0)] };
        const { api, state } = loadCodexModule(cfg, { pages, lists });
        assert(api.codexWanted(), 'nunca lido = viagem leva o Codex');
        await api.codexRead('teste');
        assert(api.codexPages().map(p => p.name).join() === 'Rhyhorn', 'só a espécie da lista: ' + api.codexPages().map(p => p.name).join());
        assert(api.codexWanted(), 'página com Pokémon = carona');
        const r = await api.codexCityWork();
        assert(r.ok && r.queimados === 2, 'queimou só o que faltava para o Bronze: ' + JSON.stringify(r));
        assert(JSON.stringify(state.burns[0].pokeIds) === '["r2","r4"]', 'piores primeiro: ' + JSON.stringify(state.burns[0].pokeIds));
        assert(state.burns[0].protocol === 7 && state.burns[0].seenBurned === 98 && state.burns[0].kind === 'poke' && state.burns[0].ref === 111 && state.burns[0].requestId, 'payload como o da tela');
        assert(!state.calls.some(c => /species=231/.test(c[1])), 'Phanpy (fora da lista) não foi lido');
        assert(state.hooks.length === 1 && /Rhyhorn/.test(state.hooks[0].content) && /Bronze/.test(state.hooks[0].content), 'avisou a página que subiu: ' + JSON.stringify(state.hooks));
        assert(state.pokesReq === 1, 'pediu a lista de Pokémon depois de queimar');
        assert(!api.codexWanted(), 'meta atingida = sem carona');
    }

    // 3. Lote grande: até 200 por POST; sem nada nas regras não volta a pedir viagem até chegar Pokémon novo.
    {
        const cfg = { codexEnabled: true, codexSpecies: '', codexLevel: 3, codexMaxQuality: 0 };
        const lista = Array.from({ length: 450 }, (_, i) => mon('x' + i, 1 + (i % 10) / 100));
        const pages = [
            { id: 1, name: 'Bulbasaur', burned: 0, targets: [100, 500, 2000], eligible: 450, protected: false },
            { id: 2, name: 'Ivysaur', burned: 0, targets: [100, 500, 2000], eligible: 3, protected: false },
            { id: 3, name: 'Venusaur', burned: 0, targets: [100, 500, 2000], eligible: 9, protected: true },
        ];
        const lists = { 1: lista, 2: [mon('i1', 1.0, { level: 9 }), mon('i2', 1.0, { medals: 1 }), mon('i3', 1.0, { level: 3 })], 3: [mon('v1', 1.0)] };
        const { api, state } = loadCodexModule(cfg, { pages, lists });
        const r = await api.codexCityWork();
        assert(r.queimados === 450, 'queimou os 450: ' + JSON.stringify(r));
        assert(state.burns.length === 3 && state.burns.every(b => b.pokeIds.length <= 200), 'lotes de até 200: ' + state.burns.map(b => b.pokeIds.length).join());
        assert(!state.calls.some(c => /species=3/.test(c[1])), 'página protegida pelo cadeado do Codex não é lida');
        assert(!api.codexWanted(), 'Ivysaur sem ninguém nas regras: não pede viagem de novo');
        const log = state.logs.find(([k, d]) => k === 'codex-queima' && d.especie === 'Ivysaur');
        assert(log && log[1].queimados === 0 && log[1].foraDasRegras, 'log diz por que nada queimou');
    }

    // 4. Página desatualizada (409): relê e tenta 1x; erro de cidade vira falha sem quebrar a viagem.
    {
        const cfg = { codexEnabled: true, codexSpecies: '', codexLevel: 1, codexMaxQuality: 0 };
        const pages = [{ id: 5, name: 'Pidgey', burned: 0, targets: [10, 50, 200], eligible: 3, protected: false }];
        let n = 0;
        const { api, state } = loadCodexModule(cfg, { pages, lists: { 5: [mon('a', 1), mon('b', 1), mon('c', 1)] }, burn: () => { if (!n++) throw new Error('A página foi atualizada (progresso desatualizado). Abra de novo.'); return null; } });
        const r = await api.codexCityWork();
        assert(r.ok && r.queimados === 3 && state.burns.length === 2, 'relê e queima na 2ª: ' + JSON.stringify(r));
        const { api: api2 } = loadCodexModule(cfg, { pages, lists: { 5: [mon('a', 1)] }, burn: () => { throw new Error('A queima só funciona na cidade.'); } });
        const r2 = await api2.codexCityWork();
        assert(!r2.ok && /cidade/.test(r2.motivo) && r2.queimados === 0, 'falha com motivo: ' + JSON.stringify(r2));
    }

    // 5. Desligado: nada.
    {
        const cfg = { codexEnabled: false };
        const { api, state } = loadCodexModule(cfg, { pages: [] });
        assert(!api.codexWanted(), 'desligado não pede viagem');
        const r = await api.codexCityWork();
        assert(r.ok && !state.calls.length, 'desligado não chama o jogo');
    }

    if (!process.exitCode) console.log('OK codex.test — regras da queima, lista de espécies, piores primeiro até a meta, lotes de 200, cadeado do Codex, carona só com Pokémon novo, 409 relê, falha na cidade');
})().catch(err => { console.error(err); process.exitCode = 1; });

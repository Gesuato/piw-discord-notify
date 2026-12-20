// Breeding automático (v3.29.0): comida só com quality E IV menores que quem sobe; cotação tem de dizer que o IV vem de quem
// sobe (donorId, growth, baseQuality); viagem pedida com plano; na cidade tira stones/comida da família, cota de novo e cruza
// (parent1 = quem sobe, free, double); choca o ovo pronto e o filho vira quem sobe; sem material fica parado e avisa 1x.
// Formatos de center/quote/breed = log de 09/10/2026 (contas 2 e 3). Rodar: node test/breeding.test.js
const { loadBreedModule, assert } = require('./harness');

const TRONCO = { id: 'cmv0dbbau1r52l4ln1pwms2wm', speciesId: 232, name: 'Donphan', level: 20, team: false, quality: 1.466, ivTotal: 126, sellValue: 13000 };
const COMIDA = { id: 'cmv0czucq1pdnl4lnp0py3pyv', speciesId: 232, name: 'Donphan', level: 18, team: false, quality: 1.345, ivTotal: 104, sellValue: 13000 };
const LIDER = { id: 'lider', speciesId: 103, name: 'Exeggutor', level: 365, team: true, leader: true, quality: 1.7, ivTotal: 150 };
const P = (o) => Object.assign({}, COMIDA, o);

const GROWTH = { hp: 4, atk: 26, def: 32, spAtk: 25, spDef: 9, speed: 30 };   // soma 126 (conta3)
const quoteOf = (a, b, opts) => Object.assign({
    childSpeciesId: 232, childSpeciesName: 'Donphan', childTypes: ['GROUND'],
    stones: { base: [{ itemId: 40, name: 'Earth Stone', icon: 'earth_stone.gif', need: 20, have: opts?.have ?? 40 }], double: [{ itemId: 40, name: 'Earth Stone', icon: 'earth_stone.gif', need: 40, have: opts?.have ?? 40 }], baseOk: (opts?.have ?? 40) >= 20, doubleOk: (opts?.have ?? 40) >= 40 },
    rank: 'N', free: true, freeAllowed: true, goldFee: 2000000, pheromoneCost: 0, pheromonesHave: 0, killsRequired: 3000, shinyChild: false, partnerExcess: null,
    delta: { table: [{ delta: 0.005, pct: 50 }, { delta: 0.01, pct: 35 }, { delta: 0.02, pct: 12 }, { delta: 0.04, pct: 3 }], baseQuality: Math.max(a.quality, b.quality), minQuality: Math.max(a.quality, b.quality) + 0.005, maxQuality: Math.max(a.quality, b.quality) + 0.04, expectedDelta: 0.01, cap: 2.6 },
    ivPreview: { growth: opts?.growth || GROWTH, ivTotal: a.quality >= b.quality ? a.ivTotal : b.ivTotal, donor: a.quality >= b.quality ? 'pai' : 'mae', shinyRef: false, bump: { chance: 0.05, possible: true, maxTotal: 127 }, donorId: a.quality >= b.quality ? a.id : b.id },
    parents: { a: { id: a.id, shiny: false, ivTotal: a.ivTotal, quality: a.quality, bqs: 48 }, b: { id: b.id, shiny: false, ivTotal: b.ivTotal, quality: b.quality, bqs: 40 } },
}, opts?.extra || {});
const centerOf = (eggs, extra) => Object.assign({ unlocked: true, unlockLevel: 60, level: 410, slots: 2, maxSlots: 6, usedSlots: eggs.length, nextSlotCost: 30, gold: 5280331, diamonds: 1, pheromones: 0, pheromoneItemId: 44417, instantHatchCost: 2, eggs }, extra || {});
const EGG = { id: 'cmv0eimak2ya7labrq97qy157', speciesId: 232, speciesName: 'Donphan', rank: 'N', shinyChild: false, killsDone: 0, killsRequired: 3000, ready: false };

const BB_ERRO = 'Os dois pais precisam estar na Breeding Box — separe-os na aba Breeding Box do Depósito.';   // texto real do jogo (26/10/2026)
// API falsa: `box` é um mapa id -> Pokémon para a cotação; `have` = stones na mochila (muda com a retirada da família); `boxOnly` = o jogo
// exige os dois pais com `breedingBox` (v3.49.0)
function fakeApi(opts) {
    const st = Object.assign({ eggs: [], have: 40, gold: 5280331, hatch: null, box: {} }, opts);
    const posts = [];
    const api = (url, o) => {
        if (o?.method === 'POST') {
            const b = JSON.parse(o.body); posts.push(b);
            if (b.action === 'breed') { if (st.breedError) throw new Error(st.breedError); if (st.boxOnly && !(st.box[b.parent1]?.breedingBox && st.box[b.parent2]?.breedingBox)) throw new Error(BB_ERRO); st.eggs = st.eggs.concat([Object.assign({}, EGG, { id: 'ovo-' + posts.length })]); st.gold -= 2000000; return centerOf(st.eggs, { gold: st.gold }); }
            if (b.action === 'hatch') { if (st.hatchError) throw new Error(st.hatchError); st.eggs = st.eggs.filter(e => e.id !== b.eggId); return st.hatch || { ok: true }; }
            throw new Error('POST inesperado ' + JSON.stringify(b));
        }
        if (/action=center/.test(url)) return centerOf(st.eggs, { gold: st.gold });
        const m = url.match(/parent1=([^&]+)&parent2=([^&]+)&free=(\d)/);
        if (!m) throw new Error('GET inesperado ' + url);
        const a = st.box[decodeURIComponent(m[1])], b = st.box[decodeURIComponent(m[2])];
        if (!a || !b) throw new Error('Pokémon não encontrado');
        if (st.boxOnly && !(a.breedingBox && b.breedingBox)) throw new Error(BB_ERRO);   // v3.49.0: o jogo só cota com os dois na Breeding Box
        return quoteOf(a, b, { have: st.have, growth: st.growth });
    };
    return { api, posts, st };
}

(async () => {
    // 1) filtro da comida: mesma espécie, Q E IV menores, Q até 0,15 abaixo, IV abaixo do teto; nunca shiny/time/inicial; família entra; mais fraco primeiro
    {
        const cfg = { breedEnabled: true, breedLines: [{ id: TRONCO.id, gen: 0 }], breedFoodIvMax: 120, breedFamily: true, breedDouble: true };
        const pokes = [LIDER, TRONCO, COMIDA,
            P({ id: 'qIgual', quality: 1.466, ivTotal: 50 }), P({ id: 'qMaior', quality: 1.5, ivTotal: 50 }), P({ id: 'ivMaior', quality: 1.4, ivTotal: 126 }),
            P({ id: 'ivTeto', quality: 1.4, ivTotal: 120 }), P({ id: 'longe', quality: 1.31, ivTotal: 50 }), P({ id: 'shiny', quality: 1.2, ivTotal: 50, shiny: true }),
            P({ id: 'time', quality: 1.4, ivTotal: 50, team: true }), P({ id: 'outra', speciesId: 19, name: 'Rattata', quality: 1.0, ivTotal: 10 }), P({ id: 'fraco', quality: 1.32, ivTotal: 30 })];
        const family = { pokes: [P({ id: 'fam', quality: 1.4, ivTotal: 60 }), P({ id: 'famShiny', quality: 1.4, ivTotal: 60, shiny: true })], items: [{ itemId: 40, quantity: 79, name: 'Earth Stone' }] };
        const { api } = loadBreedModule(cfg, { pokes, family });
        const t = api.breedTrunk(cfg.breedLines[0]);
        assert(t && t.quality === 1.466 && t.ivTotal === 126 && t.speciesId === 232, 'quem sobe lido do box: ' + JSON.stringify(t));
        const motivos = Object.fromEntries(api.breedFoodList(t).map(f => [f.id, f.motivo]));
        assert(motivos[COMIDA.id] === null && motivos.fraco === null && motivos.fam === null, 'servem: comida, fraco e o da família: ' + JSON.stringify(motivos));
        assert(/não é menor/.test(motivos.qIgual) && /não é menor/.test(motivos.qMaior), 'Q igual/maior nunca: ' + motivos.qIgual + ' | ' + motivos.qMaior);
        assert(/IV 126 não é menor/.test(motivos.ivMaior), 'IV igual ao de quem sobe nunca: ' + motivos.ivMaior);
        assert(/poupado/.test(motivos.ivTeto), 'IV no teto poupado: ' + motivos.ivTeto);
        assert(/longe demais/.test(motivos.longe), 'Q além de 0,15: ' + motivos.longe);
        assert(/shiny/.test(motivos.shiny) && /shiny/.test(motivos.famShiny) && !('time' in motivos) && !('outra' in motivos), 'shiny nunca; time e outra espécie nem aparecem: ' + JSON.stringify(motivos));
        const ordem = api.breedFoodList(t).filter(f => !f.motivo).map(f => f.id);
        assert(ordem.join() === 'fraco,' + COMIDA.id + ',fam', 'mais fraco primeiro (menor Q): ' + ordem.join());
        assert(api.breedFoodPick(t).id === 'fraco', 'escolhe o mais fraco');
        const semFam = loadBreedModule(Object.assign({}, cfg, { breedFamily: false }), { pokes, family });
        assert(!semFam.api.breedFoodList(semFam.api.breedTrunk(cfg.breedLines[0])).some(f => f.id === 'fam'), 'sem família não olha o depot');
        // proteção da venda/depósito: quem sobe, a espécie (id, speciesId ou nome), não o resto; desligado = nada
        assert(api.breedKeepsPoke(TRONCO) && api.breedKeepsPoke(COMIDA) && api.breedKeepsPoke({ id: 'x', name: 'Donphan' }) && !api.breedKeepsPoke({ id: 'r', speciesId: 19, name: 'Rattata' }), 'breedKeepsPoke protege quem sobe, a comida e quem não tem quality');
        // v3.36.1: da espécie, só quem pode servir de comida (Q a partir de 0,15 abaixo) ou é tão bom quanto quem sobe; o resto vende
        assert(api.breedKeepsPoke({ id: 'qMaior', speciesId: 232, quality: 1.8, ivTotal: 50 }) && api.breedKeepsPoke({ id: 'noLimite', speciesId: 232, quality: 1.316, ivTotal: 50 }), 'Q maior e Q no limite dos 0,15 seguem protegidos');
        assert(!api.breedKeepsPoke({ id: 'longe', speciesId: 232, quality: 1.31, ivTotal: 50 }) && !api.breedKeepsPoke({ id: 'lixo', name: 'Donphan', quality: 0.9, ivTotal: 150 }), 'Q longe demais (nunca serve) não é protegido');
        api.breedOnPokes(pokes);   // guarda nome/espécie na linhagem
        assert(cfg.breedLines[0].name === 'Donphan' && cfg.breedLines[0].speciesId === 232, 'linhagem ganha nome/espécie: ' + JSON.stringify(cfg.breedLines[0]));
        const off = loadBreedModule({ breedEnabled: false, breedLines: [{ id: TRONCO.id, speciesId: 232, name: 'Donphan' }] }, { pokes });
        assert(!off.api.breedKeepsPoke(TRONCO), 'desligado não protege');
    }

    // 2) checklist da cotação com os formatos reais: conta3 (doador = slot 1) passa; conta2 (doador = slot 2) recusa; growth/baseQuality/free errados recusam
    {
        const { api } = loadBreedModule({ breedEnabled: true, breedLines: [], breedDouble: true }, {});
        const t = { id: TRONCO.id, quality: 1.466, ivTotal: 126 };
        assert(api.breedCheckQuote(quoteOf(TRONCO, COMIDA), t) === null, 'cotação da conta3 passa');
        const fraco = { id: 'cmv0ebvt92ohitxqrkf2oxzkd', quality: 1.054, ivTotal: 51 }, forte = { id: 'cmv0ea07h2o26txqreqef7nbk', quality: 1.098, ivTotal: 114 };
        const q2 = quoteOf(fraco, forte, { growth: { hp: 32, atk: 8, def: 19, spAtk: 12, spDef: 17, speed: 26 } });
        assert(/donorId/.test(api.breedCheckQuote(q2, fraco)), 'conta2: IV viria da comida -> recusa: ' + api.breedCheckQuote(q2, fraco));
        assert(/distribuição por stat/.test(api.breedCheckQuote(quoteOf(TRONCO, COMIDA, { growth: { hp: 1, atk: 1, def: 1, spAtk: 1, spDef: 1, speed: 1 } }), t)), 'growth diferente recusa');
        assert(/quality base/.test(api.breedCheckQuote(quoteOf(TRONCO, COMIDA, { extra: { delta: { baseQuality: 1.5 } } }), t)), 'baseQuality diferente recusa');
        assert(/Grátis/.test(api.breedCheckQuote(quoteOf(TRONCO, COMIDA, { extra: { free: false } }), t)), 'free=false recusa');
        assert(/feromônio/.test(api.breedCheckQuote(quoteOf(TRONCO, COMIDA, { extra: { pheromoneCost: 9 } }), t)), 'feromônio recusa');
        assert(/shiny/.test(api.breedCheckQuote(quoteOf(TRONCO, COMIDA, { extra: { shinyChild: true } }), t)), 'filho shiny recusa');
        const stones = api.breedStoneNeeds(quoteOf(TRONCO, COMIDA, { have: 8 }));
        assert(stones.length === 1 && stones[0].need === 40 && stones[0].have === 8 && stones[0].familia === 0, 'stones dobradas: ' + JSON.stringify(stones));
        const c = api.parseBreedCenter(centerOf([EGG]));
        assert(c.slots === 2 && c.usedSlots === 1 && c.eggs[0].killsRequired === 3000 && c.eggs[0].ready === false && c.unlocked, 'centro: ' + JSON.stringify(c));
    }

    // 3) na hunt: centro lido, comida no box -> cotação (parent1 = quem sobe, free=1) -> viagem pedida uma vez; carona
    {
        const cfg = { breedEnabled: true, breedLines: [{ id: TRONCO.id, gen: 0 }], breedFoodIvMax: 150, breedFamily: true, breedDouble: true };
        const fake = fakeApi({ box: { [TRONCO.id]: TRONCO, [COMIDA.id]: COMIDA } });
        const { api, state } = loadBreedModule(cfg, { api: fake.api, pokes: [LIDER, TRONCO, COMIDA], family: { pokes: [], items: [{ itemId: 40, quantity: 79, name: 'Earth Stone' }] } });
        await api.breedTick(true);
        const q = state.calls.find(c => /action=quote/.test(c.url));
        assert(q && q.url.includes(`parent1=${TRONCO.id}&parent2=${COMIDA.id}&free=1`), 'cotação com quem sobe no slot 1 e free=1: ' + (q && q.url));
        assert(state.trips.length === 1 && state.trips[0].key === 'breeding' && /Donphan Q 1\.466 IV 126 × comida Q 1\.345 IV 104/.test(state.trips[0].motivo), 'viagem pedida: ' + JSON.stringify(state.trips));
        assert(api.breedWanted() && api.breedPlanned[TRONCO.id] && api.breedPlanned[TRONCO.id].foodId === COMIDA.id && api.breedPlanned[TRONCO.id].origem === 'box', 'plano guardado: ' + JSON.stringify(api.breedPlanned));
        assert(state.sent.some(m => m.type === 'family-get'), 'leu a família');
        await api.breedTick(true);
        assert(state.trips.length === 1, 'não pede de novo com plano pendente');
        const lg = state.logs.find(l => l[0] === 'breeding-cotacao');
        assert(lg && lg[1].ok === true && lg[1].donorId === TRONCO.id, 'log da cotação: ' + JSON.stringify(lg));
        assert(/Linhagem 1: Donphan · geração 0 · Q 1\.466 · IV 126\/192 · viagem pedida/.test(api.breedStatus().join('\n')), 'status: ' + api.breedStatus().join(' | '));
    }

    // 4) cidade: stones faltando saem da família (quantidade = o que falta), cota de novo, POST breed certo, linhagem vira ovo, aviso
    {
        const cfg = { breedEnabled: true, breedLines: [{ id: TRONCO.id, gen: 0 }], breedFoodIvMax: 150, breedFamily: true, breedDouble: true };
        const fake = fakeApi({ box: { [TRONCO.id]: TRONCO, [COMIDA.id]: COMIDA }, have: 8 });
        const family = { pokes: [], items: [{ itemId: 40, quantity: 79, name: 'Earth Stone' }] };
        const { api, state } = loadBreedModule(cfg, {
            api: fake.api, pokes: [LIDER, TRONCO, COMIDA], family,
            freshPokes: () => [LIDER, TRONCO, COMIDA],
            familyAction: (payload) => { if (payload.action === 'item') { fake.st.have += payload.quantity; family.items[0].quantity -= payload.quantity; } return { ok: true }; },
        });
        await api.breedTick(true);
        assert(state.trips.length === 1, 'planejou com stones da família (8 + 79 >= 40)');
        const r = await api.breedCityWork();
        assert(r.ok && r.feitos === 1 && r.falhas === 0, 'cruzou: ' + JSON.stringify(r));
        assert(state.familyActions.length === 1 && state.familyActions[0].action === 'item' && state.familyActions[0].dir === 'withdraw' && state.familyActions[0].itemId === 40 && state.familyActions[0].quantity === 32, 'tirou só o que faltava da família: ' + JSON.stringify(state.familyActions));
        assert(fake.posts.length === 1 && JSON.stringify(fake.posts[0]) === JSON.stringify({ action: 'breed', parent1: TRONCO.id, parent2: COMIDA.id, free: true, double: true }), 'POST breed: ' + JSON.stringify(fake.posts[0]));
        const quotes = state.calls.filter(c => /action=quote/.test(c.url));
        assert(quotes.length === 3, 'cotação na hunt + 2 na cidade (antes e depois das stones): ' + quotes.length);
        const l = cfg.breedLines[0];
        assert(l.id === null && l.eggId === 'ovo-1' && l.gen === 0 && l.q0 === 1.466 && l.iv0 === 126 && l.lastQ === 1.466 && l.name === 'Donphan' && l.speciesId === 232 && l.eggs === 1, 'linhagem virou ovo: ' + JSON.stringify(l));
        assert(state.saves >= 1, 'cfg salvo');
        assert(api.breedKeepsPoke(COMIDA) && api.breedKeepsPoke({ id: 'n', speciesId: 232 }) && !api.breedKeepsPoke({ id: 'longe', speciesId: 232, quality: 1.2, ivTotal: 50 }), 'com o ovo chocando a referência é quem entrou no ovo (lastQ): comida e sem quality protegidos, Q longe vende');
        const h = state.hooks.find(x => x.meta.evento === 'breeding-cruzou');
        assert(h && /criou um ovo de \*\*Donphan\*\*/.test(h.content) && /geração 1: Q 1\.466 → 1\.471–1\.506 · IV 126 mantido · comida Q 1\.345 IV 104 · choca em 3000 abates/.test(h.desc) && /40x Earth Stone \(dobrado\)/.test(h.desc), 'aviso: ' + (h && h.content + ' | ' + h.desc));
        assert(!api.breedWanted() && Object.keys(api.breedPlanned).length === 0, 'plano consumido');
        assert(/Ovo: Donphan 0\/3000 abates · linhagem 1 \(geração 1\)/.test(api.breedStatus().join('\n')) && /ovo chocando/.test(api.breedStatus().join('\n')), 'status com ovo: ' + api.breedStatus().join(' | '));
        // comida da família: retira o Pokémon antes de cotar
        const cfg2 = { breedEnabled: true, breedLines: [{ id: TRONCO.id, gen: 0 }], breedFoodIvMax: 150, breedFamily: true, breedDouble: false };
        const fake2 = fakeApi({ box: { [TRONCO.id]: TRONCO, [COMIDA.id]: COMIDA }, have: 20 });
        const fam2 = { pokes: [COMIDA], items: [] };
        const box2 = [LIDER, TRONCO];
        const m2 = loadBreedModule(cfg2, {
            api: fake2.api, pokes: box2, family: fam2, freshPokes: () => box2,
            familyAction: (payload) => { if (payload.action === 'poke') { fam2.pokes = []; box2.push(COMIDA); } return { ok: true }; },
        });
        await m2.api.breedTick(true);
        assert(m2.state.trips.length === 1 && /\(família\)/.test(m2.state.trips[0].motivo) && !m2.state.calls.some(c => /action=quote/.test(c.url)), 'comida da família: viagem sem cotar antes: ' + JSON.stringify(m2.state.trips));
        const r2 = await m2.api.breedCityWork();
        assert(r2.ok && m2.state.familyActions[0].action === 'poke' && m2.state.familyActions[0].dir === 'withdraw' && m2.state.familyActions[0].capturedId === COMIDA.id, 'retirou a comida da família: ' + JSON.stringify(m2.state.familyActions));
        assert(fake2.posts[0].double === false && fake2.posts[0].parent1 === TRONCO.id, 'sem dobrar: ' + JSON.stringify(fake2.posts[0]));
    }

    // 5) cotação dizendo que o IV viria da comida (ordem invertida no servidor): NÃO cruza, para e avisa uma vez
    {
        const cfg = { breedEnabled: true, breedLines: [{ id: COMIDA.id, gen: 0 }], breedFoodIvMax: 0, breedFamily: false, breedDouble: true };
        const trunkFraco = P({ id: COMIDA.id }), outro = P({ id: 'forte', quality: 1.3, ivTotal: 90 });
        const fake = fakeApi({ box: { [COMIDA.id]: trunkFraco, forte: outro } });
        // o jogo (falso) diz que o doador é o outro: simula uma cotação errada
        fake.st.growth = GROWTH;
        const bad = (url, o) => { const r = fake.api(url, o); if (/action=quote/.test(url)) { r.ivPreview.donorId = 'forte'; } return r; };
        const { api, state } = loadBreedModule(cfg, { api: bad, pokes: [LIDER, trunkFraco, outro] });
        await api.breedTick(true);
        assert(state.trips.length === 0 && api.breedWait && /donorId/.test(api.breedWait.motivo), 'não cruza: ' + JSON.stringify(api.breedWait));
        assert(state.hooks.length === 1 && /breeding parado/.test(state.hooks[0].content) && state.hooks[0].meta.evento === 'breeding-parado', 'avisou 1x: ' + JSON.stringify(state.hooks.map(h => h.content)));
        await api.breedTick(true);
        assert(state.calls.filter(c => /quote/.test(c.url)).length === 1 && state.hooks.length === 1, 'parado: não insiste antes do retry');
    }

    // 6) sem comida: parado, aviso 1x, tenta de novo depois de 30 min; comida chegando (frame novo) + retry = viagem
    {
        const cfg = { breedEnabled: true, breedLines: [{ id: TRONCO.id, gen: 0 }], breedFoodIvMax: 150, breedFamily: false, breedDouble: true };
        const fake = fakeApi({ box: { [TRONCO.id]: TRONCO, [COMIDA.id]: COMIDA } });
        const { api, state, clock } = loadBreedModule(cfg, { api: fake.api, pokes: [LIDER, TRONCO] });
        await api.breedTick(true);
        assert(state.trips.length === 0 && /sem comida que sirva no box/.test(api.breedWait.motivo) && state.hooks.length === 1, 'parado sem comida: ' + JSON.stringify(api.breedWait));
        state.pokes.push(COMIDA);
        await api.breedTick(true);
        assert(state.trips.length === 0, 'antes do retry não replaneja');
        clock.now += api.BREED_RETRY_MS + 1000;
        await api.breedTick(true);
        assert(state.trips.length === 1 && api.breedWait === null, 'depois de 30 min planeja: ' + JSON.stringify(state.trips));
        // sem gold
        const semGold = fakeApi({ box: { [TRONCO.id]: TRONCO, [COMIDA.id]: COMIDA }, gold: 1000 });
        const g = loadBreedModule(cfg, { api: semGold.api, pokes: [LIDER, TRONCO, COMIDA] });
        await g.api.breedTick(true);
        assert(g.state.trips.length === 0 && /gold 1000 < taxa 2000000/.test(g.api.breedWait.motivo), 'sem gold: ' + JSON.stringify(g.api.breedWait));
        // incubadora cheia
        const cheia = fakeApi({ box: { [TRONCO.id]: TRONCO, [COMIDA.id]: COMIDA }, eggs: [EGG, Object.assign({}, EGG, { id: 'e2' })] });
        const f = loadBreedModule(cfg, { api: cheia.api, pokes: [LIDER, TRONCO, COMIDA] });
        await f.api.breedTick(true);
        assert(f.state.trips.length === 0 && /incubadora cheia/.test(f.api.breedWait.motivo), 'cheia: ' + JSON.stringify(f.api.breedWait));
    }

    // 7) ovo pronto: POST hatch; resposta real (09/10/2026 12:38Z, conta3) traz `child{ quality, ivTotal, delta, growth, bqs }` SEM id
    //    -> pokes-get; o Donphan novo com a quality e o IV do `child` vira a nova geração; aviso
    {
        const cfg = { breedEnabled: true, breedLines: [{ eggId: EGG.id, gen: 0, name: 'Donphan', speciesId: 232, q0: 1.466, iv0: 126, lastQ: 1.466, lastIv: 126 }], breedFoodIvMax: 150, breedFamily: false, breedDouble: true };
        const filho = { id: 'filho1', speciesId: 232, name: 'Donphan', level: 1, team: false, quality: 1.476, ivTotal: 126 };
        const HATCH = { ok: true, child: { speciesId: 232, shiny: false, quality: 1.476, delta: 0.01, growth: { hp: 4, atk: 26, def: 32, spAtk: 25, spDef: 9, speed: 30 }, ivTotal: 126, bqs: 49 } };
        const fake = fakeApi({ eggs: [Object.assign({}, EGG, { killsDone: 3000, ready: true })], box: { filho1: filho }, hatch: HATCH });
        const { api, state } = loadBreedModule(cfg, { api: fake.api, pokes: [LIDER], freshPokes: () => [LIDER, filho] });
        await api.breedTick(true);
        assert(fake.posts.length === 1 && fake.posts[0].action === 'hatch' && fake.posts[0].eggId === EGG.id, 'POST hatch: ' + JSON.stringify(fake.posts));
        const l = cfg.breedLines[0];
        assert(l.id === 'filho1' && l.eggId === null && l.gen === 1 && l.lastQ === 1.476 && l.lastIv === 126 && !l.pendingChild, 'filho virou quem sobe: ' + JSON.stringify(l));
        const h = state.hooks.find(x => x.meta.evento === 'breeding-chocou');
        assert(h && /chocou \*\*Donphan\*\* — Q 1\.476, IV 126/.test(h.content) && /geração 1/.test(h.desc) && /Δ \+0\.010/.test(h.desc) && /começou em Q 1\.466/.test(h.desc), 'aviso do chocar: ' + (h && h.content + ' | ' + h.desc));
        const lg = state.logs.find(x => x[0] === 'breeding-choca');
        assert(lg && lg[1].ok === true && Array.isArray(lg[1].campos), 'log do hatch guarda os campos da resposta');
        assert(state.trips.length === 0, 'sem comida para a nova geração: nada planejado ainda (parado)');
        assert(/sem comida/.test(api.breedWait.motivo), 'parado por comida: ' + api.breedWait.motivo);
        // filho ambíguo (2 novos com o mesmo IV): fica pendente e o aviso pede escolha no painel
        const cfg2 = { breedEnabled: true, breedLines: [{ eggId: EGG.id, gen: 0, name: 'Donphan', speciesId: 232, lastQ: 1.466, lastIv: 126 }], breedFoodIvMax: 150, breedFamily: false, breedDouble: true };
        const fake2 = fakeApi({ eggs: [Object.assign({}, EGG, { ready: true })] });
        const dois = [LIDER, Object.assign({}, filho, { id: 'f1' }), Object.assign({}, filho, { id: 'f2' })];
        const m2 = loadBreedModule(cfg2, { api: fake2.api, pokes: [LIDER], freshPokes: () => dois });
        await m2.api.breedTick(true);
        assert(cfg2.breedLines[0].id == null && cfg2.breedLines[0].pendingChild && cfg2.breedLines[0].eggId === null, 'ambíguo fica pendente: ' + JSON.stringify(cfg2.breedLines[0]));
        assert(/Filho não identificado/.test(m2.state.hooks[0].desc) && /filho não identificado/.test(m2.api.breedStatus().join('\n')), 'avisa para escolher no painel');
        // 2 novos com o mesmo IV mas quality diferente: a quality do `child` do hatch desempata; o aviso mostra Q/IV mesmo sem achar no box
        const cfg4 = { breedEnabled: true, breedLines: [{ eggId: EGG.id, gen: 0, name: 'Donphan', speciesId: 232, lastQ: 1.466, lastIv: 126 }], breedFoodIvMax: 150, breedFamily: false, breedDouble: true };
        const fake4 = fakeApi({ eggs: [Object.assign({}, EGG, { ready: true })], hatch: HATCH });
        const m4 = loadBreedModule(cfg4, { api: fake4.api, pokes: [LIDER], freshPokes: () => [LIDER, Object.assign({}, filho, { id: 'f1' }), Object.assign({}, filho, { id: 'f2', quality: 1.5 })] });
        await m4.api.breedTick(true);
        assert(cfg4.breedLines[0].id === 'f1' && cfg4.breedLines[0].gen === 1, 'quality do child desempata: ' + JSON.stringify(cfg4.breedLines[0]));
        // lista muda (jogo não respondeu ao pokes-get): a dica quality/IV fica em pendingChild e o frame seguinte acha o filho
        const cfg5 = { breedEnabled: true, breedLines: [{ eggId: EGG.id, gen: 0, name: 'Donphan', speciesId: 232, lastQ: 1.466, lastIv: 126 }], breedFoodIvMax: 150, breedFamily: false, breedDouble: true };
        const fake5 = fakeApi({ eggs: [Object.assign({}, EGG, { ready: true })], hatch: HATCH });
        const m5 = loadBreedModule(cfg5, { api: fake5.api, pokes: [LIDER] });
        await m5.api.breedTick(true);
        const p5 = cfg5.breedLines[0];
        assert(p5.id == null && p5.pendingChild && p5.pendingChild.quality === 1.476 && p5.pendingChild.ivTotal === 126, 'dica do hatch guardada: ' + JSON.stringify(p5));
        assert(/Filho: Q 1\.476 · IV 126\/192 \(Δ \+0\.010\)/.test(m5.state.hooks[0].desc) && /não identificado/.test(m5.state.hooks[0].desc), 'aviso mostra o filho do hatch mesmo sem achar no box: ' + m5.state.hooks[0].desc);
        m5.api.breedOnPokes([LIDER, Object.assign({}, filho, { id: 'f1' }), Object.assign({}, filho, { id: 'f2', quality: 1.5 })]);
        assert(p5.id === 'f1' && p5.gen === 1 && !p5.pendingChild, 'frame seguinte acha o filho pela dica: ' + JSON.stringify(p5));
        // hatch falhou (ex.: só na cidade): pede viagem uma vez
        const fake3 = fakeApi({ eggs: [Object.assign({}, EGG, { ready: true })], hatchError: 'Only in town' });
        const m3 = loadBreedModule({ breedEnabled: true, breedLines: [{ eggId: EGG.id, gen: 0, name: 'Donphan', speciesId: 232 }], breedFamily: false }, { api: fake3.api, pokes: [LIDER] });
        await m3.api.breedTick(true); await m3.api.breedTick(true);
        assert(m3.state.trips.length === 1 && /chocar Donphan na cidade/.test(m3.state.trips[0].motivo) && cfg.breedLines[0].id === 'filho1', 'hatch com erro pede viagem 1x: ' + JSON.stringify(m3.state.trips));
    }

    // 8) ovo que sumiu do centro (chocado na mão): a linhagem procura o filho pelo IV; desligado nada roda
    {
        const cfg = { breedEnabled: true, breedLines: [{ eggId: 'sumiu', gen: 1, name: 'Donphan', speciesId: 232, lastQ: 1.476, lastIv: 126 }], breedFoodIvMax: 150, breedFamily: false, breedDouble: true };
        const neto = { id: 'neto', speciesId: 232, name: 'Donphan', level: 1, team: false, quality: 1.49, ivTotal: 127 };
        const fake = fakeApi({ eggs: [] });
        const { api, state } = loadBreedModule(cfg, { api: fake.api, pokes: [LIDER, neto] });
        await api.breedTick(true);
        assert(cfg.breedLines[0].id === 'neto' && cfg.breedLines[0].gen === 2 && state.logs.some(l => l[0] === 'breeding-ovo-sumiu'), 'chocado na mão: achou o filho (IV +1 do dobrar): ' + JSON.stringify(cfg.breedLines[0]));
        // v3.36.2: cruzou NA MÃO — linhagem com filho por identificar (lista nunca veio) e um ovo novo da espécie no centro = o ovo é dela
        {
            const cfgM = { breedEnabled: true, breedLines: [{ id: null, gen: 11, name: 'Rhyhorn', speciesId: 111, lastQ: 1.493, lastIv: 173, eggId: null, pendingChild: { at: 1, quality: 1.533, ivTotal: 173 }, eggs: 12 }, null], breedFoodIvMax: 150, breedFamily: false, breedDouble: true };
            const ovoR = Object.assign({}, EGG, { id: 'ovo-mao', speciesId: 111, speciesName: 'Rhyhorn' });
            const fm = fakeApi({ eggs: [ovoR] });
            const m = loadBreedModule(cfgM, { api: fm.api, pokes: [] });
            await m.api.breedTick(true);
            const l = cfgM.breedLines[0];
            assert(l.eggId === 'ovo-mao' && !l.pendingChild && l.id === null && l.gen === 12 && l.lastQ === 1.533 && l.lastIv === 173 && l.eggs === 13, 'ovo feito na mão adotado pela linhagem (filho pendente entrou no ovo): ' + JSON.stringify(l));
            assert(m.state.logs.some(x => x[0] === 'breeding-ovo-adotado' && x[1].origem === 'filho por identificar'), 'log breeding-ovo-adotado');
            assert(/Ovo: Rhyhorn 0\/3000 abates · linhagem 1 \(geração 13\)/.test(m.api.breedStatus().join('\n')), 'status mostra o ovo adotado: ' + m.api.breedStatus().join(' | '));
            // ovo de OUTRA espécie não é adotado; dois ovos livres da espécie também não (ambíguo)
            const cfgO = { breedEnabled: true, breedLines: [{ id: null, gen: 1, name: 'Rhyhorn', speciesId: 111, pendingChild: { at: 1 } }, null], breedFamily: false };
            const mo = loadBreedModule(cfgO, { api: fakeApi({ eggs: [EGG] }).api, pokes: [] });
            await mo.api.breedTick(true);
            assert(!cfgO.breedLines[0].eggId && cfgO.breedLines[0].pendingChild, 'ovo de Donphan não vai para a linhagem de Rhyhorn');
            const cfg2 = { breedEnabled: true, breedLines: [{ id: null, gen: 1, name: 'Rhyhorn', speciesId: 111, pendingChild: { at: 1 } }, null], breedFamily: false };
            const m2 = loadBreedModule(cfg2, { api: fakeApi({ eggs: [ovoR, Object.assign({}, ovoR, { id: 'ovo-mao-2' })] }).api, pokes: [] });
            await m2.api.breedTick(true);
            assert(!cfg2.breedLines[0].eggId && cfg2.breedLines[0].pendingChild, 'dois ovos livres = ambíguo, segue pendente');
            // quem sobe sumiu de uma lista LIDA (cruzado na mão) e há um ovo livre da espécie: também adota, sem mexer na geração
            const cfgS = { breedEnabled: true, breedLines: [{ id: 'sumido', gen: 3, name: 'Rhyhorn', speciesId: 111, lastQ: 1.4, lastIv: 100 }, null], breedFamily: false };
            const ms = loadBreedModule(cfgS, { api: fakeApi({ eggs: [ovoR] }).api, pokes: [LIDER] });
            await ms.api.breedTick(true);
            assert(cfgS.breedLines[0].eggId === 'ovo-mao' && cfgS.breedLines[0].id === null && cfgS.breedLines[0].gen === 3, 'quem sobe sumiu + ovo livre = adota: ' + JSON.stringify(cfgS.breedLines[0]));
        }
        // v3.29.4: prévia da comida com quem sobe dentro do ovo (compara com lastQ/lastIv) e com quem sobe no box
        const cfgP = { breedEnabled: true, breedLines: [{ eggId: 'ovo1', gen: 1, name: 'Donphan', speciesId: 232, lastQ: 1.466, lastIv: 126 }, null], breedFoodIvMax: 150, breedFamily: true, breedDouble: true };
        const fp = loadBreedModule(cfgP, { api: fake.api, pokes: [LIDER, COMIDA], family: { pokes: [{ id: 'fam1', speciesId: 232, name: 'Donphan', level: 3, quality: 1.5, ivTotal: 90 }], items: [] } });
        const previa = fp.api.breedFoodStatus().map(x => x.text).join('\n');
        assert(/Linhagem 1 \(Donphan Q 1\.466 IV 126 · ovo chocando, prévia contra Q 1\.466 IV 126/.test(previa) && /1 comida serve de 2 da espécie \(1 no box, 1 na família\)/.test(previa), 'prévia com ovo: ' + previa);
        assert(/✔ Donphan Q 1\.345 IV 104 lv\d+ · box/.test(previa) && /✖ Donphan Q 1\.500 IV 90 lv3 · família — Q 1\.500 não é menor/.test(previa), 'prévia lista box e família com motivo: ' + previa);
        // v3.90.6: linhagem "cria comida" com o ovo chocando segue aceitando comida de IV maior
        const fpc = loadBreedModule({ breedEnabled: true, breedLines: [{ eggId: 'ovo1', gen: 1, name: 'Donphan', speciesId: 232, lastQ: 1.466, lastIv: 80, foodLine: true }, null], breedFoodIvMax: 150, breedFamily: false }, { api: fake.api, pokes: [LIDER, COMIDA] });
        const previaC = fpc.api.breedFoodStatus().map(x => x.text).join('\n');
        assert(/✔ Donphan Q 1\.345 IV 104/.test(previaC), 'cria comida com ovo aceita IV maior: ' + previaC);
        const fpn = loadBreedModule({ breedEnabled: true, breedLines: [{ eggId: 'ovo1', gen: 1, name: 'Donphan', speciesId: 232, lastQ: 1.466, lastIv: 80 }, null], breedFoodIvMax: 150, breedFamily: false }, { api: fake.api, pokes: [LIDER, COMIDA] });
        assert(/✖ Donphan Q 1\.345 IV 104 .*IV 104 não é menor/.test(fpn.api.breedFoodStatus().map(x => x.text).join('\n')), 'linhagem normal com ovo segue exigindo IV menor');
        const semDados = loadBreedModule({ breedEnabled: true, breedLines: [{ eggId: 'ovo1', gen: 0, name: 'Donphan', speciesId: 232 }] }, { api: fake.api, pokes: [LIDER] });
        assert(/Linhagem 1: ovo chocando$/.test(semDados.api.breedFoodStatus()[0].text), 'sem lastQ/lastIv só diz o estado: ' + semDados.api.breedFoodStatus()[0].text);
        const off = loadBreedModule({ breedEnabled: false, breedLines: [{ id: TRONCO.id }] }, { api: fake.api, pokes: [LIDER, TRONCO, COMIDA] });
        await off.api.breedTick(true);
        assert(off.state.calls.length === 0 && off.api.breedWanted() === false, 'desligado não chama nada');
    }

    // 12) v3.37.1: "sem resposta do jogo" na retirada da família é falha transitória: tenta de novo em 3 min, não em 30
    {
        const cfg = { breedEnabled: true, breedLines: [{ id: TRONCO.id, gen: 0 }], breedFoodIvMax: 150, breedFamily: true, breedDouble: false };
        const fake = fakeApi({ box: { [TRONCO.id]: TRONCO, [COMIDA.id]: COMIDA }, have: 20 });
        const fam = { pokes: [COMIDA], items: [] };
        const box = [LIDER, TRONCO];
        let mudo = true;
        const { api, state, clock } = loadBreedModule(cfg, {
            api: fake.api, pokes: box, family: fam, freshPokes: () => box,
            familyAction: (payload) => { if (mudo) return { ok: false, motivo: 'sem resposta do jogo' }; if (payload.action === 'poke') { fam.pokes = []; box.push(COMIDA); } return { ok: true }; },
        });
        await api.breedTick(true);
        assert(state.trips.length === 1, 'viagem pedida: ' + JSON.stringify(state.trips));
        const r = await api.breedCityWork();
        assert(!r.ok && /sem resposta do jogo/.test(r.motivo) && api.breedWait, 'jogo mudo: falhou: ' + JSON.stringify(r));
        const retryEm = api.breedWait.at + api.BREED_RETRY_MS - clock.now;
        assert(retryEm > 0 && retryEm <= 3 * 60 * 1000, 'retry em 3 min, não em 30: ' + retryEm);
        await api.breedTick(true);
        assert(state.trips.length === 1, 'não insiste antes do retry');
        clock.now += 3 * 60 * 1000 + 1000;
        mudo = false;
        await api.breedTick(true);
        assert(state.trips.length === 2, 'depois de 3 min pede a viagem de novo: ' + state.trips.length);
        const r2 = await api.breedCityWork();
        assert(r2.ok && fake.posts.length === 1, 'cruzou na 2ª tentativa: ' + JSON.stringify(r2));
    }

    // 13) v3.47.0: teto de protegidos por linhagem — só os N melhores da espécie ficam fora da venda (comida que serve hoje primeiro,
    //     maior quality primeiro, depois quem é tão bom quanto quem sobe); o resto vende pelas regras normais; a fila de capturas sem
    //     frame conta; desconhecido só é protegido com vaga sobrando; 0 = sem teto (como antes)
    {
        const cfg = { breedEnabled: true, breedLines: [{ id: TRONCO.id, gen: 0 }], breedFoodIvMax: 150, breedFamily: false, breedDouble: false, breedKeepMax: 3 };
        const f1 = P({ id: 'f1', quality: 1.40, ivTotal: 100 }), f2 = P({ id: 'f2', quality: 1.35, ivTotal: 90 }), f3 = P({ id: 'f3', quality: 1.33, ivTotal: 80 });
        const g1 = P({ id: 'g1', quality: 1.5, ivTotal: 50 }), g2 = P({ id: 'g2', quality: 1.466, ivTotal: 130 }), longe = P({ id: 'longe', quality: 1.2, ivTotal: 50 });
        const fila1 = { id: 'fila1', speciesId: 232, name: 'Donphan', quality: 1.45, ivTotal: 110, level: 1 };   // capturado sem frame `pokes`
        const pokes = [LIDER, TRONCO, f1, f2, f3, g1, g2, longe];
        const { api } = loadBreedModule(cfg, { pokes, queue: [fila1] });
        // ranking: comida que serve (fila1 1.45, f1 1.40, f2 1.35, f3 1.33) > g1 1.5 > g2 1.466; teto 3 = fila1, f1, f2
        assert(api.breedKeepsPoke(TRONCO), 'quem sobe sempre');
        assert(api.breedKeepsPoke(f1) && api.breedKeepsPoke(f2) && api.breedKeepsPoke(fila1), 'as 3 melhores comidas ficam (a da fila conta)');
        assert(!api.breedKeepsPoke(f3) && !api.breedKeepsPoke(g1) && !api.breedKeepsPoke(g2), 'f3, g1 e g2 passam do teto: venda normal');
        assert(!api.breedKeepsPoke(longe), 'Q longe demais segue sem proteção');
        assert(!api.breedKeepsPoke({ id: 'novo', speciesId: 232, quality: 1.45, ivTotal: 100 }), 'desconhecido com o teto cheio não é protegido');
        const st = api.breedFoodStatus().map(x => x.text).join('\n');
        assert(/fora da venda: 3 de 6 da espécie na faixa \(teto 3\)/.test(st), 'status mostra protegidos/elegíveis: ' + st);
        cfg.breedKeepMax = 10;
        assert(api.breedKeepsPoke(f3) && api.breedKeepsPoke(g1) && api.breedKeepsPoke(g2) && api.breedKeepsPoke({ id: 'novo', speciesId: 232, quality: 1.45, ivTotal: 100 }) && !api.breedKeepsPoke(longe), 'teto folgado protege todos na faixa e o desconhecido');
        cfg.breedKeepMax = 0;
        assert(api.breedKeepsPoke(g2) && api.breedKeepsPoke({ id: 'novo', speciesId: 232, quality: 1.45, ivTotal: 100 }) && !api.breedKeepsPoke(longe), 'teto 0 = sem teto');
        assert(!api.breedFoodStatus().some(x => /fora da venda/.test(x.text)), 'sem teto a linha de protegidos some');
        // venda tirou f1 do box (lista nova) e a fila esvaziou: o ranking refaz sem f1
        cfg.breedKeepMax = 2;
        const semF1 = pokes.filter(p => p.id !== 'f1');
        const { api: api2 } = loadBreedModule(cfg, { pokes: semF1, queue: [] });
        assert(api2.breedKeepsPoke(f2) && api2.breedKeepsPoke(f3) && !api2.breedKeepsPoke(g1), 'sem f1 e sem fila: f2 e f3 ficam, g1 vende');
    }

    // 14) v3.48.0: criar comida — quem sobe em Q 1,96 não tem captura que sirva (faixa 1,81–1,96): o melhor da espécie abaixo da faixa vira
    //     comida em criação, cruza com uma comida própria, choca, e o filho (já na faixa) é comido por quem sobe; a sub-linhagem termina
    {
        const ALTO = P({ id: 'alto', quality: 1.96, ivTotal: 150 });
        const F = P({ id: 'f175', quality: 1.75, ivTotal: 126 });          // melhor abaixo da faixa → vira comida (IV 126 = GROWTH da cotação falsa)
        const F2 = P({ id: 'f170', quality: 1.70, ivTotal: 120 });         // também pode, mas Q menor
        const IVALTO = P({ id: 'iv160', quality: 1.78, ivTotal: 160 });    // IV ≥ quem sobe: cruzar não baixa IV
        const FF = P({ id: 'ff160', quality: 1.60, ivTotal: 80 });         // comida própria de F (1,60 ≥ 1,75 − 0,15; IV 80 < 126); sem comida própria dela
        const LIXO = P({ id: 'lixo', quality: 1.30, ivTotal: 50 });
        const box = [LIDER, ALTO, F, F2, IVALTO, FF, LIXO];
        const fake = fakeApi({ box: Object.fromEntries(box.map(p => [p.id, p])), have: 40 });
        // desligado: só o motivo "sem comida", nada de criação
        const off = loadBreedModule({ breedEnabled: true, breedLines: [{ id: 'alto', gen: 0 }], breedFoodIvMax: 150, breedFamily: false, breedDouble: false, breedFoodBreed: false }, { api: fake.api, pokes: box });
        await off.api.breedTick(true);
        assert(off.state.trips.length === 0 && off.api.breedWait && /sem comida que sirva/.test(off.api.breedWait.motivo) && !/comida em criação/.test(off.api.breedWait.motivo) && !off.cfg.breedLines[0].food, 'desligado: parado sem comida, não cria: ' + JSON.stringify(off.api.breedWait));
        // ligado
        const cfg = { breedEnabled: true, breedLines: [{ id: 'alto', gen: 0 }], breedFoodIvMax: 150, breedFamily: false, breedDouble: false, breedFoodBreed: true };
        let boxNow = box.slice();
        const { api, state, clock } = loadBreedModule(cfg, { api: fake.api, pokes: box, freshPokes: () => boxNow });
        const t = api.breedTrunk(cfg.breedLines[0]);
        assert(api.breedFoodPick(t) === null, 'ninguém serve de comida para Q 1,96');
        const cands = Object.fromEntries(api.breedFoodTrunkList(t).map(f => [f.id, f.motivo]));
        assert(cands.f175 === null && cands.f170 === null && /não ficaria abaixo de 150/.test(cands.iv160) && /sem comida própria/.test(cands.ff160) && /sem comida própria/.test(cands.lixo), 'quem pode virar comida: ' + JSON.stringify(cands));
        const pick = api.breedFoodTrunkPick(t);
        assert(pick.id === 'f175' && pick.geracoes === 6 && pick.propria.id === 'ff160', 'escolhe o de maior quality abaixo da faixa, ~6 gerações até 1,81, comida própria ff160: ' + JSON.stringify(pick));
        // v3.90.2: a comida da comida em criação pode ter IV MAIOR (o filho herda o IV de quem tem maior quality); o teto segue valendo
        {
            const HI = P({ id: 'hi140', quality: 1.65, ivTotal: 140 }), TETO = P({ id: 'hi150', quality: 1.66, ivTotal: 150 });
            const boxHi = [LIDER, ALTO, F, HI, TETO];
            const mh = loadBreedModule({ breedEnabled: true, breedLines: [{ id: 'alto', gen: 0, food: { id: 'f175', name: 'Donphan', speciesId: 232, gen: 0 } }], breedFoodIvMax: 150, breedFamily: false, breedDouble: false, breedFoodBreed: true }, { api: fake.api, pokes: boxHi });
            const ft = mh.api.breedTrunk(mh.cfg.breedLines[0].food);
            assert(mh.api.breedFoodReason(HI, ft) === null, 'comida em criação aceita comida de IV maior: ' + mh.api.breedFoodReason(HI, ft));
            assert(/poupado/.test(mh.api.breedFoodReason(TETO, ft)), 'teto do IV segue valendo: ' + mh.api.breedFoodReason(TETO, ft));
            const fNormal = Object.assign({}, ft, { id: 'outro' });
            mh.cfg.breedLines[0].food = null;
            assert(/não é menor que 126/.test(mh.api.breedFoodReason(HI, fNormal)), 'quem sobe normal continua exigindo IV menor: ' + mh.api.breedFoodReason(HI, fNormal));
            // v3.90.4: linhagem marcada "cria comida" (quem sobe é a comida de IV baixo) aceita comida de IV maior
            const ml = loadBreedModule({ breedEnabled: true, breedLines: [{ id: 'f175', gen: 0, foodLine: true }], breedFoodIvMax: 150, breedFamily: false, breedDouble: false }, { api: fake.api, pokes: boxHi });
            const lt = ml.api.breedTrunk(ml.cfg.breedLines[0]);
            assert(ml.api.breedFoodReason(HI, lt) === null && ml.api.breedFoodPick(lt)?.id === 'hi140', 'linhagem de comida aceita IV maior: ' + ml.api.breedFoodReason(HI, lt));
            // v3.90.5: duas linhagens "cria comida" da mesma espécie não pegam a mesma comida
            {
                const A = P({ id: 'ca', quality: 1.80, ivTotal: 126 }), B = P({ id: 'cb', quality: 1.79, ivTotal: 126 });
                const K1 = P({ id: 'k1', quality: 1.70, ivTotal: 130 }), K2 = P({ id: 'k2', quality: 1.71, ivTotal: 140 });
                const bx = [LIDER, A, B, K1, K2];
                const fk = fakeApi({ box: Object.fromEntries(bx.map(p => [p.id, p])), have: 40 });
                const m2 = loadBreedModule({ breedEnabled: true, breedLines: [{ id: 'ca', gen: 0, foodLine: true }, { id: 'cb', gen: 0, foodLine: true }], breedFoodIvMax: 150, breedFamily: false, breedDouble: false, breedMaxQ: 1.88 }, { api: fk.api, pokes: bx });
                await m2.api.breedTick(true);
                const pl = m2.api.breedPlanned;
                assert(pl.ca && pl.cb && pl.ca.foodId !== pl.cb.foodId && ['k1', 'k2'].includes(pl.ca.foodId) && ['k1', 'k2'].includes(pl.cb.foodId), 'duas linhagens de comida, comidas diferentes: ' + JSON.stringify(pl) + ' ' + JSON.stringify(m2.api.breedWait) + JSON.stringify(m2.state.logs.slice(-4)));
            }
            ml.cfg.breedLines[0].foodLine = false;
            assert(/não é menor que 126/.test(ml.api.breedFoodReason(HI, lt)), 'sem a marcação volta a exigir IV menor');
        }
        const IV149 = P({ id: 'iv149', quality: 1.7, ivTotal: 149 });
        const dobrar = loadBreedModule(Object.assign({}, cfg, { breedDouble: true }), { api: fake.api, pokes: box });
        assert(api.breedFoodTrunkReason(IV149, t) === null && /IV 149 não ficaria abaixo de 150 \(dobrar pode dar \+1\)/.test(dobrar.api.breedFoodTrunkReason(IV149, t)), 'dobrar: margem de 1 no IV de quem vira comida: ' + dobrar.api.breedFoodTrunkReason(IV149, t));
        await api.breedTick(true);
        assert(cfg.breedLines[0].food && cfg.breedLines[0].food.id === 'f175' && cfg.breedLines[0].food.gen === 0 && cfg.breedLines[0].food.speciesId === 232 && cfg.breedLines[0].food.q0 === 1.75, 'comida em criação escolhida e salva no cfg: ' + JSON.stringify(cfg.breedLines[0].food));
        assert(api.breedPlanned.f175 && api.breedPlanned.f175.foodId === 'ff160' && !api.breedPlanned.alto, 'plano é da comida (F × comida própria), não de quem sobe: ' + JSON.stringify(api.breedPlanned));
        assert(state.trips.length === 1 && /comida para Donphan: Donphan Q 1\.750 IV 126 × Q 1\.600 IV 80/.test(state.trips[0].motivo), 'viagem pedida para criar comida: ' + JSON.stringify(state.trips));
        assert(state.logs.some(([k, d]) => k === 'breeding-comida' && d.fase === 'escolhida' && d.id === 'f175' && d.geracoes === 6), 'log breeding-comida escolhida');
        assert(api.breedWait === null, 'planejou: não fica parado');
        assert(/comida em criação, ainda não serve: Q 1\.750 longe demais/.test(api.breedFoodReason(F, t)), 'na lista de quem sobe, a comida em criação diz que ainda não serve: ' + api.breedFoodReason(F, t));
        assert(/Comida em criação/.test(api.breedStatus().join('\n')) && /falta 0\.060 de Q/.test(api.breedStatus().join('\n')), 'status mostra a comida em criação e o que falta: ' + api.breedStatus().join(' | '));
        assert(api.breedFoodStatus().some(x => /🍖 comida em criação: Donphan · geração 0 · Q 1\.750 IV 126/.test(x.text)), 'prévia mostra a comida em criação: ' + api.breedFoodStatus().map(x => x.text).join(' | '));
        // proteção: quem sobe, quem vira comida e a faixa dele (comida própria) ficam fora da venda; o lixo não
        assert(api.breedKeepsPoke(ALTO) && api.breedKeepsPoke(F) && api.breedKeepsPoke(FF) && !api.breedKeepsPoke(LIXO), 'protege quem sobe, a comida em criação e a comida dela; o lixo vende');
        // na cidade: POST breed parent1 = quem vira comida, parent2 = comida própria; o ovo é da sub-linhagem; quem sobe continua no box
        const r = await api.breedCityWork();
        assert(r.ok && fake.posts.length === 1 && fake.posts[0].parent1 === 'f175' && fake.posts[0].parent2 === 'ff160', 'cruzou quem vira comida com a comida própria: ' + JSON.stringify(fake.posts) + ' ' + JSON.stringify(r));
        assert(cfg.breedLines[0].id === 'alto' && cfg.breedLines[0].food.eggId === 'ovo-1' && cfg.breedLines[0].food.id === null && cfg.breedLines[0].food.lastQ === 1.75, 'ovo da comida em criação; quem sobe segue no box: ' + JSON.stringify(cfg.breedLines[0]));
        assert(/🍖 comida para \*\*Donphan\*\*/.test(state.hooks[state.hooks.length - 1].desc), 'aviso diz que o ovo é comida: ' + state.hooks[state.hooks.length - 1].desc);
        assert(/comida da linhagem 1 \(geração 1\)/.test(api.breedStatus().join('\n')), 'status do ovo diz de quem é: ' + api.breedStatus().join(' | '));
        // enquanto a comida choca, quem sobe fica parado com o motivo certo (e sem pedir viagem)
        clock.now += 3 * 60 * 1000;
        await api.breedTick(true);
        assert(state.trips.length === 1 && api.breedWait && /comida em criação: ovo chocando/.test(api.breedWait.motivo), 'esperando a comida chocar: ' + JSON.stringify(api.breedWait));
        // o ovo choca: filho Q 1,82 IV 126 (já na faixa de quem sobe) aparece no box e vira a comida em criação (geração 1)
        const FILHO = P({ id: 'filho1', quality: 1.82, ivTotal: 126, xp: 0 });
        fake.st.eggs[0].ready = true; fake.st.eggs[0].killsDone = 3000;
        fake.st.hatch = { ok: true, child: { speciesId: 232, shiny: false, quality: 1.82, delta: 0.07, growth: GROWTH, ivTotal: 126, bqs: 48 } };
        boxNow = [LIDER, ALTO, F2, IVALTO, LIXO, FILHO];   // os pais foram consumidos
        fake.st.box.filho1 = FILHO; fake.st.growth = { hp: 30, atk: 30, def: 30, spAtk: 30, spDef: 15, speed: 15 };   // soma 150 = IV de quem sobe
        clock.now += 31 * 60 * 1000;   // passa o retry do "parado"
        await api.breedTick(true);
        const chocou = state.hooks.find(h => /chocou/.test(h.content));
        assert(chocou && /\(comida em criação\)/.test(chocou.content) && /Comida em criação da linhagem 1 \(Donphan\): geração 1/.test(chocou.desc) && /✔ Já serve de comida para Donphan Q 1\.960/.test(chocou.desc), 'aviso do choco diz que é comida e que já serve: ' + JSON.stringify(chocou));
        assert(cfg.breedLines[0].food.id === 'filho1' && cfg.breedLines[0].food.gen === 1 && !cfg.breedLines[0].food.eggId, 'filho identificado vira a comida em criação (geração 1): ' + JSON.stringify(cfg.breedLines[0].food));
        assert(api.breedFoodReason(FILHO, t) === null && api.breedPlanned.alto && api.breedPlanned.alto.foodId === 'filho1' && state.trips.length === 2, 'quem sobe come o filho da comida em criação: ' + JSON.stringify(api.breedPlanned) + ' ' + api.breedFoodReason(FILHO, t));
        assert(/✔ já serve para quem sobe/.test(api.breedStatus().join('\n')), 'status: comida em criação já serve: ' + api.breedStatus().join(' | '));
        const r2 = await api.breedCityWork();
        assert(r2.ok && fake.posts.length === 3 && fake.posts[2].parent1 === 'alto' && fake.posts[2].parent2 === 'filho1', 'quem sobe cruzou com o filho (POSTs: breed, hatch, breed): ' + JSON.stringify(fake.posts) + ' ' + JSON.stringify(r2));
        assert(cfg.breedLines[0].eggId === 'ovo-3' && cfg.breedLines[0].id === null && cfg.breedLines[0].food == null, 'sub-linhagem de comida terminou (consumida): ' + JSON.stringify(cfg.breedLines[0]));
        assert(state.logs.some(([k, d]) => k === 'breeding-comida' && d.fase === 'consumida' && d.id === 'filho1' && d.geracao === 1), 'log breeding-comida consumida');
        assert(!/comida para/.test(state.hooks[state.hooks.length - 1].desc), 'aviso do ovo de quem sobe é o normal');
        // quem vira comida sumiu do box (vendido na mão): a sub-linhagem é descartada e outro é escolhido
        const cfg2 = { breedEnabled: true, breedLines: [{ id: 'alto', gen: 0, food: { id: 'sumido', name: 'Donphan', speciesId: 232, gen: 0 } }], breedFoodIvMax: 150, breedFamily: false, breedDouble: false, breedFoodBreed: true };
        const m2 = loadBreedModule(cfg2, { api: fakeApi({ box: Object.fromEntries(box.map(p => [p.id, p])), have: 40 }).api, pokes: box });
        await m2.api.breedTick(true);
        assert(cfg2.breedLines[0].food.id === 'f175' && m2.state.logs.some(([k, d]) => k === 'breeding-comida' && d.fase === 'sumiu' && d.id === 'sumido'), 'comida em criação sumida é trocada: ' + JSON.stringify(cfg2.breedLines[0].food));
        // sem ninguém que possa virar comida: motivo claro, nada planejado
        const cfg3 = { breedEnabled: true, breedLines: [{ id: 'alto', gen: 0 }], breedFoodIvMax: 150, breedFamily: false, breedDouble: false, breedFoodBreed: true };
        const m3 = loadBreedModule(cfg3, { api: fakeApi({ box: { alto: ALTO, lixo: LIXO }, have: 40 }).api, pokes: [LIDER, ALTO, LIXO] });
        await m3.api.breedTick(true);
        assert(!cfg3.breedLines[0].food && m3.state.trips.length === 0 && /comida em criação: ninguém da espécie pode virar comida/.test(m3.api.breedWait.motivo), 'sem candidato: parado com motivo: ' + JSON.stringify(m3.api.breedWait));
        // v3.51.0: piso de quality para virar comida — abaixo dele o candidato não entra, mesmo sendo o melhor; vírgula vale
        const cfg4 = { breedEnabled: true, breedLines: [{ id: 'alto', gen: 0 }], breedFoodIvMax: 150, breedFamily: false, breedDouble: false, breedFoodBreed: true, breedFoodMinQ: '1,72' };
        const m4 = loadBreedModule(cfg4, { api: fakeApi({ box: Object.fromEntries(box.map(p => [p.id, p])), have: 40 }).api, pokes: box });
        assert(m4.api.breedFoodMinQ() === 1.72, 'piso aceita vírgula: ' + m4.api.breedFoodMinQ());
        const l4 = m4.api.breedFoodTrunkList(m4.api.breedTrunk(cfg4.breedLines[0]));
        assert(l4.find(x => x.id === 'f175' && !x.motivo) && /abaixo do piso 1\.720/.test(l4.find(x => x.id === 'f170').motivo), 'piso 1,72: F (1,75) entra, F2 (1,70) sai com motivo: ' + JSON.stringify(l4.map(x => [x.id, x.motivo])));
        await m4.api.breedTick(true);
        assert(cfg4.breedLines[0].food && cfg4.breedLines[0].food.id === 'f175', 'piso 1,72 ainda escolhe F: ' + JSON.stringify(cfg4.breedLines[0].food));
        const cfg5 = { breedEnabled: true, breedLines: [{ id: 'alto', gen: 0 }], breedFoodIvMax: 150, breedFamily: false, breedDouble: false, breedFoodBreed: true, breedFoodMinQ: 1.8 };
        const m5 = loadBreedModule(cfg5, { api: fakeApi({ box: Object.fromEntries(box.map(p => [p.id, p])), have: 40 }).api, pokes: box });
        await m5.api.breedTick(true);
        assert(!cfg5.breedLines[0].food && m5.state.trips.length === 0 && /ninguém da espécie pode virar comida \(precisa estar abaixo da faixa e a partir de Q 1\.800/.test(m5.api.breedWait.motivo), 'piso 1,80: ninguém serve, motivo cita o piso: ' + JSON.stringify(m5.api.breedWait));
        const cfg6 = { breedEnabled: true, breedLines: [{ id: 'alto', gen: 0 }], breedFoodIvMax: 150, breedFamily: false, breedDouble: false, breedFoodBreed: true, breedFoodMinQ: 0 };
        const m6 = loadBreedModule(cfg6, { api: fakeApi({ box: Object.fromEntries(box.map(p => [p.id, p])), have: 40 }).api, pokes: box });
        assert(m6.api.breedFoodTrunkList(m6.api.breedTrunk(cfg6.breedLines[0])).filter(x => !x.motivo).length === 2, 'piso 0 = sem piso (F e F2 servem)');
    }

    // 15) v3.49.0: Breeding Box — o jogo só cota/cruza com os dois pais lá; a cotação na hunt falha sem parar a linhagem, a viagem separa
    //     os dois (`breedbox-move`), relê a lista e cota na cidade; movimento recusado = falha com o motivo; já na Breeding Box = como antes;
    //     filho identificado entre os que nasceram lá; venda e depósito pulam quem está lá (pokesell.test).
    {
        const tronco = Object.assign({}, TRONCO), comida = Object.assign({}, COMIDA);
        const fake = fakeApi({ box: { [tronco.id]: tronco, [comida.id]: comida }, have: 40, boxOnly: true });
        const cfg = { breedEnabled: true, breedLines: [{ id: TRONCO.id, gen: 0 }], breedFoodIvMax: 120, breedFamily: false, breedDouble: false };
        const marca = (m) => { for (const p of [tronco, comida]) if (m.pokeIds.includes(p.id)) p.breedingBox = m.dir === 'in'; return null; };   // a API falsa lê os originais
        const { api, state } = loadBreedModule(cfg, { api: fake.api, pokes: [LIDER, tronco, comida], breedBoxMove: marca });
        await api.breedTick(true);
        assert(api.breedPlanned[TRONCO.id] && state.trips.length === 1 && !api.breedWait, 'cotação fora da Breeding Box adia para a viagem sem parar: ' + JSON.stringify(api.breedWait) + ' ' + JSON.stringify(api.breedPlanned));
        assert(state.logs.some(([k, d]) => k === 'breeding-box' && d.fase === 'cotacao-na-viagem' && /Breeding Box/.test(d.erro) && d.naBox.join() === 'false,false'), 'log breeding-box cotacao-na-viagem: ' + JSON.stringify(state.logs.filter(([k]) => k === 'breeding-box')));
        assert(!state.logs.some(([k]) => k === 'breeding-parado'), 'não avisa parado por causa da Breeding Box');
        const r = await api.breedCityWork();
        assert(state.boxMoves.length === 1 && state.boxMoves[0].dir === 'in' && state.boxMoves[0].pokeIds.length === 2 && state.boxMoves[0].pokeIds.includes(TRONCO.id) && state.boxMoves[0].pokeIds.includes(COMIDA.id), 'na cidade separa os dois pais: ' + JSON.stringify(state.boxMoves));
        assert(r.ok && fake.posts.length === 1 && fake.posts[0].parent1 === TRONCO.id && fake.posts[0].parent2 === COMIDA.id && tronco.breedingBox && comida.breedingBox, 'cotou e cruzou depois da Breeding Box: ' + JSON.stringify(r) + ' ' + JSON.stringify(fake.posts));
        assert(state.calls.filter(c => /action=quote/.test(c.url)).length === 2, 'cotou 2x: na hunt (recusada) e na cidade (depois da Breeding Box): ' + state.calls.map(c => c.url).join(' | '));
        assert(state.logs.some(([k, d]) => k === 'breeding-box' && d.ok === true && d.dir === 'in' && d.moved === 2 && d.frame === true), 'log breeding-box ok: ' + JSON.stringify(state.logs.filter(([k]) => k === 'breeding-box')));
        // o jogo recusa o movimento: a viagem falha com o motivo, sem cruzar
        {
            const t2 = Object.assign({}, TRONCO), c2 = Object.assign({}, COMIDA);
            const f2 = fakeApi({ box: { [t2.id]: t2, [c2.id]: c2 }, have: 40, boxOnly: true });
            const cfg2 = { breedEnabled: true, breedLines: [{ id: TRONCO.id, gen: 0 }], breedFoodIvMax: 120, breedFamily: false, breedDouble: false };
            const m2 = loadBreedModule(cfg2, { api: f2.api, pokes: [LIDER, t2, c2], breedBoxMove: () => ({ error: 'Depósito indisponível durante a hunt' }) });
            await m2.api.breedTick(true);
            const r2 = await m2.api.breedCityWork();
            assert(!r2.ok && /Breeding Box: Depósito indisponível/.test(r2.motivo) && f2.posts.length === 0 && m2.api.breedWait && /Breeding Box/.test(m2.api.breedWait.motivo), 'movimento recusado: falha com o motivo, sem cruzar: ' + JSON.stringify(r2));
            assert(m2.state.logs.some(([k, d]) => k === 'breeding-box' && d.ok === false && /Depósito indisponível/.test(d.motivo) && d.faltam.length === 2), 'log breeding-box recusado: ' + JSON.stringify(m2.state.logs.filter(([k]) => k === 'breeding-box')));
        }
        // o jogo não responde nem move: "sem resposta do jogo" (pede a lista com pokes-get antes de desistir)
        {
            const t3 = Object.assign({}, TRONCO), c3 = Object.assign({}, COMIDA);
            const f3 = fakeApi({ box: { [t3.id]: t3, [c3.id]: c3 }, have: 40, boxOnly: true });
            const cfg3 = { breedEnabled: true, breedLines: [{ id: TRONCO.id, gen: 0 }], breedFoodIvMax: 120, breedFamily: false, breedDouble: false };
            const m3 = loadBreedModule(cfg3, { api: f3.api, pokes: [LIDER, t3, c3], breedBoxMove: () => ({ frame: false, moved: 0, skipped: 2 }) });
            await m3.api.breedTick(true);
            const r3 = await m3.api.breedCityWork();
            assert(!r3.ok && /Breeding Box: o jogo não moveu 2 de 2/.test(r3.motivo) && f3.posts.length === 0, 'frame sem movimento: motivo claro: ' + JSON.stringify(r3));
            assert(m3.state.sent.filter(m => m.type === 'pokes-get').length >= 2, 'pediu a lista de novo antes de desistir: ' + JSON.stringify(m3.state.sent.map(m => m.type)));
        }
        // já na Breeding Box (o filhote nasce lá): cota na hunt como antes e a cidade não move ninguém
        {
            const t4 = Object.assign({}, TRONCO, { breedingBox: true }), c4 = Object.assign({}, COMIDA, { breedingBox: true });
            const f4 = fakeApi({ box: { [t4.id]: t4, [c4.id]: c4 }, have: 40, boxOnly: true });
            const cfg4 = { breedEnabled: true, breedLines: [{ id: TRONCO.id, gen: 0 }], breedFoodIvMax: 120, breedFamily: false, breedDouble: false };
            const m4 = loadBreedModule(cfg4, { api: f4.api, pokes: [LIDER, t4, c4] });
            await m4.api.breedTick(true);
            assert(m4.api.breedPlanned[TRONCO.id] && m4.state.logs.some(([k, d]) => k === 'breeding-cotacao' && d.ok) && !m4.state.logs.some(([k]) => k === 'breeding-box'), 'já na Breeding Box: cotação na hunt como antes');
            assert(/Q 1\.466 · IV 126\/192 · na Breeding Box/.test(m4.api.breedStatus().join('\n')), 'status diz que quem sobe está na Breeding Box: ' + m4.api.breedStatus().join(' | '));
            assert(m4.api.breedFoodStatus().some(x => /✔ Donphan Q 1\.345 IV 104 lv18 · Breeding Box/.test(x.text)), 'prévia marca a comida na Breeding Box: ' + JSON.stringify(m4.api.breedFoodStatus()));
            const r4 = await m4.api.breedCityWork();
            assert(r4.ok && m4.state.boxMoves.length === 0 && f4.posts.length === 1, 'cidade não move quem já está lá: ' + JSON.stringify(r4) + ' ' + JSON.stringify(m4.state.boxMoves));
        }
        // quem sobe já está lá e só a comida falta: move só a comida
        {
            const t5 = Object.assign({}, TRONCO, { breedingBox: true }), c5 = Object.assign({}, COMIDA);
            const f5 = fakeApi({ box: { [t5.id]: t5, [c5.id]: c5 }, have: 40, boxOnly: true });
            const cfg5 = { breedEnabled: true, breedLines: [{ id: TRONCO.id, gen: 0 }], breedFoodIvMax: 120, breedFamily: false, breedDouble: false };
            const m5 = loadBreedModule(cfg5, { api: f5.api, pokes: [LIDER, t5, c5], breedBoxMove: (m) => { if (m.pokeIds.includes(c5.id)) c5.breedingBox = true; return null; } });
            await m5.api.breedTick(true);
            const r5 = await m5.api.breedCityWork();
            assert(r5.ok && m5.state.boxMoves.length === 1 && m5.state.boxMoves[0].pokeIds.join() === COMIDA.id && f5.posts.length === 1, 'só a comida vai para a Breeding Box: ' + JSON.stringify(m5.state.boxMoves));
        }
        // o filho nasce na Breeding Box: com dois candidatos de mesmo Q/IV, fica o que está lá
        {
            const cfgF = { breedEnabled: true, breedLines: [{ id: null, eggId: null, pendingChild: { quality: 1.471, ivTotal: 126 }, speciesId: 232, name: 'Donphan', gen: 0, lastQ: 1.466, lastIv: 126 }] };
            const fora = P({ id: 'fora', quality: 1.471, ivTotal: 126 }), dentro = P({ id: 'dentro', quality: 1.471, ivTotal: 126, breedingBox: true });
            const mF = loadBreedModule(cfgF, { pokes: [LIDER, fora, dentro] });
            mF.api.breedOnPokes(mF.state.pokes);
            assert(cfgF.breedLines[0].id === 'dentro' && cfgF.breedLines[0].gen === 1, 'filho = o que nasceu na Breeding Box: ' + JSON.stringify(cfgF.breedLines[0]));
        }
    }

    // 16) v3.57.0: teto de quality — quem sobe em Q >= teto = linhagem concluída: não planeja, não pede viagem, não vira "parado", avisa 1x
    //     (por teto, lembrado no cfg), status e prévia dizem; só quem sobe fica fora da venda (a comida volta às regras da aba Venda);
    //     teto acima da quality atual cruza como antes e esquece o aviso; teto atingido entre o plano e a viagem pula o cruzamento; 0 = sem teto
    {
        const cfg = { breedEnabled: true, breedLines: [{ id: TRONCO.id, gen: 3, q0: 1.3 }], breedFoodIvMax: 150, breedFamily: false, breedDouble: false, breedMaxQ: '1,45' };
        const fake = fakeApi({ box: { [TRONCO.id]: TRONCO, [COMIDA.id]: COMIDA } });
        const { api, state } = loadBreedModule(cfg, { api: fake.api, pokes: [LIDER, TRONCO, COMIDA] });
        assert(api.breedMaxQ() === 1.45 && api.breedLineDone(cfg.breedLines[0]), 'teto aceita vírgula e Q 1,466 >= 1,45 = concluída');
        await api.breedTick(true);
        assert(state.trips.length === 0 && !api.breedPlanned[TRONCO.id] && api.breedWait === null, 'concluída: nada planejado, sem viagem, sem "parado": ' + JSON.stringify(api.breedWait) + ' ' + JSON.stringify(state.trips));
        assert(state.hooks.length === 1 && /teto Q 1\.450 atingido/.test(state.hooks[0].content) && cfg.breedLines[0].teto && cfg.breedLines[0].teto.q === 1.45, 'avisa 1x com o teto: ' + JSON.stringify(state.hooks) + ' ' + JSON.stringify(cfg.breedLines[0].teto));
        assert(state.logs.some(([k, d]) => k === 'breeding-concluida' && d.quality === 1.466 && d.teto === 1.45 && d.geracao === 3), 'log breeding-concluida: ' + JSON.stringify(state.logs.filter(([k]) => k === 'breeding-concluida')));
        await api.breedTick(true);
        assert(state.hooks.length === 1 && state.logs.filter(([k]) => k === 'breeding-concluida').length === 1, 'não repete o aviso nem o log');
        assert(/Linhagem 1: Donphan · geração 3 · começou em Q 1\.300 · Q 1\.466 · IV 126\/192 · ✅ concluída: chegou ao teto Q 1\.450/.test(api.breedStatus().join('\n')), 'status diz concluída: ' + api.breedStatus().join(' | '));
        assert(api.breedFoodStatus().length === 1 && /Donphan Q 1\.466\): ✅ concluída — chegou ao teto Q 1\.450/.test(api.breedFoodStatus()[0].text) && api.breedFoodStatus()[0].ok, 'prévia da comida resume a conclusão: ' + JSON.stringify(api.breedFoodStatus()));
        assert(api.breedKeepsPoke(TRONCO) && !api.breedKeepsPoke(COMIDA), 'concluída: só quem sobe fica fora da venda');
        // teto acima da quality atual: cruza como antes e o aviso antigo é esquecido
        cfg.breedMaxQ = 1.6;
        api.breedReset();
        await api.breedTick(true);
        assert(!api.breedLineDone(cfg.breedLines[0]) && api.breedPlanned[TRONCO.id] && state.trips.length === 1 && !cfg.breedLines[0].teto, 'teto 1,6: planeja de novo e esquece o aviso: ' + JSON.stringify(cfg.breedLines[0]) + ' ' + JSON.stringify(state.trips));
        assert(api.breedKeepsPoke(COMIDA), 'com a linhagem ativa a comida volta a ficar guardada');
        // teto baixado depois do plano (sem Salvar): a cidade não cruza
        cfg.breedMaxQ = 1.4;
        const r = await api.breedCityWork();
        assert(fake.posts.filter(p => p.action === 'breed').length === 0 && r.ok && state.logs.some(([k, d]) => k === 'breeding-concluida' && d.fase === 'viagem-pulada'), 'cidade pula a linhagem concluída: ' + JSON.stringify(r) + ' ' + JSON.stringify(fake.posts));
        // sem teto (0) = como antes
        const cfg0 = { breedEnabled: true, breedLines: [{ id: TRONCO.id, gen: 0 }], breedFoodIvMax: 150, breedFamily: false, breedDouble: false, breedMaxQ: 0 };
        const m0 = loadBreedModule(cfg0, { api: fakeApi({ box: { [TRONCO.id]: TRONCO, [COMIDA.id]: COMIDA } }).api, pokes: [LIDER, TRONCO, COMIDA] });
        await m0.api.breedTick(true);
        assert(!m0.api.breedLineDone(cfg0.breedLines[0]) && m0.api.breedPlanned[TRONCO.id] && m0.state.trips.length === 1 && m0.state.hooks.length === 0, 'teto 0 = sem teto');
        // duas linhagens: a concluída não segura a outra, e a outra sem comida vira "parado" só com o motivo dela
        const outro = { id: 'outro', speciesId: 95, name: 'Onix', level: 10, team: false, quality: 1.2, ivTotal: 90, sellValue: 1000 };
        const cfg2 = { breedEnabled: true, breedLines: [{ id: TRONCO.id, gen: 0 }, { id: 'outro', gen: 0 }], breedFoodIvMax: 150, breedFamily: false, breedDouble: false, breedMaxQ: 1.45 };
        const m2 = loadBreedModule(cfg2, { api: fakeApi({ box: { [TRONCO.id]: TRONCO, [COMIDA.id]: COMIDA, outro } }).api, pokes: [LIDER, TRONCO, COMIDA, outro] });
        await m2.api.breedTick(true);
        assert(m2.state.trips.length === 0 && m2.api.breedWait && /^Onix \(Q 1\.200, IV 90\): sem comida que sirva no box$/.test(m2.api.breedWait.motivo), 'linhagem 2 parada só pelo motivo dela: ' + JSON.stringify(m2.api.breedWait));
    }

    // 17) v3.74.0: caça da comida — sem comida que sirva, vai para a hunt da espécie (nome igual antes da variante, até o nível do
    //     time), joga a bola em quem é da espécie, conta as capturas que não servem, volta para a origem quando uma serve e o plano usa
    //     a captura da fila (sem cotar na hunt); N capturas sem servir = desiste e volta; outra rota que manda na hunt segura a caça
    {
        const flush = async () => { for (let i = 0; i < 20; i++) await new Promise(r => setImmediate(r)); };
        const FRACA = P({ id: 'fraca', quality: 1.2, ivTotal: 90 });
        const HUNTS = [
            { slug: 'furious_donphan', name: 'Furious Donphan', level: 40, area: 'kanto', speciesId: 232 },
            { slug: 'donphan', name: 'Donphan', level: 60, area: 'kanto', speciesId: 232 },
            { slug: 'onix', name: 'Onix', level: 20, area: 'kanto', speciesId: 95 },
        ];
        const queue = [];
        const cfg = { breedEnabled: true, breedHuntFood: true, breedHuntBall: 'auto', breedHuntMax: 5, breedLines: [{ id: TRONCO.id, gen: 0 }], breedFoodIvMax: 150, breedFamily: false, breedDouble: false };
        const fake = fakeApi({ box: { [TRONCO.id]: TRONCO, [FRACA.id]: FRACA } });
        const { api, state } = loadBreedModule(cfg, { api: fake.api, pokes: [LIDER, TRONCO, FRACA], queue, huntCatalog: HUNTS, huntSlug: 'onix', levelCap: 365 });
        await api.breedTick(true);
        await flush();
        assert(api.breedHuntNeed && api.breedHuntNeed.speciesId === 232 && api.breedHuntNeed.idx === 1, 'linhagem sem comida vira a necessidade: ' + JSON.stringify(api.breedHuntNeed));
        assert(state.switches.length === 1 && state.switches[0].slug === 'donphan' && state.switches[0].origem === 'breeding', 'vai para a hunt de nome igual (não a variante): ' + JSON.stringify(state.switches));
        assert(state.hooks.some(h => /indo caçar Donphan em \*\*donphan\*\*/.test(h.content)), 'avisa a ida: ' + JSON.stringify(state.hooks.map(h => h.content)));
        assert(JSON.parse(state.store.pgDiscordNotifyBreedHunt).from === 'onix', 'origem lembrada no localStorage: ' + JSON.stringify(state.store));
        // na hunt: bola só em quem é da espécie
        api.setHuntSlug('donphan');
        api.breedHuntOnPending([{ id: 'p0', pokeId: 95, name: 'Onix' }]);
        assert(!state.sent.some(m => m.type === 'catch'), 'não joga bola em outra espécie');
        api.breedHuntOnPending([{ id: 'p1', pokeId: 232, name: 'Donphan', level: 60 }]);
        const bola = state.sent.find(m => m.type === 'catch');
        assert(bola && bola.pendingId === 'p1' && bola.ballId === 1, 'joga a bola (auto = Poke Ball): ' + JSON.stringify(state.sent));
        // captura que não serve: conta e segue
        api.breedHuntOnCapture({ id: 'c1', speciesId: 232, name: 'Donphan', xp: 0, quality: 1.0, ivTotal: 80 });
        assert(api.breedHuntTarget && /1\/5 capturas sem servir/.test(api.breedHuntLine()), 'conta a captura que não serve: ' + api.breedHuntLine());
        // captura que serve: volta para a origem e o plano usa a captura da fila sem cotar
        const boa = { id: 'c2', speciesId: 232, name: 'Donphan', level: 60, shiny: false, starter: false, quality: 1.40, ivTotal: 100, at: 0 };
        queue.push(boa);
        api.breedHuntOnCapture(Object.assign({ xp: 0 }, boa));
        await flush();
        assert(state.hooks.some(h => /capturou comida para \*\*Donphan\*\*: Q 1\.400, IV 100 — voltando para onix/.test(h.content)), 'avisa a comida capturada: ' + JSON.stringify(state.hooks.map(h => h.content)));
        assert(state.switches.some(s => s.slug === 'onix' && s.origem === 'breeding-volta') && !api.breedHuntTarget && !api.breedHuntNeed, 'volta para a origem: ' + JSON.stringify(state.switches));
        assert(api.breedPlanned[TRONCO.id] && api.breedPlanned[TRONCO.id].foodId === 'c2' && state.trips.some(t => /captura recente/.test(t.motivo)), 'plano com a captura da fila: ' + JSON.stringify(api.breedPlanned) + ' ' + JSON.stringify(state.trips));
        assert(!state.calls.some(c => /action=quote/.test(c.url) && /parent2=c2/.test(c.url)), 'não cota a captura recente na hunt: ' + JSON.stringify(state.calls.map(c => c.url)));
        assert(!JSON.parse(state.store.pgDiscordNotifyBreedHunt || '{}').from, 'origem esquecida depois da volta');

        // v3.74.1: volta desligada — comida encontrada solta o alvo e a conta fica na hunt da espécie
        {
            const qV = [];
            const cfgV = { breedEnabled: true, breedHuntFood: true, breedHuntBack: false, breedLines: [{ id: TRONCO.id, gen: 0 }], breedFoodIvMax: 150, breedFamily: false, breedDouble: false };
            const v = loadBreedModule(cfgV, { api: fakeApi({ box: { [TRONCO.id]: TRONCO } }).api, pokes: [LIDER, TRONCO, FRACA], queue: qV, huntCatalog: HUNTS, huntSlug: 'onix', levelCap: 365 });
            await v.api.breedTick(true); await flush();
            v.api.setHuntSlug('donphan');
            qV.push({ id: 'v1', speciesId: 232, name: 'Donphan', quality: 1.40, ivTotal: 100, at: 0 });
            v.api.breedHuntOnCapture({ id: 'v1', speciesId: 232, xp: 0, quality: 1.40, ivTotal: 100 });
            await flush();
            assert(!v.state.switches.some(s => s.origem === 'breeding-volta') && !v.api.breedHuntTarget && v.state.hooks.some(h => /fica caçando aqui/.test(h.content)) && v.state.logs.some(([k, d]) => k === 'breeding-caca' && d.fase === 'fica'), 'fica na hunt da espécie: ' + JSON.stringify(v.state.switches) + ' ' + JSON.stringify(v.state.hooks.map(h => h.content)));
        }
        // v3.74.2: a volta vai para a Hunt padrão (aba Compras), não para a hunt de antes; sem padrão, origem de invasão/Raid não vale
        {
            const run = async (idleSlug, from) => {
                const q = [];
                const c = { breedEnabled: true, breedHuntFood: true, breedLines: [{ id: TRONCO.id, gen: 0 }], breedFoodIvMax: 150, breedFamily: false, breedDouble: false };
                const m = loadBreedModule(c, { api: fakeApi({ box: { [TRONCO.id]: TRONCO } }).api, pokes: [LIDER, TRONCO, FRACA], queue: q, huntCatalog: HUNTS, huntSlug: from, levelCap: 365, idleSlug });
                await m.api.breedTick(true); await flush();
                m.api.setHuntSlug('donphan');
                q.push({ id: 'z1', speciesId: 232, name: 'Donphan', quality: 1.40, ivTotal: 100, at: 0 });
                m.api.breedHuntOnCapture({ id: 'z1', speciesId: 232, xp: 0, quality: 1.40, ivTotal: 100 });
                await flush();
                return m.state.switches.filter(s => s.origem === 'breeding-volta').map(s => s.slug);
            };
            const a = await run('ancient_pinsir', 'onix');
            assert(a.length === 1 && a[0] === 'ancient_pinsir', 'volta para a hunt padrão: ' + JSON.stringify(a));
            const b = await run(null, 'rocket_cerulean');
            assert(b.length === 0, 'sem hunt padrão, origem na invasão não é destino: ' + JSON.stringify(b));
            const c2 = await run(null, 'onix');
            assert(c2.length === 1 && c2[0] === 'onix', 'sem hunt padrão, a hunt de antes ainda vale: ' + JSON.stringify(c2));
        }
        // desiste depois de N capturas sem servir e volta
        const cfgG = { breedEnabled: true, breedHuntFood: true, breedHuntMax: 2, breedLines: [{ id: TRONCO.id, gen: 0 }], breedFoodIvMax: 150, breedFamily: false, breedDouble: false };
        const g = loadBreedModule(cfgG, { api: fakeApi({ box: { [TRONCO.id]: TRONCO } }).api, pokes: [LIDER, TRONCO, FRACA], huntCatalog: HUNTS, huntSlug: 'onix', levelCap: 365 });
        await g.api.breedTick(true); await flush();
        g.api.setHuntSlug('donphan');
        g.api.breedHuntOnCapture({ id: 'x1', speciesId: 232, xp: 0, quality: 1.0, ivTotal: 80 });
        g.api.breedHuntOnCapture({ id: 'x2', speciesId: 232, xp: 0, quality: 1.1, ivTotal: 80 });
        assert(g.state.hooks.some(h => /2 capturas de \*\*Donphan\*\* e nenhuma serviu/.test(h.content)) && g.state.switches.some(s => s.slug === 'onix' && s.origem === 'breeding-volta'), 'desiste e volta: ' + JSON.stringify(g.state.hooks.map(h => h.content)) + ' ' + JSON.stringify(g.state.switches));
        await g.api.breedHuntTick();
        assert(/desisti de Donphan depois de 2 capturas/.test(g.api.breedHuntLine()) && g.state.switches.filter(s => s.origem === 'breeding').length === 1, 'não volta a caçar antes de 6 h: ' + g.api.breedHuntLine());

        // outra rota manda na hunt: a caça espera e diz quem segura; hunt acima do nível do time não é escolhida
        const cfgF = { breedEnabled: true, breedHuntFood: true, breedLines: [{ id: TRONCO.id, gen: 0 }], breedFoodIvMax: 150, breedFamily: false, breedDouble: false, farmEnabled: true, farmList: [{ item: 'Magikarp Fin', qty: 10, hunt: 'magikarp', got: 0 }] };
        const f = loadBreedModule(cfgF, { api: fakeApi({ box: { [TRONCO.id]: TRONCO } }).api, pokes: [LIDER, TRONCO, FRACA], huntCatalog: HUNTS, huntSlug: 'onix', levelCap: 365 });
        await f.api.breedTick(true); await flush();
        await f.api.breedHuntTick();
        assert(f.state.switches.length === 0 && /o Farm por lista manda na hunt/.test(f.api.breedHuntLine()), 'farm segura a caça: ' + f.api.breedHuntLine() + ' ' + JSON.stringify(f.state.switches));
        const cfgL = { breedEnabled: true, breedHuntFood: true, breedLines: [{ id: TRONCO.id, gen: 0 }], breedFoodIvMax: 150, breedFamily: false, breedDouble: false };
        const l = loadBreedModule(cfgL, { api: fakeApi({ box: { [TRONCO.id]: TRONCO } }).api, pokes: [LIDER, TRONCO, FRACA], huntCatalog: HUNTS, huntSlug: 'onix', levelCap: 30 });
        await l.api.breedTick(true); await flush();
        assert(l.state.switches.length === 0 && /mais fraca é lv 40, acima do time \(lv 30\)/.test(l.api.breedHuntLine()), 'hunt acima do time: ' + l.api.breedHuntLine());
        // desligada: nada muda (nem a fila vira comida)
        const cfgOff = { breedEnabled: true, breedLines: [{ id: TRONCO.id, gen: 0 }], breedFoodIvMax: 150, breedFamily: false, breedDouble: false };
        const o = loadBreedModule(cfgOff, { api: fakeApi({ box: { [TRONCO.id]: TRONCO } }).api, pokes: [LIDER, TRONCO, FRACA], queue: [boa], huntCatalog: HUNTS, huntSlug: 'onix' });
        await o.api.breedTick(true); await flush();
        assert(o.state.switches.length === 0 && !o.api.breedPlanned[TRONCO.id] && o.api.breedHuntLine() === null, 'desligada: não caça nem usa a fila');
    }

    // 18) v3.75.0: abastecer o breeding de outra conta pela família — a conta do breeding copia o pedido; a que captura guarda só o que
    //     serve, até o estoque (contando o que já serve na família), maior quality primeiro; o resto segue as regras normais
    {
        const c4 = { breedEnabled: true, breedLines: [{ id: TRONCO.id, gen: 0 }], breedFoodIvMax: 150, breedFamily: true, breedDouble: false };
        const m4 = loadBreedModule(c4, { pokes: [LIDER, TRONCO] });
        const pedido = m4.api.breedSupplyText();
        assert(pedido === 'comida donphan 1.466 126 150', 'pedido copiado: ' + pedido);
        const parsed = m4.api.breedSupplyParse(['donphan 1,466 126', 'lixo', 'comida Rhyhorn 1.9 150 140'].join(String.fromCharCode(10)));
        assert(parsed.length === 2 && parsed[0].q === 1.466 && parsed[0].ivMax === 0 && parsed[1].especie === 'rhyhorn' && parsed[1].ivMax === 140, 'parse aceita vírgula, sem "comida" e ignora lixo: ' + JSON.stringify(parsed));
        const A = P({ id: 'A', quality: 1.40, ivTotal: 100 }), B = P({ id: 'B', quality: 1.35, ivTotal: 110 }), C = P({ id: 'C', quality: 1.45, ivTotal: 90 });
        const D = P({ id: 'D', quality: 1.20, ivTotal: 90 }), E = P({ id: 'E', quality: 1.40, ivTotal: 130 }), F = P({ id: 'F', quality: 1.40, ivTotal: 90, shiny: true });
        const famPoke = P({ id: 'fam1', quality: 1.33, ivTotal: 95 });
        const c3 = { breedEnabled: false, breedSupply: pedido, breedSupplyStock: 2 };
        const m3 = loadBreedModule(c3, { pokes: [LIDER, A, B, C, D, E, F], family: { pokes: [famPoke], items: [] } });
        assert(m3.api.breedSupplyServes(A) && !m3.api.breedSupplyServes(D) && !m3.api.breedSupplyServes(E) && !m3.api.breedSupplyServes(F), 'serve: faixa de Q, IV < quem sobe e < teto, nunca shiny');
        const ids = [...m3.api.breedSupplyWantedIds()];
        assert(ids.length === 1 && ids[0] === 'C', 'estoque 2, 1 já na família: guarda só 1, o de maior quality: ' + JSON.stringify(ids));
        assert(m3.api.breedSupplyKeepsPoke(C) && !m3.api.breedSupplyKeepsPoke(A), 'só o escolhido fica fora da venda');
        assert(/1 comida para o breeding de outra conta/.test(m3.api.breedSupplyTripWanted() || ''), 'pede a carona guardar: ' + m3.api.breedSupplyTripWanted());
        assert(/donphan \(quem sobe ~Q 1\.466 IV 126\): serve Q 1\.316–1\.466 com IV < 126 · 1\/2 na família · 1 no box/.test(m3.api.breedSupplyLine()), 'linha do painel: ' + m3.api.breedSupplyLine());
        // a família chegou ao estoque: nada mais é guardado nem segurado
        m3.state.family.pokes.push(P({ id: 'fam2', quality: 1.42, ivTotal: 100 }));
        assert(m3.api.breedSupplyWantedIds().size === 0 && !m3.api.breedSupplyKeepsPoke(C) && m3.api.breedSupplyTripWanted() === null, 'estoque cheio: nada a guardar');
        // v3.76.0: o pedido traz o teto e a conta que abastece estima quem sobe pelo que some da família
        {
            const c4t = Object.assign({}, c4, { breedMaxQ: 1.795 });
            const t4 = loadBreedModule(c4t, { pokes: [LIDER, TRONCO] });
            assert(t4.api.breedSupplyText() === 'comida donphan 1.466 126 150 1.795', 'pedido com teto: ' + t4.api.breedSupplyText());
            const r = t4.api.breedSupplyParse('comida donphan 1.466 126 1.795')[0];
            assert(r.ivMax === 0 && r.teto === 1.795, 'teto sem teto de IV: ' + JSON.stringify(r));
            const f1 = P({ id: 'f1', quality: 1.40, ivTotal: 100 }), f2 = P({ id: 'f2', quality: 1.43, ivTotal: 100 }), alto = P({ id: 'alto', quality: 1.50, ivTotal: 100 });
            const G = P({ id: 'G', quality: 1.47, ivTotal: 100 });
            const fam = { pokes: [f1, f2, alto], items: [] };
            const s3 = loadBreedModule({ breedEnabled: false, breedSupply: 'comida donphan 1.466 126 150 1.795', breedSupplyStock: 2 }, { pokes: [LIDER, G], family: fam });
            s3.api.breedSupplyOnFamily();
            assert(!s3.api.breedSupplyServes(G) && s3.api.breedSupplyWantedIds().size === 0, 'Q 1,47 ainda não serve e a família tem 2');
            // a outra conta consumiu f1 (sumiu sem esta conta retirar): uma geração → estimativa max(1,466 + 0,01, 1,40 + 0,005) = 1,476
            fam.pokes.splice(0, 1);
            s3.api.breedSupplyOnFamily();
            assert(s3.state.logs.some(([k, d]) => k === 'breeding-pedido' && d.fase === 'consumida' && /1\.466 → 1\.476/.test(d.estimativa)), 'consumo estimado: ' + JSON.stringify(s3.state.logs.filter(([k]) => k === 'breeding-pedido')));
            assert(s3.api.breedSupplyServes(G) && [...s3.api.breedSupplyWantedIds()].join() === 'G', 'com a estimativa nova, Q 1,47 serve e falta 1');
            assert(/quem sobe ~Q 1\.476 \(estimado: 1 comida consumida/.test(s3.api.breedSupplyLine()), 'linha: ' + s3.api.breedSupplyLine());
            // retirada feita por ESTA conta não conta como consumo
            s3.api.breedSupplyNoteWithdraw('f2');
            fam.pokes.splice(0, 1);
            s3.api.breedSupplyOnFamily();
            assert(s3.state.logs.filter(([k]) => k === 'breeding-pedido').length === 1, 'retirada própria não é consumo');
            // v3.81.0: esperar na fila (horas) NÃO é parada; parada = a comida que o breeding pulou 2x (comeu uma de Q maior)
            fam.pokes.push(P({ id: 'f3', quality: 1.45, ivTotal: 100 }), P({ id: 'f4', quality: 1.44, ivTotal: 100 }));
            s3.api.breedSupplyOnFamily();
            assert(s3.api.breedSupplyWantedIds().size === 0, 'estoque cheio');
            s3.clock.now += 12 * 3600 * 1000;
            s3.api.breedSupplyOnFamily();
            assert(s3.api.breedSupplyWantedIds().size === 0, 'esperando 12 h na família: segue contando');
            for (const [id, q] of [['f5', 1.46], ['f6', 1.465]]) {
                fam.pokes.push(P({ id, quality: q, ivTotal: 100 }));
                s3.api.breedSupplyOnFamily();
                fam.pokes.splice(fam.pokes.findIndex(p => p.id === id), 1);   // o breeding comeu a de Q maior e deixou f4
                s3.api.breedSupplyOnFamily();
            }
            assert([...s3.api.breedSupplyWantedIds()].join() === 'G', 'f4 pulada 2x não conta: guarda de novo: ' + s3.api.breedSupplyLine());
            // estimativa no teto = pedido concluído
            const s4 = loadBreedModule({ breedEnabled: false, breedSupply: 'comida donphan 1.790 126 150 1.795', breedSupplyStock: 2 }, { pokes: [LIDER], family: { pokes: [P({ id: 'h', quality: 1.70, ivTotal: 100 })], items: [] } });
            s4.api.breedSupplyOnFamily();
            s4.state.family.pokes.length = 0;
            s4.api.breedSupplyOnFamily();
            assert(/pedido concluído/.test(s4.api.breedSupplyLine()) && s4.api.breedSupplyWantedIds().size === 0, 'teto: ' + s4.api.breedSupplyLine());
        }
        // v3.77.0: comida para o futuro — Q acima de quem sobe (até +0,15 e abaixo do teto), a de menor Q primeiro, estoque próprio
        {
            const u1 = P({ id: 'u1', quality: 1.143, ivTotal: 61 }), u2 = P({ id: 'u2', quality: 1.213, ivTotal: 89 }), u3 = P({ id: 'u3', quality: 1.164, ivTotal: 109 });
            const longe = P({ id: 'longe', quality: 1.30, ivTotal: 80 }), ivAlto = P({ id: 'ivAlto', quality: 1.15, ivTotal: 160 });
            const famF = { pokes: [], items: [] };
            const f3 = loadBreedModule({ breedEnabled: false, breedSupply: 'comida donphan 1.089 179 150 1.795', breedSupplyStock: 2, breedSupplyFuture: 2 }, { pokes: [LIDER, u1, u2, u3, longe, ivAlto], family: famF });
            assert([...f3.api.breedSupplyWantedIds()].sort().join() === 'u1,u3', 'futuro: as 2 de menor Q dentro de +0,15, IV ok: ' + [...f3.api.breedSupplyWantedIds()]);
            assert(f3.api.breedSupplyKeepsPoke(u1) && !f3.api.breedSupplyKeepsPoke(longe) && !f3.api.breedSupplyKeepsPoke(ivAlto), 'fora da venda só as escolhidas');
            assert(/para o futuro Q 1\.089–1\.239: 0\/2 na família/.test(f3.api.breedSupplyLine()), 'linha: ' + f3.api.breedSupplyLine());
            famF.pokes.push(u1, u3);
            f3.api.breedSupplyOnFamily();
            assert(f3.api.breedSupplyWantedIds().size === 0, 'futuro cheio na família');
            // esperando na família por 7 h não vira "parada"; quando quem sobe passa dela, conta como comida de agora
            f3.clock.now += 7 * 3600 * 1000;
            assert(f3.api.breedSupplyWantedIds().size === 0, 'futuro não fica parado');
            const sem = loadBreedModule({ breedEnabled: false, breedSupply: 'comida donphan 1.089 179 150', breedSupplyStock: 2, breedSupplyFuture: 0 }, { pokes: [LIDER, u1], family: { pokes: [], items: [] } });
            assert(sem.api.breedSupplyWantedIds().size === 0, 'futuro 0 = não guarda');
        }
        // v3.78.0: a conta que abastece também faz breeding da MESMA espécie: quem sobe e a comida dela ficam com ela
        {
            const comidaPropria = P({ id: 'cp', quality: 1.40, ivTotal: 100 });
            const o3 = loadBreedModule({ breedEnabled: true, breedLines: [{ id: TRONCO.id, gen: 0 }], breedFoodIvMax: 150, breedSupply: 'comida donphan 1.466 126 150', breedSupplyStock: 2 }, { pokes: [LIDER, TRONCO, comidaPropria], family: { pokes: [], items: [] } });
            assert(o3.api.breedKeepsPoke(comidaPropria) && o3.api.breedSupplyWantedIds().size === 0, 'breeding próprio primeiro: ' + [...o3.api.breedSupplyWantedIds()]);
        }
        // v3.79.0: caça do abastecimento — faltou comida de agora na família: vai para a hunt da espécie, captura e volta para a Hunt padrão
        {
            const HG = [{ slug: 'geodude', name: 'Geodude', level: 10, area: 'kanto', speciesId: 74 }, { slug: 'ancient_pinsir', name: 'Ancient Pinsir', level: 300, area: 'kanto', speciesId: 900 }];
            const fila = [];
            const g = loadBreedModule({ breedEnabled: false, breedSupply: 'comida geodude 1.295 181 150 1.795', breedSupplyStock: 2, breedSupplyFuture: 1, breedSupplyHunt: true, breedHuntBall: 'auto', breedHuntMax: 5 },
                { pokes: [LIDER], queue: fila, family: { pokes: [], items: [] }, huntCatalog: HG, huntSlug: 'ancient_pinsir', idleSlug: 'ancient_pinsir', levelCap: 400 });
            await g.api.breedHuntTick();
            assert(g.state.switches.length === 1 && g.state.switches[0].slug === 'geodude' && g.state.switches[0].origem === 'breeding', 'vai caçar Geodude: ' + JSON.stringify(g.state.switches));
            assert(g.state.hooks.some(h => /falta comida de \*\*Geodude\*\* na família/.test(h.content)), 'avisa: ' + JSON.stringify(g.state.hooks.map(h => h.content)));
            g.api.setHuntSlug('geodude');
            const cap = (id, q, iv) => { const c = { id, speciesId: 74, name: 'Geodude', level: 1, quality: q, ivTotal: iv, at: 0 }; fila.push(c); g.api.breedHuntOnCapture(Object.assign({ xp: 0 }, c)); };
            cap('g0', 1.35, 100);   // para o futuro: não conta como achou
            assert(g.api.breedHuntTarget && g.api.breedSupplyKeepsPoke({ id: 'g0' }) && /1\/5 capturas/.test(g.api.breedHuntLine()), 'futuro guardado, segue caçando: ' + g.api.breedHuntLine());
            cap('g1', 1.25, 100);   // serve; ainda falta 1
            assert(g.api.breedHuntTarget && !g.state.switches.some(x => x.origem === 'breeding-volta'), 'falta mais uma: fica');
            cap('g2', 1.20, 120);   // completa
            assert(g.state.switches.some(x => x.slug === 'ancient_pinsir' && x.origem === 'breeding-volta') && !g.api.breedHuntTarget, 'volta para a hunt padrão: ' + JSON.stringify(g.state.switches));
            assert(['g0', 'g1', 'g2'].every(id => g.api.breedSupplyKeepsPoke({ id })), 'as 3 ficam fora da venda e vão para a família');
            await g.api.breedHuntTick();
            assert(g.state.switches.filter(x => x.slug === 'geodude').length === 1, 'com o box cobrindo, não volta a caçar');
        }
        // v3.80.0: comida acima do que a captura dá (quem sobe 1,96 → comida ≥ 1,81 > 1,8): não sai para caçar
        {
            const HG = [{ slug: 'geodude', name: 'Geodude', level: 10, area: 'kanto', speciesId: 74 }];
            const g = loadBreedModule({ breedEnabled: false, breedSupply: 'comida geodude 1.960 181 150 1.995', breedSupplyStock: 2, breedSupplyHunt: true, breedHuntBall: 'auto', breedHuntMax: 5 },
                { pokes: [LIDER], queue: [], family: { pokes: [], items: [] }, huntCatalog: HG, huntSlug: 'ancient_pinsir', idleSlug: 'ancient_pinsir', levelCap: 400 });
            await g.api.breedHuntTick();
            assert(g.state.switches.length === 0, 'Q 1,96 não caça: ' + JSON.stringify(g.state.switches));
            assert(/captura não passa de 1.8/.test(g.api.breedHuntLine()), 'painel explica: ' + g.api.breedHuntLine());
        }
        // v3.88.1: 3 pedidos da MESMA espécie (3 linhagens de Aron) — faixas que se sobrepõem não contam 2x e o consumo vai para UM pedido
        {
            const AR = (id, q) => P({ id, name: 'Aron', speciesId: 304, quality: q, ivTotal: 100 });
            const txt = ['comida aron 1.714 181 150 1.940', 'comida aron 1.214 181 150 1.940', 'comida aron 1.314 181 150 1.940'].join(String.fromCharCode(10));
            const box = [AR('a1', 1.70), AR('a2', 1.65), AR('a3', 1.60), AR('b1', 1.30), AR('o1', 1.20), AR('o2', 1.19), AR('o3', 1.18), AR('c1', 1.10)];
            const famA = { pokes: [], items: [] };
            const a3 = loadBreedModule({ breedEnabled: false, breedSupply: txt, breedSupplyStock: 2, breedSupplyFuture: 0 }, { pokes: [LIDER].concat(box), family: famA });
            const ids = [...a3.api.breedSupplyWantedIds()].sort();
            assert(ids.join() === 'a1,a2,b1,o1,o2,o3', '3 pedidos × estoque 2 = 6 Pokémon diferentes (1,19–1,20 servem para 1,214 e 1,314): ' + ids);
            // família com 2 na faixa comum: contam para UM pedido só (o de maior estimativa com vaga)
            famA.pokes.push(AR('f1', 1.20), AR('f2', 1.19));
            const miss = a3.api.breedSupplyMissing();
            const by = Object.fromEntries(miss.map(m => [m.r.q, m]));
            assert(by[1.314].tem === 2 && by[1.214].tem === 0 && by[1.214].falta === 2 && by[1.714].falta === 2, 'família contada 1x: ' + JSON.stringify(miss.map(m => [m.r.q, m.tem, m.falta])));
            assert([...a3.api.breedSupplyWantedIds()].sort().join() === 'a1,a2,o1,o2', 'guarda o que falta para 1,714 e 1,214: ' + [...a3.api.breedSupplyWantedIds()]);
            // consumo: a comida Q 1,65 da linhagem de 1,714 não mexe nas estimativas de 1,214 e 1,314
            famA.pokes.push(AR('f3', 1.65), AR('f4', 1.25));
            a3.api.breedSupplyOnFamily();
            famA.pokes.splice(famA.pokes.findIndex(p => p.id === 'f3'), 1);
            a3.api.breedSupplyOnFamily();
            const cons = () => a3.state.logs.filter(([k, d]) => k === 'breeding-pedido' && d.fase === 'consumida').map(([, d]) => d.estimativa);
            assert(cons().join() === '1.714 → 1.724', 'só o pedido de 1,714 subiu: ' + JSON.stringify(cons()));
            // Q 1,19 serve a 1,214 e 1,314: vai para o de menor estimativa (o breeding come a mais fraca que serve)
            famA.pokes.splice(famA.pokes.findIndex(p => p.id === 'f2'), 1);
            a3.api.breedSupplyOnFamily();
            assert(cons().join() === '1.714 → 1.724,1.214 → 1.224', 'uma estimativa por consumo: ' + JSON.stringify(cons()));
            assert(/quem sobe ~Q 1\.314 IV 181/.test(a3.api.breedSupplyLine()), 'pedido de 1,314 intacto: ' + a3.api.breedSupplyLine());
        }
        // sem pedido: desligado
        const m0 = loadBreedModule({ breedEnabled: false, breedSupply: '', breedSupplyStock: 5 }, { pokes: [LIDER, A] });
        assert(!m0.api.breedSupplyOn() && m0.api.breedSupplyWantedIds().size === 0, 'sem pedido = desligado');
    }

    console.log('OK breeding.test — filtro da comida (Q e IV menores, teto, família), checklist da cotação (donorId/growth/baseQuality), teto de protegidos (v3.47.0), comida em criação (v3.48.0), Breeding Box (v3.49.0), teto de quality (v3.57.0), caça da comida (v3.74.0), abastecer outra conta (v3.75.0; vários pedidos da espécie v3.88.1), plano + viagem, cidade (stones e comida da família, Breeding Box, POST breed), parado/retry, hatch e filho');
})().catch(e => { console.error(e); process.exit(1); });

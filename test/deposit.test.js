// Guardar na cidade (v3.18.0): drops que sobraram -> Depot/família; Pokémon não vendidos -> família. Rodar: node test/deposit.test.js
const { loadDepositModule, assert } = require('./harness');

const ITEMS = [
    { id: 120, name: 'Small Stone', category: 'loot' },
    { id: 7, name: 'Feather', category: 'loot' },
    { id: 8, name: 'Super Potion', category: 'heal' },
    { id: 9, name: 'Iron', category: 'misc' },
    { id: 10, name: 'Bottles of Poison', category: 'loot' },
    { id: 11, name: 'Revive', category: 'revive' },
    { id: 12, name: 'Wild Rovia Berry', category: 'berry' },
];
// Mochila (GET /api/game/depot → inventory).
const BAG = [
    { id: 120, name: 'Small Stone', quantity: 450, category: 'loot' },
    { id: 7, name: 'Feather', quantity: 30, category: 'loot' },
    { id: 8, name: 'Super Potion', quantity: 10, category: 'heal' },
    { id: 9, name: 'Iron', quantity: 5, category: 'misc' },
    { id: 10, name: 'Bottles of Poison', quantity: 20, category: 'loot' },
    { id: 11, name: 'Revive', quantity: 5 },                     // mochila sem categoria: vale a do catálogo
    { id: 12, name: 'Wild Rovia Berry', quantity: 3, category: 'berry' },
];
const DROPS = JSON.stringify([120, 7, 8, 10, 11, 12]);          // Iron nunca caiu em hunt; poção/revive/berry "caíram" de propósito
function depotApi(bag) {
    return (url, opts) => {
        if (url === '/api/game/depot') return Promise.resolve({ inventory: bag.slice(), depot: [] });
        if (url === '/api/game/depot/move') { const b = JSON.parse(opts.body); const i = bag.findIndex(x => x.id === b.itemId); if (i >= 0) bag.splice(i, 1); return Promise.resolve({ inventory: bag.slice(), depot: [] }); }
        return Promise.reject(new Error('url inesperada ' + url));
    };
}
// Lista `pokes`: só `guardado` deveria ir (os outros têm motivo para ficar).
const POKES = [
    { id: 'lider', name: 'Tyranitar', team: true, leader: true },
    { id: 'ini', name: 'Bulbasaur', starter: true },
    { id: 'sh', name: 'Pidgey', shiny: true, ivTotal: 90 },
    { id: 'lk', name: 'Onix', locked: true, ivTotal: 80 },
    { id: 'novo', name: 'Geodude', ivTotal: 20 },
    { id: 'venda', name: 'Rattata', ivTotal: 10 },
    { id: 'anun', name: 'Zubat', listed: true, ivTotal: 50 },
    { id: 'guardado', name: 'Larvitar', ivTotal: 150 },
];
const sellRule = (p) => (Number(p.ivTotal) < 30 ? null : 'poder alto');   // "vende se poder < 30"

(async () => {
    // 1) drops -> Depot comum: só Feather (Small Stone é do clã, poção/revive/berry são consumíveis, Iron não caiu, Bottles marcado)
    {
        const bag = BAG.map(x => Object.assign({}, x));
        const cfg = { depositItems: 'depot', sellEnabled: true, sellItems: { 10: { keep: 0 } } };
        const { api, state } = loadDepositModule(cfg, { api: depotApi(bag), items: ITEMS, store: { pgDiscordNotifyDrops: DROPS }, clanKeepsItem: (id) => id === 120 });
        const r = await api.depositCityWork();
        const moves = state.calls.filter(c => c.url === '/api/game/depot/move').map(c => JSON.parse(c.opts.body));
        assert(moves.length === 1 && moves[0].itemId === 7 && moves[0].dir === 'store', 'só Feather foi para o Depot: ' + JSON.stringify(moves));
        assert(r.ok && r.itens.length === 1 && /30x Feather/.test(r.itens[0]), 'resultado: ' + JSON.stringify(r));
        assert(!state.sent.some(m => m.type === 'family-get'), 'sem família no caminho, não pergunta à família');
        assert(state.hooks.length === 1 && /guardou \*\*1 item\*\* no Depot/.test(state.hooks[0].content), 'aviso: ' + JSON.stringify(state.hooks));
    }

    // 2) Pokémon -> família: só o que a venda não vende e não tem motivo para ficar
    {
        const cfg = { depositPokes: 'family', pokeSellEnabled: true };
        const { api, state } = loadDepositModule(cfg, { api: depotApi([]), pokes: POKES, recent: [['novo', Date.now()]], pokeSellReason: sellRule });
        const r = await api.depositCityWork();
        assert(state.sent.some(m => m.type === 'family-get') && state.sent.some(m => m.type === 'pokes-get'), 'leu família e Pokémon');
        const ids = state.family.map(f => f.pokeId);
        assert(ids.length === 1 && ids[0] === 'guardado', 'só Larvitar foi: ' + JSON.stringify(ids));
        assert(r.pokes.length === 1 && !state.calls.length, 'itens desligados: não leu a mochila');
    }

    // 3) com "shiny": ele também vai; 🔒 nunca (o jogo recusa travado na família)
    {
        const cfg = { depositPokes: 'family', depositPokesRare: true, pokeSellEnabled: true };
        const { api, state } = loadDepositModule(cfg, { api: depotApi([]), pokes: POKES, pokeSellReason: sellRule });
        await api.depositCityWork();
        const ids = state.family.map(f => f.pokeId).sort();
        assert(JSON.stringify(ids) === JSON.stringify(['guardado', 'sh']), 'shiny incluído, 🔒 fora (Geodude poder 20 é vendido): ' + JSON.stringify(ids));
        assert(!ids.includes('venda') && !ids.includes('ini') && !ids.includes('anun') && !ids.includes('lider'), 'nunca: vendido, inicial, anunciado, time');
    }

    // 4) limite de movimentos: 49/50 -> um movimento só (Pokémon primeiro, itens ficam)
    {
        const bag = BAG.map(x => Object.assign({}, x));
        const cfg = { depositPokes: 'family', depositItems: 'family', pokeSellEnabled: false };
        const { api, state } = loadDepositModule(cfg, { api: depotApi(bag), items: ITEMS, store: { pgDiscordNotifyDrops: DROPS }, pokes: [POKES[7], { id: 'x2', name: 'Pupitar', ivTotal: 120 }], family: { movesUsed: 49, movesCap: 50, frozen: false } });
        const r = await api.depositCityWork();
        assert(state.family.length === 1 && state.family[0].kind === 'poke', 'um movimento só: ' + JSON.stringify(state.family));
        assert(r.pokes.length === 1 && r.itens.length === 0, 'itens não foram (sem movimento)');
    }

    // 5) drops -> família com quantidade; sem família = erro e nada move
    {
        const bag = BAG.map(x => Object.assign({}, x));
        const cfg = { depositItems: 'family' };
        const { api, state } = loadDepositModule(cfg, { api: depotApi(bag), items: ITEMS, store: { pgDiscordNotifyDrops: DROPS } });
        await api.depositCityWork();
        const it = state.family.filter(f => f.kind === 'item').map(f => [f.itemId, f.qty]);
        assert(JSON.stringify(it) === JSON.stringify([[120, 450], [7, 30], [10, 20]]), 'itens da família com quantidade (sem poção/revive/berry): ' + JSON.stringify(it));

        const { api: a2, state: s2 } = loadDepositModule({ depositItems: 'family' }, { api: depotApi(BAG.slice()), items: ITEMS, store: { pgDiscordNotifyDrops: DROPS }, family: null });
        const r2 = await a2.depositCityWork();
        assert(!s2.family.length && /família/.test(r2.motivo) && /não conseguiu guardar/.test(s2.hooks[0].content), 'sem família: ' + JSON.stringify(r2));

        // jogo mudo ao family-get (v3.24.2): pede duas vezes e diz que não respondeu, NÃO que a conta está sem família
        const { api: a3, state: s3 } = loadDepositModule({ depositItems: 'family' }, { api: depotApi(BAG.slice()), items: ITEMS, store: { pgDiscordNotifyDrops: DROPS }, familyReply: false });
        const r3 = await a3.depositCityWork();
        assert(s3.sent.filter(m => m.type === 'family-get').length === 2, 'family-get pedido 2x: ' + JSON.stringify(s3.sent));
        assert(!s3.family.length && /não respondeu/.test(r3.motivo) && !/não está numa família/.test(r3.motivo), 'jogo mudo: ' + JSON.stringify(r3));
        assert(s3.logs.some(l => l[0] === 'familia-espera'), 'log da 2ª espera');
    }

    // 6) drops vistos em field-kill ficam guardados no localStorage; desligado não faz nada
    {
        const { api, state } = loadDepositModule({}, { api: depotApi([]) });
        api.noteDepositDrop({ loot: [{ itemId: 7, qty: 2 }, { itemId: 120, qty: 5 }] });
        assert(JSON.parse(state.store.pgDiscordNotifyDrops).sort().join() === '120,7', 'drops persistidos: ' + state.store.pgDiscordNotifyDrops);
        const r = await api.depositCityWork();
        assert(!r.ok && r.motivo === 'desligado' && !state.sent.length && !state.calls.length, 'desligado não age');
    }

    // 7) lista da família: Devoted Token (não é drop) e Strange Pheromone (mantém 1) vão primeiro; poção listada não sai
    {
        const bag = [
            { id: 13115, name: 'Devoted Token', quantity: 3, category: 'loot' },
            { id: 21287, name: 'Bronze Dimensional Key', quantity: 1, category: 'loot' },
            { id: 50, name: 'Strange Pheromone', quantity: 4, category: 'loot' },
            { id: 8, name: 'Super Potion', quantity: 10, category: 'heal' },
            { id: 7, name: 'Feather', quantity: 30, category: 'loot' },
        ];
        const cfg = { depositFamilyList: [{ id: 13115, name: 'Devoted Token' }, { id: 0, name: 'bronze dimensional key' }, { id: 50, name: 'Strange Pheromone', keep: 1 }, { id: 8, name: 'Super Potion' }], depositPokes: 'family' };
        const { api, state } = loadDepositModule(cfg, { api: depotApi(bag), items: ITEMS, pokes: [POKES[7]], family: { movesUsed: 47, movesCap: 50, frozen: false } });
        const r = await api.depositCityWork();
        const it = state.family.filter(f => f.kind === 'item').map(f => [f.itemId, f.qty]);
        assert(JSON.stringify(it) === JSON.stringify([[13115, 3], [21287, 1], [50, 3]]), 'lista primeiro, por id ou nome, com reserva: ' + JSON.stringify(it));
        assert(!state.family.some(f => f.kind === 'poke'), 'os 3 movimentos foram da lista; Pokémon ficou para amanhã');
        assert(!state.family.some(f => f.itemId === 8 || f.itemId === 7), 'poção listada e Feather (fora da lista, drops desligados) ficam');
        assert(r.itensFamilia.length === 3 && /3 itens\*\* na família/.test(state.hooks[0].content), 'aviso: ' + JSON.stringify(state.hooks));
        assert(api.depositWanted(cfg) && api.depositWanted({ depositFamilyList: [{ name: 'X' }] }), 'só a lista já liga o guardar');
    }

    // 8) v3.59.0: itens comprados no Mercado Global vão para a família (reserva 0), mesmo sem lista da família e sem serem drop;
    //    marketKeepsItem não segura mais; consumível e item do clã continuam ficando; depois marca a compra como guardada
    {
        const bag = [
            { id: 300, name: 'Rare Candy', quantity: 40, category: 'misc' },
            { id: 70000, name: 'Bronze Boss Token', quantity: 5, category: 'misc' },
            { id: 8, name: 'Super Potion', quantity: 10, category: 'heal' },
            { id: 120, name: 'Small Stone', quantity: 450, category: 'loot' },
            { id: 7, name: 'Feather', quantity: 30, category: 'loot' },
        ];
        const mercado = [{ id: 300, name: 'Rare Candy', keep: 0 }, { id: 70000, name: 'Bronze Boss Token', keep: 0 }, { id: 8, name: 'Super Potion', keep: 0 }, { id: 120, name: 'Small Stone', keep: 0 }];
        const init = { api: depotApi(bag), items: ITEMS, marketKeepsItem: (id) => mercado.some(e => e.id === Number(id)), marketFamilyOn: () => true, marketFamilyEntries: () => mercado.slice(), clanKeepsItem: (id) => id === 120 };
        const cfg = {};
        const { api, state } = loadDepositModule(cfg, init);
        assert(api.depositWanted(cfg), 'só o Mercado → família já liga o guardar');
        assert(api.depositList(cfg).length === 4 && api.depositList(cfg).every(e => e.mercado), 'lista = itens do mercado marcados como tal');
        const r = await api.depositCityWork();
        const it = state.family.filter(f => f.kind === 'item').map(f => [f.itemId, f.qty]);
        assert(JSON.stringify(it) === JSON.stringify([[300, 40], [70000, 5]]), 'Rare Candy e token foram; poção (consumível), Small Stone (clã) e Feather (fora da lista) ficam: ' + JSON.stringify(it));
        assert(r.itensFamilia.length === 2 && state.marketDeposited === 1, 'compra marcada como guardada: ' + JSON.stringify(r));
        const log = state.logs.find(l => l[0] === 'guardar-cidade');
        assert(log && JSON.stringify(log[1].mercado) === JSON.stringify(['Rare Candy', 'Bronze Boss Token', 'Super Potion', 'Small Stone']) && !log[1].lista.length, 'log separa a lista da família dos itens do mercado: ' + JSON.stringify(log && log[1]));
        assert(/4 itens comprados no Mercado Global para a família/.test(api.depositStatus(cfg)), 'status fala dos itens do mercado: ' + api.depositStatus(cfg));
        // lista da família com reserva vence a entrada do mercado para o mesmo id (não repete); desligado, marketKeepsItem segura como antes
        const { api: a2, state: s2 } = loadDepositModule({ depositFamilyList: [{ id: 300, name: 'Rare Candy', keep: 10 }] }, Object.assign({}, init, { api: depotApi(bag.map(x => Object.assign({}, x))) }));
        assert(a2.depositList().filter(e => e.id === 300).length === 1 && !a2.depositList().find(e => e.id === 300).mercado, 'id repetido: fica a entrada da família');
        await a2.depositCityWork();
        assert(JSON.stringify(s2.family.filter(f => f.kind === 'item').map(f => [f.itemId, f.qty])) === JSON.stringify([[300, 30], [70000, 5]]), 'reserva 10 da lista da família vale: ' + JSON.stringify(s2.family));
        const off = Object.assign({}, init, { api: depotApi(bag.map(x => Object.assign({}, x))), marketFamilyOn: () => false, marketFamilyEntries: () => [] });
        const { api: a3, state: s3 } = loadDepositModule({ depositItems: 'family' }, Object.assign(off, { store: { pgDiscordNotifyDrops: JSON.stringify([300, 7]) } }));
        assert(a3.depositItemReason({ id: 300, quantity: 40 }, { id: 300, name: 'Rare Candy', category: 'misc' }) === 'pedido do Mercado Global', 'desligado: o pedido do mercado segura o item como até a v3.58.0');
        await a3.depositCityWork();
        assert(JSON.stringify(s3.family.filter(f => f.kind === 'item').map(f => f.itemId)) === JSON.stringify([7]) && !s3.marketDeposited, 'desligado: só Feather vai e a compra não é marcada como guardada: ' + JSON.stringify(s3.family));
        // família sem movimento: a compra NÃO é marcada como guardada (a carona tenta de novo na próxima viagem)
        const { api: a4, state: s4 } = loadDepositModule({}, Object.assign({}, init, { api: depotApi(bag.map(x => Object.assign({}, x))), family: { movesUsed: 50, movesCap: 50, frozen: false } }));
        await a4.depositCityWork();
        assert(!s4.family.length && !s4.marketDeposited, 'sem movimentos: nada move e a compra segue pendente');
    }

    // v3.71.3 (log de 05/12/2026): a Key é recusada como "item pessoal" (mensagem com "família") e isso NÃO pode encerrar a família:
    // Boss Token e Pheromone, depois dela na mochila, vão; a Key vai para o Depot e fica lembrada como pessoal.
    {
        const bag = [
            { id: 21287, name: 'Bronze Dimensional Key', quantity: 11, category: 'loot' },
            { id: 70000, name: 'Bronze Boss Token', quantity: 3, category: 'loot' },
            { id: 50, name: 'Strange Pheromone', quantity: 4, category: 'loot' },
        ];
        const cfg = { depositFamilyList: [{ id: 50, name: 'Strange Pheromone' }, { id: 21287, name: 'Bronze Dimensional Key' }, { id: 70000, name: 'Bronze Boss Token' }] };
        const familyResp = ({ itemId }) => itemId === 21287 ? { ok: false, motivo: 'Este item é pessoal e não pode ser depositado no baú da família.' } : { ok: true };
        const { api, state } = loadDepositModule(cfg, { api: depotApi(bag), items: ITEMS, familyResp, family: { movesUsed: 7, movesCap: 250, frozen: false } });
        const r = await api.depositCityWork();
        const it = state.family.filter(f => f.kind === 'item').map(f => f.itemId);
        assert(JSON.stringify(it) === JSON.stringify([21287, 70000, 50]), 'Key recusada não para a família: ' + JSON.stringify(it));
        assert(r.itens.length === 1 && /Bronze Dimensional Key/.test(r.itens[0]) && !r.erros.length, 'Key pessoal vai para o Depot sem erro: ' + JSON.stringify(r));
        assert(state.calls.some(c => c.url === '/api/game/depot/move'), 'moveu a Key para o Depot');
        assert(/21287/.test(state.store.pgDiscordNotifyPersonal || ''), 'Key lembrada como pessoal: ' + JSON.stringify(state.store));
        // próxima viagem: nem tenta a família com a Key
        const bag2 = [{ id: 21287, name: 'Bronze Dimensional Key', quantity: 2, category: 'loot' }, { id: 70000, name: 'Bronze Boss Token', quantity: 1, category: 'loot' }];
        const { api: b2, state: t2 } = loadDepositModule(cfg, { api: depotApi(bag2), items: ITEMS, familyResp, store: { pgDiscordNotifyPersonal: '[21287]' }, family: { movesUsed: 7, movesCap: 250, frozen: false } });
        await b2.depositCityWork();
        assert(JSON.stringify(t2.family.map(f => f.itemId)) === JSON.stringify([70000]), 'pessoal conhecido vai direto ao Depot: ' + JSON.stringify(t2.family));
    }

    console.log('OK deposit.test — drops para Depot/família, Pokémon não vendidos para a família, limite de movimentos, sem família, lista da família e itens do Mercado Global');
})().catch(e => { console.error(e); process.exit(1); });

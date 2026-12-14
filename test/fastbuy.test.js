// Fast Buy (v3.87.0): viajar a Cerulean, ir ao Mercado e comprar na hora, sempre o mais barato. Rodar: node test/fastbuy.test.js
// Loader próprio: módulo do Mercado Global (parser, resolver, saldos) + módulo do Fast Buy, com stubs da viagem e do socket.
const fs = require('fs');
const path = require('path');
const { assert } = require('./harness');

const SCRIPT = path.join(__dirname, '..', 'piw-discord-notify.user.js');
const MK_START = '    // ---- Mercado Global', MK_END = '    // ---- Venda automática de drops';
const FB_START = '    // ---- Fast Buy (v3.87.0)', FB_END = '    // ---- Interceptação do WebSocket';

function loadFastBuy(cfg, init) {
    init = init || {};
    const src = fs.readFileSync(SCRIPT, 'utf8').replace(/\r\n/g, '\n');
    const cut = (a, b) => { const i = src.indexOf(a), j = src.indexOf(b, i); if (i < 0 || j < 0) throw new Error('marcador não encontrado: ' + a); return src.slice(i, j); };
    const mod = cut(MK_START, MK_END) + cut(FB_START, FB_END);
    const state = { calls: [], hooks: [], logs: [], sent: [], trips: [], saves: 0, store: Object.assign({}, init.store || {}), inHunt: init.inHunt !== false };
    const normalize = (v) => String(v || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').trim();
    const itemsCatalog = new Map((init.items || []).map(i => [Number(i.id), i]));
    const tripNeeds = new Map();
    const ctx = {
        cfg,
        gameApi: (url, opts) => { state.calls.push({ url, body: opts && opts.body ? JSON.parse(opts.body) : null }); return Promise.resolve().then(() => init.api(url, opts && opts.body ? JSON.parse(opts.body) : null)); },
        logEvent: (k, d) => state.logs.push([k, d]),
        postWebhook: (k, p, m) => { state.hooks.push({ kind: k, content: p.content || '', desc: p.embeds?.[0]?.description || '', meta: m }); return Promise.resolve(true); },
        playerName: () => 'Teste',
        saveCfg: () => { state.saves++; },
        normalize,
        itemsCatalog,
        loadItemsCatalog: () => Promise.resolve(itemsCatalog),
        BALL_NAMES: { 1: 'Poke Ball', 2: 'Great Ball', 3: 'Super Ball', 4: 'Ultra Ball', 6: 'Idle Ball' },
        localStorage: { getItem: (k) => (k in state.store ? state.store[k] : null), setItem: (k, v) => { state.store[k] = String(v); }, removeItem: (k) => { delete state.store[k]; } },
        setTimeout: (fn) => { fn(); return 1; },   // esperas rodam na hora
        sendGame: (m) => { state.sent.push(m); return true; },
        tripNeeds,
        tripRunning: false,
        tripWaitReason: null,
        tripRequest: (key, dados, motivo) => { tripNeeds.set(key, { dados, motivo }); state.trips.push({ key, motivo }); },
        tripInHunt: () => state.inHunt,
        tripCity: () => 'cerulean',
        tripNotify: () => {},
        console,
    };
    const factory = new Function(...Object.keys(ctx), mod + `
        return { parseFastBuyLine, parseFastBuyText, fastBuyLineText, fastBuyOrders, fastBuyNow, fastBuyCancel, fastBuyCityWork, fastBuyKeepsItem,
                 fastBuyStatus, fastBuyLast, fastBuySummary, fastBuyPending, fastBuyRepeatWanted, fastBuyNothingAffordable, marketNoteGold, marketNoteDiamonds,
                 get marketGold() { return marketGold; }, get marketDiamonds() { return marketDiamonds; } };`);
    return { api: factory(...Object.values(ctx)), state, tripNeeds };
}

const ITEMS = [{ id: 300, name: 'Rare Candy', category: 'misc', npcPrice: 100 }, { id: 301, name: 'Fire Stone', category: 'stone', npcPrice: 1000 }];
const L = (o) => Object.assign({ kind: 'item', currency: 'GOLD', ids: undefined }, o);

// Servidor falso: anúncios mutáveis; buy-stack tira da pilha e desconta o saldo.
function fakeServer(listings, bal) {
    const st = { listings, gold: bal.gold, diamonds: bal.diamonds, buys: [] };
    st.api = (url, body) => {
        if (url === '/api/game/shop') return { gold: st.gold };
        if (url === '/api/game/diamonds') return { diamonds: st.diamonds };
        if (url.startsWith('/api/game/market?')) return { listings: st.listings.map(l => Object.assign({}, l)), mine: [] };
        if (url === '/api/game/market/action' && body.action === 'buy-stack') {
            const l = st.listings.find(x => (x.ids || [x.id]).join() === body.ids.join());
            if (!l) return { ok: false };
            const n = Math.min(body.quantity, l.quantity);
            const total = n * body.price;
            if (body.currency === 'GOLD') st.gold -= total; else st.diamonds -= total;
            if (body.kind === 'diamonds') st.diamonds += n;
            l.quantity -= n;
            st.listings = st.listings.filter(x => x.quantity > 0);
            st.buys.push(Object.assign({}, body, { n }));
            return { ok: true, bought: n };
        }
        throw new Error('rota inesperada ' + url);
    };
    return st;
}

(async () => {
    // 1) parser: quantidade, sem teto, moeda da linha, moeda padrão, "tudo", diamantes
    {
        const { api } = loadFastBuy({ fastBuyCur: 'GOLD' }, { items: ITEMS, api: () => ({}) });
        const p = api.parseFastBuyLine;
        assert(JSON.stringify(p('10 Rare Candy')) === JSON.stringify({ item: 'Rare Candy', qty: 10, max: 0, cur: null }), 'sem preço nem moeda: moeda padrão, sem teto');
        assert(p('10 Rare Candy diamantes').cur === 'DIAMONDS' && p('10 Rare Candy gold').cur === 'GOLD' && p('10 Rare Candy diamantes').max === 0, 'moeda sem preço');
        assert(p('10 Rare Candy 5k gold').max === 5000 && p('5 Fire Stone 40 diamantes').cur === 'DIAMONDS', 'com preço máximo');
        assert(p('1 TM 26').item === 'TM 26' && p('1 TM 26').max === 0, 'número no fim do nome sem moeda = parte do nome');
        const t = p('tudo Rare Candy 300 gold');
        assert(t && t.all === true && t.max === 300 && t.item === 'Rare Candy', '"tudo" com preço: ' + JSON.stringify(t));
        assert(p('tudo Rare Candy').all && p('abc') === null && p('0 Rare Candy') === null, '"tudo" sem preço; inválidas');
        assert(api.fastBuyLineText(t) === 'tudo Rare Candy 300 gold' && api.fastBuyLineText(p('10 Rare Candy')) === '10 Rare Candy' && api.fastBuyLineText(p('10 Rare Candy diamantes')) === '10 Rare Candy diamantes', 'texto de volta');
        const { list, ruins } = api.parseFastBuyText('10 Rare Candy\nxx\n100 diamantes 7m gold');
        assert(list.length === 2 && ruins.length === 1, 'parseFastBuyText');
    }

    // 2) na hunt: o botão pede a viagem; o trabalho na cidade vai a Cerulean e compra do mais barato para o mais caro até o teto
    {
        const srv = fakeServer([
            L({ id: 'a', refId: 300, price: 900, quantity: 3 }),
            L({ id: 'b', refId: 300, price: 500, quantity: 4 }),
            L({ id: 'c', refId: 300, price: 5000, quantity: 50 }),
            L({ id: 'd', refId: 300, price: 400, quantity: 9, currency: 'DIAMONDS' }),
        ], { gold: 100000, diamonds: 0 });
        const cfg = { fastBuyList: [{ item: 'Rare Candy', qty: 10, max: 1000, cur: 'GOLD' }], fastBuyKeepGold: 0 };
        const { api, state, tripNeeds } = loadFastBuy(cfg, { items: ITEMS, api: srv.api });
        const r = await api.fastBuyNow();
        assert(r.ok && state.trips.length === 1 && state.trips[0].key === 'fastbuy' && tripNeeds.has('fastbuy'), 'na hunt pede viagem: ' + JSON.stringify(r));
        assert(/Viagem a Cerulean pedida/.test(api.fastBuyStatus()), 'status da viagem pedida');
        tripNeeds.delete('fastbuy');
        const w = await api.fastBuyCityWork();
        assert(state.sent.some(m => m.type === 'set-city' && m.slug === 'cerulean'), 'vai a Cerulean');
        assert(srv.buys.map(b => b.ids.join()).join() === 'b,a', 'mais barato primeiro, nunca acima do teto nem em outra moeda: ' + JSON.stringify(srv.buys));
        assert(srv.buys[0].n === 4 && srv.buys[1].n === 3, 'pilhas inteiras');
        const x = api.fastBuyLast().itens[0];
        assert(x.comprado === 7 && x.gasto === 4 * 500 + 3 * 900 && /acima do máximo|nenhum/.test(x.erro || '') === false, 'resumo: ' + JSON.stringify(x));
        assert(w.ok && state.hooks.length === 1 && state.hooks[0].kind === 'buy' && /Fast Buy/.test(state.hooks[0].content), 'aviso no canal Compras');
        assert(api.fastBuyKeepsItem(300) && !api.fastBuyKeepsItem(301), 'comprado fica fora da venda');
    }

    // 3) sem teto: compra o mais barato que houver; reserva de gold limita; moeda padrão diamantes
    {
        const srv = fakeServer([L({ id: 'a', refId: 300, price: 2000, quantity: 5 }), L({ id: 'b', refId: 300, price: 3000, quantity: 5 }), L({ id: 'c', refId: 300, price: 10, quantity: 5, currency: 'DIAMONDS' })], { gold: 10000, diamonds: 100 });
        const cfg = { fastBuyList: [{ item: 'Rare Candy', qty: 10, max: 0, cur: 'GOLD' }], fastBuyKeepGold: 3000 };
        const { api } = loadFastBuy(cfg, { items: ITEMS, api: srv.api, inHunt: false });
        const r = await api.fastBuyNow();   // fora da hunt: compra na hora
        const x = api.fastBuyLast().itens[0];
        assert(x.comprado === 3 && srv.gold === 4000 && /sem gold/.test(x.erro), 'reserva de 3000 gold: compra 3 a 2000: ' + JSON.stringify(x) + ' ' + r.msg);
        const srv2 = fakeServer([L({ id: 'c', refId: 300, price: 10, quantity: 5, currency: 'DIAMONDS' }), L({ id: 'a', refId: 300, price: 1, quantity: 5 })], { gold: 10000, diamonds: 100 });
        const { api: b } = loadFastBuy({ fastBuyCur: 'DIAMONDS', fastBuyList: [{ item: 'Rare Candy', qty: 2, max: 0, cur: null }] }, { items: ITEMS, api: srv2.api, inHunt: false });
        await b.fastBuyNow();
        assert(srv2.buys.length === 1 && srv2.buys[0].currency === 'DIAMONDS' && srv2.diamonds === 80, 'linha sem moeda usa a padrão (diamantes)');
    }

    // 4) diamantes com gold primeiro, depois item pago em diamantes na mesma ida; "tudo" para no mínimo
    {
        const srv = fakeServer([
            { id: 'd1', kind: 'diamonds', refId: 1, price: 7000, quantity: 10, currency: 'GOLD' },
            { id: 'd2', kind: 'diamonds', refId: 1, price: 6000, quantity: 3, currency: 'GOLD' },
            L({ id: 'f', refId: 301, price: 5, quantity: 100, currency: 'DIAMONDS' }),
        ], { gold: 60000, diamonds: 0 });
        const cfg = { fastBuyDiamondQty: 5, fastBuyDiamondMax: 7000, fastBuyList: [{ item: 'Fire Stone', qty: 0, max: 0, cur: 'DIAMONDS', all: true }], fastBuyKeepGold: 0, fastBuyKeepDiamonds: 0 };
        const { api } = loadFastBuy(cfg, { items: ITEMS, api: srv.api, inHunt: false });
        assert(api.fastBuyOrders()[0].diamonds, 'diamantes primeiro');
        await api.fastBuyNow();
        assert(srv.buys[0].kind === 'diamonds' && srv.buys[0].ids.join() === 'd2' && srv.buys[0].refId === 1 && srv.buys[1].ids.join() === 'd1', 'diamante mais barato primeiro, em gold: ' + JSON.stringify(srv.buys));
        const [dia, pedra] = api.fastBuyLast().itens;
        assert(dia.comprado === 5 && srv.gold === 60000 - 3 * 6000 - 2 * 7000, 'comprou 5 diamantes');
        assert(pedra.comprado === 1 && srv.diamonds === 0 && /mínimo/.test(pedra.erro || ''), '"tudo" gastou os diamantes até o mínimo: ' + JSON.stringify(pedra));
        const srv2 = fakeServer([{ id: 'd1', kind: 'diamonds', refId: 1, price: 7000, quantity: 100, currency: 'GOLD' }], { gold: 50000, diamonds: 0 });
        const { api: b } = loadFastBuy({ fastBuyDiamondAll: true, fastBuyDiamondMax: 0, fastBuyList: [], fastBuyKeepGold: 20000 }, { items: ITEMS, api: srv2.api, inHunt: false });
        const r = await b.fastBuyNow();
        assert(srv2.diamonds === 4 && srv2.gold === 22000 && r.ok, '"tudo" de diamantes até o mínimo de gold: ' + JSON.stringify(srv2) + r.msg);
    }

    // 5) nome desconhecido, sem anúncio, cancelar a viagem pedida, lista vazia
    {
        const srv = fakeServer([], { gold: 1000, diamonds: 0 });
        const { api, tripNeeds } = loadFastBuy({ fastBuyList: [{ item: 'Coisa Que Não Existe', qty: 1, max: 0 }, { item: 'Rare Candy', qty: 1, max: 0 }] }, { items: ITEMS, api: srv.api });
        await api.fastBuyNow();
        assert(api.fastBuyCancel() && !tripNeeds.has('fastbuy') && !api.fastBuyCancel(), 'cancelar');
        await api.fastBuyCityWork();
        const [a, b] = api.fastBuyLast().itens;
        assert(/nome não existe/.test(a.erro) && /nenhum anúncio/.test(b.erro), 'erros: ' + JSON.stringify([a, b]));
        const { api: c } = loadFastBuy({ fastBuyList: [] }, { items: ITEMS, api: srv.api });
        assert((await c.fastBuyNow()).ok === false, 'lista vazia');
    }
    // 6) v3.88.0 Repetir em toda viagem: carona só com saldo acima do mínimo; carona sem compra não avisa nem falha; com compra avisa
    {
        const srv = fakeServer([{ id: 'd1', kind: 'diamonds', refId: 0, price: 7000, quantity: 100, currency: 'GOLD' }], { gold: 50000, diamonds: 0 });
        const cfg = { fastBuyRepeat: true, fastBuyDiamondAll: true, fastBuyList: [], fastBuyKeepGold: 20000 };
        const { api, state } = loadFastBuy(cfg, { items: ITEMS, api: srv.api });
        assert(api.fastBuyRepeatWanted(), 'gold desconhecido: vai de carona (confere na cidade)');
        api.marketNoteGold(20000);
        assert(!api.fastBuyRepeatWanted() && api.fastBuyNothingAffordable(), 'gold no mínimo: sem carona');
        api.marketNoteGold(50000);
        assert(api.fastBuyRepeatWanted(), 'gold acima do mínimo: carona');
        let r = await api.fastBuyCityWork('carona');
        assert(r.ok && srv.diamonds === 4 && state.hooks.length === 1, 'carona com compra: compra e avisa');
        srv.gold = 20000; api.marketNoteGold(50000);   // painel achava que tinha gold; na cidade a loja diz que não
        r = await api.fastBuyCityWork('carona');
        assert(r.ok && /nada comprado/.test(r.motivo) && state.hooks.length === 1, 'carona sem compra: ok e sem aviso: ' + JSON.stringify(r));
        cfg.fastBuyRepeat = false;
        assert(!api.fastBuyRepeatWanted(), 'desligado: sem carona');
        const { api: b } = loadFastBuy({ fastBuyRepeat: true, fastBuyList: [] }, { items: ITEMS, api: srv.api });
        assert(!b.fastBuyRepeatWanted(), 'sem pedido: sem carona');
    }

    console.log('OK fastbuy.test.js');
})().catch(e => { console.error(e); process.exit(1); });

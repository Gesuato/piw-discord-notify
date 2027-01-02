// Mercado Global (v3.53.0): comprar um item quando alguém anuncia por até X gold. Rodar: node test/market.test.js
const { loadMarketModule, assert } = require('./harness');

const ITEMS = [
    { id: 300, name: 'Rare Candy', category: 'misc', npcPrice: 100 },
    { id: 301, name: 'Fire Stone', category: 'stone', npcPrice: 1000 },
    { id: 59195, name: 'Rare Pokémon Picture', category: 'misc', npcPrice: 0 },
];
const base = () => ({ marketEnabled: true, marketEveryMin: 3, marketKeepGold: 0, mentionUserId: '', marketList: [{ item: 'Rare Candy', qty: 100, max: 5000, got: 0 }] });

(async () => {
    // 1) linhas do painel: quantidade item até preço (5.000 / 5k / 1,5m / <= / x); inválidas; got conservado por item+preço
    {
        const { api } = loadMarketModule(base(), { items: ITEMS });
        assert(JSON.stringify(api.parseMarketLine('1 poke ball 300 gold')) === JSON.stringify({ item: 'poke ball', qty: 1, max: 300, cur: 'GOLD' }), 'formato do usuário: quantidade item preço moeda');
        assert(JSON.stringify(api.parseMarketLine('100 Rare Candy 5000 gold')) === JSON.stringify({ item: 'Rare Candy', qty: 100, max: 5000, cur: 'GOLD' }), 'linha simples');
        assert(api.parseMarketLine('5 Rare Candy 40 diamantes').cur === 'DIAMONDS' && api.parseMarketLine('5 Rare Candy 40 diamantes').max === 40 && api.parseMarketLine('5 Rare Candy 40 DIAMONDS').cur === 'DIAMONDS' && api.parseMarketLine('5 Rare Candy 40 💎').cur === 'DIAMONDS' && api.parseMarketLine('5 Rare Candy 40 Gold').cur === 'GOLD', 'moeda pela terminação');
        assert(api.parseMarketLine('1 TM 01 300 gold').item === 'TM 01' && api.parseMarketLine('1 TM 01 300 gold').max === 300, 'item com número no nome');
        assert(api.marketLineText(api.parseMarketLine('5 Rare Candy 40 diamantes')) === '5 Rare Candy 40 diamantes' && api.marketLineText(api.parseMarketLine('5 Rare Candy 40 gold')) === '5 Rare Candy 40 gold', 'texto de volta com a moeda, sem "até"');
        assert(api.parseMarketLine('50x Ultra Ball <= 1.200 gold').max === 1200 && api.parseMarketLine('100 Rare Candy até 5000 gold').max === 5000 && api.parseMarketLine('50x Ultra Ball 1.200 gold').item === 'Ultra Ball', 'x, ponto de milhar; "até"/"<=" antigos ainda passam');
        assert(api.parseMarketLine('10 Fire Stone 50k gold').max === 50000, 'k + gold');
        assert(api.parseMarketLine('3 Water Stone 1,5m gold').max === 1500000 && api.parseMarketLine('2 Thunder Stone 1.5k gold').max === 1500, 'vírgula/ponto decimal com sufixo');
        assert(api.parseMarketLine('abc') === null && api.parseMarketLine('100 Rare Candy') === null && api.parseMarketLine('100 Rare Candy 5000') === null && api.parseMarketLine('1 Poke Ball até 300') === null && api.parseMarketLine('0 Rare Candy 10 gold') === null && api.parseMarketLine('5 Rare Candy 0 gold') === null, 'inválidas (sem moeda = inválida)');
        assert(api.marketParsePrice('5,000') === 5000 && api.marketParsePrice('5.000') === 5000, 'milhar');
        const { list, ruins } = api.parseMarketText('100 Rare Candy 5000 gold\nabc\n\n5 Ultra Ball 2k gold\n100 Rare Candy 5000 gold\n100 Rare Candy 5000 diamantes', [{ item: 'rare candy', qty: 50, max: 5000, got: 30 }, { item: 'rare candy', qty: 50, max: 5000, cur: 'DIAMONDS', got: 7 }]);
        assert(list.length === 4 && ruins.length === 1 && list[0].got === 30 && list[2].got === 0 && list[3].got === 7 && list[1].item === 'Ultra Ball', 'parseMarketText: got pelo item+moeda+preço, repetida não herda: ' + JSON.stringify(list));
        assert(api.marketLineText(list[1]) === '5 Ultra Ball 2000 gold', 'texto de volta');
    }

    // 2) desligado ou sem pedido: o tique não lê nada; resolver nomes (item do catálogo e bola) e proteção da venda
    {
        const cfg = base(); cfg.marketEnabled = false;
        const { api, state } = loadMarketModule(cfg, { items: ITEMS });
        api.marketTick();
        assert(!api.marketOn() && state.calls.length === 0, 'desligado não lê');
        assert(api.marketKeepsItem(300) === false, 'desligado não protege');
        cfg.marketEnabled = true;
        assert(api.marketKeepsItem(300) && !api.marketKeepsItem(301), 'ligado protege o item da lista');
        const r = api.marketResolve({ item: 'ultra ball' });
        assert(r && r.kind === 'ball' && r.refId === 4, 'bola pelo nome: ' + JSON.stringify(r));
        assert(api.marketResolve({ item: 'Rare pokemon picture' }).refId === 59195, 'sem acento resolve');
        assert(api.marketResolve({ item: 'Coisa Inexistente' }) === null, 'desconhecido');
        cfg.marketList = [];
        api.marketTick();
        assert(state.calls.length === 0 && !api.marketOn(), 'lista vazia não lê');
    }

    // 3) leitura: compra o mais barato dentro do preço, pula diamonds e acima do preço, completa com o próximo anúncio; aviso + got salvo
    {
        const cfg = base();
        const listings = [
            { id: 'L1', kind: 'item', refId: 300, name: 'Rare Candy', price: 6000, currency: 'GOLD', quantity: 500 },
            { id: 'L2', kind: 'item', refId: 300, name: 'Rare Candy', price: 4500, currency: 'GOLD', quantity: 100, ids: ['L2', 'L2b'] },
            { id: 'L3', kind: 'item', refId: 300, name: 'Rare Candy', price: 4000, currency: 'GOLD', quantity: 30 },
            { id: 'L4', kind: 'item', refId: 300, name: 'Rare Candy', price: 1, currency: 'DIAMONDS', quantity: 10 },
            { id: 'L5', kind: 'item', refId: 301, name: 'Fire Stone', price: 10, currency: 'GOLD', quantity: 10 },
            { id: 'L6', kind: 'pokemon', refId: 300, name: 'Pikachu', price: 10, currency: 'GOLD', quantity: 1 },
        ];
        const { api, state } = loadMarketModule(cfg, { items: ITEMS, api: (url) => (url.startsWith('/api/game/market?') ? { listings, mine: [], gold: 1000000 } : { ok: true }) });
        api.marketTick();
        await new Promise(r => setImmediate(r)); await new Promise(r => setImmediate(r));
        const posts = state.calls.filter(c => c.url === '/api/game/market/action');
        assert(posts.length === 2, 'dois anúncios comprados: ' + JSON.stringify(posts.map(p => p.body)));
        assert(posts[0].body.action === 'buy-stack' && posts[0].body.price === 4000 && posts[0].body.quantity === 30 && JSON.stringify(posts[0].body.ids) === '["L3"]' && posts[0].body.kind === 'item' && posts[0].body.refId === 300 && posts[0].body.currency === 'GOLD', '1º: o mais barato inteiro: ' + JSON.stringify(posts[0].body));
        assert(posts[1].body.price === 4500 && posts[1].body.quantity === 70 && JSON.stringify(posts[1].body.ids) === '["L2","L2b"]', '2º: completa os 70 no próximo (ids agrupados): ' + JSON.stringify(posts[1].body));
        assert(cfg.marketList[0].got === 100 && api.marketEntryDone(cfg.marketList[0]) && state.saves === 1, 'got 100 salvo');
        assert(api.marketGold === 1000000 - 30 * 4000 - 70 * 4500, 'gold estimado descontado: ' + api.marketGold);
        assert(state.hooks.length === 1 && state.hooks[0].kind === 'buy' && /comprou no Mercado Global \*\*30 Rare Candy\*\* e \*\*70 Rare Candy\*\*/.test(state.hooks[0].content) && /pedido concluído/.test(state.hooks[0].desc), 'aviso: ' + state.hooks[0].content + ' | ' + state.hooks[0].desc);
        assert(state.logs.some(([k]) => k === 'mercado-campos') && state.logs.filter(([k]) => k === 'mercado-compra').length === 2 && state.logs.some(([k, d]) => k === 'mercado' && d.ofertas['rare candy|GOLD|5000'].menor === 4000 && d.ofertas['rare candy|GOLD|5000'].dentro === 130), 'logs: ' + JSON.stringify(state.logs.map(l => l[0])));
        assert(api.marketNextAt > Date.now() && api.marketNextAt <= Date.now() + 3 * 60 * 1000 + 50, 'próxima leitura no intervalo');
        state.calls.length = 0;
        api.marketTick();
        assert(state.calls.length === 0, 'pedido fechado: não lê mais');
        assert(/1 pedido\(s\) concluído\(s\)/.test(api.marketStatus(cfg)) && /lido às/.test(api.marketStatus(cfg)), 'status: ' + api.marketStatus(cfg));
    }

    // 4) reserva de gold (gold vem do frame `balls`), próprio anúncio nunca, anúncio parcialmente meu, compra só até a reserva
    {
        const cfg = base(); cfg.marketKeepGold = 50000;
        const listings = [
            { id: 'M1', kind: 'item', refId: 300, name: 'Rare Candy', price: 3000, currency: 'GOLD', quantity: 40 },
            { id: 'M2', kind: 'item', refId: 300, name: 'Rare Candy', price: 3500, currency: 'GOLD', quantity: 20, ids: ['M2', 'M2b'] },
            { id: 'M3', kind: 'item', refId: 300, name: 'Rare Candy', price: 4000, currency: 'GOLD', quantity: 10 },
        ];
        const { api, state } = loadMarketModule(cfg, { items: ITEMS, api: (url) => (url.startsWith('/api/game/market?') ? { listings, mine: [{ id: 'M1', quantity: 40 }, { id: 'M2b', quantity: 15 }] } : {}) });
        api.marketOnBalls({ type: 'balls', counts: {}, gold: 80000 });
        assert(api.marketGold === 80000, 'gold do frame balls');
        await api.marketScan('teste');
        const posts = state.calls.filter(c => c.url === '/api/game/market/action');
        // 80.000 − reserva 50.000 = 30.000 para gastar: 5 × 3.500 (o que não é meu do M2) = 17.500; sobram 12.500 = 3 × 4.000 do M3
        assert(posts.length === 2 && posts[0].body.price === 3500 && posts[0].body.quantity === 5 && posts[1].body.price === 4000 && posts[1].body.quantity === 3, 'pula o meu (M1), compra só o que não é meu do M2 (5) e do M3 só o que cabe na reserva (3): ' + JSON.stringify(posts.map(p => p.body)));
        assert(cfg.marketList[0].got === 8 && api.marketGold === 80000 - 5 * 3500 - 3 * 4000, 'got 8, gold 50.500: ' + api.marketGold);
        const of = api.marketLast.ofertas['rare candy|GOLD|5000'];
        assert(of.total === 2 && of.menor === 3500 && of.dentro === 15, 'ofertas sem o meu anúncio: ' + JSON.stringify(of));
        // próxima leitura: gold 50.500 − reserva = 500 < 4.000 → nada cabe: marca "sem gold"
        state.calls.length = 0;
        await api.marketScan('teste');
        assert(state.calls.filter(c => c.url === '/api/game/market/action').length === 0 && api.marketLast.ofertas['rare candy|GOLD|5000'].semGold === true && cfg.marketList[0].got === 8, 'na reserva: não compra e marca sem gold');
        assert(/reserva 50\.000/.test(api.marketStatus(cfg)), 'status mostra a reserva: ' + api.marketStatus(cfg));
    }

    // 5) 429 na lista: espera 10 min (o tique respeita); erro comum: só o intervalo; resposta ok:false não conta; bought parcial conta
    {
        const cfg = base();
        let fase = '429';
        const listings = [{ id: 'R1', kind: 'item', refId: 300, name: 'Rare Candy', price: 1000, currency: 'GOLD', quantity: 50 }];
        const { api, state, clock } = loadMarketModule(cfg, {
            items: ITEMS,
            api: (url) => {
                if (url.startsWith('/api/game/market?')) { if (fase === '429') throw new Error('HTTP 429'); if (fase === 'erro') throw new Error('Internal'); return { listings, mine: [] }; }
                return fase === 'recusa' ? { ok: false, message: 'Anúncio já vendido' } : fase === 'parcial' ? { ok: true, bought: 20, gold: 123456 } : { ok: true };
            },
        });
        await api.marketScan('teste');
        assert(api.marketNextAt >= clock.now + 10 * 60 * 1000 - 50 && state.logs.some(([k, d]) => k === 'mercado-erro' && d.limite === true), '429 = espera 10 min');
        state.calls.length = 0;
        api.marketTick();
        assert(state.calls.length === 0, 'tique respeita a espera');
        clock.now += 10 * 60 * 1000 + 1;
        fase = 'erro';
        api.marketTick();
        await new Promise(r => setImmediate(r)); await new Promise(r => setImmediate(r));
        assert(state.calls.length === 1 && api.marketNextAt <= clock.now + 3 * 60 * 1000 + 50 && /Internal/.test(api.marketStatus(cfg)), 'erro comum: intervalo normal e status com o erro: ' + api.marketStatus(cfg));
        clock.now += 4 * 60 * 1000;
        fase = 'recusa';
        await api.marketScan('teste');
        assert(cfg.marketList[0].got === 0 && state.saves === 0 && state.hooks.length === 1 && /não conseguiu comprar/.test(state.hooks[0].content), 'ok:false não conta nem salva; avisa a falha: ' + (state.hooks[0] || {}).content);
        fase = 'parcial';
        await api.marketScan('teste');
        assert(cfg.marketList[0].got === 20 && api.marketGold === 123456 && state.saves === 1, 'bought 20 de 50 conta 20 e pega o gold da resposta: ' + JSON.stringify([cfg.marketList[0].got, api.marketGold]));
        assert(state.logs.some(([k, d]) => k === 'mercado-compra' && d.resposta && d.resposta.bought === 20 && d.resposta.chaves.includes('gold')), 'resposta resumida no log');
    }

    // 6) item fora do catálogo: não compra, motivo nas ofertas; bola compra como kind 'ball'; botão "Conferir agora" e "Zerar contagem"
    {
        const cfg = base(); cfg.marketEnabled = false;
        cfg.marketList = [{ item: 'Coisa Inexistente', qty: 5, max: 100, got: 0 }, { item: 'Ultra Ball', qty: 10, max: 900, got: 0 }];
        const listings = [{ id: 'B1', kind: 'ball', refId: 4, name: 'Ultra Ball', price: 800, currency: 'GOLD', quantity: 100 }, { id: 'B2', kind: 'item', refId: 4, name: 'Outra', price: 1, currency: 'GOLD', quantity: 100 }];
        const { api, state } = loadMarketModule(cfg, { items: ITEMS, api: (url) => (url.startsWith('/api/game/market?') ? { listings, mine: [] } : { ok: true }) });
        api.marketTick();
        assert(state.calls.length === 0, 'desligado: o tique não lê');
        const r = await api.marketNow();
        assert(r.ok && /comprou 10 Ultra Ball a 800/.test(r.msg), 'botão lê mesmo desligado: ' + r.msg);
        const posts = state.calls.filter(c => c.url === '/api/game/market/action');
        assert(posts.length === 1 && posts[0].body.kind === 'ball' && posts[0].body.refId === 4 && posts[0].body.quantity === 10, 'bola comprada como ball (não confunde com item refId 4): ' + JSON.stringify(posts.map(p => p.body)));
        assert(/catálogo/.test(api.marketLast.ofertas['coisa inexistente|GOLD|100'].erro), 'motivo do item desconhecido');
        const r2 = await api.marketNow();
        assert(r2.ok && /nada a comprar/.test(r2.msg), 'segunda vez: só o desconhecido pendente, nada a comprar: ' + r2.msg);
        api.marketReset();
        assert(cfg.marketList[1].got === 0 && api.marketPending().length === 2 && state.logs.some(([k]) => k === 'mercado-zerado'), 'zerar contagem');
    }

    // 7) sem catálogo carregado: só bolas resolvem; o scan tenta carregar antes (loadItemsCatalog) — aqui continua null
    {
        const cfg = base(); cfg.marketList = [{ item: 'Rare Candy', qty: 1, max: 10, got: 0 }, { item: 'Great Ball', qty: 2, max: 500, got: 0 }];
        const { api, state } = loadMarketModule(cfg, { items: null, api: (url) => (url.startsWith('/api/game/market?') ? { listings: [{ id: 'G', kind: 'ball', refId: 2, name: 'Great Ball', price: 400, currency: 'GOLD', quantity: 9 }], mine: [] } : { ok: true }) });
        assert(api.marketResolve({ item: 'Rare Candy' }) === null && api.marketResolve({ item: 'Great Ball' }).kind === 'ball', 'sem catálogo');
        await api.marketScan('teste');
        const posts = state.calls.filter(c => c.url === '/api/game/market/action');
        assert(posts.length === 1 && posts[0].body.refId === 2 && posts[0].body.quantity === 2 && cfg.marketList[1].got === 2, 'comprou a bola: ' + JSON.stringify(posts.map(p => p.body)));
    }

    // 8) intervalo sorteado entre mínimo e máximo (máximo 0 ou <= mínimo = fixo)
    {
        const { api } = loadMarketModule(Object.assign(base(), { marketEveryMin: 2, marketEveryMaxMin: 6 }), { items: ITEMS });
        assert(JSON.stringify(api.marketEveryRange()) === '{"min":2,"max":6}' && JSON.stringify(api.marketEveryRange({ marketEveryMin: 5, marketEveryMaxMin: 3 })) === '{"min":5,"max":5}' && JSON.stringify(api.marketEveryRange({ marketEveryMin: 0 })) === '{"min":3,"max":3}', 'faixa');
        for (let i = 0; i < 50; i++) { const ms = api.marketEveryMs(); assert(ms >= 2 * 60000 && ms <= 6 * 60000, 'sorteio dentro da faixa: ' + ms); }
        assert(api.marketEveryMs({ marketEveryMin: 4, marketEveryMaxMin: 0 }) === 4 * 60000, 'máximo 0 = fixo');
    }

    // 9) pedido em diamantes: saldo lido antes (GET /api/game/diamonds), só anúncios em DIAMONDS, reserva de diamonds, moeda no POST
    {
        const cfg = Object.assign(base(), { marketKeepDiamonds: 30, marketList: [{ item: 'Rare Candy', qty: 50, max: 12, cur: 'DIAMONDS', got: 0 }] });
        const listings = [
            { id: 'D1', kind: 'item', refId: 300, name: 'Rare Candy', price: 1, currency: 'GOLD', quantity: 500 },
            { id: 'D2', kind: 'item', refId: 300, name: 'Rare Candy', price: 10, currency: 'DIAMONDS', quantity: 20 },
            { id: 'D3', kind: 'item', refId: 300, name: 'Rare Candy', price: 15, currency: 'DIAMONDS', quantity: 20 },
        ];
        const { api, state } = loadMarketModule(cfg, { items: ITEMS, api: (url) => (url === '/api/game/diamonds' ? { diamonds: 100 } : url.startsWith('/api/game/market?') ? { listings, mine: [] } : { ok: true }) });
        api.marketOnBalls({ type: 'balls', counts: {}, gold: 999999 });
        await api.marketScan('teste');
        assert(state.calls[0].url === '/api/game/diamonds' && api.marketDiamonds === 100 - 70, 'leu o saldo antes e descontou: ' + api.marketDiamonds);
        const posts = state.calls.filter(c => c.url === '/api/game/market/action');
        assert(posts.length === 1 && posts[0].body.currency === 'DIAMONDS' && posts[0].body.price === 10 && posts[0].body.quantity === 7, 'ignora o anúncio em gold e o acima do preço; (100 − 30) / 10 = 7: ' + JSON.stringify(posts.map(p => p.body)));
        assert(cfg.marketList[0].got === 7 && api.marketGold === 999999, 'got 7; gold intacto');
        const of = api.marketLast.ofertas['rare candy|DIAMONDS|12'];
        assert(of.moeda === 'diamonds' && of.total === 2 && of.menor === 10 && of.dentro === 20, 'ofertas em diamonds: ' + JSON.stringify(of));
        assert(/\*\*7 Rare Candy\*\*/.test(state.hooks[0].content) && /7 × 10 diamonds = 70/.test(state.hooks[0].desc) && /Diamonds agora: 30/.test(state.hooks[0].desc), 'aviso em diamonds: ' + state.hooks[0].desc);
        assert(/diamonds 30 \(reserva 30\)/.test(api.marketStatus(cfg)), 'status com diamonds: ' + api.marketStatus(cfg));
        // sem pedido em diamantes não lê o saldo
        state.calls.length = 0;
        cfg.marketList = [{ item: 'Rare Candy', qty: 1, max: 5, cur: 'GOLD', got: 0 }];
        await api.marketScan('teste');
        assert(!state.calls.some(c => c.url === '/api/game/diamonds'), 'pedido em gold não lê diamonds');
    }

    // 10) "Últimas compras": compras e falhas entram (mais recente primeiro), ficam no localStorage e sobrevivem a uma carga nova; limpar apaga
    {
        const cfg = base();
        let fase = 'ok';
        const listings = [{ id: 'H1', kind: 'item', refId: 300, name: 'Rare Candy', price: 1000, currency: 'GOLD', quantity: 10 }];
        const { api, state } = loadMarketModule(cfg, { items: ITEMS, api: (url) => { if (url.startsWith('/api/game/market?')) return { listings, mine: [] }; if (fase === 'erro') throw new Error('Anúncio já vendido'); return { ok: true }; } });
        assert(api.marketHistory().length === 0, 'começa vazio');
        await api.marketScan('teste');
        fase = 'erro';
        cfg.marketList[0].got = 0;
        await api.marketScan('teste');
        const h = api.marketHistory();
        assert(h.length === 2 && h[0].qtd === 0 && /já vendido/.test(h[0].erro) && h[1].qtd === 10 && h[1].preco === 1000 && h[1].total === 10000 && h[1].moeda === 'gold' && h[1].at > 0, 'falha mais recente primeiro, compra depois: ' + JSON.stringify(h));
        const saved = JSON.parse(state.store.pgDiscordNotifyMarket);
        assert(saved.length === 2 && saved[1].item === 'Rare Candy', 'gravado no localStorage');
        const again = loadMarketModule(base(), { items: ITEMS, store: { pgDiscordNotifyMarket: state.store.pgDiscordNotifyMarket } });
        assert(again.api.marketHistory().length === 2, 'carga nova lê o histórico');
        again.api.marketHistClear();
        assert(again.api.marketHistory().length === 0 && JSON.parse(again.state.store.pgDiscordNotifyMarket).length === 0, 'limpar apaga e grava');
    }

    // 11) v3.53.4: lê category=All (bolas/pedras/TMs têm categoria própria na janela) e resolve nomes pelo `catalog` que o mercado
    //     devolve quando o items.json/BALL_NAMES não conhecem o nome (ex.: "Dusk Ball")
    {
        const cfg = base();
        cfg.marketList = [{ item: 'dusk ball', qty: 5, max: 400, cur: 'GOLD', got: 0 }];
        const listings = [{ id: 'st:ball:9:350:GOLD', ids: ['L1', 'L2'], sellers: 2, kind: 'ball', refId: 9, name: 'Dusk Ball', price: 350, currency: 'GOLD', quantity: 8, category: 'Poke Balls' }];
        const catalog = { items: [{ kind: 'item', refId: 300, name: 'Rare Candy' }], balls: [{ kind: 'ball', refId: 9, name: 'Dusk Ball' }], diamonds: { kind: 'diamonds', refId: 0, name: 'Diamonds' } };
        const { api, state } = loadMarketModule(cfg, { items: ITEMS, api: (url) => url.startsWith('/api/game/market?') ? { listings, mine: [], catalog } : { ok: true } });
        assert(api.marketResolve({ item: 'dusk ball' }) === null, 'antes da 1ª leitura o nome é desconhecido');
        await api.marketScan('teste');
        assert(state.calls[0].url === '/api/game/market?category=All', 'lê a categoria All: ' + state.calls[0].url);
        const r = api.marketResolve({ item: 'Dusk Ball' });
        assert(r && r.kind === 'ball' && r.refId === 9, 'o catálogo da leitura resolve o nome: ' + JSON.stringify(r));
        const of = api.marketLast.ofertas['dusk ball|GOLD|400'];
        assert(of && of.total === 1 && of.menor === 350 && of.dentro === 8, 'oferta vista na mesma leitura: ' + JSON.stringify(of));
        const posts = state.calls.filter(c => c.url === '/api/game/market/action');
        assert(posts.length === 1 && posts[0].body.kind === 'ball' && posts[0].body.refId === 9 && posts[0].body.quantity === 5 && JSON.stringify(posts[0].body.ids) === '["L1","L2"]', 'compra a bola pela pilha agrupada já na 1ª leitura: ' + JSON.stringify(posts.map(p => p.body)));
        assert(cfg.marketList[0].got === 5, 'got 5');
        const campos = state.logs.find(([k]) => k === 'mercado-campos');
        assert(campos && campos[1].porTipo.ball === 1 && JSON.stringify(campos[1].catalogo) === '["items","balls","diamonds"]', 'mercado-campos com porTipo e catalogo: ' + JSON.stringify(campos && campos[1]));
        // "_" vale como espaço e o token do boss (fora do items.json) resolve pelo catálogo do mercado
        api.marketNoteCatalog({ items: [{ kind: 'item', refId: 70000, name: 'Bronze Boss Token' }], balls: [] });
        const t = api.marketResolve({ item: 'bronze_boss_token' });
        assert(t && t.kind === 'item' && t.refId === 70000 && api.marketResolve({ item: 'Bronze Boss Token' }).refId === 70000 && api.marketResolve({ item: 'rare-candy' }).refId === 300, 'bronze_boss_token / rare-candy: ' + JSON.stringify(t));
    }

    // 12) v3.59.0: compra de item marca "esperando a família" (persistido fora do cfg); bola não; `marketFamilyEntries` lista os itens
    //     com reserva 0; `marketFamilyDeposited` zera; desligado (`marketToFamily: false`) nada disso vale
    {
        const cfg = Object.assign(base(), { marketToFamily: true });
        cfg.marketList = [{ item: 'Rare Candy', qty: 100, max: 5000, cur: 'GOLD', got: 0 }, { item: 'Ultra Ball', qty: 5, max: 400, cur: 'GOLD', got: 0 }, { item: 'rare candy', qty: 1, max: 100, cur: 'GOLD', got: 0 }];
        const listings = [{ id: 'L1', kind: 'item', refId: 300, name: 'Rare Candy', price: 4000, currency: 'GOLD', quantity: 10 }, { id: 'L2', kind: 'ball', refId: 4, name: 'Ultra Ball', price: 350, currency: 'GOLD', quantity: 5 }];
        const { api, state } = loadMarketModule(cfg, { items: ITEMS, api: (url) => url.startsWith('/api/game/market?') ? { listings, mine: [] } : { ok: true, bought: 5 } });
        assert(api.marketFamilyOn(cfg) && !api.marketFamilyWanted(), 'ligado, mas nada comprado ainda');
        assert(JSON.stringify(api.marketFamilyEntries(cfg)) === JSON.stringify([{ id: 300, name: 'Rare Candy', keep: 0 }]), 'só itens (bola fora), sem repetir id: ' + JSON.stringify(api.marketFamilyEntries(cfg)));
        assert(api.marketItemIds(cfg).has(300) && !api.marketItemIds(cfg).has(4), 'ids dos itens da lista');
        await api.marketScan('teste');
        assert(api.marketFamilyWanted() && Number(state.store.pgDiscordNotifyMarketFamily) > 0, 'compra de item feita: esperando a família (persistido): ' + JSON.stringify(state.store));
        assert(/vai para a família na próxima viagem/.test(api.marketStatus(cfg)), 'status: ' + api.marketStatus(cfg));
        api.marketFamilyDeposited();
        assert(!api.marketFamilyWanted() && !('pgDiscordNotifyMarketFamily' in state.store), 'guardado: nada pendente');
        // recarga com a compra pendente: continua pedindo
        const { api: b } = loadMarketModule(Object.assign(base(), { marketToFamily: true }), { items: ITEMS, store: { pgDiscordNotifyMarketFamily: String(Date.now() - 1000) } });
        assert(b.marketFamilyWanted(), 'pendência sobrevive à recarga');
        // só bola comprada: não pede a família
        const cb = Object.assign(base(), { marketToFamily: true, marketList: [{ item: 'Ultra Ball', qty: 5, max: 400, cur: 'GOLD', got: 0 }] });
        const { api: c } = loadMarketModule(cb, { items: ITEMS, api: (url) => url.startsWith('/api/game/market?') ? { listings, mine: [] } : { ok: true, bought: 5 } });
        await c.marketScan('teste');
        assert(cb.marketList[0].got === 5 && !c.marketFamilyWanted() && !c.marketFamilyOn(cb), 'bola comprada não vai para a família');
        // desligado
        const cd = Object.assign(base(), { marketToFamily: false });
        const { api: dd } = loadMarketModule(cd, { items: ITEMS, store: { pgDiscordNotifyMarketFamily: String(Date.now()) } });
        assert(!dd.marketFamilyOn(cd) && !dd.marketFamilyEntries(cd).length && !dd.marketFamilyWanted() && dd.marketKeepsItem(300), 'desligado: nada para a família e o item segue segurado');
    }

    // 13) v3.69.0 revenda em ciclo: compra o item em diamonds até o preço, falta diamond -> compra diamond em gold (só o que falta,
    //     só com lucro), compra mais item, anuncia a mochila 1 por POST (menos o que fica); nunca o próprio anúncio; item fora da venda
    {
        const items = ITEMS.concat([{ id: 70000, name: 'Bronze Boss Token', category: 'misc', npcPrice: 0 }]);
        const cfg = Object.assign(base(), { marketEnabled: false, marketList: [], marketFlipEnabled: true, marketFlipItem: 'bronze boss token', marketFlipBuyMax: 1, marketFlipSellPrice: 109999999, marketFlipDiamondMax: 7000000, marketFlipKeep: 1, marketKeepGold: 1000000 });
        const listings = [
            { id: 'T1', kind: 'item', refId: 70000, name: 'Bronze Boss Token', price: 1, currency: 'DIAMONDS', quantity: 5 },
            { id: 'T2', kind: 'item', refId: 70000, name: 'Bronze Boss Token', price: 2, currency: 'DIAMONDS', quantity: 50 },
            { id: 'T3', kind: 'item', refId: 70000, name: 'Bronze Boss Token', price: 120000000, currency: 'GOLD', quantity: 3, ids: ['T3', 'M1'] },
            { id: 'D1', kind: 'diamonds', refId: 0, name: 'Diamonds', price: 6999999, currency: 'GOLD', quantity: 10 },
            { id: 'D2', kind: 'diamonds', refId: 0, name: 'Diamonds', price: 9000000, currency: 'GOLD', quantity: 10 },
        ];
        const { api, state } = loadMarketModule(cfg, { items, api: (url, opts) => {
            if (url.startsWith('/api/game/market?')) return { listings, mine: [{ id: 'M1', quantity: 1, name: 'Bronze Boss Token', currency: 'GOLD' }] };
            if (url === '/api/game/diamonds') return { diamonds: 2 };
            if (url === '/api/game/shop') return { gold: 30000000 };
            if (url === '/api/game/depot') return { inventory: [{ id: 70000, name: 'Bronze Boss Token', quantity: 9 }] };
            return { ok: true };
        } });
        assert(api.marketFlipOn() && !api.marketOn() && api.marketFlipProfit() === Math.floor(109999999 * 0.97) - 7000000, 'ligado só o ciclo; lucro por unidade');
        assert(api.marketFlipKeepsItem(70000) && !api.marketFlipKeepsItem(300), 'item do ciclo fora da venda/guardar');
        api.marketTick();
        for (let i = 0; i < 20; i++) await new Promise(r => setImmediate(r));
        const posts = state.calls.filter(c => c.url === '/api/game/market/action').map(c => c.body);
        const buys = posts.filter(b => b.action === 'buy-stack'), sells = posts.filter(b => b.action === 'sell');
        assert(buys[0].kind === 'item' && buys[0].refId === 70000 && buys[0].currency === 'DIAMONDS' && buys[0].price === 1 && buys[0].quantity === 2, '1º: 2 tokens com os 2 diamonds: ' + JSON.stringify(buys[0]));
        assert(buys[1].kind === 'diamonds' && buys[1].currency === 'GOLD' && buys[1].price === 6999999 && buys[1].quantity === 3 && JSON.stringify(buys[1].ids) === '["D1"]', '2º: só os 3 diamonds que faltam (gold 30M − reserva 1M dá 4): ' + JSON.stringify(buys[1]));
        assert(buys[2].kind === 'item' && buys[2].quantity === 3 && buys[2].price === 1 && buys.length === 3, '3º: mais 3 tokens; nenhum a 2 💎 nem o diamond a 9M: ' + JSON.stringify(buys));
        assert(sells.length === 1 && sells.every(s => s.kind === 'item' && s.refId === 70000 && s.quantity === 8 && s.price === 119999999 && s.currency === 'GOLD'), 'v3.72.1: UM anúncio com os 8 (9 − 1 que fica), preço por unidade 120M (outro) − 1: ' + JSON.stringify(sells));
        const st = api.marketFlipLast;
        assert(st.anuncios === 8 && st.naMochila === 1 && st.meusAnuncios === 9 && st.menorVenda === 120000000 && st.menorItem === 1 && st.menorDiamond === 6999999 && st.precoVenda === 119999999, 'estado: ' + JSON.stringify(st));
        assert(state.hooks.some(h => /revenda de \*\*Bronze Boss Token\*\*/.test(h.content) && /Anunciou 8/.test(h.desc)), 'aviso: ' + JSON.stringify(state.hooks));
        assert(api.marketHistory().some(h => h.venda && h.qtd === 8 && h.total === 8 * 119999999) && /lucro ~/.test(api.marketFlipStatus(cfg)) && /anunciou 8/.test(api.marketFlipStatus(cfg)), 'histórico/status: ' + api.marketFlipStatus(cfg));
        // v3.71.0: o preço do painel é o mínimo; concorrente acima = ele − 1, no mínimo ou abaixo = o mínimo
        assert(api.marketFlipListPrice(109999999, null) === 109999999 && api.marketFlipListPrice(109999999, 120000000) === 119999999
            && api.marketFlipListPrice(109999999, 110000000) === 109999999 && api.marketFlipListPrice(109999999, 90000000) === 109999999, 'preço do anúncio');
        // sem lucro: não compra diamond, avisa
        const c2 = Object.assign({}, cfg, { marketFlipDiamondMax: 120000000 });
        const { api: b, state: s2 } = loadMarketModule(c2, { items, api: (url) => url.startsWith('/api/game/market?') ? { listings, mine: [] } : url === '/api/game/diamonds' ? { diamonds: 0 } : url === '/api/game/depot' ? { inventory: [] } : { ok: true } });
        await b.marketScan('teste');
        assert(!s2.calls.some(c => c.body && c.body.kind === 'diamonds') && /sem lucro/.test(b.marketFlipStatus(c2)), 'sem lucro: nada de diamond: ' + b.marketFlipStatus(c2));
        // v3.73.0: compra em gold até o teto (abaixo do mínimo − 3%) e anuncia pelo mais barato que SOBROU − 1
        const c5 = Object.assign({}, cfg, { marketFlipBuyMax: 0, marketFlipDiamondMax: 0, marketFlipSellPrice: 9000000, marketFlipBuyGold: 8000000, marketFlipKeep: 0 });
        const l5 = [
            { id: 'G1', kind: 'item', refId: 70000, name: 'Bronze Boss Token', price: 7900000, currency: 'GOLD', quantity: 2 },
            { id: 'G2', kind: 'item', refId: 70000, name: 'Bronze Boss Token', price: 9500000, currency: 'GOLD', quantity: 1 },
            { id: 'G3', kind: 'item', refId: 70000, name: 'Bronze Boss Token', price: 9600000, currency: 'GOLD', quantity: 4 },
        ];
        let bag5 = 0;
        const { api: e5, state: s5 } = loadMarketModule(c5, { items, api: (url, opts) => {
            if (url.startsWith('/api/game/market?')) return { listings: l5, mine: [] };
            if (url === '/api/game/diamonds') return { diamonds: 0 };
            if (url === '/api/game/shop') return { gold: 100000000 };
            if (url === '/api/game/depot') return { inventory: [{ id: 70000, quantity: bag5 }] };
            const b = JSON.parse(opts.body); if (b.action === 'buy-stack') bag5 += b.quantity; return { ok: true, bought: b.quantity };
        } });
        assert(e5.marketFlipOn(c5), 'só gold já liga o ciclo');
        await e5.marketScan('teste');
        const b5 = s5.calls.filter(x => x.body && x.body.action === 'buy-stack'), v5 = s5.calls.filter(x => x.body && x.body.action === 'sell');
        assert(b5.length === 1 && b5[0].body.currency === 'GOLD' && b5[0].body.price === 7900000 && b5[0].body.quantity === 2, 'compra só a pilha de 7,9M (9,5M passa do teto 8M): ' + JSON.stringify(b5.map(x => x.body)));
        assert(v5.length === 1 && v5[0].body.quantity === 2 && v5[0].body.price === 9499999, 'anuncia os 2 pelo que sobrou (9,5M) − 1, acima do mínimo 9M: ' + JSON.stringify(v5.map(x => x.body)));
        // teto acima do mínimo − 3% = não compra
        const c6 = Object.assign({}, c5, { marketFlipBuyGold: 9000000, marketFlipSellPrice: 8000000 });
        const { api: e6, state: s6 } = loadMarketModule(c6, { items, api: (url) => url.startsWith('/api/game/market?') ? { listings: l5, mine: [] } : url === '/api/game/diamonds' ? { diamonds: 0 } : url === '/api/game/shop' ? { gold: 100000000 } : url === '/api/game/depot' ? { inventory: [] } : { ok: true } });
        await e6.marketScan('teste');
        assert(s6.calls.filter(x => x.body && x.body.action === 'buy-stack').every(x => x.body.price <= Math.floor(8000000 * 0.97) - 1), 'nunca compra acima do mínimo − 3%: ' + JSON.stringify(s6.calls.map(x => x.body)));
        // anúncio recusado: para e registra
        const c3 = Object.assign({}, cfg, { marketFlipDiamondMax: 0, marketFlipKeep: 0 });
        const { api: c, state: s3 } = loadMarketModule(c3, { items, api: (url, opts) => url.startsWith('/api/game/market?') ? { listings: [], mine: [] } : url === '/api/game/diamonds' ? { diamonds: 0 } : url === '/api/game/depot' ? { inventory: [{ id: 70000, quantity: 3 }] } : { ok: false, error: 'Taxa insuficiente' } });
        await c.marketScan('teste');
        assert(s3.calls.filter(x => x.body && x.body.action === 'sell').length === 1 && /Taxa insuficiente/.test(c.marketFlipStatus(c3)) && c.marketHistory()[0].erro === 'Taxa insuficiente', 'recusa para no 1º: ' + c.marketFlipStatus(c3));
        // desligado: não segura o item nem lê
        const c4 = Object.assign({}, cfg, { marketFlipEnabled: false });
        const { api: d4, state: s4 } = loadMarketModule(c4, { items });
        d4.marketTick();
        assert(!d4.marketFlipKeepsItem(70000) && s4.calls.length === 0 && d4.marketFlipStatus(c4) === 'desligado', 'desligado');
    }

    // 14) v3.91.0 vendas: 1ª leitura só memoriza; venda nova avisa 1x (canal buy), compra no histórico não conta; o tique lê só com o aviso ligado
    {
        const hist = [{ id: 'h1', at: 1000, bought: false, name: 'Fire Stone', amount: 2, price: 50000, currency: 'GOLD' }, { id: 'h0', at: 900, bought: true, name: 'Rare Candy', amount: 1, price: 10, currency: 'GOLD' }];
        const cv = { marketEnabled: false, marketList: [], marketSoldAlert: true, mentionUserId: '' };
        const { api: v, state: sv } = loadMarketModule(cv, { items: ITEMS, api: (url) => url.startsWith('/api/game/market?') ? { listings: [], mine: [], history: hist } : {} });
        v.marketTick();
        await new Promise(r => setTimeout(r, 20));
        assert(sv.calls.length === 1 && sv.hooks.length === 0 && sv.logs.some(l => l[0] === 'mercado-vendas' && l[1].fase === 'base'), 'base sem aviso: ' + JSON.stringify(sv.logs.map(l => l[0])));
        hist.unshift({ id: 'h2', at: 2000, bought: false, name: 'Bronze Boss Token', amount: 3, price: 9000000, currency: 'GOLD' }, { id: 'h3', at: 2001, bought: true, name: 'Diamonds', amount: 5, price: 7000000, currency: 'GOLD' });
        const r1 = await v.marketScan('teste');
        assert(sv.hooks.length === 1 && sv.hooks[0].kind === 'buy' && /vendeu no Mercado Global \*\*3 Bronze Boss Token\*\*/.test(sv.hooks[0].content) && /3 × 9\.000\.000 gold = 27\.000\.000/.test(sv.hooks[0].desc) && /vendeu 3 Bronze Boss Token/.test(r1.msg), 'aviso da venda: ' + JSON.stringify(sv.hooks) + r1.msg);
        assert(v.marketHistory()[0].vendido && v.marketHistory()[0].qtd === 3, 'entra nas últimas compras como venda');
        await v.marketScan('teste');
        assert(sv.hooks.length === 1, 'não repete');
        // recarga: o visto fica no localStorage
        const { api: v2, state: sv2 } = loadMarketModule(cv, { items: ITEMS, store: sv.store, api: (url) => url.startsWith('/api/game/market?') ? { listings: [], mine: [], history: hist.concat([]).reverse().concat([{ id: 'h4', at: 3000, bought: false, name: 'Fire Stone', amount: 1, price: 5, currency: 'DIAMONDS' }]) } : {} });
        await v2.marketScan('teste');
        assert(sv2.hooks.length === 1 && /1 Fire Stone/.test(sv2.hooks[0].content) && /5 diamonds/.test(sv2.hooks[0].desc), 'depois da recarga só a venda nova: ' + JSON.stringify(sv2.hooks));
        // desligado: não lê nem avisa
        const { api: v3, state: sv3 } = loadMarketModule(Object.assign({}, cv, { marketSoldAlert: false }), { items: ITEMS, api: () => ({ listings: [], mine: [], history: hist }) });
        v3.marketTick();
        assert(sv3.calls.length === 0 && v3.marketSoldCheck(hist, 't').length === 0, 'desligado');
    }

    // 15) v3.102.0: "tudo item preço moeda" = sem limite de quantidade; nunca conclui; só a reserva segura; sem saldo lido não compra
    {
        const e = api15parse('tudo Bronze Boss Token 8m gold');
        function api15parse(l) { return loadMarketModule(base(), { items: ITEMS }).api.parseMarketLine(l); }
        assert(e && e.all === true && e.qty === 0 && e.max === 8000000 && e.cur === 'GOLD' && e.item === 'Bronze Boss Token', 'linha tudo: ' + JSON.stringify(e));
        assert(api15parse('sempre rare candy 5 diamantes').all === true && !api15parse('3 rare candy 5 gold').all, 'sempre vale; número segue com limite');
        const cfg = Object.assign(base(), { marketKeepGold: 1000, marketList: [{ item: 'Rare Candy', qty: 0, all: true, max: 500, cur: 'GOLD', got: 0 }] });
        let gold = 6000;
        const listings = [{ id: 'T1', kind: 'item', refId: 300, name: 'Rare Candy', price: 400, currency: 'GOLD', quantity: 5 }, { id: 'T2', kind: 'item', refId: 300, name: 'Rare Candy', price: 500, currency: 'GOLD', quantity: 50 }, { id: 'T3', kind: 'item', refId: 300, name: 'Rare Candy', price: 501, currency: 'GOLD', quantity: 9 }];
        const posts = [];
        const { api, state } = loadMarketModule(cfg, { items: ITEMS, api: (url, opts) => {
            if (url.startsWith('/api/game/market?')) return { listings, mine: [] };
            if (url === '/api/game/shop') { if (gold == null) throw new Error('fora'); return { gold }; }
            if (url === '/api/game/market/action') { const b = JSON.parse(opts.body); posts.push(b); gold -= b.quantity * b.price; return { ok: true, bought: b.quantity }; }
            return {};
        } });
        assert(api.marketList(cfg).length === 1 && api.marketPending(cfg).length === 1 && /^tudo Rare Candy 500 gold$/.test(api.marketLineText(cfg.marketList[0])), 'pedido sem limite vale e volta como texto');
        await api.marketScan('teste');
        // 6000 - reserva 1000 = 5000: 5 a 400 (2000) + 6 a 500 (3000); o de 501 fica
        assert(posts.length === 2 && posts[0].quantity === 5 && posts[0].price === 400 && posts[1].quantity === 6 && posts[1].price === 500, 'compra tudo dentro do preço até a reserva: ' + JSON.stringify(posts));
        assert(cfg.marketList[0].got === 11 && api.marketPending(cfg).length === 1 && !api.marketEntryDone(cfg.marketList[0]), 'nunca conclui');
        gold = 100000;
        await api.marketScan('teste');
        assert(posts.length === 4 && posts[3].quantity === 50 && cfg.marketList[0].got === 66, 'leitura seguinte segue comprando: ' + JSON.stringify(posts.slice(2)));
        assert(state.logs.some(l => l[0] === 'mercado-compra' && /sem limite/.test(l[1].total)), 'log diz sem limite');
        // v3.103.1: a linha do pedido que gerou a compra fica no log, nas últimas compras e no aviso
        assert(state.logs.some(l => l[0] === 'mercado-compra' && l[1].linha === 'tudo Rare Candy 500 gold'), 'log traz a linha do pedido');
        assert(api.marketHistory()[0].linha === 'tudo Rare Candy 500 gold', 'últimas compras trazem a linha: ' + JSON.stringify(api.marketHistory()[0]));
        assert(/pedido da lista: "tudo Rare Candy 500 gold"/.test(state.hooks[0].desc), 'aviso traz a linha: ' + state.hooks[0].desc);
        // saldo desconhecido: não compra
        const cfg2 = Object.assign(base(), { marketList: [{ item: 'Rare Candy', qty: 0, all: true, max: 500, cur: 'GOLD', got: 0 }] });
        const m2 = loadMarketModule(cfg2, { items: ITEMS, api: (url) => { if (url.startsWith('/api/game/market?')) return { listings, mine: [] }; if (url === '/api/game/shop') throw new Error('fora'); return { ok: true }; } });
        await m2.api.marketScan('teste');
        assert(cfg2.marketList[0].got === 0 && m2.api.marketLast.ofertas['rare candy|GOLD|500|tudo'].semSaldo === true, 'sem saldo lido não compra: ' + JSON.stringify(m2.api.marketLast.ofertas));
    }

    // 16) v3.103.0: "tudo Diamantes 12m gold" compra anúncio kind 'diamonds' em gold com o refId do anúncio; em diamantes é erro
    {
        const cfg = Object.assign(base(), { marketList: [{ item: 'Diamantes', qty: 0, all: true, max: 12000000, cur: 'GOLD', got: 0 }] });
        let gold = 30000000;
        const listings = [{ id: 'D1', kind: 'diamonds', refId: 0, name: 'Diamonds', price: 7000000, currency: 'GOLD', quantity: 3 }, { id: 'D2', kind: 'diamonds', refId: 0, name: 'Diamonds', price: 13000000, currency: 'GOLD', quantity: 3 }, { id: 'X', kind: 'item', refId: 300, name: 'Rare Candy', price: 1, currency: 'GOLD', quantity: 3 }];
        const posts = [];
        const { api } = loadMarketModule(cfg, { items: ITEMS, api: (url, opts) => {
            if (url.startsWith('/api/game/market?')) return { listings, mine: [] };
            if (url === '/api/game/shop') return { gold };
            if (url === '/api/game/market/action') { const b = JSON.parse(opts.body); posts.push(b); gold -= b.quantity * b.price; return { ok: true, bought: b.quantity }; }
            return {};
        } });
        await api.marketScan('teste');
        assert(posts.length === 1 && posts[0].kind === 'diamonds' && posts[0].refId === 0 && posts[0].quantity === 3 && posts[0].price === 7000000 && posts[0].currency === 'GOLD', 'compra diamante dentro do preço: ' + JSON.stringify(posts));
        assert(cfg.marketList[0].got === 3 && !api.marketKeepsItem(0), 'contou e não vira item protegido');
        cfg.marketList = [{ item: 'diamantes', qty: 5, max: 10, cur: 'DIAMONDS', got: 0 }];
        await api.marketScan('teste');
        assert(posts.length === 1 && /só se compra com gold/.test(api.marketLast.ofertas['diamantes|DIAMONDS|10'].erro), 'diamante em diamantes é erro');
    }

    console.log('market.test.js OK');
})().catch(e => { console.error(e); process.exit(1); });

// Viagem à cidade para vender/comprar (v3.14.0). Rodar: node test/trip.test.js
const { loadTripModule, assert } = require('./harness');

const MIN = 60 * 1000;

(async () => {
    // 1) pedidos acumulam; o tique faz UMA viagem com tudo: sai da hunt, a tela viaja (set-city), tarefas em ordem, volta
    {
        const { api, state } = loadTripModule({ tripCity: 'cerulean', tripMinGapMin: 3 }, { huntSlug: 'pidgey' });
        state.onTeleport = () => api.tripOnSetCity();           // a tela viajou e mandou set-city
        api.tripRequest('itens', { wanted: [39, 120], hunt: 'pidgey' }, 'intervalo');
        api.tripRequest('pokes', null, 'intervalo');
        api.tripRequest('bolas', { id: 4, qty: 0, min: 1 }, 'acabou');
        api.tripRequest('itens', { wanted: [39, 120], hunt: 'pidgey' }, 'de novo');
        assert(api.tripNeeds.size === 3 && /sai no próximo minuto/.test(api.tripStatus().title), 'pedidos acumulados: ' + api.tripStatus().title);
        await api.tripTick();
        assert(state.sent.length === 1 && state.sent[0].type === 'leave-hunt', 'saiu da hunt (só leave-hunt; set-city foi a tela)');
        assert(state.nudges.length === 1 && state.nudges[0].type === 'field-teleport-city' && state.nudges[0].synthetic, 'teleporte sintético para a tela');
        assert(state.tasks.map(t => t[0]).join(',') === 'itens,pokes,bolas', 'tarefas na ordem: ' + state.tasks.map(t => t[0]));
        assert(state.tasks[0][1].manual === true && state.tasks[0][1].wanted.join(',') === '39,120' && state.tasks[0][1].hunt === 'pidgey', 'venda de itens com a lista congelada da hunt');
        assert(state.tasks[2][1].id === 4 && state.tasks[2][1].qty === 0, 'compra de bolas com os dados do pedido');
        assert(state.switches.length === 1 && state.switches[0].slug === 'pidgey' && state.switches[0].origem === 'viagem', 'voltou para pidgey via switchHunt viagem');
        assert(!api.tripRunning && api.tripNeeds.size === 0 && api.lastTripInfo.tarefas.every(t => t.ok), 'viagem concluída: ' + JSON.stringify(api.lastTripInfo));
        assert(state.logs.some(l => l[0] === 'viagem' && l[1].fase === 'cidade' && l[1].pelaTela === true) && state.logs.some(l => l[0] === 'viagem' && l[1].fase === 'fim'), 'log da ida e do fim');
        assert(/Última .*drops ✔ · Pokémon ✔ · bolas ✔/.test(api.tripStatus().sub), 'status depois: ' + api.tripStatus().sub);
    }

    // 2) a tela não viajou em 10 s: o script manda set-city sozinho
    {
        const { api, state, clock } = loadTripModule({ tripCity: 'pewter' }, { huntSlug: 'pidgey' });
        const t0 = clock.now;
        api.tripRequest('pokes');
        await api.tripTick();
        assert(state.sent.map(o => o.type).join(',') === 'leave-hunt,set-city' && state.sent[1].slug === 'pewter', 'set-city manual na cidade escolhida: ' + JSON.stringify(state.sent));
        assert(clock.now - t0 >= 10 * 1000, 'esperou os 10 s antes');
        assert(state.logs.some(l => l[0] === 'viagem' && l[1].fase === 'cidade' && l[1].pelaTela === false), 'log diz que a tela não viajou');
    }

    // 3) intervalo mínimo entre viagens; e nada crítico em andamento
    {
        const { api, state, clock } = loadTripModule({ tripMinGapMin: 3 }, { huntSlug: 'pidgey' });
        api.tripRequest('pokes'); await api.tripTick();
        assert(state.switches.length === 1, '1ª viagem');
        api.tripRequest('itens', { wanted: [1], hunt: 'pidgey' });
        await api.tripTick();
        assert(state.switches.length === 1 && api.tripNeeds.size === 1, 'dentro de 3 min não viaja (pedido urgente espera o intervalo mínimo)');
        clock.now += 3 * MIN + 1000;
        await api.tripTick();
        assert(state.switches.length === 2 && api.tripNeeds.size === 0, 'passado o intervalo viaja');
    }
    {
        const { api, state } = loadTripModule({}, { huntSlug: 'pidgey', huntSwitch: { slug: 'x' } });
        api.tripRequest('pokes'); await api.tripTick();
        assert(state.switches.length === 0 && api.tripNeeds.size === 1, 'troca de hunt em andamento: espera');
    }

    // 4) já na cidade (ou sem hunt): faz as tarefas sem sair nem voltar
    {
        const { api, state } = loadTripModule({}, { huntSlug: 'cerulean' });
        api.tripRequest('pokes'); await api.tripTick();
        assert(state.sent.length === 0 && state.nudges.length === 0 && state.tasks.length === 1 && state.switches.length === 0, 'na cidade: só as tarefas');
        assert(api.lastTripInfo.volta === null, 'sem hunt para voltar');
    }

    // 5) para onde voltar: hunt atual > alvo da rota de captura > etapa da rota > última hunt vista
    {
        const { api } = loadTripModule({}, { huntSlug: 'cerulean', catchTarget: { slug: 'abra' }, routeStep: { slug: 'dratini' }, lastRealHunt: 'larvitar' });
        assert(api.tripReturnSlug() === 'abra', 'alvo da captura');
        const { api: b } = loadTripModule({}, { huntSlug: null, routeStep: { slug: 'dratini' }, lastRealHunt: 'larvitar' });
        assert(b.tripReturnSlug() === 'dratini', 'etapa da rota');
        const { api: c } = loadTripModule({}, { huntSlug: null, lastRealHunt: 'larvitar' });
        assert(c.tripReturnSlug() === 'larvitar', 'última hunt vista');
    }

    // 6) tarefa que falha não impede as outras nem a volta; o resultado mostra quem falhou
    {
        const { api, state } = loadTripModule({}, { huntSlug: 'pidgey', itens: { ok: false, motivo: 'nada acima da reserva para vender' } });
        state.onTeleport = () => api.tripOnSetCity();
        const r = await api.cityTrip('manual: itens+pokes', api.tripTasksFor([['itens', { dados: { wanted: [1], hunt: 'pidgey' } }], ['pokes', {}]]));
        assert(!r.ok && r.tarefas[0].ok === false && /reserva/.test(r.tarefas[0].motivo) && r.tarefas[1].ok === true, 'resultado por tarefa: ' + JSON.stringify(r.tarefas));
        assert(state.switches.length === 1 && r.volta === 'pidgey', 'voltou mesmo assim');
        assert(api.tripCity() === 'cerulean', 'cidade padrão');
    }

    // 7) carona: viagem pedida pelos Pokémon leva os itens marcados e as bolas baixas junto
    {
        const { api, state } = loadTripModule({ sellEnabled: true, pokeSellEnabled: true, autoBuy: true }, { huntSlug: 'pidgey', wantedNow: [39], ballId: 4, ballQty: 0, ballsMin: 1 });
        api.tripRequest('pokes'); await api.tripTick();
        assert(state.tasks.map(t => t[0]).sort().join(',') === 'bolas,itens,pokes', 'carona levou itens e bolas: ' + state.tasks.map(t => t[0]));
        assert(state.tasks.find(t => t[0] === 'itens')[1].wanted == null && state.tasks.find(t => t[0] === 'itens')[1].hunt === 'pidgey', 'itens sem lista congelada: a cidade decide pela mochila real (v3.55.0)');
    }

    // 8) relógio único: sem nada a fazer no horário, só sorteia o próximo; com drops marcados, viaja; bola zerada é urgente
    {
        const init = { huntSlug: 'pidgey', wantedNow: [] };
        const { api, state, clock, cfg } = loadTripModule({ sellEnabled: true, tripEveryMin: 10, tripEveryMaxMin: 15 }, init);
        state.onTeleport = () => api.tripOnSetCity();
        for (let i = 0; i < 30; i++) { const ms = api.drawTripDelay(); assert(ms >= 10 * MIN && ms <= 15 * MIN, 'sorteio fora da faixa: ' + ms); }
        api.restartTripCycle();
        await api.tripTick();
        assert(state.switches.length === 0 && state.sent.length === 0, 'antes da hora: nada');
        assert(/Próxima viagem à cidade em 1[0-5] min/.test(api.tripStatus().title) && /Nada para levar/.test(api.tripStatus().sub), 'faixa: ' + JSON.stringify(api.tripStatus()));
        clock.now += 16 * MIN;
        const t1 = api.lastTripAt;
        await api.tripTick();
        assert(state.switches.length === 0 && api.lastTripAt > t1 && state.logs.some(l => l[0] === 'viagem-vazia'), 'na hora sem nada: só sorteia o próximo, não sai da hunt');
        init.wantedNow = [39, 120];
        cfg.sellItems = { 39: { keep: 0 }, 120: { keep: 0 } };   // v3.55.0: a carga vem de sellCandidates (stub pelo init.wantedNow), não da hunt
        assert(/Vai levar: 2 drops/.test(api.tripStatus().sub), 'faixa mostra o que vai levar: ' + api.tripStatus().sub);
        clock.now += 16 * MIN;
        await api.tripTick();
        assert(state.switches.length === 1 && state.tasks.map(t => t[0]).join(',') === 'itens', 'na hora com drops: viajou e vendeu');
        assert(state.logs.some(l => l[0] === 'viagem' && l[1].fase === 'fim' && /relógio/.test(l[1].motivo)), 'motivo relógio');
        // bola zerada: urgente, não espera o relógio (só o intervalo mínimo de 3 min)
        clock.now += 1 * MIN;
        api.tripRequest('bolas', { id: 4, qty: 0, min: 1 }, 'acabou');
        await api.tripTick();
        assert(state.switches.length === 1, 'urgente dentro de 3 min da última viagem: espera');
        clock.now += 3 * MIN;
        await api.tripTick();
        assert(state.switches.length === 2 && state.tasks.slice(1).map(t => t[0]).sort().join(',') === 'bolas,itens', 'urgente foi antes do relógio e levou os drops de carona');
    }

    // v3.21.0: poção/revive abaixo do limite pede viagem e vai de carona na do relógio; a faixa mostra a compra
    {
        const low = [{ key: 'heal', itemId: 202, name: 'Ultra Potion', min: 50, qty: 200, have: 3 }];
        const { api, state, clock } = loadTripModule({ tripCity: 'cerulean', tripMinGapMin: 3 }, { huntSlug: 'pidgey', supplyLow: low });
        assert(/comprar 200 Ultra Potion/.test(api.tripStatus().sub), 'faixa: ' + api.tripStatus().sub);
        api.tripRequest('suprimentos', null, 'Ultra Potion com 3');
        clock.now += 4 * MIN;
        await api.tripTick();
        assert(state.tasks.map(t => t[0]).join(',') === 'suprimentos', 'tarefa suprimentos: ' + state.tasks.map(t => t[0]));
        assert(/poções\/revives ✔/.test(api.tripStatus().sub), 'status depois: ' + api.tripStatus().sub);
        clock.now = api.tripDueAt() + 1;
        await api.tripTick();
        assert(state.tasks.length === 2 && state.tasks[1][0] === 'suprimentos', 'relógio: vai de carona');
    }

    // v3.27.1: lista `pokes` nunca lida (o jogo não responde ao pokes-get na hunt): a viagem do relógio leva a tarefa de
    // Pokémon só para ler a lista na cidade; com a lista já lida e sem candidatos, não leva.
    {
        const { api, state, clock } = loadTripModule({ pokeSellEnabled: true, sellEnabled: true, tripMinGapMin: 3 }, { huntSlug: 'pidgey', wantedNow: [39], pokesUnread: true });
        clock.now = api.tripDueAt() + 1;
        await api.tripTick();
        assert(state.tasks.map(t => t[0]).sort().join(',') === 'itens,pokes', 'lista nunca lida: viagem leva a tarefa de Pokémon: ' + state.tasks.map(t => t[0]));
        assert(state.logs.some(l => l[0] === 'viagem' && l[1].fase === 'cidade' && l[1].tarefas.includes('pokes')), 'log da ida com pokes');
    }
    {
        const { api, state, clock } = loadTripModule({ pokeSellEnabled: true, sellEnabled: true, tripMinGapMin: 3 }, { huntSlug: 'pidgey', wantedNow: [39], pokesUnread: false });
        clock.now = api.tripDueAt() + 1;
        await api.tripTick();
        assert(state.tasks.map(t => t[0]).join(',') === 'itens', 'lista lida e sem candidatos: não leva Pokémon: ' + state.tasks.map(t => t[0]));
    }

    // v3.27.2: lista nunca lida e venda de Pokémon DESLIGADA (ex.: só evolução): tarefa `time` lê a lista sem vender;
    // a faixa avisa; jogo mudo = tarefa falha com motivo
    {
        const { api, state, clock } = loadTripModule({ evolveEnabled: true, tripMinGapMin: 3 }, { huntSlug: 'pidgey', pokesWanted: true });
        assert(/ler o time/.test(api.tripStatus().sub), 'faixa avisa a leitura: ' + api.tripStatus().sub);
        clock.now = api.tripDueAt() + 1;
        await api.tripTick();
        assert(state.tasks.map(t => t[0]).join(',') === 'time', 'tarefa time sozinha (sem venda): ' + state.tasks.map(t => t[0]));
        assert(api.lastTripInfo.tarefas[0].ok === true && /ler o time ✔/.test(api.tripStatus().sub), 'leu: ' + api.tripStatus().sub);
    }
    {
        const { api, state, clock } = loadTripModule({ evolveEnabled: true, tripMinGapMin: 3 }, { huntSlug: 'pidgey', pokesWanted: true, pokesReply: false });
        clock.now = api.tripDueAt() + 1;
        await api.tripTick();
        assert(api.lastTripInfo.tarefas[0].ok === false && /não respondeu/.test(api.lastTripInfo.tarefas[0].motivo), 'jogo mudo: ' + JSON.stringify(api.lastTripInfo.tarefas));
    }

    // v3.36.3: a tela volta para a hunt NO MEIO da viagem (conta2, 12/10/2026 23:12Z): antes da próxima tarefa o script sai de novo
    {
        const init = { huntSlug: null, lastRealHunt: 'pidgey' };
        const { api, state } = loadTripModule({ tripCity: 'cerulean', tripMinGapMin: 3 }, init);
        state.onTeleport = () => api.tripOnSetCity();
        Object.defineProperty(init, 'itens', { get() { api.setHunt('pidgey'); return { ok: true, total: 1, ganho: 10 }; } });   // durante a venda a tela entrou na hunt
        api.tripRequest('itens', { wanted: [39], hunt: null }, 'x');
        api.tripRequest('bolas', { id: 4, qty: 0, min: 1 }, 'acabou');
        await api.tripTick();
        assert(state.tasks.map(t => t[0]).join(',') === 'itens,bolas', 'as duas tarefas rodaram: ' + state.tasks.map(t => t[0]));
        assert(state.sent.filter(o => o.type === 'leave-hunt').length === 1 && state.nudges.length === 1, 'saiu da hunt de novo antes da 2ª tarefa (começou na cidade): ' + JSON.stringify(state.sent));
        assert(state.logs.some(l => l[0] === 'viagem-hunt-no-meio' && l[1].tarefa === 'bolas' && l[1].slug === 'pidgey'), 'log viagem-hunt-no-meio');
        assert(api.lastTripInfo.tarefas.every(t => t.ok) && state.switches.length === 1 && state.switches[0].slug === 'pidgey', 'terminou e voltou para a última hunt');
        // sem volta para a hunt no meio: não sai de novo
        const { api: b, state: sb } = loadTripModule({ tripMinGapMin: 3 }, { huntSlug: 'pidgey' });
        sb.onTeleport = () => b.tripOnSetCity();
        b.tripRequest('itens', { wanted: [39], hunt: 'pidgey' }, 'x');
        b.tripRequest('bolas', { id: 4, qty: 0, min: 1 }, 'acabou');
        await b.tripTick();
        assert(sb.sent.filter(o => o.type === 'leave-hunt').length === 1 && !sb.logs.some(l => l[0] === 'viagem-hunt-no-meio'), 'viagem normal: um leave-hunt só');
    }

    // v3.59.0: compra do Mercado Global esperando a família = carona 'guardar' e viagem SÓ para guardar quando o relógio vence
    {
        const { api, state, clock } = loadTripModule({ tripCity: 'cerulean', tripEveryMin: 10, tripMinGapMin: 3 }, { huntSlug: 'pidgey', depositWanted: true, marketFamily: true });
        state.onTeleport = () => api.tripOnSetCity();
        api.restartTripCycle();   // como na carga do script: o relógio começa agora
        const load = api.tripLoad();
        assert(load.mercado === true && !load.nada && /guardar na família o comprado no Mercado Global/.test(api.tripLoadText(load)), 'carga da viagem mostra o comprado: ' + api.tripLoadText(load));
        await api.tripTick();
        assert(!state.tasks.length && !state.sent.length, 'relógio não venceu: não viaja só por isso');
        clock.now = api.tripDueAt() + 1;
        await api.tripTick();
        assert(state.tasks.map(t => t[0]).join(',') === 'guardar', 'viagem só com o guardar: ' + state.tasks.map(t => t[0]));
        assert(state.switches.length === 1 && state.switches[0].slug === 'pidgey', 'voltou para a hunt');
        // sem compra pendente e sem outra tarefa: o guardar sozinho não gera viagem (como antes)
        const { api: b, state: sb, clock: cb } = loadTripModule({ tripCity: 'cerulean', tripEveryMin: 10 }, { huntSlug: 'pidgey', depositWanted: true, marketFamily: false });
        b.restartTripCycle();
        cb.now = b.tripDueAt() + 1;
        await b.tripTick();
        assert(!sb.tasks.length && !sb.sent.length, 'nada a levar: fica na hunt');
        // com outra tarefa, o guardar continua sendo a última
        const { api: c, state: sc } = loadTripModule({ tripCity: 'cerulean', tripMinGapMin: 3 }, { huntSlug: 'pidgey', depositWanted: true, marketFamily: true });
        sc.onTeleport = () => c.tripOnSetCity();
        c.tripRequest('bolas', { id: 4, qty: 0, min: 1 }, 'acabou');
        await c.tripTick();
        assert(sc.tasks.map(t => t[0]).join(',') === 'bolas,guardar', 'bolas e depois guardar: ' + sc.tasks.map(t => t[0]));
    }

    // v3.86.6: boss na conta = a viagem não sai (Auto Boss do jogo, começando, ou arena *_boss feita na mão)
    {
        const { api, state } = loadTripModule({ tripMinGapMin: 3 }, { huntSlug: 'pidgey' });
        state.boss = 'Auto Boss do jogo em andamento (Giant Cruel, luta 3/100)';
        api.tripRequest('bolas', { id: 4, qty: 0, min: 1 }, 'acabou');
        await api.tripTick();
        assert(!state.tasks.length && !state.sent.length && state.logs.some(l => l[0] === 'viagem-espera' && /Auto Boss/.test(l[1].motivo)), 'Auto Boss rodando: espera');
        state.boss = null;
        await api.tripTick();
        assert(state.tasks.map(t => t[0]).join(',') === 'bolas', 'boss acabou: a viagem sai');

        const { api: b, state: sb } = loadTripModule({ tripMinGapMin: 3 }, { huntSlug: 'cruel_boss' });
        b.tripRequest('bolas', { id: 4, qty: 0, min: 1 }, 'acabou');
        await b.tripTick();
        assert(!sb.tasks.length && !sb.sent.length && sb.logs.some(l => l[0] === 'viagem-espera' && /luta de boss em andamento \(cruel_boss\)/.test(l[1].motivo)), 'arena _boss na mão: espera');

        // boss começou NO MEIO da viagem (na cidade): para as tarefas seguintes e não volta para a hunt (enter-hunt mataria a sessão)
        const { api: c, state: sc } = loadTripModule({ tripMinGapMin: 3 }, { huntSlug: 'pidgey' });
        sc.onTeleport = () => c.tripOnSetCity();
        sc.onItens = () => { sc.boss = 'Auto Boss começando (esperando o jogo confirmar)'; };
        c.tripRequest('itens', { wanted: [39], hunt: 'pidgey' }, 'x');
        c.tripRequest('bolas', { id: 4, qty: 0, min: 1 }, 'acabou');
        await c.tripTick();
        assert(sc.tasks.map(t => t[0]).join(',') === 'itens', 'parou depois da tarefa em que o boss começou: ' + sc.tasks.map(t => t[0]));
        assert(!sc.switches.length && c.lastTripInfo.volta === null, 'não voltou para a hunt');
        assert(sc.logs.some(l => l[0] === 'viagem-boss-no-meio' && l[1].tarefa === 'bolas') && !c.tripRunning, 'log viagem-boss-no-meio e viagem encerrada');
    }

    console.log('OK trip.test — pedidos juntos numa viagem, ida pela tela ou manual, intervalo, cidade, volta, falhas e viagem só para guardar');
})().catch(e => { console.error(e); process.exit(1); });

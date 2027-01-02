// Dungeons (v3.68.0): corridas Solo seguidas enquanto houver chave dos tipos marcados (ordem Bronze → Silver → Golden → Crystal desde a v3.101.5),
// baú escolhido na hora, chaves tiradas da família quando a mochila zera e volta para a hunt quando não sobra chave nenhuma.
// Rodar: node test/dungeon.test.js
const { loadDungeonModule, assert } = require('./harness');

const BRONZE = 21287, SILVER = 21288, GOLDEN = 21289;
const starts = (state) => state.calls.filter(c => c.body && c.body.action === 'start').length;
const lastCreate = (state) => [...state.calls].reverse().find(c => c.body && (c.body.action === 'create' || c.body.action === 'update'))?.body;

(async () => {
    // 1) desligado: não lê nada
    {
        const { api, state } = loadDungeonModule({ dungeonEnabled: false }, { huntSlug: 'rhyhorn', game: { keys: { [BRONZE]: 2 } } });
        await api.dgTick();
        assert(state.calls.length === 0, '1: desligado não lê');
        assert(api.dgStatus() === 'desligado', '1: status desligado');
    }

    // 2) ciclo completo só com Bronze: sai da hunt, cura, cria+começa; baú; 2ª corrida; família; volta
    {
        const { api, state } = loadDungeonModule({}, { huntSlug: 'rhyhorn', game: { keys: { [BRONZE]: 2, [SILVER]: 1 }, family: { [BRONZE]: 3, [SILVER]: 5 } } });
        await api.dgTick();
        assert(state.sent.some(m => m.type === 'leave-hunt'), '2: saiu da hunt');
        assert(state.sent.some(m => m.type === 'joy-heal'), '2: curou antes');
        const c1 = lastCreate(state);
        assert(c1 && c1.action === 'create' && c1.dungeonKey === 'fogo' && c1.tab === 'kanto' && c1.difficulty === 'bronze' && c1.mode === 'solo', '2: create Solo Bronze na Shiny Ponyta em Kanto: ' + JSON.stringify(c1));
        assert(starts(state) === 1, '2: 1 start');
        assert(api.dgCycle && api.dgCycle.from === 'rhyhorn', '2: ciclo lembra a hunt de origem');
        assert(api.dgBusy() && /corrida/.test(api.dgBusyReason()), '2: ocupado na corrida');
        assert(api.dgRunActive(), '2: corrida ativa segura Invasão/Raid');
        // corrida rodando: o tique só espera
        await api.dgTick();
        assert(starts(state) === 1, '2: não começa outra com corrida rodando');
        // vitória: escolhe o baú 0, conta, começa a 2ª
        state.endRun('win');
        await api.dgTick();
        const chest = state.calls.find(c => c.body && c.body.action === 'chest');
        assert(chest && chest.body.index === 0 && chest.body.runId === 'run1', '2: abriu o baú 0 da run1');
        assert(api.dgCycle.runs === 1 && api.dgCycle.wins === 1 && api.dgCycle.chests.Sapphire === 120, '2: contou a vitória e o baú: ' + JSON.stringify(api.dgCycle));
        assert(starts(state) === 2, '2: 2ª corrida (a Silver ficou: só Bronze marcada)');
        assert(lastCreate(state).difficulty === 'bronze', '2: 2ª também Bronze');
        // derrota: sem baú; mochila sem Bronze → tira as 3 da família (não as Silver) e começa
        state.endRun('wipe');
        await api.dgTick();
        assert(state.withdraws.length === 1 && state.withdraws[0].itemId === BRONZE && state.withdraws[0].quantity === 3, '2: tirou só as 3 Bronze da família: ' + JSON.stringify(state.withdraws));
        assert(starts(state) === 3, '2: 3ª corrida com a chave da família');
        assert(api.dgCycle.runs === 2 && api.dgCycle.wins === 1, '2: derrota contada');
        // gasta o resto (mais 2) e acaba
        state.endRun('win'); await api.dgTick();
        state.endRun('win'); await api.dgTick();
        assert(starts(state) === 5, '2: 5 corridas no total');
        state.endRun('win'); await api.dgTick();
        assert(!api.dgCycle, '2: ciclo encerrado sem chaves');
        const sw = state.switches.find(s => s.origem === 'dungeon-volta');
        assert(sw && sw.slug === 'rhyhorn', '2: voltou para a hunt de origem: ' + JSON.stringify(state.switches));
        const fim = state.hooks.find(h => /acabaram as chaves/.test(h.content));
        assert(fim && /5 corridas/.test(fim.content), '2: avisou o fim do ciclo: ' + JSON.stringify(state.hooks.map(h => h.content)));
        assert(!state.hooks.some(h => h.meta && h.meta.evento === 'dungeon-fim'), '2: sem aviso por corrida (desligado)');
        assert(!api.dgBusy(), '2: livre depois de voltar');
    }

    // 3) ordem de gasto (v3.101.5): todas marcadas → Bronze antes de Silver antes de Golden; dungeon escolhida por categoria
    {
        const { api, state } = loadDungeonModule({ dungeonKeys: { bronze: true, silver: true, golden: true, crystal: true }, dungeonPick: { silver: 'dz_bisharp', golden: 'dz_mega_absol' }, dungeonAlertRun: true },
            { huntSlug: 'rhyhorn', game: { keys: { [BRONZE]: 1, [SILVER]: 1, [GOLDEN]: 1 } } });
        await api.dgTick();
        assert(lastCreate(state).difficulty === 'bronze', '3: Bronze primeiro');
        state.endRun('win'); await api.dgTick();
        assert(lastCreate(state).difficulty === 'silver' && lastCreate(state).dungeonKey === 'dz_bisharp', '3: depois Silver (Bisharp)');
        state.endRun('win'); await api.dgTick();
        assert(lastCreate(state).difficulty === 'golden' && lastCreate(state).dungeonKey === 'dz_mega_absol', '3: por fim Golden (Mega Absol)');
        state.endRun('win'); await api.dgTick();
        assert(state.hooks.some(h => h.meta && h.meta.evento === 'dungeon-fim' && /vitória na Mega Absol Dungeon/.test(h.content)), '3: aviso por corrida ligado: ' + JSON.stringify(state.hooks.map(h => h.content)));
    }

    // 4) bloqueios: viagem em andamento / espera na cidade / Raid → não começa; liberou → começa
    {
        const { api, state } = loadDungeonModule({}, { huntSlug: 'rhyhorn', game: { keys: { [BRONZE]: 1 } } });
        state.env.tripRunning = true;
        await api.dgTick();
        assert(starts(state) === 0 && /viagem/.test(api.dgWaitNote || ''), '4: espera a viagem: ' + api.dgWaitNote);
        state.env.tripRunning = false; state.env.hold = true;
        await api.dgTick();
        assert(starts(state) === 0 && /esperando na cidade/.test(api.dgWaitNote || ''), '4: espera na cidade segura');
        state.env.hold = false; state.env.raid = 'Raid do Darkrai em andamento';
        await api.dgTick();
        assert(starts(state) === 0, '4: Raid passa na frente');
        state.env.raid = null;
        await api.dgTick();
        assert(starts(state) === 1, '4: liberado, começa');
    }

    // 5) nível abaixo da região escolhida: não começa nem mexe na família
    {
        const { api, state } = loadDungeonModule({ dungeonTab: 'orre' }, { huntSlug: 'rhyhorn', game: { level: 300, keys: { [BRONZE]: 1 }, family: { [BRONZE]: 4 } } });
        await api.dgTick();
        assert(starts(state) === 0 && state.withdraws.length === 0, '5: não joga nem tira da família');
        assert(/abaixo do mínimo de Orre/.test(api.dgStatus()), '5: status explica: ' + api.dgStatus());
        assert(!state.sent.some(m => m.type === 'leave-hunt'), '5: não saiu da hunt');
        // automático escolhe a mais alta do nível: 300 → Outland
        const t = loadDungeonModule({ dungeonTab: 'auto' }, { huntSlug: 'rhyhorn', game: { level: 300, keys: { [BRONZE]: 1 } } });
        await t.api.dgTick();
        assert(lastCreate(t.state).tab === 'outland', '5: automático = Outland no Lv 300');
    }

    // 6) sem chave em lugar nenhum fora do ciclo: não sai da hunt, só registra; família conferida no máx. a cada 30 min
    {
        const { api, state } = loadDungeonModule({}, { huntSlug: 'rhyhorn', game: { keys: {} } });
        await api.dgTick();
        assert(starts(state) === 0 && !api.dgCycle && !state.sent.some(m => m.type === 'leave-hunt'), '6: fica na hunt');
        assert(/sem chave Bronze/.test(api.dgStatus()), '6: status: ' + api.dgStatus());
        assert(state.hooks.length === 0, '6: sem aviso (nada começou)');
        const fg = state.sent.filter(m => m.type === 'family-get').length;
        await api.dgTick();
        assert(state.sent.filter(m => m.type === 'family-get').length === fg, '6: não relê a família a cada tique');
        // chegou chave na família 30 min depois → busca e joga
        state.game.family[BRONZE] = 2;
        state.clock.now += 31 * 60e3;
        await api.dgTick();
        assert(state.withdraws.length === 1 && starts(state) === 1, '6: tirou da família e começou');
        assert(api.dgCycle.from === 'rhyhorn', '6: origem = hunt de antes de sair');
    }

    // 7) corrida começada na mão pela tela (módulo ligado): acompanha e, sem chave, volta para a hunt padrão
    {
        const { api, state } = loadDungeonModule({}, { huntSlug: null, idleSlug: 'banette', game: { activeRunId: 'runX', keys: {} } });
        await api.dgTick();
        assert(api.dgCycle && api.dgCycle.from === 'banette', '7: adotou a corrida da tela (volta = hunt padrão)');
        state.game.activeRunId = null; state.game.last = { runId: 'runX', ended: true, outcome: 'timeout', chestCount: 0 };
        await api.dgTick();
        assert(!api.dgCycle && state.switches.some(s => s.slug === 'banette'), '7: contou e voltou para banette');
    }

    // 8) "Parar": nenhuma corrida nova; com o ciclo aberto, volta para a hunt
    {
        const { api, state } = loadDungeonModule({}, { huntSlug: 'rhyhorn', game: { keys: { [BRONZE]: 3 } } });
        await api.dgTick();
        assert(starts(state) === 1, '8: 1ª corrida');
        const r = api.dgStop();
        assert(/termina/.test(r.msg), '8: avisa que a corrida atual termina');
        state.endRun('win');
        await api.dgTick();
        assert(starts(state) === 1, '8: não começa outra depois de Parar');
        assert(!api.dgCycle && state.switches.some(s => s.slug === 'rhyhorn'), '8: voltou para a hunt');
        const n = api.dgNow();
        assert(n.ok, '8: Jogar agora retoma');
        for (let i = 0; i < 20; i++) await new Promise(r => setImmediate(r));   // o botão já dispara o tique
        assert(starts(state) === 2, '8: depois de Jogar agora começa de novo');
    }

    // 9) recusa do jogo 3x seguidas: desiste por 30 min, encerra o ciclo e avisa
    {
        const { api, state, clock } = loadDungeonModule({}, { huntSlug: 'rhyhorn', game: { keys: { [BRONZE]: 3 }, failStart: 'Você está numa batalha' } });
        await api.dgTick();
        assert(api.dgRetryAt > clock.now && api.dgCycle, '9: 1ª recusa, espera');
        for (let i = 0; i < 2; i++) { clock.now = api.dgRetryAt + 1; await api.dgTick(); }
        assert(!api.dgCycle, '9: 3ª recusa encerra o ciclo');
        assert(api.dgRetryAt - clock.now > 25 * 60e3, '9: espera 30 min');
        assert(state.hooks.some(h => /recusou 3x/.test(h.content) || /recusou 3x/.test(h.desc)), '9: avisou: ' + JSON.stringify(state.hooks));
    }

    // 10) chaves fora da venda e do guardar (só com o módulo ligado); recarga no meio do ciclo lembra a origem
    {
        const on = loadDungeonModule({}, {});
        assert(on.api.dgKeepsItem(BRONZE) && on.api.dgKeepsItem(25675) && !on.api.dgKeepsItem(90324), '10: chaves protegidas');
        const off = loadDungeonModule({ dungeonEnabled: false }, {});
        assert(!off.api.dgKeepsItem(BRONZE), '10: desligado não segura');
        const t = loadDungeonModule({}, { huntSlug: 'rhyhorn', game: { keys: { [BRONZE]: 1 } } });
        await t.api.dgTick();
        const t2 = loadDungeonModule({}, { huntSlug: null, store: t.state.store, game: { keys: {}, last: { runId: 'run1', ended: true, outcome: 'win', chestCount: 3, chosen: 1 } } });
        assert(t2.api.dgCycle && t2.api.dgCycle.from === 'rhyhorn', '10: ciclo lembrado depois da recarga');
        await t2.api.dgTick();
        assert(t2.state.switches.some(s => s.slug === 'rhyhorn'), '10: sem chaves, volta para a hunt lembrada');
    }

    // 11) equipe de Dupla/Trio aberta: não mexe; Dungeons fechadas: não joga
    {
        const { api, state } = loadDungeonModule({}, { huntSlug: 'rhyhorn', game: { keys: { [BRONZE]: 1 }, party: { mode: 'duo', leaderId: 'c1' } } });
        await api.dgTick();
        assert(starts(state) === 0 && /Dupla\/Trio/.test(api.dgWaitNote || ''), '11: equipe de Dupla não é tocada');
        const t = loadDungeonModule({}, { huntSlug: 'rhyhorn', game: { access: 'off', keys: { [BRONZE]: 1 } } });
        await t.api.dgTick();
        assert(starts(t.state) === 0 && /fechadas/.test(t.api.dgWaitNote || ''), '11: fechadas');
    }

    // 12) v3.68.1: chave é item pessoal (o jogo não deixa pôr na família): as guardadas vêm do Depot comum, pilha inteira, antes da família
    {
        const { api, state } = loadDungeonModule({}, { huntSlug: 'rhyhorn', game: { keys: {}, depot: { [BRONZE]: 4, [SILVER]: 2 }, family: { [BRONZE]: 1 } } });
        await api.dgTick();
        const mv = state.calls.filter(c => c.url === '/api/game/depot/move');
        assert(mv.length === 1 && mv[0].body.itemId === BRONZE && mv[0].body.dir === 'withdraw', '12: tirou só a Bronze do Depot: ' + JSON.stringify(mv));
        assert(state.withdraws.length === 1 && state.withdraws[0].quantity === 1, '12: e a 1 da família');
        assert(state.sent.some(m => m.type === 'leave-hunt') && starts(state) === 1, '12: na cidade e começou');
        assert(state.game.keys[BRONZE] === 4, '12: 5 trazidas, 1 gasta');
        // Depot fora do ar: ainda olha a família
        const t = loadDungeonModule({}, { huntSlug: 'rhyhorn', depotFail: 'HTTP 500', game: { keys: {}, family: { [BRONZE]: 2 } } });
        await t.api.dgTick();
        assert(starts(t.state) === 1, '12: Depot com erro, família serve');
    }

    // 13) v3.68.1: o servidor recusa por não estar na cidade (o script achava que estava): leave-hunt + set-city na marra e tenta de novo, sem contar falha
    {
        const { api, state } = loadDungeonModule({}, { huntSlug: null, game: { keys: { [BRONZE]: 2 }, cityFails: 1 } });
        await api.dgTick();
        assert(starts(state) === 2 && state.game.runs === 1, '13: 2ª tentativa passou');
        assert(state.sent.some(m => m.type === 'set-city') && state.sent.some(m => m.type === 'leave-hunt'), '13: forçou a cidade');
        assert(!state.logs.some(([k]) => k === 'dungeon-erro'), '13: não contou como falha');
        // recusa repetida: só uma forçada por corrida, depois conta falha normal
        const t = loadDungeonModule({}, { huntSlug: null, game: { keys: { [BRONZE]: 2 }, cityFails: 5 } });
        await t.api.dgTick();
        assert(t.state.logs.filter(([k]) => k === 'dungeon-erro').length === 1 && t.api.dgRetryAt > t.clock.now, '13: 2ª recusa = falha com espera');
    }

    // 14) v3.82.0: limite de chaves por ciclo — bateu, cura e volta para a hunt; não começa outro até "Jogar agora" (ou o intervalo)
    {
        const { api, state, clock } = loadDungeonModule({ dungeonMaxRuns: 2 }, { huntSlug: 'rhyhorn', game: { keys: { [BRONZE]: 5 } } });
        await api.dgTick();
        assert(starts(state) === 1, '14: 1ª corrida');
        state.endRun('win'); await api.dgTick();
        assert(starts(state) === 2, '14: 2ª corrida');
        assert(/2\/2 corridas|1\/2 corrida/.test(api.dgStatus()), '14: status mostra o limite: ' + api.dgStatus());
        state.endRun('win'); await api.dgTick();
        assert(starts(state) === 2 && !api.dgCycle, '14: parou no limite com 3 chaves sobrando');
        assert(state.switches.some(s => s.slug === 'rhyhorn' && s.origem === 'dungeon-volta'), '14: voltou para a hunt');
        assert(state.hooks.some(h => /limite de 2 chaves feito/.test(h.content) && /2 corridas/.test(h.content)), '14: avisou o fim: ' + JSON.stringify(state.hooks.map(h => h.content)));
        assert(state.game.keys[BRONZE] === 3, '14: chaves sobraram na mochila');
        // tiques seguintes: não começa ciclo novo
        clock.now += 60 * 60e3; await api.dgTick(); await api.dgTick();
        assert(starts(state) === 2 && !api.dgCycle && /Jogar agora/.test(api.dgStatus()), '14: espera o Jogar agora: ' + api.dgStatus());
        // recarga lembra o limite feito
        const t2 = loadDungeonModule({ dungeonMaxRuns: 2 }, { huntSlug: 'rhyhorn', store: state.store, game: { keys: { [BRONZE]: 3 } } });
        await t2.api.dgTick();
        assert(starts(t2.state) === 0, '14: recarga não recomeça');
        // Jogar agora: outro ciclo de 2
        api.dgNow(); await new Promise(r => setImmediate(r));
        assert(starts(state) === 3 && api.dgCycle && api.dgCycle.started === 1, '14: Jogar agora começa outro ciclo');
        // com intervalo: volta sozinho depois de 6 h
        const r = loadDungeonModule({ dungeonMaxRuns: 1, dungeonRepeatHours: 6 }, { huntSlug: 'rhyhorn', game: { keys: { [BRONZE]: 3 } } });
        await r.api.dgTick(); r.state.endRun('win'); await r.api.dgTick();
        assert(starts(r.state) === 1 && !r.api.dgCycle, '14: limite 1 feito');
        r.clock.now += 3 * 3600e3; await r.api.dgTick();
        assert(starts(r.state) === 1 && /outro ciclo em 3 h/.test(r.api.dgStatus()), '14: ainda no intervalo: ' + r.api.dgStatus());
        r.clock.now += 3 * 3600e3 + 1000; await r.api.dgTick();
        assert(starts(r.state) === 2, '14: depois de 6 h começa outro ciclo');
        // limite 0 = comportamento antigo (até acabarem)
        const z = loadDungeonModule({ dungeonMaxRuns: 0 }, { huntSlug: 'rhyhorn', game: { keys: { [BRONZE]: 3 } } });
        for (let i = 0; i < 4; i++) { await z.api.dgTick(); if (z.state.game.activeRunId) z.state.endRun('win'); }
        assert(starts(z.state) === 3, '14: sem limite gasta as 3');
    }

    // 15) v3.83.0: parar quando o líder chegar ao lv X — confere o time entre as corridas; no nível, encerra e volta; já no nível, não começa
    {
        const lead = (lv) => [{ id: 'p1', name: 'Rhyhorn', level: lv, team: true, leader: true, slot: 0 }, { id: 'p2', name: 'Onix', level: 5, team: true, slot: 1 }];
        const { api, state } = loadDungeonModule({ dungeonLeaderLevel: 50 }, { huntSlug: 'rhyhorn', team: lead(40), game: { keys: { [BRONZE]: 5 } } });
        await api.dgTick();
        assert(starts(state) === 1, '15: líder lv 40 < 50, começa');
        state.endRun('win'); await api.dgTick();
        assert(state.sent.some(m => m.type === 'pokes-get'), '15: releu o time depois da corrida');
        assert(starts(state) === 2, '15: ainda abaixo, 2ª corrida');
        state.team = lead(51);   // a corrida subiu o líder
        state.endRun('win'); await api.dgTick();
        assert(starts(state) === 2 && !api.dgCycle, '15: chegou ao 50, parou');
        assert(state.switches.some(s => s.slug === 'rhyhorn' && s.origem === 'dungeon-volta'), '15: voltou para a hunt');
        assert(state.hooks.some(h => /Rhyhorn chegou ao lv 51 \(alvo 50\)/.test(h.content)), '15: avisou: ' + JSON.stringify(state.hooks.map(h => h.content)));
        assert(/líder Rhyhorn lv 51\/50/.test(api.dgKeysLine()), '15: linha das chaves mostra o líder: ' + api.dgKeysLine());
        // líder já no nível: não começa ciclo
        const t = loadDungeonModule({ dungeonLeaderLevel: 50 }, { huntSlug: 'rhyhorn', team: lead(60), game: { keys: { [BRONZE]: 5 } } });
        await t.api.dgTick();
        assert(starts(t.state) === 0 && !t.api.dgCycle && /já está no lv 60/.test(t.api.dgWaitNote || ''), '15: já no nível não começa: ' + t.api.dgWaitNote);
        // troca o líder por um mais baixo: volta a rodar
        t.state.team = [{ id: 'p2', name: 'Onix', level: 5, team: true, leader: true, slot: 0 }];
        t.clock.now += 6 * 60e3; t.api.dgNow(); await new Promise(r => setImmediate(r));
        assert(starts(t.state) === 1, '15: líder novo abaixo do alvo, roda');
        // time nunca lido e jogo mudo: segue (não trava)
        const u = loadDungeonModule({ dungeonLeaderLevel: 50 }, { huntSlug: 'rhyhorn', pokesReply: false, game: { keys: { [BRONZE]: 1 } } });
        await u.api.dgTick();
        assert(starts(u.state) === 1, '15: sem lista, segue');
    }

    console.log('dungeon.test: ok');
})().catch(err => { console.error(err); process.exit(1); });

// Rota de treino (ROADMAP #11). Rodar: node test/route.test.js
const { loadLevelModule, team, assert } = require('./harness');

const { api: m, state, cfg } = loadLevelModule({
    levelAlertAt: 0, levelSwap: false, routeEnabled: true, routeSwapMode: 'etapa',
    route: [{ slug: 'pidgey', level: 10 }, { slug: 'larvitar', level: 15 }], routeStage: 0, mentionUserId: '',
});
const types = () => state.sent.map(o => o.type).join(',');
const summons = () => state.sent.filter(o => o.type === 'poke-summon').map(o => o.pokeId);

assert(m.levelTarget() === 10, 'alvo da etapa 1 = 10');
m.updateTeam(team([10, 3], 0));                       // líder no alvo -> troca p1
assert(summons().includes('p1'), 'summon p1');
m.updateTeam(team([10, 3], 1));                       // confirmado

state.sent.length = 0; state.hooks.length = 0;
m.updateTeam(team([10, 10], 1));                      // todos 10 -> etapa concluída, troca de hunt
assert(cfg.routeStage === 1 && state.saved === 1, 'etapa avançou e salvou');
assert(types() === 'leave-hunt,enter-hunt,pending-get', 'sequência de troca de hunt: ' + types());
assert(state.sent[1].slug === 'larvitar', 'entra em larvitar');
assert(state.nudges.length === 1 && state.nudges[0].type === 'hunt-resume' && state.nudges[0].slug === 'larvitar' && state.nudges[0].name === 'Larvitar' && state.nudges[0].synthetic === true, 'tela do jogo recebe hunt-resume sintético: ' + JSON.stringify(state.nudges));
assert(/Etapa 1 concluída/.test(state.hooks[0].desc) && /larvitar/.test(state.hooks[0].desc), 'aviso de etapa');
assert(m.levelTarget() === 15, 'alvo agora 15');
assert(state.longTimers.length === 1, 'timer de confirmação armado');

m.fieldArrived();                                     // chegou field -> confirma
state.longTimers.shift()();
assert(state.logs.some(l => l[0] === 'hunt-ok'), 'hunt confirmada');

state.sent.length = 0; state.hooks.length = 0;
m.updateTeam(team([10, 10], 1));                      // ninguém no 15: nada
assert(!state.sent.length && !state.hooks.length, 'nada abaixo do alvo 15');
m.updateTeam(team([10, 15], 1));                      // p1 chega a 15 -> troca p0
assert(summons().includes('p0'), 'summon p0');
m.updateTeam(team([10, 15], 0));

state.sent.length = 0; state.hooks.length = 0;
m.updateTeam(team([15, 15], 0));                      // todos 15 -> rota concluída
assert(cfg.routeStage === 2 && /Rota concluída/.test(state.hooks[0].desc), 'rota concluída');
assert(!state.sent.some(o => o.type === 'enter-hunt'), 'não troca de hunt no fim');
assert(m.levelTarget() === 0, 'sem alvo após a rota (levelAlertAt 0)');

// v3.89.0, modo 'fim' (padrão): o líder faz a rota inteira; só no fim passa para o próximo, que começa na etapa do nível dele
{
    const { api, state: st, cfg: c } = loadLevelModule({
        levelAlertAt: 0, levelSwap: false, routeEnabled: true, mentionUserId: '',
        route: [{ slug: 'a', level: 10 }, { slug: 'b', level: 20 }, { slug: 'c', level: 30 }], routeStage: 0,
    });
    const sum = () => st.sent.filter(o => o.type === 'poke-summon').map(o => o.pokeId);
    const enters = () => st.sent.filter(o => o.type === 'enter-hunt').map(o => o.slug);
    api.updateTeam(team([10, 3, 15], 0));             // líder fecha a etapa 1: segue ELE para b, sem troca
    assert(!sum().length && c.routeStage === 1 && enters().join() === 'b', 'mesmo líder vai para b: ' + JSON.stringify(st.sent));
    assert(/segue para \*\*b\*\*/.test(st.hooks[0].desc), 'aviso da etapa');
    st.longTimers.length = 0; st.sent.length = 0; st.hooks.length = 0;
    api.updateTeam(team([25, 3, 15], 0));             // sobe acima de b: etapa c
    assert(!sum().length && c.routeStage === 2 && enters().join() === 'c', 'vai para c sem trocar');
    st.longTimers.length = 0; st.sent.length = 0; st.hooks.length = 0;
    api.updateTeam(team([30, 3, 15], 0));             // fim da rota: troca para Mon1 (lv 3) e volta para a
    assert(sum().join() === 'p1' && c.routeStage === 0 && enters().join() === 'a', 'troca no fim e recomeça em a: ' + JSON.stringify(st.sent));
    assert(/terminou a rota/.test(st.hooks[0].desc), 'aviso de fim da rota');
    api.updateTeam(team([30, 3, 15], 1));             // troca confirmada
    st.longTimers.length = 0; st.sent.length = 0; st.hooks.length = 0;
    api.updateTeam(team([30, 30, 15], 1));            // Mon1 sobe direto a 30 (ex.: Salvar atrasado): pula para o fim, Mon2 começa em b (lv 15)
    assert(sum().join() === 'p2' && c.routeStage === 1 && enters().join() === 'b', 'próximo começa na etapa do nível dele');
    api.updateTeam(team([30, 30, 15], 2));
    st.longTimers.length = 0; st.sent.length = 0; st.hooks.length = 0;
    api.updateTeam(team([30, 30, 30], 2));            // último fecha: rota concluída
    assert(!sum().length && c.routeStage === 3 && !enters().length && /Rota concluída/.test(st.hooks[0].desc), 'rota concluída no modo fim');
}

// v3.98.0, rota pelo nível do TREINADOR: a etapa fecha pelo nível do treinador; o líder (lv 1000) não é trocado nem avisado
{
    const { api, state: st, cfg: c } = loadLevelModule({
        levelAlertAt: 0, levelSwap: false, routeEnabled: true, routeBy: 'treinador', mentionUserId: '',
        route: [{ slug: 'a', level: 10 }, { slug: 'b', level: 20 }, { slug: 'c', level: 30 }], routeStage: 0,
    }, { huntSlug: 'a' });
    const sum = () => st.sent.filter(o => o.type === 'poke-summon');
    const enters = () => st.sent.filter(o => o.type === 'enter-hunt').map(o => o.slug);
    assert(api.levelTarget() === 0 && api.swapEnabled() === false, 'pelo treinador: sem alvo nem troca de líder');
    api.updateTeam(team([1000, 3], 0));               // líder muito acima das etapas: nada acontece
    assert(!st.sent.length && !st.hooks.length && c.routeStage === 0, 'nível do líder não mexe na rota: ' + JSON.stringify(st.sent));
    assert(api.trainerRouteCheck() === false, 'treinador ainda não lido: espera');
    api.trainerSetLevel(5); api.trainerRouteCheck();
    assert(c.routeStage === 0 && !st.sent.length, 'treinador lv 5: segue na etapa 1');
    api.trainerSetLevel(10); api.trainerRouteCheck();
    assert(c.routeStage === 1 && enters().join() === 'b' && !sum().length, 'treinador lv 10: vai para b sem trocar o líder: ' + JSON.stringify(st.sent));
    assert(/Etapa 1 concluída/.test(st.hooks[0].desc) && /treinador/.test(st.hooks[0].desc), 'aviso da etapa pelo treinador');
    assert(/do treinador \(hoje lv 10\)/.test(api.routeStatus()), 'status diz que é do treinador: ' + api.routeStatus());
    st.longTimers.length = 0; st.sent.length = 0; st.hooks.length = 0;
    api.fieldArrived();
    assert(api.trainerRouteCheck() === false, 'troca de hunt em andamento: espera');
    st.sent.length = 0;
}
{
    const { api, state: st, cfg: c } = loadLevelModule({
        levelAlertAt: 50, levelSwap: true, routeEnabled: true, routeBy: 'treinador', mentionUserId: '',
        route: [{ slug: 'a', level: 10 }, { slug: 'b', level: 20 }, { slug: 'c', level: 30 }], routeStage: 0,
    });
    const enters = () => st.sent.filter(o => o.type === 'enter-hunt').map(o => o.slug);
    assert(api.levelTarget() === 50, 'pelo treinador o campo de nível do líder segue valendo à parte');
    api.trainerSetLevel(25); api.trainerRouteCheck(); // ligou a rota com o treinador já no 25: pula direto para c
    assert(c.routeStage === 2 && enters().join() === 'c', 'pula as etapas que o treinador já passou: ' + JSON.stringify(st.sent));
    st.longTimers.length = 0; st.sent.length = 0; st.hooks.length = 0;
    api.trainerSetLevel(24);                          // nível não desce
    assert(api.trainerLevelNow() === 24 || api.trainerLevelNow() === 25, 'leitura guardada');
    api.trainerSetLevel(30);
    const { api: api2, state: st2, cfg: c2 } = loadLevelModule({
        routeEnabled: true, routeBy: 'treinador', mentionUserId: '', route: [{ slug: 'a', level: 10 }], routeStage: 0,
    });
    api2.trainerSetLevel(12); api2.trainerRouteCheck();
    assert(c2.routeStage === 1 && !st2.sent.some(o => o.type === 'enter-hunt') && /Rota concluída/.test(st2.hooks[0].desc), 'rota concluída pelo treinador, sem troca de hunt');
    assert(api2.trainerRouteCheck() === false, 'rota concluída: nada mais');
}

// v3.100.1: pelo treinador a rota manda na hunt — conta em geodude com a etapa em 'a' entra em 'a' (com ou sem nível lido)
{
    for (const lv of [0, 5]) {
        const { api, state: st, cfg: c } = loadLevelModule({
            levelAlertAt: 0, levelSwap: false, routeEnabled: true, routeBy: 'treinador', mentionUserId: '',
            route: [{ slug: 'a', level: 10 }, { slug: 'b', level: 20 }], routeStage: 0,
        }, { huntSlug: 'geodude' });
        if (lv) api.trainerSetLevel(lv);
        api.trainerRouteCheck();
        const enters = st.sent.filter(o => o.type === 'enter-hunt').map(o => o.slug);
        assert(enters.join() === 'a' && c.routeStage === 0, 'fora da hunt da etapa: entra nela (lv ' + lv + '): ' + JSON.stringify(st.sent));
        assert(st.logs.some(l => l[0] === 'rota-treinador-entra' && l[1].de === 'geodude'), 'log da entrada');
        api.trainerRouteCheck();
        assert(st.sent.filter(o => o.type === 'enter-hunt').length === 1, 'não repete a entrada em seguida');
    }
    const { api, state: st } = loadLevelModule({ routeEnabled: true, routeBy: 'lider', mentionUserId: '', route: [{ slug: 'a', level: 10 }], routeStage: 0 }, { huntSlug: 'geodude' });
    api.trainerSetLevel(5); api.trainerRouteCheck();
    assert(!st.sent.length, 'pelo líder nada muda');
}

// falha de entrada: sem field em 30 s, 2 tentativas, depois aviso
{
    const { api, state: st } = loadLevelModule({ routeEnabled: true, routeSwapMode: 'etapa', route: [{ slug: 'a', level: 5 }, { slug: 'zzz', level: 9 }], routeStage: 0 });
    api.updateTeam(team([5, 5], 0));
    st.longTimers.shift()();                          // 30 s sem field -> tenta de novo
    assert(st.sent.filter(o => o.type === 'enter-hunt').length === 2, '2 tentativas de enter-hunt');
    st.longTimers.shift()();                          // falhou de novo -> aviso
    assert(st.hooks.some(h => /não consegui entrar na hunt \*\*zzz\*\*/.test(h.content)), 'aviso de falha');
}

// rota desligada: o campo de nível volta a mandar
{
    const { api } = loadLevelModule({ levelAlertAt: 7, routeEnabled: false, route: [{ slug: 'a', level: 5 }], routeStage: 0 });
    assert(api.levelTarget() === 7, 'rota desligada usa levelAlertAt');
}

// rotas nomeadas (v3.9.0): trocar guarda a etapa da anterior; a nova volta de onde parou; excluir a ativa cai na próxima
{
    const rotaA = [{ slug: 'a', level: 5 }, { slug: 'b', level: 9 }];
    const { api, state: st, cfg: c } = loadLevelModule({
        routeEnabled: true, routeName: 'A', route: rotaA, routeStage: 1,
        routes: { A: { route: rotaA, stage: 1 }, B: { route: [{ slug: 'c', level: 20 }], stage: 0 } },
    });
    assert(api.levelTarget() === 9, 'A na etapa 2');
    assert(api.activateRoute('B') && c.routeName === 'B' && api.levelTarget() === 20 && c.routeStage === 0, 'B ativa do início');
    assert(c.routes.A.stage === 1, 'A guardou a etapa');
    assert(st.saved === 1 && st.logs.some(l => l[0] === 'rota-ativa' && l[1].nome === 'B'), 'salvou e logou');
    assert(api.activateRoute('A') && c.routeStage === 1 && api.levelTarget() === 9, 'A volta de onde parou');
    assert(!api.activateRoute('zzz'), 'rota inexistente');
    assert(api.createRoute('C', []) && c.routeName === 'C' && api.levelTarget() === 0, 'C vazia ativa: sem alvo');
    assert(api.renameRoute('C', 'D') && c.routeName === 'D' && !c.routes.C && c.routes.D, 'renomeada');
    assert(!api.renameRoute('D', 'A'), 'não renomeia por cima de outra');
    assert(api.deleteRoute('D') && c.routeName === 'A' && api.levelTarget() === 9, 'excluir a ativa cai na primeira que sobra');
    assert(api.deleteRoute('A') && api.deleteRoute('B') && c.routeName === '' && c.route.length === 0 && c.routeEnabled === false, 'sem rotas: desliga');
    assert(api.routeNames().length === 0 && api.uniqueRouteName('Rota 1') === 'Rota 1', 'nome livre');
}

console.log('OK route.test —', m.routeStatus());

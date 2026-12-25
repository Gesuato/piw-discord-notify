// Estoque de bolas + compra automática (v3.13.6: bola zerada some do frame `balls`). Rodar: node test/balls.test.js
const { loadBallsModule, assert } = require('./harness');

// 1) antes de qualquer frame `balls`, nada é decidido (nem alerta nem compra)
{
    const { api, state } = loadBallsModule({ ballsWatch: '4', ballsMin: 0, autoBuy: true });
    assert(api.ballQty(4) === null, 'sem frame: quantidade desconhecida');
    api.checkBallStock();
    assert(state.buys.length === 0 && state.hooks.length === 0, 'sem frame não compra nem avisa');
}

// 2) painel 2 real: Ultra Ball (4) acabou e SUMIU do frame -> compra automática dispara com qty 0, uma vez por episódio
{
    const { api, state } = loadBallsModule({ ballsWatch: '4', ballsMin: 0, autoBuy: true, autoBuyQty: 100 });
    api.handleBalls({ type: 'balls', counts: { '1': 6, '3': 200 } });
    assert(api.ballQty(4) === 0 && api.ballQty(3) === 200, 'bola ausente vale 0 depois do 1º frame');
    assert(state.buys.length === 1 && state.buys[0].id === 4 && state.buys[0].qty === 0 && state.buys[0].min === 1, 'compra disparada: ' + JSON.stringify(state.buys));
    api.handleBalls({ type: 'balls', counts: { '1': 6, '3': 200 } });
    assert(state.buys.length === 1, 'uma tentativa por episódio');
    api.handleBalls({ type: 'balls', counts: { '1': 6, '3': 200, '4': 100 } });
    assert(state.buys.length === 1, 'repôs: rearma sem comprar');
    api.handleBalls({ type: 'balls', counts: { '1': 6, '3': 200 } });
    assert(state.buys.length === 2, 'acabou de novo: compra de novo');
}

// 3) bola "em uso" (auto) que sumiu do frame: mesmo caso
{
    const { api, state } = loadBallsModule({ ballsWatch: 'auto', ballsMin: 0, autoBuy: true });
    api.setLastBall(4);
    api.handleBalls({ type: 'balls', counts: { '1': 100 } });
    assert(state.buys.length === 1 && state.buys[0].id === 4, 'bola em uso ausente = 0: compra');
}

// 4) sem compra automática: alerta "ficou SEM" uma vez; rearma ao repor
{
    const { api, state } = loadBallsModule({ ballsWatch: '4', ballsMin: 50, autoBuy: false });
    api.handleBalls({ type: 'balls', counts: { '1': 6 } });
    assert(state.hooks.length === 1 && /ficou SEM \*\*Ultra Ball\*\*/.test(state.hooks[0].content), 'alerta de bola zerada: ' + (state.hooks[0] || {}).content);
    api.handleBalls({ type: 'balls', counts: { '1': 6 } });
    assert(state.hooks.length === 1, 'não repete');
    api.handleBalls({ type: 'balls', counts: { '1': 6, '4': 30 } });
    assert(state.hooks.length === 1, 'ainda abaixo do limite (30 < 50): não repete');
    api.handleBalls({ type: 'balls', counts: { '1': 6, '4': 80 } });
    api.handleBalls({ type: 'balls', counts: { '1': 6, '4': 10 } });
    assert(state.hooks.length === 2 && /pouca \*\*Ultra Ball\*\* \(10\)/.test(state.hooks[1].content), 'repôs (80) e caiu (10): avisa de novo: ' + state.hooks[1].content);
}

// 5) alerta desligado e sem compra: frame sem a bola não faz nada
{
    const { api, state } = loadBallsModule({ ballsWatch: '4', ballsMin: 0, autoBuy: false });
    api.handleBalls({ type: 'balls', counts: { '1': 6 } });
    assert(state.buys.length === 0 && state.hooks.length === 0, 'desligado: nada');
}

console.log('OK balls.test — bola zerada some do frame e mesmo assim compra/avisa; sem frame não decide');

// 6) v3.97.0 troca da bola do Auto-Catch: Idle Ball (6) acabou -> Ultra Ball (4); voltou ao estoque -> Idle de novo
(async () => {
    const tick = () => new Promise(r => setImmediate(r));
    const cfgSw = { ballsWatch: '4', ballsMin: 0, autoBuy: false, ballSwitchEnabled: true, ballSwitchFirst: 6, ballSwitchSecond: 4 };
    {
        const { api, state } = loadBallsModule(Object.assign({}, cfgSw));
        api.handleBalls({ type: 'balls', counts: { '4': 100, '6': 5 } });
        assert(state.sent.some(m => m.type === 'autohelper-get'), 'sem estado do Auto-Catch: pede autohelper-get');
        assert(state.calls.length === 0, 'sem estado não troca');
        api.handleAutoHelper({ type: 'autohelper', isVip: true, autoCatch: true, autoCatchBallId: 6 });
        assert(state.calls.length === 0, 'preferida em uso e com estoque: nada');
        api.handleBalls({ type: 'balls', counts: { '4': 100 } });           // Idle sumiu do frame = 0
        await tick();
        assert(state.calls.length === 1 && state.calls[0].url === '/api/game/auto-helper' && state.calls[0].body.autoCatchBallId === 4, 'acabou a Idle: POST da Ultra: ' + JSON.stringify(state.calls));
        assert(state.sent.some(m => m.type === 'autohelper-refresh'), 'manda autohelper-refresh como a tela');
        assert(state.logs.some(l => l[0] === 'bola-troca' && l[1].para === 4 && l[1].ok), 'log bola-troca');
        api.handleBalls({ type: 'balls', counts: { '4': 99 } });
        await tick();
        assert(state.calls.length === 1, 'já na Ultra: não repete');
        api.handleBalls({ type: 'balls', counts: { '4': 99, '6': 100 } });   // ganhou Idle Ball
        await tick();
        assert(state.calls.length === 2 && state.calls[1].body.autoCatchBallId === 6, 'Idle voltou: volta para ela');
        assert(/Auto-Catch com Idle Ball/.test(api.ballSwitchStatus()), 'status: ' + api.ballSwitchStatus());
    }
    {   // sem nenhuma das duas, Auto-Catch desligado, sem VIP e módulo desligado: não mexe
        const { api, state } = loadBallsModule(Object.assign({}, cfgSw));
        api.handleAutoHelper({ type: 'autohelper', isVip: true, autoCatch: true, autoCatchBallId: 6 });
        api.handleBalls({ type: 'balls', counts: { '1': 10 } });
        await tick();
        assert(state.calls.length === 0 && /sem nenhuma das duas/.test(api.ballSwitchStatus()), 'sem as duas bolas: espera');
        api.handleAutoHelper({ type: 'autohelper', isVip: true, autoCatch: false, autoCatchBallId: 6 });
        api.handleBalls({ type: 'balls', counts: { '4': 10 } });
        await tick();
        assert(state.calls.length === 0, 'Auto-Catch desligado no jogo: não troca');
        api.handleAutoHelper({ type: 'autohelper', isVip: false, autoCatch: true, autoCatchBallId: 6 });
        await tick();
        assert(state.calls.length === 0, 'sem VIP: não troca');
        const off = loadBallsModule(Object.assign({}, cfgSw, { ballSwitchEnabled: false }));
        off.api.handleAutoHelper({ type: 'autohelper', isVip: true, autoCatch: true, autoCatchBallId: 6 });
        off.api.handleBalls({ type: 'balls', counts: { '4': 10 } });
        await tick();
        assert(off.state.calls.length === 0, 'desligado: nada');
        const same = loadBallsModule(Object.assign({}, cfgSw, { ballSwitchSecond: 6 }));
        assert(same.api.ballSwitchOn() === false, 'duas bolas iguais = desligado');
    }
    {   // o jogo recusou (manteve a bola): não insiste na mesma troca logo em seguida; catch-result corrige o estado
        const { api, state } = loadBallsModule(Object.assign({}, cfgSw), { api: () => ({ isVip: true, autoCatch: true, autoCatchBallId: 6 }) });
        api.handleAutoHelper({ type: 'autohelper', isVip: true, autoCatch: true, autoCatchBallId: 6 });
        api.handleBalls({ type: 'balls', counts: { '4': 10 } });
        await tick();
        assert(state.calls.length === 1 && state.logs.some(l => l[0] === 'bola-troca' && !l[1].ok), 'recusa registrada');
        api.handleBalls({ type: 'balls', counts: { '4': 10 } });
        await tick();
        assert(state.calls.length === 1, 'espera antes de pedir a mesma troca de novo');
    }
    {   // estado dizia Idle, mas o Auto-Catch está jogando Poke Ball (trocado na mão): corrige para a preferida
        const { api, state } = loadBallsModule(Object.assign({}, cfgSw));
        api.handleAutoHelper({ type: 'autohelper', isVip: true, autoCatch: true, autoCatchBallId: 6 });
        api.handleBalls({ type: 'balls', counts: { '1': 50, '4': 10, '6': 10 } });
        api.ballSwitchOnCatch({ type: 'catch-result', auto: true, success: false, ballId: 1 });
        await tick();
        assert(state.calls.length === 1 && state.calls[0].body.autoCatchBallId === 6, 'catch-result mostrou outra bola: volta para a preferida');
        api.ballSwitchOnCatch({ type: 'catch-result', auto: true, shiny: true, success: true, ballId: 1 });
        await tick();
        assert(state.calls.length === 1, 'bola do shiny não conta');
    }
    console.log('OK balls.test — troca da bola do Auto-Catch (acabou, voltou, recusas, estados em que não mexe)');
})().catch(err => { console.error(err); process.exit(1); });

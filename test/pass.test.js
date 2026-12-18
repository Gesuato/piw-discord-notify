// Passe de Temporada: resgatar as recompensas grátis dos níveis alcançados (v3.90.0). Rodar: node test/pass.test.js
const { loadPassModule, assert } = require('./harness');

const MIN = 60 * 1000;
// Estado do GET /api/game/season-pass (só os campos que o script lê). `s` = { level, premium, free:Set, prem:Set } mutável.
function passe(s) {
    const levels = [1, 2, 3, 4, 5].map(level => ({
        level, reached: level <= s.level, milestone: level === 5,
        freeClaimed: s.free.has(level), premClaimed: s.prem.has(level),
        free: [{ kind: 'item', label: `Item ${'ABCDE'[level - 1]}`, qty: level === 2 ? 3 : 1 }],
        prem: [{ kind: 'item', label: `Premium ${level}` }],
    }));
    return { serverNow: Date.now(), level: s.level, points: 0, ppPerLevel: 100, premium: Boolean(s.premium), levels };
}
function fakeApi(s, falhas) {
    falhas = falhas || {};
    return (url, opts) => {
        if (url !== '/api/game/season-pass') return Promise.reject(new Error('url inesperada ' + url));
        if (opts && opts.method === 'POST') {
            const b = JSON.parse(opts.body);
            if (b.action !== 'claim') return Promise.reject(new Error('ação inesperada ' + b.action));
            if (falhas.nivel === b.level) return Promise.reject(new Error('falhou'));
            if (b.level > s.level) return Promise.reject(new Error('nível não alcançado'));
            if (b.premium && !s.premium) return Promise.reject(new Error('sem premium'));
            (b.premium ? s.prem : s.free).add(b.level);
            return Promise.resolve(passe(s));
        }
        if (falhas.leitura) return Promise.reject(new Error(falhas.leitura));
        return Promise.resolve(passe(s));
    };
}
const posts = (state) => state.calls.filter(c => c.opts && c.opts.method === 'POST').map(c => JSON.parse(c.opts.body));

(async () => {
    // 1) desligado: nada
    {
        const { api, state } = loadPassModule({ passEnabled: false }, { api: fakeApi({ level: 3, free: new Set(), prem: new Set() }) });
        await api.passTick();
        assert(state.calls.length === 0, 'desligado não consulta');
        assert(api.passStatus() === 'desligado', 'status desligado');
    }

    // 2) resgata os grátis alcançados e não resgatados, em ordem, SEM a trilha premium; um aviso só
    {
        const s = { level: 4, premium: true, free: new Set([1]), prem: new Set() };
        const { api, state } = loadPassModule({ passEnabled: true }, { api: fakeApi(s) });
        assert(api.passStatus() === 'ainda não lido', 'status inicial');
        await api.passTick();
        const p = posts(state);
        assert(JSON.stringify(p.map(b => [b.level, b.premium])) === JSON.stringify([[2, false], [3, false], [4, false]]), 'resgates: ' + JSON.stringify(p));
        assert(s.free.has(4) && !s.free.has(5) && s.prem.size === 0, 'premium não mexido, nível 5 não alcançado');
        assert(state.hooks.length === 1 && state.hooks[0].kind === 'alert', 'um aviso em alert');
        assert(/3 recompensas/.test(state.hooks[0].content) && /Item B ×3/.test(state.hooks[0].desc), 'aviso: ' + state.hooks[0].content + ' | ' + state.hooks[0].desc);
        assert(state.events.includes('pw:mail-badge') && state.events.includes('pw:boosts-changed'), 'eventos da tela disparados');
        assert(/tudo resgatado/.test(api.passStatus()), 'status: ' + api.passStatus());
        assert(state.logs.some(([k]) => k === 'passe-campos'), 'passe-campos na 1ª leitura');
        // dentro do intervalo não relê; vencido relê e não resgata de novo
        const n = state.calls.length;
        await api.passTick();
        assert(state.calls.length === n, 'respeita o intervalo');
    }

    // 3) premium ligado e conta com passe premium: resgata as duas trilhas; sem passe premium, só a grátis
    {
        const s = { level: 2, premium: true, free: new Set(), prem: new Set() };
        const { api, state } = loadPassModule({ passEnabled: true, passPremium: true }, { api: fakeApi(s) });
        await api.passTick();
        assert(JSON.stringify(posts(state).map(b => [b.level, b.premium])) === JSON.stringify([[1, false], [1, true], [2, false], [2, true]]), 'duas trilhas: ' + JSON.stringify(posts(state)));
        const s2 = { level: 2, premium: false, free: new Set(), prem: new Set() };
        const b = loadPassModule({ passEnabled: true, passPremium: true }, { api: fakeApi(s2) });
        await b.api.passTick();
        assert(posts(b.state).every(x => x.premium === false) && posts(b.state).length === 2, 'sem passe premium: só grátis');
    }

    // 4) falha no resgate: para, loga, espera 30 min; depois tenta de novo
    {
        const s = { level: 3, free: new Set(), prem: new Set() };
        const falhas = { nivel: 2 };
        const { api, state, clock } = loadPassModule({ passEnabled: true }, { api: fakeApi(s, falhas) });
        await api.passTick();
        assert(s.free.has(1) && !s.free.has(2) && !s.free.has(3), 'parou no nível que falhou');
        assert(state.logs.some(([k, d]) => k === 'passe-erro' && d.nivel === 2), 'passe-erro logado');
        assert(/falhou/.test(api.passStatus()), 'status menciona a falha: ' + api.passStatus());
        clock.now += 21 * MIN;
        const n = posts(state).length;
        await api.passTick();
        assert(posts(state).length === n, 'dentro dos 30 min não tenta resgatar');
        delete falhas.nivel;
        clock.now += 21 * MIN;
        await api.passTick();
        assert(s.free.has(2) && s.free.has(3), 'resgatou depois da espera');
    }

    // 5) leitura que falha: loga e não quebra
    {
        const { api, state } = loadPassModule({ passEnabled: true }, { api: fakeApi({ level: 1, free: new Set(), prem: new Set() }, { leitura: '500' }) });
        await api.passTick();
        assert(state.logs.some(([k, d]) => k === 'passe-erro' && d.etapa === 'leitura'), 'erro de leitura logado');
        assert(/não consegui ler/.test(api.passStatus()), 'status: ' + api.passStatus());
    }

    console.log('pass.test: ok');
})().catch(e => { console.error(e); process.exit(1); });

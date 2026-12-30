// Extrai módulos do userscript pelos marcadores `// ---- ...` e os executa com stubs.
// loadLevelModule: "Alerta de nível / troca de líder / rota".
// Não há DOM nem WebSocket: `sendGame`, `postWebhook`, `logEvent`, `saveCfg` e os timers são falsos.
// Timers curtos (< 5 s) rodam na hora; os longos (confirmação de hunt, 30 s) ficam em `longTimers`
// para o teste disparar quando quiser.
const fs = require('fs');
const path = require('path');

const SCRIPT = path.join(__dirname, '..', 'piw-discord-notify.user.js');
const START = '    // ---- Alerta de nível do líder';
const END = '    // ---- Alerta de estoque de bolas';

function loadLevelModule(cfg, init = {}) {
    const src = fs.readFileSync(SCRIPT, 'utf8');
    const a = src.indexOf(START), b = src.indexOf(END);
    if (a < 0 || b < 0) throw new Error('marcadores do módulo de nível não encontrados no script');
    const mod = src.slice(a, b);

    const state = { sent: [], hooks: [], logs: [], longTimers: [], saved: 0, nudges: [] };
    const ctx = {
        cfg,
        sendGame: (o) => { state.sent.push(o); return true; },
        lastSocket: { dispatchEvent: (ev) => { state.nudges.push(JSON.parse(ev.data)); return true; } },
        MessageEvent: class { constructor(type, init) { this.type = type; this.data = init.data; } },
        huntCatalog: null,
        huntSlug: init.huntSlug != null ? init.huntSlug : null,
        logEvent: (k, d) => state.logs.push([k, d]),
        postWebhook: (k, p, m) => { state.hooks.push({ kind: k, content: p.content || '', desc: p.embeds?.[0]?.description || '', meta: m }); return Promise.resolve(true); },
        playerName: () => 'Teste',
        saveCfg: () => { state.saved++; },
        setTimeout: (fn, ms) => { if (ms >= 5000) { state.longTimers.push(fn); return 99; } fn(); return 1; },
        clearTimeout: () => {},
        Date,
    };
    const factory = new Function(...Object.keys(ctx), mod + `
        return {
            updateTeam, handlePokeXp, noteLeaderLevel, levelTarget, routeStatus, swapEnabled, trainerSetLevel, trainerRouteCheck, trainerLevelNow,
            routeNames, uniqueRouteName, activateRoute, createRoute, renameRoute, deleteRoute,
            fieldArrived() { lastFieldAt = Date.now(); },
            get team() { return team; },
            get swapPending() { return swapPending; },
        };`);
    const api = factory(...Object.values(ctx));
    return { api, state, cfg };
}

// Time de teste: níveis em ordem de slot; `leaderIdx` = quem é o líder.
function team(levels, leaderIdx) {
    return levels.map((lv, i) => ({ id: 'p' + i, name: 'Mon' + i, level: lv, team: true, slot: i, leader: i === leaderIdx }));
}

function assert(cond, msg) {
    if (!cond) { console.error('FALHOU:', msg); process.exitCode = 1; throw new Error(msg); }
}

// Extrai o módulo "Recarga automática do painel" e o executa com stubs. `clock.now` controla o Date.now()
// visto pelo módulo; `state.store` é o localStorage falso; `state.switches` recebe as chamadas a switchHunt.
const R_START = '    // ---- Recarga automática do painel';
const R_END = '    // ---- Log persistente';

function loadReloadModule(cfg, init) {
    init = init || {};
    const src = fs.readFileSync(SCRIPT, 'utf8');
    const a = src.indexOf(R_START), b = src.indexOf(R_END);
    if (a < 0 || b < 0) throw new Error('marcadores do módulo de recarga não encontrados no script');
    const mod = src.slice(a, b);

    const clock = { now: Date.now() };
    const FakeDate = new Proxy(Date, { get(t, k) { return k === 'now' ? () => clock.now : t[k]; } });
    const store = init.store || {};
    const state = { logs: [], reloads: 0, switches: [], longTimers: [], listeners: [], store };
    const ctx = {
        cfg,
        logEvent: (k, d) => state.logs.push([k, d]),
        normalize: (s) => String(s || '').toLowerCase().trim(),
        switchHunt: (slug, tentativa, origem) => state.switches.push({ slug, tentativa, origem }),
        // v3.35.0: pagehide/beforeunload gravam o registro; `state.listeners` guarda os handlers para o teste disparar
        window: { addEventListener: (ev, fn) => state.listeners.push({ ev, fn }) },
        lastRealHunt: init.lastRealHunt || null,
        // espelho de loadLastHunt() do módulo da daily (o real é testado em daily.test.js)
        loadLastHunt: () => {
            try {
                const r = JSON.parse(store.pgDiscordNotifyLastHunt || 'null');
                const slug = r && r.slug ? String(r.slug).toLowerCase() : null;
                if (!slug || ['cerulean', 'pewter', 'viridian', 'cassino', 'arena_pvp', 'goldenrod', 'shopping'].includes(slug)) return null;
                const idade = clock.now - (Number(r.at) || 0);
                return idade < 0 || idade > 24 * 60 * 60 * 1000 ? null : { slug, at: Number(r.at) || 0 };
            } catch { return null; }
        },
        localStorage: {
            getItem: (k) => (k in store ? store[k] : null),
            setItem: (k, v) => { store[k] = String(v); },
            removeItem: (k) => { delete store[k]; },
        },
        location: { reload: () => { state.reloads++; } },
        huntSlug: init.huntSlug != null ? init.huntSlug : null,
        sellRunning: Boolean(init.sellRunning),
        lastSellAt: init.lastSellAt || 0,
        lastPokeSellAt: init.lastPokeSellAt || 0,
        lastTripAt: 0,
        nextTripDelayMs: 0,
        tripRunning: Boolean(init.tripRunning),
        huntSwitch: init.huntSwitch || null,
        swapPending: null,
        awaitingDetails: init.awaitingDetails || [],
        ballAlerted: init.ballAlerted || {},
        autoBuyAttempted: {},
        levelAlerted: new Set(),
        lastFieldAt: init.lastFieldAt || 0,
        prevHuntSlug: init.prevHuntSlug || null,
        setTimeout: (fn, ms) => { if (ms >= 5000) { state.longTimers.push(fn); return 99; } fn(); return 1; },
        clearTimeout: () => {},
        Date: FakeDate,
    };
    const factory = new Function(...Object.keys(ctx), mod + `
        return {
            reloadIntervalRange, scheduleReload, reloadTick, reloadStatus, doReload, loadResume, armResume, saveResume, requestReload, requestTick,
            fieldArrived() { lastFieldAt = Date.now(); },
            get lastRealHunt() { return lastRealHunt; },
            set huntSlug(v) { huntSlug = v; },
            get nextReloadAt() { return nextReloadAt; },
            get resumeHunt() { return resumeHunt; },
            get lastSellAt() { return lastSellAt; },
            get levelAlerted() { return levelAlerted; },
            get prevHuntSlug() { return prevHuntSlug; },
        };`);
    const api = factory(...Object.values(ctx));
    api.unload = () => { for (const l of state.listeners) l.fn(); };   // simula o ⟳ do PokeGrid / F5 (pagehide + beforeunload)
    return { api, state, cfg, clock };
}

// Extrai o módulo "Daily Kill" e o executa com stubs. `init.api(url, opts)` responde o REST do jogo
// (GET /api/game/daily-kill e POST .../claim); `state.calls` guarda as chamadas, `state.switches` os switchHunt.
const D_START = '    // ---- Daily Kill';
const D_END = '    // ---- Recarga automática do painel';

function loadDailyModule(cfg, init) {
    init = init || {};
    const src = fs.readFileSync(SCRIPT, 'utf8');
    const a = src.indexOf(D_START), b = src.indexOf(D_END);
    if (a < 0 || b < 0) throw new Error('marcadores do módulo da daily não encontrados no script');
    const mod = src.slice(a, b);

    const clock = { now: Date.now() };
    const FakeDate = new Proxy(Date, { get(t, k) { return k === 'now' ? () => clock.now : t[k]; } });
    const state = { calls: [], switches: [], hooks: [], logs: [], pokesReqs: 0, longTimers: [], sent: [], store: Object.assign({}, init.store || {}) };
    const normalize = (v) => String(v || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();
    const ctx = {
        cfg,
        gameApi: (url, opts) => { state.calls.push({ url, opts }); return Promise.resolve().then(() => init.api(url, opts)); },
        logEvent: (k, d) => state.logs.push([k, d]),
        postWebhook: (k, p, m) => { state.hooks.push({ kind: k, content: p.content || '', desc: p.embeds?.[0]?.description || '', meta: m }); return Promise.resolve(true); },
        switchHunt: (slug, tentativa, origem) => state.switches.push({ slug, tentativa, origem }),
        requestPokes: () => { state.pokesReqs++; },
        playerName: () => 'Teste',
        normalize,
        huntSlugFromName: (name) => normalize(name).replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, ''),
        fmtNum: (n) => String(n),
        routeStep: () => init.routeStep || null,
        catchRouteActive: () => Boolean(init.catchTarget),
        catchTarget: init.catchTarget || null,
        huntSlug: init.huntSlug != null ? init.huntSlug : null,
        CITY_SLUGS: ['cerulean', 'pewter', 'viridian', 'cassino', 'arena_pvp'],
        // daily sozinha (v3.16.0): time, catálogo de hunts, socket e localStorage falsos
        sendGame: (m) => { state.sent.push(m); return true; },
        team: init.team || [],
        huntCatalog: init.huntCatalog || null,
        loadHuntCatalog: () => Promise.resolve(init.huntCatalog || null),
        creatureTypes: new Map(),
        huntSwitch: null,
        swapPending: null,
        localStorage: { getItem: (k) => (k in state.store ? state.store[k] : null), setItem: (k, v) => { state.store[k] = String(v); }, removeItem: (k) => { delete state.store[k]; } },
        setTimeout: (fn, ms) => { if (ms >= 5000) { state.longTimers.push(fn); return 99; } fn(); return 1; },
        clearTimeout: () => {},
        Date: FakeDate,
    };
    const factory = new Function(...Object.keys(ctx), 'function teamLeader() { return team.find(p => p.leader) || team[0] || null; }\n' + mod + `
        return {
            dailyTick, noteDailyKill, noteHuntChange, dailyStatus, dailyReturnTarget, dailyOnHunt, dailyHoldsLeader, dailyWantsHunt, dailyGoFailed,
            loadLastHunt,
            setHunt(slug) { huntSlug = slug; noteHuntChange(slug); },
            get lastRealHunt() { return lastRealHunt; },
            setTeam(t) { team = t; },
            get dailyRun() { return dailyRun; },
            get daily() { return daily; },
            get prevHuntSlug() { return prevHuntSlug; },
            get dailyHandledReset() { return dailyHandledReset; },
        };`);
    const api = factory(...Object.values(ctx));
    return { api, state, cfg, clock };
}

// Extrai o módulo "Rota de captura" e o executa com stubs. `init.fetchJson(url)` responde os arquivos públicos
// (map-markers, creatures) e `init.api(url)` o REST autenticado (pokedex, professions).
const C_START = '    // ---- Rota de captura';
const C_END = '    // ---- Daily Kill';

function loadCatchModule(cfg, init) {
    init = init || {};
    const src = fs.readFileSync(SCRIPT, 'utf8');
    const a = src.indexOf(C_START), b = src.indexOf(C_END);
    if (a < 0 || b < 0) throw new Error('marcadores do módulo de captura não encontrados no script');
    const mod = src.slice(a, b);

    const clock = { now: Date.now() };
    const FakeDate = new Proxy(Date, { get(t, k) { return k === 'now' ? () => clock.now : t[k]; } });
    const state = { calls: [], sent: [], switches: [], hooks: [], logs: [], saved: 0, longTimers: [] };
    const normalize = (v) => String(v || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();
    const ctx = {
        cfg,
        fetch: (url) => Promise.resolve().then(() => ({ ok: true, json: () => Promise.resolve(init.fetchJson(url)) })),
        gameApi: (url, opts) => { state.calls.push({ url, opts }); return Promise.resolve().then(() => init.api(url, opts)); },
        sendGame: (o) => { state.sent.push(o); return true; },
        logEvent: (k, d) => state.logs.push([k, d]),
        postWebhook: (k, p, m) => { state.hooks.push({ kind: k, content: p.content || '', desc: p.embeds?.[0]?.description || '', meta: m }); return Promise.resolve(true); },
        switchHunt: (slug, tentativa, origem) => state.switches.push({ slug, tentativa, origem }),
        saveCfg: () => { state.saved++; },
        playerName: () => 'Teste',
        normalize,
        huntSlugFromName: (name) => normalize(name).replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, ''),
        fmtNum: (n) => String(n),
        huntSlug: init.huntSlug != null ? init.huntSlug : null,
        huntSwitch: null,
        lastFieldAt: init.lastFieldAt || 0,
        lastBallId: init.lastBallId || null,
        ballCounts: init.ballCounts || {},
        ballQty: (id) => (init.ballCounts ? (init.ballCounts[id] ?? 0) : null),
        CITY_SLUGS: ['cerulean', 'pewter', 'viridian', 'cassino', 'arena_pvp'],
        dailyEnabled: () => false,
        dailyOnHunt: () => false,
        requestPokes: () => { state.pokesReqs = (state.pokesReqs || 0) + 1; },
        lastPokesReqAt: 0,
        tripRunning: false,
        setTimeout: (fn, ms) => { if (ms >= 5000) { state.longTimers.push(fn); return 99; } fn(); return 1; },
        clearTimeout: () => {},
        profWantsSpecies: init.profWantsSpecies,   // v3.52.1: a rota da profissão pedindo espécies (undefined = módulo ausente)
        Date: FakeDate,
    };
    const factory = new Function(...Object.keys(ctx), mod + `
        return {
            startCatchRoute, catchNext, catchTick, catchOnPending, catchOnResult, catchOnCooldown, catchHuntFailed, skipCatchTarget, catchOnPokes, catchOnFamily, speciesDone, speciesSource, catchOnHuntChange,
            catchPlan, catchScope, catchProgress, catchStatus, refreshPokedex, refreshProfession, catchEnsure, catchStop, catchTargetSlug, catchForProf, catchRouteActive,
            loadHuntCatalog, huntLootTable,
            setHunt(slug) { huntSlug = slug; catchOnHuntChange(slug); },
            get catchTarget() { return catchTarget; },
            get dexCaught() { return dexCaught; },
            get profession() { return profession; },
        };`);
    const api = factory(...Object.values(ctx));
    return { api, state, cfg, clock };
}

// Extrai o módulo "Venda automática de Pokémon" e o executa com stubs. `init.api(url, opts)` responde o POST de venda.
const P_START = '    // ---- Venda automática de Pokémon';
const P_END = '    // ---- Rota de captura';

function loadPokeSellModule(cfg, init) {
    init = init || {};
    const src = fs.readFileSync(SCRIPT, 'utf8');
    const a = src.indexOf(P_START), b = src.indexOf(P_END);
    if (a < 0 || b < 0) throw new Error('marcadores do módulo de venda de Pokémon não encontrados no script');
    // O helper da guarda de venda do PokeGrid mora junto do gameApi (fora do módulo): entra inteiro, para o teste
    // cobrir o liga/desliga real de `window.__pgSellGuardOn`.
    const g = src.indexOf('    // Guarda de venda do PokeGrid');
    const gEnd = src.indexOf('\n    }\n', src.indexOf('async function withoutPokeGridSellGuard', g)) + 7;
    if (g < 0 || gEnd < 7) throw new Error('helper withoutPokeGridSellGuard não encontrado no script');
    const mod = src.slice(g, gEnd) + src.slice(a, b);

    const clock = { now: Date.now() };
    const FakeDate = new Proxy(Date, { get(t, k) { return k === 'now' ? () => clock.now : t[k]; } });
    const state = { calls: [], hooks: [], logs: [], sent: [], pokesReqs: 0, awaiting: init.awaiting || [], window: init.window || {}, onPokesGet: null };
    const TIERS = [[4.0, 'Divine'], [3.0, 'Ancient'], [2.0, 'Mythic'], [1.7, 'Legendary'], [1.5, 'Epic'], [1.3, 'Rare'], [1.1, 'Uncommon'], [1.0, 'Common'], [-Infinity, 'Weak']]
        .map(([min, name], i, arr) => ({ min, name, key: name.toLowerCase(), rank: arr.length - 1 - i }));
    const ctx = {
        cfg,
        gameApi: (url, opts) => { state.calls.push({ url, body: JSON.parse(opts?.body || 'null') }); return Promise.resolve().then(() => init.api(url, opts)); },
        logEvent: (k, d) => state.logs.push([k, d]),
        postWebhook: (k, p, m) => { state.hooks.push({ kind: k, content: p.content || '', desc: p.embeds?.[0]?.description || '', meta: m }); return Promise.resolve(true); },
        requestPokes: () => { state.pokesReqs++; },
        breedKeepsPoke: init.breedKeepsPoke,   // v3.29.0: proteção do breeding (ausente = sem breeding)
        // `pokes-get` antes de vender: `init.freshPokes` é a lista que o jogo devolve na hora (ausente = jogo mudo, a
        // espera de 5 s passa com o relógio falso e a venda segue com a lista antiga).
        sendGame: (m) => { state.sent.push(m); if (m.type === 'pokes-get' && init.freshPokes && state.onPokesGet) state.onPokesGet(init.freshPokes); return true; },
        lastPokesReqAt: 0,
        tripRequest: (key, dados, motivo) => { state.trips = state.trips || []; state.trips.push({ key, motivo }); },
        localStorage: { getItem: (k) => (k in (state.store = state.store || (init.store || {})) ? state.store[k] : null), setItem: (k, v) => { state.store[k] = String(v); }, removeItem: (k) => { delete state.store[k]; } },
        playerName: () => 'Teste',
        fmtNum: (n) => String(n),
        qualityTier: (q) => (typeof q === 'number' && Number.isFinite(q)) ? TIERS.find(t => q >= t.min) : null,
        tierByKey: (key) => TIERS.find(t => t.key === String(key || '').toLowerCase()) || null,
        IV_MAX: 192,
        awaitingDetails: state.awaiting,
        TIERS,
        window: state.window,
        setTimeout: (fn, ms) => { clock.now += ms || 0; fn(); return 1; },
        clearTimeout: () => {},
        Date: FakeDate,
    };
    const factory = new Function(...Object.keys(ctx), mod + `
        return {
            pokeSellReason, pokeSellCandidates, runPokeSellCycle, pokeSellOnPokes, noteRecentCapture, pokeSellLimit, pokeSellHasRules, pokeSellKeepQ, pokeLabel,
            boxNoteCapture, boxNoteLocked, boxEstimate, pokeSellQueueCandidates, pokesNoteSilent,
            get captureQueue() { return captureQueue; },
            get lastPokesList() { return lastPokesList; },
            get lastPokeSellAt() { return lastPokeSellAt; },
        };`);
    const api = factory(...Object.values(ctx));
    state.onPokesGet = (list) => api.pokeSellOnPokes(list);
    return { api, state, cfg, clock };
}

// Extrai o módulo "Alerta de estoque de bolas" + a função checkBallStock (que fica na seção de venda) e roda com stubs.
const B_START = '    // ---- Alerta de estoque de bolas';
const B_END = '    // ---- Compra automática (REST';

function loadBallsModule(cfg, init) {
    init = init || {};
    const src = fs.readFileSync(SCRIPT, 'utf8');
    const a = src.indexOf(B_START), b = src.indexOf(B_END);
    const c = src.indexOf('    function checkBallStock() {');
    const d = src.indexOf('\n    }\n', c) + 7;
    if (a < 0 || b < 0 || c < 0) throw new Error('marcadores do módulo de bolas não encontrados no script');
    const mod = src.slice(a, b) + src.slice(c, d);

    const state = { sent: [], hooks: [], logs: [], buys: [], calls: [] };
    const ctx = {
        cfg,
        sendGame: (o) => { state.sent.push(o); return true; },
        logEvent: (k, dd) => state.logs.push([k, dd]),
        postWebhook: (k, p, m) => { state.hooks.push({ kind: k, content: p.content || '', desc: p.embeds?.[0]?.description || '', meta: m }); return Promise.resolve(true); },
        autoBuyBalls: (id, qty, min) => { state.buys.push({ id, qty, min }); },
        tripRequest: (key, dados, motivo) => { state.buys.push({ id: dados.id, qty: dados.qty, min: dados.min, viagem: key, motivo }); },
        autoBuyAttempted: {},
        gameApi: (url, opts) => { const body = opts && opts.body ? JSON.parse(opts.body) : null; state.calls.push({ url, body }); return Promise.resolve(init.api ? init.api(url, body) : Object.assign({ isVip: true, autoCatch: true }, body)); },   // v3.97.0: troca da bola do Auto-Catch
        playerName: () => 'Teste',
        setTimeout: (fn) => { fn(); return 1; },
        clearTimeout: () => {},
        Date,
    };
    const factory = new Function(...Object.keys(ctx), mod + `
        return {
            handleBalls, checkBallStock, ballQty, effectiveBallsMin, watchedBallId,
            handleAutoHelper, ballSwitchCheck, ballSwitchOnCatch, ballSwitchStatus, ballSwitchOn,
            setLastBall(id) { lastBallId = id; },
            get ballCounts() { return ballCounts; },
            get ballAlerted() { return ballAlerted; },
        };`);
    const api = factory(...Object.values(ctx));
    return { api, state, cfg };
}

// Extrai o módulo "Viagem à cidade" e roda com stubs. Timers avançam o relógio falso e rodam na hora; o socket falso
// registra as mensagens sintéticas e chama `state.onTeleport` (o teste usa para simular o set-city da tela).
const T_START = '    // ---- Viagem à cidade';
const T_END = '    // ---- Recarga automática do painel';

function loadTripModule(cfg, init) {
    init = init || {};
    const src = fs.readFileSync(SCRIPT, 'utf8');
    const a = src.indexOf(T_START), b = src.indexOf(T_END);
    if (a < 0 || b < 0) throw new Error('marcadores do módulo de viagem não encontrados no script');
    const mod = src.slice(a, b);

    const clock = { now: Date.now() };
    const FakeDate = new Proxy(Date, { get(t, k) { return k === 'now' ? () => clock.now : t[k]; } });
    const state = { sent: [], switches: [], logs: [], nudges: [], tasks: [], onTeleport: null };
    const ctx = {
        cfg,
        // v3.36.3: como no script, `leave-hunt` enviado zera a hunt (setHunt(null) em handleOutgoing) e switchHunt a preenche
        sendGame: (o) => { state.sent.push(o); if (o?.type === 'leave-hunt' && state.api) state.api.setHunt(null); return true; },
        logEvent: (k, d) => state.logs.push([k, d]),
        switchHunt: (slug, tentativa, origem) => { state.switches.push({ slug, tentativa, origem }); if (state.api) state.api.setHunt(slug); return true; },   // v3.44.0: como no script (false = espera na cidade recusou)
        normalize: (v) => String(v || '').toLowerCase().trim(),
        CITY_SLUGS: ['cerulean', 'pewter', 'viridian', 'cassino', 'arena_pvp', 'goldenrod', 'shopping'],
        huntSlug: init.huntSlug != null ? init.huntSlug : null,
        catchRouteActive: () => Boolean(init.catchTarget),
        catchTarget: init.catchTarget || null,
        routeStep: () => init.routeStep || null,
        lastRealHunt: init.lastRealHunt || null,
        huntSwitch: init.huntSwitch || null,
        swapPending: null,
        awaitingDetails: init.awaiting || [],
        lastSocket: { dispatchEvent: (ev) => { state.nudges.push(JSON.parse(ev.data)); if (state.onTeleport) state.onTeleport(); return true; } },
        MessageEvent: class { constructor(type, i) { this.type = type; this.data = i.data; } },
        sellWantedNow: () => init.wantedNow || [],
        sellCandidates: () => (init.wantedNow || []).map(id => ({ itemId: id, qty: 1, name: 'x', price: 1 })),   // v3.55.0: carga da viagem pela mochila lida
        huntLoot: new Map((init.wantedNow || []).map(id => [id, { name: 'x', qty: 1 }])),
        pokeSellCandidates: () => init.pokeCands || [],
        pokeSellListUnread: () => Boolean(init.pokesUnread),
        pokesListWanted: () => Boolean(init.pokesWanted),
        pokeSellRefreshList: () => { state.tasks.push(['time', {}]); return Promise.resolve(init.pokesReply !== false); },
        ballName: (id) => ({ 1: 'Poke Ball', 4: 'Ultra Ball' }[id] || `Ball ${id}`),
        watchedBallId: () => (init.ballId != null ? init.ballId : null),
        ballQty: () => (init.ballQty != null ? init.ballQty : null),
        effectiveBallsMin: () => init.ballsMin || 0,
        // v3.86.6: Auto Boss (`state.boss` = motivo, null = parado) e arena `*_boss`; `state.onItens` roda dentro da tarefa de itens
        bossBusy: () => Boolean(state.boss),
        bossBusyReason: () => state.boss || null,
        bossIsArena: (slug) => /_boss$/.test(String(slug || '')),
        runSellCycle: (manual, wanted, hunt) => { if (state.onItens) state.onItens(); state.tasks.push(['itens', { manual, wanted, hunt }]); return Promise.resolve(init.itens || { ok: true, total: 3, ganho: 90 }); },
        runPokeSellCycle: (manual) => { state.tasks.push(['pokes', { manual }]); return Promise.resolve(init.pokes || { ok: true, vendidos: 2, ganho: 200 }); },
        autoBuyBalls: (id, qty, min) => { state.tasks.push(['bolas', { id, qty, min }]); return Promise.resolve(init.bolas || { ok: true, bought: 100 }); },
        supplyLow: () => init.supplyLow || [],
        supplyCityWork: () => { state.tasks.push(['suprimentos', {}]); return Promise.resolve(init.suprimentos || { ok: true, compras: [] }); },
        // v3.59.0: guardar na cidade e compra do Mercado Global esperando a família (`init.depositWanted`, `init.marketFamily`)
        depositWanted: () => Boolean(init.depositWanted),
        depositCityWork: () => { state.tasks.push(['guardar', {}]); return Promise.resolve(init.guardar || { ok: true, itens: [], itensFamilia: ['3x Rare Candy'], pokes: [], erros: [] }); },
        marketFamilyWanted: () => Boolean(init.marketFamily),
        setTimeout: (fn, ms) => { clock.now += ms; fn(); return 1; },
        Date: FakeDate,
    };
    const factory = new Function(...Object.keys(ctx), mod + `
        return {
            tripRequest, tripTick, cityTrip, tripTasksFor, tripStatus, tripReturnSlug, tripOnSetCity, tripCity,
            tripIntervalRange, drawTripDelay, restartTripCycle, tripDueAt, tripLoad, tripLoadText,
            get lastTripAt() { return lastTripAt; },
            setHunt(slug) { huntSlug = slug; },
            get tripRunning() { return tripRunning; },
            get tripNeeds() { return tripNeeds; },
            get lastTripInfo() { return lastTripInfo; },
        };`);
    const api = factory(...Object.values(ctx));
    state.huntLoot = ctx.huntLoot;
    state.api = api;
    return { api, state, cfg, clock };
}

// Extrai o módulo "Clã" (v3.17.0) e o executa com stubs. `init.api(url, opts)` responde o REST (clans, convert, rankup,
// change); `init.bag` é a mochila devolvida ao `inv-get`; `init.huntCatalog`/`init.creatures` fazem o papel do catálogo.
const K_START = '    // ---- Clã: subir de rank';
const K_END = '    // ---- Viagem à cidade';

function loadClanModule(cfg, init) {
    init = init || {};
    const src = fs.readFileSync(SCRIPT, 'utf8');
    const a = src.indexOf(K_START), b = src.indexOf(K_END);
    if (a < 0 || b < 0) throw new Error('marcadores do módulo do clã não encontrados no script');
    const mod = src.slice(a, b);
    const clock = { now: Date.now() };
    const FakeDate = new Proxy(Date, { get(t, k) { return k === 'now' ? () => clock.now : t[k]; } });
    const state = { calls: [], sent: [], switches: [], hooks: [], logs: [], trips: [], hook: null };
    const normalize = (v) => String(v || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').trim();
    const cr = init.creatures || [];
    const ctx = {
        cfg,
        gameApi: (url, opts) => { state.calls.push({ url, opts }); return Promise.resolve().then(() => init.api(url, opts)); },
        sendGame: (m) => { state.sent.push(m); if (m.type === 'inv-get' && init.bag && state.hook) state.hook(init.bag); return true; },
        logEvent: (k, d) => state.logs.push([k, d]),
        postWebhook: (k, p, m) => { state.hooks.push({ kind: k, content: p.content || '', desc: p.embeds?.[0]?.description || '', meta: m }); return Promise.resolve(true); },
        playerName: () => 'Teste',
        normalize,
        fmtNum: (n) => String(n),
        switchHunt: (slug, tentativa, origem) => state.switches.push({ slug, tentativa, origem }),
        huntSlug: init.huntSlug != null ? init.huntSlug : null,
        CITY_SLUGS: ['cerulean', 'pewter', 'viridian', 'cassino', 'arena_pvp', 'goldenrod', 'shopping'],
        team: init.team || [],
        huntCatalog: init.huntCatalog || null,
        loadHuntCatalog: () => Promise.resolve(init.huntCatalog || null),
        itemsCatalog: new Map((init.items || []).map(i => [i.id, i])),
        loadItemsCatalog: () => Promise.resolve(),
        creatureTypes: new Map(cr.map(c => [c.pokeId, [c.type1 || '', c.type2 || '']])),
        creatureLoot: new Map(cr.map(c => [c.pokeId, c.loot || []])),
        creatureIdByName: new Map(cr.map(c => [normalize(c.name), c.pokeId])),
        tripRunning: false, huntSwitch: null, swapPending: null,
        dailyEnabled: () => Boolean(init.dailyOnHunt),
        dailyOnHunt: () => Boolean(init.dailyOnHunt),
        dailyHoldsLeader: () => false,
        dailyWantsHunt: () => Boolean(init.dailyOnHunt),
        tripRequest: (k, d, m) => state.trips.push({ k, m }),
        catchRouteActive: () => false,
        catchCooldownUntil: 0, catchSentAt: 0, catchSentFor: null, CATCH_SEND_GAP_MS: 3000,
        catchBallId: () => 4,
        ballQty: () => 50,
        setTimeout: (fn, ms) => { clock.now += ms; fn(); return 1; },
        Date: FakeDate,
    };
    const factory = new Function(...Object.keys(ctx), mod + `
        return {
            clanTick, clanCityWork, clanPlan, clanMissing, clanKeepsItem, clanKeepsSpecies, clanWantsCity, clanOnPending,
            clanOnInventory, clanStatus, noteClanKill, refreshClan,
            setHunt(slug) { huntSlug = slug; },
            get clanTarget() { return clanTarget; }, get clanFrom() { return clanFrom; }, get clanState() { return clanState; }, get clanWait() { return clanWait; },
        };`);
    const api = factory(...Object.values(ctx));
    state.hook = (items) => api.clanOnInventory(items);
    return { api, state, cfg, clock };
}

// Extrai o módulo "Guardar na cidade" (v3.18.0). `init.api(url, opts)` responde depot/move; `init.family` é o frame da
// família devolvido ao `family-get` (null = sem família); `init.pokes` a lista do `pokes-get`; `init.familyResp(payload)`
// decide o resultado de cada family-action (padrão ok); `init.familyReply: false` = o jogo nunca responde ao family-get.
const G_START = '    // ---- Guardar na cidade';
const G_END = '    // ---- Viagem à cidade';

function loadDepositModule(cfg, init) {
    init = init || {};
    const src = fs.readFileSync(SCRIPT, 'utf8');
    const a = src.indexOf(G_START), b = src.indexOf(G_END);
    if (a < 0 || b < 0) throw new Error('marcadores do módulo de guardar não encontrados no script');
    const mod = src.slice(a, b);
    const clock = { now: Date.now() };
    const FakeDate = new Proxy(Date, { get(t, k) { return k === 'now' ? () => clock.now : t[k]; } });
    const state = { calls: [], sent: [], hooks: [], logs: [], family: [], store: Object.assign({}, init.store || {}), set: null };
    const ctx = {
        cfg,
        gameApi: (url, opts) => { state.calls.push({ url, opts }); return Promise.resolve().then(() => init.api(url, opts)); },
        sendGame: (m) => {
            state.sent.push(m);
            if (m.type === 'family-get' && state.set && init.familyReply !== false) state.set.family(init.family === undefined ? { movesUsed: 0, movesCap: 50, frozen: false } : init.family);
            if (m.type === 'pokes-get' && state.set) state.set.pokes(init.pokes || []);
            return true;
        },
        familyDeposit: (pokeId, name) => { state.family.push({ kind: 'poke', pokeId, name }); return Promise.resolve(init.familyResp ? init.familyResp({ kind: 'poke', pokeId }) : { ok: true }); },
        familyItemDeposit: (itemId, qty, name) => { state.family.push({ kind: 'item', itemId, qty, name }); return Promise.resolve(init.familyResp ? init.familyResp({ kind: 'item', itemId }) : { ok: true }); },
        logEvent: (k, d) => state.logs.push([k, d]),
        postWebhook: (k, p, m) => { state.hooks.push({ kind: k, content: p.content || '', desc: p.embeds?.[0]?.description || '', meta: m }); return Promise.resolve(true); },
        playerName: () => 'Teste',
        normalize: (v) => String(v || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').trim(),
        loadItemsCatalog: () => Promise.resolve(new Map((init.items || []).map(i => [i.id, i]))),
        DEPOT_URL: '/api/game/depot',
        recentCaptureIds: new Map(init.recent || []),
        POKE_SELL_RECENT_MS: 2 * 60 * 1000,
        pokeSellReason: init.pokeSellReason || (() => 'sem regra'),
        pokeLabel: (p) => `${p.name} ${p.ivTotal}`,
        clanKeepsItem: init.clanKeepsItem || (() => false),
        clanKeepsSpecies: () => false,
        // v3.59.0: Mercado Global (itens comprados para a família); por padrão desligado, como sem o módulo
        marketKeepsItem: init.marketKeepsItem || (() => false),
        marketFamilyOn: init.marketFamilyOn || (() => false),
        marketFamilyEntries: init.marketFamilyEntries || (() => []),
        marketFamilyDeposited: () => { state.marketDeposited = (state.marketDeposited || 0) + 1; },
        localStorage: { getItem: (k) => (k in state.store ? state.store[k] : null), setItem: (k, v) => { state.store[k] = String(v); }, removeItem: (k) => { delete state.store[k]; } },
        setTimeout: (fn, ms) => { clock.now += ms; fn(); return 1; },
        Date: FakeDate,
    };
    const factory = new Function(...Object.keys(ctx), 'let lastFamily = null, lastFamilyAt = 0, lastPokesList = [], lastPokesAt = 0;\n' + mod + `
        return {
            depositCityWork, depositPokeCandidates, depositItemReason, depositWanted, depositStatus, noteDepositDrop, depositList,
            _set: { family(f) { lastFamily = f; lastFamilyAt++; }, pokes(l) { lastPokesList = l; lastPokesAt++; } },
            get droppedIds() { return droppedIds; },
        };`);
    const api = factory(...Object.values(ctx));
    state.set = api._set;
    return { api, state, cfg, clock };
}

// Extrai o módulo "Refil de poções e revives" (v3.21.0). `init.api(url, opts)` responde a mochila (GET /api/game/depot);
// `init.buy(kind, id, qty)` faz o papel de buyFromShop (padrão: compra tudo). Timers rodam na hora.
const S_START = '    // ---- Refil de poções e revives';
const S_END = '    // ---- Mercado Global';

function loadSupplyModule(cfg, init) {
    init = init || {};
    const src = fs.readFileSync(SCRIPT, 'utf8');
    const a = src.indexOf(S_START), b = src.indexOf(S_END);
    if (a < 0 || b < 0) throw new Error('marcadores do módulo de refil não encontrados no script');
    const mod = src.slice(a, b);
    const state = { sent: [], hooks: [], logs: [], trips: [], buys: [], calls: [], store: Object.assign({}, init.store || {}) };
    const ctx = {
        cfg,
        BUY_MAX_QTY: 10000,
        localStorage: { getItem: (k) => (k in state.store ? state.store[k] : null), setItem: (k, v) => { state.store[k] = String(v); }, removeItem: (k) => { delete state.store[k]; } },
        sendGame: (o) => { state.sent.push(o); return true; },
        gameApi: (url, opts) => { state.calls.push({ url, opts }); return Promise.resolve().then(() => (init.api ? init.api(url, opts) : {})); },
        buyFromShop: (kind, id, qty) => { state.buys.push({ kind, id, qty }); return Promise.resolve(init.buy ? init.buy(kind, id, qty) : { ok: true, bought: qty, spent: qty * 10, gold: 5000, name: null }); },
        tripRequest: (key, dados, motivo) => state.trips.push({ key, dados, motivo }),
        logEvent: (k, d) => state.logs.push([k, d]),
        postWebhook: (k, p, m) => { state.hooks.push({ kind: k, content: p.content || '', desc: p.embeds?.[0]?.description || '', meta: m }); return Promise.resolve(true); },
        playerName: () => 'Teste',
        setTimeout: (fn) => { fn(); return 1; },
        Date,
    };
    const factory = new Function(...Object.keys(ctx), mod + `
        return {
            supplySlots, supplyOn, supplyQty, supplyLow, supplyOnInventory, checkSupplyStock, supplyCityWork, requestSupplies, supplyItemName,
            get supplyAttempted() { return supplyAttempted; },
        };`);
    const api = factory(...Object.values(ctx));
    return { api, state, cfg };
}

// Extrai o módulo "Cura na Joy" (v3.22.0) e o executa com stubs. Timers rodam na hora avançando o relógio falso (a espera
// pelo set-city vira 20 voltas de 500 ms; `state.onSleep` roda a cada espera, o teste usa para simular a tela). O
// `pokes-get` responde na hora com o hp do líder tirado de `init.pokesHp` (vazio = sem resposta; null = frame sem hp).
const H_START = '    // ---- Cura na Joy';
const H_END = '    // ---- Volta da cidade';

function loadHealModule(cfg, init) {
    init = init || {};
    const src = fs.readFileSync(SCRIPT, 'utf8');
    const a = src.indexOf(H_START), b = src.indexOf(H_END);
    if (a < 0 || b < 0) throw new Error('marcadores do módulo da cura não encontrados no script');
    const mod = src.slice(a, b);
    const clock = { now: Date.now() };
    const FakeDate = new Proxy(Date, { get(t, k) { return k === 'now' ? () => clock.now : t[k]; } });
    const state = { sent: [], switches: [], logs: [], hooks: [], hunts: [], onSleep: null, cityDone: false };
    const hpQueue = Array.isArray(init.pokesHp) ? init.pokesHp.slice() : [];
    const box = {};
    const ctx = {
        cfg,
        sendGame: (o) => {
            state.sent.push(o);
            if (o.type === 'pokes-get' && hpQueue.length) {
                const hp = hpQueue.shift();
                box.api.onPokes([{ id: 'a', team: true, leader: true, slot: 0, hp: hp == null ? undefined : hp }]);
            }
            return true;
        },
        switchHunt: (slug, tentativa, origem) => state.switches.push({ slug, tentativa, origem }),
        setHunt: (slug) => { state.hunts.push(slug); box.setSlug(slug); },
        logEvent: (k, d) => state.logs.push([k, d]),
        postWebhook: (k, p, m) => { state.hooks.push({ kind: k, content: p.content || '', title: p.embeds?.[0]?.title || '', meta: m }); return Promise.resolve(true); },
        playerName: () => 'Teste',
        normalize: (v) => String(v || '').toLowerCase().trim(),
        CITY_SLUGS: ['cerulean', 'pewter', 'viridian', 'cassino', 'arena_pvp', 'goldenrod', 'shopping'],
        huntSlug: init.huntSlug != null ? init.huntSlug : null,
        lastRealHunt: init.lastRealHunt || null,
        tripRunning: Boolean(init.tripRunning),
        setTimeout: (fn, ms) => { clock.now += ms || 0; if (state.onSleep) state.onSleep(); fn(); return 1; },
        Date: FakeDate,
    };
    const factory = new Function(...Object.keys(ctx), mod + `
        return {
            api: {
                onField: healOnField, onTeleport: healOnTeleport, onLeave: healOnLeave, onSetCity: healOnSetCity, onPokes: healOnPokes,
                busy: healBusy, status: healStatus, start: healStart,
                setHunt(slug) { huntSlug = slug; if (slug) lastRealHunt = slug; },
                flush: () => new Promise(r => setImmediate(r)),
            },
            setSlug(slug) { huntSlug = slug; },
        };`);
    const out = factory(...Object.values(ctx));
    box.api = out.api; box.setSlug = out.setSlug;
    return { api: out.api, state, cfg, clock };
}

// Volta da cidade (v3.23.0): `// ---- Volta da cidade` até `// ---- Lógica principal`. `init.env` sobrescreve o estado
// dos outros módulos (tripRunning, huntSwitch, clanTarget, route...); `api.set(nome, valor)` muda huntSlug/lastRealHunt etc.
const I_START = '    // ---- Volta da cidade';
const I_END = '    // ---- Lógica principal';

function loadIdleModule(cfg, init) {
    init = init || {};
    const src = fs.readFileSync(SCRIPT, 'utf8');
    const a = src.indexOf(I_START), b = src.indexOf(I_END);
    if (a < 0 || b < 0) throw new Error('marcadores do módulo da volta da cidade não encontrados no script');
    const mod = src.slice(a, b);
    const clock = { now: init.now || 1_000_000_000_000 };
    const FakeDate = new Proxy(Date, { get(t, k) { return k === 'now' ? () => clock.now : t[k]; } });
    const state = { switches: [], logs: [], hooks: [], sent: [] };
    const hpQueue = Array.isArray(init.pokesHp) ? init.pokesHp.slice() : [];
    const box = {};
    const env = Object.assign({
        huntSlug: null, lastRealHunt: null, tripRunning: false, heal: false, huntSwitch: null, swapPending: null,
        sellRunning: false, resumeHunt: null, dailyAutoBusy: false, clanRoute: false, clanTarget: null, route: null,
        catchRoute: false, healDeaths: [], hold: false,
    }, init.env || {});
    const ctx = {
        cfg, env,
        sendGame: (o) => {
            state.sent.push(o);
            if (o.type === 'leave-hunt') env.huntSlug = null;
            if (o.type === 'pokes-get' && hpQueue.length) { const hp = hpQueue.shift(); box.api.onPokes([{ id: 'a', team: true, leader: true, hp: hp == null ? undefined : hp }]); }
            return true;
        },
        setTimeout: (fn, ms) => { clock.now += ms || 0; fn(); return 1; },
        switchHunt: (slug, tentativa, origem) => state.switches.push({ slug, tentativa, origem }),
        logEvent: (k, d) => state.logs.push([k, d]),
        postWebhook: (k, p, m) => { state.hooks.push({ kind: k, content: p.content || '', title: p.embeds?.[0]?.title || '', meta: m }); return Promise.resolve(true); },
        playerName: () => 'Teste',
        normalize: (v) => String(v || '').toLowerCase().trim(),
        CITY_SLUGS: ['cerulean', 'pewter', 'viridian', 'cassino', 'arena_pvp', 'goldenrod', 'shopping'],
        healBusy: () => env.heal,
        healLeader: (list) => list.find(p => p.team && p.leader) || null,
        huntSlugFromName: (name) => String(name || '').toLowerCase().trim().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, ''),
        clanRouteOn: () => env.clanRoute,
        routeStep: () => env.route,
        catchRouteActive: () => env.catchRoute,
        holdReason: () => (env.hold ? 'esperando na cidade (botão do painel)' : null),   // v3.44.0
        HEAL_DEATH_WINDOW_MS: 30 * 60 * 1000,
        Date: FakeDate,
    };
    // Os nomes que o módulo lê como variáveis soltas viram getters sobre `env` (via `with`).
    const scope = new Proxy({}, {
        has: (t, k) => ['huntSlug', 'lastRealHunt', 'tripRunning', 'huntSwitch', 'swapPending', 'sellRunning', 'resumeHunt', 'dailyAutoBusy', 'clanTarget', 'healDeaths'].includes(k),
        get: (t, k) => env[k],
        set: (t, k, v) => { env[k] = v; return true; },
    });
    const factory = new Function('scope', ...Object.keys(ctx), `with (scope) { ${mod}
        return {
            tick: idleTick, running: () => idleRunning, onHuntChange: idleOnHuntChange, onAlive: idleOnAlive, onPokes: idleOnPokes, status: idleStatus, since: idleSinceAt,
            set(k, v) { env[k] = v; },
        }; }`);
    const api = factory(scope, ...Object.values(ctx));
    box.api = api;
    return { api, state, cfg, clock, env };
}

// Extrai o módulo "Daily Gift" (v3.24.0) e o executa com stubs. `init.api(url, opts)` responde o REST (GET/POST
// /api/game/daily, GET /api/game/gifts, POST /api/game/gifts/{id}/claim). Timers curtos rodam na hora; `clock.now` é o relógio.
const F_START = '    // ---- Daily Gift';
const F_END = '    // ---- Passe de Temporada';

function loadGiftModule(cfg, init) {
    init = init || {};
    const src = fs.readFileSync(SCRIPT, 'utf8');
    const a = src.indexOf(F_START), b = src.indexOf(F_END);
    if (a < 0 || b < 0) throw new Error('marcadores do módulo do Daily Gift não encontrados no script');
    const mod = src.slice(a, b);
    const clock = { now: Date.now() };
    const FakeDate = new Proxy(Date, { get(t, k) { return k === 'now' ? () => clock.now : t[k]; } });
    const state = { calls: [], hooks: [], logs: [], longTimers: [], sent: [], inHunt: init.inHunt !== false };
    const normalize = (v) => String(v || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();
    const ctx = {
        cfg,
        sendGame: (m) => { state.sent.push(m); return true; },   // v3.101.0: boosts do Gift Center
        tripInHunt: () => state.inHunt,
        dgBusy: () => Boolean(state.dungeon),
        gameApi: (url, opts) => { state.calls.push({ url, opts }); return Promise.resolve().then(() => init.api(url, opts)); },
        logEvent: (k, d) => state.logs.push([k, d]),
        postWebhook: (k, p, m) => { state.hooks.push({ kind: k, content: p.content || '', desc: p.embeds?.[0]?.description || '', meta: m }); return Promise.resolve(true); },
        playerName: () => 'Teste',
        normalize,
        fmtNum: (n) => String(n),
        setTimeout: (fn, ms) => { if (ms >= 5000) { state.longTimers.push(fn); return 99; } fn(); return 1; },
        clearTimeout: () => {},
        Date: FakeDate,
    };
    const factory = new Function(...Object.keys(ctx), mod + `
        return {
            giftTick, giftStatus, giftCenterMode, scheduleGiftCheck, parseGift,
            boostTick, boostOnFrame, boostCheck, boostStatus, boostGiftKey, boostKeys, boostHoldsGift, boostReset,
            get gift() { return gift; },
            get giftLast() { return giftLast; },
            get giftFailedAt() { return giftFailedAt; },
            get giftCenterCount() { return giftCenterCount; },
        };`);
    const api = factory(...Object.values(ctx));
    return { api, state, cfg, clock };
}

// Extrai o módulo "Passe de Temporada" (v3.90.0): do marcador até o Breeding. `init.api(url, opts)` responde GET/POST.
const PS_START = '    // ---- Passe de Temporada';
const PS_END = '    // ---- Breeding automático';
function loadPassModule(cfg, init) {
    init = init || {};
    const src = fs.readFileSync(SCRIPT, 'utf8');
    const a = src.indexOf(PS_START), b = src.indexOf(PS_END);
    if (a < 0 || b < 0) throw new Error('marcadores do módulo do Passe de Temporada não encontrados no script');
    const mod = src.slice(a, b);
    const clock = { now: Date.now() };
    const FakeDate = new Proxy(Date, { get(t, k) { return k === 'now' ? () => clock.now : t[k]; } });
    const state = { calls: [], hooks: [], logs: [], longTimers: [], events: [] };
    const ctx = {
        cfg,
        gameApi: (url, opts) => { state.calls.push({ url, opts }); return Promise.resolve().then(() => init.api(url, opts)); },
        logEvent: (k, d) => state.logs.push([k, d]),
        postWebhook: (k, p, m) => { state.hooks.push({ kind: k, content: p.content || '', desc: p.embeds?.[0]?.description || '', meta: m }); return Promise.resolve(true); },
        playerName: () => 'Teste',
        fmtNum: (n) => String(n),
        setTimeout: (fn, ms) => { if (ms >= 5000) { state.longTimers.push(fn); return 99; } fn(); return 1; },
        clearTimeout: () => {},
        Date: FakeDate,
        window: { dispatchEvent: (e) => state.events.push(e.type) },
        Event: class { constructor(t) { this.type = t; } },
    };
    const factory = new Function(...Object.keys(ctx), mod + `
        return {
            passTick, passStatus, schedulePassCheck, parsePass,
            get pass() { return pass; },
            get passLast() { return passLast; },
            get passFailedAt() { return passFailedAt; },
        };`);
    const api = factory(...Object.values(ctx));
    return { api, state, cfg, clock };
}

// Extrai o módulo "IV e qualidade do indivíduo capturado" (espera pelo poke-delta / plano B pokes-get). Timers ficam em
// `state.timers` ({ fn, ms, id }); `state.fire(ms)` dispara os pendentes com esse prazo; `clock.now` controla o Date.now().
const DT_START = '    // ---- IV e qualidade do indivíduo capturado';
const DT_END = '    // ---- Alerta de nível do líder';

function loadDetailsModule(cfg, init) {
    init = init || {};
    const src = fs.readFileSync(SCRIPT, 'utf8');
    const a = src.indexOf(DT_START), b = src.indexOf(DT_END);
    if (a < 0 || b < 0) throw new Error('marcadores do módulo de detalhes não encontrados no script');
    const mod = src.slice(a, b);

    const clock = { now: 1_000_000 };
    const state = { sent: [], logs: [], timers: [], recent: [], clock };
    let nextId = 1;
    state.fire = (ms) => {
        const due = state.timers.filter(t => t.ms === ms);
        state.timers = state.timers.filter(t => t.ms !== ms);
        clock.now += ms;
        for (const t of due) t.fn();
    };
    const FakeDate = class extends Date {
        constructor(...args) { super(...(args.length ? args : [clock.now])); }
        static now() { return clock.now; }
    };
    const ctx = {
        cfg,
        TAG: '[teste]',
        logEvent: (k, dd) => state.logs.push([k, dd]),
        normalize: (sx) => String(sx || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim(),
        noteRecentCapture: (id) => state.recent.push(id),
        setTimeout: (fn, ms) => { const id = nextId++; state.timers.push({ fn, ms, id }); return id; },
        clearTimeout: (id) => { state.timers = state.timers.filter(t => t.id !== id); },
        Date: FakeDate,
    };
    const factory = new Function(...Object.keys(ctx), mod + `
        return {
            withDetails, handlePokeDelta, handlePokesList, passesQualityFilter, qualityTier,
            get awaiting() { return awaitingDetails.length; },
            get pendentes() { return pendingDeltas.length; },
            DETAILS_TIMEOUT_MS, DETAILS_POKES_MS, DETAILS_PRE_MS, DETAILS_PAIR_MS,
            setSocket(ws) { lastSocket = ws; },
        };`);
    const api = factory(...Object.values(ctx));
    return { api, state, cfg, clock };
}

// Extrai o módulo "Evolução automática" (v3.25.0). `init.api(url, opts)` responde GET/POST /api/game/evolve; `init.city` é
// a cidade da viagem (padrão cerulean). Timers rodam na hora.
const E_START = '    // ---- Evolução automática';
const E_END = '    // ---- Poke Slot Machine';

function loadEvolveModule(cfg, init) {
    init = init || {};
    const src = fs.readFileSync(SCRIPT, 'utf8');
    const a = src.indexOf(E_START), b = src.indexOf(E_END);
    if (a < 0 || b < 0) throw new Error('marcadores do módulo de evolução não encontrados no script');
    const mod = src.slice(a, b);
    // v3.39.0: `init.family` = itens do depot da família ({ itemId, quantity, name }); `init.familyReply: false` = `family-get`
    // sem resposta; `init.familyWithdraw(itemId, qty)` responde à retirada ({ ok, motivo }; padrão ok e desconta de `state.family`).
    // Timers avançam o relógio falso (`clock.now`) na hora.
    const clock = { now: Date.UTC(2026, 9, 16, 12, 0, 0) };
    const FakeDate = new Proxy(Date, { get(t, k) { return k === 'now' ? () => clock.now : t[k]; } });
    const state = { sent: [], hooks: [], logs: [], trips: [], calls: [], pokesReqs: 0, family: Array.isArray(init.family) ? init.family.map(i => Object.assign({}, i)) : [], familyAt: 0, familyWithdraws: [] };
    const ctx = {
        cfg,
        sendGame: (o) => {
            state.sent.push(o);
            if (o.type === 'family-get' && init.familyReply !== false) state.familyAt = clock.now + 1;
            return true;
        },
        gameApi: (url, opts) => { state.calls.push({ url, method: opts?.method || 'GET', body: opts?.body ? JSON.parse(opts.body) : null }); return Promise.resolve().then(() => (init.api ? init.api(url, opts) : {})); },
        tripRequest: (key, dados, motivo) => state.trips.push({ key, dados, motivo }),
        requestPokes: () => { state.pokesReqs++; },
        tripCity: () => init.city || 'cerulean',
        logEvent: (k, d) => state.logs.push([k, d]),
        postWebhook: (k, p, m) => { state.hooks.push({ kind: k, content: p.content || '', desc: p.embeds?.[0]?.description || '', meta: m }); return Promise.resolve(true); },
        playerName: () => 'Teste',
        familyDepotItems: () => state.family,
        familyDepotAt: () => state.familyAt,
        familyItemWithdraw: (itemId, quantity, name) => {
            state.familyWithdraws.push({ itemId, quantity, name });
            if (init.familyWithdraw) return Promise.resolve(init.familyWithdraw(itemId, quantity));
            const it = state.family.find(i => Number(i.itemId) === Number(itemId));
            if (!it || Number(it.quantity) < quantity) return Promise.resolve({ ok: false, motivo: 'o jogo respondeu, mas o movimento não apareceu no depósito' });
            it.quantity -= quantity;
            return Promise.resolve({ ok: true });
        },
        setTimeout: (fn, ms) => { clock.now += Number(ms) || 0; fn(); return 1; },
        Date: FakeDate,
    };
    const factory = new Function(...Object.keys(ctx), mod + `
        return {
            evolveOnPokes, evolveOnPokeXp, evolveCityWork, evolveCandidates, evolveWanted, evolveStatus, evolveMissing, evolveCovered,
            get evolveAttempted() { return evolveAttempted; },
            get evolveTeam() { return evolveTeam; },
        };`);
    const api = factory(...Object.values(ctx));
    return { api, state, cfg, clock };
}

// Extrai o módulo "Poke Slot Machine" (v3.26.0). `init.api(url, opts)` responde GET /api/game/golden-stars e POST .../roll,
// .../pick; `init.city` é a cidade da viagem (padrão cerulean); `clock.now` é o relógio e `clock.rnd` o Math.random (0..1).
// Timers rodam na hora (as esperas "humanas" não contam).
const SM_START = '    // ---- Poke Slot Machine';
const SM_END = '    // ---- Daily Gift';

function loadSlotModule(cfg, init) {
    init = init || {};
    const src = fs.readFileSync(SCRIPT, 'utf8');
    const a = src.indexOf(SM_START), b = src.indexOf(SM_END);
    if (a < 0 || b < 0) throw new Error('marcadores do módulo da slot machine não encontrados no script');
    const mod = src.slice(a, b);
    const clock = { now: Date.UTC(2026, 9, 2, 12, 0, 0), rnd: 0 };
    const FakeDate = new Proxy(Date, { get(t, k) { return k === 'now' ? () => clock.now : t[k]; } });
    const FakeMath = new Proxy(Math, { get(t, k) { return k === 'random' ? () => clock.rnd : t[k]; } });
    const state = { sent: [], hooks: [], logs: [], trips: [], calls: [] };
    const normalize = (v) => String(v || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();
    const ctx = {
        cfg,
        sendGame: (o) => { state.sent.push(o); return true; },
        gameApi: (url, opts) => { state.calls.push({ url, method: opts?.method || 'GET', body: opts?.body ? JSON.parse(opts.body) : null }); return Promise.resolve().then(() => (init.api ? init.api(url, opts) : {})); },
        tripRequest: (key, dados, motivo) => state.trips.push({ key, dados, motivo }),
        tripCity: () => init.city || 'cerulean',
        logEvent: (k, d) => state.logs.push([k, d]),
        postWebhook: (k, p, m) => { state.hooks.push({ kind: k, content: p.content || '', desc: p.embeds?.[0]?.description || '', color: p.embeds?.[0]?.color, meta: m }); return Promise.resolve(true); },
        playerName: () => 'Teste',
        normalize,
        fmtNum: (n) => String(n),
        setTimeout: (fn) => { fn(); return 1; },
        Date: FakeDate,
        Math: FakeMath,
    };
    const factory = new Function(...Object.keys(ctx), mod + `
        return {
            slotTick, slotRead, slotCityWork, slotStatus, slotWanted, slotReadySlots, slotPending, slotWantedList, parseSlotState, slotNextEventAt,
            SLOT_POLL_MS, SLOT_RETRY_MS, SLOT_CITY,
            get slotState() { return slotState; },
            get slotLast() { return slotLast; },
            get slotFailedAt() { return slotFailedAt; },
            get slotTriedAt() { return slotTriedAt; },
            get slotFetchedAt() { return slotFetchedAt; },
        };`);
    const api = factory(...Object.values(ctx));
    return { api, state, cfg, clock };
}

// Extrai o módulo "Breeding automático" (v3.29.0). `init.api(url, opts)` responde GET center/quote e POST breed/hatch;
// `init.pokes` é a lista `pokes` inicial (o módulo lê `state.pokes`, mutável); `init.freshPokes(n)` devolve a lista que o jogo
// manda ao n-ésimo `pokes-get`; `init.family` = { pokes, items } do depot; `init.familyAction(payload)` responde às retiradas
// ({ ok, motivo }); `clock.now` é o relógio (as esperas avançam o relógio); `clock.rnd` o Math.random.
const BR_START = '    // ---- Breeding automático';
const BR_END = '    // ---- Clã: subir de rank';

function loadBreedModule(cfg, init) {
    init = init || {};
    const src = fs.readFileSync(SCRIPT, 'utf8');
    const a = src.indexOf(BR_START), b = src.indexOf(BR_END);
    if (a < 0 || b < 0) throw new Error('marcadores do módulo de breeding não encontrados no script');
    const mod = src.slice(a, b);
    const clock = { now: Date.UTC(2026, 9, 9, 12, 0, 0), rnd: 0 };
    const FakeDate = new Proxy(Date, { get(t, k) { return k === 'now' ? () => clock.now : t[k]; } });
    const FakeMath = new Proxy(Math, { get(t, k) { return k === 'random' ? () => clock.rnd : t[k]; } });
    const store = Object.assign({}, init.store || {});   // v3.74.0: localStorage (origem da caça da comida)
    const state = { sent: [], hooks: [], logs: [], trips: [], calls: [], familyActions: [], boxMoves: [], switches: [], store, saves: 0, pokes: Array.isArray(init.pokes) ? init.pokes.slice() : [], family: init.family || { pokes: [], items: [] }, pokesGets: 0, onPokes: null, onFamily: null, onBoxMoved: null, onError: null };
    const normalize = (v) => String(v || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();
    const ctx = {
        cfg,
        IV_MAX: 192,
        normalize,
        fmtNum: (n) => String(n),
        lastPokesList: state.pokes,
        lastFamilyDepot: state.family,
        captureQueue: Array.isArray(init.queue) ? init.queue : [],   // v3.47.0: fila de capturas sem frame (conta no teto de protegidos)
        tripRunning: false,
        sendGame: (m) => {
            state.sent.push(m);
            if (m.type === 'pokes-get' && init.freshPokes) { const l = init.freshPokes(++state.pokesGets); if (l && state.onPokes) { state.pokes.splice(0, state.pokes.length, ...l); state.onPokes(state.pokes); } }
            if (m.type === 'family-get' && init.familyReply !== false && state.onFamily) state.onFamily();
            // v3.49.0: Breeding Box — `init.breedBoxMove(m, state)` responde ({ moved, skipped, frame? } | { error } | null = padrão); o padrão
            // troca cada Pokémon movido por uma cópia com `breedingBox` (os fixtures são compartilhados entre os casos), manda a lista nova
            // (como o servidor faz) e o frame `breedbox-moved`
            if (m.type === 'breedbox-move') {
                state.boxMoves.push(m);
                const r = init.breedBoxMove ? init.breedBoxMove(m, state) : null;
                if (r && r.error) { if (state.onError) state.onError({ type: 'error', message: r.error }); }
                else {
                    if (!r) state.pokes.forEach((p, i) => { if (p && m.pokeIds.includes(String(p.id))) state.pokes[i] = Object.assign({}, p, { breedingBox: m.dir === 'in' }); });
                    if (!r || r.frame !== false) { if (state.onPokes) state.onPokes(state.pokes); }
                    if (state.onBoxMoved) state.onBoxMoved(Object.assign({ type: 'breedbox-moved', moved: m.pokeIds.length, skipped: 0 }, r || {}));
                }
            }
            return true;
        },
        gameApi: (url, opts) => { state.calls.push({ url, method: opts?.method || 'GET', body: opts?.body ? JSON.parse(opts.body) : null }); return Promise.resolve().then(() => (init.api ? init.api(url, opts) : {})); },
        familyAction: (payload, evento, dados, check) => { state.familyActions.push(payload); const r = init.familyAction ? init.familyAction(payload, check) : { ok: true }; state.logs.push([evento, Object.assign({}, dados, { ok: r.ok })]); return Promise.resolve(r); },
        tripRequest: (key, dados, motivo) => state.trips.push({ key, dados, motivo }),
        logEvent: (k, d) => state.logs.push([k, d]),
        postWebhook: (k, p, m) => { state.hooks.push({ kind: k, content: p.content || '', desc: p.embeds?.[0]?.description || '', color: p.embeds?.[0]?.color, meta: m }); return Promise.resolve(true); },
        playerName: () => 'Teste',
        saveCfg: () => { state.saves++; },
        // v3.74.0: caça da comida — mapa de hunts, troca de hunt, cidades, nível do time, hunt padrão e localStorage
        huntCatalog: init.huntCatalog,
        switchHunt: (slug, tentativa, origem) => { state.switches.push({ slug, tentativa, origem }); return true; },
        CITY_SLUGS: ['cerulean', 'pewter', 'viridian', 'cassino', 'arena_pvp', 'goldenrod', 'shopping'],
        clanLevelCap: () => init.levelCap || 400,
        idleDefaultSlug: () => init.idleSlug || null,
        localStorage: { getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: (k) => { delete store[k]; } },
        setTimeout: (fn, ms) => { clock.now += ms || 0; fn(); return 1; },
        Date: FakeDate,
        Math: FakeMath,
    };
    const factory = new Function(...Object.keys(ctx), 'let huntSlug = ' + JSON.stringify(init.huntSlug || null) + ';' + String.fromCharCode(10) + mod + `
        return {
            breedSupplyParse, breedSupplyText, breedSupplyServes, breedSupplyWantedIds, breedSupplyKeepsPoke, breedSupplyTripWanted, breedSupplyLine, breedSupplyOn, breedSupplyOnFamily, breedSupplyNoteWithdraw, breedSupplyMissing,
            breedHuntTick, breedHuntOnPending, breedHuntOnCapture, breedHuntLine, breedHuntOnHuntChange,
            get breedHuntNeed() { return breedHuntNeed; },
            get breedHuntTarget() { return breedHuntTarget; },
            setHuntSlug: (v) => { huntSlug = v; },
            breedTick, breedCycle, breedPlan, breedCityWork, breedHatch, breedOnPokes, breedOnFamily, breedKeepsPoke, breedFoodReason, breedFoodList, breedFoodPick,
            breedCheckQuote, breedStoneNeeds, parseBreedCenter, breedTrunk, breedLines, breedActiveLines, breedStatus, breedFoodStatus, breedWanted, breedReset,
            BREED_POLL_MS, BREED_RETRY_MS, breedKeepMax, breedKept, breedUnits, breedFoodLine, breedFoodTrunkReason, breedFoodTrunkList, breedFoodTrunkPick, breedFoodGens, breedFoodMinQ, breedMaxQ, breedLineDone,
            breedBoxMove, breedOnBoxMoved, breedOnError, breedInBox,
            get breedPlanned() { return breedPlanned; },
            get breedWait() { return breedWait; },
            get breedCenter() { return breedCenter; },
            get breedLast() { return breedLast; },
        };`);
    const api = factory(...Object.values(ctx));
    state.onPokes = (l) => api.breedOnPokes(l);
    state.onFamily = () => api.breedOnFamily();
    state.onBoxMoved = (m) => api.breedOnBoxMoved(m);
    state.onError = (m) => api.breedOnError(m);
    return { api, state, cfg, clock };
}


// Extrai o módulo da Guild (v3.30.0+) junto com o da Pesca (`// ---- Guild` até `// ---- Clã`). `init.guild` = frame `guild`
// entregue por `api.handleGuild`; `init.api(url, opts)` responde o REST da pesca; `init.huntCatalog`/`init.creatures` como no clã;
// timers >= 1 s ficam em `state.timers` e `state.fire(ms)` dispara os desse prazo; `state.switches` = trocas de hunt pedidas.
const GU_START = '    // ---- Guild (v3.30.0)';
const GU_END = '    // ---- Clã: subir de rank sozinho';

function loadGuildModule(cfg, init) {
    init = init || {};
    const src = fs.readFileSync(SCRIPT, 'utf8');
    const a = src.indexOf(GU_START), b = src.indexOf(GU_END);
    if (a < 0 || b < 0) throw new Error('marcadores do módulo da guild não encontrados no script');
    const mod = src.slice(a, b);
    const clock = { now: Date.now() };
    const FakeDate = new Proxy(Date, { get(t, k) { return k === 'now' ? () => clock.now : t[k]; } });
    const store = Object.assign({}, init.store || {});   // v3.46.0: localStorage (origem da rota em pgDiscordNotifyGuild)
    const state = { calls: [], sent: [], switches: [], hooks: [], logs: [], timers: [], fire: null, store };
    const normalize = (v) => String(v || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').trim();
    const huntSlugFromName = (name) => normalize(name).replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
    const CITY = ['cerulean', 'pewter', 'viridian', 'cassino', 'arena_pvp', 'goldenrod', 'shopping'];
    const cr = init.creatures || [];
    const creatureLoot = new Map(cr.map(c => [c.pokeId, c.loot || []]));
    let tid = 0;
    const ctx = {
        cfg,
        TAG: '[teste]',
        gameApi: (url, opts) => { state.calls.push({ url, opts }); return Promise.resolve().then(() => init.api ? init.api(url, opts) : {}); },
        sendGame: (m) => { state.sent.push(m); return true; },
        logEvent: (k, d) => state.logs.push([k, d]),
        postWebhook: (k, p, m) => { state.hooks.push({ kind: k, content: p.content || '', desc: p.embeds?.[0]?.description || '', meta: m }); return Promise.resolve(true); },
        playerName: () => 'Teste',
        normalize,
        huntSlugFromName,
        switchHunt: (slug, tentativa, origem) => { state.switches.push({ slug, tentativa, origem }); },
        huntSlug: init.huntSlug != null ? init.huntSlug : null,
        CITY_SLUGS: CITY,
        // v3.46.0: hunt padrão do painel (módulo da parada na cidade) e localStorage, para a volta da rota
        idleDefaultSlug: (d) => { const h = huntSlugFromName((d || cfg).cityIdleHunt || ''); return h && !CITY.includes(h) ? h : null; },
        localStorage: { getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: (k) => { delete store[k]; } },
        team: init.team || [],
        huntCatalog: init.huntCatalog || null,
        loadHuntCatalog: () => Promise.resolve(init.huntCatalog || null),
        loadItemsCatalog: () => Promise.resolve(),
        creatureLoot,
        lootPerKill: (speciesId, itemName) => (creatureLoot.get(Number(speciesId)) || []).filter(l => normalize(l?.name) === normalize(itemName)).reduce((a, l) => a + (Number(l.chance) || 0) / 100000 * ((Number(l.minCount) || 1) + (Number(l.maxCount) || Number(l.minCount) || 1)) / 2, 0),
        tripRunning: false, huntSwitch: null, swapPending: null,
        dailyWantsHunt: () => Boolean(init.dailyOnHunt),
        healBusy: () => false,
        setTimeout: (fn, ms) => { const id = ++tid; if (ms >= 1000) state.timers.push({ id, fn, ms }); else fn(); return id; },
        clearTimeout: (id) => { const i = state.timers.findIndex(t => t.id === id); if (i >= 0) state.timers.splice(i, 1); },
        Date: FakeDate,
        console,
    };
    state.fire = (ms) => { const due = state.timers.filter(t => t.ms <= ms); state.timers = state.timers.filter(t => t.ms > ms); clock.now += ms; for (const t of due) t.fn(); };
    const factory = new Function(...Object.keys(ctx), mod + `
        return {
            handleGuild, guildRouteTick, guildPlan, guildStatus, guildRouteLine, guildKeepsItem, guildOnHuntChange, guildOnFishingCooldown, guildActionDone, guildOnError, fishOnMessage, guildOnKill, guildRouteOrder, guildOrderText, guildReturnTarget,
            setHunt(slug) { huntSlug = slug; },
            get guildTarget() { return guildTarget; }, get guildFrom() { return guildFrom; }, get guildWait() { return guildWait; }, get guildPending() { return guildPending; }, get guildLast() { return guildLast; },
        };`);
    const api = factory(...Object.values(ctx));
    return { api, state, cfg, clock };
}

// Farm por lista (v3.33.0): `// ---- Farm por lista` até `// ---- Guild (v3.30.0)`. `init.huntCatalog` (map-markers já resolvido),
// `init.creatures` (loot por speciesId), `init.items` (catálogo público id -> { name }), `init.huntSlug`, `init.team`, `init.env`
// ({ tripRunning, huntSwitch, swapPending, dailyOnHunt, healBusy }, mutável em `state.env`). Timers >= 1 s ficam em `state.timers`;
// `state.fire(ms)` dispara os desse prazo e avança o relógio; `state.saves` conta os saveCfg.
const FM_START = '    // ---- Farm por lista';
const FM_END = '    // ---- Guild (v3.30.0)';
function loadFarmModule(cfg, init) {
    init = init || {};
    const src = fs.readFileSync(SCRIPT, 'utf8');
    const a = src.indexOf(FM_START), b = src.indexOf(FM_END);
    if (a < 0 || b < 0) throw new Error('marcadores do módulo do farm não encontrados no script');
    const mod = src.slice(a, b);
    const clock = { now: Date.now() };
    const FakeDate = new Proxy(Date, { get(t, k) { return k === 'now' ? () => clock.now : t[k]; } });
    const env = Object.assign({ tripRunning: false, huntSwitch: null, swapPending: null, dailyOnHunt: false, healBusy: false }, init.env || {});
    const state = { sent: [], switches: [], hooks: [], logs: [], timers: [], saves: 0, env, fire: null };
    const normalize = (v) => String(v || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').trim();
    const cr = init.creatures || [];
    const creatureLoot = new Map(cr.map(c => [c.pokeId, c.loot || []]));
    const itemsCatalog = new Map((init.items || []).map(i => [Number(i.id), i]));
    let tid = 0;
    const ctx = {
        cfg,
        TAG: '[teste]',
        logEvent: (k, d) => state.logs.push([k, d]),
        postWebhook: (k, p, m) => { state.hooks.push({ kind: k, content: p.content || '', desc: p.embeds?.[0]?.description || '', meta: m }); return Promise.resolve(true); },
        playerName: () => 'Teste',
        saveCfg: () => { state.saves++; },
        normalize,
        huntSlugFromName: (name) => normalize(name).replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, ''),
        switchHunt: (slug, tentativa, origem) => { state.switches.push({ slug, tentativa, origem }); },
        huntSlug: init.huntSlug != null ? init.huntSlug : null,
        CITY_SLUGS: ['cerulean', 'pewter', 'viridian', 'cassino', 'arena_pvp', 'goldenrod', 'shopping'],
        team: init.team || [],
        clanLevelCap: () => { const t = init.team || []; return t.length ? Math.max(...t.map(p => Number(p.level) || 0)) : 9999; },
        huntCatalog: init.huntCatalog || null,
        loadHuntCatalog: () => Promise.resolve(init.huntCatalog || null),
        loadItemsCatalog: () => Promise.resolve(itemsCatalog),
        itemsCatalog,
        huntLoot: new Map(),
        lootPerKill: (speciesId, itemName) => (creatureLoot.get(Number(speciesId)) || []).filter(l => normalize(l?.name) === normalize(itemName)).reduce((a, l) => a + (Number(l.chance) || 0) / 100000 * ((Number(l.minCount) || 1) + (Number(l.maxCount) || Number(l.minCount) || 1)) / 2, 0),
        get tripRunning() { return env.tripRunning; }, get huntSwitch() { return env.huntSwitch; }, get swapPending() { return env.swapPending; },
        dailyWantsHunt: () => Boolean(env.dailyOnHunt),
        healBusy: () => Boolean(env.healBusy),
        setTimeout: (fn, ms) => { const id = ++tid; if (ms >= 1000) state.timers.push({ id, fn, ms }); else fn(); return id; },
        clearTimeout: (id) => { const i = state.timers.findIndex(t => t.id === id); if (i >= 0) state.timers.splice(i, 1); },
        Date: FakeDate,
        console,
    };
    state.fire = (ms) => { const due = state.timers.filter(t => t.ms <= ms); state.timers = state.timers.filter(t => t.ms > ms); clock.now += ms; for (const t of due) t.fn(); };
    // getters do ctx viram parâmetros simples da Function: o módulo lê `tripRunning` etc. como variáveis, então passamos funções
    // de leitura por meio de um objeto `__env` e reescrevemos as referências no recorte.
    const modEnv = mod.replace(/\btripRunning\b/g, '__env.tripRunning').replace(/\bhuntSwitch\b/g, '__env.huntSwitch').replace(/\bswapPending\b/g, '__env.swapPending');
    const names = Object.keys(ctx).filter(k => !['tripRunning', 'huntSwitch', 'swapPending'].includes(k)).concat('__env');
    const values = names.map(k => (k === '__env' ? env : ctx[k]));
    const factory = new Function(...names, modEnv + `
        return {
            farmTick, farmOnKill, farmOnHuntChange, farmHuntFailed, farmReset, farmLine, farmKeepsItem, farmCurrent, parseFarmLine, parseFarmText, farmHuntFor, farmList, farmOn,
            setHunt(slug) { huntSlug = slug; },
            get farmTarget() { return farmTarget; }, get farmFrom() { return farmFrom; }, get farmWait() { return farmWait; }, get farmSkipped() { return farmSkipped; },
        };`);
    const api = factory(...values);
    return { api, state, cfg, clock };
}


// Verificação humana (v3.40.0): `// ---- Verificação humana` até `// ---- Cura na Joy`. `init.api(url)` responde ao GET
// /api/auth/human (pode ser trocado em `state.api`); `state.dom` simula a janela e o widget (`overlay`, `widgetOn`); timers ficam em
// `state.timers` e `state.fire(ms)` dispara os desse prazo (intervalos continuam); `state.events` guarda os `dispatchEvent`.
const HM_START = '    // ---- Verificação humana';
const HM_END = '    // ---- Cura na Joy';

function loadHumanModule(cfg, init) {
    init = init || {};
    const src = fs.readFileSync(SCRIPT, 'utf8');
    const a = src.indexOf(HM_START), b = src.indexOf(HM_END);
    if (a < 0 || b < 0) throw new Error('marcadores do módulo da verificação humana não encontrados no script');
    const mod = src.slice(a, b);
    const clock = { now: 1_700_000_000_000 };
    const state = { logs: [], hooks: [], timers: [], events: [], listeners: {}, dom: { overlay: false, widgetOn: false }, apiCalls: [], clock };
    state.api = init.api || (async () => ({ mode: 'on', until: new Date(clock.now + 3600000).toISOString(), renewBeforeMs: 300000 }));
    let nextId = 1;
    state.fire = async (ms) => {
        const due = state.timers.filter(t => t.ms === ms);
        state.timers = state.timers.filter(t => t.ms !== ms || t.interval);
        clock.now += ms;
        for (const t of due) await t.fn();
        await new Promise(r => setImmediate(r));
    };
    const FakeDate = class extends Date {
        constructor(...args) { super(...(args.length ? args : [clock.now])); }
        static now() { return clock.now; }
    };
    const ctx = {
        cfg: cfg || {},
        TAG: '[teste]',
        logEvent: (k, d) => state.logs.push([k, d]),
        postWebhook: (k, p, m) => { state.hooks.push({ kind: k, content: p.content || '', title: p.embeds?.[0]?.title || '', meta: m }); return Promise.resolve(true); },
        playerName: () => 'Teste',
        gameApi: async (url, opts) => { state.apiCalls.push(url); return state.api(url, opts); },
        huntSlug: init.huntSlug || null,
        setTimeout: (fn, ms) => { const id = nextId++; state.timers.push({ fn, ms, id }); return id; },
        clearTimeout: (id) => { state.timers = state.timers.filter(t => t.id !== id); },
        setInterval: (fn, ms) => { const id = nextId++; state.timers.push({ fn, ms, id, interval: true }); return id; },
        clearInterval: (id) => { state.timers = state.timers.filter(t => t.id !== id); },
        window: {
            addEventListener: (name, fn) => { (state.listeners[name] = state.listeners[name] || []).push(fn); },
            dispatchEvent: (ev) => { state.events.push(ev.type); for (const fn of state.listeners[ev.type] || []) fn(ev); return true; },
        },
        CustomEvent: class { constructor(type) { this.type = type; } },
        document: {
            body: {},
            querySelectorAll: () => state.dom.overlay ? [{ textContent: '🧑 Confirme que você é humano' }] : [],
            getElementById: (id) => id === 'pw-turnstile-host' && state.dom.widgetOn ? { classList: { contains: (c) => c === 'on' } } : null,
        },
        Date: FakeDate,
    };
    const factory = new Function(...Object.keys(ctx), mod + `
        return {
            pending: humanPending, status: humanStatus, sniff: humanSniff, watch: humanWatchTick,
            onClose: humanOnSocketClose, onTracked: humanOnSocketTracked, onForbidden: humanOnRestForbidden,
            HUMAN_ALERT_DELAY_MS, HUMAN_ALERT_GAP_MS, HUMAN_POLL_MS, HUMAN_WATCH_MS, HUMAN_WIDGET_MS,
            flush: () => new Promise(r => setImmediate(r)),
        };`);
    const api = factory(...Object.values(ctx));
    return { api, state, clock };
}

const BO_START = '    // ---- Auto Boss (v3.43.0)';
const BO_END = '    // ---- Verificação humana';
// Auto Boss (v3.43.0): `init.huntSlug` (mutável por api.setHunt), `init.store` (localStorage), `init.socket: false` = sendGame falha;
// `state.sent` = o que foi mandado ao jogo; `state.onSend(obj)` = gancho (ex.: reinjetar em api.onOutgoing, como handleOutgoing faz);
// `state.heals` = chamadas a healStart; `state.nudges` = hunts que a tela foi mandada seguir (`init.nudge: false` = tela não responde);
// timers em `state.timers`, `state.fire(ms)` dispara os desse prazo e avança o relógio.
function loadBossModule(cfg, init) {
    init = init || {};
    const src = fs.readFileSync(SCRIPT, 'utf8');
    const a = src.indexOf(BO_START), b = src.indexOf(BO_END);
    if (a < 0 || b < 0) throw new Error('marcadores do módulo do Auto Boss não encontrados no script');
    const mod = src.slice(a, b);
    const clock = { now: 1_700_000_000_000 };
    const store = Object.assign({}, init.store || {});
    const state = { logs: [], hooks: [], timers: [], sent: [], heals: [], nudges: [], store, clock, onSend: null };
    let nextId = 1;
    state.fire = async (ms) => {
        const due = state.timers.filter(t => t.ms === ms);
        state.timers = state.timers.filter(t => t.ms !== ms || t.interval);
        clock.now += ms;
        for (const t of due) await t.fn();
        await new Promise(r => setImmediate(r));
        await new Promise(r => setImmediate(r));
    };
    const FakeDate = class extends Date {
        constructor(...args) { super(...(args.length ? args : [clock.now])); }
        static now() { return clock.now; }
    };
    const ctx = {
        cfg: Object.assign({ bossResumeEnabled: true, bossResumeOnLoss: false, bossAlerts: true, bossRepeat: false, bossReturnHunt: false }, cfg || {}),
        switchHunt: (slug, tentativa, origem) => { state.switches = (state.switches || []).concat([{ slug, origem }]); return init.switchOk !== false; },   // v3.61.0: volta para a hunt
        idleTarget: () => (init.idleSlug ? { slug: init.idleSlug } : { motivo: 'sem hunt' }),
        nudgeClientToHunt: (slug) => { state.nudges.push(slug); return init.nudge !== false; },
        nudgeClientToCity: init.nudgeCity ? () => { state.cityNudges = (state.cityNudges || 0) + 1; return init.nudgeCity(); } : undefined,   // v3.60.1: a tela sai da arena
        doReload: init.reload ? (motivo) => { state.reloads = (state.reloads || []).concat([motivo]); } : undefined,   // v3.43.1: a tela viaja para a arena
        TAG: '[teste]',
        logEvent: (k, d) => state.logs.push([k, d]),
        postWebhook: (k, p, m) => { state.hooks.push({ kind: k, content: p.content || '', title: p.embeds?.[0]?.title || '', embeds: JSON.stringify(p.embeds || []), meta: m }); return Promise.resolve(true); },
        playerName: () => 'Teste',
        sendGame: (obj) => { state.sent.push(obj); if (state.onSend) state.onSend(obj); return init.socket !== false; },
        huntSlug: init.huntSlug || null,
        CITY_SLUGS: ['cerulean', 'pewter', 'viridian', 'cassino', 'arena_pvp', 'goldenrod', 'shopping'],
        normalize: (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').trim(),
        localStorage: { getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: (k) => { delete store[k]; } },
        healStart: (motivo, slug, caiu, naCidade) => { state.heals.push({ motivo, slug, caiu, naCidade }); return true; },
        setTimeout: (fn, ms) => { const id = nextId++; state.timers.push({ fn, ms, id }); return id; },
        clearTimeout: (id) => { state.timers = state.timers.filter(t => t.id !== id); },
        setInterval: (fn, ms) => { const id = nextId++; state.timers.push({ fn, ms, id, interval: true }); return id; },
        clearInterval: (id) => { state.timers = state.timers.filter(t => t.id !== id); },
        Date: FakeDate,
    };
    const factory = new Function(...Object.keys(ctx), mod + `
        return {
            onFrame: bossOnFrame, onOutgoing: bossOnOutgoing, onInventory: bossOnInventory, onSocket: bossOnSocket, tick: bossTick, load: bossLoad,
            busy: bossBusy, busyReason: bossBusyReason, status: bossStatus, isArena: bossIsArena, onError: bossOnError, keepsItem: bossKeepsItem,
            wanted: () => bossWanted, state: () => bossState, setHunt: (s) => { huntSlug = s; },
            BOSS_RESUME_DELAY_MS, BOSS_LEAVE_WAIT_MS, BOSS_HEAL_WAIT_MS, BOSS_INV_WAIT_MS, BOSS_START_WAIT_MS, BOSS_RETRY_MS, BOSS_TICK_MS, BOSS_STALE_MS,
            BOSS_ARENA_WAIT_MS, BOSS_MAX_TRIES, BOSS_MAX_NO_FIGHT, BOSS_KEEP_AFTER_MS,
            BOSS_NO_FIGHT_DELAY_MS, BOSS_BUSY_RETRY_MS, BOSS_BUSY_MAX_MS, BOSS_PAUSE_MS, BOSS_MAX_PAUSES, BOSS_FIGHT_TYPICAL_MS, BOSS_FIGHT_MARGIN_MS, BOSS_MAX_RESUMES,
            BOSS_NEXT_BLOCK_MS, BOSS_RETURN_DELAY_MS,
            startNow: bossStartNow, stopNow: bossStopNow, resumeNow: bossResumeNow, last: () => bossLast, onSetCity: bossOnSetCity, BOSS_CITY_WAIT_MS, BOSS_RELOAD_AFTER_NO_FIGHT,
            flush: async () => { await new Promise(r => setImmediate(r)); await new Promise(r => setImmediate(r)); },
        };`);
    const api = factory(...Object.values(ctx));
    return { api, state, clock };
}

const HO_START = '    // ---- Esperar na cidade (v3.44.0)';
const HO_END = '    // ---- Interceptação do WebSocket';
// Esperar na cidade (v3.44.0): `init.huntSlug` (mutável em `env.huntSlug`; `leave-hunt` enviado zera e `switchHunt` preenche, como no
// script), `init.store` (localStorage), `init.env` { tripRunning, huntSwitch, lastRealHunt, boss, idleTarget }; `state.sent` = enviados ao
// jogo, `state.switches` = chamadas a switchHunt, `state.nudges` = teleportes sintéticos (`init.nudge: false` = tela não responde);
// timers em `state.timers`, `state.fire(ms)` dispara os desse prazo e avança o relógio.
function loadHoldModule(init) {
    init = init || {};
    const src = fs.readFileSync(SCRIPT, 'utf8');
    const a = src.indexOf(HO_START), b = src.indexOf(HO_END);
    if (a < 0 || b < 0) throw new Error('marcadores do módulo da espera na cidade não encontrados no script');
    const mod = src.slice(a, b);
    const clock = { now: 1_700_000_000_000 };
    const store = Object.assign({}, init.store || {});
    const state = { logs: [], timers: [], sent: [], switches: [], nudges: [], store, clock };
    let nextId = 1;
    state.fire = async (ms) => {
        const due = state.timers.filter(t => t.ms === ms);
        state.timers = state.timers.filter(t => t.ms !== ms);
        clock.now += ms;
        for (const t of due) await t.fn();
    };
    const FakeDate = class extends Date {
        constructor(...args) { super(...(args.length ? args : [clock.now])); }
        static now() { return clock.now; }
    };
    const env = Object.assign({ huntSlug: init.huntSlug || null, tripRunning: false, huntSwitch: null, lastRealHunt: null, boss: false, idleTarget: { motivo: 'não sei de que hunt veio' } }, init.env || {});
    const ctx = {
        logEvent: (k, d) => state.logs.push([k, d]),
        sendGame: (obj) => { state.sent.push(obj); if (obj.type === 'leave-hunt') env.huntSlug = null; return true; },
        switchHunt: (slug, tentativa, origem) => { state.switches.push({ slug, tentativa, origem }); env.huntSlug = slug; return true; },
        nudgeClientToCity: () => { state.nudges.push('cidade'); return init.nudge !== false; },
        tripCity: () => 'cerulean',
        bossIsArena: (s) => /_boss$/.test(String(s || '')),
        bossBusy: () => env.boss,
        idleTarget: () => env.idleTarget,
        CITY_SLUGS: ['cerulean', 'pewter', 'viridian', 'cassino', 'arena_pvp', 'goldenrod', 'shopping'],
        normalize: (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim(),
        localStorage: { getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: (k) => { delete store[k]; } },
        setTimeout: (fn, ms) => { const id = nextId++; state.timers.push({ fn, ms, id }); return id; },
        clearTimeout: (id) => { state.timers = state.timers.filter(t => t.id !== id); },
        Date: FakeDate,
    };
    const scope = new Proxy({}, {
        has: (t, k) => ['huntSlug', 'tripRunning', 'huntSwitch', 'lastRealHunt'].includes(k),
        get: (t, k) => env[k],
        set: (t, k, v) => { env[k] = v; return true; },
    });
    const factory = new Function('scope', ...Object.keys(ctx), `with (scope) { ${mod}
        return {
            active: holdActive, reason: holdReason, start: holdStart, stop: holdStop, load: holdLoad, status: holdStatus,
            onHuntChange: holdOnHuntChange, onSetCity: holdOnSetCity, blocked: holdBlocked,
            HOLD_KEY, HOLD_CITY_WAIT_MS, HOLD_KICK_DELAY_MS, HOLD_KICK_GAP_MS, HOLD_BLOCK_LOG_MS, HOLD_BACK_DELAY_MS,
        }; }`);
    const api = factory(scope, ...Object.values(ctx));
    return { api, state, clock, env, store };
}

// Ginásios (v3.45.0): `init.api(url, opts)` responde GET /api/game/gyms e POST /challenge e /bonus; `state.calls` = chamadas REST,
// `state.trips` = pedidos de viagem, `state.hooks` = avisos; `clock.now` é o relógio (as esperas são imediatas), `clock.rnd` o Math.random.
// v3.56.0: `init.store` = localStorage inicial (as derrotas ficam em `pgDiscordNotifyGym`), exposto em `state.store`; `init.now` = relógio
// na carga (a leitura do registro descarta derrota 'no futuro').
const GY_START = '    // ---- Ginásio (v3.45.0)';
const GY_END = '    // ---- Auto Boss (v3.43.0)';

function loadGymModule(cfg, init) {
    init = init || {};
    const src = fs.readFileSync(SCRIPT, 'utf8');
    const a = src.indexOf(GY_START), b = src.indexOf(GY_END);
    if (a < 0 || b < 0) throw new Error('marcadores do módulo do ginásio não encontrados no script');
    const mod = src.slice(a, b);
    const clock = { now: init.now || Date.UTC(2026, 9, 21, 15, 0, 0), rnd: 0 };
    const FakeDate = new Proxy(Date, { get(t, k) { return k === 'now' ? () => clock.now : t[k]; } });
    const FakeMath = new Proxy(Math, { get(t, k) { return k === 'random' ? () => clock.rnd : t[k]; } });
    const state = { hooks: [], logs: [], trips: [], calls: [], store: init.store || {} };
    const ctx = {
        cfg,
        gameApi: (url, opts) => { state.calls.push({ url, method: opts?.method || 'GET', body: opts?.body ? JSON.parse(opts.body) : null }); return Promise.resolve().then(() => (init.api ? init.api(url, opts) : {})); },
        tripRequest: (key, dados, motivo) => state.trips.push({ key, dados, motivo }),
        localStorage: { getItem: (k) => (k in state.store ? state.store[k] : null), setItem: (k, v) => { state.store[k] = String(v); }, removeItem: (k) => { delete state.store[k]; } },
        logEvent: (k, d) => state.logs.push([k, d]),
        postWebhook: (k, p, m) => { state.hooks.push({ kind: k, content: p.content || '', desc: p.embeds?.[0]?.description || '', color: p.embeds?.[0]?.color, meta: m }); return Promise.resolve(true); },
        playerName: () => 'Teste',
        setTimeout: (fn) => { fn(); return 1; },
        tripInHunt: () => init.inHunt !== false,   // padrão: na hunt (desafio só na viagem); false = já na cidade (desafia na hora)
        tripRunning: false,
        tripNeeds: new Map(),
        Date: FakeDate,
        Math: FakeMath,
    };
    const factory = new Function(...Object.keys(ctx), mod + `
        return {
            gymTick, gymRead, gymCityWork, gymStatus, gymWanted, gymPlan, gymLossWait, gymLossUntil, gymNextEventAt, gymDue, parseGymState, gymOnGlobal, gymNow, gymInCity,
            GYM_POLL_MS, GYM_RETRY_MS, GYM_LOSS_WAIT_MS, GYM_LOSS_KEY, GYM_LOSS_KEEP_MS,
            get gymState() { return gymState; },
            get gymLast() { return gymLast; },
            get gymFailedAt() { return gymFailedAt; },
            get gymLoss() { return gymLoss; },
            get gymFetchedAt() { return gymFetchedAt; },
        };`);
    const api = factory(...Object.values(ctx));
    return { api, state, cfg, clock };
}

// ---- Invasão Rocket (v3.50.0): `// ---- Invasão Rocket` até `// ---- Ginásio (v3.45.0)`.
// `state.sent` = o que foi mandado ao jogo (o enter-hunt da tela entra com `pelaTela: true`); `state.huntNudges` = hunt-resume sintéticos
// (`nudgeClientToHunt`); `state.switches` = chamadas a switchHunt ({ slug, origem }) — com `init.autoHunt !== false` a
// troca "confirma" na hora (huntSlug vira o slug e invOnHuntChange roda, como setHunt faria); `state.trips` = tripRequest; `state.calls` =
// REST (init.api(url, opts) responde); `state.env` muda os bloqueios (tripRunning, holdActive...); timers em `state.timers`, `state.fire(ms)`
// dispara os desse prazo e avança o relógio; `clock.now` é o Date.now(). `init.store` = localStorage inicial; `init.team` = time (níveis);
// `init.lastRealHunt` alimenta o idleTarget falso; `init.tripCity` = cidade da viagem (padrão cerulean).
const IV_START = '    // ---- Invasão Rocket';
const IV_END = '    // ---- Ginásio (v3.45.0)';
function loadInvasionModule(cfg, init) {
    init = init || {};
    const src = fs.readFileSync(SCRIPT, 'utf8');
    const a = src.indexOf(IV_START), b = src.indexOf(IV_END);
    if (a < 0 || b < 0) throw new Error('marcadores do módulo da invasão não encontrados no script');
    const mod = src.slice(a, b);
    const clock = { now: init.now || Date.UTC(2026, 9, 27, 17, 0, 30) };   // 14:00:30 de Brasília: entrada da janela das 14h aberta
    const store = Object.assign({}, init.store || {});
    const state = { logs: [], hooks: [], timers: [], sent: [], switches: [], trips: [], calls: [], nudges: 0, huntNudges: [], store, clock, env: { tripRunning: false, hold: false, human: false, boss: null, heal: false, inHunt: null } };
    let nextId = 1;
    state.fire = async (ms) => {
        const due = state.timers.filter(t => t.ms === ms);
        state.timers = state.timers.filter(t => t.ms !== ms || t.interval);
        clock.now += ms;
        for (const t of due) await t.fn();
        await new Promise(r => setImmediate(r));
        await new Promise(r => setImmediate(r));
    };
    state.flush = async () => { await new Promise(r => setImmediate(r)); await new Promise(r => setImmediate(r)); };
    const FakeDate = class extends Date {
        constructor(...args) { super(...(args.length ? args : [clock.now])); }
        static now() { return clock.now; }
    };
    let apiRef = null;
    const ctx = {
        cfg: Object.assign({ invEnabled: false, invHours: '', invKeepEnergy: 0, invAlerts: true, invJennyEnabled: false, invJennyOffer: '', invJennyKeep: 0 }, cfg || {}),
        normalize: (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').trim(),
        logEvent: (k, d) => state.logs.push([k, d]),
        postWebhook: (k, p, m) => { state.hooks.push({ kind: k, content: p.content || '', title: p.embeds?.[0]?.title || '', desc: p.embeds?.[0]?.description || '', color: p.embeds?.[0]?.color, meta: m }); return Promise.resolve(true); },
        playerName: () => 'Teste',
        fmtNum: (n) => Number(n).toLocaleString('pt-BR'),
        // enter-hunt nosso passa pelo handleOutgoing → setHunt no script; aqui o mesmo (com `init.autoHunt !== false`)
        sendGame: (obj) => { state.sent.push(obj); if (obj && obj.type === 'enter-hunt' && init.autoHunt !== false && apiRef) apiRef.setHunt(obj.slug); return init.socket !== false; },
        gameApi: (url, opts) => { state.calls.push({ url, method: opts?.method || 'GET', body: opts?.body ? JSON.parse(opts.body) : null }); return Promise.resolve().then(() => (init.api ? init.api(url, opts) : {})); },
        tripRequest: (key, dados, motivo) => state.trips.push({ key, dados, motivo }),
        switchHunt: (slug, tentativa, origem) => { state.switches.push({ slug, tentativa, origem }); if (init.autoHunt !== false && apiRef) apiRef.setHunt(slug); return init.switchOk !== false; },
        // v3.50.1: `hunt-resume` sintético — a tela viaja e manda o enter-hunt (aqui na hora, com `init.autoHunt !== false`); `init.tela: false` = sem handler
        nudgeClientToHunt: (slug) => { state.huntNudges.push(slug); if (init.tela === false) return false; if (init.autoHunt !== false && apiRef) { state.sent.push({ type: 'enter-hunt', slug, resume: false, pelaTela: true }); apiRef.setHunt(slug); } return true; },
        huntSlug: init.huntSlug || null,
        huntSwitch: null,
        team: init.team || [],
        CITY_SLUGS: ['cerulean', 'pewter', 'viridian', 'cassino', 'arena_pvp', 'goldenrod', 'shopping'],
        localStorage: { getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: (k) => { delete store[k]; } },
        setTimeout: (fn, ms) => { const id = nextId++; state.timers.push({ fn, ms, id }); return id; },
        clearTimeout: (id) => { state.timers = state.timers.filter(t => t.id !== id); },
        Date: FakeDate,
        document: init.dom,   // v3.51.2: janela "Resultado da Invasão Rocket" (`querySelector('.irw-window')` → `button.irw-ok`); sem ela o módulo não procura
        // bloqueios e vizinhos (lidos pelo módulo com typeof)
        holdReason: () => (state.env.hold ? 'esperando na cidade pelo botão do painel' : null),
        holdActive: () => Boolean(state.env.hold),
        humanPending: () => Boolean(state.env.human),
        bossBusyReason: () => state.env.boss,
        bossIsArena: (slug) => /_boss$/.test(String(slug || '')),
        healBusy: () => Boolean(state.env.heal),
        idleTarget: () => (init.lastRealHunt ? { slug: init.lastRealHunt } : { motivo: 'não sei de que hunt veio' }),
        tripInHunt: () => { const h = state.env.inHunt != null ? state.env.inHunt : apiRef?.hunt(); return Boolean(h) && !['cerulean', 'pewter', 'viridian', 'cassino', 'arena_pvp', 'goldenrod', 'shopping'].includes(h); },
        tripCity: () => init.tripCity || 'cerulean',
        nudgeClientToCity: () => { state.nudges++; return true; },
        get tripRunning() { return state.env.tripRunning; },
    };
    // `tripRunning` é lido como variável livre dentro do módulo: vira parâmetro simples (o getter acima só serve de documentação)
    const names = Object.keys(ctx).filter(k => k !== 'tripRunning');
    const factory = new Function(...names, 'tripRunningRef', mod.replace(/typeof tripRunning !== 'undefined' && tripRunning/g, 'tripRunningRef()') + `
        return {
            tick: invTick, onMessage: invOnMessage, onField: invOnField, onKill: invOnKill, onHuntChange: invOnHuntChange, onSetCity: invOnSetCity, onSocket: invOnSocket,
            load: invLoad, busy: invBusy, busyReason: invBusyReason, isRaid: invIsRaid, keepsItem: invKeepsItem, status: invStatus, jennyStatus: invJennyStatus,
            jennyCityWork: invJennyCityWork, jennyWanted: invJennyWanted, jennyRead: invJennyRead, now: invNow, jennyNow: invJennyNow, huntFailed: invHuntFailed,
            windowAt: invWindowAt, windowStart: invWindowStart, hourOf: invHourOf, hours: invHours, tierLabel: invTierLabel, blockedReason: invBlockedReason,
            run: () => invRun, last: () => invLast, energy: () => invEnergy, jenny: () => invJenny, tried: () => invTried,
            hunt: () => huntSlug, setHunt: (s) => { huntSlug = s; invOnHuntChange(s); }, leaveHunt: () => { huntSlug = null; },
            outgoingBlocked: invOutgoingBlocked,
            INV_SLUG, INV_TICK_MS, INV_ENTER_DELAY_MS, INV_CITY_WAIT_MS, INV_LEAVE_WAIT_MS, INV_HEAL_WAIT_MS, INV_END_WAIT_MS, INV_TELA_WAIT_MS, INV_CONFIRM_MS, INV_REFUSE_GRACE_MS, INV_BLOCK_AFTER_MS, INV_RESULT_GRACE_MS, INV_GONE_MS, INV_JENNY_CITY_WAIT_MS, INV_JENNY_BETWEEN_MS, INV_PLANS_ITEM_ID, INV_MODAL_POLL_MS, INV_MODAL_WAIT_MS, INV_MODAL_HOLD_MS, INV_JENNY_AFTER_END_MS,
        };`);
    const api = factory(...names.map(k => ctx[k]), () => state.env.tripRunning);
    apiRef = api;
    // v3.51.1: a TELA manda (ou reenvia) `enter-hunt rocket_cerulean`; passa pelo mesmo filtro do interceptador do `send` do script
    // (`invOutgoingBlocked`): barrado vai para `state.blocked` e não chega ao servidor nem ao `setHunt`. Devolve se passou.
    state.blocked = [];
    api.telaEnter = (resume) => {
        const m = { type: 'enter-hunt', slug: 'rocket_cerulean', resume: Boolean(resume), pelaTela: true };
        if (api.outgoingBlocked(m)) { state.blocked.push(m); return false; }
        state.sent.push(m); api.setHunt(m.slug); return true;
    };
    return { api, state, clock, cfg: ctx.cfg };
}

// Extrai o módulo "Profissão: subir de rank" (v3.52.0). `init.api(url, opts)` responde GET professions, POST rankup, GET depot e
// POST depot/move; `init.family` = itens do depósito da família (frame `family`, respondido ao `family-get`; `init.familyReply: false`
// = jogo mudo); `init.familyResp(itemId, qty)` decide a retirada (padrão ok e desconta); `state.env` liga os bloqueios (hold, daily,
// inHunt); `init.store` é o localStorage (origem da rota); `init.defaultSlug` é a hunt padrão da parada na cidade.
const PR_START = '    // ---- Profissão: subir de rank';
const PR_END = '    // ---- Guardar na cidade';

function loadProfModule(cfg, init) {
    init = init || {};
    const src = fs.readFileSync(SCRIPT, 'utf8');
    const a = src.indexOf(PR_START), b = src.indexOf(PR_END);
    if (a < 0 || b < 0) throw new Error('marcadores do módulo da profissão não encontrados no script');
    const mod = src.slice(a, b);
    const clock = { now: Date.now() };
    const FakeDate = new Proxy(Date, { get(t, k) { return k === 'now' ? () => clock.now : t[k]; } });
    const state = {
        calls: [], sent: [], switches: [], hooks: [], logs: [], trips: [], family: [],
        familyItems: (init.family || []).map(i => Object.assign({}, i)), familyAt: 0,
        store: Object.assign({}, init.store || {}),
        env: Object.assign({ hold: false, daily: false, inHunt: true }, init.env || {}),
    };
    const normalize = (v) => String(v || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').trim();
    const cr = init.creatures || [];
    const ctx = {
        cfg,
        gameApi: (url, opts) => { state.calls.push({ url, opts }); return Promise.resolve().then(() => init.api(url, opts)); },
        sendGame: (m) => { state.sent.push(m); if (m.type === 'family-get' && init.familyReply !== false) state.familyAt = clock.now; return true; },
        logEvent: (k, d) => state.logs.push([k, d]),
        postWebhook: (k, p, m) => { state.hooks.push({ kind: k, content: p.content || '', desc: p.embeds?.[0]?.description || '', meta: m }); return Promise.resolve(true); },
        playerName: () => 'Teste',
        normalize,
        fmtNum: (n) => String(n),
        switchHunt: (slug, tentativa, origem) => state.switches.push({ slug, tentativa, origem }),
        huntSlug: init.huntSlug != null ? init.huntSlug : null,
        CITY_SLUGS: ['cerulean', 'pewter', 'viridian', 'cassino', 'arena_pvp', 'goldenrod', 'shopping'],
        team: init.team || [],
        huntCatalog: init.huntCatalog || null,
        loadHuntCatalog: () => Promise.resolve(init.huntCatalog || null),
        creatureTypes: new Map(cr.map(c => [c.pokeId, [c.type1 || '', c.type2 || '']])),
        creatureIdByName: new Map(cr.map(c => [normalize(c.name), c.pokeId])),
        tripRunning: false, huntSwitch: null, swapPending: null,
        dailyWantsHunt: () => Boolean(state.env.daily),
        holdActive: () => Boolean(state.env.hold),
        tripInHunt: () => Boolean(state.env.inHunt),
        tripRequest: (k, d, m) => state.trips.push({ k, m }),
        tripNeeds: new Map(),
        familyDepotItems: () => state.familyItems,
        familyDepotAt: () => state.familyAt,
        familyItemWithdraw: (itemId, quantity, name) => {
            state.family.push({ itemId, quantity, name });
            const r = init.familyResp ? init.familyResp(itemId, quantity) : { ok: true };
            if (r.ok) { const it = state.familyItems.find(i => Number(i.itemId) === itemId); if (it) it.quantity -= quantity; }
            return Promise.resolve(r);
        },
        localStorage: { getItem: (k) => (k in state.store ? state.store[k] : null), setItem: (k, v) => { state.store[k] = String(v); }, removeItem: (k) => { delete state.store[k]; } },
        idleDefaultSlug: () => init.defaultSlug || null,
        // v3.52.1: rota de captura falsa (`init.catch = { status }`): `catchEnsure` devolve `state.catch.status`, `catchStop` anota.
        catchEnsure: init.catch ? (motivo) => { state.catch.ensures.push(motivo); return state.catch.status; } : undefined,
        catchStop: init.catch ? (motivo) => { state.catch.stops.push(motivo); state.catch.target = null; } : undefined,
        catchTargetSlug: init.catch ? () => state.catch.target : undefined,
        setTimeout: (fn, ms) => { clock.now += ms; fn(); return 1; },
        Date: FakeDate,
    };
    state.catch = Object.assign({ status: 'alvo', target: null, ensures: [], stops: [] }, init.catch || {});
    const factory = new Function(...Object.keys(ctx), mod + `
        return {
            profTick, profCityWork, profNow, profPlan, profMissing, profKeepsItem, profWantsCity, profReadyForCity, profStatus, noteProfKill, profRefresh, profReqsLeft, profWantsSpecies,
            setHunt(slug) { huntSlug = slug; },
            set tripRunning(v) { tripRunning = v; },
            get profTarget() { return profTarget; }, get profFrom() { return profFrom; }, get profState() { return profState; }, get profWait() { return profWait; }, get profLast() { return profLast; },
        };`);
    const api = factory(...Object.values(ctx));
    return { api, state, cfg, clock };
}


// Extrai o módulo "Mercado Global" (v3.53.0) e o executa com stubs: `init.api(url, opts)` responde ao GET da lista e ao POST da
// compra (`state.calls` guarda tudo), `init.items` é o catálogo público, `init.balls` os nomes de bola; `clock.now` é o relógio.
const MK_START = '    // ---- Mercado Global';
const MK_END = '    // ---- Venda automática de drops';

function loadMarketModule(cfg, init) {
    init = init || {};
    const src = fs.readFileSync(SCRIPT, 'utf8');
    const a = src.indexOf(MK_START), b = src.indexOf(MK_END);
    if (a < 0 || b < 0) throw new Error('marcadores do módulo do mercado não encontrados no script');
    const mod = src.slice(a, b);
    const clock = { now: Date.now() };
    const FakeDate = new Proxy(Date, { get(t, k) { return k === 'now' ? () => clock.now : t[k]; } });
    const state = { calls: [], hooks: [], logs: [], saves: 0, timers: [] };
    const normalize = (v) => String(v || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').trim();
    const itemsCatalog = init.items === null ? null : new Map((init.items || []).map(i => [Number(i.id), i]));
    const ctx = {
        cfg,
        gameApi: (url, opts) => { state.calls.push({ url, opts, body: opts && opts.body ? JSON.parse(opts.body) : null }); return Promise.resolve().then(() => (init.api ? init.api(url, opts) : {})); },
        logEvent: (k, d) => state.logs.push([k, d]),
        postWebhook: (k, p, m) => { state.hooks.push({ kind: k, content: p.content || '', desc: p.embeds?.[0]?.description || '', meta: m }); return Promise.resolve(true); },
        playerName: () => 'Teste',
        saveCfg: () => { state.saves++; },
        normalize,
        itemsCatalog,
        loadItemsCatalog: () => Promise.resolve(itemsCatalog),
        BALL_NAMES: init.balls || { 1: 'Poke Ball', 2: 'Great Ball', 3: 'Super Ball', 4: 'Ultra Ball', 6: 'Idle Ball' },
        localStorage: { getItem: (k) => (k in (state.store = state.store || (init.store || {})) ? state.store[k] : null), setItem: (k, v) => { (state.store = state.store || {})[k] = String(v); }, removeItem: (k) => { delete state.store[k]; } },
        setTimeout: (fn, ms) => { state.timers.push({ fn, ms }); return state.timers.length; },
        Date: FakeDate,
        console,
    };
    const factory = new Function(...Object.keys(ctx), mod + `
        return {
            parseMarketLine, parseMarketText, marketParsePrice, marketList, marketOn, marketPending, marketResolve, marketKeepsItem, marketScan, marketTick,
            marketNow, marketReset, marketRearm, marketStatus, marketOnBalls, marketNoteGold, marketNoteDiamonds, marketEntryDone, marketLineText, marketCur, marketEveryRange, marketEveryMs, marketHistory, marketHistClear, marketNoteCatalog,
            marketSoldOn, marketSoldCheck, marketSoldReset, marketItemIds, marketFamilyOn, marketFamilyEntries, marketFamilyWanted, marketFamilyDeposited,
            marketFlipOn, marketFlipKeepsItem, marketFlipListPrice, marketFlipStatus, marketFlipProfit, get marketFlipLast() { return marketFlipLast; },
            get marketDiamonds() { return marketDiamonds; }, get marketGold() { return marketGold; }, get marketNextAt() { return marketNextAt; }, get marketLast() { return marketLast; }, get marketRunning() { return marketRunning; },
        };`);
    const api = factory(...Object.values(ctx));
    return { api, state, cfg, clock };
}

// Extrai o módulo "Venda automática de drops" (v3.55.0: a mochila inteira — regra "todo drop comum" + marcados + exceções; v3.54.0:
// Mark + Stone Researcher) e o executa com stubs: `init.api(url, opts)` responde ao depot, aos cadeados, ao `POST /shop/sell`, ao
// `GET /flint` e ao `POST /flint/sell` (`state.calls` guarda tudo); `init.items` é o catálogo público; `init.city` é a cidade da viagem
// (`tripCity`); `state.sent` guarda o que foi ao socket (`set-city`, `inv-get`); `init.familyListEntry`/`init.clanKeepsItem` fazem o papel
// dos módulos que seguram item; `state.store` é o localStorage (ids já vistos na mochila); `clock.now` é o relógio.
const SELL_START = '    // ---- Venda automática de drops';
const SELL_END = '    // ---- Venda automática de Pokémon';

function loadSellModule(cfg, init) {
    init = init || {};
    const src = fs.readFileSync(SCRIPT, 'utf8');
    const a = src.indexOf(SELL_START), b = src.indexOf(SELL_END);
    if (a < 0 || b < 0) throw new Error('marcadores do módulo de venda não encontrados no script');
    const mod = src.slice(a, b);
    const clock = { now: Date.now() };
    const FakeDate = new Proxy(Date, { get(t, k) { return k === 'now' ? () => clock.now : t[k]; } });
    const state = { calls: [], hooks: [], logs: [], sent: [], saves: 0, store: Object.assign({}, init.store || {}) };
    const normalize = (v) => String(v || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').trim();
    const noop = () => {};
    const ctx = {
        cfg,
        gameApi: (url, opts) => { state.calls.push({ url, opts, body: opts && opts.body ? JSON.parse(opts.body) : null }); return Promise.resolve().then(() => (init.api ? init.api(url, opts) : {})); },
        localStorage: { getItem: (k) => (k in state.store ? state.store[k] : null), setItem: (k, v) => { state.store[k] = String(v); }, removeItem: (k) => { delete state.store[k]; } },
        familyListEntry: init.familyListEntry || (() => null),
        clanKeepsItem: init.clanKeepsItem || (() => false),
        Date: FakeDate,
        fetch: () => Promise.resolve({ ok: true, json: () => Promise.resolve({ items: init.items || [] }) }),
        logEvent: (k, d) => state.logs.push([k, d]),
        postWebhook: (k, p, m) => { state.hooks.push({ kind: k, content: p.content || '', desc: p.embeds?.[0]?.description || '', color: p.embeds?.[0]?.color, meta: m }); return Promise.resolve(true); },
        playerName: () => 'Teste',
        saveCfg: () => { state.saves++; },
        sendGame: (m) => { state.sent.push(m); return true; },
        withoutPokeGridSellGuard: (fn) => fn(),
        tripCity: () => init.city || 'cerulean',
        normalize,
        noteHuntChange: noop, invOnHuntChange: noop, raidOnHuntChange: noop, catchOnHuntChange: noop, guildOnHuntChange: noop, farmOnHuntChange: noop, idleOnHuntChange: noop, holdOnHuntChange: noop, healOnLeave: noop,
        setTimeout: (fn, ms) => { fn(); return 1; },
        console,
    };
    const factory = new Function(...Object.keys(ctx), mod + `
        return {
            runSellCycle, sellWantedNow, sellCandidates, sellDecision, sellRuleCovers, sellRuleMaxPrice, sellHoldReason, sellWouldSell,
            sellOnInventory, sellRequestBag, sellBagTick, setHunt, handleFieldKill, protectedReason, sellWarning, isStoneItem, sellStonesAtResearcher, loadItemsCatalog,
            get sellBag() { return sellBag; }, get sellBagNew() { return sellBagNew; }, get sellBagAt() { return sellBagAt; }, get huntSlug() { return huntSlug; },
        };`);
    const api = factory(...Object.values(ctx));
    return { api, state, cfg, clock };
}

// Extrai o módulo "Raid Mundial" (v3.64.0). Timers com prazo absoluto: `state.drain(ms)` avança o relógio disparando, em ordem, todo
// timer que vence dentro de `ms` (inclusive os criados no caminho). `sendGame` com enter-hunt chama `setHunt` (como o handleOutgoing) com
// `init.autoHunt !== false`; `nudgeClientToHunt` faz a tela mandar o enter-hunt pelo filtro do socket (`raidOutgoingBlocked`), e
// `nudgeClientToCity` faz a tela mandar `set-city` (com `init.telaCity !== false`). `state.env` liga os bloqueios (hold, human, boss, inv,
// tripRunning, heal). `init.dom` = `document` falso da janela de resultado. `init.lastRealHunt` alimenta o `idleTarget` falso.
const RD_START = '    // ---- Raid Mundial';
const RD_END = '    // ---- Invasão Rocket';

function loadRaidModule(cfg, init) {
    init = init || {};
    const src = fs.readFileSync(SCRIPT, 'utf8');
    const a = src.indexOf(RD_START), b = src.indexOf(RD_END);
    if (a < 0 || b < 0 || b < a) throw new Error('marcadores do módulo da Raid não encontrados no script');
    const mod = src.slice(a, b);
    const clock = { now: init.now || Date.UTC(2026, 10, 18, 23, 0, 0) };   // 20:00 de Brasília
    const store = Object.assign({}, init.store || {});
    const state = { logs: [], hooks: [], timers: [], sent: [], switches: [], blocked: [], huntNudges: [], cityNudges: 0, store, clock, env: { tripRunning: false, hold: false, human: false, boss: null, heal: false, inv: false } };
    let nextId = 1;
    const tick = () => new Promise(r => setImmediate(r));
    state.flush = async () => { for (let i = 0; i < 4; i++) await tick(); };
    state.drain = async (ms) => {
        const end = clock.now + ms;
        await state.flush();
        for (let guard = 0; guard < 500; guard++) {
            const due = state.timers.filter(t => t.at <= end).sort((x, y) => x.at - y.at || x.id - y.id)[0];
            if (!due) break;
            state.timers = state.timers.filter(t => t !== due);
            if (due.at > clock.now) clock.now = due.at;
            await due.fn();
            await state.flush();
        }
        clock.now = end;
        await state.flush();
    };
    const FakeDate = class extends Date {
        constructor(...args) { super(...(args.length ? args : [clock.now])); }
        static now() { return clock.now; }
    };
    let apiRef = null;
    const CITY = ['cerulean', 'pewter', 'viridian', 'cassino', 'arena_pvp', 'goldenrod', 'shopping'];
    const ctx = {
        cfg: Object.assign({ raidEnabled: true, raidAlerts: true, raidFamilyEnabled: false, raidFamilyPokes: [], raidQueuePos: 1 }, cfg || {}),
        normalize: (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').trim(),
        logEvent: (k, d) => state.logs.push([k, d]),
        postWebhook: (k, p, m) => { state.hooks.push({ kind: k, content: p.content || '', title: p.embeds?.[0]?.title || '', desc: p.embeds?.[0]?.description || '', meta: m }); return Promise.resolve(true); },
        playerName: () => 'Teste',
        fmtNum: (n) => Number(n).toLocaleString('pt-BR'),
        sendGame: (obj) => {
            state.sent.push(obj);
            if (apiRef && obj) {
                if (obj.type === 'enter-hunt' && init.autoHunt !== false) apiRef.setHunt(obj.slug);
                if (obj.type === 'leave-hunt') apiRef.leaveHunt();
                if (obj.type === 'set-city') apiRef.onSetCity();
            }
            return init.socket !== false;
        },
        switchHunt: (slug, tentativa, origem) => { state.switches.push({ slug, tentativa, origem }); if (apiRef) apiRef.setHunt(slug); return true; },
        nudgeClientToHunt: (slug) => { state.huntNudges.push(slug); if (init.tela === false) return false; if (init.autoHunt !== false && apiRef) apiRef.telaEnter(); return true; },
        nudgeClientToCity: () => { state.cityNudges++; if (init.telaCity !== false && apiRef) state.timers.push({ id: nextId++, at: clock.now + 1000, fn: () => { state.sent.push({ type: 'set-city', slug: 'cerulean', pelaTela: true }); apiRef.onSetCity(); } }); return true; },
        huntSlug: init.huntSlug || null,
        huntSwitch: null,
        CITY_SLUGS: CITY,
        localStorage: { getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: (k) => { delete store[k]; } },
        setTimeout: (fn, ms) => { const id = nextId++; state.timers.push({ fn, at: clock.now + (Number(ms) || 0), id }); return id; },
        clearTimeout: (id) => { state.timers = state.timers.filter(t => t.id !== id); },
        Date: FakeDate,
        document: init.dom,
        holdReason: () => (state.env.hold ? 'esperando na cidade pelo botão do painel' : null),
        holdActive: () => Boolean(state.env.hold),
        humanPending: () => Boolean(state.env.human),
        bossBusyReason: () => state.env.boss,
        bossIsArena: (slug) => /_boss$/.test(String(slug || '')),
        invIsRaid: (slug) => String(slug || '') === 'rocket_cerulean',
        invRunActive: () => Boolean(state.env.inv),
        healBusy: () => Boolean(state.env.heal),
        idleTarget: () => (init.lastRealHunt ? { slug: init.lastRealHunt } : { motivo: 'não sei de que hunt veio' }),
        tripInHunt: () => { const h = apiRef?.hunt(); return Boolean(h) && !CITY.includes(h); },
        // v3.65.0: jogo falso de box/time/família (`init.game = { pokes:[{ id, name, level, team, slot, leader, starter }], family:[{ id, name, level }] }`)
        pokesSnapshot: () => ({ list: game.pokes, seq: game.seq }),
        familyDepotPokes: () => game.family,
        familyDepotAt: () => game.famAt,
        familyAction: (payload, evento, dados, check) => { state.famActions.push(payload); const id = String(payload.capturedId); const i = game.family.findIndex(p => String(p.id) === id); if (payload.dir === 'withdraw' && i >= 0 && !(init.famFail || []).includes(id)) { const p = game.family.splice(i, 1)[0]; game.pokes.push(Object.assign({}, p, { team: false, leader: false, slot: null })); } game.famAt = clock.now; const ok = check({ pokes: game.family }); state.logs.push([evento, Object.assign({}, dados, { ok })]); return Promise.resolve(ok ? { ok: true } : { ok: false, motivo: 'o jogo respondeu, mas o movimento não apareceu no depósito' }); },
        familyDeposit: (id) => { state.famActions.push({ dir: 'deposit', capturedId: id }); const i = game.pokes.findIndex(p => String(p.id) === String(id) && !p.team); if (i < 0) return Promise.resolve({ ok: false, motivo: 'não está no box' }); game.family.push(game.pokes.splice(i, 1)[0]); game.famAt = clock.now; return Promise.resolve({ ok: true }); },
    };
    const game = Object.assign({ pokes: [], family: [], seq: 1, famAt: 0 }, JSON.parse(JSON.stringify(init.game || {})));
    state.game = game; state.famActions = []; state.gameErrors = [];
    const renumber = () => { game.pokes.filter(p => p.team).sort((a, b) => (a.slot ?? 99) - (b.slot ?? 99)).forEach((p, i) => { p.slot = i; }); if (!game.pokes.some(p => p.team && p.leader)) { const f = game.pokes.find(p => p.team && p.slot === 0); if (f) f.leader = true; } };
    const baseSend = ctx.sendGame;
    ctx.sendGame = (obj) => {
        const t = obj && obj.type;
        if (t === 'pokes-get') { game.seq++; }
        else if (t === 'family-get') { game.famAt = clock.now; }
        else if (t === 'poke-store') { const p = game.pokes.find(x => String(x.id) === String(obj.pokeId)); if (p && p.team && !p.starter && game.pokes.filter(x => x.team).length <= 1) { state.gameErrors.push('Você precisa manter ao menos 1 Pokémon na equipe.'); } else if (p && p.team && !p.starter) { p.team = false; p.leader = false; p.slot = null; renumber(); } }
        else if (t === 'poke-withdraw') { const p = game.pokes.find(x => String(x.id) === String(obj.pokeId)); if (p && !p.team && game.pokes.filter(x => x.team).length < 6) { p.team = true; p.slot = 99; renumber(); } }
        else if (t === 'poke-summon') { const p = game.pokes.find(x => String(x.id) === String(obj.pokeId)); if (p && p.team) { for (const x of game.pokes) x.leader = false; p.leader = true; } }
        return baseSend(obj);
    };
    const names = Object.keys(ctx);
    const factory = new Function(...names, 'tripRunningRef', mod.replace(/typeof tripRunning !== 'undefined' && tripRunning/g, 'tripRunningRef()') + `
        return {
            fam: () => raidFam, famStatus: raidFamStatus, keepsPoke: raidKeepsPoke, holding: raidHolding,
            tick: raidTick, onMessage: raidOnMessage, onField: raidOnField, onHuntChange: raidOnHuntChange, onSetCity: raidOnSetCity, onSocket: raidOnSocket,
            load: raidLoad, busy: raidBusy, busyReason: raidBusyReason, isSlug: raidIsSlug, status: raidStatus, lastLine: raidLastLine, now: raidNow,
            blockedReason: raidBlockedReason, outgoingBlocked: raidOutgoingBlocked, huntFailed: raidHuntFailed,
            run: () => raidRun, srv: () => raidSrv, tried: () => raidTried, last: () => raidLast, loot: () => raidLootLast, doneDay: () => raidDoneDay, day: raidDay,
            hunt: () => huntSlug, setHunt: (s) => { huntSlug = s; raidOnHuntChange(s); }, leaveHunt: () => { huntSlug = null; },
            RAID_SLUG, RAID_TICK_MS, RAID_ENTER_DELAY_MS, RAID_CONFIRM_MS, RAID_GONE_MS, RAID_REENTER_DELAY_MS, RAID_REFUSED_RETRY_MS, RAID_MAX_FAILS, RAID_KEY, RAID_BLOCK_AFTER_MS,
        };`);
    const api = factory(...names.map(k => ctx[k]), () => state.env.tripRunning);
    apiRef = api;
    // a TELA manda `enter-hunt raid_cerulean` (botão RAID ou hunt-resume): passa pelo filtro do socket como no script
    api.telaEnter = () => {
        const m = { type: 'enter-hunt', slug: 'raid_cerulean', pelaTela: true };
        if (api.outgoingBlocked(m)) { state.blocked.push(m); return false; }
        state.sent.push(m); api.setHunt(m.slug); return true;
    };
    return { api, state, clock, cfg: ctx.cfg };
}

// ---- Dungeons (v3.68.0): `// ---- Dungeons` até `// ---- Raid Mundial`.
// `init.game` = servidor falso { access, level, keys{ itemId: qtd }, family{ itemId: qtd }, failStart (texto) }: GET /api/dungeon devolve o
// estado (`depot` = Depot comum, `cityFails` = quantas vezes o start recusa por "cidade"); POST create/start gasta a chave e abre a corrida (`state.game.activeRunId`); `state.endRun(outcome)` termina a corrida com 3 baús;
// POST chest escolhe. `state.sent` = enviados ao jogo; `state.switches` = switchHunt; `state.withdraws` = retiradas da família;
// `state.env` liga os bloqueios (tripRunning, hold, raid, inv). Timers rodam na hora e avançam o relógio (`clock.now`).
const DG_START = '    // ---- Dungeons (v3.68.0)';
const DG_END = '    // ---- Raid Mundial (v3.64.0)';
function loadDungeonModule(cfg, init) {
    init = init || {};
    const src = fs.readFileSync(SCRIPT, 'utf8');
    const a = src.indexOf(DG_START), b = src.indexOf(DG_END);
    if (a < 0 || b < 0) throw new Error('marcadores do módulo de Dungeons não encontrados no script');
    const mod = src.slice(a, b);
    const clock = { now: init.now || Date.UTC(2026, 11, 3, 15, 0, 0) };
    const store = Object.assign({}, init.store || {});
    const g = Object.assign({ access: 'public', level: 300, keys: {}, family: {}, depot: {}, cityFails: 0, runs: 0, activeRunId: null, last: null, party: null }, init.game || {});
    let familyAt = 1;
    const state = { logs: [], hooks: [], sent: [], switches: [], withdraws: [], calls: [], store, clock, game: g, env: { tripRunning: false, hold: false, raid: null, inv: false } };
    // v3.83.0: `init.team` = time do frame `pokes` (mutável em `state.team`); `pokes-get` responde (state.pokesReply = false = mudo)
    state.team = init.team || []; state.pokesSeq = 0; state.pokesAt = init.team ? clock.now : 0; state.pokesReply = init.pokesReply;
    state.endRun = (outcome, extra) => {
        g.last = Object.assign({ runId: g.activeRunId, ended: true, outcome: outcome || 'win', left: false, contribOk: true, dungeonKey: g.sel?.dungeonKey, tab: g.sel?.tab, difficulty: g.sel?.difficulty,
            chestCount: (outcome || 'win') === 'win' ? 3 : 0, chosen: null, chestUntil: clock.now + 30e3, chests: [{ itemId: 90324, qty: 120 }, { itemId: 90323, qty: 30 }, { itemId: 21288, qty: 1 }] }, extra || {});
        g.activeRunId = null;
    };
    const FakeDate = class extends Date {
        constructor(...args) { super(...(args.length ? args : [clock.now])); }
        static now() { return clock.now; }
    };
    let apiRef = null;
    const ctx = {
        cfg: Object.assign({ dungeonEnabled: true, dungeonKeys: { bronze: true }, dungeonPick: {}, dungeonTab: 'kanto', dungeonFromFamily: true, dungeonReturnHunt: true, dungeonAlertRun: false }, cfg || {}),
        normalize: (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').trim(),
        CITY_SLUGS: ['cerulean', 'pewter', 'viridian', 'cassino', 'arena_pvp', 'goldenrod', 'shopping'],
        huntSlug: init.huntSlug || null,
        logEvent: (k, d) => state.logs.push([k, d]),
        postWebhook: (k, p, m) => { state.hooks.push({ kind: k, content: p.content || '', desc: p.embeds?.[0]?.description || '', meta: m }); return Promise.resolve(true); },
        playerName: () => 'Teste',
        fmtNum: (n) => Number(n).toLocaleString('pt-BR'),
        sendGame: (obj) => {
            state.sent.push(obj);
            if (obj.type === 'leave-hunt' && apiRef) apiRef.setHunt(null);
            if (obj.type === 'family-get' && init.familyReply !== false) familyAt = clock.now + 1;
            if (obj.type === 'pokes-get' && state.pokesReply !== false) { state.pokesAt = clock.now; state.pokesSeq++; }
            return true;
        },
        pokesSnapshot: () => ({ list: state.team, seq: state.pokesSeq, at: state.pokesAt }),
        nudgeClientToCity: () => true,
        switchHunt: (slug, tentativa, origem) => { state.switches.push({ slug, origem }); if (apiRef) apiRef.setHunt(slug); return true; },
        idleTarget: () => (init.idleSlug ? { slug: init.idleSlug } : null),
        familyDepotItems: () => Object.entries(g.family).filter(([, q]) => q > 0).map(([id, q]) => ({ itemId: Number(id), quantity: q })),
        familyDepotAt: () => familyAt,
        familyItemWithdraw: (itemId, quantity) => {
            state.withdraws.push({ itemId, quantity });
            if (init.familyFail) return Promise.resolve({ ok: false, motivo: init.familyFail });
            g.family[itemId] = (g.family[itemId] || 0) - quantity;
            g.keys[itemId] = (g.keys[itemId] || 0) + quantity;
            return Promise.resolve({ ok: true });
        },
        gameApi: (url, opts) => {
            const body = opts?.body ? JSON.parse(opts.body) : null;
            state.calls.push({ url, method: opts?.method || 'GET', body });
            return Promise.resolve().then(() => {
                if (url === '/api/game/depot') { if (init.depotFail) throw new Error(init.depotFail); return { depot: Object.entries(g.depot).filter(([, q]) => q > 0).map(([id, q]) => ({ id: Number(id), name: 'item', quantity: q })) }; }
                if (url === '/api/game/depot/move') { const q = g.depot[body.itemId] || 0; g.depot[body.itemId] = 0; g.keys[body.itemId] = (g.keys[body.itemId] || 0) + q; return { ok: true }; }
                if (url === '/api/dungeon') return JSON.parse(JSON.stringify({ access: g.access, isAdmin: false, me: { id: 'c1', level: g.level }, keys: g.keys, party: g.party, activeRunId: g.activeRunId, last: g.last, serverNow: clock.now }));
                if (url === '/api/dungeon/action') {
                    if (body.action === 'create' || body.action === 'update') { g.sel = { dungeonKey: body.dungeonKey, tab: body.tab, difficulty: body.difficulty, mode: body.mode }; g.party = { mode: body.mode, leaderId: 'c1' }; return { ok: true }; }
                    if (body.action === 'start') {
                        if (g.failStart) throw new Error(g.failStart);
                        if (g.cityFails > 0) { g.cityFails--; throw new Error('Você precisa estar numa cidade, fora de hunt.'); }
                        const id = { bronze: 21287, silver: 21288, golden: 21289, crystal: 25675 }[g.sel.difficulty];
                        if (!(g.keys[id] > 0)) throw new Error('sem chave');
                        g.keys[id]--; g.runs++; g.activeRunId = `run${g.runs}`; g.party = null;
                        return { ok: true, runId: g.activeRunId };
                    }
                    if (body.action === 'chest') { if (g.last && g.last.runId === body.runId) g.last.chosen = body.index; return { ok: true, item: g.last?.chests?.[body.index] }; }
                }
                throw new Error('rota desconhecida ' + url);
            });
        },
        holdReason: () => (state.env.hold ? 'esperando na cidade (botão do painel)' : null),
        holdActive: () => state.env.hold,
        raidBusyReason: () => state.env.raid,
        invRunActive: () => state.env.inv,
        get tripRunning() { return state.env.tripRunning; },
        localStorage: { getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: (k) => { delete store[k]; } },
        setTimeout: (fn, ms) => { clock.now += (ms || 0); fn(); return 1; },
        Date: FakeDate,
    };
    const names = Object.keys(ctx).filter(k => k !== 'tripRunning');
    const factory = new Function(...names, 'env', `const tripRunning_get = () => env.tripRunning;\n` + mod.replace(/typeof tripRunning !== 'undefined' && tripRunning/g, 'tripRunning_get()') + `
        return {
            dgTick, dgStep, dgStatus, dgKeysLine, dgLastLine, dgNow, dgStop, dgKeepsItem, dgBusy, dgBusyReason, dgRunActive, dgNextPick, dgLoad, dgOnSetCity,
            setHunt: (v) => { huntSlug = v; },
            get huntSlug() { return huntSlug; },
            get dgCycle() { return dgCycle; },
            get dgWaitNote() { return dgWaitNote; },
            get dgRetryAt() { return dgRetryAt; },
            get dgLast() { return dgLast; },
        };`);
    const api = factory(...names.map(k => ctx[k]), state.env);
    apiRef = api;
    api.dgLoad();
    return { api, state, clock, cfg: ctx.cfg };
}

module.exports = { loadPassModule, loadDungeonModule, loadRaidModule, loadSellModule, loadMarketModule, loadProfModule, loadInvasionModule, loadGymModule, loadHoldModule, loadBossModule, loadHumanModule, loadFarmModule, loadGuildModule, loadBreedModule, loadSlotModule, loadEvolveModule, loadDetailsModule, loadGiftModule, loadIdleModule, loadHealModule, loadSupplyModule, loadDepositModule, loadClanModule, loadLevelModule, loadReloadModule, loadDailyModule, loadCatchModule, loadPokeSellModule, loadBallsModule, loadTripModule, team, assert };

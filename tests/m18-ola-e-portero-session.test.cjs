'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');
const {spawnSync} = require('node:child_process');

const ROOT = path.join(__dirname, '..');
const source = fs.readFileSync(path.join(ROOT, 'portero.js'), 'utf8');
const ORIGINAL = 'https://sintetico.invalid/original/exec';
const RESPALDO = 'https://sintetico.invalid/respaldo/exec';
const KEY = 'pyod_clave_v1';
const EMB_SYNC_KEY = 'pyod_emb_sync_v1';
const PAGES_ORIGIN = 'https://yod-portal.pages.dev';
const GHPAGES_ORIGIN = 'https://yodesarrollomx.github.io';
const VALID_TOKEN = 'sy-portero-embebido-valido-1234567890';
const VALID_TOKEN_2 = 'sy-portero-embebido-nuevo-9876543210';

const netStart = source.indexOf("  let ENDPOINT = '';");
const netEnd = source.indexOf("  const LSC = 'pyod_clave_v1';");
assert.ok(netStart >= 0 && netEnd > netStart, 'Bloque de red de portero.js presente');
const netCode = source.slice(netStart, netEnd);

const sesStart = source.indexOf('  // La sesión se valida en esta carga.');
const sesEnd = source.indexOf('\n})();', sesStart);
assert.ok(sesStart >= 0 && sesEnd > sesStart, 'Bloque de sesión de portero.js presente');
const sesCode = source.slice(sesStart, sesEnd);

const espera = () => new Promise(r => setImmediate(r));

function netHarness(respuestas, {nowStart = 1_760_000_000_000} = {}) {
  const llamadas = [], relojes = [];
  let siguiente = 0;
  let now = nowStart;
  const FakeDate = class extends Date {
    static now() { return now; }
  };
  const ctx = {
    console, AbortController, JSON, Object, Promise, Error, Date: FakeDate,
    ACCESO_LISTO: Promise.resolve(),
    P_: () => ({original: ORIGINAL, respaldo: RESPALDO}),
    setTimeout: (f, ms) => { relojes.push({f, ms, vivo: true}); return relojes.length; },
    clearTimeout: id => { if (relojes[id - 1]) relojes[id - 1].vivo = false; },
    fetch: (url, opciones) => {
      const r = respuestas[Math.min(siguiente++, respuestas.length - 1)];
      llamadas.push({url, metodo: (opciones && opciones.method) || 'GET', senal: opciones && opciones.signal});
      if (r === 'cuelga') return new Promise((_, rj) => opciones.signal.addEventListener('abort', () => rj(new Error('AbortError'))));
      if (r instanceof Error) return Promise.reject(r);
      return Promise.resolve({text: () => Promise.resolve(typeof r === 'string' ? r : JSON.stringify(r))});
    }
  };
  vm.createContext(ctx);
  vm.runInContext(netCode, ctx);
  const disparaSiguienteEspera = () => {
    const r = relojes.find(item => item.vivo && item.ms < 10000);
    if (!r) return null;
    r.vivo = false;
    now += r.ms;
    r.f();
    return r.ms;
  };
  const disparaSiguienteTimeout = () => {
    const r = relojes.find(item => item.vivo && item.ms >= 4000);
    if (!r) return null;
    r.vivo = false;
    now += r.ms;
    r.f();
    return r.ms;
  };
  const advanceNow = ms => { now += ms; };
  return {ctx, llamadas, relojes, disparaSiguienteEspera, disparaSiguienteTimeout, advanceNow, getNow: () => now};
}

function embeddedHarness({
  key = '',
  syncFlag = '',
  inIframe = true,
  search = '?open=caso-demo&embed=1&agent=1&view=cards',
  origin = GHPAGES_ORIGIN,
  referrer = PAGES_ORIGIN + '/',
  readyState = 'complete',
  sinGate = false,
  modoSuave = false,
  throwLocalStorage = false,
  throwLocalStorageSetOnly = false,
  throwSessionStorage = false,
  canjeResponse = {ok: true, rol: 'vista'}
} = {}) {
  const store = new Map(key ? [[KEY, key]] : []);
  const sstore = new Map(syncFlag ? [[EMB_SYNC_KEY, syncFlag]] : []);
  const nodes = new Map();
  const listeners = new Map();
  const timers = [];
  const postedToParent = [];
  let overlayCalls = 0, reloads = 0, canjeCalls = 0;

  function makeNode(id) {
    const classes = new Set();
    const n = {
      id, type: '', textContent: '', children: [], attributes: {}, hidden: false,
      classList: {add: x => classes.add(x), remove: x => classes.delete(x), contains: x => classes.has(x)},
      style: {setProperty: (k, v) => { n.style[k] = v; }},
      setAttribute: (k, v) => { n.attributes[k] = v; },
      remove: () => nodes.delete(n.id),
      querySelector: s => (s === '.gate-box, .mg-box' ? n.box : null),
      appendChild: c => { n.children.push(c); if (c.id) nodes.set(c.id, c); }
    };
    if (id) nodes.set(id, n);
    return n;
  }
  ['gate', 'mapGate'].forEach(id => { makeNode(id).box = makeNode(''); });

  const parentWin = {
    postMessage(msg, targetOrigin) {
      postedToParent.push({msg: structuredClone(msg), targetOrigin});
    }
  };

  const addEventListener = (type, fn) => {
    if (!listeners.has(type)) listeners.set(type, []);
    listeners.get(type).push(fn);
  };
  const removeEventListener = (type, fn) => {
    const list = listeners.get(type);
    if (list) listeners.set(type, list.filter(f => f !== fn));
  };
  const emitMessage = ev => {
    for (const fn of [...(listeners.get('message') || [])]) fn(ev);
  };

  const win = {
    dispatchEvent() {},
    addEventListener,
    removeEventListener
  };
  win.parent = inIframe ? parentWin : win;

  const localStorageObj = throwLocalStorage
    ? {
        getItem() { throw new Error('SecurityError'); },
        setItem() { throw new Error('SecurityError'); },
        removeItem() { throw new Error('SecurityError'); }
      }
    : {
        getItem: k => (store.has(k) ? store.get(k) : null),
        setItem: (k, v) => {
          if (throwLocalStorageSetOnly) throw new Error('SecurityError');
          store.set(k, String(v));
        },
        removeItem: k => store.delete(k)
      };

  const sessionStorageObj = throwSessionStorage
    ? {
        getItem: k => (sstore.has(k) ? sstore.get(k) : null),
        setItem: () => { throw new Error('QuotaExceededError'); },
        removeItem: k => sstore.delete(k)
      }
    : {
        getItem: k => (sstore.has(k) ? sstore.get(k) : null),
        setItem: (k, v) => sstore.set(k, String(v)),
        removeItem: k => sstore.delete(k)
      };

  const docListeners = new Map();
  const ctx = {
    console,
    LSC: KEY,
    pagina: 'mixto',
    SIN_GATE: sinGate,
    MODO_SUAVE: modoSuave,
    URL,
    URLSearchParams,
    crypto: globalThis.crypto,
    localStorage: localStorageObj,
    sessionStorage: sessionStorageObj,
    document: {
      readyState,
      referrer,
      getElementById: id => nodes.get(id) || null,
      createElement: () => makeNode(''),
      body: makeNode(''),
      addEventListener: (ev, fn) => {
        if (!docListeners.has(ev)) docListeners.set(ev, []);
        docListeners.get(ev).push(fn);
      }
    },
    window: win,
    Event: function (type) { this.type = type; },
    addEventListener,
    removeEventListener,
    setTimeout: (f, ms) => { timers.push({f, ms, vivo: true}); return timers.length; },
    clearTimeout: id => { if (timers[id - 1]) timers[id - 1].vivo = false; },
    location: {origin, search, reload: () => { reloads++; }},
    overlayCorreo: () => { overlayCalls++; makeNode('porteroGate'); },
    pyodPide: async () => { canjeCalls++; return typeof canjeResponse === 'function' ? canjeResponse() : canjeResponse; }
  };

  vm.createContext(ctx);
  vm.runInContext(sesCode, ctx);

  const fireTimeout = ms => {
    for (const t of timers) if (t.vivo && t.ms === ms) { t.vivo = false; t.f(); }
  };
  return {
    ctx, store, sstore, nodes, listeners, timers, postedToParent, parentWin, emitMessage, fireTimeout,
    stats: () => ({overlayCalls, reloads, canjeCalls, msgListeners: (listeners.get('message') || []).length})
  };
}

// ============================================================================
// #28 + Audit #6 (MEDIO): pyodPide transient GET retries with backoff + jitter
//   AND hard 45s total budget ceiling (never ~80s)
// ============================================================================
test('Ola E #28: pyodPide reintenta hasta 2 veces ante lock_busy/servidor/ocupado/timeout con backoff + jitter y nunca repite auth errors ni POST', async () => {
  // 1) lock_busy -> servidor -> ok:true succeeds on 2nd retry (retry 1 = 1500ms, retry 2 in [2500, 3300))
  {
    const h = netHarness([
      {ok: false, error: 'lock_busy'},
      {ok: false, error: 'servidor'},
      {ok: true, rol: 'admin'}
    ]);
    const p = h.ctx.pyodPide('?recurso=canje&t=sy-test');
    await espera(); await espera();
    assert.equal(h.llamadas.length, 1);
    const delay1 = h.disparaSiguienteEspera();
    assert.equal(delay1, 1500, 'Primer reintento conserva espera de 1500 ms');
    await espera(); await espera();
    assert.equal(h.llamadas.length, 2);
    const delay2 = h.disparaSiguienteEspera();
    assert.ok(delay2 >= 2500 && delay2 < 3300, `Segundo reintento aplica backoff + jitter en [2500, 3300), recibido ${delay2}`);
    const j = await p;
    assert.equal(j.ok, true);
    assert.equal(j.rol, 'admin');
    assert.equal(h.llamadas.length, 3);
    assert.ok(h.llamadas.every(l => l.metodo === 'GET' && l.url.startsWith(ORIGINAL)));
  }

  // 2) ocupado -> timeout -> ok:true also retries cleanly
  {
    const h = netHarness([
      {ok: false, error: 'ocupado'},
      {ok: false, error: 'timeout'},
      {ok: true, rol: 'vista'}
    ]);
    const p = h.ctx.pyodPide('?recurso=canje&t=sy-test-2');
    await espera(); await espera();
    h.disparaSiguienteEspera();
    await espera(); await espera();
    h.disparaSiguienteEspera();
    const j = await p;
    assert.equal(j.ok, true);
    assert.equal(h.llamadas.length, 3);
  }

  // 3) 3 consecutive lock_busy failures stop after max 2 retries (3 total calls)
  {
    const h = netHarness([
      {ok: false, error: 'lock_busy'},
      {ok: false, error: 'lock_busy'},
      {ok: false, error: 'lock_busy'},
      {ok: true, rol: 'no-debe-llamarse'}
    ]);
    const p = h.ctx.pyodPide('?recurso=canje&t=sy-test-3');
    await espera(); await espera();
    h.disparaSiguienteEspera();
    await espera(); await espera();
    h.disparaSiguienteEspera();
    const j = await p;
    assert.equal(j.ok, false);
    assert.equal(j.error, 'lock_busy');
    assert.equal(h.llamadas.length, 3, 'Tope estricto de 2 reintentos (3 intentos totales)');
  }

  // 4) Auth rejections NEVER retry
  for (const err of ['revocado', 'liga', 'clave', 'expirado', 'sin_sesion', 'unauthorized', 'forbidden']) {
    const h = netHarness([{ok: false, error: err}, {ok: true, rol: 'no-debe-llegar'}]);
    const j = await h.ctx.pyodPide('?recurso=canje&t=sy-auth');
    assert.equal(j.error, err);
    assert.equal(h.llamadas.length, 1, `Rechazo ${err} no debe reintentar`);
  }

  // 5) pyodManda (POST) STILL never retries against original
  for (const resp of [{ok: false, error: 'lock_busy'}, {ok: false, error: 'ocupado'}, {ok: false, error: 'timeout'}, {ok: false, error: 'servidor'}]) {
    const h = netHarness([resp, {ok: true, autorizado: true, token: 'no-debe-llegar'}]);
    const j = await h.ctx.pyodManda({tipo: 'acceso-google'});
    assert.equal(h.llamadas.length, 1, 'POST jamás se repite contra el mismo servidor');
    assert.notEqual(j.token, 'no-debe-llegar');
  }
});

test('Ola E #28 (Audit #6 MEDIO): pyodPide respeta techo total de 45 s acotando el timeout del reintento y cortando si quedan < 4000 ms', async () => {
  // Attempt 0 hangs for 25 s -> retry 1 waits 1.5 s -> Attempt 1 gets clamped timeout 18.5 s -> total = 45 s (NO retry 2!)
  {
    const startClock = 1_760_000_000_000;
    const h = netHarness(['cuelga', 'cuelga', {ok: true, rol: 'no-debe-llegar'}], {nowStart: startClock});
    const p = h.ctx.pyodPide('?recurso=canje&t=sy-techo');
    await espera(); await espera();
    assert.equal(h.llamadas.length, 1);

    const t1 = h.disparaSiguienteTimeout();
    assert.equal(t1, 25000, 'Intento 0 usa tope de 25 s');
    await espera(); await espera();

    const wait1 = h.disparaSiguienteEspera();
    assert.equal(wait1, 1500, 'Espera de reintento 1 es 1500 ms');
    await espera(); await espera();
    assert.equal(h.llamadas.length, 2);

    const t2 = h.disparaSiguienteTimeout();
    assert.equal(t2, 18500, 'Intento 1 se acota exactamente a 45000 - 26500 = 18500 ms');
    const j = await p;
    assert.equal(j.ok, false);
    assert.equal(j.error, 'timeout');
    assert.equal(h.llamadas.length, 2, 'Al agotarse el presupuesto de 45 s (< 4000 ms restantes) no lanza un 3er intento');
    assert.equal(h.getNow() - startClock, 45000);
  }

  // If remaining time before retry 1 is < 4000 ms after wait, cuts immediately without scheduling retry
  {
    const h = netHarness([new TypeError('Failed to fetch'), {ok: true, rol: 'no-debe-llegar'}]);
    const p = h.ctx.pyodPide('?recurso=canje&t=sy-corto');
    // Simulate clock advancing 41,000 ms during attempt 0 before fetch rejects
    h.advanceNow(41000);
    const j = await p;
    assert.equal(j.ok, false);
    assert.equal(h.llamadas.length, 1, 'Si quedan < 4000 ms tras espera no agenda otro reintento');
  }
});

// ============================================================================
// #29 lado PPP: resolverOrigenPadreConfiable fail-closed
// ============================================================================
test('Ola E #29 PPP: resolverOrigenPadreConfiable acepta solo orígenes y rutas oficiales de Despacho 3D y falla cerrado en todo lo demás', () => {
  assert.equal(embeddedHarness({referrer: PAGES_ORIGIN + '/'}).ctx.resolverOrigenPadreConfiable(), PAGES_ORIGIN);
  assert.equal(embeddedHarness({referrer: PAGES_ORIGIN + '/despacho3d/index.html'}).ctx.resolverOrigenPadreConfiable(), PAGES_ORIGIN);
  assert.equal(embeddedHarness({referrer: GHPAGES_ORIGIN + '/yod-portal/despacho3d/index.html'}).ctx.resolverOrigenPadreConfiable(), GHPAGES_ORIGIN);

  const rejected = [
    {inIframe: false, referrer: PAGES_ORIGIN + '/'},
    {search: '?open=caso-demo&embed=1', referrer: PAGES_ORIGIN + '/'},
    {search: '?open=caso-demo&agent=0', referrer: PAGES_ORIGIN + '/'},
    {referrer: ''},
    {referrer: 'https://evil.example/despacho3d/'},
    {referrer: 'https://evil.yod-portal.pages.dev/'},
    {referrer: 'https://yod-portal.pages.dev.evil.com/'},
    {referrer: PAGES_ORIGIN + '/otro/index.html'},
    {referrer: GHPAGES_ORIGIN + '/otro/despacho3d/index.html'},
    {referrer: 'not-a-valid-url'}
  ];
  for (const opts of rejected) {
    const h = embeddedHarness(opts);
    assert.equal(h.ctx.resolverOrigenPadreConfiable(), null, `Debe rechazar: ${JSON.stringify(opts)}`);
    assert.equal(h.postedToParent.length, 0, 'Origen no confiable nunca recibe session-request');
  }
});

// ============================================================================
// #29 lado PPP: flujo completo embebido, hash FNV-1a corto, rechazos y canje obligatorio
// ============================================================================
test('Ola E #29 PPP: recepción embebida espera sync sin flash, guarda solo hash FNV-1a (jamás token crudo), recarga 1 vez y exige canje real', () => {
  const h = embeddedHarness({key: '', referrer: PAGES_ORIGIN + '/'});

  assert.equal(h.postedToParent.length, 1);
  assert.equal(h.postedToParent[0].targetOrigin, PAGES_ORIGIN);
  assert.equal(h.postedToParent[0].msg.type, 'yod:ppp:session-request');
  assert.equal(h.postedToParent[0].msg.version, 1);
  const nonce = h.postedToParent[0].msg.nonce;
  assert.match(nonce, /^[A-Za-z0-9_.:-]{16,128}$/);
  assert.equal(h.stats().overlayCalls, 0, 'engancharGates espera la sincronización embebida sin flash de login');
  assert.equal(h.stats().msgListeners, 1);

  // Spoofed origin, wrong source, wrong nonce, wrong version -> completely ignored
  h.emitMessage({origin: 'https://evil.example', source: h.parentWin, data: {type: 'yod:ppp:session-grant', version: 1, nonce, token: VALID_TOKEN}});
  h.emitMessage({origin: PAGES_ORIGIN, source: {postMessage() {}}, data: {type: 'yod:ppp:session-grant', version: 1, nonce, token: VALID_TOKEN}});
  h.emitMessage({origin: PAGES_ORIGIN, source: h.parentWin, data: {type: 'yod:ppp:session-grant', version: 1, nonce: 'wrong-nonce-1234', token: VALID_TOKEN}});
  h.emitMessage({origin: PAGES_ORIGIN, source: h.parentWin, data: {type: 'yod:ppp:session-grant', version: 2, nonce, token: VALID_TOKEN}});
  assert.equal(h.store.get(KEY), undefined);
  assert.equal(h.stats().reloads, 0);
  assert.equal(h.stats().msgListeners, 1);

  // Legitimate grant -> saves token, writes ONLY 8-char FNV-1a hash (never raw token!), reloads ONCE, NEVER bypasses canje!
  const expectedHash = h.ctx.pyodHashCorto(VALID_TOKEN);
  assert.match(expectedHash, /^[0-9a-f]{8}$/);
  h.emitMessage({origin: PAGES_ORIGIN, source: h.parentWin, data: {type: 'yod:ppp:session-grant', version: 1, nonce, token: VALID_TOKEN}});
  assert.equal(h.store.get(KEY), VALID_TOKEN);
  assert.equal(h.sstore.get(EMB_SYNC_KEY), expectedHash, 'EMB_SYNC_KEY guarda solo el hash FNV-1a corto');
  assert.notEqual(h.sstore.get(EMB_SYNC_KEY), VALID_TOKEN, 'Nunca guarda el token crudo en sessionStorage');
  assert.equal(h.stats().reloads, 1);
  assert.equal(h.stats().msgListeners, 0);
  assert.equal(h.ctx.sesionYaValidada(), false, 'Jamás concede acceso sin canje contra Portero Apps Script');
  assert.equal(h.nodes.get('gate').classList.contains('off'), false);
});

// ============================================================================
// Audit #5 (ALTO): rotación de token expirado previo, NO marcar EMB_SYNC_KEY
//   en timeout / token:null, y anti-bucle por hash corto
// ============================================================================
test('Ola E #29 (Audit #5 ALTO): token:null y timeout NO bloquean re-login en misma pestaña; rechazo de token vencido pide reemplazo sin bucle', async () => {
  // 1) token: null MUST NOT write EMB_SYNC_KEY -> re-invoking iniciarSyncEmbebida after user logs in accepts fresh token!
  {
    const h = embeddedHarness({key: '', referrer: PAGES_ORIGIN + '/'});
    const nonce1 = h.postedToParent[0].msg.nonce;
    h.emitMessage({origin: PAGES_ORIGIN, source: h.parentWin, data: {type: 'yod:ppp:session-grant', version: 1, nonce: nonce1, token: null}});
    assert.equal(h.sstore.get(EMB_SYNC_KEY), undefined, 'token:null NO debe marcar EMB_SYNC_KEY');
    assert.equal(h.stats().overlayCalls, 1);
    assert.equal(h.stats().reloads, 0);

    // Later in the same tab after user signed in on parent: sync CAN accept new token!
    assert.equal(h.ctx.iniciarSyncEmbebida(), true);
    const nonce2 = h.postedToParent[1].msg.nonce;
    h.emitMessage({origin: PAGES_ORIGIN, source: h.parentWin, data: {type: 'yod:ppp:session-grant', version: 1, nonce: nonce2, token: VALID_TOKEN}});
    assert.equal(h.store.get(KEY), VALID_TOKEN);
    assert.equal(h.sstore.get(EMB_SYNC_KEY), h.ctx.pyodHashCorto(VALID_TOKEN));
    assert.equal(h.stats().reloads, 1);
  }

  // 2) Timeout 2200 ms MUST NOT write EMB_SYNC_KEY -> allows later sync in same tab
  {
    const h = embeddedHarness({key: '', referrer: PAGES_ORIGIN + '/'});
    h.fireTimeout(2200);
    assert.equal(h.sstore.get(EMB_SYNC_KEY), undefined, 'Timeout NO debe marcar EMB_SYNC_KEY');
    assert.equal(h.stats().msgListeners, 0);
    assert.equal(h.stats().overlayCalls, 1);
    assert.equal(h.stats().reloads, 0);
  }

  // 3) Anti-loop by hash: if parent returns a token whose hash matches EMB_SYNC_KEY -> refuses reload and opens gate!
  //    If parent returns a DIFFERENT token (new hash) -> accepts, updates hash and reloads ONCE!
  {
    const probe = embeddedHarness({key: '', referrer: PAGES_ORIGIN + '/'});
    const hashOld = probe.ctx.pyodHashCorto(VALID_TOKEN);

    const sameHash = embeddedHarness({key: '', syncFlag: hashOld, referrer: PAGES_ORIGIN + '/'});
    const nonceSame = sameHash.postedToParent[0].msg.nonce;
    sameHash.emitMessage({origin: PAGES_ORIGIN, source: sameHash.parentWin, data: {type: 'yod:ppp:session-grant', version: 1, nonce: nonceSame, token: VALID_TOKEN}});
    assert.equal(sameHash.store.get(KEY), undefined, 'Mismo hash ya intentado no se guarda ni recarga');
    assert.equal(sameHash.stats().reloads, 0);
    assert.equal(sameHash.stats().overlayCalls, 1);

    const newHash = embeddedHarness({key: '', syncFlag: hashOld, referrer: PAGES_ORIGIN + '/'});
    const nonceNew = newHash.postedToParent[0].msg.nonce;
    newHash.emitMessage({origin: PAGES_ORIGIN, source: newHash.parentWin, data: {type: 'yod:ppp:session-grant', version: 1, nonce: nonceNew, token: VALID_TOKEN_2}});
    assert.equal(newHash.store.get(KEY), VALID_TOKEN_2, 'Un token nuevo con hash distinto sí se acepta');
    assert.equal(newHash.sstore.get(EMB_SYNC_KEY), newHash.ctx.pyodHashCorto(VALID_TOKEN_2));
    assert.equal(newHash.stats().reloads, 1);
  }

  // 4) Expired token in localStorage -> engraneAdmin() rejection requests fresh token from trusted parent!
  //    4a) Parent returns a fresher token (VALID_TOKEN_2 !== VALID_TOKEN) -> replaces & reloads ONCE (0 login flash)
  {
    const h = embeddedHarness({
      key: VALID_TOKEN,
      referrer: PAGES_ORIGIN + '/',
      readyState: 'loading',
      canjeResponse: {ok: false, error: 'expirado'}
    });
    assert.equal(h.postedToParent.length, 0, 'Con clave previa no pide sync antes de comprobar canje');
    await h.ctx.engraneAdmin();
    assert.equal(h.stats().overlayCalls, 0, 'Tras rechazo en iframe confiable pide reemplazo antes de abrir overlay');
    assert.equal(h.postedToParent.length, 1);
    const nonce = h.postedToParent[0].msg.nonce;
    h.emitMessage({origin: PAGES_ORIGIN, source: h.parentWin, data: {type: 'yod:ppp:session-grant', version: 1, nonce, token: VALID_TOKEN_2}});
    assert.equal(h.store.get(KEY), VALID_TOKEN_2);
    assert.equal(h.sstore.get(EMB_SYNC_KEY), h.ctx.pyodHashCorto(VALID_TOKEN_2));
    assert.equal(h.stats().reloads, 1);
    assert.equal(h.stats().overlayCalls, 0);
  }

  //    4b) Parent returns the SAME expired token (VALID_TOKEN) -> 0 reload loop, immediately opens overlayCorreo!
  {
    const h = embeddedHarness({
      key: VALID_TOKEN,
      referrer: PAGES_ORIGIN + '/',
      readyState: 'loading',
      canjeResponse: {ok: false, error: 'revocado'}
    });
    await h.ctx.engraneAdmin();
    assert.equal(h.postedToParent.length, 1);
    const nonce = h.postedToParent[0].msg.nonce;
    h.emitMessage({origin: PAGES_ORIGIN, source: h.parentWin, data: {type: 'yod:ppp:session-grant', version: 1, nonce, token: VALID_TOKEN}});
    assert.equal(h.stats().reloads, 0, 'Mismo token rechazado jamás dispara recarga');
    assert.equal(h.stats().overlayCalls, 1, 'Abre overlayCorreo inmediatamente al recibir el mismo token vencido');
  }

  //    4c) Parent returns null or times out during expired-token replacement -> 0 reload, opens overlayCorreo!
  for (const mode of ['null', 'timeout']) {
    const h = embeddedHarness({
      key: VALID_TOKEN,
      referrer: PAGES_ORIGIN + '/',
      readyState: 'loading',
      canjeResponse: {ok: false, error: 'expirado'}
    });
    await h.ctx.engraneAdmin();
    const nonce = h.postedToParent[0].msg.nonce;
    if (mode === 'null') {
      h.emitMessage({origin: PAGES_ORIGIN, source: h.parentWin, data: {type: 'yod:ppp:session-grant', version: 1, nonce, token: null}});
    } else {
      h.fireTimeout(2200);
    }
    assert.equal(h.stats().reloads, 0);
    assert.equal(h.stats().overlayCalls, 1, `Fallback ${mode} abre overlayCorreo`);
    assert.equal(h.sstore.get(EMB_SYNC_KEY), undefined);
  }
});

// ============================================================================
// Audit #4 (ALTO) + Audit #7 (BAJO): localStorage bloqueado (SecurityError)
//   y fallback explícito «Recargar tablero» cuando sessionStorage falla (!antiBucleOk)
// ============================================================================
test('Ola E #29 (Audit #4 ALTO + #7 BAJO): localStorage bloqueado no lanza SecurityError y !antiBucleOk muestra botón Recargar tablero en vez de engraneAdmin silencioso', async () => {
  // 1) Audit #4: localStorage completely blocked (SecurityError on get/set/remove) -> zero uncaught throws!
  {
    const h = embeddedHarness({key: '', referrer: PAGES_ORIGIN + '/', throwLocalStorage: true});
    assert.equal(h.ctx.leerClaveLocal(), null);
    assert.equal(h.ctx.guardarClaveLocal(VALID_TOKEN), false);
    assert.equal(h.ctx.sesionYaValidada(), false);
    assert.doesNotThrow(() => h.ctx.engancharGates());
    await assert.doesNotReject(() => h.ctx.engraneAdmin());
    // When parent grants token but localStorage.setItem throws -> falls back cleanly to overlayCorreo (0 reloads, 0 throws)
    const nonce = h.postedToParent[0].msg.nonce;
    assert.doesNotThrow(() => {
      h.emitMessage({origin: PAGES_ORIGIN, source: h.parentWin, data: {type: 'yod:ppp:session-grant', version: 1, nonce, token: VALID_TOKEN}});
    });
    assert.equal(h.stats().reloads, 0);
    assert.equal(h.stats().overlayCalls, 1);
  }

  // 2) Audit #4 static check: zero unguarded localStorage accesses in portero.js
  for (const line of source.split(/\r?\n/)) {
    if (!line.includes('localStorage.')) continue;
    if (/^\s*\/\//.test(line) || /^\s*\*/.test(line)) continue;
    assert.match(line, /try\s*\{|localStorage\.removeItem\('yod_canje_fail'\)/, `Acceso localStorage debe estar protegido en try/catch: ${line.trim()}`);
  }

  // 3) Audit #7: localStorage.setItem succeeds, sessionStorage.setItem throws (!antiBucleOk):
  //    MUST NOT auto-reload in a loop AND MUST NOT silently run engraneAdmin() over stale PRELLENADO;
  //    MUST render explicit button «Recargar tablero» wired to location.reload().
  {
    const h = embeddedHarness({key: '', referrer: PAGES_ORIGIN + '/', throwSessionStorage: true});
    const nonce = h.postedToParent[0].msg.nonce;
    h.emitMessage({origin: PAGES_ORIGIN, source: h.parentWin, data: {type: 'yod:ppp:session-grant', version: 1, nonce, token: VALID_TOKEN}});
    assert.equal(h.store.get(KEY), VALID_TOKEN);
    assert.equal(h.stats().reloads, 0, 'Sin marca anti-bucle persistible jamás hace auto-reload');
    assert.equal(h.stats().canjeCalls, 0, 'No llama engraneAdmin() silenciosamente sobre PRELLENADO viejo');
    const reloadBtn = h.nodes.get('pyodRecargarTablero');
    assert.ok(reloadBtn, 'Muestra botón explícito #pyodRecargarTablero');
    assert.equal(reloadBtn.textContent, 'Recargar tablero');
    reloadBtn.onclick();
    assert.equal(h.stats().reloads, 1, 'El clic del usuario en Recargar tablero ejecuta location.reload()');
  }
});

// ============================================================================
// Cache-bust versiones.json === 20261220-m18-ola-e
// ============================================================================
test('Ola E cache-bust: versiones.json usa etiqueta m18-ola-* vigente y scripts/versiones.cjs --check = 0', () => {
  const versiones = JSON.parse(fs.readFileSync(path.join(ROOT, 'versiones.json'), 'utf8'));
  assert.match(versiones.propia, /^20261220-m18-ola-[e-z]$/);
  const res = spawnSync(process.execPath, [path.join(ROOT, 'scripts/versiones.cjs'), '--check'], {cwd: ROOT, encoding: 'utf8'});
  assert.equal(res.status, 0, res.stdout + res.stderr);
});

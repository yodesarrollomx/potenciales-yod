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

const netStart = source.indexOf("  let ENDPOINT = '';");
const netEnd = source.indexOf("  const LSC = 'pyod_clave_v1';");
assert.ok(netStart >= 0 && netEnd > netStart, 'Bloque de red de portero.js presente');
const netCode = source.slice(netStart, netEnd);

const sesStart = source.indexOf('  // La sesión se valida en esta carga.');
const sesEnd = source.indexOf('\n})();', sesStart);
assert.ok(sesStart >= 0 && sesEnd > sesStart, 'Bloque de sesión de portero.js presente');
const sesCode = source.slice(sesStart, sesEnd);

const espera = () => new Promise(r => setImmediate(r));

function netHarness(respuestas) {
  const llamadas = [], relojes = [];
  let siguiente = 0;
  const ctx = {
    console, AbortController, JSON, Object, Promise, Error,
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
    r.f();
    return r.ms;
  };
  const disparaMs = ms => {
    for (const r of relojes) if (r.vivo && r.ms === ms) { r.vivo = false; r.f(); }
  };
  return {ctx, llamadas, relojes, disparaSiguienteEspera, disparaMs};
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
    localStorage: {
      getItem: k => (store.has(k) ? store.get(k) : null),
      setItem: (k, v) => store.set(k, String(v)),
      removeItem: k => store.delete(k)
    },
    sessionStorage: throwSessionStorage
      ? {
          getItem: k => (sstore.has(k) ? sstore.get(k) : null),
          setItem: () => { throw new Error('QuotaExceededError'); },
          removeItem: k => sstore.delete(k)
        }
      : {
          getItem: k => (sstore.has(k) ? sstore.get(k) : null),
          setItem: (k, v) => sstore.set(k, String(v)),
          removeItem: k => sstore.delete(k)
        },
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
    pyodPide: async () => { canjeCalls++; return canjeResponse; }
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
// #28: pyodPide transient GET retries (lock_busy, ocupado, timeout, servidor)
//      with backoff + jitter, max 2 retries; pyodManda POST never retries
// ============================================================================
test('Ola E #28: pyodPide reintenta hasta 2 veces ante lock_busy/servidor/ocupado/timeout con backoff + jitter y nunca repite auth errors ni POST', async () => {
  // 1) lock_busy -> servidor -> ok:true succeeds on 2nd retry (3 total GET calls, retry 1 = 1500ms, retry 2 in [2500, 3300))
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

  // 5) pyodManda (POST) STILL never retries against original even on lock_busy / timeout / servidor
  for (const resp of [{ok: false, error: 'lock_busy'}, {ok: false, error: 'ocupado'}, {ok: false, error: 'timeout'}, {ok: false, error: 'servidor'}]) {
    const h = netHarness([resp, {ok: true, autorizado: true, token: 'no-debe-llegar'}]);
    const j = await h.ctx.pyodManda({tipo: 'acceso-google'});
    assert.equal(h.llamadas.length, 1, 'POST jamás se repite contra el mismo servidor');
    assert.notEqual(j.token, 'no-debe-llegar');
  }
});

// ============================================================================
// #29 lado PPP: resolverOrigenPadreConfiable fail-closed
// ============================================================================
test('Ola E #29 PPP: resolverOrigenPadreConfiable acepta solo orígenes y rutas oficiales de Despacho 3D y falla cerrado en todo lo demás', () => {
  // Accepted cases
  assert.equal(embeddedHarness({referrer: PAGES_ORIGIN + '/'}).ctx.resolverOrigenPadreConfiable(), PAGES_ORIGIN);
  assert.equal(embeddedHarness({referrer: PAGES_ORIGIN + '/despacho3d/index.html'}).ctx.resolverOrigenPadreConfiable(), PAGES_ORIGIN);
  assert.equal(embeddedHarness({referrer: GHPAGES_ORIGIN + '/yod-portal/despacho3d/index.html'}).ctx.resolverOrigenPadreConfiable(), GHPAGES_ORIGIN);

  // Rejected cases (fail-closed)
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
// #29 lado PPP: flujo completo embebido, rechazos, anti-bucle y canje obligatorio
// ============================================================================
test('Ola E #29 PPP: recepción embebida espera sync sin flash, rechaza origen/source/nonce/token inválidos, recarga 1 vez y exige canje real', () => {
  const h = embeddedHarness({key: '', referrer: PAGES_ORIGIN + '/'});

  // 1) Immediately sent session-request to exact hostOrigin and deferred overlayCorreo (no login flash!)
  assert.equal(h.postedToParent.length, 1);
  assert.equal(h.postedToParent[0].targetOrigin, PAGES_ORIGIN);
  assert.equal(h.postedToParent[0].msg.type, 'yod:ppp:session-request');
  assert.equal(h.postedToParent[0].msg.version, 1);
  const nonce = h.postedToParent[0].msg.nonce;
  assert.match(nonce, /^[A-Za-z0-9_.:-]{16,128}$/);
  assert.equal(h.stats().overlayCalls, 0, 'engancharGates espera la sincronización embebida sin flash de login');
  assert.equal(h.stats().msgListeners, 1);

  // 2) Spoofed origin, wrong source, wrong nonce, wrong version -> completely ignored
  h.emitMessage({origin: 'https://evil.example', source: h.parentWin, data: {type: 'yod:ppp:session-grant', version: 1, nonce, token: VALID_TOKEN}});
  h.emitMessage({origin: PAGES_ORIGIN, source: {postMessage() {}}, data: {type: 'yod:ppp:session-grant', version: 1, nonce, token: VALID_TOKEN}});
  h.emitMessage({origin: PAGES_ORIGIN, source: h.parentWin, data: {type: 'yod:ppp:session-grant', version: 1, nonce: 'wrong-nonce-1234', token: VALID_TOKEN}});
  h.emitMessage({origin: PAGES_ORIGIN, source: h.parentWin, data: {type: 'yod:ppp:session-grant', version: 2, nonce, token: VALID_TOKEN}});
  assert.equal(h.store.get(KEY), undefined);
  assert.equal(h.stats().reloads, 0);
  assert.equal(h.stats().msgListeners, 1, 'Mensajes falsos no cierran ni corrompen el listener');

  // 3) Legitimate grant -> saves token, sets anti-loop flag, removes listener, reloads ONCE, NEVER grants access without canje!
  h.emitMessage({origin: PAGES_ORIGIN, source: h.parentWin, data: {type: 'yod:ppp:session-grant', version: 1, nonce, token: VALID_TOKEN}});
  assert.equal(h.store.get(KEY), VALID_TOKEN);
  assert.equal(h.sstore.get(EMB_SYNC_KEY), '1');
  assert.equal(h.stats().reloads, 1);
  assert.equal(h.stats().msgListeners, 0, 'Oyente temporal removido tras recibir respuesta');
  assert.equal(h.ctx.sesionYaValidada(), false, 'Jamás concede acceso sin canje contra Portero Apps Script');
  assert.equal(h.nodes.get('gate').classList.contains('off'), false, 'El gate permanece cerrado hasta el canje tras reload');
});

test('Ola E #29 PPP: anti-bucle sessionStorage, timeout 2200 ms, token:null, sesión previa y sessionStorage de solo lectura', () => {
  // 1) Anti-loop: if pyod_emb_sync_v1 === '1' and localStorage is empty, NEVER sends another session-request and opens gate immediately
  {
    const h = embeddedHarness({key: '', syncFlag: '1', referrer: PAGES_ORIGIN + '/'});
    assert.equal(h.postedToParent.length, 0);
    assert.equal(h.stats().reloads, 0);
    assert.equal(h.stats().overlayCalls, 1);
  }

  // 2) Existing localStorage token -> never requests or overwrites
  {
    const h = embeddedHarness({key: VALID_TOKEN, referrer: PAGES_ORIGIN + '/'});
    assert.equal(h.postedToParent.length, 0);
    assert.equal(h.stats().reloads, 0);
  }

  // 3) Host replies token: null -> sets anti-loop, removes listener, opens normal gate
  {
    const h = embeddedHarness({key: '', referrer: PAGES_ORIGIN + '/'});
    const nonce = h.postedToParent[0].msg.nonce;
    assert.equal(h.stats().overlayCalls, 0);
    h.emitMessage({origin: PAGES_ORIGIN, source: h.parentWin, data: {type: 'yod:ppp:session-grant', version: 1, nonce, token: null}});
    assert.equal(h.store.get(KEY), undefined);
    assert.equal(h.sstore.get(EMB_SYNC_KEY), '1');
    assert.equal(h.stats().msgListeners, 0);
    assert.equal(h.stats().reloads, 0);
    assert.equal(h.stats().overlayCalls, 1, 'Tras token:null continúa engancharGates normal');
  }

  // 4) Host replies malformed/too-short token -> rejected, does NOT save or reload, falls back to gate
  {
    const h = embeddedHarness({key: '', referrer: PAGES_ORIGIN + '/'});
    const nonce = h.postedToParent[0].msg.nonce;
    h.emitMessage({origin: PAGES_ORIGIN, source: h.parentWin, data: {type: 'yod:ppp:session-grant', version: 1, nonce, token: 'too-short'}});
    assert.equal(h.store.get(KEY), undefined);
    assert.equal(h.stats().reloads, 0);
    assert.equal(h.stats().overlayCalls, 1);
  }

  // 5) Timeout 2200 ms expires -> sets anti-loop, removes listener, opens normal gate
  {
    const h = embeddedHarness({key: '', referrer: PAGES_ORIGIN + '/'});
    assert.equal(h.stats().overlayCalls, 0);
    h.fireTimeout(2200);
    assert.equal(h.sstore.get(EMB_SYNC_KEY), '1');
    assert.equal(h.stats().msgListeners, 0);
    assert.equal(h.stats().reloads, 0);
    assert.equal(h.stats().overlayCalls, 1, 'Al vencer 2200 ms continúa engancharGates normal');
  }

  // 6) Read-only sessionStorage that throws -> saves token and calls engraneAdmin without infinite reload loop
  {
    const h = embeddedHarness({key: '', referrer: PAGES_ORIGIN + '/', throwSessionStorage: true});
    const nonce = h.postedToParent[0].msg.nonce;
    h.emitMessage({origin: PAGES_ORIGIN, source: h.parentWin, data: {type: 'yod:ppp:session-grant', version: 1, nonce, token: VALID_TOKEN}});
    assert.equal(h.store.get(KEY), VALID_TOKEN);
    assert.equal(h.stats().reloads, 0, 'Sin marca anti-bucle persistible jamás hace location.reload() en bucle');
    assert.equal(h.stats().canjeCalls, 1, 'Valida directamente mediante canje real contra Portero');
  }
});

// ============================================================================
// Cache-bust versiones.json === 20261220-m18-ola-e
// ============================================================================
test('Ola E cache-bust: versiones.json usa 20261220-m18-ola-e y scripts/versiones.cjs --check = 0', () => {
  const versiones = JSON.parse(fs.readFileSync(path.join(ROOT, 'versiones.json'), 'utf8'));
  assert.equal(versiones.propia, '20261220-m18-ola-e');
  const res = spawnSync(process.execPath, [path.join(ROOT, 'scripts/versiones.cjs'), '--check'], {cwd: ROOT, encoding: 'utf8'});
  assert.equal(res.status, 0, res.stdout + res.stderr);
});

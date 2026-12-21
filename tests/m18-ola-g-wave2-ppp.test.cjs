'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const {spawnSync} = require('node:child_process');

const ROOT = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
const ENDPOINT = 'https://script.invalid/exec';
const KEY = 'pyod_clave_v1';
const VALID_TOKEN = 'sy-ola-g-valid-session-1234567890';
const FRESH_TOKEN = 'sy-ola-g-fresh-session-9876543210';
const PAGES_ORIGIN = 'https://yod-portal.pages.dev';
const GHPAGES_ORIGIN = 'https://yodesarrollomx.github.io';
const MOTORES_4 = ['mixto', 'macrolotes', 'residencial', 'unifamiliar'];
const MOTORES_5 = [...MOTORES_4, 'patrimonial'];

function apiGetText(name) {
  const src = read(name + '.html');
  const start = src.indexOf(name === 'patrimonial' ? 'async function apiGet(params)' : '  function apiGet(params){');
  const end = src.indexOf('\n  function apiPost(', start);
  assert.ok(start >= 0 && end > start, name + '.html: apiGet..apiPost presente');
  return src.slice(start, end);
}

function fnBlock(name, fn) {
  const src = [...read(name + '.html').matchAll(/<script(?![^>]*\bsrc\s*=)[^>]*>([\s\S]*?)<\/script>/gi)].map(m => m[1]).join('\n');
  const m = new RegExp('(?:async\\s+)?function\\s+' + fn + '\\s*\\(').exec(src);
  if (!m) return null;
  for (let end = src.indexOf('}', m.index); end !== -1; end = src.indexOf('}', end + 1)) {
    const text = src.slice(m.index, end + 1);
    try { new vm.Script(text); return text; } catch {}
  }
  return null;
}

function makeApiGetHarness(name, respuestas) {
  const calls = [];
  const waits = [];
  let idx = 0;
  let now = 1_760_000_000_000;
  const FakeDate = class extends Date { static now() { return now; } };
  const ctx = {
    URLSearchParams, AbortController, Error, TypeError, Object, Promise, Date: FakeDate,
    setTimeout: (fn, ms) => {
      if (ms < 10000) {
        waits.push(ms);
        now += ms;
        fn();
      }
      return waits.length;
    },
    clearTimeout() {},
    NUBE: {ENDPOINT, TIPO: name === 'mixto' ? 'vertical' : name},
    LS: {clave: KEY},
    clave: VALID_TOKEN,
    localStorage: {getItem: () => VALID_TOKEN},
    navigator: {onLine: true},
    window: {},
    fetch: async url => {
      const r = respuestas[Math.min(idx++, respuestas.length - 1)];
      calls.push(url);
      if (r instanceof Error) throw r;
      return r;
    }
  };
  const apiGet = vm.runInNewContext(apiGetText(name) + ';apiGet', ctx);
  return {apiGet, calls, waits, advanceNow: ms => { now += ms; }};
}

// ============================================================================
// 1. G6 (#28): apiGet bounded GET retries on lock_busy/servidor/5xx/network,
//    max 2 retries (<= 45s budget), NEVER retrying clave / 401 / 403
// ============================================================================
test('G6 #28: apiGet reintenta hasta 2 veces ante lock_busy/servidor/5xx/red en los 5 motores y jamás reintenta clave ni 401/403', async () => {
  for (const name of MOTORES_5) {
    // a) lock_busy -> HTTP 503 -> ok:true succeeds on 3rd attempt (2 retries)
    const h1 = makeApiGetHarness(name, [
      {ok: true, status: 200, json: async () => ({ok: false, error: 'lock_busy'})},
      {ok: false, status: 503, json: async () => ({ok: false, error: 'servidor'})},
      {ok: true, status: 200, json: async () => ({ok: true, casos: []})}
    ]);
    const r1 = await h1.apiGet({recurso: 'lista'});
    assert.equal(r1.ok, true, name + ': debe recuperarse al 3er intento');
    assert.equal(h1.calls.length, 3, name + ': exactamente 1 inicial + 2 reintentos');
    assert.deepEqual(h1.waits, [1200, 2500]);

    // b) Transient network error -> ok:true recovers
    const hNet = makeApiGetHarness(name, [
      new TypeError('Failed to fetch'),
      {ok: true, status: 200, json: async () => ({ok: true, okNet: true})}
    ]);
    const rNet = await hNet.apiGet({recurso: 'lista'});
    assert.equal(rNet.ok, true, name + ': debe recuperarse de error de red transitorio');
    assert.equal(hNet.calls.length, 2);

    // c) 4 consecutive servidor failures stop strictly at 3 calls (max 2 retries)
    const hCap = makeApiGetHarness(name, [
      {ok: true, status: 200, json: async () => ({ok: false, error: 'servidor'})},
      {ok: true, status: 200, json: async () => ({ok: false, error: 'servidor'})},
      {ok: true, status: 200, json: async () => ({ok: false, error: 'servidor'})},
      {ok: true, status: 200, json: async () => ({ok: true, never: true})}
    ]);
    const rCap = await hCap.apiGet({recurso: 'lista'});
    assert.equal(rCap.ok, false);
    assert.equal(rCap.error, 'servidor');
    assert.equal(hCap.calls.length, 3, name + ': tope estricto de 2 reintentos');

    // d) Auth error ('clave') NEVER retries
    const hClave = makeApiGetHarness(name, [
      {ok: true, status: 200, json: async () => ({ok: false, error: 'clave'})},
      {ok: true, status: 200, json: async () => ({ok: true})}
    ]);
    const rClave = await hClave.apiGet({recurso: 'lista'});
    assert.equal(rClave.error, 'clave');
    assert.equal(hClave.calls.length, 1, name + ': error clave jamás debe reintentar');

    // e) HTTP 401 and 403 NEVER retry
    for (const status of [401, 403]) {
      const hAuth = makeApiGetHarness(name, [
        {ok: false, status, json: async () => ({ok: false, error: 'http ' + status})},
        {ok: true, status: 200, json: async () => ({ok: true})}
      ]);
      if (name === 'patrimonial') {
        await assert.rejects(() => hAuth.apiGet({recurso: 'lista'}), e => e.message === 'http_error' && e.httpStatus === status);
      } else {
        const res = await hAuth.apiGet({recurso: 'lista'});
        assert.equal(res.ok, false);
      }
      assert.equal(hAuth.calls.length, 1, `${name}: HTTP ${status} jamás debe reintentar`);
    }
  }

  // f) PPPCaseOpening treats HTTP 401/403 as non-retryable authorization failures
  const {create} = require('../ppp-case-opening.js');
  const {create: loaderFactory} = require('../ppp-case-loader.js');
  for (const status of [401, 403]) {
    const states = [];
    let timers = 0;
    const opening = create({
      loaderFactory,
      timeoutMs: 50,
      getCredential: () => VALID_TOKEN,
      onState: s => states.push(s),
      apply: () => true,
      read: async () => { const e = Error('http_error'); e.httpStatus = status; throw e; },
      schedule: () => { timers++; return timers; },
      cancel: () => {}
    });
    await opening.openId('caso-401');
    assert.equal(states.at(-1).phase, 'error');
    assert.equal(states.at(-1).kind, 'authorization');
    assert.equal(timers, 0, `PPPCaseOpening no debe reintentar HTTP ${status}`);
    opening.dispose();
  }
});

// ============================================================================
// 2. G6 (#29): YODPortero.sincronizarEmbebida + reabrirGate('clave') in ?agent=1
// ============================================================================
test('G6 #29: reabrirGate(clave) en ?agent=1 invoca YODPortero.sincronizarEmbebida antes de borrar pyod_clave_v1 o mostrar #gate', () => {
  for (const name of MOTORES_5) {
    const store = new Map([[KEY, VALID_TOKEN]]);
    let retired = 0;
    let gateShown = false;
    const syncCalls = [];
    const gate = {
      classList: {remove(c) { if (c === 'off') gateShown = true; }},
      style: {removeProperty() {}},
      removeAttribute() {}
    };
    const gateErr = {textContent: ''};
    const ctx = {
      URLSearchParams,
      LS: {clave: KEY},
      clave: VALID_TOKEN,
      location: {search: '?open=caso-1&embed=1&agent=1'},
      $: id => (id === 'gate' ? gate : gateErr),
      localStorage: {
        getItem: k => (store.has(k) ? store.get(k) : null),
        removeItem: k => store.delete(k)
      },
      retireVolumeIdentity: () => { retired++; },
      window: {
        YODPortero: {
          sincronizarEmbebida(tokenRechazado, alFallar) {
            syncCalls.push({tokenRechazado, alFallar});
            return true;
          }
        }
      }
    };
    vm.createContext(ctx);
    vm.runInContext(fnBlock(name, 'esRechazoDeCredencial') + '\n' + fnBlock(name, 'reabrirGate'), ctx);

    ctx.reabrirGate('clave');
    assert.equal(syncCalls.length, 1, name + ': debe pedir sincronizarEmbebida en ?agent=1');
    assert.equal(syncCalls[0].tokenRechazado, VALID_TOKEN);
    assert.equal(store.get(KEY), VALID_TOKEN, name + ': NO borra pyod_clave_v1 mientras sincroniza con el padre');
    assert.equal(gateShown, false, name + ': NO flashea #gate mientras sincroniza con el padre');

    // If embedded sync fails and invokes fallback -> NOW closes session & shows #gate cleanly
    syncCalls[0].alFallar();
    assert.equal(gateShown, true, name + ': tras fallo de sync sí muestra #gate');
    if (name !== 'patrimonial') {
      assert.equal(store.has(KEY), false, name + ': tras fallo de sync borra la llave rechazada');
      assert.equal(ctx.clave, '');
    }
    if (name === 'mixto') assert.equal(retired, 1);
  }
});

// ============================================================================
// 3. G6: portero.js YODPortero.sincronizarEmbebida + anti-reload-loop on blocked 3P storage
// ============================================================================
test('G6: portero.js expone YODPortero.sincronizarEmbebida y evita bucle de reload con 3P storage bloqueado mostrando enlace sin agent=1', () => {
  const src = read('portero.js');
  const sesStart = src.indexOf('  // La sesión se valida en esta carga.');
  const sesEnd = src.indexOf('\n})();', sesStart);
  assert.ok(sesStart > 0 && sesEnd > sesStart);
  const sesCode = src.slice(sesStart, sesEnd);

  // 3a. Verify overlayCorreo Google callback checks guardarClaveLocal before location.reload()
  assert.match(src, /if\s*\(!guardarClaveLocal\(r\.token\)\)\s*\{\s*almacenamientoBloqueado\s*=\s*true;\s*mostrarAvisoAlmacenamientoBloqueado\(\$\('pgMsg'\)\);\s*return;\s*\}/);

  // 3b. Verify YODPortero.sincronizarEmbebida requests fresh token from parent & handles concurrent fallback queue
  const posted = [];
  const listeners = new Map();
  const store = new Map([[KEY, VALID_TOKEN]]);
  const sstore = new Map();
  const nodes = new Map();
  let reloads = 0;

  function makeNode(id) {
    const n = {
      id, textContent: '', href: '', target: '', rel: '', children: [],
      classList: {add() {}, remove() {}, contains: () => false},
      style: {setProperty() {}},
      setAttribute() {},
      remove() { nodes.delete(id); },
      querySelector: () => null,
      appendChild(c) { this.children.push(c); if (c.id) nodes.set(c.id, c); }
    };
    if (id) nodes.set(id, n);
    return n;
  }
  const pgMsg = makeNode('pgMsg');
  const parentWin = {postMessage(msg, targetOrigin) { posted.push({msg, targetOrigin}); }};
  const addEventListener = (t, fn) => { if (!listeners.has(t)) listeners.set(t, []); listeners.get(t).push(fn); };
  const removeEventListener = (t, fn) => { listeners.set(t, (listeners.get(t) || []).filter(f => f !== fn)); };

  const ctx = {
    console, LSC: KEY, pagina: 'mixto', SIN_GATE: false, MODO_SUAVE: false,
    URL, URLSearchParams, crypto: globalThis.crypto,
    localStorage: {
      getItem: k => (store.has(k) ? store.get(k) : null),
      setItem: (k, v) => store.set(k, String(v)),
      removeItem: k => store.delete(k)
    },
    sessionStorage: {
      getItem: k => (sstore.has(k) ? sstore.get(k) : null),
      setItem: (k, v) => sstore.set(k, String(v)),
      removeItem: k => sstore.delete(k)
    },
    document: {
      readyState: 'loading',
      referrer: PAGES_ORIGIN + '/despacho3d/',
      getElementById: id => nodes.get(id) || null,
      createElement: () => makeNode(''),
      body: makeNode('body'),
      addEventListener() {}
    },
    window: {parent: parentWin, dispatchEvent() {}, addEventListener, removeEventListener},
    Event: function(t) { this.type = t; },
    addEventListener, removeEventListener,
    setTimeout: () => 1, clearTimeout() {},
    location: {
      origin: GHPAGES_ORIGIN,
      pathname: '/potenciales-yod/mixto.html',
      search: '?open=caso-1&embed=1&agent=1',
      href: GHPAGES_ORIGIN + '/potenciales-yod/mixto.html?open=caso-1&embed=1&agent=1',
      reload: () => { reloads++; }
    },
    overlayCorreo() {},
    pyodPide: async () => ({ok: true, rol: 'vista'})
  };
  vm.createContext(ctx);
  vm.runInContext(sesCode, ctx);

  assert.equal(typeof ctx.window.YODPortero.sincronizarEmbebida, 'function');
  let fallbackRan = 0;
  assert.equal(ctx.window.YODPortero.sincronizarEmbebida(VALID_TOKEN, () => { fallbackRan++; }), true);
  assert.equal(posted.length, 1);
  const nonce = posted[0].msg.nonce;
  for (const fn of [...(listeners.get('message') || [])]) {
    fn({origin: PAGES_ORIGIN, source: parentWin, data: {type: 'yod:ppp:session-grant', version: 1, nonce, token: FRESH_TOKEN}});
  }
  assert.equal(store.get(KEY), FRESH_TOKEN);
  assert.equal(reloads, 1);
  assert.equal(fallbackRan, 0);

  // 3c. Blocked 3P storage (localStorage.setItem silently drops or throws):
  //     guardarClaveLocal returns false, mostrarAvisoAlmacenamientoBloqueado builds link WITHOUT agent=1!
  ctx.localStorage.setItem = () => {}; // silent drop (3P storage partition / blocked)
  store.clear();
  assert.equal(ctx.guardarClaveLocal(FRESH_TOKEN), false, 'guardarClaveLocal debe verificar persistencia real');
  ctx.mostrarAvisoAlmacenamientoBloqueado(pgMsg);
  assert.equal(reloads, 1, 'Almacenamiento bloqueado JAMÁS debe llamar location.reload() en bucle');
  const link = pgMsg.children.find(c => c.id === 'pyodAbrirAparte');
  assert.ok(link, 'Debe renderizar enlace Abrir PPP en pestaña aparte');
  assert.equal(link.textContent, 'Abrir PPP en pestaña aparte ↗');
  assert.equal(link.href, GHPAGES_ORIGIN + '/potenciales-yod/mixto.html?open=caso-1');
  assert.doesNotMatch(link.href, /agent=1/);
  assert.equal(link.target, '_blank');
  assert.equal(link.rel, 'noopener noreferrer');
});

// ============================================================================
// 3b. Bloqueante 4 [G6]: 3P storage bloqueado con grant ANTES de DOMContentLoaded
//     persiste el aviso y lo renderiza en #pgMsg cuando overlayCorreo monta #porteroGate
// ============================================================================
test('Bloqueante 4 [G6]: 3P storage bloqueado antes de DOMContentLoaded muestra aviso en #pgMsg al montar #porteroGate', () => {
  const src = read('portero.js');
  const overlayStart = src.indexOf('  function overlayCorreo() {');
  const sesEnd = src.indexOf('\n})();', overlayStart);
  assert.ok(overlayStart > 0 && sesEnd > overlayStart);
  const code = src.slice(overlayStart, sesEnd);

  const posted = [];
  const winListeners = new Map();
  const docListeners = new Map();
  const nodes = new Map();
  let reloads = 0;

  function makeNode(id, tag = 'div') {
    const n = {
      id, tagName: tag.toUpperCase(), textContent: '', innerHTML: '', href: '', target: '', rel: '', children: [],
      classList: {set: new Set(), add(...cs) { cs.forEach(c => this.set.add(c)); }, remove(...cs) { cs.forEach(c => this.set.delete(c)); }, contains(c) { return this.set.has(c); }},
      style: {display: '', cssText: '', setProperty(k, v) { this[k] = v; }, removeProperty(k) { this[k] = ''; }},
      attrs: new Map(),
      setAttribute(k, v) { this.attrs.set(k, String(v)); },
      removeAttribute(k) { this.attrs.delete(k); },
      remove() { if (this.id) nodes.delete(this.id); },
      querySelector: () => null,
      addEventListener() {},
      appendChild(c) {
        this.children.push(c);
        if (c.id) nodes.set(c.id, c);
        // When #porteroGate is appended, register its inner #pgMsg / #pgPlanB / #pgEnviar / #pgCorreo / #pgGoogle nodes!
        if (c.id === 'porteroGate') {
          for (const cid of ['pgMsg', 'pgPlanB', 'pgEnviar', 'pgCorreo', 'pgCorreoBox', 'pgGoogle', 'pgWs']) {
            if (!nodes.has(cid)) nodes.set(cid, makeNode(cid));
          }
        }
      }
    };
    if (id) nodes.set(id, n);
    return n;
  }

  const gateErr = makeNode('gateErr');
  const parentWin = {postMessage(msg, targetOrigin) { posted.push({msg, targetOrigin}); }};
  const addEventListener = (t, fn) => { if (!winListeners.has(t)) winListeners.set(t, []); winListeners.get(t).push(fn); };
  const removeEventListener = (t, fn) => { winListeners.set(t, (winListeners.get(t) || []).filter(f => f !== fn)); };

  const ctx = {
    console, LSC: KEY, GCID: 'PENDIENTE', pagina: 'mixto', SIN_GATE: false, MODO_SUAVE: false,
    URL, URLSearchParams, crypto: globalThis.crypto,
    localStorage: {
      getItem: () => null,
      setItem: () => { throw new Error('SecurityError'); },
      removeItem: () => {}
    },
    sessionStorage: {
      getItem: () => null,
      setItem: () => {},
      removeItem: () => {}
    },
    document: {
      readyState: 'loading',
      referrer: PAGES_ORIGIN + '/despacho3d/',
      head: makeNode('head'),
      body: makeNode('body'),
      getElementById: id => nodes.get(id) || null,
      createElement: tag => makeNode('', tag),
      addEventListener: (t, fn) => { if (!docListeners.has(t)) docListeners.set(t, []); docListeners.get(t).push(fn); }
    },
    window: {parent: parentWin, dispatchEvent() {}, addEventListener, removeEventListener},
    Event: function(t) { this.type = t; },
    addEventListener, removeEventListener,
    setTimeout: () => 1, clearTimeout() {},
    location: {
      origin: GHPAGES_ORIGIN,
      pathname: '/potenciales-yod/mixto.html',
      search: '?open=caso-1&embed=1&agent=1',
      href: GHPAGES_ORIGIN + '/potenciales-yod/mixto.html?open=caso-1&embed=1&agent=1',
      reload: () => { reloads++; }
    },
    pyodPide: async () => ({ok: true, rol: 'vista'}),
    pyodManda: async () => ({ok: false}),
    pyodUnaALaVez: fn => fn
  };
  vm.createContext(ctx);
  vm.runInContext(code, ctx);

  // 1) Parent sends yod:ppp:session-grant BEFORE DOMContentLoaded!
  assert.equal(posted.length, 1);
  const nonce = posted[0].msg.nonce;
  for (const fn of [...(winListeners.get('message') || [])]) {
    fn({origin: PAGES_ORIGIN, source: parentWin, data: {type: 'yod:ppp:session-grant', version: 1, nonce, token: FRESH_TOKEN}});
  }
  assert.equal(reloads, 0);
  assert.equal(nodes.has('porteroGate'), false, 'Todavía no disparó DOMContentLoaded');
  assert.match(gateErr.textContent, /bloquea guardar la sesión/);

  // 2) Now DOMContentLoaded fires -> engancharGates() -> overlayCorreo() mounts #porteroGate OVER #gateErr
  for (const fn of [...(docListeners.get('DOMContentLoaded') || [])]) fn();
  assert.equal(nodes.has('porteroGate'), true, '#porteroGate montado tras DOMContentLoaded');
  const pgMsg = nodes.get('pgMsg');
  assert.match(pgMsg.textContent, /bloquea guardar la sesión/, '#pgMsg DEBE mostrar el aviso persistido de almacenamiento bloqueado');
  const link = pgMsg.children.find(c => c.id === 'pyodAbrirAparte');
  assert.ok(link, '#pgMsg DEBE incluir enlace Abrir PPP en pestaña aparte ↗');
  assert.equal(link.href, GHPAGES_ORIGIN + '/potenciales-yod/mixto.html?open=caso-1');
  assert.doesNotMatch(link.href, /agent=1/);
});

// ============================================================================
// 3c. Bloqueante 5 [G6]: ofrecerRecargaTablero revela #gate oculto (.off / display:none)
//     o flota el botón sobre document.body si no hay contenedor visible
// ============================================================================
test('Bloqueante 5 [G6]: ofrecerRecargaTablero quita .off y display:none de #gate oculto al recibir token con sessionStorage bloqueado', () => {
  const src = read('portero.js');
  const sesStart = src.indexOf('  // La sesión se valida en esta carga.');
  const sesEnd = src.indexOf('\n})();', sesStart);
  const sesCode = src.slice(sesStart, sesEnd);

  function runScenario(withHiddenGate) {
    const posted = [];
    const listeners = new Map();
    const store = new Map([[KEY, VALID_TOKEN]]);
    const nodes = new Map();
    let reloads = 0;

    function makeNode(id) {
      const n = {
        id, textContent: '', children: [],
        classList: {set: new Set(), add(...cs) { cs.forEach(c => this.set.add(c)); }, remove(...cs) { cs.forEach(c => this.set.delete(c)); }, contains(c) { return this.set.has(c); }},
        style: {display: '', cssText: '', setProperty(k, v) { this[k] = v; }, removeProperty(k) { this[k] = ''; }},
        attrs: new Map(),
        setAttribute(k, v) { this.attrs.set(k, String(v)); },
        getAttribute(k) { return this.attrs.has(k) ? this.attrs.get(k) : null; },
        removeAttribute(k) { this.attrs.delete(k); },
        remove() { if (this.id) nodes.delete(this.id); },
        querySelector(sel) { return sel.includes('gate-box') && this._box ? this._box : null; },
        appendChild(c) { this.children.push(c); if (c.id) nodes.set(c.id, c); }
      };
      if (id) nodes.set(id, n);
      return n;
    }

    const body = makeNode('body');
    let gate = null;
    if (withHiddenGate) {
      gate = makeNode('gate');
      gate._box = makeNode('gateBox');
      gate.classList.add('off');
      gate.style.setProperty('display', 'none', 'important');
      gate.setAttribute('aria-hidden', 'true');
    }
    const parentWin = {postMessage(msg, targetOrigin) { posted.push({msg, targetOrigin}); }};
    const addEventListener = (t, fn) => { if (!listeners.has(t)) listeners.set(t, []); listeners.get(t).push(fn); };
    const removeEventListener = (t, fn) => { listeners.set(t, (listeners.get(t) || []).filter(f => f !== fn)); };

    const ctx = {
      console, LSC: KEY, pagina: 'mixto', SIN_GATE: false, MODO_SUAVE: false,
      URL, URLSearchParams, crypto: globalThis.crypto,
      localStorage: {
        getItem: k => (store.has(k) ? store.get(k) : null),
        setItem: (k, v) => store.set(k, String(v)),
        removeItem: k => store.delete(k)
      },
      sessionStorage: {
        getItem: () => { throw new Error('SecurityError'); },
        setItem: () => { throw new Error('SecurityError'); },
        removeItem: () => { throw new Error('SecurityError'); }
      },
      document: {
        readyState: 'complete',
        referrer: PAGES_ORIGIN + '/despacho3d/',
        getElementById: id => nodes.get(id) || null,
        createElement: () => makeNode(''),
        body,
        addEventListener() {}
      },
      window: {parent: parentWin, dispatchEvent() {}, addEventListener, removeEventListener},
      Event: function(t) { this.type = t; },
      addEventListener, removeEventListener,
      setTimeout: () => 1, clearTimeout() {},
      location: {
        origin: GHPAGES_ORIGIN,
        pathname: '/potenciales-yod/mixto.html',
        search: '?open=caso-1&embed=1&agent=1',
        href: GHPAGES_ORIGIN + '/potenciales-yod/mixto.html?open=caso-1&embed=1&agent=1',
        reload: () => { reloads++; }
      },
      overlayCorreo() {},
      pyodPide: async () => ({ok: true, rol: 'vista'})
    };
    vm.createContext(ctx);
    vm.runInContext(sesCode, ctx);

    // reabrirGate('clave') triggers sincronizarEmbebida while #gate is hidden (.off / display:none)
    assert.equal(ctx.window.YODPortero.sincronizarEmbebida(VALID_TOKEN, () => {}), true);
    const nonce = posted[0].msg.nonce;
    for (const fn of [...(listeners.get('message') || [])]) {
      fn({origin: PAGES_ORIGIN, source: parentWin, data: {type: 'yod:ppp:session-grant', version: 1, nonce, token: FRESH_TOKEN}});
    }
    return {gate, body, btn: nodes.get('pyodRecargarTablero'), getReloads: () => reloads};
  }

  // Case A: #gate exists and was hidden (.off + display:none + aria-hidden=true) -> MUST be revealed!
  const a = runScenario(true);
  assert.equal(a.getReloads(), 0);
  assert.ok(a.btn, 'Debe montar #pyodRecargarTablero');
  assert.equal(a.gate.classList.contains('off'), false, '#gate debe quitar clase .off para no ocultar el botón');
  assert.equal(a.gate.style.display, '', '#gate debe limpiar display:none');
  assert.equal(a.gate.getAttribute('aria-hidden'), null, '#gate debe quitar aria-hidden');
  assert.ok(a.gate._box.children.includes(a.btn));
  a.btn.onclick();
  assert.equal(a.getReloads(), 1);

  // Case B: No #gate/#mapGate -> floats visibly over document.body with fixed high z-index
  const b = runScenario(false);
  assert.ok(b.btn);
  assert.ok(b.body.children.includes(b.btn));
  assert.match(b.btn.style.cssText, /position:fixed/);
  assert.match(b.btn.style.cssText, /z-index:2147483001/);
});

// ============================================================================
// 4. G6: renderReuniones() blocks javascript:/data:/http: URLs and allows strict https://
// ============================================================================
test('G6: renderReuniones en mixto.html y macrolotes.html valida estrictamente https:// y bloquea javascript:/data:', () => {
  for (const name of ['mixto', 'macrolotes']) {
    const urlHelper = fnBlock(name, 'urlHttpsSegura');
    const parseFn = fnBlock(name, 'parseReuniones');
    const renderFn = fnBlock(name, 'renderReuniones');
    const escFn = fnBlock(name, 'esc');
    assert.ok(urlHelper && parseFn && renderFn && escFn, name + ': helpers presentes');

    const box = {
      innerHTML: '',
      querySelectorAll: () => []
    };
    const notes = name === 'mixto'
      ? '📅 2026-12-20 ¦ Junta XSS ¦ Resumen ¦ MIN:javascript:alert(1) ¦ TRANS:https://docs.google.com/document/d/ok ¦ Dir ¦ DOCS:Mal>javascript:evil()|Data>data:text/html,hi|Http>http://insecure.test/a|Ok>https://drive.google.com/file/d/safe'
      : '📅 2026-12-20 ¦ Junta XSS ¦ Resumen ¦ MIN:javascript:alert(1) ¦ TRANS:https://docs.google.com/document/d/ok ¦ Dir';

    const ctx = {
      URL, Set,
      caso: {notas_seguimiento: notes},
      reuAbiertas: new Set(),
      $: id => (id === 'reuLog' ? box : null),
      marcarTarea() {}
    };
    vm.createContext(ctx);
    vm.runInContext([escFn, urlHelper, parseFn, renderFn].join('\n'), ctx);
    ctx.renderReuniones();

    assert.doesNotMatch(box.innerHTML, /javascript:/i, name + ': jamás debe renderizar enlaces javascript:');
    assert.doesNotMatch(box.innerHTML, /data:text\/html/i, name + ': jamás debe renderizar enlaces data:');
    assert.doesNotMatch(box.innerHTML, /http:\/\/insecure\.test/i, name + ': solo permite https:// estricto');
    assert.match(box.innerHTML, /href="https:\/\/docs\.google\.com\/document\/d\/ok"/, name + ': permite enlaces https:// válidos');
    assert.match(box.innerHTML, /rel="noopener noreferrer"/, name + ': agrega rel="noopener noreferrer"');
    if (name === 'mixto') {
      assert.match(box.innerHTML, /href="https:\/\/drive\.google\.com\/file\/d\/safe"/, 'mixto permite doc https:// válido');
    }
  }
});

// ============================================================================
// 5. Versiones CI check: 20261220-m18-ola-g
// ============================================================================
test('G6 versiones.json === 20261220-m18-ola-g y scripts/versiones.cjs --check === 0', () => {
  const v = JSON.parse(read('versiones.json'));
  assert.equal(v.propia, '20261220-m18-ola-g');
  const res = spawnSync(process.execPath, [path.join(ROOT, 'scripts/versiones.cjs'), '--check'], {cwd: ROOT, encoding: 'utf8'});
  assert.equal(res.status, 0, res.stdout + res.stderr);
});

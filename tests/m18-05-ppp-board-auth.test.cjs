'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { createHash, randomUUID } = require('node:crypto');

const boardAuth = require('../ppp-board-auth.js');
const patrimonial = require('../ppp-patrimonial-native.js');
const agentBridge = require('../ppp-agent-bridge.js');
const versionBridge = require('../ppp-version-bridge.js');
const nativeVolumes = require('../ppp-volumes-native.js');
const caseLoader = require('../ppp-case-loader.js');

const ROOT = path.resolve(__dirname, '..');

function createFakeWindow({
  origin = 'https://yodesarrollomx.github.io',
  href = 'https://yodesarrollomx.github.io/potenciales-yod/patrimonial.html?open=ptm-01&agent=1',
  referrer = 'https://yodesarrollomx.github.io/yod-portal/despacho3d/index.html',
  standalone = false,
  onParentPost = null
} = {}) {
  const listeners = new Map();
  const posted = [];
  const win = {
    location: { origin, href },
    document: { referrer },
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      listeners.get(type)?.delete(fn);
    }
  };
  const parent = standalone ? win : {
    postMessage(msg, targetOrigin) {
      posted.push({ msg, targetOrigin });
      if (typeof onParentPost === 'function') onParentPost(msg, targetOrigin, dispatch);
    }
  };
  win.parent = parent;
  function dispatch(type, event) {
    for (const fn of [...(listeners.get(type) || [])]) fn(event);
  }
  return { win, parent, posted, dispatch, listeners };
}

function makeAuthReq(overrides = {}) {
  return {
    proposal_id: 'board-prop-' + '1'.repeat(24),
    receipt_id: 'hclick-' + randomUUID(),
    case_id: 'gaston-madrid',
    board_case_id: 'ptm-gaston-01',
    scenario_id: 'esc-base',
    action: 'ppp_apply_adjustment',
    base_version: 'rev-1',
    payload_hash: 'a'.repeat(64),
    claim_write: true,
    execution_id: 'exec-' + randomUUID(),
    ...overrides
  };
}

function makeValidClaimReply(req, claimExpiresIso, overrides = {}) {
  return {
    ok: true,
    authorized: true,
    write_claimed: true,
    claim_state: 'reserved',
    claim_id: 'wclaim-' + randomUUID(),
    execution_id: req.execution_id,
    receipt_id: req.receipt_id,
    proposal_id: req.proposal_id,
    case_id: req.case_id,
    board_case_id: req.board_case_id,
    scenario_id: req.scenario_id,
    action: req.action,
    base_version: req.base_version,
    payload_hash: req.payload_hash,
    claim_expires_at: claimExpiresIso,
    ...overrides
  };
}

function patrimonialModel(revision = 'rev-1', renta = 15000) {
  return {
    ok: true,
    modelo_tipo: 'patrimonial',
    modelo_revision: 'patrimonial-sheet-v1',
    caso_id: 'ptm-gaston-01',
    revision,
    activo: 'esc-base',
    campos: [
      { id: 'inRenta', min: 0, max: 1000000, editable: true, nullable: false, kind: 'number' },
      { id: 'inCapRateMercado', min: 1, max: 30, editable: true, nullable: false, kind: 'number' }
    ],
    escenarios: [
      { id: 'esc-base', nombre: 'Base', activo: true, esBase: true, inputs: { inRenta: renta, inCapRateMercado: 8 } }
    ],
    estados: {
      'esc-base': {
        p: { horizonte: 1, capMercado: 0.08 },
        modeloValido: true,
        geometriaEstado: 'CONFIRMADA',
        noi: 180000,
        rentaMes: renta,
        valorCap: 2250000,
        equity: 1000000,
        patrimH: 2430000,
        mensCredito: 0,
        rows: [{ a: 1, valor: 2250000, noiA: 180000, flujo: 180000, acum: 180000, saldo: 0, patrim: 2430000, crec: 0.08 }],
        unidades: []
      }
    }
  };
}

function signPatrimonialProposal(t0, overrides = {}) {
  const base = {
    request_id: 'board-' + randomUUID().replace(/-/g, '').padEnd(48, '0').slice(0, 48),
    case_id: 'gaston-madrid',
    agent_case_id: 'gaston-madrid',
    board_case_id: 'ptm-gaston-01',
    scenario_id: 'esc-base',
    revision: 'rev-1',
    base_version: 'rev-1',
    motivo: 'Ajuste M18-05 verificado',
    cambios: [{ campo: 'inRenta', antes: 15000, valor: 19200 }],
    user_confirmed: true,
    ...overrides
  };
  const payloadHash = createHash('sha256')
    .update(agentBridge.canonicalJson(agentBridge.proposalCanonicalPayload(base)), 'utf8')
    .digest('hex');
  return {
    ...base,
    payload_hash: payloadHash,
    human_approval: {
      version: 2,
      receipt_id: 'hclick-' + randomUUID(),
      case_id: base.case_id,
      board_case_id: base.board_case_id,
      scenario_id: base.scenario_id,
      proposal_id: base.request_id,
      action: 'ppp_apply_adjustment',
      base_version: base.base_version,
      payload_hash: payloadHash,
      channel: 'webauthn_l2',
      credential_id: 'cred-dir-m18-05',
      challenge_id: 'hchal-' + randomUUID(),
      sign_count: 1,
      issued_at: new Date(t0 - 1000).toISOString(),
      expires_at: new Date(t0 + 119000).toISOString(),
      consumed_at: new Date(t0 - 500).toISOString(),
      nonce: 'a'.repeat(32),
      signature: 'b'.repeat(64)
    }
  };
}

function makeNativeVolumeCollection(name = 'Torre A', levels = 6) {
  return {
    schema: 2,
    count: 1,
    shared_allocation_mode: 'preserve',
    volumes: [{
      id: 'body-a',
      values: Object.fromEntries(nativeVolumes.fields.map(f => [
        f.id,
        f.id === 'name' ? name : f.id === 'residential_levels' ? levels : f.id === 'units' ? 24 : null
      ]))
    }]
  };
}

function makeNativeVolumeProposal(t0, beforeCol, overrides = {}) {
  const nextDrivers = nativeVolumes.project(beforeCol);
  nextDrivers.volumes[0].values.residential_levels = 9;
  const base = {
    kind: 'native_volumes',
    request_id: 'board-vol-' + randomUUID().replace(/-/g, '').padEnd(40, '0').slice(0, 40),
    case_id: 'torre-ruisenor',
    board_case_id: 'ptm-ruisenor',
    scenario_id: 'epdf30sep-sim-1',
    revision: 'rev-v1',
    base_revision: 'rev-v1',
    base_version: 'rev-v1',
    motivo: 'Simulación variante hija M18-05',
    before_volumes: structuredClone(beforeCol),
    volumes: nextDrivers,
    user_confirmed: true,
    apply_requested_at: new Date(t0 - 1000).toISOString(),
    apply_expires_at: new Date(t0 + 119000).toISOString(),
    ...overrides
  };
  const payloadHash = createHash('sha256')
    .update(versionBridge.canonicalJson(versionBridge.nativeProposalCanonicalPayload(base)), 'utf8')
    .digest('hex');
  return {
    ...base,
    payload_hash: payloadHash,
    human_approval: {
      version: 2,
      receipt_id: 'hclick-' + randomUUID(),
      case_id: base.case_id,
      board_case_id: base.board_case_id,
      scenario_id: base.scenario_id,
      proposal_id: base.request_id,
      action: 'ppp_apply_native_volumes',
      base_version: base.base_version,
      payload_hash: payloadHash,
      channel: 'webauthn_l2',
      credential_id: 'cred-dir-m18-05',
      challenge_id: 'hchal-' + randomUUID(),
      sign_count: 1,
      issued_at: new Date(t0 - 1000).toISOString(),
      expires_at: new Date(t0 + 119000).toISOString(),
      consumed_at: new Date(t0 - 500).toISOString(),
      nonce: 'c'.repeat(32),
      signature: 'd'.repeat(64)
    }
  };
}

test('M18-05.1: rechazo fail-closed fuera de /yod-portal/despacho3d/, pestaña standalone o referrer/origen ajeno', async () => {
  patrimonial.clearWriteClaimFence();
  const req = makeAuthReq();

  const badContexts = [
    { label: 'standalone (parent === win)', opts: { standalone: true } },
    { label: 'referrer vacío', opts: { referrer: '' } },
    { label: 'referrer fuera de /yod-portal/despacho3d/', opts: { referrer: 'https://yodesarrollomx.github.io/potenciales-yod/index.html' } },
    { label: 'referrer de origen ajeno', opts: { referrer: 'https://evil.example/yod-portal/despacho3d/index.html' } },
    { label: 'origen null (opaco)', opts: { origin: 'null', referrer: 'https://yodesarrollomx.github.io/yod-portal/despacho3d/index.html' } },
    { label: 'referrer inválido', opts: { referrer: 'not-a-valid-url' } }
  ];

  for (const tc of badContexts) {
    const env = createFakeWindow(tc.opts);
    const auth = boardAuth.createBoardAuth({ win: env.win, timeoutMs: 200 });
    assert.equal(auth.isEmbeddedSafeContext(), false, tc.label);
    await assert.rejects(() => auth.verifyAuthorization(req), /human_approval_unverified/, tc.label);
    assert.equal(env.posted.length, 0, `${tc.label}: no debe emitir postMessage`);
    assert.equal(auth.isClaimActive({ claim_id: 'wclaim-x', execution_id: req.execution_id }), false, tc.label);
    auth.dispose();
  }

  // Sin objeto window (Node puro)
  const noWinAuth = boardAuth.createBoardAuth({ win: null, timeoutMs: 200 });
  await assert.rejects(() => noWinAuth.verifyAuthorization(req), /human_approval_unverified/);
  assert.equal(noWinAuth.isClaimActive({ claim_id: 'wclaim-x', execution_id: req.execution_id }), false);
  noWinAuth.dispose();
});

test('M18-05.2: flujo completo yod:ppp:verify-approval <-> yod:ppp:verify-approval-result + validación estricta de campos y timeout', async () => {
  patrimonial.clearWriteClaimFence();
  const t0 = Date.parse('2026-12-19T17:00:00.000Z');
  let clock = t0;
  const expIso = new Date(t0 + 30000).toISOString();

  // (a) Happy path + verificación exacta de mensaje saliente + ignorar respuestas de origen/source ajenos
  {
    const req = makeAuthReq();
    const expectedClaim = makeValidClaimReply(req, expIso);
    const env = createFakeWindow({
      onParentPost(msg, targetOrigin, dispatch) {
        assert.equal(targetOrigin, 'https://yodesarrollomx.github.io');
        assert.equal(msg.type, 'yod:ppp:verify-approval');
        assert.equal(msg.version, 1);
        assert.ok(typeof msg.rpc_id === 'string' && msg.rpc_id.length > 0);
        assert.equal(msg.case_id, req.board_case_id);
        assert.equal(msg.board_case_id, req.board_case_id);
        assert.equal(msg.request.proposal_id, req.proposal_id);
        assert.equal(msg.request.execution_id, req.execution_id);
        assert.equal(msg.request.claim_write, true);

        // Respuestas foráneas deben ser ignoradas sin resolver ni rechazar
        dispatch('message', {
          origin: 'https://evil.example',
          source: env.parent,
          data: { type: 'yod:ppp:verify-approval-result', version: 1, rpc_id: msg.rpc_id, result: { ok: false, error: 'spoofed' } }
        });
        dispatch('message', {
          origin: env.win.location.origin,
          source: {},
          data: { type: 'yod:ppp:verify-approval-result', version: 1, rpc_id: msg.rpc_id, result: { ok: false, error: 'spoofed_source' } }
        });
        // Respuesta legítima
        queueMicrotask(() => {
          dispatch('message', {
            origin: env.win.location.origin,
            source: env.parent,
            data: { type: 'yod:ppp:verify-approval-result', version: 1, rpc_id: msg.rpc_id, result: expectedClaim }
          });
        });
      }
    });
    const auth = boardAuth.createBoardAuth({ win: env.win, now: () => clock, timeoutMs: 500 });
    const res = await auth.verifyAuthorization(req);
    assert.deepEqual(res, expectedClaim);
    assert.equal(auth.isClaimActive(res), true);
    auth.dispose();
  }

  // (b) Validación estricta de req: falta de cualquier campo obligatorio falla antes de postMessage
  {
    const env = createFakeWindow();
    const auth = boardAuth.createBoardAuth({ win: env.win, now: () => clock, timeoutMs: 200 });
    for (const badReq of [
      null,
      {},
      makeAuthReq({ proposal_id: '' }),
      makeAuthReq({ receipt_id: '' }),
      makeAuthReq({ case_id: '' }),
      makeAuthReq({ board_case_id: '' }),
      makeAuthReq({ scenario_id: '' }),
      makeAuthReq({ action: '' }),
      makeAuthReq({ base_version: '' }),
      makeAuthReq({ payload_hash: 'not-64-hex' }),
      makeAuthReq({ execution_id: '' }),
      makeAuthReq({ claim_write: false })
    ]) {
      await assert.rejects(() => auth.verifyAuthorization(badReq), /human_approval_unverified/);
    }
    assert.equal(env.posted.length, 0);
    auth.dispose();
  }

  // (c) Validación estricta del claim devuelto (claim_id, execution_id, payload_hash, claim_expires_at, ok/authorized/write_claimed/claim_state, error propagado)
  const negativeReplies = [
    { label: 'ok:false con error', patch: { ok: false, error: 'write_already_claimed' }, expect: /write_already_claimed/ },
    { label: 'authorized:false', patch: { authorized: false }, expect: /human_approval_unverified/ },
    { label: 'write_claimed:false', patch: { write_claimed: false }, expect: /human_approval_unverified/ },
    { label: 'claim_state inválido', patch: { claim_state: 'consumed' }, expect: /human_approval_unverified/ },
    { label: 'claim_id vacío', patch: { claim_id: '   ' }, expect: /human_approval_unverified/ },
    { label: 'execution_id distinto', patch: { execution_id: 'exec-other' }, expect: /human_approval_unverified/ },
    { label: 'receipt_id distinto', patch: { receipt_id: 'hclick-' + randomUUID() }, expect: /human_approval_unverified/ },
    { label: 'proposal_id distinto', patch: { proposal_id: 'board-other' }, expect: /human_approval_unverified/ },
    { label: 'case_id distinto', patch: { case_id: 'other-case' }, expect: /human_approval_unverified/ },
    { label: 'board_case_id distinto', patch: { board_case_id: 'other-board' }, expect: /human_approval_unverified/ },
    { label: 'scenario_id distinto', patch: { scenario_id: 'other-sc' }, expect: /human_approval_unverified/ },
    { label: 'action distinta', patch: { action: 'ppp_apply_native_volumes' }, expect: /human_approval_unverified/ },
    { label: 'base_version distinta', patch: { base_version: 'rev-old' }, expect: /human_approval_unverified/ },
    { label: 'payload_hash distinto', patch: { payload_hash: 'f'.repeat(64) }, expect: /human_approval_unverified/ },
    { label: 'claim_expires_at inválido', patch: { claim_expires_at: 'not-an-iso-date' }, expect: /human_approval_unverified/ },
    { label: 'claim_expires_at expirado (now === exp)', patch: { claim_expires_at: new Date(t0).toISOString() }, expect: /write_claim_expired/ },
    { label: 'claim_expires_at expirado (now > exp)', patch: { claim_expires_at: new Date(t0 - 1).toISOString() }, expect: /write_claim_expired/ }
  ];

  for (const tc of negativeReplies) {
    const req = makeAuthReq();
    const reply = makeValidClaimReply(req, expIso, tc.patch);
    const env = createFakeWindow({
      onParentPost(msg, _origin, dispatch) {
        queueMicrotask(() => {
          dispatch('message', {
            origin: env.win.location.origin,
            source: env.parent,
            data: { type: 'yod:ppp:verify-approval-result', version: 1, rpc_id: msg.rpc_id, result: reply }
          });
        });
      }
    });
    const auth = boardAuth.createBoardAuth({ win: env.win, now: () => clock, timeoutMs: 500 });
    await assert.rejects(() => auth.verifyAuthorization(req), tc.expect, tc.label);
    assert.equal(auth.isClaimActive(reply), false, `${tc.label}: claim rechazado no debe quedar activo`);
    auth.dispose();
  }

  // (d) Timeout de RPC -> human_approval_unverified
  {
    const req = makeAuthReq();
    const env = createFakeWindow(); // parent nunca responde
    const auth = boardAuth.createBoardAuth({ win: env.win, now: () => clock, timeoutMs: 30 });
    await assert.rejects(() => auth.verifyAuthorization(req), /human_approval_unverified/);
    assert.equal(env.posted.length, 1);
    auth.dispose();
  }
});

test('M18-05.3: isClaimActive síncrono (vigente, frontera now>=expires_at + cercado, yod:ppp:fence-claim, pagehide/beforeunload, claim ajeno)', async () => {
  patrimonial.clearWriteClaimFence();
  const t0 = Date.parse('2026-12-19T17:10:00.000Z');
  let clock = t0;
  const expIso = new Date(t0 + 30000).toISOString();

  function setupAuth() {
    const env = createFakeWindow({
      onParentPost(msg, _origin, dispatch) {
        const reply = makeValidClaimReply(msg.request, expIso);
        queueMicrotask(() => {
          dispatch('message', {
            origin: env.win.location.origin,
            source: env.parent,
            data: { type: 'yod:ppp:verify-approval-result', version: 1, rpc_id: msg.rpc_id, result: reply }
          });
        });
      }
    });
    const auth = boardAuth.createBoardAuth({ win: env.win, now: () => clock, timeoutMs: 500 });
    return { env, auth };
  }

  // 1. Vigente (29,999 ms) -> true; frontera exacta (30,000 ms) -> false + cercado en YODWriteClaimFence
  {
    clock = t0;
    const { auth } = setupAuth();
    const claim = await auth.verifyAuthorization(makeAuthReq());
    // Claim no emitido por verifyAuthorization -> false
    assert.equal(auth.isClaimActive({ claim_id: 'wclaim-forged', execution_id: claim.execution_id }), false);
    assert.equal(auth.isClaimActive(null), false);
    // execution_id cambiado -> false
    assert.equal(auth.isClaimActive({ ...claim, execution_id: 'exec-mismatch' }), false);

    clock = t0 + 29999;
    assert.equal(auth.isClaimActive(claim), true);

    clock = t0 + 30000;
    assert.equal(auth.isClaimActive(claim), false);
    assert.equal(globalThis.YODWriteClaimFence.isFenced(claim), true, 'expiración debe cercar inmediatamente en YODWriteClaimFence');

    // Incluso si el reloj retrocede, ya quedó cercado
    clock = t0 + 1000;
    assert.equal(auth.isClaimActive(claim), false);
    auth.dispose();
  }

  // 2. Mensaje yod:ppp:fence-claim (por claim_id, por execution_id, y all:true) + ignorar origen ajeno
  {
    patrimonial.clearWriteClaimFence();
    clock = t0;
    const { env, auth } = setupAuth();
    const claim1 = await auth.verifyAuthorization(makeAuthReq());
    const claim2 = await auth.verifyAuthorization(makeAuthReq());
    const claim3 = await auth.verifyAuthorization(makeAuthReq());
    assert.equal(auth.isClaimActive(claim1), true);
    assert.equal(auth.isClaimActive(claim2), true);
    assert.equal(auth.isClaimActive(claim3), true);

    // Origen ajeno NO puede cercar
    env.dispatch('message', {
      origin: 'https://evil.example',
      source: env.parent,
      data: { type: 'yod:ppp:fence-claim', version: 1, all: true }
    });
    assert.equal(auth.isClaimActive(claim1), true);

    // Cercado por claim_id
    env.dispatch('message', {
      origin: env.win.location.origin,
      source: env.parent,
      data: { type: 'yod:ppp:fence-claim', version: 1, claim_id: claim1.claim_id }
    });
    assert.equal(auth.isClaimActive(claim1), false);
    assert.equal(globalThis.YODWriteClaimFence.isFenced(claim1), true);
    assert.equal(auth.isClaimActive(claim2), true);

    // Cercado por execution_id
    env.dispatch('message', {
      origin: env.win.location.origin,
      source: env.parent,
      data: { type: 'yod:ppp:fence-claim', version: 1, execution_id: claim2.execution_id }
    });
    assert.equal(auth.isClaimActive(claim2), false);
    assert.equal(auth.isClaimActive(claim3), true);

    // Cercado masivo all:true
    env.dispatch('message', {
      origin: env.win.location.origin,
      source: env.parent,
      data: { type: 'yod:ppp:fence-claim', version: 1, all: true }
    });
    assert.equal(auth.isClaimActive(claim3), false);
    auth.dispose();
  }

  // 3. pagehide y beforeunload cercan automáticamente todos los claims activos
  for (const eventName of ['pagehide', 'beforeunload']) {
    patrimonial.clearWriteClaimFence();
    clock = t0;
    const { env, auth } = setupAuth();
    const claim = await auth.verifyAuthorization(makeAuthReq());
    assert.equal(auth.isClaimActive(claim), true);
    env.dispatch(eventName, {});
    assert.equal(auth.isClaimActive(claim), false, `${eventName} debe cercar el claim`);
    assert.equal(globalThis.YODWriteClaimFence.isFenced(claim), true, `${eventName} debe cercar en YODWriteClaimFence`);
    auth.dispose();
  }
});

test('M18-05.4: installDefaultBoardAuth instala hooks faltantes sin pisar mocks existentes de addInitScript', () => {
  const env1 = createFakeWindow();
  const installed = boardAuth.installDefaultBoardAuth(env1.win);
  assert.ok(installed);
  assert.equal(typeof env1.win.YODBoardVerify, 'function');
  assert.equal(typeof env1.win.YODClaimFenceCheck, 'function');
  installed.dispose();

  // Si ambos mocks ya fueron inyectados (Playwright addInitScript), NO los sobreescribe
  const env2 = createFakeWindow();
  const stubVerify = async () => ({ ok: true });
  const stubFence = () => true;
  env2.win.YODBoardVerify = stubVerify;
  env2.win.YODClaimFenceCheck = stubFence;
  const skipped = boardAuth.installDefaultBoardAuth(env2.win);
  assert.equal(skipped, null);
  assert.equal(env2.win.YODBoardVerify, stubVerify);
  assert.equal(env2.win.YODClaimFenceCheck, stubFence);
});

test('M18-05.5: integración real PPPBoardAuth + PPPPatrimonialNative.Store + PPPAgentBridge.apply (1 escritura vigente; 0 cercado/expirado/sin parent)', async () => {
  const t0 = Date.parse('2026-12-19T17:20:00.000Z');
  const expIso = new Date(t0 + 30000).toISOString();

  // (a) Vigente -> exactamente 1 escritura
  {
    patrimonial.clearWriteClaimFence();
    let clock = t0;
    let writes = 0;
    const env = createFakeWindow({
      onParentPost(msg, _origin, dispatch) {
        if (msg.type !== 'yod:ppp:verify-approval') return;
        const reply = makeValidClaimReply(msg.request, expIso);
        queueMicrotask(() => {
          dispatch('message', {
            origin: env.win.location.origin,
            source: env.parent,
            data: { type: 'yod:ppp:verify-approval-result', version: 1, rpc_id: msg.rpc_id, result: reply }
          });
        });
      }
    });
    const auth = boardAuth.installDefaultBoardAuth(env.win, { now: () => clock, timeoutMs: 500 });
    const post = patrimonial.createAuthorizedPatrimonialWriter(async payload => {
      writes++;
      return patrimonialModel('rev-2', payload.inputs.inRenta);
    }, { now: () => clock, isClaimActive: env.win.YODClaimFenceCheck });
    const store = new patrimonial.Store({
      id: 'ptm-gaston-01',
      now: () => clock,
      get: async () => patrimonialModel('rev-1', 15000),
      post
    });
    store.load(patrimonialModel('rev-1', 15000));
    const mounted = agentBridge.mount(store, { win: env.win, now: () => clock });
    const ok = await agentBridge.apply(store, signPatrimonialProposal(t0), {
      verifyAuthorization: env.win.YODBoardVerify,
      isClaimActive: env.win.YODClaimFenceCheck,
      now: () => clock
    });
    assert.equal(ok, true);
    assert.equal(writes, 1);
    assert.equal(store.model.revision, 'rev-2');
    mounted.dispose();
    auth.dispose();
  }

  // (b) Cercado antes de post() -> 0 escrituras
  {
    patrimonial.clearWriteClaimFence();
    let clock = t0;
    let writes = 0;
    let issuedClaim = null;
    const env = createFakeWindow({
      onParentPost(msg, _origin, dispatch) {
        if (msg.type !== 'yod:ppp:verify-approval') return;
        issuedClaim = makeValidClaimReply(msg.request, expIso);
        queueMicrotask(() => {
          dispatch('message', {
            origin: env.win.location.origin,
            source: env.parent,
            data: { type: 'yod:ppp:verify-approval-result', version: 1, rpc_id: msg.rpc_id, result: issuedClaim }
          });
          // Cerca inmediatamente por canal del padre
          dispatch('message', {
            origin: env.win.location.origin,
            source: env.parent,
            data: { type: 'yod:ppp:fence-claim', version: 1, claim_id: issuedClaim.claim_id, execution_id: issuedClaim.execution_id }
          });
        });
      }
    });
    const auth = boardAuth.createBoardAuth({ win: env.win, now: () => clock, timeoutMs: 500 });
    const post = patrimonial.createAuthorizedPatrimonialWriter(async payload => {
      writes++;
      return patrimonialModel('rev-2', payload.inputs.inRenta);
    }, { now: () => clock, isClaimActive: auth.isClaimActive });
    const store = new patrimonial.Store({
      id: 'ptm-gaston-01',
      now: () => clock,
      get: async () => patrimonialModel('rev-1', 15000),
      post
    });
    store.load(patrimonialModel('rev-1', 15000));
    await assert.rejects(
      () => agentBridge.apply(store, signPatrimonialProposal(t0), {
        verifyAuthorization: async req => {
          const res = await auth.verifyAuthorization(req);
          // Simula que el evento fence-claim ya ocurrió antes de la fase de escritura
          await new Promise(r => setImmediate(r));
          return res;
        },
        isClaimActive: auth.isClaimActive,
        now: () => clock
      }),
      /write_claim_fenced/
    );
    assert.equal(writes, 0);
    auth.dispose();
  }

  // (c) Expirado en frontera (30,000 ms) -> 0 escrituras
  {
    patrimonial.clearWriteClaimFence();
    let clock = t0;
    let writes = 0;
    const env = createFakeWindow({
      onParentPost(msg, _origin, dispatch) {
        if (msg.type !== 'yod:ppp:verify-approval') return;
        const reply = makeValidClaimReply(msg.request, expIso);
        queueMicrotask(() => {
          clock = t0 + 30000;
          dispatch('message', {
            origin: env.win.location.origin,
            source: env.parent,
            data: { type: 'yod:ppp:verify-approval-result', version: 1, rpc_id: msg.rpc_id, result: reply }
          });
        });
      }
    });
    const auth = boardAuth.createBoardAuth({ win: env.win, now: () => clock, timeoutMs: 500 });
    const store = new patrimonial.Store({
      id: 'ptm-gaston-01',
      now: () => clock,
      get: async () => patrimonialModel('rev-1', 15000),
      post: async () => { writes++; return patrimonialModel('rev-2', 19200); }
    });
    store.load(patrimonialModel('rev-1', 15000));
    await assert.rejects(
      () => agentBridge.apply(store, signPatrimonialProposal(t0), {
        verifyAuthorization: auth.verifyAuthorization,
        isClaimActive: auth.isClaimActive,
        now: () => clock
      }),
      /write_claim_expired/
    );
    assert.equal(writes, 0);
    auth.dispose();
  }

  // (d) Sin parent (standalone) -> 0 escrituras
  {
    patrimonial.clearWriteClaimFence();
    let clock = t0;
    let writes = 0;
    const env = createFakeWindow({ standalone: true });
    const auth = boardAuth.createBoardAuth({ win: env.win, now: () => clock, timeoutMs: 500 });
    const store = new patrimonial.Store({
      id: 'ptm-gaston-01',
      now: () => clock,
      get: async () => patrimonialModel('rev-1', 15000),
      post: async () => { writes++; return patrimonialModel('rev-2', 19200); }
    });
    store.load(patrimonialModel('rev-1', 15000));
    await assert.rejects(
      () => agentBridge.apply(store, signPatrimonialProposal(t0), {
        verifyAuthorization: auth.verifyAuthorization,
        isClaimActive: auth.isClaimActive,
        now: () => clock
      }),
      /human_approval_unverified/
    );
    assert.equal(writes, 0);
    auth.dispose();
  }
});

test('M18-05.6: integración real PPPBoardAuth + PPPVolumesNative + PPPVersionBridge (1 escritura vigente; 0 cercado/expirado/sin parent)', async () => {
  const t0 = Date.parse('2026-12-19T17:30:00.000Z');
  const expIso = new Date(t0 + 30000).toISOString();
  const cap = { schema: 2, read: true, write: true, max_volumes: 16, fields: nativeVolumes.fields, allocation_modes: ['preserve', 'built_area'], shared_resources: [] };
  const list = [
    { id: 'epdf30sep', nombre: 'Torre Ruiseñor Base', frozen: true, read_only: true, inputs: { inTerreno: 2500 } },
    { id: 'epdf30sep-sim-1', nombre: 'Variante hija simulación', inputs: { inTerreno: 2500 } }
  ];

  async function runVerticalScenario({ mode }) {
    patrimonial.clearWriteClaimFence();
    let clock = t0;
    let writes = 0;
    let receiptWaiter = null;
    const original = makeNativeVolumeCollection('Torre A', 6);
    const canonical = { epdf30sep: structuredClone(original), 'epdf30sep-sim-1': structuredClone(original) };
    const view = { caseId: 'ptm-ruisenor', scenarios: structuredClone(list), active: 'epdf30sep-sim-1' };

    const env = createFakeWindow({
      href: 'https://yodesarrollomx.github.io/potenciales-yod/mixto.html?open=ptm-ruisenor&agent=1',
      standalone: mode === 'standalone',
      onParentPost(msg, _origin, dispatch) {
        if (msg.type === 'yod:ppp:state' && msg.receipt && receiptWaiter) {
          const w = receiptWaiter;
          receiptWaiter = null;
          w(msg.receipt);
          return;
        }
        if (msg.type !== 'yod:ppp:verify-approval') return;
        const reply = makeValidClaimReply(msg.request, expIso);
        queueMicrotask(() => {
          if (mode === 'expired') clock = t0 + 30000;
          dispatch('message', {
            origin: env.win.location.origin,
            source: env.parent,
            data: { type: 'yod:ppp:verify-approval-result', version: 1, rpc_id: msg.rpc_id, result: reply }
          });
          if (mode === 'fenced') {
            dispatch('message', {
              origin: env.win.location.origin,
              source: env.parent,
              data: { type: 'yod:ppp:fence-claim', version: 1, claim_id: reply.claim_id, execution_id: reply.execution_id }
            });
          }
        });
      }
    });

    const auth = boardAuth.installDefaultBoardAuth(env.win, { now: () => clock, timeoutMs: 500 });
    let bridge;
    const rawApply = nativeVolumes.createAuthorizedNativeVolumeWriter(async req => {
      writes++;
      const full = {
        ...req.volumes,
        volumes: req.volumes.volumes.map(row => ({ id: row.id, values: { ...original.volumes[0].values, ...row.values, units: 36 } }))
      };
      canonical[req.context.scenario_id] = full;
      bridge.remember({ caseId: 'ptm-ruisenor', revision: 'rev-v2', scenarios: list, active: 'epdf30sep-sim-1', native: true, volumesByScenario: canonical, volumeCapability: cap });
      return { ok: true, request_id: req.request_id, case_id: 'ptm-ruisenor', scenario_id: req.context.scenario_id, base_revision: 'rev-v1', revision: 'rev-v2', native_collection: full, calculated: true };
    }, { now: () => clock, isClaimActive: env.win.YODClaimFenceCheck });

    // En modo 'fenced', deja correr microtask para que fence-claim del padre llegue antes de escribir
    const wrappedVerify = mode === 'fenced'
      ? async req => { const res = await env.win.YODBoardVerify(req); await new Promise(r => setImmediate(r)); return res; }
      : env.win.YODBoardVerify;

    if (mode === 'standalone') {
      // Verifica directamente que el hook de ventana falla cerrado sin parent y con 0 escrituras
      await assert.rejects(() => env.win.YODBoardVerify(makeAuthReq({ action: 'ppp_apply_native_volumes', case_id: 'torre-ruisenor', board_case_id: 'ptm-ruisenor', scenario_id: 'epdf30sep-sim-1' })), /human_approval_unverified/);
      assert.equal(writes, 0);
      auth.dispose();
      return { writes, receipt: { ok: false, error: 'human_approval_unverified' } };
    }

    bridge = versionBridge.create({
      modelType: 'vertical',
      read: () => view,
      win: env.win,
      volumeContract: nativeVolumes,
      applyVolumes: rawApply,
      verifyAuthorization: wrappedVerify,
      now: () => clock
    });
    bridge.remember({ caseId: 'ptm-ruisenor', revision: 'rev-v1', scenarios: list, active: 'epdf30sep-sim-1', native: true, volumesByScenario: canonical, volumeCapability: cap });

    const sendFromParent = data => env.dispatch('message', {
      source: env.parent,
      origin: env.win.location.origin,
      data: { version: 1, case_id: 'ptm-ruisenor', board_case_id: 'ptm-ruisenor', nonce: 'n-m18-05', ...data }
    });
    sendFromParent({ type: 'yod:ppp:hello', agent_case_id: 'torre-ruisenor', scenario_id: 'epdf30sep-sim-1' });
    const prop = makeNativeVolumeProposal(t0, original);
    const receipt = await new Promise((resolve, reject) => {
      const timer = setTimeout(() => { receiptWaiter = null; reject(Error('receipt_timeout')); }, 2000);
      receiptWaiter = r => { clearTimeout(timer); resolve(r); };
      sendFromParent({ type: 'yod:ppp:apply', proposal: prop });
    });
    bridge.dispose();
    auth.dispose();
    return { writes, receipt, canonical };
  }

  const okRes = await runVerticalScenario({ mode: 'valid' });
  assert.equal(okRes.writes, 1);
  assert.equal(okRes.receipt.ok, true);
  assert.equal(okRes.canonical['epdf30sep-sim-1'].volumes[0].values.residential_levels, 9);
  assert.equal(okRes.canonical.epdf30sep.volumes[0].values.residential_levels, 6, 'el escenario base congelado epdf30sep permanece intacto');

  const fencedRes = await runVerticalScenario({ mode: 'fenced' });
  assert.equal(fencedRes.writes, 0);
  assert.equal(fencedRes.receipt.ok, false);
  assert.equal(fencedRes.receipt.error, 'write_claim_fenced');

  const expRes = await runVerticalScenario({ mode: 'expired' });
  assert.equal(expRes.writes, 0);
  assert.equal(expRes.receipt.ok, false);
  assert.equal(expRes.receipt.error, 'write_claim_expired');

  const standaloneRes = await runVerticalScenario({ mode: 'standalone' });
  assert.equal(standaloneRes.writes, 0);
  assert.equal(standaloneRes.receipt.ok, false);
});

test('M18-05.7: escenarios congelados (frozen / read_only / archived, p.ej. epdf30sep) bloquean escrituras con error tipado en cliente, puente, mixto.html y GAS server/PPPVolumes.gs sin sobreescribir base', async () => {
  const t0 = Date.parse('2026-12-19T17:40:00.000Z');
  const cap = { schema: 2, read: true, write: true, max_volumes: 16, fields: nativeVolumes.fields, allocation_modes: ['preserve', 'built_area'], shared_resources: [] };
  const baseCol = makeNativeVolumeCollection('Torre Base', 6);

  // 1. PPPVolumesNative.request y createAuthorizedNativeVolumeWriter
  for (const flag of [{ frozen: true }, { read_only: true }, { archived: true }, { estado: 'CONGELADO' }, { frozen_scenarios: ['epdf30sep'] }]) {
    const frozenCtx = { verified: true, ready: true, model_type: 'vertical', case_id: 'ptm-ruisenor', scenario_id: 'epdf30sep', revision: 'rev-v1', native_collection: baseCol, native_capability: cap, ...flag };
    assert.throws(() => nativeVolumes.request(frozenCtx, nativeVolumes.project(baseCol), 'req-frozen-1'), /escenario_congelado/);
    // readOnly reconcile sigue permitido
    const recon = nativeVolumes.request(frozenCtx, nativeVolumes.project(baseCol), 'req-frozen-1', { readOnly: true });
    assert.equal(recon.escenario_id, 'epdf30sep');

    let calls = 0;
    const writer = nativeVolumes.createAuthorizedNativeVolumeWriter(async () => { calls++; return { ok: true }; }, { isClaimActive: () => true });
    await assert.rejects(() => writer({ context: frozenCtx, volumes: nativeVolumes.project(baseCol), request_id: 'req-frozen-1', reconcile: false }), /escenario_congelado/);
    assert.equal(calls, 0);
  }

  // 2. PPPVersionBridge bloquea escritura sobre epdf30sep congelado con 0 escrituras y 0 llamadas a verifyAuthorization
  {
    let verifyCalls = 0;
    let writes = 0;
    let receiptWaiter = null;
    const scenarios = [
      { id: 'epdf30sep', nombre: 'Torre Ruiseñor Base', frozen: true, inputs: { inTerreno: 2500 } },
      { id: 'epdf30sep-sim-1', nombre: 'Variante hija', inputs: { inTerreno: 2500 } }
    ];
    const view = { caseId: 'ptm-ruisenor', scenarios: structuredClone(scenarios), active: 'epdf30sep' };
    const env = createFakeWindow({
      href: 'https://yodesarrollomx.github.io/potenciales-yod/mixto.html?open=ptm-ruisenor&agent=1',
      onParentPost(msg) {
        if (msg.type === 'yod:ppp:state' && msg.receipt && receiptWaiter) {
          const w = receiptWaiter; receiptWaiter = null; w(msg.receipt);
        }
      }
    });
    const bridge = versionBridge.create({
      modelType: 'vertical',
      read: () => view,
      win: env.win,
      volumeContract: nativeVolumes,
      verifyAuthorization: async () => { verifyCalls++; throw Error('should_not_verify_frozen'); },
      isClaimActive: () => true,
      applyVolumes: async () => { writes++; return { ok: true }; },
      now: () => t0
    });
    bridge.remember({
      caseId: 'ptm-ruisenor', revision: 'rev-v1', scenarios, active: 'epdf30sep', native: true,
      volumesByScenario: { epdf30sep: baseCol, 'epdf30sep-sim-1': structuredClone(baseCol) },
      volumeCapability: cap
    });
    const send = data => env.dispatch('message', {
      source: env.parent, origin: env.win.location.origin,
      data: { version: 1, case_id: 'ptm-ruisenor', board_case_id: 'ptm-ruisenor', nonce: 'n-frozen', ...data }
    });
    send({ type: 'yod:ppp:hello', agent_case_id: 'torre-ruisenor', scenario_id: 'epdf30sep' });
    assert.equal(bridge.snapshot().capabilities.volumes.write, false, 'snapshot debe exponer write:false en escenario congelado');

    const frozenProp = makeNativeVolumeProposal(t0, baseCol, { scenario_id: 'epdf30sep' });
    const rec = await new Promise((resolve, reject) => {
      const timer = setTimeout(() => { receiptWaiter = null; reject(Error('receipt_timeout')); }, 2000);
      receiptWaiter = r => { clearTimeout(timer); resolve(r); };
      send({ type: 'yod:ppp:apply', proposal: frozenProp });
    });
    assert.equal(rec.ok, false);
    assert.equal(rec.error, 'escenario_congelado');
    assert.equal(verifyCalls, 0);
    assert.equal(writes, 0);
    bridge.dispose();
  }

  // 3. mixto.html volumeContext() + saveNativeVolumes() bloquean escenario congelado con 0 POSTs
  {
    const html = fs.readFileSync(path.join(ROOT, 'mixto.html'), 'utf8');
    const code = html.slice(html.indexOf('  function volumeContext(){'), html.indexOf('  function sheetStatus(', html.indexOf('  async function saveNativeVolumes(')));
    const mixtoModel = {
      ok: true, caso_id: 'ptm-ruisenor', revision: 'rev-v1', activo: 'epdf30sep',
      escenarios: [{ id: 'epdf30sep', nombre: 'Base congelada', frozen: true, read_only: true, inputs: { inTerreno: 2500 } }],
      estados: { epdf30sep: { p: {}, flows: [] } },
      capabilities: { volumes: cap },
      volumes_by_scenario: { epdf30sep: baseCol }
    };
    let posts = 0;
    const sandbox = {
      Date, setTimeout, clearTimeout,
      window: { PPPVolumesNative: nativeVolumes, PPPCaseLoader: caseLoader, YODClaimFenceCheck: () => true },
      volumeOperation: null, stageOperation: null, stageEditor: null,
      volumeEditor: { setContext() {}, suspend() {}, revoke() {} },
      sheetModel: mixtoModel, sheetBusy: false, sheetNeedsRefresh: false, sheetPending: null, sheetFailure: false,
      volumeIdentity: { case_id: 'ptm-ruisenor', project_name: 'Torre Ruiseñor', credential: 'k' },
      caso: { caso_id: 'ptm-ruisenor' }, escActivo: 'epdf30sep', clave: 'k', modoLocal: false, caseSelection: null,
      escGet: id => mixtoModel.escenarios.find(e => e.id === id),
      sheetStatus() {}, apiPost: async () => { posts++; return mixtoModel; }, apiGet: async () => mixtoModel,
      acceptSheetModel: () => true, versionBridge: { publish() {} }
    };
    vm.createContext(sandbox);
    vm.runInContext(code, sandbox);
    const vctx = sandbox.volumeContext();
    assert.equal(vctx.frozen, true);
    assert.equal(vctx.native_capability.write, false);
    const res = await sandbox.saveNativeVolumes({ context: vctx, volumes: nativeVolumes.project(baseCol), request_id: 'human-frozen-req' });
    assert.equal(res.ok, false);
    assert.equal(res.error, 'escenario_congelado');
    assert.equal(posts, 0);
  }

  // 4. server/PPPVolumes.gs bloquea write/install en epdf30sep congelado con 0 escrituras en Sheets y permite simular variante hija
  {
    const gasCtx = vm.createContext({ console });
    vm.runInContext(fs.readFileSync(path.join(ROOT, 'server/PPPVolumes.gs'), 'utf8'), gasCtx, { filename: 'PPPVolumes.gs' });
    const sheets = new Map();
    const makeSheet = name => {
      const data = [];
      return {
        name, data, writes: 0, getLastRow: () => data.length, getSheetId: () => name.length,
        appendRow(row) { data.push(JSON.parse(JSON.stringify(row))); this.writes++; },
        getRange(r, c, h = 1, w = 1) {
          return {
            getValues: () => Array.from({ length: h }, (_, i) => Array.from({ length: w }, (_, j) => data[r - 1 + i]?.[c - 1 + j] ?? '')),
            setValues: vals => { vals.forEach((row, i) => { data[r - 1 + i] ||= []; row.forEach((v, j) => { data[r - 1 + i][c - 1 + j] = v; }); }); this.writes++; }
          };
        }
      };
    };
    const ss = { getSheetByName: n => sheets.get(n), insertSheet: n => { const s = makeSheet(n); sheets.set(n, s); return s; } };
    const makeGasCol = levels => ({
      schema: 2, count: 1, shared_allocation_mode: 'preserve',
      volumes: [{ id: 'body-1', values: Object.fromEntries(gasCtx.PPPVolumes.fields().map(f => [f.id, f.type === 'text' ? 'Torre A' : f.id === 'residential_levels' ? levels : f.derived ? 12 : 4])) }]
    });
    const native = { epdf30sep: makeGasCol(6), 'epdf30sep-sim-1': makeGasCol(6) };
    let rev = 'r1', driverWrites = 0;
    const svc = gasCtx.PPPVolumes.createService({
      authorize: () => ({
        ss, actor: 'direccion@aurumarquitectos.com', caso_id: 'ptm-ruisenor', type: 'VERTICAL',
        scenarios: ['epdf30sep', 'epdf30sep-sim-1'], frozen_scenarios: ['epdf30sep'],
        can_write: true, can_install: true
      }),
      revision: () => rev,
      readModel: c => ({ ok: true, caso_id: 'ptm-ruisenor', revision: rev, activo: c.scenario_id }),
      readCollection: (_c, sc) => JSON.parse(JSON.stringify(native[sc])),
      sharedResources: () => [],
      writeDrivers: (c, desired, commit) => {
        driverWrites++;
        native[c.scenario_id] = { schema: 2, count: desired.count, shared_allocation_mode: desired.shared_allocation_mode, volumes: desired.volumes.map((r, i) => ({ id: r.id, values: { ...native[c.scenario_id].volumes[i].values, ...r.values } })) };
        rev = 'r2';
        sheets.get('Volumenes_Operaciones').data[commit.ledger_row - 1][6] = 'applied';
      },
      validateWrite: () => true,
      validateCalculation: () => true,
      withLock: fn => fn(),
      hash: text => createHash('sha256').update(text).digest('hex'),
      audit: () => {},
      protectLedger: () => {},
      flush: () => {},
      now: () => '2026-12-19T17:40:00.000Z'
    });

    // Lectura sobre epdf30sep funciona y expone capabilities.volumes.write === false
    const readFrozen = svc.read({ caso_id: 'ptm-ruisenor', escenario_id: 'epdf30sep', request_id: 'read-1' });
    assert.equal(readFrozen.ok, true);
    assert.equal(readFrozen.capabilities.volumes.read, true);
    assert.equal(readFrozen.capabilities.volumes.write, false);

    // Escritura sobre epdf30sep bloqueada con escenario_congelado y 0 escrituras en Sheets ni ledger
    const desiredFrozen = JSON.parse(JSON.stringify(gasCtx.PPPVolumes.project(native.epdf30sep)));
    desiredFrozen.volumes[0].values.residential_levels = 15;
    const writeFrozen = svc.write({ tipo_desarrollo: 'VERTICAL', caso_id: 'ptm-ruisenor', escenario_id: 'epdf30sep', request_id: 'write-frozen-1', revision_esperada: 'r1', volumes: desiredFrozen });
    assert.equal(writeFrozen.ok, false);
    assert.equal(writeFrozen.error, 'escenario_congelado');
    assert.equal(driverWrites, 0);
    assert.equal(sheets.size, 0, 'no debe crear ni escribir hojas de bitácora en escenario congelado');
    assert.equal(native.epdf30sep.volumes[0].values.residential_levels, 6);

    // Install sobre epdf30sep bloqueado también con escenario_congelado
    const installFrozen = svc.install({ caso_id: 'ptm-ruisenor', escenario_id: 'epdf30sep', revision_esperada: 'r1' }, { schema: 2 });
    assert.equal(installFrozen.ok, false);
    assert.equal(installFrozen.error, 'escenario_congelado');

    // Simulación en variante hija epdf30sep-sim-1 escribe SOLO en la variante hija sin alterar epdf30sep
    const readChild = svc.read({ caso_id: 'ptm-ruisenor', escenario_id: 'epdf30sep-sim-1', request_id: 'read-2' });
    assert.equal(readChild.capabilities.volumes.write, true);
    const desiredChild = JSON.parse(JSON.stringify(gasCtx.PPPVolumes.project(native['epdf30sep-sim-1'])));
    desiredChild.volumes[0].values.residential_levels = 11;
    const writeChild = svc.write({ tipo_desarrollo: 'VERTICAL', caso_id: 'ptm-ruisenor', escenario_id: 'epdf30sep-sim-1', request_id: 'write-child-1', revision_esperada: 'r1', volumes: desiredChild });
    assert.equal(writeChild.ok, true);
    assert.equal(driverWrites, 1);
    assert.equal(native['epdf30sep-sim-1'].volumes[0].values.residential_levels, 11);
    assert.equal(native.epdf30sep.volumes[0].values.residential_levels, 6, 'epdf30sep base intacto tras escritura en variante hija');
  }
});

test('M18-05.8: <script src="ppp-board-auth.js"> presente y cargado antes de los puentes/nativos en patrimonial.html y mixto.html', () => {
  const patHtml = fs.readFileSync(path.join(ROOT, 'patrimonial.html'), 'utf8');
  const mixHtml = fs.readFileSync(path.join(ROOT, 'mixto.html'), 'utf8');

  const authTagRe = /<script src="ppp-board-auth\.js(?:\?v=[^"]+)?"><\/script>/;
  const patMatch = authTagRe.exec(patHtml);
  const mixMatch = authTagRe.exec(mixHtml);
  assert.ok(patMatch, 'patrimonial.html debe incluir <script src="ppp-board-auth.js...">');
  assert.ok(mixMatch, 'mixto.html debe incluir <script src="ppp-board-auth.js...">');

  const patAuthIdx = patMatch.index;
  assert.ok(patAuthIdx < patHtml.indexOf('ppp-agent-bridge.js'), 'patrimonial.html: ppp-board-auth.js antes de ppp-agent-bridge.js');
  assert.ok(patAuthIdx < patHtml.indexOf('ppp-patrimonial-native.js'), 'patrimonial.html: ppp-board-auth.js antes de ppp-patrimonial-native.js');

  const mixAuthIdx = mixMatch.index;
  assert.ok(mixAuthIdx < mixHtml.indexOf('ppp-volumes-native.js'), 'mixto.html: ppp-board-auth.js antes de ppp-volumes-native.js');
  assert.ok(mixAuthIdx < mixHtml.indexOf('ppp-version-bridge.js'), 'mixto.html: ppp-board-auth.js antes de ppp-version-bridge.js');
});

test('M18-05.9 (R09-03): ppp-version-bridge.js conserva metadatos de congelamiento y variante hija en snapshot()', () => {
  const { create } = require('../ppp-version-bridge.js');
  const nativeVolumes = require('../ppp-volumes-native.js');
  const cap = { schema: 2, read: true, write: true, max_volumes: 16, fields: nativeVolumes.fields, allocation_modes: ['preserve', 'built_area'], shared_resources: [] };
  const sampleVol = { schema: 2, count: 1, shared_allocation_mode: 'preserve', volumes: [{ id: 'torre-a', values: Object.fromEntries(nativeVolumes.fields.map(f => [f.id, f.id === 'name' ? 'Torre A' : null])) }] };
  const scenarios = [
    { id: 'epdf30sep', nombre: 'EPDF 30 Sep (Oficial)', base: true, frozen: true, read_only: true, archived: false, variant_kind: 'base', inputs: { inPrecioM2: 48500 } },
    { id: 'epdf30sep-sim-1', nombre: 'Simulación 1', base: false, frozen: false, read_only: false, archived: false, parent_scenario_id: 'epdf30sep', variant_kind: 'simulated', inputs: { inPrecioM2: 49200 } }
  ];
  const makeBridge = activeId => {
    let listener;
    const sent = [];
    const parent = { postMessage: m => sent.push(m) };
    const win = { parent, location: { href: 'https://yodesarrollomx.github.io/potenciales-yod/mixto.html?agent=1', origin: 'https://yodesarrollomx.github.io' }, document: { referrer: 'https://yodesarrollomx.github.io/yod-portal/despacho3d/index.html' }, addEventListener: (_n, f) => { listener = f; }, removeEventListener() {} };
    const view = { caseId: 'ptmrgilxy0i92x4', scenarios: structuredClone(scenarios), active: activeId };
    const bridge = create({ modelType: 'vertical', read: () => view, win, volumeContract: nativeVolumes, applyVolumes: async () => ({ ok: true }) });
    bridge.remember({
      caseId: 'ptmrgilxy0i92x4',
      revision: 'rev-ruisenor-1',
      scenarios,
      active: activeId,
      native: true,
      volumesByScenario: { epdf30sep: structuredClone(sampleVol), 'epdf30sep-sim-1': structuredClone(sampleVol) },
      volumeCapability: cap,
      frozenScenarios: ['epdf30sep']
    });
    listener({ source: parent, origin: win.location.origin, data: { type: 'yod:ppp:hello', version: 1, case_id: 'torre-ruisenor', board_case_id: 'ptmrgilxy0i92x4', nonce: 'n-r09-03', scenario_id: activeId } });
    return bridge.snapshot();
  };

  const snapFrozen = makeBridge('epdf30sep');
  assert.equal(snapFrozen.frozen, true);
  assert.equal(snapFrozen.read_only, true);
  assert.equal(snapFrozen.base, true);
  assert.equal(snapFrozen.active, true);
  assert.equal(snapFrozen.archived, false);
  assert.equal(snapFrozen.variant_kind, 'base');
  assert.equal(snapFrozen.capabilities.volumes.write, false);
  assert.equal(snapFrozen.version_context.read_only, true);
  const vFrozen = snapFrozen.version_context.versions.find(v => v.id === 'epdf30sep');
  const vChildFromFrozen = snapFrozen.version_context.versions.find(v => v.id === 'epdf30sep-sim-1');
  assert.deepEqual(vFrozen, { id: 'epdf30sep', name: 'EPDF 30 Sep (Oficial)', base: true, active: true, frozen: true, read_only: true, archived: false, variant_kind: 'base' });
  assert.deepEqual(vChildFromFrozen, { id: 'epdf30sep-sim-1', name: 'Simulación 1', base: false, active: false, frozen: false, read_only: false, archived: false, parent_scenario_id: 'epdf30sep', variant_kind: 'simulated' });

  const snapChild = makeBridge('epdf30sep-sim-1');
  assert.equal(snapChild.frozen, false);
  assert.equal(snapChild.read_only, false);
  assert.equal(snapChild.archived, false);
  assert.equal(snapChild.base, false);
  assert.equal(snapChild.active, true);
  assert.equal(snapChild.parent_scenario_id, 'epdf30sep');
  assert.equal(snapChild.variant_kind, 'simulated');
  assert.equal(snapChild.simulated, true);
  assert.equal(snapChild.capabilities.volumes.write, true);
  assert.equal(snapChild.version_context.read_only, false);
});

test('M18-05.10 (R09-R3-04): frozen, read_only y archived se conservan independientes en ppp-version-bridge.js y mixto.html bloqueando escritura en los tres', async () => {
  const { create } = require('../ppp-version-bridge.js');
  const nativeVolumes = require('../ppp-volumes-native.js');
  const cap = { schema: 2, read: true, write: true, max_volumes: 16, fields: nativeVolumes.fields, allocation_modes: ['preserve', 'built_area'], shared_resources: [] };
  const sampleVol = { schema: 2, count: 1, shared_allocation_mode: 'preserve', volumes: [{ id: 'torre-a', values: Object.fromEntries(nativeVolumes.fields.map(f => [f.id, f.id === 'name' ? 'Torre A' : null])) }] };

  const scenarios = [
    { id: 'sc-frozen', nombre: 'Base Congelada', base: true, frozen: true, read_only: false, archived: false, variant_kind: 'base', inputs: { inPrecioM2: 48000 } },
    { id: 'sc-readonly', nombre: 'Simulación Solo Lectura', base: false, frozen: false, read_only: true, archived: false, parent_scenario_id: 'sc-frozen', variant_kind: 'simulated', inputs: { inPrecioM2: 49000 } },
    { id: 'sc-archived', nombre: 'Histórico Archivado', base: false, frozen: false, read_only: false, archived: true, inputs: { inPrecioM2: 47000 } },
    { id: 'sc-list-ro', nombre: 'Solo Lectura por Lista', base: false, parent_scenario_id: 'sc-frozen', variant_kind: 'simulated', inputs: { inPrecioM2: 49500 } },
    { id: 'sc-editable', nombre: 'Variante Editable', base: false, frozen: false, read_only: false, archived: false, parent_scenario_id: 'sc-frozen', variant_kind: 'simulated', inputs: { inPrecioM2: 50000 } }
  ];

  const runFor = activeId => {
    let listener;
    const sent = [];
    let applyCalls = 0;
    const parent = { postMessage: m => sent.push(m) };
    const win = { parent, location: { href: 'https://yodesarrollomx.github.io/potenciales-yod/mixto.html?agent=1', origin: 'https://yodesarrollomx.github.io' }, document: { referrer: 'https://yodesarrollomx.github.io/yod-portal/despacho3d/index.html' }, addEventListener: (_n, f) => { listener = f; }, removeEventListener() {} };
    const view = { caseId: 'ptmrgilxy0i92x4', scenarios: structuredClone(scenarios), active: activeId };
    const bridge = create({ modelType: 'vertical', read: () => view, win, volumeContract: nativeVolumes, applyVolumes: async () => { applyCalls++; return { ok: true }; } });
    bridge.remember({
      caseId: 'ptmrgilxy0i92x4',
      revision: 'rev-r3-04',
      scenarios,
      active: activeId,
      native: true,
      volumesByScenario: Object.fromEntries(scenarios.map(s => [s.id, structuredClone(sampleVol)])),
      volumeCapability: cap,
      frozenScenarios: ['sc-frozen'],
      readOnlyScenarios: ['sc-list-ro'],
      archivedScenarios: ['sc-archived']
    });
    listener({ source: parent, origin: win.location.origin, data: { type: 'yod:ppp:hello', version: 1, case_id: 'torre-ruisenor', board_case_id: 'ptmrgilxy0i92x4', nonce: 'n-r3-04', scenario_id: activeId } });
    return { snap: bridge.snapshot(), listener, parent, win, sent, getApplyCalls: () => applyCalls };
  };

  // 1) { frozen: false, read_only: true, archived: false } preserved EXACTLY without mutating frozen -> true
  const ro = runFor('sc-readonly');
  assert.equal(ro.snap.frozen, false, 'read_only:true NO debe mutar frozen a true');
  assert.equal(ro.snap.read_only, true);
  assert.equal(ro.snap.archived, false);
  assert.equal(ro.snap.capabilities.volumes.write, false, 'read_only:true debe bloquear escritura de volúmenes');
  assert.equal(ro.snap.version_context.read_only, true);
  const vRo = ro.snap.version_context.versions.find(v => v.id === 'sc-readonly');
  assert.equal(vRo.frozen, false);
  assert.equal(vRo.read_only, true);
  assert.equal(vRo.archived, false);

  // Attempt write via yod:ppp:apply -> MUST reject with escenario_congelado and 0 applyVolumes calls
  ro.listener({
    source: ro.parent,
    origin: ro.win.location.origin,
    data: {
      type: 'yod:ppp:apply',
      version: 1,
      case_id: 'torre-ruisenor',
      nonce: 'n-r3-04',
      proposal: { kind: 'native_volumes', request_id: 'req-ro-1', case_id: 'torre-ruisenor', board_case_id: 'ptmrgilxy0i92x4', scenario_id: 'sc-readonly', revision: 'rev-r3-04', volumes: nativeVolumes.project(sampleVol) }
    }
  });
  await new Promise(r => setImmediate(r));
  assert.equal(ro.sent.at(-1).receipt.ok, false);
  assert.equal(ro.sent.at(-1).receipt.error, 'escenario_congelado');
  assert.equal(ro.getApplyCalls(), 0);

  // 2) readOnlyScenarios list keeps frozen=false, read_only=true, archived=false and blocks writes
  const listRo = runFor('sc-list-ro');
  assert.equal(listRo.snap.frozen, false);
  assert.equal(listRo.snap.read_only, true);
  assert.equal(listRo.snap.archived, false);
  assert.equal(listRo.snap.capabilities.volumes.write, false);

  // 3) archived:true keeps frozen=false, read_only=false, archived=true and blocks writes
  const arch = runFor('sc-archived');
  assert.equal(arch.snap.frozen, false, 'archived:true NO debe mutar frozen a true');
  assert.equal(arch.snap.read_only, false);
  assert.equal(arch.snap.archived, true);
  assert.equal(arch.snap.capabilities.volumes.write, false, 'archived:true debe bloquear escritura');

  // 4) frozen:true keeps frozen=true, read_only=false, archived=false and blocks writes
  const fr = runFor('sc-frozen');
  assert.equal(fr.snap.frozen, true);
  assert.equal(fr.snap.read_only, false);
  assert.equal(fr.snap.archived, false);
  assert.equal(fr.snap.capabilities.volumes.write, false);

  // 5) Editable simulated child with all 3 false remains writable
  const ed = runFor('sc-editable');
  assert.equal(ed.snap.frozen, false);
  assert.equal(ed.snap.read_only, false);
  assert.equal(ed.snap.archived, false);
  assert.equal(ed.snap.capabilities.volumes.write, true);
  assert.equal(ed.snap.version_context.read_only, false);

  // 6) Verify mixto.html separates frozenScenarios, readOnlyScenarios and archivedScenarios
  const mixHtml = fs.readFileSync(path.join(ROOT, 'mixto.html'), 'utf8');
  assert.match(mixHtml, /frozenScenarios:\s*Array\.isArray\(m\.frozen_scenarios\)/, 'mixto.html pasa frozenScenarios separado');
  assert.match(mixHtml, /readOnlyScenarios:\s*Array\.isArray\(m\.read_only_scenarios\)/, 'mixto.html pasa readOnlyScenarios separado');
  assert.match(mixHtml, /archivedScenarios:\s*Array\.isArray\(m\.archived_scenarios\)/, 'mixto.html pasa archivedScenarios separado');
});

test('M18 Ola A: puente PPP acepta el host oficial Cloudflare Pages (https://yod-portal.pages.dev) y rechaza orígenes ajenos', async () => {
  const cfOrigin = 'https://yod-portal.pages.dev';
  const expIso = new Date(Date.parse('2026-12-20T15:00:00.000Z') + 30000).toISOString();
  const clock = Date.parse('2026-12-20T15:00:00.000Z');

  // 1) ppp-board-auth: acepta https://yod-portal.pages.dev/ (strict-origin-when-cross-origin) y /despacho3d/
  for (const ref of [cfOrigin + '/', cfOrigin + '/despacho3d/index.html?v=m18']) {
    const req = makeAuthReq();
    const postedTargets = [];
    const env = createFakeWindow({
      origin: 'https://yodesarrollomx.github.io',
      referrer: ref,
      onParentPost(msg, targetOrigin, dispatch) {
        postedTargets.push(targetOrigin);
        const reply = makeValidClaimReply(msg.request, expIso);
        queueMicrotask(() => {
          dispatch('message', {
            origin: cfOrigin,
            source: env.parent,
            data: { type: 'yod:ppp:verify-approval-result', version: 1, rpc_id: msg.rpc_id, result: reply }
          });
        });
      }
    });
    assert.equal(boardAuth.isEmbeddedSafeContext(env.win), true, `Debe aceptar referrer oficial ${ref}`);
    const auth = boardAuth.createBoardAuth({ win: env.win, now: () => clock, timeoutMs: 500 });
    const claim = await auth.verifyAuthorization(req);
    assert.equal(auth.isClaimActive(claim), true);
    assert.deepEqual(postedTargets, [cfOrigin], 'postMessage debe apuntar al origen exacto de Cloudflare Pages');
    auth.dispose();
  }

  // 2) Orígenes no oficiales siguen rechazados (fail-closed)
  for (const badRef of ['https://evil.pages.dev/', 'https://evil.example/despacho3d/', 'https://yodesarrollomx.github.io/otro/']) {
    const env = createFakeWindow({ origin: 'https://yodesarrollomx.github.io', referrer: badRef });
    assert.equal(boardAuth.isEmbeddedSafeContext(env.win), false, `Debe rechazar referrer no autorizado ${badRef}`);
  }

  // 3) ppp-agent-bridge y ppp-version-bridge también aceptan https://yod-portal.pages.dev/ y responden a cfOrigin
  const agentBridge = require(path.join(ROOT, 'ppp-agent-bridge.js'));
  const sentAgent = [];
  let agentListener = null;
  const fakeParent = { postMessage(msg, target) { sentAgent.push({ msg, target }); } };
  const fakeWin = {
    parent: fakeParent,
    location: { origin: 'https://yodesarrollomx.github.io', href: 'https://yodesarrollomx.github.io/potenciales-yod/patrimonial.html?agent=1' },
    document: { referrer: cfOrigin + '/' },
    addEventListener(t, fn) { if (t === 'message') agentListener = fn; },
    removeEventListener() {}
  };
  const fakeStore = {
    id: 'caso-cf',
    verified: true,
    busy: false,
    error: '',
    dirty: () => false,
    active: () => ({ id: 'base', nombre: 'Base', inputs: { inTerreno: 1000 } }),
    model: { revision: 'r1', activo: 'base', campos: [], estados: { base: { noi: 1000 } } },
    readyReceipts: () => []
  };
  const mounted = agentBridge.mount(fakeStore, { win: fakeWin });
  assert.equal(typeof agentListener, 'function');
  await agentListener({ origin: cfOrigin, source: fakeParent, data: { type: 'yod:ppp:hello', version: 1, case_id: 'caso-cf', nonce: 'n-cf-1' } });
  assert.ok(sentAgent.length >= 1 && sentAgent[0].target === cfOrigin, 'ppp-agent-bridge debe responder con targetOrigin exacto');
  mounted.dispose();

  // 4) ppp-version-bridge (mixto.html / Torre Ruiseñor) también acepta https://yod-portal.pages.dev/ y responde a cfOrigin
  const versionBridge = require(path.join(ROOT, 'ppp-version-bridge.js'));
  const sentVer = [];
  let verListener = null;
  const verParent = { postMessage(msg, target) { sentVer.push({ msg, target }); } };
  const verWin = {
    parent: verParent,
    location: { origin: 'https://yodesarrollomx.github.io', href: 'https://yodesarrollomx.github.io/potenciales-yod/mixto.html?agent=1' },
    document: { referrer: cfOrigin + '/' },
    addEventListener(t, fn) { if (t === 'message') verListener = fn; },
    removeEventListener() {}
  };
  const vb = versionBridge.create({
    win: verWin,
    modelType: 'vertical',
    read: () => ({ caseId: 'caso-cf-v', active: 'base', busy: false, error: '', pending: false, scenarios: [{ id: 'base', nombre: 'Base', inputs: {} }] })
  });
  vb.remember({ caseId: 'caso-cf-v', revision: 'rv1', active: 'base', scenarios: [{ id: 'base', nombre: 'Base', inputs: {} }], native: true });
  verListener({ origin: cfOrigin, source: verParent, data: { type: 'yod:ppp:hello', version: 1, case_id: 'caso-cf-v', board_case_id: 'caso-cf-v', nonce: 'n-cf-v1' } });
  assert.ok(sentVer.length >= 1 && sentVer[0].target === cfOrigin, 'ppp-version-bridge debe responder con targetOrigin exacto');
  vb.dispose();
});

'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const {createHash, randomUUID} = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const {Store, assertWriteClaimActive, createAuthorizedPatrimonialWriter, fenceWriteClaim, isWriteClaimFenced, clearWriteClaimFence} = require('../ppp-patrimonial-native.js');
const agentBridge = require('../ppp-agent-bridge.js');
const versionBridge = require('../ppp-version-bridge.js');
const nativeVolumes = require('../ppp-volumes-native.js');
const caseLoader = require('../ppp-case-loader.js');

function patrimonialModel(revision = 'rev-1', renta = 15000) {
  return {
    ok: true,
    modelo_tipo: 'patrimonial',
    modelo_revision: 'patrimonial-sheet-v1',
    caso_id: 'ptm-gaston-01',
    revision,
    activo: 'esc-base',
    campos: [
      {id: 'inRenta', min: 0, max: 100000, editable: true, nullable: true, kind: 'number'},
      {id: 'inArea', min: 0, max: 10000, editable: false, nullable: false, kind: 'number'}
    ],
    escenarios: [{id: 'esc-base', nombre: 'Base', activo: true, esBase: true, inputs: {inRenta: renta, inArea: 500}}],
    estados: {'esc-base': {p: {horizonte: 5}, modeloValido: false, geometriaEstado: 'PENDIENTE', rows: [], unidades: []}}
  };
}

function makePatrimonialStore(initialRev = 'rev-1') {
  let current = patrimonialModel(initialRev, 15000);
  const writes = [];
  const store = new Store({
    id: 'ptm-gaston-01',
    isClaimActive: () => true,
    get: async () => structuredClone(current),
    post: async payload => {
      writes.push(structuredClone(payload));
      current = patrimonialModel('rev-after-' + writes.length, payload.inputs.inRenta);
      return structuredClone(current);
    }
  });
  store.load(structuredClone(current));
  return {store, writes, setModel: m => { current = m; store.load(structuredClone(m)); }};
}

function signPatrimonialProposal(overrides = {}, now = Date.now()) {
  const base = {
    request_id: 'board-' + 'a'.repeat(48),
    agent_case_id: 'gaston-madrid',
    case_id: 'ptm-gaston-01',
    board_case_id: 'ptm-gaston-01',
    scenario_id: 'esc-base',
    revision: 'rev-1',
    base_version: 'rev-1',
    motivo: 'Ajuste verificado por Dirección',
    cambios: [{campo: 'inRenta', antes: 15000, valor: 19200}],
    user_confirmed: true,
    ...overrides
  };
  const payload_hash = createHash('sha256').update(agentBridge.canonicalJson(agentBridge.proposalCanonicalPayload(base)), 'utf8').digest('hex');
  base.payload_hash = payload_hash;
  base.human_approval = {
    version: 2,
    receipt_id: 'hclick-' + randomUUID(),
    case_id: base.agent_case_id || base.case_id,
    board_case_id: base.board_case_id,
    scenario_id: base.scenario_id,
    proposal_id: base.request_id,
    action: 'ppp_apply_adjustment',
    base_version: base.base_version || base.revision,
    payload_hash,
    channel: 'webauthn_l2',
    credential_id: 'cred-dir-es256-01',
    challenge_id: 'hchal-' + randomUUID(),
    sign_count: 1,
    issued_at: new Date(now - 1000).toISOString(),
    expires_at: new Date(now + 119000).toISOString(),
    consumed_at: new Date(now - 500).toISOString(),
    nonce: 'a'.repeat(32),
    signature: 'b'.repeat(64)
  };
  return base;
}

test('R2-02 Patrimonial (ppp-agent-bridge): rechaza sin human_approval, canal falso, falta de verificador o rechazo del servidor', async () => {
  const {store, writes} = makePatrimonialStore();
  const validProp = signPatrimonialProposal();
  const verifyOk = async req => ({ok: true, authorized: true, write_claimed: true, claim_state: 'reserved', claim_expires_at: new Date(Date.now() + 30000).toISOString(), claim_id: 'wclaim-' + req.execution_id, ...req});

  // 1. Missing human_approval -> REJECTED, 0 writes.
  const noApproval = {...validProp};
  delete noApproval.human_approval;
  await assert.rejects(() => agentBridge.apply(store, noApproval, {verifyAuthorization: verifyOk}), /human_presence_proof_required/);
  assert.equal(writes.length, 0);

  // 2. Legacy fake channel='human_ui_click' -> REJECTED, 0 writes.
  const fakeChannel = structuredClone(validProp);
  fakeChannel.human_approval.version = 1;
  fakeChannel.human_approval.channel = 'human_ui_click';
  await assert.rejects(() => agentBridge.apply(store, fakeChannel, {verifyAuthorization: verifyOk}), /human_presence_proof_required/);
  assert.equal(writes.length, 0);

  // 3. Missing verifyAuthorization callback -> FAIL-CLOSED (human_approval_unverified), 0 writes!
  await assert.rejects(() => agentBridge.apply(store, validProp), /human_approval_unverified/);
  assert.equal(writes.length, 0);

  // 4. Server rejects authorization ({ok:false, authorized:false, error:'human_receipt_revoked'}) -> REJECTED, 0 writes!
  await assert.rejects(
    () => agentBridge.apply(store, validProp, {verifyAuthorization: async () => ({ok: false, authorized: false, error: 'human_receipt_revoked'})}),
    /human_receipt_revoked/
  );
  assert.equal(writes.length, 0);

  // 5. Server returns mismatched board_case_id or payload_hash -> REJECTED, 0 writes!
  await assert.rejects(
    () => agentBridge.apply(store, validProp, {verifyAuthorization: async req => ({ok: true, authorized: true, ...req, board_case_id: 'ptm-other'})}),
    /human_approval_unverified/
  );
  assert.equal(writes.length, 0);
});

test('R2-02 Patrimonial (observación Astra #1 + S10): reintento de trabajo pendiente EXIGE verificación de servidor y rechaza cambio de versión financiera', async () => {
  const {store, writes, setModel} = makePatrimonialStore();
  const prop = signPatrimonialProposal();
  let allowServer = true;
  let verifyCalls = 0;
  const verifyAuthorization = async req => {
    verifyCalls++;
    if (!allowServer) return {ok: false, authorized: false, error: 'human_receipt_revoked'};
    return {ok: true, authorized: true, write_claimed: true, claim_state: 'reserved', claim_expires_at: new Date(Date.now() + 30000).toISOString(), claim_id: 'wclaim-' + req.execution_id, ...req};
  };

  // Force first store.post to fail transiently so store.job remains pending!
  const realPost = store.post;
  let failOnce = true;
  store.post = async payload => {
    if (failOnce) { failOnce = false; throw Error('transient_network'); }
    return realPost(payload);
  };
  assert.equal(await agentBridge.apply(store, prop, {verifyAuthorization}), false);
  assert.equal(store.job.request_id, prop.request_id);
  assert.equal(verifyCalls, 1);
  assert.equal(writes.length, 0);

  // Retry of pending store.job WITHOUT verifyAuthorization -> FAIL-CLOSED (0 flush calls)!
  await assert.rejects(() => agentBridge.apply(store, prop), /human_approval_unverified/);
  assert.equal(writes.length, 0);

  // Retry of pending store.job when server revokes receipt -> REJECTED (0 flush calls)!
  allowServer = false;
  await assert.rejects(() => agentBridge.apply(store, prop, {verifyAuthorization}), /human_receipt_revoked/);
  assert.equal(verifyCalls, 2);
  assert.equal(writes.length, 0);

  // Retry of pending store.job when financial version drifted (S10) -> conflicto_revision (0 flush calls)!
  allowServer = true;
  const savedJob = store.job;
  setModel(patrimonialModel('rev-2-drifted', 15000));
  store.job = savedJob;
  await assert.rejects(() => agentBridge.apply(store, prop, {verifyAuthorization}), /conflicto_revision/);
  assert.equal(writes.length, 0);

  // Restore rev-1 and verify retry succeeds ONCE, then single-use blocks second write with same receipt!
  setModel(patrimonialModel('rev-1', 15000));
  store.job = savedJob;
  assert.equal(await agentBridge.apply(store, prop, {verifyAuthorization}), true);
  assert.equal(writes.length, 1);
  assert.equal(store.model.revision, 'rev-after-1');

  // Replay with SAME receipt_id (even on new proposal or same proposal) -> REJECTED (human_receipt_reused), 0 extra writes!
  setModel(patrimonialModel('rev-1', 15000));
  await assert.rejects(() => agentBridge.apply(store, prop, {verifyAuthorization}), /human_receipt_reused/);
  const otherProp = signPatrimonialProposal({request_id: 'board-' + 'd'.repeat(48)});
  otherProp.human_approval.receipt_id = prop.human_approval.receipt_id;
  await assert.rejects(() => agentBridge.apply(store, otherProp, {verifyAuthorization}), /human_receipt_reused/);
  assert.equal(writes.length, 1);
});

test('R2-02 Patrimonial S10 TOCTOU durante verifyAuthorization: cambio de revisión en medio de la verificación bloquea escritura', async () => {
  const {store, writes, setModel} = makePatrimonialStore();
  const prop = signPatrimonialProposal();
  await assert.rejects(
    () => agentBridge.apply(store, prop, {
      verifyAuthorization: async req => {
        // Financial version changes while waiting for server verification!
        setModel(patrimonialModel('rev-2-midflight', 15000));
        return {ok: true, authorized: true, write_claimed: true, claim_state: 'reserved', claim_expires_at: new Date(Date.now() + 30000).toISOString(), claim_id: 'wclaim-' + req.execution_id, ...req};
      }
    }),
    /conflicto_revision/
  );
  assert.equal(writes.length, 0);
});

test('R2-02 Volúmenes nativos (ppp-version-bridge, observaciones Astra #2 y #3): separación estricta conciliación vs escritura, verificación servidor, S10 e idempotencia', async () => {
  const list = [{id: 'esc-def', nombre: 'Defendido', inputs: {inArea: 800}}];
  const cap = {schema: 2, read: true, write: true, max_volumes: 16, fields: nativeVolumes.fields, allocation_modes: ['preserve', 'built_area'], shared_resources: []};
  const original = {schema: 2, count: 1, shared_allocation_mode: 'preserve', volumes: [{id: 'body-a', values: Object.fromEntries(nativeVolumes.fields.map(f => [f.id, f.id === 'name' ? 'Torre A' : null]))}]};

  function makeNativeEnv({verifyAuthorization = null, onApply = null} = {}) {
    let listener;
    const sent = [], writes = [], view = {caseId: 'ptm-ruisenor', scenarios: structuredClone(list), active: 'esc-def'};
    const canonical = {'esc-def': structuredClone(original)};
    let waiter = null;
    const parent = {postMessage: m => { sent.push(m); if (m.receipt && waiter) { const w = waiter; waiter = null; w(m.receipt); } }};
    const win = {
      parent,
      location: {href: 'https://yod.test/potenciales-yod/mixto.html?agent=1', origin: 'https://yod.test'},
      document: {referrer: 'https://yod.test/yod-portal/despacho3d/index.html'},
      addEventListener: (_n, f) => { listener = f; },
      removeEventListener() {}
    };
    let bridge;
    const remember = (revision = 'rev-v1') => bridge.remember({
      caseId: 'ptm-ruisenor', revision, scenarios: list, active: 'esc-def',
      native: true, volumesByScenario: canonical, volumeCapability: cap
    });
    bridge = versionBridge.create({
      modelType: 'vertical', read: () => view, win, volumeContract: nativeVolumes,
      verifyAuthorization, isClaimActive: () => true,
      applyVolumes: async req => {
        writes.push(structuredClone(req));
        if (onApply) return onApply({req, remember, canonical});
        const full = {...req.volumes, volumes: req.volumes.volumes.map(row => ({id: row.id, values: {...original.volumes[0].values, ...row.values, units: 14}}))};
        canonical['esc-def'] = full;
        remember('rev-v2');
        return {ok: true, request_id: req.request_id, case_id: 'ptm-ruisenor', scenario_id: 'esc-def', base_revision: 'rev-v1', revision: 'rev-v2', native_collection: full, calculated: true};
      }
    });
    remember();
    const send = data => listener({source: parent, origin: win.location.origin, data: {version: 1, case_id: 'ptm-ruisenor', board_case_id: 'ptm-ruisenor', nonce: 'n-1', ...data}});
    send({type: 'yod:ppp:hello', agent_case_id: 'torre-ruisenor', scenario_id: 'esc-def'});
    const buildProp = (overrides = {}) => {
      const now = Date.now();
      const base = {
        kind: 'native_volumes',
        request_id: 'board-volumes-' + 'c'.repeat(48),
        case_id: 'torre-ruisenor',
        board_case_id: 'ptm-ruisenor',
        scenario_id: 'esc-def',
        revision: 'rev-v1',
        base_revision: 'rev-v1',
        base_version: 'rev-v1',
        motivo: 'Subir niveles Torre A',
        before_volumes: structuredClone(original),
        volumes: (() => { const v = nativeVolumes.project(original); v.volumes[0].values.residential_levels = 7; return v; })(),
        user_confirmed: true,
        apply_requested_at: new Date(now - 1000).toISOString(),
        apply_expires_at: new Date(now + 119000).toISOString(),
        ...overrides
      };
      const payload_hash = createHash('sha256').update(versionBridge.canonicalJson(versionBridge.nativeProposalCanonicalPayload(base)), 'utf8').digest('hex');
      base.payload_hash = payload_hash;
      base.human_approval = {
        version: 2, receipt_id: 'hclick-' + randomUUID(), case_id: base.case_id, board_case_id: base.board_case_id,
        scenario_id: base.scenario_id, proposal_id: base.request_id, action: 'ppp_apply_native_volumes',
        base_version: base.revision, payload_hash, channel: 'webauthn_l2',
        credential_id: 'cred-dir-es256-01', challenge_id: 'hchal-' + randomUUID(), sign_count: 1,
        issued_at: new Date(now - 1000).toISOString(), expires_at: new Date(now + 119000).toISOString(),
        consumed_at: new Date(now - 500).toISOString(), nonce: 'a'.repeat(32), signature: 'b'.repeat(64)
      };
      return base;
    };
    const dispatch = data => new Promise((resolve, reject) => {
      const timer = setTimeout(() => { waiter = null; reject(new Error('receipt_timeout')); }, 2000);
      waiter = r => { clearTimeout(timer); resolve(r); };
      send(data);
    });
    return {bridge, sent, writes, remember, send, buildProp, dispatch};
  }

  // 1. Missing verifyAuthorization -> FAIL-CLOSED (human_approval_unverified), 0 writes!
  const noVer = makeNativeEnv({verifyAuthorization: null});
  const rNoVer = await noVer.dispatch({type: 'yod:ppp:apply', proposal: noVer.buildProp()});
  assert.equal(noVer.writes.length, 0);
  assert.equal(rNoVer.error, 'human_approval_unverified');

  // 2. Server denies verification -> REJECTED, 0 writes!
  const denied = makeNativeEnv({verifyAuthorization: async () => ({ok: false, authorized: false, error: 'human_receipt_revoked'})});
  const rDenied = await denied.dispatch({type: 'yod:ppp:apply', proposal: denied.buildProp()});
  assert.equal(denied.writes.length, 0);
  assert.equal(rDenied.error, 'human_receipt_revoked');

  // 3. Attempting to smuggle reconcile_only:true into yod:ppp:apply -> REJECTED (propuesta_invalida), 0 writes!
  const smuggle = makeNativeEnv({verifyAuthorization: async req => ({ok: true, authorized: true, write_claimed: true, claim_state: 'reserved', claim_expires_at: new Date(Date.now() + 30000).toISOString(), claim_id: 'wclaim-' + req.execution_id, ...req})});
  const rSmuggle = await smuggle.dispatch({type: 'yod:ppp:apply', proposal: smuggle.buildProp({reconcile_only: true})});
  assert.equal(smuggle.writes.length, 0);
  assert.equal(rSmuggle.error, 'propuesta_invalida');

  // 4. Dedicated read-only receipt reconciliation (yod:ppp:volumes-receipt) NEVER sets write_allowed:true!
  const rec = makeNativeEnv({verifyAuthorization: null});
  await rec.dispatch({type: 'yod:ppp:volumes-receipt', proposal: rec.buildProp({user_confirmed: false, reconcile_only: true})});
  assert.equal(rec.writes.length, 1);
  assert.equal(rec.writes[0].reconcile, true);
  assert.equal(rec.writes[0].write_allowed, false);

  // 5. Financial version changes mid-verify (S10 TOCTOU) -> REJECTED (conflicto_revision), 0 writes!
  const toctou = makeNativeEnv({
    verifyAuthorization: async req => {
      toctou.remember('rev-v2-concurrent');
      return {ok: true, authorized: true, write_claimed: true, claim_state: 'reserved', claim_expires_at: new Date(Date.now() + 30000).toISOString(), claim_id: 'wclaim-' + req.execution_id, ...req};
    }
  });
  const rToctou = await toctou.dispatch({type: 'yod:ppp:apply', proposal: toctou.buildProp()});
  assert.equal(toctou.writes.length, 0);
  assert.equal(rToctou.error, 'conflicto_revision');

  // 6. Verified positive flow + durable idempotency + single-use receipt enforcement!
  const okEnv = makeNativeEnv({verifyAuthorization: async req => ({ok: true, authorized: true, write_claimed: true, claim_state: 'reserved', claim_expires_at: new Date(Date.now() + 30000).toISOString(), claim_id: 'wclaim-' + req.execution_id, ...req})});
  const prop1 = okEnv.buildProp();
  const rOk = await okEnv.dispatch({type: 'yod:ppp:apply', proposal: prop1});
  assert.equal(okEnv.writes.length, 1);
  assert.equal(okEnv.writes[0].reconcile, false);
  assert.equal(okEnv.writes[0].write_allowed, true);
  assert.equal(rOk.ok, true);

  // Replay of same request_id replays cached receipt WITHOUT a second write!
  await okEnv.dispatch({type: 'yod:ppp:apply', proposal: prop1});
  assert.equal(okEnv.writes.length, 1);

  // Different request_id on the current rev-v2 attempting to reuse the SAME receipt_id -> REJECTED (human_receipt_reused), 0 extra writes!
  const currentVols = okEnv.bridge.snapshot().volumes;
  const prop2 = okEnv.buildProp({
    request_id: 'board-volumes-' + 'e'.repeat(48),
    revision: 'rev-v2', base_revision: 'rev-v2', base_version: 'rev-v2',
    before_volumes: structuredClone(currentVols)
  });
  prop2.human_approval.receipt_id = prop1.human_approval.receipt_id;
  const rReuse = await okEnv.dispatch({type: 'yod:ppp:apply', proposal: prop2});
  assert.equal(okEnv.writes.length, 1);
  assert.equal(rReuse.error, 'human_receipt_reused');
});

test('R2-04 Receptor PPP: parseCanonicalJsonStrict y canonicalJson cumplen RFC 8785', () => {
  assert.throws(() => agentBridge.parseCanonicalJsonStrict('{"a":1,"a":2}'), /duplicate_json_key/);
  assert.throws(() => agentBridge.parseCanonicalJsonStrict('{"\\u0061":1,"a":2}'), /duplicate_json_key/);
  assert.throws(() => agentBridge.parseCanonicalJsonStrict('{"s":"\\uD800"}'), /invalid_json_unicode/);
  assert.throws(() => agentBridge.parseCanonicalJsonStrict('{"n":1e500}'), /invalid_json_number/);
  assert.equal(agentBridge.canonicalJson(-0), '0');
  assert.equal(versionBridge.canonicalJson(-0), '0');
  assert.throws(() => agentBridge.canonicalJson(NaN), /invalid_json_number/);
  assert.throws(() => versionBridge.canonicalJson(Infinity), /invalid_json_number/);
});

test('R3-01 Recuperación patrimonial: Store.restore() preserva y valida autorización; flush() centraliza bloqueo en reintento manual, recibo vencido y ACK perdido; edición humana intacta', async () => {
  let clock = Date.parse('2026-12-17T18:10:00Z');
  let remoteModel = patrimonialModel('rev-1', 15000);
  const writes = [];
  let failPost = true;
  let verifyCalls = 0;
  let allowServer = true;

  const verifyAuthorization = async req => {
    verifyCalls++;
    assert.equal(req.claim_write, true);
    assert.ok(typeof req.execution_id === 'string' && req.execution_id.startsWith('exec-'));
    if (!allowServer) return {ok: false, authorized: false, error: 'human_receipt_revoked'};
    return {ok: true, authorized: true, write_claimed: true, claim_write: true, claim_state: 'reserved', claim_expires_at: new Date(clock + 30000).toISOString(), claim_id: 'wclaim-' + randomUUID(), ...req};
  };

  const makeStore = (extra = {}) => new Store({
    id: 'ptm-gaston-01',
    isClaimActive: () => true,
    get: async () => structuredClone(remoteModel),
    post: async payload => {
      if (failPost) throw Error('network_dropped');
      writes.push(structuredClone(payload));
      remoteModel = patrimonialModel('rev-after-' + writes.length, payload.inputs.inRenta);
      return structuredClone(remoteModel);
    },
    now: () => clock,
    ...extra
  });

  // 1. Trigger a pending agent job via transient post failure and capture snapshot (cache).
  const s1 = makeStore({verifyAuthorization});
  s1.load(structuredClone(remoteModel));
  const prop = signPatrimonialProposal({}, clock);
  assert.equal(await agentBridge.apply(s1, prop, {verifyAuthorization, now: () => clock}), false);
  assert.equal(writes.length, 0);
  const savedCache = structuredClone(s1.snapshot());
  assert.equal(savedCache.job.receipt_id, prop.human_approval.receipt_id);
  assert.equal(savedCache.job.payload_hash, prop.payload_hash);
  assert.equal(savedCache.job.action, 'ppp_apply_adjustment');
  assert.equal(savedCache.job.base_version, 'rev-1');
  assert.equal(savedCache.job.board_case_id, 'ptm-gaston-01');
  assert.deepEqual(savedCache.job.human_approval, prop.human_approval);

  // 2. Store.restore() rejects any agent job missing authorization fields or with tampered localStorage inputs!
  for (const mutate of [
    c => { delete c.job.human_approval; },
    c => { delete c.job.receipt_id; },
    c => { delete c.job.payload_hash; },
    c => { delete c.job.action; },
    c => { delete c.job.base_version; },
    c => { delete c.job.board_case_id; },
    c => { c.job.inputs.inRenta = 99999; }, // tampered localStorage input vs cambios/hash!
    c => { c.job.human_approval.channel = 'human_ui_click'; }
  ]) {
    const badCache = structuredClone(savedCache);
    mutate(badCache);
    assert.throws(() => makeStore().restore(badCache), /borrador_invalido/);
  }

  // 3. Reload (Store.restore) preserves authorization metadata, and manual store.flush() WITHOUT verifier fails closed (0 writes)!
  failPost = false;
  const restoredNoVerifier = makeStore(); // no verifyAuthorization!
  restoredNoVerifier.restore(structuredClone(savedCache));
  assert.equal(restoredNoVerifier.job.receipt_id, prop.human_approval.receipt_id);
  assert.equal(restoredNoVerifier.job.payload_hash, prop.payload_hash);
  assert.equal(await restoredNoVerifier.flush(), false); // not verified yet
  assert.equal(await restoredNoVerifier.refresh(), true);
  assert.equal(await restoredNoVerifier.flush(), false);
  assert.equal(restoredNoVerifier.error, 'human_approval_unverified');
  assert.equal(writes.length, 0);

  // 4. Reload + receipt expired (> 120s) -> manual store.flush() refuses with human_receipt_expired, 0 server verify calls, 0 writes!
  const beforeVerifyCalls = verifyCalls;
  const restoredExpired = makeStore({verifyAuthorization});
  restoredExpired.restore(structuredClone(savedCache));
  assert.equal(await restoredExpired.refresh(), true);
  clock += 120001;
  assert.equal(await restoredExpired.flush(), false);
  assert.equal(restoredExpired.error, 'human_receipt_expired');
  assert.equal(verifyCalls, beforeVerifyCalls);
  assert.equal(writes.length, 0);

  // 5. Reload + lost ACK (Sheet already advanced to rev-2) -> refresh sets conflicto_revision, retryable=false, flush=false (even if replayReady forced), 0 writes!
  clock = Date.parse('2026-12-17T18:10:05Z');
  remoteModel = patrimonialModel('rev-2-lost-ack', 19200);
  const restoredLostAck = makeStore({verifyAuthorization});
  restoredLostAck.restore(structuredClone(savedCache));
  assert.equal(await restoredLostAck.refresh(), false);
  assert.equal(restoredLostAck.error, 'conflicto_revision');
  assert.equal(restoredLostAck.retryable(), false);
  assert.equal(await restoredLostAck.flush(), false);
  restoredLostAck.replayReady = true;
  assert.equal(await restoredLostAck.flush(), false);
  assert.equal(writes.length, 0);

  // 6. Reload + in-memory tampered job.inputs -> flush catches payload_hash_mismatch, 0 writes!
  remoteModel = patrimonialModel('rev-1', 15000);
  const restoredTampered = makeStore({verifyAuthorization});
  restoredTampered.restore(structuredClone(savedCache));
  assert.equal(await restoredTampered.refresh(), true);
  restoredTampered.job.inputs.inRenta = 88888;
  assert.equal(await restoredTampered.flush(), false);
  assert.equal(restoredTampered.error, 'payload_hash_mismatch');
  assert.equal(writes.length, 0);

  // 7. Reload + valid unexpired receipt + server revokes -> 0 writes!
  allowServer = false;
  const restoredRevoked = makeStore({verifyAuthorization});
  restoredRevoked.restore(structuredClone(savedCache));
  assert.equal(await restoredRevoked.refresh(), true);
  assert.equal(await restoredRevoked.flush(), false);
  assert.equal(restoredRevoked.error, 'human_receipt_revoked');
  assert.equal(writes.length, 0);

  // 8. Reload + valid unexpired receipt + server approves -> manual store.flush() succeeds ONCE!
  allowServer = true;
  const restoredOk = makeStore({verifyAuthorization});
  restoredOk.restore(structuredClone(savedCache));
  assert.equal(await restoredOk.refresh(), true);
  assert.equal(await restoredOk.flush(), true);
  assert.equal(writes.length, 1);
  assert.equal(restoredOk.job, null);
  assert.equal(restoredOk.model.revision, 'rev-after-1');

  // 9. Direct legitimate human edit (NO verifyAuthorization, NO human_approval) remains 100% intact across save/restore/flush!
  const humanStore = makeStore(); // NO verifyAuthorization!
  humanStore.load(structuredClone(remoteModel));
  humanStore.change('inRenta', 21500);
  const humanCache = structuredClone(humanStore.snapshot());
  const humanRestored = makeStore(); // NO verifyAuthorization!
  humanRestored.restore(humanCache);
  assert.equal(await humanRestored.refresh(), true);
  assert.equal(await humanRestored.flush(), true);
  assert.equal(writes.length, 2);
  assert.equal(humanRestored.model.inputs.inRenta, 21500);
});

test('R3-02 Consumo único durable en ambos puentes PPP: 2 instancias concurrentes y reinicio producen exactamente 1 escritura', async () => {
  // Durable atomic server-side claim coordinator (mirrors POST /board/verify-approval with claim_write:true).
  const durableClaims = new Map();
  let claimQueue = Promise.resolve();
  const makeServerVerifier = () => async req => {
    assert.equal(req.claim_write, true);
    const run = async () => {
      await new Promise(r => setTimeout(r, 15));
      if (durableClaims.has(req.receipt_id) || durableClaims.has(req.proposal_id)) {
        return {ok: false, authorized: false, error: 'write_already_claimed'};
      }
      const claim = {claim_id: 'wclaim-' + randomUUID(), ...req};
      durableClaims.set(req.receipt_id, claim);
      durableClaims.set(req.proposal_id, claim);
      return {ok: true, authorized: true, write_claimed: true, claim_write: true, claim_state: 'reserved', claim_expires_at: new Date(Date.now() + 30000).toISOString(), ...claim};
    };
    const next = claimQueue.then(run, run);
    claimQueue = next.catch(() => {});
    return next;
  };

  // --- (A) Patrimonial bridge: 2 concurrent Store instances with the SAME receipt + request_id ---
  let patWrites = 0;
  const makePatStore = () => {
    const s = new Store({
      id: 'ptm-gaston-01',
      isClaimActive: () => true,
      get: async () => patrimonialModel('rev-1', 15000),
      post: async payload => {
        patWrites++;
        return patrimonialModel('rev-after-' + patWrites, payload.inputs.inRenta);
      }
    });
    s.load(patrimonialModel('rev-1', 15000));
    return s;
  };
  const patProp = signPatrimonialProposal();
  const [patRes1, patRes2] = await Promise.allSettled([
    agentBridge.apply(makePatStore(), structuredClone(patProp), {verifyAuthorization: makeServerVerifier()}),
    agentBridge.apply(makePatStore(), structuredClone(patProp), {verifyAuthorization: makeServerVerifier()})
  ]);
  assert.equal(patWrites, 1);
  assert.equal([patRes1, patRes2].filter(r => r.status === 'fulfilled' && r.value === true).length, 1);
  assert.equal([patRes1, patRes2].filter(r => r.status === 'rejected' && r.reason.message === 'write_already_claimed').length, 1);

  // Post-restart 3rd fresh Store instance retrying the SAME receipt -> 0 additional writes!
  await assert.rejects(
    () => agentBridge.apply(makePatStore(), structuredClone(patProp), {verifyAuthorization: makeServerVerifier()}),
    /write_already_claimed/
  );
  assert.equal(patWrites, 1);

  // Fail-closed if server returns write_claimed:false (unclaimed read-only check)!
  const unclaimedProp = signPatrimonialProposal({request_id: 'board-' + 'f'.repeat(48)});
  await assert.rejects(
    () => agentBridge.apply(makePatStore(), unclaimedProp, {
      verifyAuthorization: async req => ({...req, ok: true, authorized: true, write_claimed: false, claim_write: false})
    }),
    /human_approval_unverified/
  );
  assert.equal(patWrites, 1);

  // --- (B) Native volumes bridge: 2 concurrent versionBridge instances + post-restart instance ---
  const list = [{id: 'esc-def', nombre: 'Defendido', inputs: {inArea: 800}}];
  const cap = {schema: 2, read: true, write: true, max_volumes: 16, fields: nativeVolumes.fields, allocation_modes: ['preserve', 'built_area'], shared_resources: []};
  const original = {schema: 2, count: 1, shared_allocation_mode: 'preserve', volumes: [{id: 'body-a', values: Object.fromEntries(nativeVolumes.fields.map(f => [f.id, f.id === 'name' ? 'Torre A' : null]))}]};
  let nativeWrites = 0;

  const spawnNativeInstance = () => {
    let listener, waiter = null;
    const view = {caseId: 'ptm-ruisenor', scenarios: structuredClone(list), active: 'esc-def'};
    const canonical = {'esc-def': structuredClone(original)};
    const parent = {postMessage: m => { if (m.receipt && waiter) { const w = waiter; waiter = null; w(m.receipt); } }};
    const win = {
      parent,
      location: {href: 'https://yod.test/potenciales-yod/mixto.html?agent=1', origin: 'https://yod.test'},
      document: {referrer: 'https://yod.test/yod-portal/despacho3d/index.html'},
      addEventListener: (_n, f) => { listener = f; },
      removeEventListener() {}
    };
    let bridge;
    const remember = (revision = 'rev-v1') => bridge.remember({caseId: 'ptm-ruisenor', revision, scenarios: list, active: 'esc-def', native: true, volumesByScenario: canonical, volumeCapability: cap});
    bridge = versionBridge.create({
      modelType: 'vertical', read: () => view, win, volumeContract: nativeVolumes,
      verifyAuthorization: makeServerVerifier(), isClaimActive: () => true,
      applyVolumes: async req => {
        nativeWrites++;
        const full = {...req.volumes, volumes: req.volumes.volumes.map(row => ({id: row.id, values: {...original.volumes[0].values, ...row.values, units: 14}}))};
        canonical['esc-def'] = full;
        remember('rev-v2');
        return {ok: true, request_id: req.request_id, case_id: 'ptm-ruisenor', scenario_id: 'esc-def', base_revision: 'rev-v1', revision: 'rev-v2', native_collection: full, calculated: true};
      }
    });
    remember();
    const send = data => listener({source: parent, origin: win.location.origin, data: {version: 1, case_id: 'ptm-ruisenor', board_case_id: 'ptm-ruisenor', nonce: 'n-conc', ...data}});
    send({type: 'yod:ppp:hello', agent_case_id: 'torre-ruisenor', scenario_id: 'esc-def'});
    return {
      dispatch: proposal => new Promise((resolve, reject) => {
        const timer = setTimeout(() => { waiter = null; reject(new Error('receipt_timeout')); }, 3000);
        waiter = r => { clearTimeout(timer); resolve(r); };
        send({type: 'yod:ppp:apply', proposal});
      })
    };
  };

  const now = Date.now();
  const nativeProp = {
    kind: 'native_volumes', request_id: 'board-volumes-' + '9'.repeat(48),
    case_id: 'torre-ruisenor', board_case_id: 'ptm-ruisenor', scenario_id: 'esc-def',
    revision: 'rev-v1', base_revision: 'rev-v1', base_version: 'rev-v1',
    motivo: 'R3-02 concurrente nativo', before_volumes: structuredClone(original),
    volumes: (() => { const v = nativeVolumes.project(original); v.volumes[0].values.residential_levels = 9; return v; })(),
    user_confirmed: true, apply_requested_at: new Date(now - 1000).toISOString(), apply_expires_at: new Date(now + 119000).toISOString()
  };
  nativeProp.payload_hash = createHash('sha256').update(versionBridge.canonicalJson(versionBridge.nativeProposalCanonicalPayload(nativeProp)), 'utf8').digest('hex');
  nativeProp.human_approval = {
    version: 2, receipt_id: 'hclick-' + randomUUID(), case_id: nativeProp.case_id, board_case_id: nativeProp.board_case_id,
    scenario_id: nativeProp.scenario_id, proposal_id: nativeProp.request_id, action: 'ppp_apply_native_volumes',
    base_version: 'rev-v1', payload_hash: nativeProp.payload_hash, channel: 'webauthn_l2',
    credential_id: 'cred-dir-es256-01', challenge_id: 'hchal-' + randomUUID(), sign_count: 1,
    issued_at: new Date(now - 1000).toISOString(), expires_at: new Date(now + 119000).toISOString(),
    consumed_at: new Date(now - 500).toISOString(), nonce: 'a'.repeat(32), signature: 'b'.repeat(64)
  };

  const [natR1, natR2] = await Promise.all([
    spawnNativeInstance().dispatch(structuredClone(nativeProp)),
    spawnNativeInstance().dispatch(structuredClone(nativeProp))
  ]);
  assert.equal(nativeWrites, 1);
  assert.equal([natR1, natR2].filter(r => r.ok === true).length, 1);
  assert.equal([natR1, natR2].filter(r => r.ok === false && r.error === 'write_already_claimed').length, 1);

  // Post-restart 3rd native bridge instance retrying the same receipt -> 0 additional writes!
  const natR3 = await spawnNativeInstance().dispatch(structuredClone(nativeProp));
  assert.equal(nativeWrites, 1);
  assert.equal(natR3.ok, false);
  assert.equal(natR3.error, 'write_already_claimed');
});

test('INT-04B Contrato estricto de confirmación en ambos receptores PPP: exige write_claimed===true, claim_id no vacío y execution_id exacto (0 escrituras en negativos)', async () => {
  const badAuthResponses = [
    {label: 'claim_write:true sin write_claimed:true', build: req => ({...req, ok: true, authorized: true, claim_write: true, claim_state: 'reserved', claim_expires_at: new Date(Date.now() + 30000).toISOString(), claim_id: 'wclaim-1'})},
    {label: 'write_claimed:false', build: req => ({...req, ok: true, authorized: true, write_claimed: false, claim_write: true, claim_state: 'reserved', claim_expires_at: new Date(Date.now() + 30000).toISOString(), claim_id: 'wclaim-1'})},
    {label: 'sin claim_id', build: req => ({...req, ok: true, authorized: true, write_claimed: true, claim_state: 'reserved', claim_expires_at: new Date(Date.now() + 30000).toISOString()})},
    {label: 'claim_id vacío/espacios', build: req => ({...req, ok: true, authorized: true, write_claimed: true, claim_state: 'reserved', claim_expires_at: new Date(Date.now() + 30000).toISOString(), claim_id: '   '})},
    {label: 'sin execution_id', build: req => { const r = {...req, ok: true, authorized: true, write_claimed: true, claim_state: 'reserved', claim_expires_at: new Date(Date.now() + 30000).toISOString(), claim_id: 'wclaim-1'}; delete r.execution_id; return r; }},
    {label: 'execution_id distinto', build: req => ({...req, ok: true, authorized: true, write_claimed: true, claim_state: 'reserved', claim_expires_at: new Date(Date.now() + 30000).toISOString(), claim_id: 'wclaim-1', execution_id: 'exec-different-999'})},
    {label: 'base_version distinto', build: req => ({...req, ok: true, authorized: true, write_claimed: true, claim_state: 'reserved', claim_expires_at: new Date(Date.now() + 30000).toISOString(), claim_id: 'wclaim-1', base_version: 'rev-other'})},
    {label: 'payload_hash distinto', build: req => ({...req, ok: true, authorized: true, write_claimed: true, claim_state: 'reserved', claim_expires_at: new Date(Date.now() + 30000).toISOString(), claim_id: 'wclaim-1', payload_hash: '0'.repeat(64)})},
    // O1-07: missing/invalid claim_expires_at or claim_state !== 'reserved'
    {label: 'O1-07 sin claim_expires_at', build: req => ({...req, ok: true, authorized: true, write_claimed: true, claim_state: 'reserved', claim_id: 'wclaim-1'})},
    {label: 'O1-07 claim_expires_at inválido', build: req => ({...req, ok: true, authorized: true, write_claimed: true, claim_state: 'reserved', claim_expires_at: 'not-a-date', claim_id: 'wclaim-1'})},
    {label: 'O1-07 sin claim_state', build: req => ({...req, ok: true, authorized: true, write_claimed: true, claim_expires_at: new Date(Date.now() + 30000).toISOString(), claim_id: 'wclaim-1'})},
    {label: 'O1-07 claim_state uncertain', build: req => ({...req, ok: true, authorized: true, write_claimed: true, claim_state: 'uncertain', claim_expires_at: new Date(Date.now() + 30000).toISOString(), claim_id: 'wclaim-1'})},
    {label: 'O1-07 claim_state confirmed', build: req => ({...req, ok: true, authorized: true, write_claimed: true, claim_state: 'confirmed', claim_expires_at: new Date(Date.now() + 30000).toISOString(), claim_id: 'wclaim-1'})},
    {label: 'O1-07 claim_state released_not_applied', build: req => ({...req, ok: true, authorized: true, write_claimed: true, claim_state: 'released_not_applied', claim_expires_at: new Date(Date.now() + 30000).toISOString(), claim_id: 'wclaim-1'})}
  ];

  // (A) Patrimonial receptor (ppp-patrimonial-native.js Store.flush via agentBridge.apply)
  for (const tc of badAuthResponses) {
    const {store, writes} = makePatrimonialStore();
    const prop = signPatrimonialProposal({request_id: 'board-' + randomUUID().replace(/-/g, '').padEnd(48, '0').slice(0, 48)});
    await assert.rejects(
      () => agentBridge.apply(store, prop, {verifyAuthorization: async req => tc.build(req)}),
      /human_approval_unverified/,
      `Patrimonial debe rechazar: ${tc.label}`
    );
    assert.equal(writes.length, 0, `Patrimonial debe hacer 0 escrituras en: ${tc.label}`);
  }

  // (B) Native volumes receptor (ppp-version-bridge.js)
  const list = [{id: 'esc-def', nombre: 'Defendido', inputs: {inArea: 800}}];
  const cap = {schema: 2, read: true, write: true, max_volumes: 16, fields: nativeVolumes.fields, allocation_modes: ['preserve', 'built_area'], shared_resources: []};
  const original = {schema: 2, count: 1, shared_allocation_mode: 'preserve', volumes: [{id: 'body-a', values: Object.fromEntries(nativeVolumes.fields.map(f => [f.id, f.id === 'name' ? 'Torre A' : null]))}]};

  for (const tc of badAuthResponses) {
    let listener, waiter = null, nativeWrites = 0;
    const view = {caseId: 'ptm-ruisenor', scenarios: structuredClone(list), active: 'esc-def'};
    const canonical = {'esc-def': structuredClone(original)};
    const parent = {postMessage: m => { if (m.receipt && waiter) { const w = waiter; waiter = null; w(m.receipt); } }};
    const win = {
      parent,
      location: {href: 'https://yod.test/potenciales-yod/mixto.html?agent=1', origin: 'https://yod.test'},
      document: {referrer: 'https://yod.test/yod-portal/despacho3d/index.html'},
      addEventListener: (_n, f) => { listener = f; },
      removeEventListener() {}
    };
    const bridge = versionBridge.create({
      modelType: 'vertical', read: () => view, win, volumeContract: nativeVolumes,
      verifyAuthorization: async req => tc.build(req), isClaimActive: () => true,
      applyVolumes: async () => { nativeWrites++; throw Error('must_never_write'); }
    });
    bridge.remember({caseId: 'ptm-ruisenor', revision: 'rev-v1', scenarios: list, active: 'esc-def', native: true, volumesByScenario: canonical, volumeCapability: cap});
    const send = data => listener({source: parent, origin: win.location.origin, data: {version: 1, case_id: 'ptm-ruisenor', board_case_id: 'ptm-ruisenor', nonce: 'n-int04b', ...data}});
    send({type: 'yod:ppp:hello', agent_case_id: 'torre-ruisenor', scenario_id: 'esc-def'});
    const now = Date.now();
    const prop = {
      kind: 'native_volumes', request_id: 'board-volumes-' + randomUUID().replace(/-/g, '').padEnd(48, '0').slice(0, 48),
      case_id: 'torre-ruisenor', board_case_id: 'ptm-ruisenor', scenario_id: 'esc-def',
      revision: 'rev-v1', base_revision: 'rev-v1', base_version: 'rev-v1',
      motivo: 'INT-04B negativo', before_volumes: structuredClone(original),
      volumes: (() => { const v = nativeVolumes.project(original); v.volumes[0].values.residential_levels = 8; return v; })(),
      user_confirmed: true, apply_requested_at: new Date(now - 1000).toISOString(), apply_expires_at: new Date(now + 119000).toISOString()
    };
    prop.payload_hash = createHash('sha256').update(versionBridge.canonicalJson(versionBridge.nativeProposalCanonicalPayload(prop)), 'utf8').digest('hex');
    prop.human_approval = {
      version: 2, receipt_id: 'hclick-' + randomUUID(), case_id: prop.case_id, board_case_id: prop.board_case_id,
      scenario_id: prop.scenario_id, proposal_id: prop.request_id, action: 'ppp_apply_native_volumes',
      base_version: 'rev-v1', payload_hash: prop.payload_hash, channel: 'webauthn_l2',
      credential_id: 'cred-dir-es256-01', challenge_id: 'hchal-' + randomUUID(), sign_count: 1,
      issued_at: new Date(now - 1000).toISOString(), expires_at: new Date(now + 119000).toISOString(),
      consumed_at: new Date(now - 500).toISOString(), nonce: 'a'.repeat(32), signature: 'b'.repeat(64)
    };
    const res = await new Promise((resolve, reject) => {
      const timer = setTimeout(() => { waiter = null; reject(new Error('receipt_timeout')); }, 2000);
      waiter = r => { clearTimeout(timer); resolve(r); };
      send({type: 'yod:ppp:apply', proposal: prop});
    });
    assert.equal(res.ok, false, `Volúmenes nativos debe rechazar: ${tc.label}`);
    assert.equal(res.error, 'human_approval_unverified', `Volúmenes nativos error esperado en: ${tc.label}`);
    assert.equal(nativeWrites, 0, `Volúmenes nativos debe hacer 0 escrituras en: ${tc.label}`);
  }
});

test('H-02 / O1-06 Frontera temporal exacta 29,999 / 30,000 / 30,001 ms en ambos receptores PPP y escritores definitivos (1 / 0 / 0 escrituras)', async () => {
  const t0 = Date.parse('2026-12-17T19:00:00.000Z');
  const claimExpiresIso = new Date(t0 + 30000).toISOString();

  // (A) Patrimonial receptor (ppp-patrimonial-native.js Store.flush + createAuthorizedPatrimonialWriter)
  for (const [elapsedMs, expectedWrites] of [[29999, 1], [30000, 0], [30001, 0]]) {
    let clock = t0;
    let writes = 0;
    let lastWire = null;
    const rawPost = async payload => {
      writes++;
      lastWire = structuredClone(payload);
      return patrimonialModel('rev-after-1', payload.inputs.inRenta);
    };
    const guardedPost = createAuthorizedPatrimonialWriter(rawPost, {now: () => clock, isClaimActive: () => true});
    const store = new Store({
      id: 'ptm-gaston-01',
      now: () => clock,
      isClaimActive: () => true,
      get: async () => patrimonialModel('rev-1', 15000),
      post: guardedPost
    });
    store.load(patrimonialModel('rev-1', 15000));
    const prop = signPatrimonialProposal({
      request_id: 'board-' + randomUUID().replace(/-/g, '').padEnd(48, '0').slice(0, 48)
    }, t0);
    const verifyAtBoundary = async req => {
      // Simulate clock advancing during network round-trip to the exact boundary millisecond!
      clock = t0 + elapsedMs;
      return {
        ...req, ok: true, authorized: true, write_claimed: true,
        claim_id: 'wclaim-' + elapsedMs, claim_state: 'reserved', claim_expires_at: claimExpiresIso
      };
    };
    if (expectedWrites === 1) {
      assert.equal(await agentBridge.apply(store, prop, {verifyAuthorization: verifyAtBoundary, now: () => clock}), true);
      assert.equal(writes, 1, `Patrimonial @ ${elapsedMs}ms debe escribir exactamente 1`);
      assert.equal(lastWire.claim_id, 'wclaim-29999');
      assert.equal(lastWire.claim_state, 'reserved');
      assert.equal(lastWire.claim_expires_at, claimExpiresIso);
      assert.equal(lastWire.proposal_id, prop.request_id);
      assert.equal(lastWire.payload_hash, prop.payload_hash);
    } else {
      await assert.rejects(
        () => agentBridge.apply(store, prop, {verifyAuthorization: verifyAtBoundary, now: () => clock}),
        /write_claim_expired/,
        `Patrimonial @ ${elapsedMs}ms debe rechazar por vencimiento`
      );
      assert.equal(writes, 0, `Patrimonial @ ${elapsedMs}ms debe hacer 0 escrituras`);
    }
  }

  // (A2) Definitive Patrimonial writer blocks late arrival crossing 30,000 ms even AFTER receptor passed at 29,999 ms!
  {
    let clock = t0 + 29999;
    let rawCalls = 0;
    const rawPost = async payload => { rawCalls++; return patrimonialModel('rev-after-late', payload.inputs.inRenta); };
    const guardedPost = createAuthorizedPatrimonialWriter(async payload => {
      // Simulate latency crossing into 30,000 ms right at persistence layer!
      clock = t0 + 30000;
      assertWriteClaimActive(payload.write_claim, {now: () => clock, isClaimActive: () => true});
      return rawPost(payload);
    }, {now: () => clock, isClaimActive: () => true});
    const store = new Store({id: 'ptm-gaston-01', now: () => clock, isClaimActive: () => true, get: async () => patrimonialModel('rev-1', 15000), post: guardedPost});
    store.load(patrimonialModel('rev-1', 15000));
    const prop = signPatrimonialProposal({request_id: 'board-' + randomUUID().replace(/-/g, '').padEnd(48, '0').slice(0, 48)}, t0);
    await assert.rejects(
      () => agentBridge.apply(store, prop, {
        now: () => clock,
        verifyAuthorization: async req => ({...req, ok: true, authorized: true, write_claimed: true, claim_id: 'wclaim-late', claim_state: 'reserved', claim_expires_at: claimExpiresIso})
      }),
      /write_claim_expired/
    );
    assert.equal(rawCalls, 0);
  }

  // (B) Native volumes receptor (ppp-version-bridge.js + createAuthorizedNativeVolumeWriter)
  const list = [{id: 'esc-def', nombre: 'Defendido', inputs: {inArea: 800}}];
  const cap = {schema: 2, read: true, write: true, max_volumes: 16, fields: nativeVolumes.fields, allocation_modes: ['preserve', 'built_area'], shared_resources: []};
  const original = {schema: 2, count: 1, shared_allocation_mode: 'preserve', volumes: [{id: 'body-a', values: Object.fromEntries(nativeVolumes.fields.map(f => [f.id, f.id === 'name' ? 'Torre A' : null]))}]};

  for (const [elapsedMs, expectedWrites] of [[29999, 1], [30000, 0], [30001, 0]]) {
    let clock = t0;
    let nativeWrites = 0;
    let lastReq = null;
    let listener, waiter = null;
    const view = {caseId: 'ptm-ruisenor', scenarios: structuredClone(list), active: 'esc-def'};
    const canonical = {'esc-def': structuredClone(original)};
    const parent = {postMessage: m => { if (m.receipt && waiter) { const w = waiter; waiter = null; w(m.receipt); } }};
    const win = {
      parent,
      location: {href: 'https://yod.test/potenciales-yod/mixto.html?agent=1', origin: 'https://yod.test'},
      document: {referrer: 'https://yod.test/yod-portal/despacho3d/index.html'},
      addEventListener: (_n, f) => { listener = f; },
      removeEventListener() {}
    };
    const guardedApply = nativeVolumes.createAuthorizedNativeVolumeWriter(async req => {
      nativeWrites++;
      lastReq = structuredClone(req);
      const full = {...req.volumes, volumes: req.volumes.volumes.map(row => ({id: row.id, values: {...original.volumes[0].values, ...row.values, units: 14}}))};
      canonical['esc-def'] = full;
      bridge.remember({caseId: 'ptm-ruisenor', revision: 'rev-v2', scenarios: list, active: 'esc-def', native: true, volumesByScenario: canonical, volumeCapability: cap});
      return {ok: true, request_id: req.request_id, case_id: 'ptm-ruisenor', scenario_id: 'esc-def', base_revision: 'rev-v1', revision: 'rev-v2', native_collection: full, calculated: true};
    }, {now: () => clock, isClaimActive: () => true});

    const bridge = versionBridge.create({
      modelType: 'vertical', read: () => view, win, volumeContract: nativeVolumes,
      now: () => clock, isClaimActive: () => true,
      verifyAuthorization: async req => {
        clock = t0 + elapsedMs;
        return {...req, ok: true, authorized: true, write_claimed: true, claim_id: 'wclaim-nat-' + elapsedMs, claim_state: 'reserved', claim_expires_at: claimExpiresIso};
      },
      applyVolumes: guardedApply
    });
    bridge.remember({caseId: 'ptm-ruisenor', revision: 'rev-v1', scenarios: list, active: 'esc-def', native: true, volumesByScenario: canonical, volumeCapability: cap});
    const send = data => listener({source: parent, origin: win.location.origin, data: {version: 1, case_id: 'ptm-ruisenor', board_case_id: 'ptm-ruisenor', nonce: 'n-h02', ...data}});
    send({type: 'yod:ppp:hello', agent_case_id: 'torre-ruisenor', scenario_id: 'esc-def'});
    const prop = {
      kind: 'native_volumes', request_id: 'board-volumes-' + randomUUID().replace(/-/g, '').padEnd(48, '0').slice(0, 48),
      case_id: 'torre-ruisenor', board_case_id: 'ptm-ruisenor', scenario_id: 'esc-def',
      revision: 'rev-v1', base_revision: 'rev-v1', base_version: 'rev-v1',
      motivo: 'H-02 frontera nativo', before_volumes: structuredClone(original),
      volumes: (() => { const v = nativeVolumes.project(original); v.volumes[0].values.residential_levels = 8; return v; })(),
      user_confirmed: true, apply_requested_at: new Date(t0 - 1000).toISOString(), apply_expires_at: new Date(t0 + 119000).toISOString()
    };
    prop.payload_hash = createHash('sha256').update(versionBridge.canonicalJson(versionBridge.nativeProposalCanonicalPayload(prop)), 'utf8').digest('hex');
    prop.human_approval = {
      version: 2, receipt_id: 'hclick-' + randomUUID(), case_id: prop.case_id, board_case_id: prop.board_case_id,
      scenario_id: prop.scenario_id, proposal_id: prop.request_id, action: 'ppp_apply_native_volumes',
      base_version: 'rev-v1', payload_hash: prop.payload_hash, channel: 'webauthn_l2',
      credential_id: 'cred-dir-es256-01', challenge_id: 'hchal-' + randomUUID(), sign_count: 1,
      issued_at: new Date(t0 - 1000).toISOString(), expires_at: new Date(t0 + 119000).toISOString(),
      consumed_at: new Date(t0 - 500).toISOString(), nonce: 'a'.repeat(32), signature: 'b'.repeat(64)
    };
    const res = await new Promise((resolve, reject) => {
      const timer = setTimeout(() => { waiter = null; reject(new Error('receipt_timeout')); }, 2000);
      waiter = r => { clearTimeout(timer); resolve(r); };
      send({type: 'yod:ppp:apply', proposal: prop});
    });
    assert.equal(nativeWrites, expectedWrites, `Nativo @ ${elapsedMs}ms debe escribir ${expectedWrites}`);
    if (expectedWrites === 1) {
      assert.equal(res.ok, true);
      assert.equal(lastReq.claim_id, 'wclaim-nat-29999');
      assert.equal(lastReq.claim_state, 'reserved');
      assert.equal(lastReq.claim_expires_at, claimExpiresIso);
      assert.equal(lastReq.proposal_id, prop.request_id);
      assert.equal(lastReq.payload_hash, prop.payload_hash);
      // Verify ppp-volumes-native.request carries full claim metadata to Sheets!
      const sheetPayload = nativeVolumes.request(lastReq.context, lastReq.volumes, lastReq.request_id, {writeClaim: lastReq.write_claim, now: () => clock, isClaimActive: () => true});
      assert.equal(sheetPayload.claim_id, 'wclaim-nat-29999');
      assert.equal(sheetPayload.claim_state, 'reserved');
      assert.equal(sheetPayload.claim_expires_at, claimExpiresIso);
    } else {
      assert.equal(res.ok, false);
      assert.equal(res.error, 'write_claim_expired');
    }
  }
});

test('INT-05 Contrato de volúmenes PPP: units_per_level conserva etiqueta canónica compartida con Cloud y Portal 3D', () => {
  assert.equal(nativeVolumes.fields.length, 21);
  const upl = nativeVolumes.fields.find(f => f.id === 'units_per_level');
  assert.ok(upl);
  assert.equal(upl.label, 'Viviendas por planta · promedio');
});

test('FINAL-04 / H-01B Fencing obligatorio (fail-closed) en escritores PPP efectivos, mixto.html y contratos GAS Sheets (0 escrituras)', async () => {
  clearWriteClaimFence();
  const t0 = Date.parse('2026-12-17T21:00:00.000Z');
  const expIso = new Date(t0 + 30000).toISOString();
  const prop = signPatrimonialProposal({request_id: 'board-' + 'd'.repeat(48)}, t0);
  const validClaim = {
    claim_id: 'wclaim-final04-1',
    execution_id: 'exec-final04-1',
    request_id: prop.request_id,
    proposal_id: prop.request_id,
    receipt_id: prop.human_approval.receipt_id,
    case_id: 'gaston-madrid',
    board_case_id: 'ptm-gaston-01',
    scenario_id: 'esc-base',
    action: 'ppp_apply_adjustment',
    base_version: 'rev-1',
    payload_hash: prop.payload_hash,
    claim_state: 'reserved',
    claim_expires_at: expIso
  };

  // 1. Omitting isClaimActive MUST fail closed (write_claim_fence_checker_required) with 0 writes across ALL PPP writers!
  assert.throws(() => assertWriteClaimActive(validClaim, {now: () => t0 + 1000}), /write_claim_fence_checker_required/);
  assert.throws(() => nativeVolumes.assertWriteClaimActive(validClaim, {now: () => t0 + 1000}), /write_claim_fence_checker_required/);

  let patRawCalls = 0;
  const patNoChecker = createAuthorizedPatrimonialWriter(async () => { patRawCalls++; return patrimonialModel('rev-bad', 19200); }, {now: () => t0 + 1000});
  await assert.rejects(() => patNoChecker({tipo: 'sheet-cantidades', request_id: prop.request_id, payload_hash: prop.payload_hash, claim_id: validClaim.claim_id, execution_id: validClaim.execution_id, write_claim: validClaim}), /write_claim_fence_checker_required/);
  assert.equal(patRawCalls, 0);

  let natRawCalls = 0;
  const natNoChecker = nativeVolumes.createAuthorizedNativeVolumeWriter(async () => { natRawCalls++; return {ok: true}; }, {now: () => t0 + 1000});
  await assert.rejects(() => natNoChecker({request_id: prop.request_id, payload_hash: prop.payload_hash, claim_id: validClaim.claim_id, execution_id: validClaim.execution_id, write_claim: validClaim, reconcile: false}), /write_claim_fence_checker_required/);
  assert.equal(natRawCalls, 0);

  // Store.flush without isClaimActive -> fails closed, 0 writes!
  let storeNoCheckerWrites = 0;
  const storeNoChecker = new Store({id: 'ptm-gaston-01', now: () => t0 + 1000, get: async () => patrimonialModel('rev-1', 15000), post: async () => { storeNoCheckerWrites++; return patrimonialModel('rev-bad', 19200); }});
  storeNoChecker.load(patrimonialModel('rev-1', 15000));
  await assert.rejects(() => agentBridge.apply(storeNoChecker, prop, {
    now: () => t0 + 1000,
    verifyAuthorization: async req => ({...req, ok: true, authorized: true, write_claimed: true, claim_id: 'wclaim-nochecker', claim_state: 'reserved', claim_expires_at: expIso})
  }), /write_claim_fence_checker_required/);
  assert.equal(storeNoCheckerWrites, 0);

  // 2. Fenced claim_id OR execution_id in shared YODWriteClaimFence registry is rejected EVEN IF isClaimActive returns true (0 writes)!
  fenceWriteClaim('wclaim-fenced-by-id');
  assert.equal(isWriteClaimFenced({claim_id: 'wclaim-fenced-by-id'}), true);
  assert.equal(nativeVolumes.isWriteClaimFenced({claim_id: 'wclaim-fenced-by-id'}), true);
  fenceWriteClaim(null, 'exec-fenced-by-exec');

  const patWithChecker = createAuthorizedPatrimonialWriter(async () => { patRawCalls++; return patrimonialModel('rev-bad', 19200); }, {now: () => t0 + 1000, isClaimActive: () => true});
  await assert.rejects(() => patWithChecker({tipo: 'sheet-cantidades', request_id: prop.request_id, payload_hash: prop.payload_hash, claim_id: 'wclaim-fenced-by-id', execution_id: 'exec-fresh', write_claim: {...validClaim, claim_id: 'wclaim-fenced-by-id', execution_id: 'exec-fresh'}}), /write_claim_fenced/);
  await assert.rejects(() => patWithChecker({tipo: 'sheet-cantidades', request_id: prop.request_id, payload_hash: prop.payload_hash, claim_id: 'wclaim-fresh', execution_id: 'exec-fenced-by-exec', write_claim: {...validClaim, claim_id: 'wclaim-fresh', execution_id: 'exec-fenced-by-exec'}}), /write_claim_fenced/);
  assert.equal(patRawCalls, 0);

  const natWithChecker = nativeVolumes.createAuthorizedNativeVolumeWriter(async () => { natRawCalls++; return {ok: true}; }, {now: () => t0 + 1000, isClaimActive: () => true});
  await assert.rejects(() => natWithChecker({request_id: prop.request_id, payload_hash: prop.payload_hash, claim_id: 'wclaim-fenced-by-id', execution_id: 'exec-fresh', write_claim: {...validClaim, claim_id: 'wclaim-fenced-by-id', execution_id: 'exec-fresh'}, reconcile: false}), /write_claim_fenced/);
  assert.equal(natRawCalls, 0);

  // 3. mixto.html:saveNativeVolumes rejects omitted checker AND fenced claim on agent writes with 0 POSTs!
  const html = fs.readFileSync(path.join(__dirname, '../mixto.html'), 'utf8');
  const saveCode = html.slice(html.indexOf('  async function saveNativeVolumes('), html.indexOf('  function sheetStatus(', html.indexOf('  async function saveNativeVolumes(')));
  const cap = {schema: 2, read: true, write: true, max_volumes: 16, fields: nativeVolumes.fields, allocation_modes: ['preserve', 'built_area'], shared_resources: []};
  const col = {schema: 2, count: 1, shared_allocation_mode: 'preserve', volumes: [{id: 'vol-a', values: Object.fromEntries(nativeVolumes.fields.map(f => [f.id, f.id === 'name' ? 'Torre A' : f.id === 'residential_levels' ? 4 : null]))}]};
  const mixtoModel = {ok: true, caso_id: 'ptm-ruisenor', revision: 'rev-v1', activo: 'esc-def', escenarios: [{id: 'esc-def', nombre: 'Def', inputs: {inArea: 100}}], estados: {'esc-def': {p: {}}}, capabilities: {volumes: cap}, volumes_by_scenario: {'esc-def': col}};
  const mixtoCtx = {verified: true, ready: true, model_type: 'vertical', case_id: 'ptm-ruisenor', scenario_id: 'esc-def', revision: 'rev-v1', native_collection: col, native_capability: cap};
  let mixtoPosts = 0;
  const sandbox = {
    Date: {now: () => t0 + 1000}, setTimeout, clearTimeout,
    window: {PPPVolumesNative: nativeVolumes, PPPCaseLoader: caseLoader},
    volumeOperation: null, sheetModel: mixtoModel, sheetBusy: false, sheetNeedsRefresh: false, sheetPending: null,
    volumeIdentity: {case_id: 'ptm-ruisenor'}, caso: {caso_id: 'ptm-ruisenor'}, escActivo: 'esc-def', clave: 'k', modoLocal: false, caseSelection: null,
    volumeContext: () => ({...mixtoCtx}), sheetStatus: () => {}, apiPost: async () => { mixtoPosts++; return mixtoModel; },
    apiGet: async () => mixtoModel, acceptSheetModel: () => true, syncVolumes: () => {}, versionBridge: {publish: () => {}}
  };
  vm.createContext(sandbox);
  vm.runInContext(saveCode, sandbox);
  const agentVolClaim = {...validClaim, request_id: 'board-vol-' + '1'.repeat(40), proposal_id: 'board-vol-' + '1'.repeat(40), action: 'ppp_apply_native_volumes', board_case_id: 'ptm-ruisenor', scenario_id: 'esc-def', base_version: 'rev-v1'};
  const rMixtoNoChecker = await sandbox.saveNativeVolumes({context: mixtoCtx, volumes: nativeVolumes.project(col), request_id: agentVolClaim.request_id, write_claim: agentVolClaim});
  assert.equal(rMixtoNoChecker.ok, false);
  assert.equal(rMixtoNoChecker.error, 'write_claim_fence_checker_required');
  assert.equal(mixtoPosts, 0);

  const rMixtoFenced = await sandbox.saveNativeVolumes({context: mixtoCtx, volumes: nativeVolumes.project(col), request_id: agentVolClaim.request_id, write_claim: {...agentVolClaim, claim_id: 'wclaim-fenced-by-id'}, isClaimActive: () => true});
  assert.equal(rMixtoFenced.ok, false);
  assert.equal(rMixtoFenced.error, 'write_claim_fenced');
  assert.equal(mixtoPosts, 0);

  // 4. Real GAS Sheets contracts (PPPVolumes.gs + PPPFinancialClaims.gs): reconcileClaim / reconcilePatrimonial atomically fence in Sheets,
  // and subsequent late write with that claim_id OR execution_id is rejected with write_claim_fenced and 0 business writes!
  class Sheet {
    constructor(name) { this.name = name; this.data = []; }
    getLastRow() { return this.data.length; }
    getSheetId() { return this.name.length; }
    appendRow(row) { this.data.push(JSON.parse(JSON.stringify(row))); }
    getRange(r, c, h = 1, w = 1) {
      return {
        getValues: () => Array.from({length: h}, (_, i) => Array.from({length: w}, (_, j) => this.data[r - 1 + i]?.[c - 1 + j] ?? '')),
        setValues: vals => { vals.forEach((row, i) => { this.data[r - 1 + i] ||= []; row.forEach((v, j) => { this.data[r - 1 + i][c - 1 + j] = v; }); }); }
      };
    }
  }
  const gasCtx = vm.createContext({console});
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../server/PPPVolumes.gs'), 'utf8'), gasCtx, {filename: 'PPPVolumes.gs'});
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../server/PPPFinancialClaims.gs'), 'utf8'), gasCtx, {filename: 'PPPFinancialClaims.gs'});

  // (4a) PPPVolumes.gs sheet-volumes-receipt fencing + late write rejection (0 writes)
  const volSheets = new Map();
  const volSs = {getSheetByName: n => volSheets.get(n), insertSheet: n => { const s = new Sheet(n); volSheets.set(n, s); return s; }};
  let gasClock = t0 + 35000; // 35s (> 30s lease expiry!)
  let gasVolWrites = 0;
  const gasVolNative = {'esc-def': {schema: 2, count: 1, shared_allocation_mode: 'preserve', volumes: [{id: 'vol-a', values: Object.fromEntries(gasCtx.PPPVolumes.fields().map(f => [f.id, f.type === 'text' ? 'Torre A' : f.derived ? 10 : 5]))}]}};
  const volSvc = gasCtx.PPPVolumes.createService({
    authorize: () => ({ss: volSs, actor: 'direccion@aurumarquitectos.com', caso_id: 'ptm-ruisenor', type: 'VERTICAL', scenarios: ['esc-def'], can_write: true, can_install: false}),
    revision: () => 'rev-v1',
    readModel: () => ({ok: true, caso_id: 'ptm-ruisenor', revision: 'rev-v1', activo: 'esc-def'}),
    readCollection: (_c, sc) => JSON.parse(JSON.stringify(gasVolNative[sc])),
    sharedResources: () => [],
    writeDrivers: () => { gasVolWrites++; },
    validateWrite: () => true,
    withLock: fn => fn(),
    hash: text => createHash('sha256').update(text).digest('hex'),
    audit: () => {},
    protectLedger: () => {},
    flush: () => {},
    now: () => new Date(gasClock).toISOString()
  });
  const volRec = volSvc.reconcileClaim({
    case_id: 'torre-ruisenor', caso_id: 'ptm-ruisenor', escenario_id: 'esc-def',
    request_id: agentVolClaim.request_id, claim_id: 'wclaim-gas-vol-1', execution_id: 'exec-gas-vol-1',
    base_version: 'rev-v1', payload_hash: validClaim.payload_hash, claim_expires_at: expIso
  });
  assert.equal(volRec.ok, true);
  assert.equal(volRec.authoritative, true);
  assert.equal(volRec.status, 'not_applied');
  assert.equal(volRec.fenced, true);
  assert.equal(volRec.fenced_claim_id, 'wclaim-gas-vol-1');
  assert.equal(volRec.fenced_execution_id, 'exec-gas-vol-1');
  assert.ok(volSheets.get('Volumenes_Fencing'), 'Volumenes_Fencing tab created durably in Sheets');

  // Even if clock appears before expiry on a rogue/skewed late write, Sheets Volumenes_Fencing blocks it with 0 writes!
  gasClock = t0 + 5000;
  const lateVolWrite = volSvc.write({
    tipo_desarrollo: 'VERTICAL', caso_id: 'ptm-ruisenor', escenario_id: 'esc-def',
    request_id: agentVolClaim.request_id, revision_esperada: 'rev-v1',
    volumes: JSON.parse(JSON.stringify(gasCtx.PPPVolumes.project(gasVolNative['esc-def']))),
    claim_id: 'wclaim-gas-vol-1', execution_id: 'exec-gas-vol-1', claim_state: 'reserved',
    claim_expires_at: expIso, payload_hash: validClaim.payload_hash
  });
  assert.equal(lateVolWrite.ok, false);
  assert.equal(lateVolWrite.error, 'write_claim_fenced');
  assert.equal(gasVolWrites, 0);

  // (4b) PPPFinancialClaims.gs sheet-cantidades-receipt + reconcileBoardWrite fencing + late write rejection (0 writes)
  const patSheets = new Map();
  const patSs = {getSheetByName: n => patSheets.get(n), insertSheet: n => { const s = new Sheet(n); patSheets.set(n, s); return s; }};
  let gasPatWrites = 0;
  let patRev = 'rev-1';
  gasClock = t0 + 35000;
  const finSvc = gasCtx.PPPFinancialClaims.createService({
    authorize: () => ({ss: patSs, actor: 'direccion@aurumarquitectos.com', caso_id: 'ptm-gaston-01', can_write: true}),
    revision: () => patRev,
    readModel: () => patrimonialModel(patRev, 15000),
    writeInputs: () => { gasPatWrites++; patRev = 'rev-2'; },
    reconcileVolumes: d => volSvc.reconcileClaim(d),
    withLock: fn => fn(),
    protectLedger: () => {},
    flush: () => {},
    now: () => new Date(gasClock).toISOString()
  });
  const patRec = finSvc.reconcileBoardWrite({
    recurso: 'sheet-cantidades-receipt', case_id: 'gaston-madrid', caso_id: 'ptm-gaston-01',
    escenario_id: 'esc-base', request_id: prop.request_id, claim_id: 'wclaim-gas-pat-1',
    execution_id: 'exec-gas-pat-1', base_version: 'rev-1', payload_hash: prop.payload_hash, claim_expires_at: expIso
  });
  assert.equal(patRec.ok, true);
  assert.equal(patRec.authoritative, true);
  assert.equal(patRec.status, 'not_applied');
  assert.equal(patRec.fenced, true);
  assert.ok(patSheets.get('Cantidades_Fencing'), 'Cantidades_Fencing tab created durably in Sheets');

  gasClock = t0 + 5000;
  const latePatWrite = finSvc.writePatrimonial({
    tipo: 'sheet-cantidades', caso_id: 'ptm-gaston-01', escenario_id: 'esc-base',
    request_id: prop.request_id, revision_esperada: 'rev-1', inputs: {inRenta: 19200},
    claim_id: 'wclaim-gas-pat-1', execution_id: 'exec-gas-pat-1', claim_state: 'reserved',
    claim_expires_at: expIso, payload_hash: prop.payload_hash
  });
  assert.equal(latePatWrite.ok, false);
  assert.equal(latePatWrite.error, 'write_claim_fenced');
  assert.equal(gasPatWrites, 0);

  clearWriteClaimFence();
});

test('FINAL-04B (F04B-01..F04B-05): vencimiento durante persistencia previa/host.flush() bloquea ambos escritores GAS (0 escrituras), cerca en Sheets, permite recuperación determinista y deja pasar reserva vigente (1 escritura)', () => {
  class Sheet {
    constructor(name) { this.name = name; this.data = []; }
    getLastRow() { return this.data.length; }
    getSheetId() { return this.name.length; }
    appendRow(row) { this.data.push(JSON.parse(JSON.stringify(row))); }
    getRange(r, c, h = 1, w = 1) {
      return {
        getValues: () => Array.from({length: h}, (_, i) => Array.from({length: w}, (_, j) => this.data[r - 1 + i]?.[c - 1 + j] ?? '')),
        setValues: vals => { vals.forEach((row, i) => { this.data[r - 1 + i] ||= []; row.forEach((v, j) => { this.data[r - 1 + i][c - 1 + j] = v; }); }); }
      };
    }
  }
  const gasCtx = vm.createContext({console});
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../server/PPPVolumes.gs'), 'utf8'), gasCtx, {filename: 'PPPVolumes.gs'});
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../server/PPPFinancialClaims.gs'), 'utf8'), gasCtx, {filename: 'PPPFinancialClaims.gs'});

  const t0 = Date.parse('2026-12-17T22:00:00.000Z');
  const expIso = new Date(t0 + 30000).toISOString();
  const hashHex = 'd'.repeat(64);
  const makeVolCol = () => ({
    schema: 2, count: 1, shared_allocation_mode: 'preserve',
    volumes: [{id: 'vol-a', values: Object.fromEntries(gasCtx.PPPVolumes.fields().map(f => [f.id, f.type === 'text' ? 'Torre A' : f.derived ? 10 : 5]))}]
  });

  const cases = [
    {id: 'F04B-01', entryMs: 29999, flushAdvanceMs: 1, expectedWrites: 0},
    {id: 'F04B-02', entryMs: 29999, flushAdvanceMs: 2, expectedWrites: 0},
    {id: 'F04B-03', entryMs: 26000, flushAdvanceMs: 5000, expectedWrites: 0},
    {id: 'F04B-05', entryMs: 29000, flushAdvanceMs: 200, expectedWrites: 1}
  ];

  for (const tc of cases) {
    // Patrimonial GAS writer
    const patSheets = new Map();
    const patSs = {getSheetByName: n => patSheets.get(n), insertSheet: n => { const s = new Sheet(n); patSheets.set(n, s); return s; }};
    let patClock = t0 + tc.entryMs, patFlushes = 0, patWrites = 0, patRev = 'rev-1';
    const finSvc = gasCtx.PPPFinancialClaims.createService({
      authorize: () => ({ss: patSs, actor: 'direccion@aurumarquitectos.com', caso_id: 'ptm-gaston-01', can_write: true}),
      revision: () => patRev,
      readModel: () => patrimonialModel(patRev, 19500),
      writeInputs: () => { patWrites++; patRev = 'rev-2'; },
      withLock: fn => fn(), protectLedger: () => {},
      flush: () => { patFlushes++; if (patFlushes === 2) patClock += tc.flushAdvanceMs; },
      now: () => new Date(patClock).toISOString()
    });
    const patRes = finSvc.writePatrimonial({
      tipo: 'sheet-cantidades', caso_id: 'ptm-gaston-01', escenario_id: 'esc-base',
      request_id: 'board-ppp-' + tc.id, revision_esperada: 'rev-1', inputs: {inRenta: 19500},
      claim_id: 'wclaim-pat-' + tc.id, execution_id: 'exec-pat-' + tc.id,
      claim_state: 'reserved', claim_expires_at: expIso, payload_hash: hashHex
    });
    assert.equal(patWrites, tc.expectedWrites, `${tc.id} patrimonial writes`);
    if (tc.expectedWrites === 0) {
      assert.equal(patRes.ok, false);
      assert.equal(patRes.error, 'write_claim_expired');
      assert.equal(patRes.operation_status, 'expired_before_write');
      // F04B-04 recovery check on F04B-01: reconcile -> not_applied+fenced -> old claim stays fenced (0 writes) -> new claim succeeds (1 write)
      if (tc.id === 'F04B-01') {
        patClock = t0 + 31000;
        const rec = finSvc.reconcilePatrimonial({
          case_id: 'gaston-madrid', caso_id: 'ptm-gaston-01', escenario_id: 'esc-base',
          request_id: 'board-ppp-' + tc.id, claim_id: 'wclaim-pat-' + tc.id, execution_id: 'exec-pat-' + tc.id,
          base_version: 'rev-1', payload_hash: hashHex, claim_expires_at: expIso
        });
        assert.equal(rec.status, 'not_applied');
        assert.equal(rec.fenced, true);
        // Old claim cannot execute even with skewed clock
        patClock = t0 + 1000;
        const retryOld = finSvc.writePatrimonial({
          tipo: 'sheet-cantidades', caso_id: 'ptm-gaston-01', escenario_id: 'esc-base',
          request_id: 'board-ppp-' + tc.id, revision_esperada: 'rev-1', inputs: {inRenta: 19500},
          claim_id: 'wclaim-pat-' + tc.id, execution_id: 'exec-pat-' + tc.id,
          claim_state: 'reserved', claim_expires_at: expIso, payload_hash: hashHex
        });
        assert.equal(retryOld.ok, false);
        assert.equal(retryOld.error, 'write_claim_fenced');
        assert.equal(patWrites, 0);
        // New claim recovers cleanly -> 1 write!
        patClock = t0 + 31000; patFlushes = 100;
        const recOk = finSvc.writePatrimonial({
          tipo: 'sheet-cantidades', caso_id: 'ptm-gaston-01', escenario_id: 'esc-base',
          request_id: 'board-ppp-' + tc.id, revision_esperada: 'rev-1', inputs: {inRenta: 19500},
          claim_id: 'wclaim-pat-new', execution_id: 'exec-pat-new',
          claim_state: 'reserved', claim_expires_at: new Date(t0 + 61000).toISOString(), payload_hash: hashHex
        });
        assert.equal(recOk.ok, true);
        assert.equal(patWrites, 1);
      }
    } else {
      assert.equal(patRes.ok, true);
    }

    // Native volumes GAS writer
    const volSheets = new Map();
    const volSs = {getSheetByName: n => volSheets.get(n), insertSheet: n => { const s = new Sheet(n); volSheets.set(n, s); return s; }};
    let volClock = t0 + tc.entryMs, volFlushes = 0, volWrites = 0, volRev = 'rev-v1';
    const native = {'esc-def': makeVolCol()};
    const volSvc = gasCtx.PPPVolumes.createService({
      authorize: () => ({ss: volSs, actor: 'direccion@aurumarquitectos.com', caso_id: 'ptm-ruisenor', type: 'VERTICAL', scenarios: ['esc-def'], can_write: true, can_install: false}),
      revision: () => volRev,
      readModel: () => ({ok: true, caso_id: 'ptm-ruisenor', revision: volRev, activo: 'esc-def'}),
      readCollection: (_c, sc) => JSON.parse(JSON.stringify(native[sc])),
      sharedResources: () => [],
      writeDrivers: (_c, desired, commit) => {
        volWrites++;
        native['esc-def'] = {schema: 2, count: desired.count, shared_allocation_mode: desired.shared_allocation_mode, volumes: desired.volumes.map((r, i) => ({id: r.id, values: {...native['esc-def'].volumes[i].values, ...r.values}}))};
        volRev = 'rev-v2';
        volSheets.get('Volumenes_Operaciones').data[commit.ledger_row - 1][6] = 'applied';
      },
      validateWrite: () => true, validateCalculation: () => true,
      withLock: fn => fn(), hash: text => createHash('sha256').update(text).digest('hex'),
      audit: () => {}, protectLedger: () => {},
      flush: () => { volFlushes++; if (volFlushes === 2) volClock += tc.flushAdvanceMs; },
      now: () => new Date(volClock).toISOString()
    });
    const desiredVol = JSON.parse(JSON.stringify(gasCtx.PPPVolumes.project(native['esc-def'])));
    desiredVol.volumes[0].values.residential_levels = 12;
    const volRes = volSvc.write({
      tipo_desarrollo: 'VERTICAL', caso_id: 'ptm-ruisenor', escenario_id: 'esc-def',
      request_id: 'board-ppp-vol-' + tc.id, revision_esperada: 'rev-v1', volumes: desiredVol,
      claim_id: 'wclaim-vol-' + tc.id, execution_id: 'exec-vol-' + tc.id,
      claim_state: 'reserved', claim_expires_at: expIso, payload_hash: hashHex
    });
    assert.equal(volWrites, tc.expectedWrites, `${tc.id} volumes writes`);
    if (tc.expectedWrites === 0) {
      assert.equal(volRes.ok, false);
      assert.equal(volRes.error, 'write_claim_expired');
      assert.equal(volRes.volume_operation_status, 'expired_before_write');
      if (tc.id === 'F04B-01') {
        volClock = t0 + 31000;
        const vRec = volSvc.reconcileClaim({
          case_id: 'torre-ruisenor', caso_id: 'ptm-ruisenor', escenario_id: 'esc-def',
          request_id: 'board-ppp-vol-' + tc.id, claim_id: 'wclaim-vol-' + tc.id, execution_id: 'exec-vol-' + tc.id,
          base_version: 'rev-v1', payload_hash: hashHex, claim_expires_at: expIso
        });
        assert.equal(vRec.status, 'not_applied');
        assert.equal(vRec.fenced, true);
        volClock = t0 + 31000; volFlushes = 100;
        const vRecOk = volSvc.write({
          tipo_desarrollo: 'VERTICAL', caso_id: 'ptm-ruisenor', escenario_id: 'esc-def',
          request_id: 'board-ppp-vol-' + tc.id, revision_esperada: 'rev-v1', volumes: desiredVol,
          claim_id: 'wclaim-vol-new', execution_id: 'exec-vol-new',
          claim_state: 'reserved', claim_expires_at: new Date(t0 + 61000).toISOString(), payload_hash: hashHex
        });
        assert.equal(vRecOk.ok, true);
        assert.equal(volWrites, 1);
      }
    } else {
      assert.equal(volRes.ok, true);
    }
  }
});

test('FINAL-04B.1: demora durante lectura final findFence() (29,999+1, 29,999+2, 26,000+5,000 ms) bloquea ambos escritores GAS (0 escrituras) y sin E/S intermedia entre now() y writeInputs/writeDrivers', () => {
  const gasCtx = vm.createContext({console});
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../server/PPPVolumes.gs'), 'utf8'), gasCtx, {filename: 'PPPVolumes.gs'});
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../server/PPPFinancialClaims.gs'), 'utf8'), gasCtx, {filename: 'PPPFinancialClaims.gs'});

  const t0 = Date.parse('2026-12-17T22:25:00.000Z');
  const expIso = new Date(t0 + 30000).toISOString();
  const hashHex = 'f'.repeat(64);
  const makeVolCol = () => ({
    schema: 2, count: 1, shared_allocation_mode: 'preserve',
    volumes: [{id: 'vol-a', values: Object.fromEntries(gasCtx.PPPVolumes.fields().map(f => [f.id, f.type === 'text' ? 'Torre A' : f.derived ? 10 : 5]))}]
  });
  const makeSheet = (name, onFenceRead) => {
    const data = [];
    return {
      name, data, getLastRow: () => data.length, getSheetId: () => name.length,
      appendRow: row => { data.push(JSON.parse(JSON.stringify(row))); },
      getRange: (r, c, h = 1, w = 1) => ({
        getValues: () => {
          if ((name === 'Cantidades_Fencing' || name === 'Volumenes_Fencing') && r >= 2) onFenceRead?.();
          return Array.from({length: h}, (_, i) => Array.from({length: w}, (_, j) => data[r - 1 + i]?.[c - 1 + j] ?? ''));
        },
        setValues: vals => { vals.forEach((row, i) => { data[r - 1 + i] ||= []; row.forEach((v, j) => { data[r - 1 + i][c - 1 + j] = v; }); }); }
      })
    };
  };

  for (const tc of [
    {id: '29999-plus-1', entryMs: 29999, delayMs: 1, expected: 0},
    {id: '29999-plus-2', entryMs: 29999, delayMs: 2, expected: 0},
    {id: '26000-plus-5000', entryMs: 26000, delayMs: 5000, expected: 0},
    {id: '29000-plus-200', entryMs: 29000, delayMs: 200, expected: 1}
  ]) {
    // Patrimonial
    const pSheets = new Map();
    let pClock = t0 + tc.entryMs, pFlush = 0, pFired = false, pW = 0, pRev = 'rev-1';
    const pTrace = [];
    const pSs = {getSheetByName: n => pSheets.get(n), insertSheet: n => { const s = makeSheet(n, () => { pTrace.push('findFence'); if (pFlush === 2 && !pFired) { pFired = true; pClock += tc.delayMs; } }); pSheets.set(n, s); return s; }};
    const fin = gasCtx.PPPFinancialClaims.createService({
      authorize: () => ({ss: pSs, actor: 'direccion@aurumarquitectos.com', caso_id: 'ptm-gaston-01', can_write: true}),
      revision: () => pRev, readModel: () => patrimonialModel(pRev, 19800),
      writeInputs: () => { pTrace.push('writeInputs'); pW++; pRev = 'rev-2'; },
      withLock: fn => fn(), protectLedger: () => {},
      flush: () => { pFlush++; pTrace.push('flush:' + pFlush); },
      now: () => { pTrace.push('now'); return new Date(pClock).toISOString(); }
    });
    const pRes = fin.writePatrimonial({tipo: 'sheet-cantidades', caso_id: 'ptm-gaston-01', escenario_id: 'esc-base', request_id: 'board-ppp-f04b1-p-' + tc.id, revision_esperada: 'rev-1', inputs: {inRenta: 19800}, claim_id: 'wc-p-' + tc.id, execution_id: 'ex-p-' + tc.id, claim_state: 'reserved', claim_expires_at: expIso, payload_hash: hashHex});
    assert.equal(pW, tc.expected, `PPP patrimonial findFence ${tc.id}`);
    assert.equal(pFired, true);
    if (tc.expected === 0) {
      assert.equal(pRes.error, 'write_claim_expired');
      assert.equal(pRes.operation_status, 'expired_before_write');
    } else {
      const idx = pTrace.indexOf('writeInputs');
      assert.equal(pTrace[idx - 1], 'now');
      assert.equal(pTrace[idx - 2], 'findFence');
    }

    // Native volumes
    const vSheets = new Map();
    let vClock = t0 + tc.entryMs, vFlush = 0, vFired = false, vW = 0, vRev = 'rev-v1';
    const vTrace = [];
    const native = {'esc-def': makeVolCol()};
    const vSs = {getSheetByName: n => vSheets.get(n), insertSheet: n => { const s = makeSheet(n, () => { vTrace.push('findFence'); if (vFlush === 2 && !vFired) { vFired = true; vClock += tc.delayMs; } }); vSheets.set(n, s); return s; }};
    const vol = gasCtx.PPPVolumes.createService({
      authorize: () => ({ss: vSs, actor: 'direccion@aurumarquitectos.com', caso_id: 'ptm-ruisenor', type: 'VERTICAL', scenarios: ['esc-def'], can_write: true, can_install: false}),
      revision: () => vRev, readModel: () => ({ok: true, caso_id: 'ptm-ruisenor', revision: vRev, activo: 'esc-def'}),
      readCollection: (_c, sc) => JSON.parse(JSON.stringify(native[sc])), sharedResources: () => [],
      writeDrivers: (_c, desired, commit) => { vTrace.push('writeDrivers'); vW++; native['esc-def'] = {schema: 2, count: desired.count, shared_allocation_mode: desired.shared_allocation_mode, volumes: desired.volumes.map((r, i) => ({id: r.id, values: {...native['esc-def'].volumes[i].values, ...r.values}}))}; vRev = 'rev-v2'; vSheets.get('Volumenes_Operaciones').data[commit.ledger_row - 1][6] = 'applied'; },
      validateWrite: () => true, validateCalculation: () => true,
      withLock: fn => fn(), hash: text => createHash('sha256').update(text).digest('hex'),
      audit: () => {}, protectLedger: () => {},
      flush: () => { vFlush++; vTrace.push('flush:' + vFlush); },
      now: () => { vTrace.push('now'); return new Date(vClock).toISOString(); }
    });
    const dVol = JSON.parse(JSON.stringify(gasCtx.PPPVolumes.project(native['esc-def']))); dVol.volumes[0].values.residential_levels = 13;
    const vRes = vol.write({tipo_desarrollo: 'VERTICAL', caso_id: 'ptm-ruisenor', escenario_id: 'esc-def', request_id: 'board-ppp-f04b1-v-' + tc.id, revision_esperada: 'rev-v1', volumes: dVol, claim_id: 'wc-v-' + tc.id, execution_id: 'ex-v-' + tc.id, claim_state: 'reserved', claim_expires_at: expIso, payload_hash: hashHex});
    assert.equal(vW, tc.expected, `PPP volumes findFence ${tc.id}`);
    assert.equal(vFired, true);
    if (tc.expected === 0) {
      assert.equal(vRes.error, 'write_claim_expired');
      assert.equal(vRes.volume_operation_status, 'expired_before_write');
    } else {
      const idx = vTrace.indexOf('writeDrivers');
      assert.equal(vTrace[idx - 1], 'now');
      assert.equal(vTrace[idx - 2], 'findFence');
    }
  }
});

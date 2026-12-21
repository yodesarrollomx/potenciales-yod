/* Native Sheets transport, schema 2. No financial result is computed in GAS.
 * This public add-on contains no workbook, case, deployment or credential.
 * The existing Portero owns authorization, workbook registry and native formulas.
 */
var PPPVolumes = (function () {
  'use strict';
  var MAX = 16, OPS = 'Volumenes_Operaciones', FENCE = 'Volumenes_Fencing';
  var OP_HEADERS = ['request_id', 'caso_id', 'escenario_id', 'actor', 'base_revision', 'payload_hash', 'estado', 'result_revision', 'receipt_json', 'before_json', 'after_json', 'creado', 'actualizado'];
  var FENCE_HEADERS = ['claim_id', 'execution_id', 'request_id', 'caso_id', 'escenario_id', 'actor', 'base_revision', 'payload_hash', 'estado', 'claim_expires_at', 'fenced_at'];
  // A:U of the native program. Limits below are transport limits, not planning law.
  var DEFINITIONS = [
    ['name', 'Nombre', 'text', null, null, false],
    ['footprint_m2', 'Huella m²', 'number', 0, 1e9, false],
    ['open_courtyard_m2', 'Patio abierto m²', 'number', 0, 1e9, false],
    ['residential_levels', 'Plantas de vivienda', 'integer', 1, 500, false],
    ['units_per_level', 'Viviendas por planta · promedio', 'number', 0, 1e6, false],
    ['units', 'Departamentos', 'integer', 0, null, true],
    ['private_area_per_unit_m2', 'Privado por departamento m²', 'number', 0, 1e9, false],
    ['private_residential_area_m2', 'Vivienda privada m²', 'number', 0, null, true],
    ['built_residential_area_m2', 'Vivienda construida m²', 'number', 0, null, true],
    ['commercial_ground_m2', 'Locales PB m²', 'number', 0, 1e9, false],
    ['ground_services_m2', 'Servicios y pasaje cubierto PB m²', 'number', 0, 1e9, false],
    ['covered_ground_m2', 'PB cubierta m²', 'number', 0, null, true],
    ['gross_area_m2', 'Construcción sobre rasante m²', 'number', 0, null, true],
    ['basement_area_m2', 'Sótano m²', 'number', 0, 1e9, false],
    ['direct_cost', 'Obra directa', 'number', 0, null, true],
    ['construction_start_month', 'Inicio de obra, mes', 'integer', 0, 1200, false],
    ['construction_duration_months', 'Duración de obra, meses', 'integer', 1, 1200, false],
    ['construction_end_month', 'Fin de obra, mes', 'integer', 0, null, true],
    ['sales_start_month', 'Inicio de ventas, mes', 'integer', 0, 1200, false],
    ['presale_months', 'Preventa, meses', 'integer', 1, 1200, false],
    ['delivery_months', 'Entrega, meses', 'integer', 1, 1200, false]
  ];
  function fault(code) { var e = new Error(code); e.code = code; throw e; }
  function plain(value) { return value && Object.prototype.toString.call(value) === '[object Object]'; }
  function exactKeys(value, allowed) {
    if (!plain(value) || Object.keys(value).length !== allowed.length || Object.keys(value).some(function (key) { return allowed.indexOf(key) < 0; })) fault('invalid_payload');
  }
  function identity(value) { if (typeof value !== 'string' || !/^[A-Za-z0-9_.:-]{1,200}$/.test(value)) fault('invalid_identity'); return value; }
  function fields() { return DEFINITIONS.map(function (d) {
    var f = { id: d[0], label: d[1], type: d[2], nullable: d[2] !== 'text', writable: !d[5], derived: d[5] };
    if (d[3] !== null) f.min = d[3]; if (d[4] !== null) f.max = d[4]; if (d[2] !== 'text') f.step = d[0] === 'units_per_level' ? 0.000001 : d[2] === 'integer' ? 1 : 0.01;
    return f;
  }); }
  function normalize(value, canonical) {
    exactKeys(value, ['schema', 'count', 'shared_allocation_mode', 'volumes']);
    if (['preserve', 'built_area'].indexOf(value.shared_allocation_mode) < 0) fault('invalid_allocation_mode');
    if (value.schema !== 2 || !Number.isInteger(value.count) || value.count < 1 || value.count > MAX || !Array.isArray(value.volumes) || value.volumes.length < value.count || value.volumes.length > MAX) fault('invalid_collection');
    var defs = DEFINITIONS.filter(function (d) { return canonical || !d[5]; }), ids = Object.create(null);
    return { schema: 2, count: value.count, shared_allocation_mode: value.shared_allocation_mode, volumes: value.volumes.map(function (row) {
      exactKeys(row, ['id', 'values']);
      var id = identity(row.id); if (ids[id]) fault('duplicate_volume_id'); ids[id] = true;
      exactKeys(row.values, defs.map(function (d) { return d[0]; }));
      var values = {};
      defs.forEach(function (d) {
        var n = row.values[d[0]];
        if (d[2] === 'text') {
          if (typeof n !== 'string' || !n || n !== n.trim() || n.length > 80 || /[\x00-\x1f]/.test(n) || /^[=+@-]/.test(n)) fault('invalid_text');
        } else if (n !== null && (typeof n !== 'number' || !isFinite(n) || (d[3] !== null && n < d[3]) || (d[4] !== null && n > d[4]) || (d[2] === 'integer' && !Number.isInteger(n)))) fault('invalid_quantity');
        values[d[0]] = n;
      });
      return { id: id, values: values };
    }) };
  }
  function project(value) {
    var collection = normalize(value, true);
    return { schema: 2, count: collection.count, shared_allocation_mode: collection.shared_allocation_mode, volumes: collection.volumes.map(function (row) {
      var values = {}; DEFINITIONS.forEach(function (d) { if (!d[5]) values[d[0]] = row.values[d[0]]; }); return { id: row.id, values: values };
    }) };
  }
  function stable(value) {
    if (Array.isArray(value)) return '[' + value.map(stable).join(',') + ']';
    if (plain(value)) return '{' + Object.keys(value).sort().map(function (key) { return JSON.stringify(key) + ':' + stable(value[key]); }).join(',') + '}';
    return JSON.stringify(value);
  }
  function same(a, b) { return stable(a) === stable(b); }
  function table(ss, create) {
    var sheet = ss.getSheetByName(OPS);
    if (!sheet && create) { sheet = ss.insertSheet(OPS); sheet.getRange(1, 1, 1, OP_HEADERS.length).setValues([OP_HEADERS]); }
    if (sheet && !same(sheet.getRange(1, 1, 1, OP_HEADERS.length).getValues()[0], OP_HEADERS)) fault('schema_conflict');
    return sheet;
  }
  function fenceTable(ss, create) {
    var sheet = ss.getSheetByName(FENCE);
    if (!sheet && create) { sheet = ss.insertSheet(FENCE); sheet.getRange(1, 1, 1, FENCE_HEADERS.length).setValues([FENCE_HEADERS]); }
    if (sheet && !same(sheet.getRange(1, 1, 1, FENCE_HEADERS.length).getValues()[0], FENCE_HEADERS)) fault('schema_conflict');
    return sheet;
  }
  function requestIdentity(d) { if (!plain(d)) fault('invalid_payload'); return { caso_id: identity(d.caso_id), escenario_id: identity(d.escenario_id), request_id: identity(d.request_id) }; }
  function createService(host) {
    ['authorize', 'revision', 'readModel', 'readCollection', 'sharedResources', 'writeDrivers', 'validateWrite', 'withLock', 'hash', 'audit', 'protectLedger', 'flush'].forEach(function (key) { if (typeof host[key] !== 'function') fault('missing_host_' + key); });
    function now() { return host.now ? host.now() : new Date().toISOString(); }
    function isFrozenEntry(entry) {
      if (!entry || typeof entry !== 'object' || Array.isArray(entry)) return false;
      if (entry.frozen === true || entry.congelado === true || entry.read_only === true || entry.readOnly === true || entry.archived === true || entry.archivado === true) return true;
      var status = typeof entry.estado === 'string' ? entry.estado : (typeof entry.status === 'string' ? entry.status : '');
      return /^(frozen|congelado|read_only|readonly|archived|archivado)$/i.test(status.trim());
    }
    function isScenarioFrozen(ctx, scenarioId) {
      if (!ctx) return false;
      if (isFrozenEntry(ctx)) return true;
      if (scenarioId) {
        if (Array.isArray(ctx.frozen_scenarios) && ctx.frozen_scenarios.indexOf(scenarioId) >= 0) return true;
        if (Array.isArray(ctx.read_only_scenarios) && ctx.read_only_scenarios.indexOf(scenarioId) >= 0) return true;
        if (Array.isArray(ctx.archived_scenarios) && ctx.archived_scenarios.indexOf(scenarioId) >= 0) return true;
        if (ctx.scenario_meta && isFrozenEntry(ctx.scenario_meta[scenarioId])) return true;
        if (ctx.scenario && (!ctx.scenario.id || ctx.scenario.id === scenarioId) && isFrozenEntry(ctx.scenario)) return true;
        if (typeof host.isScenarioFrozen === 'function' && host.isScenarioFrozen(ctx, scenarioId) === true) return true;
      }
      return false;
    }
    function context(d, intent) {
      var ctx = host.authorize(d, intent);
      if (!ctx || !ctx.ss || !ctx.actor || ctx.caso_id !== d.caso_id || ctx.type !== 'VERTICAL' || !Array.isArray(ctx.scenarios) || ctx.scenarios.indexOf(d.escenario_id) < 0) fault('access_denied');
      if ((intent === 'write' || intent === 'install') && isScenarioFrozen(ctx, d.escenario_id)) fault('escenario_congelado');
      if (intent === 'write' && ctx.can_write !== true) fault('access_denied');
      if (intent === 'install' && ctx.can_install !== true) fault('owner_required');
      ctx.scenario_id = d.escenario_id; return ctx;
    }
    function opFind(ss, id, actor, allowAnyActor) {
      var sheet = table(ss, false), data = sheet && sheet.getLastRow() > 1 ? sheet.getRange(2, 1, sheet.getLastRow() - 1, OP_HEADERS.length).getValues() : [], matches = [];
      data.forEach(function (r, i) { if (String(r[0]) === id.request_id) matches.push({ sheet: sheet, row: i + 2, value: r }); });
      if (matches.length > 1) fault('duplicate_operation');
      var op = matches[0];
      if (op && (op.value[1] !== id.caso_id || op.value[2] !== id.escenario_id)) fault('request_context_mismatch');
      if (op && !allowAnyActor && op.value[3] !== actor) fault('request_actor_mismatch');
      return op || null;
    }
    function fenceRows(ss) {
      if (!ss) return [];
      var sheet = fenceTable(ss, false);
      if (!sheet || sheet.getLastRow() <= 1) return [];
      var data = sheet.getRange(2, 1, sheet.getLastRow() - 1, FENCE_HEADERS.length).getValues();
      return data.map(function (r, i) { return { sheet: sheet, row: i + 2, value: r }; });
    }
    function findFence(ss, claimId, executionId) {
      var rows = fenceRows(ss), found = null;
      rows.forEach(function (entry) {
        var cMatch = claimId && String(entry.value[0]) === claimId;
        var eMatch = executionId && String(entry.value[1]) === executionId;
        if (cMatch || eMatch) {
          if (!found || entry.value[8] === 'fenced') found = entry;
        }
      });
      return found;
    }
    function findFenceByRequest(ss, requestId) {
      var rows = fenceRows(ss), found = null;
      rows.forEach(function (entry) {
        if (String(entry.value[2]) === requestId) found = entry;
      });
      return found;
    }
    function recordFence(ctx, entry) {
      var sheet = fenceTable(ctx.ss, true);
      host.protectLedger(ctx, sheet);
      var existing = findFence(ctx.ss, entry.claim_id, entry.execution_id);
      if (existing) {
        if (existing.value[8] === 'fenced' && entry.estado !== 'fenced') fault('write_claim_fenced');
        if (existing.value[8] === 'confirmed' && entry.estado === 'fenced') return existing;
        existing.value[8] = entry.estado;
        if (entry.fenced_at) existing.value[10] = entry.fenced_at;
        existing.sheet.getRange(existing.row, 1, 1, FENCE_HEADERS.length).setValues([existing.value]);
        host.flush();
        return existing;
      }
      var row = [entry.claim_id, entry.execution_id, entry.request_id, entry.caso_id, entry.escenario_id, entry.actor, entry.base_revision, entry.payload_hash, entry.estado, entry.claim_expires_at, entry.fenced_at || ''];
      sheet.appendRow(row);
      host.flush();
      return { sheet: sheet, row: sheet.getLastRow(), value: row };
    }
    function timingSafeEqualHex(a, b) {
      if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length || a.length === 0) return false;
      var diff = 0;
      for (var i = 0; i < a.length; i++) diff |= (a.charCodeAt(i) ^ b.charCodeAt(i));
      return diff === 0;
    }
    function historicalCollectionFromDrivers(desired) {
      var defs = DEFINITIONS;
      return {
        schema: 2,
        count: desired.count,
        shared_allocation_mode: desired.shared_allocation_mode,
        volumes: desired.volumes.map(function (row) {
          var values = {};
          defs.forEach(function (d) { values[d[0]] = d[5] ? null : row.values[d[0]]; });
          return { id: row.id, values: values };
        })
      };
    }
    function validAppliedProof(op, desired) {
      if (!op || !op.value || op.value[6] !== 'applied' || !op.value[8]) return false;
      var proof;
      try { proof = JSON.parse(op.value[8]); } catch (e) { return false; }
      if (!plain(proof) || proof.schema !== 1) return false;
      if (proof.request_id !== op.value[0] || proof.caso_id !== op.value[1] || proof.escenario_id !== op.value[2] || proof.actor !== op.value[3] || proof.base_revision !== op.value[4] || proof.payload_hash !== op.value[5]) return false;
      return proof.desired_hash === host.hash(stable(desired));
    }
    function validateAgentWriteClaim(d, ctx, id) {
      var isAgent = !!(d.write_claim || d.claim_id !== undefined || d.execution_id !== undefined || d.claim_state !== undefined || d.claim_expires_at !== undefined || d.claim_signature !== undefined || (plain(d.write_claim) && d.write_claim.claim_signature !== undefined) || d.worker_key !== undefined || ctx.worker_key !== undefined || ctx.require_signed_claim === true || ctx.is_agent === true || /^board-/.test(String(id.request_id || '')));
      if (!isAgent) return null;
      var wc = plain(d.write_claim) ? d.write_claim : d;
      if (wc.claim_state !== 'reserved') fault('human_approval_unverified');
      var claimId = identity(wc.claim_id), executionId = identity(wc.execution_id);
      if (wc.proposal_id !== undefined && wc.proposal_id !== id.request_id) fault('human_approval_unverified');
      if (d.proposal_id !== undefined && d.proposal_id !== id.request_id) fault('human_approval_unverified');
      if (d.claim_id !== undefined && d.claim_id !== claimId) fault('human_approval_unverified');
      if (d.execution_id !== undefined && d.execution_id !== executionId) fault('human_approval_unverified');
      var proposalHash = typeof wc.payload_hash === 'string' ? wc.payload_hash : (typeof d.payload_hash === 'string' ? d.payload_hash : '');
      if (!/^[a-f0-9]{64}$/.test(proposalHash)) fault('payload_hash_mismatch');
      if (d.payload_hash !== undefined && d.payload_hash !== proposalHash) fault('payload_hash_mismatch');
      var expIso = wc.claim_expires_at, expMs = typeof expIso === 'string' ? Date.parse(expIso) : NaN;
      if (!isFinite(expMs)) fault('human_approval_unverified');
      var nowMs = Date.parse(now());
      if (!isFinite(nowMs) || nowMs >= expMs) fault('write_claim_expired');
      var sig = typeof wc.claim_signature === 'string' ? wc.claim_signature : (typeof d.claim_signature === 'string' ? d.claim_signature : '');
      var mutHash = typeof wc.mutation_hash === 'string' ? wc.mutation_hash : (typeof d.mutation_hash === 'string' ? d.mutation_hash : '');
      var enforceSig = !!(typeof host.verifyClaimSignature === 'function' || typeof host.hmacSha256Hex === 'function' || ctx.worker_key || ctx.require_signed_claim === true || wc.claim_signature !== undefined || d.claim_signature !== undefined);
      if (enforceSig) {
        if (!/^[a-f0-9]{64}$/.test(sig)) fault('write_claim_signature_invalid');
        var desiredNorm = normalize(d.volumes, false);
        var expectedMutHash = host.hash(stable(desiredNorm));
        if (mutHash && mutHash !== expectedMutHash) fault('payload_hash_mismatch');
        var sigPayload = 'yod-wclaim-v1.' + stable({ base_revision: d.revision_esperada, caso_id: id.caso_id, claim_expires_at: expIso, claim_id: claimId, escenario_id: id.escenario_id, execution_id: executionId, mutation_hash: expectedMutHash, payload_hash: proposalHash, proposal_id: id.request_id });
        if (typeof host.verifyClaimSignature === 'function') {
          if (host.verifyClaimSignature(sigPayload, sig, ctx) !== true) fault('write_claim_signature_invalid');
        } else if (typeof host.hmacSha256Hex === 'function' && ctx.worker_key) {
          if (!timingSafeEqualHex(host.hmacSha256Hex(ctx.worker_key, sigPayload), sig)) fault('write_claim_signature_invalid');
        } else {
          fault('write_claim_signature_invalid');
        }
        mutHash = expectedMutHash;
      }
      var priorFence = findFence(ctx.ss, claimId, executionId);
      if (priorFence && priorFence.value[8] === 'fenced') fault('write_claim_fenced');
      return { claim_id: claimId, execution_id: executionId, request_id: id.request_id, caso_id: id.caso_id, escenario_id: id.escenario_id, actor: ctx.actor, base_revision: d.revision_esperada, payload_hash: proposalHash, claim_expires_at: expIso, claim_signature: sig || null, mutation_hash: mutHash || null };
    }
    function opUpdate(op, revision, receipt) {
      op.value[6] = 'confirmed'; op.value[7] = revision; op.value[8] = JSON.stringify(receipt); op.value[12] = now();
      op.sheet.getRange(op.row, 1, 1, OP_HEADERS.length).setValues([op.value]); host.flush();
    }
    function rejected(op) {
      var result = { ok: false, error: 'operation_rejected', request_id: op.value[0], volume_operation_status: 'rejected' };
      if (op.value[8]) result.volume_rejection = JSON.parse(op.value[8]); return result;
    }
    function rejectPrewrite(ctx, id, base, payload, desired, before, code) {
      var allowed = ['revision_conflict', 'active_driver_missing', 'protected_native_driver', 'native_formula_missing', 'native_formula_manifest_changed', 'native_geometry_conflict', 'native_horizon_conflict', 'shared_allocation_requires_reconciliation', 'volume_identity_conflict'];
      if (allowed.indexOf(code) < 0) fault(code);
      var stamp = now(), evidence = { request_id: id.request_id, caso_id: id.caso_id, escenario_id: id.escenario_id, base_revision: base, actor: ctx.actor, payload_hash: payload, stage: 'prewrite', write_attempted: false, error: code, rejected_at: stamp };
      var ledger = table(ctx.ss, true); host.protectLedger(ctx, ledger);
      var record = [id.request_id, id.caso_id, id.escenario_id, ctx.actor, base, payload, 'rejected', '', JSON.stringify(evidence), JSON.stringify(before || null), JSON.stringify(desired), stamp, stamp];
      ledger.appendRow(record); host.flush();
      host.audit({ action: 'reject-volume-prewrite', actor: ctx.actor, caso_id: ctx.caso_id, escenario_id: id.escenario_id, request_id: id.request_id, base_revision: base, payload_hash: payload, error: code, write_attempted: false });
      return rejected({ value: record });
    }
    function enrich(ctx, model) {
      if (!model || model.ok !== true || String(model.caso_id) !== ctx.caso_id) fault('invalid_model_readback');
      model.volumes_by_scenario = {};
      ctx.scenarios.forEach(function (scenario) { var collection = host.readCollection(ctx, scenario); if (collection) model.volumes_by_scenario[scenario] = normalize(collection, true); });
      var installed = !!model.volumes_by_scenario[ctx.scenario_id];
      model.capabilities = model.capabilities || {};
      var resources = host.sharedResources(ctx);
      if (!Array.isArray(resources) || resources.length > 128) fault('invalid_shared_resources');
      var ids = Object.create(null);
      resources = resources.map(function (resource) {
        exactKeys(resource, ['id', 'label']); var id = identity(resource.id), label = resource.label;
        if (ids[id] || typeof label !== 'string' || !label || label !== label.trim() || label.length > 160 || /[\x00-\x1f]/.test(label)) fault('invalid_shared_resources');
        ids[id] = true; return { id: id, label: label };
      });
      var scenarioEntry = Array.isArray(model.escenarios) ? model.escenarios.filter(function (e) { return e && e.id === ctx.scenario_id; })[0] : null;
      var frozen = isScenarioFrozen(ctx, ctx.scenario_id) || isFrozenEntry(model) || isFrozenEntry(scenarioEntry) || (Array.isArray(model.frozen_scenarios) && model.frozen_scenarios.indexOf(ctx.scenario_id) >= 0) || (Array.isArray(model.read_only_scenarios) && model.read_only_scenarios.indexOf(ctx.scenario_id) >= 0) || (Array.isArray(model.archived_scenarios) && model.archived_scenarios.indexOf(ctx.scenario_id) >= 0);
      model.capabilities.volumes = { schema: 2, read: installed, write: installed && ctx.can_write === true && !frozen, max_volumes: MAX, fields: fields(), allocation_modes: ['preserve', 'built_area'], shared_resources: resources };
      return model;
    }
    function response(ctx, receipt) {
      var model = enrich(ctx, host.readModel(ctx));
      if (receipt && model.revision !== receipt.result_revision) { model.volume_receipt = receipt; model.volume_receipt_status = 'superseded'; return model; }
      if (receipt && !same(model.volumes_by_scenario[receipt.escenario_id], receipt.volumes)) fault('invalid_receipt_readback');
      if (receipt) model.volume_receipt = receipt; return model;
    }
    function finish(ctx, op, allowSupersededRecovery) {
      var fresh = op.sheet.getRange(op.row, 1, 1, OP_HEADERS.length).getValues()[0];
      if (!same(fresh.slice(0, 6), op.value.slice(0, 6))) fault('operation_marker_mismatch');
      op.value = fresh;
      // Equality alone cannot prove this request committed. The applied marker
      // must have committed atomically with drivers/IDs/count in the same batch.
      if (fresh[6] !== 'applied') return { ok: false, error: 'operation_pending', request_id: fresh[0] };
      var desired = normalize(JSON.parse(op.value[10]), false);
      var actualRaw = host.readCollection(ctx, op.value[2]);
      var actual = actualRaw ? normalize(actualRaw, true) : null;
      var revision = host.revision(ctx.ss);
      var matchesDesired = actual && same(project(actual), desired);
      if (!matchesDesired) {
        if (!allowSupersededRecovery || !validAppliedProof(op, desired)) {
          return { ok: false, error: 'operation_pending', request_id: op.value[0] };
        }
        var historical = historicalCollectionFromDrivers(desired);
        var histReceipt = { request_id: op.value[0], caso_id: ctx.caso_id, escenario_id: op.value[2], base_revision: op.value[4], result_revision: revision, volumes: historical, calculated: false, recovered_superseded: true };
        var histResult = response(ctx, histReceipt);
        host.audit({ action: 'sheet-volumes', actor: op.value[3], caso_id: ctx.caso_id, escenario_id: op.value[2], request_id: op.value[0], base_revision: op.value[4], result_revision: revision, before: JSON.parse(op.value[9]), after: historical, state: 'confirmed', recovered_superseded: true });
        opUpdate(op, revision, histReceipt);
        var hFence = findFenceByRequest(ctx.ss, op.value[0]);
        if (hFence && hFence.value[8] === 'active') {
          hFence.value[8] = 'confirmed';
          hFence.sheet.getRange(hFence.row, 1, 1, FENCE_HEADERS.length).setValues([hFence.value]);
          host.flush();
        }
        return histResult;
      }
      // The host verifies current native formula hashes, protected cells, explicit
      // typology reconciliation, shared allocations and monthly parity sentinels.
      var calculated = typeof host.validateCalculation === 'function' && host.validateCalculation(ctx, actual) === true;
      var receipt = { request_id: op.value[0], caso_id: ctx.caso_id, escenario_id: op.value[2], base_revision: op.value[4], result_revision: revision, volumes: actual, calculated: calculated };
      var result = response(ctx, receipt);
      if (!result.ok || result.volume_receipt_status === 'superseded') {
        if (!allowSupersededRecovery || !validAppliedProof(op, desired)) fault('revision_changed');
        receipt.recovered_superseded = true;
      }
      host.audit({ action: 'sheet-volumes', actor: op.value[3], caso_id: ctx.caso_id, escenario_id: op.value[2], request_id: op.value[0], base_revision: op.value[4], result_revision: revision, before: JSON.parse(op.value[9]), after: actual, state: 'confirmed' });
      opUpdate(op, revision, receipt);
      var fenceEntry = findFenceByRequest(ctx.ss, op.value[0]);
      if (fenceEntry && fenceEntry.value[8] === 'active') {
        fenceEntry.value[8] = 'confirmed';
        fenceEntry.sheet.getRange(fenceEntry.row, 1, 1, FENCE_HEADERS.length).setValues([fenceEntry.value]);
        host.flush();
      }
      return result;
    }
    function checkAgentClaimPreWrite(d, ctx, id, agentClaim) {
      if (!agentClaim) return null;
      var wc = plain(d.write_claim) ? d.write_claim : d;
      if (wc.claim_state !== 'reserved') return 'human_approval_unverified';
      if (wc.claim_id !== agentClaim.claim_id || wc.execution_id !== agentClaim.execution_id) return 'human_approval_unverified';
      if (wc.proposal_id !== undefined && wc.proposal_id !== id.request_id) return 'human_approval_unverified';
      if (d.proposal_id !== undefined && d.proposal_id !== id.request_id) return 'human_approval_unverified';
      if (d.claim_id !== undefined && d.claim_id !== agentClaim.claim_id) return 'human_approval_unverified';
      if (d.execution_id !== undefined && d.execution_id !== agentClaim.execution_id) return 'human_approval_unverified';
      var proposalHash = typeof wc.payload_hash === 'string' ? wc.payload_hash : (typeof d.payload_hash === 'string' ? d.payload_hash : '');
      if (proposalHash !== agentClaim.payload_hash) return 'payload_hash_mismatch';
      var fence = findFence(ctx.ss, agentClaim.claim_id, agentClaim.execution_id);
      if (fence && fence.value[8] === 'fenced') return 'write_claim_fenced';
      var expMs = Date.parse(agentClaim.claim_expires_at), nowMs = Date.parse(now());
      if (!isFinite(expMs) || !isFinite(nowMs) || nowMs >= expMs) return 'write_claim_expired';
      return null;
    }
    function guarded(fn) { try { return host.withLock(fn); } catch (e) { return { ok: false, error: e.code || 'operation_pending' }; } }
    function write(d) { return guarded(function () {
      var id = requestIdentity(d), ctx = context(d, 'write');
      if (d.tipo_desarrollo !== 'VERTICAL' || typeof d.revision_esperada !== 'string' || !d.revision_esperada) fault('invalid_request');
      var agentClaim = validateAgentWriteClaim(d, ctx, id);
      var desired = normalize(d.volumes, false), payload = host.hash(stable({ actor: ctx.actor, caso_id: id.caso_id, escenario_id: id.escenario_id, base_revision: d.revision_esperada, volumes: desired })), old = opFind(ctx.ss, id, ctx.actor), reuseOp = null;
      if (old) {
        if (old.value[5] !== payload) fault('request_payload_mismatch');
        if (old.value[6] === 'confirmed') return response(ctx, JSON.parse(old.value[8]));
        if (old.value[6] === 'rejected') return rejected(old);
        if (old.value[6] === 'expired_before_write') {
          var prevMeta = old.value[8] ? JSON.parse(old.value[8]) : null;
          if (!agentClaim || (prevMeta && (agentClaim.claim_id === prevMeta.claim_id || agentClaim.execution_id === prevMeta.execution_id))) fault('write_claim_fenced');
          reuseOp = old;
        } else {
          return { ok: false, error: 'operation_pending', request_id: id.request_id }; // no replay
        }
      }
      if (host.revision(ctx.ss) !== d.revision_esperada) return rejectPrewrite(ctx, id, d.revision_esperada, payload, desired, null, 'revision_conflict');
      var before = normalize(host.readCollection(ctx, id.escenario_id), true);
      if (desired.volumes.length < before.volumes.length || before.volumes.some(function (v, i) { return desired.volumes[i].id !== v.id; })) return rejectPrewrite(ctx, id, d.revision_esperada, payload, desired, before, 'volume_identity_conflict');
      try { if (host.validateWrite(ctx, before, desired) !== true) fault('unsupported_volume_edit'); }
      catch (preflight) { return rejectPrewrite(ctx, id, d.revision_esperada, payload, desired, before, preflight.code || 'unsupported_volume_edit'); }
      if (agentClaim) recordFence(ctx, { claim_id: agentClaim.claim_id, execution_id: agentClaim.execution_id, request_id: agentClaim.request_id, caso_id: agentClaim.caso_id, escenario_id: agentClaim.escenario_id, actor: agentClaim.actor, base_revision: agentClaim.base_revision, payload_hash: agentClaim.payload_hash, estado: 'active', claim_expires_at: agentClaim.claim_expires_at, fenced_at: '' });
      var ledger = table(ctx.ss, true), stamp = now(); host.protectLedger(ctx, ledger);
      var record = [id.request_id, id.caso_id, id.escenario_id, ctx.actor, d.revision_esperada, payload, 'pending', '', '', JSON.stringify(before), JSON.stringify(desired), reuseOp ? reuseOp.value[11] : stamp, stamp];
      var op;
      if (reuseOp) {
        ledger.getRange(reuseOp.row, 1, 1, OP_HEADERS.length).setValues([record]);
        op = { sheet: ledger, row: reuseOp.row, value: record };
      } else {
        ledger.appendRow(record);
        op = { sheet: ledger, row: ledger.getLastRow(), value: record };
      }
      host.flush();
      // FINAL-04B: mandatory fresh now() + identity + fencing re-check AFTER final pre-write flush and BEFORE host.writeDrivers().
      if (agentClaim) {
        var preWriteErr = checkAgentClaimPreWrite(d, ctx, id, agentClaim);
        if (preWriteErr) {
          var abortStamp = now();
          var abortEvidence = { request_id: id.request_id, caso_id: id.caso_id, escenario_id: id.escenario_id, base_revision: d.revision_esperada, actor: ctx.actor, payload_hash: agentClaim.payload_hash, claim_id: agentClaim.claim_id, execution_id: agentClaim.execution_id, stage: 'prewrite', write_attempted: false, error: preWriteErr, aborted_at: abortStamp };
          op.value[6] = 'expired_before_write'; op.value[8] = JSON.stringify(abortEvidence); op.value[12] = abortStamp;
          op.sheet.getRange(op.row, 1, 1, OP_HEADERS.length).setValues([op.value]);
          recordFence(ctx, { claim_id: agentClaim.claim_id, execution_id: agentClaim.execution_id, request_id: agentClaim.request_id, caso_id: agentClaim.caso_id, escenario_id: agentClaim.escenario_id, actor: agentClaim.actor, base_revision: agentClaim.base_revision, payload_hash: agentClaim.payload_hash, estado: 'fenced', claim_expires_at: agentClaim.claim_expires_at, fenced_at: abortStamp });
          host.flush();
          return { ok: false, error: preWriteErr, request_id: id.request_id, volume_operation_status: 'expired_before_write' };
        }
      }
      // Durable reservation precedes any driver write. Native formulas are NEVER
      // sent by the client, overwritten, rolled back or retried on uncertainty.
      try { host.writeDrivers(ctx, desired, { request_id: id.request_id, actor: ctx.actor, payload_hash: payload, ledger_sheet_id: ledger.getSheetId(), ledger_row: op.row }); }
      catch (e) {
        // Only an authoritative atomic API rejection can prove no commit. A
        // network failure, timeout or ordinary thrown exception stays uncertain.
        if (e && e.definitely_not_committed === true) {
          op.value[6] = 'rejected'; op.value[12] = now();
          op.sheet.getRange(op.row, 1, 1, OP_HEADERS.length).setValues([op.value]); host.flush();
          return rejected(op);
        }
        throw e;
      }
      host.flush(); return finish(ctx, op, false);
    }); }
    function receipt(d) { return guarded(function () {
      var id = requestIdentity(d), ctx = context(d, 'read'), op = opFind(ctx.ss, id, ctx.actor);
      if (!op) return { ok: false, error: 'receipt_not_found', request_id: id.request_id };
      if (op.value[6] === 'confirmed') return response(ctx, JSON.parse(op.value[8]));
      if (op.value[6] === 'rejected') return rejected(op);
      if (op.value[6] === 'expired_before_write') return { ok: false, error: 'write_claim_expired', request_id: op.value[0], volume_operation_status: 'expired_before_write' };
      return finish(ctx, op, true); // readback only, no driver write
    }); }
    function reconcileClaim(d) { return guarded(function () {
      if (!plain(d)) fault('invalid_payload');
      var casoId = identity(d.caso_id || d.board_case_id);
      var escenarioId = identity(d.escenario_id || d.scenario_id);
      var requestId = identity(d.request_id || d.proposal_id);
      var caseId = identity(d.case_id || casoId);
      var claimId = identity(d.claim_id);
      var executionId = identity(d.execution_id);
      var baseVersion = typeof d.base_version === 'string' && d.base_version ? d.base_version : fault('invalid_request');
      var payloadHash = typeof d.payload_hash === 'string' && /^[a-f0-9]{64}$/.test(d.payload_hash) ? d.payload_hash : fault('payload_hash_mismatch');
      var expIso = d.claim_expires_at, expMs = typeof expIso === 'string' ? Date.parse(expIso) : NaN;
      if (!isFinite(expMs)) fault('invalid_request');
      var authReq = Object.assign({}, d, { caso_id: casoId, escenario_id: escenarioId, request_id: requestId });
      var ctx = context(authReq, 'read');
      var fetchedAt = now(), nowMs = Date.parse(fetchedAt), currentRev = host.revision(ctx.ss);
      var baseReply = {
        ok: true, authoritative: true, recurso: 'sheet-volumes-receipt',
        case_id: caseId, caso_id: casoId, board_case_id: casoId,
        escenario_id: escenarioId, scenario_id: escenarioId,
        request_id: requestId, proposal_id: requestId,
        claim_id: claimId, execution_id: executionId,
        base_version: baseVersion, payload_hash: payloadHash,
        current_revision: currentRev, fetched_at: fetchedAt
      };
      var op = opFind(ctx.ss, { caso_id: casoId, escenario_id: escenarioId, request_id: requestId }, ctx.actor, true);
      var fenceEntry = findFence(ctx.ss, claimId, executionId) || findFenceByRequest(ctx.ss, requestId);
      if (op) {
        if (op.value[4] !== baseVersion) return Object.assign({}, baseReply, { status: 'uncertain', reason: 'base_version_mismatch' });
        if (fenceEntry && fenceEntry.value[7] && fenceEntry.value[7] !== payloadHash) return Object.assign({}, baseReply, { status: 'uncertain', reason: 'payload_hash_mismatch' });
        if (op.value[6] === 'confirmed') {
          var rec = op.value[8] ? JSON.parse(op.value[8]) : null;
          var rev = (rec && rec.result_revision) || op.value[7] || '';
          if (!rev) return Object.assign({}, baseReply, { status: 'uncertain', reason: 'missing_result_revision' });
          return Object.assign({}, baseReply, { status: 'applied', applied: true, result_revision: rev });
        }
        if (op.value[6] === 'applied') {
          var settled = finish(ctx, op, true);
          if (settled && settled.ok === true && settled.volume_receipt && settled.volume_receipt.result_revision) {
            return Object.assign({}, baseReply, { status: 'applied', applied: true, result_revision: settled.volume_receipt.result_revision });
          }
          return Object.assign({}, baseReply, { status: 'uncertain', reason: 'operation_pending' });
        }
        if (op.value[6] === 'rejected' || op.value[6] === 'expired_before_write') {
          if (currentRev !== baseVersion) return Object.assign({}, baseReply, { status: 'uncertain', reason: 'revision_changed' });
          if (!isFinite(nowMs) || nowMs <= expMs) return Object.assign({}, baseReply, { status: 'not_applied', applied: false, fenced: false });
          recordFence(ctx, { claim_id: claimId, execution_id: executionId, request_id: requestId, caso_id: casoId, escenario_id: escenarioId, actor: ctx.actor, base_revision: baseVersion, payload_hash: payloadHash, estado: 'fenced', claim_expires_at: expIso, fenced_at: fetchedAt });
          return Object.assign({}, baseReply, { status: 'not_applied', applied: false, fenced: true, fenced_claim_id: claimId, fenced_execution_id: executionId, fenced_at: fetchedAt });
        }
        return Object.assign({}, baseReply, { status: 'uncertain', reason: 'operation_pending' });
      }
      if (currentRev !== baseVersion) return Object.assign({}, baseReply, { status: 'uncertain', reason: 'revision_changed' });
      if (!isFinite(nowMs) || nowMs <= expMs) return Object.assign({}, baseReply, { status: 'not_applied', applied: false, fenced: false });
      recordFence(ctx, { claim_id: claimId, execution_id: executionId, request_id: requestId, caso_id: casoId, escenario_id: escenarioId, actor: ctx.actor, base_revision: baseVersion, payload_hash: payloadHash, estado: 'fenced', claim_expires_at: expIso, fenced_at: fetchedAt });
      return Object.assign({}, baseReply, { status: 'not_applied', applied: false, fenced: true, fenced_claim_id: claimId, fenced_execution_id: executionId, fenced_at: fetchedAt });
    }); }
    function read(d) { return guarded(function () { return response(context(d, 'read')); }); }
    function install(d, manifest) { return guarded(function () {
      var ctx = context(d, 'install');
      if (!manifest || manifest.schema !== 2 || !manifest.model_revision || !manifest.reference || !manifest.reason || !manifest.test || !manifest.expected_formula_hash || !manifest.template_id || !manifest.reservation_id) fault('invalid_install_manifest');
      if (host.revision(ctx.ss) !== d.revision_esperada) fault('revision_conflict');
      if (typeof host.installProgram !== 'function') fault('native_factory_unavailable');
      // Only an owner-side, versioned manifest may supply ranges/formulas. The
      // installer must preserve an existing program and verify a one-body factory
      // independently; it must not turn an existing three-body case into one.
      return host.installProgram(ctx, manifest);
    }); }
    return { write: write, receipt: receipt, reconcileClaim: reconcileClaim, read: read, install: install };
  }
  return { createService: createService, normalize: normalize, project: project, stable: stable, fields: fields, maxVolumes: MAX };
}());

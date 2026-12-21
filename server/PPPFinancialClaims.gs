/* Durable financial receipt & claim-fencing ledger for Portero / Sheets (D-05: 0 external DBs).
 * Implements sheet-cantidades-receipt, durable Cantidades_Operaciones + Cantidades_Fencing tabs,
 * and unified reconcileBoardWrite dispatch for sheet-cantidades-receipt and sheet-volumes-receipt.
 */
var PPPFinancialClaims = (function () {
  'use strict';
  var OPS = 'Cantidades_Operaciones';
  var FENCE = 'Cantidades_Fencing';
  var OP_HEADERS = ['request_id', 'caso_id', 'escenario_id', 'actor', 'base_revision', 'payload_hash', 'estado', 'result_revision', 'claim_id', 'execution_id', 'inputs_json', 'creado', 'actualizado'];
  var FENCE_HEADERS = ['claim_id', 'execution_id', 'request_id', 'caso_id', 'escenario_id', 'actor', 'base_revision', 'payload_hash', 'estado', 'claim_expires_at', 'fenced_at'];

  function fault(code) { var e = new Error(code); e.code = code; throw e; }
  function plain(value) { return value && Object.prototype.toString.call(value) === '[object Object]'; }
  function identity(value) { if (typeof value !== 'string' || !/^[A-Za-z0-9_.:-]{1,200}$/.test(value)) fault('invalid_identity'); return value; }
  function stable(value) {
    if (Array.isArray(value)) return '[' + value.map(stable).join(',') + ']';
    if (plain(value)) return '{' + Object.keys(value).sort().map(function (key) { return JSON.stringify(key) + ':' + stable(value[key]); }).join(',') + '}';
    return JSON.stringify(value);
  }
  function same(a, b) { return stable(a) === stable(b); }

  function table(ss, name, headers, create) {
    if (!ss) return null;
    var sheet = ss.getSheetByName(name);
    if (!sheet && create) { sheet = ss.insertSheet(name); sheet.getRange(1, 1, 1, headers.length).setValues([headers]); }
    if (sheet && !same(sheet.getRange(1, 1, 1, headers.length).getValues()[0], headers)) fault('schema_conflict');
    return sheet;
  }

  function createService(host) {
    ['authorize', 'revision', 'readModel', 'writeInputs', 'withLock', 'protectLedger', 'flush'].forEach(function (key) {
      if (typeof host[key] !== 'function') fault('missing_host_' + key);
    });
    function now() { return host.now ? host.now() : new Date().toISOString(); }
    function guarded(fn) { try { return host.withLock(fn); } catch (e) { return { ok: false, error: e.code || 'operation_pending' }; } }

    function timingSafeEqualHex(a, b) {
      if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length || a.length === 0) return false;
      var diff = 0;
      for (var i = 0; i < a.length; i++) diff |= (a.charCodeAt(i) ^ b.charCodeAt(i));
      return diff === 0;
    }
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
      if (!ctx || !ctx.ss || !ctx.actor || ctx.caso_id !== d.caso_id) fault('access_denied');
      if ((intent === 'write' || intent === 'install') && isScenarioFrozen(ctx, d.escenario_id)) fault('escenario_congelado');
      if (intent === 'write' && ctx.can_write !== true) fault('access_denied');
      return ctx;
    }

    function opFind(ss, requestId, casoId, escenarioId) {
      var sheet = table(ss, OPS, OP_HEADERS, false);
      if (!sheet || sheet.getLastRow() <= 1) return null;
      var data = sheet.getRange(2, 1, sheet.getLastRow() - 1, OP_HEADERS.length).getValues(), matches = [];
      data.forEach(function (r, i) { if (String(r[0]) === requestId) matches.push({ sheet: sheet, row: i + 2, value: r }); });
      if (matches.length > 1) fault('duplicate_operation');
      var op = matches[0];
      if (op && (op.value[1] !== casoId || op.value[2] !== escenarioId)) fault('request_context_mismatch');
      return op || null;
    }

    function fenceRows(ss) {
      var sheet = table(ss, FENCE, FENCE_HEADERS, false);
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
      rows.forEach(function (entry) { if (String(entry.value[2]) === requestId) found = entry; });
      return found;
    }

    function recordFence(ctx, entry) {
      var sheet = table(ctx.ss, FENCE, FENCE_HEADERS, true);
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

    function validateAgentWriteClaim(d, ctx, casoId, escenarioId, requestId) {
      var isAgent = !!(d.write_claim || d.claim_id !== undefined || d.execution_id !== undefined || d.claim_state !== undefined || d.claim_expires_at !== undefined || d.claim_signature !== undefined || (plain(d.write_claim) && d.write_claim.claim_signature !== undefined) || d.worker_key !== undefined || ctx.worker_key !== undefined || ctx.require_signed_claim === true || ctx.is_agent === true || /^board-/.test(String(requestId || '')));
      if (!isAgent) return null;
      var wc = plain(d.write_claim) ? d.write_claim : d;
      if (wc.claim_state !== 'reserved') fault('human_approval_unverified');
      var claimId = identity(wc.claim_id), executionId = identity(wc.execution_id);
      if (wc.proposal_id !== undefined && wc.proposal_id !== requestId) fault('human_approval_unverified');
      if (d.proposal_id !== undefined && d.proposal_id !== requestId) fault('human_approval_unverified');
      if (d.claim_id !== undefined && d.claim_id !== claimId) fault('human_approval_unverified');
      if (d.execution_id !== undefined && d.execution_id !== executionId) fault('human_approval_unverified');
      var payloadHash = typeof wc.payload_hash === 'string' ? wc.payload_hash : (typeof d.payload_hash === 'string' ? d.payload_hash : '');
      if (!/^[a-f0-9]{64}$/.test(payloadHash)) fault('payload_hash_mismatch');
      if (d.payload_hash !== undefined && d.payload_hash !== payloadHash) fault('payload_hash_mismatch');
      var expIso = wc.claim_expires_at, expMs = typeof expIso === 'string' ? Date.parse(expIso) : NaN;
      if (!isFinite(expMs)) fault('human_approval_unverified');
      var nowMs = Date.parse(now());
      if (!isFinite(nowMs) || nowMs >= expMs) fault('write_claim_expired');
      var sig = typeof wc.claim_signature === 'string' ? wc.claim_signature : (typeof d.claim_signature === 'string' ? d.claim_signature : '');
      var mutHash = typeof wc.mutation_hash === 'string' ? wc.mutation_hash : (typeof d.mutation_hash === 'string' ? d.mutation_hash : '');
      var enforceSig = !!(typeof host.verifyClaimSignature === 'function' || typeof host.hmacSha256Hex === 'function' || ctx.worker_key || ctx.require_signed_claim === true || wc.claim_signature !== undefined || d.claim_signature !== undefined);
      if (enforceSig) {
        if (!/^[a-f0-9]{64}$/.test(sig)) fault('write_claim_signature_invalid');
        var expectedMutHash = typeof host.hash === 'function' ? host.hash(stable(d.inputs)) : mutHash;
        if (!expectedMutHash || (mutHash && mutHash !== expectedMutHash)) fault('payload_hash_mismatch');
        var sigPayload = 'yod-wclaim-v1.' + stable({ base_revision: d.revision_esperada, caso_id: casoId, claim_expires_at: expIso, claim_id: claimId, escenario_id: escenarioId, execution_id: executionId, mutation_hash: expectedMutHash, payload_hash: payloadHash, proposal_id: requestId });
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
      return { claim_id: claimId, execution_id: executionId, request_id: requestId, caso_id: casoId, escenario_id: escenarioId, actor: ctx.actor, base_revision: d.revision_esperada, payload_hash: payloadHash, claim_expires_at: expIso, claim_signature: sig || null, mutation_hash: mutHash || null };
    }

    function checkAgentClaimPreWrite(d, ctx, casoId, escenarioId, requestId, agentClaim) {
      if (!agentClaim) return null;
      var wc = plain(d.write_claim) ? d.write_claim : d;
      if (wc.claim_state !== 'reserved') return 'human_approval_unverified';
      if (wc.claim_id !== agentClaim.claim_id || wc.execution_id !== agentClaim.execution_id) return 'human_approval_unverified';
      if (wc.proposal_id !== undefined && wc.proposal_id !== requestId) return 'human_approval_unverified';
      if (d.proposal_id !== undefined && d.proposal_id !== requestId) return 'human_approval_unverified';
      if (d.claim_id !== undefined && d.claim_id !== agentClaim.claim_id) return 'human_approval_unverified';
      if (d.execution_id !== undefined && d.execution_id !== agentClaim.execution_id) return 'human_approval_unverified';
      var payloadHash = typeof wc.payload_hash === 'string' ? wc.payload_hash : (typeof d.payload_hash === 'string' ? d.payload_hash : '');
      if (payloadHash !== agentClaim.payload_hash) return 'payload_hash_mismatch';
      var fence = findFence(ctx.ss, agentClaim.claim_id, agentClaim.execution_id);
      if (fence && fence.value[8] === 'fenced') return 'write_claim_fenced';
      var expMs = Date.parse(agentClaim.claim_expires_at), nowMs = Date.parse(now());
      if (!isFinite(expMs) || !isFinite(nowMs) || nowMs >= expMs) return 'write_claim_expired';
      return null;
    }

    function writePatrimonial(d) {
      return guarded(function () {
        if (!plain(d) || d.tipo !== 'sheet-cantidades' || !plain(d.inputs)) fault('invalid_request');
        var casoId = identity(d.caso_id), escenarioId = identity(d.escenario_id), requestId = identity(d.request_id);
        if (typeof d.revision_esperada !== 'string' || !d.revision_esperada) fault('invalid_request');
        var ctx = context(d, 'write');
        var agentClaim = validateAgentWriteClaim(d, ctx, casoId, escenarioId, requestId);
        var inputsHash = !agentClaim && typeof host.hash === 'function'
          ? host.hash(stable({ actor: ctx.actor, caso_id: casoId, escenario_id: escenarioId, base_revision: d.revision_esperada, inputs: d.inputs }))
          : '';
        var old = opFind(ctx.ss, requestId, casoId, escenarioId), reuseOp = null;
        if (old) {
          if (agentClaim && old.value[5] && old.value[5] !== agentClaim.payload_hash) fault('payload_hash_mismatch');
          if (!agentClaim) {
            if (old.value[5] && inputsHash && old.value[5] !== inputsHash) fault('request_payload_mismatch');
            if (old.value[10]) {
              var oldInputs;
              try { oldInputs = JSON.parse(old.value[10]); } catch (e) { fault('request_payload_mismatch'); }
              if (!same(oldInputs, d.inputs)) fault('request_payload_mismatch');
            }
          }
          if (old.value[6] === 'confirmed') return host.readModel(ctx);
          if (old.value[6] === 'applied') {
            var settledRevW = old.value[7] || host.revision(ctx.ss);
            if (settledRevW && settledRevW !== old.value[4]) {
              old.value[6] = 'confirmed'; old.value[7] = settledRevW; old.value[12] = now();
              old.sheet.getRange(old.row, 1, 1, OP_HEADERS.length).setValues([old.value]);
              host.flush();
              return host.readModel(ctx);
            }
            return { ok: false, error: 'operation_pending', request_id: requestId };
          }
          if (old.value[6] === 'rejected') return { ok: false, error: 'operation_rejected', request_id: requestId, operation_status: 'rejected' };
          if (old.value[6] === 'expired_before_write') {
            if (!agentClaim || agentClaim.claim_id === String(old.value[8]) || agentClaim.execution_id === String(old.value[9])) fault('write_claim_fenced');
            reuseOp = old;
          } else {
            return { ok: false, error: 'operation_pending', request_id: requestId };
          }
        }
        if (host.revision(ctx.ss) !== d.revision_esperada) return { ok: false, error: 'conflicto_revision' };
        if (agentClaim) {
          recordFence(ctx, { claim_id: agentClaim.claim_id, execution_id: agentClaim.execution_id, request_id: requestId, caso_id: casoId, escenario_id: escenarioId, actor: ctx.actor, base_revision: d.revision_esperada, payload_hash: agentClaim.payload_hash, estado: 'active', claim_expires_at: agentClaim.claim_expires_at, fenced_at: '' });
        }
        var ledger = table(ctx.ss, OPS, OP_HEADERS, true), stamp = now();
        host.protectLedger(ctx, ledger);
        var record = [requestId, casoId, escenarioId, ctx.actor, d.revision_esperada, agentClaim ? agentClaim.payload_hash : inputsHash, 'pending', '', agentClaim ? agentClaim.claim_id : '', agentClaim ? agentClaim.execution_id : '', JSON.stringify(d.inputs), reuseOp ? reuseOp.value[11] : stamp, stamp];
        var opRow;
        if (reuseOp) {
          opRow = reuseOp.row;
          ledger.getRange(opRow, 1, 1, OP_HEADERS.length).setValues([record]);
        } else {
          ledger.appendRow(record);
          opRow = ledger.getLastRow();
        }
        host.flush();
        // FINAL-04B: mandatory fresh now() + identity + fencing re-check AFTER final pre-write flush and BEFORE host.writeInputs().
        if (agentClaim) {
          var preWriteErr = checkAgentClaimPreWrite(d, ctx, casoId, escenarioId, requestId, agentClaim);
          if (preWriteErr) {
            var abortStamp = now();
            record[6] = 'expired_before_write'; record[12] = abortStamp;
            ledger.getRange(opRow, 1, 1, OP_HEADERS.length).setValues([record]);
            recordFence(ctx, { claim_id: agentClaim.claim_id, execution_id: agentClaim.execution_id, request_id: requestId, caso_id: casoId, escenario_id: escenarioId, actor: ctx.actor, base_revision: d.revision_esperada, payload_hash: agentClaim.payload_hash, estado: 'fenced', claim_expires_at: agentClaim.claim_expires_at, fenced_at: abortStamp });
            host.flush();
            return { ok: false, error: preWriteErr, request_id: requestId, operation_status: 'expired_before_write' };
          }
        }
        try {
          host.writeInputs(ctx, d, { request_id: requestId, ledger_row: opRow, ledger_sheet: ledger });
        } catch (e) {
          if (e && e.definitely_not_committed === true) {
            record[6] = 'rejected'; record[12] = now();
            ledger.getRange(opRow, 1, 1, OP_HEADERS.length).setValues([record]);
            host.flush();
            return { ok: false, error: 'operation_rejected', request_id: requestId, operation_status: 'rejected' };
          }
          throw e;
        }
        host.flush();
        var newRev = host.revision(ctx.ss);
        record[6] = 'confirmed'; record[7] = newRev; record[12] = now();
        ledger.getRange(opRow, 1, 1, OP_HEADERS.length).setValues([record]);
        if (agentClaim) {
          var fRow = findFence(ctx.ss, agentClaim.claim_id, agentClaim.execution_id) || findFenceByRequest(ctx.ss, requestId);
          if (fRow && fRow.value[8] === 'active') {
            fRow.value[8] = 'confirmed';
            fRow.sheet.getRange(fRow.row, 1, 1, FENCE_HEADERS.length).setValues([fRow.value]);
          }
        }
        host.flush();
        if (typeof host.audit === 'function') host.audit({ action: 'sheet-cantidades', actor: ctx.actor, caso_id: casoId, escenario_id: escenarioId, request_id: requestId, base_revision: d.revision_esperada, result_revision: newRev, state: 'confirmed' });
        return host.readModel(ctx);
      });
    }

    function reconcilePatrimonial(d) {
      return guarded(function () {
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
          ok: true, authoritative: true, recurso: 'sheet-cantidades-receipt',
          case_id: caseId, caso_id: casoId, board_case_id: casoId,
          escenario_id: escenarioId, scenario_id: escenarioId,
          request_id: requestId, proposal_id: requestId,
          claim_id: claimId, execution_id: executionId,
          base_version: baseVersion, payload_hash: payloadHash,
          current_revision: currentRev, fetched_at: fetchedAt
        };
        var op = opFind(ctx.ss, requestId, casoId, escenarioId);
        if (op) {
          if (op.value[4] !== baseVersion || (op.value[5] && op.value[5] !== payloadHash)) {
            return Object.assign({}, baseReply, { status: 'uncertain', reason: 'identity_mismatch' });
          }
          if (op.value[6] === 'confirmed') {
            var rev = op.value[7] || '';
            if (!rev) return Object.assign({}, baseReply, { status: 'uncertain', reason: 'missing_result_revision' });
            return Object.assign({}, baseReply, { status: 'applied', applied: true, result_revision: rev });
          }
          if (op.value[6] === 'applied') {
            var settledRev = op.value[7] || currentRev;
            if (!settledRev || settledRev === baseVersion) return Object.assign({}, baseReply, { status: 'uncertain', reason: 'operation_pending' });
            op.value[6] = 'confirmed'; op.value[7] = settledRev; op.value[12] = fetchedAt;
            op.sheet.getRange(op.row, 1, 1, OP_HEADERS.length).setValues([op.value]);
            var activeFence = findFence(ctx.ss, claimId, executionId) || findFenceByRequest(ctx.ss, requestId);
            if (activeFence && activeFence.value[8] === 'active') {
              activeFence.value[8] = 'confirmed';
              activeFence.sheet.getRange(activeFence.row, 1, 1, FENCE_HEADERS.length).setValues([activeFence.value]);
            }
            host.flush();
            return Object.assign({}, baseReply, { status: 'applied', applied: true, result_revision: settledRev });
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
      });
    }

    function reconcileBoardWrite(d) {
      if (!plain(d)) return { ok: false, error: 'invalid_payload' };
      if (d.recurso === 'sheet-cantidades-receipt') return reconcilePatrimonial(d);
      if (d.recurso === 'sheet-volumes-receipt') {
        if (typeof host.reconcileVolumes !== 'function') return { ok: false, error: 'financial_authority_unavailable' };
        return host.reconcileVolumes(d);
      }
      return { ok: false, error: 'invalid_request' };
    }

    return { writePatrimonial: writePatrimonial, reconcilePatrimonial: reconcilePatrimonial, reconcileBoardWrite: reconcileBoardWrite };
  }

  return { createService: createService, OP_HEADERS: OP_HEADERS, FENCE_HEADERS: FENCE_HEADERS };
}());

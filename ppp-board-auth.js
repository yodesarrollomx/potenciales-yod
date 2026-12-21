/* Product-side fail-closed authorization & synchronous write-claim fencing bridge.
 * No external dependencies. Never approves locally and never calculates finances. */
(function(root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.PPPBoardAuth = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function() {
  'use strict';

  const PROTOCOL_VERSION = 1;
  const DEFAULT_TIMEOUT_MS = 65000;
  const MAX_TIMED_OUT_RPCS = 64;
  const SAFE_REFERRER_RE = /^\/yod-portal\/despacho3d\//;
  const OFFICIAL_CLOUDFLARE_HOST_ORIGIN = 'https://yod-portal.pages.dev';
  const SAFE_CF_REFERRER_RE = /^\/(?:despacho3d\/.*)?$/;

  const plainObj = v => v !== null && typeof v === 'object' && !Array.isArray(v) && Object.prototype.toString.call(v) === '[object Object]';
  const safeId = v => typeof v === 'string' && /^[A-Za-z0-9_.:-]{1,256}$/.test(v);
  const safeText = v => typeof v === 'string' && v.length > 0 && v.length <= 256 && v.trim() === v && !/[\x00-\x1f]/.test(v);
  const hexStr = (v, len) => typeof v === 'string' && v.length === len && /^[a-f0-9]+$/.test(v);
  const isoStr = v => typeof v === 'string' && Number.isFinite(Date.parse(v));

  function getClaimFenceRegistry() {
    if (!globalThis.YODWriteClaimFence || typeof globalThis.YODWriteClaimFence.isFenced !== 'function') {
      const fencedClaims = new Set();
      const fencedExecutions = new Set();
      globalThis.YODWriteClaimFence = {
        fence(claimOrId, executionId = null) {
          if (claimOrId && typeof claimOrId === 'object') {
            if (typeof claimOrId.claim_id === 'string' && claimOrId.claim_id.trim()) fencedClaims.add(claimOrId.claim_id.trim());
            if (typeof claimOrId.execution_id === 'string' && claimOrId.execution_id.trim()) fencedExecutions.add(claimOrId.execution_id.trim());
          } else if (typeof claimOrId === 'string' && claimOrId.trim()) {
            fencedClaims.add(claimOrId.trim());
          }
          if (typeof executionId === 'string' && executionId.trim()) fencedExecutions.add(executionId.trim());
        },
        isFenced(claim) {
          if (!claim || typeof claim !== 'object') return true;
          return (typeof claim.claim_id === 'string' && fencedClaims.has(claim.claim_id.trim()))
            || (typeof claim.execution_id === 'string' && fencedExecutions.has(claim.execution_id.trim()));
        },
        clear() {
          fencedClaims.clear();
          fencedExecutions.clear();
        }
      };
    }
    return globalThis.YODWriteClaimFence;
  }

  function resolveTrustedHostOrigin(win) {
    try {
      if (!win || typeof win !== 'object') return null;
      if (!win.parent || win.parent === win || typeof win.parent.postMessage !== 'function') return null;
      if (typeof win.addEventListener !== 'function') return null;
      const origin = win.location?.origin;
      if (typeof origin !== 'string' || !origin || origin === 'null') return null;
      const referrer = win.document?.referrer;
      if (typeof referrer !== 'string' || !referrer) return null;
      const refUrl = new URL(referrer);
      if (refUrl.origin === origin && SAFE_REFERRER_RE.test(refUrl.pathname)) return origin;
      if (refUrl.origin === OFFICIAL_CLOUDFLARE_HOST_ORIGIN && SAFE_CF_REFERRER_RE.test(refUrl.pathname)) {
        return OFFICIAL_CLOUDFLARE_HOST_ORIGIN;
      }
      return null;
    } catch {
      return null;
    }
  }

  function isEmbeddedSafeContext(win) {
    return resolveTrustedHostOrigin(win) !== null;
  }

  function validateAuthRequest(req) {
    if (!plainObj(req)) return null;
    if (req.claim_write === false) return null;
    if (!safeId(req.proposal_id) || !safeId(req.receipt_id) || !safeId(req.case_id) || !safeId(req.board_case_id) || !safeId(req.scenario_id) || !safeId(req.action) || !safeText(req.base_version) || !hexStr(req.payload_hash, 64) || !safeId(req.execution_id)) {
      return null;
    }
    return {
      proposal_id: req.proposal_id,
      receipt_id: req.receipt_id,
      case_id: req.case_id,
      board_case_id: req.board_case_id,
      scenario_id: req.scenario_id,
      action: req.action,
      base_version: req.base_version,
      payload_hash: req.payload_hash,
      claim_write: true,
      execution_id: req.execution_id
    };
  }

  function createBoardAuth({ win = (typeof window !== 'undefined' ? window : null), now = Date.now, timeoutMs = DEFAULT_TIMEOUT_MS } = {}) {
    const nowFn = typeof now === 'function' ? now : Date.now;
    const rpcTimeoutMs = Number.isFinite(timeoutMs) && timeoutMs > 0 ? timeoutMs : DEFAULT_TIMEOUT_MS;
    const activeClaims = new Map();
    const pendingRpcs = new Map();
    const timedOutRpcs = new Map();
    const localFencedClaims = new Set();
    const localFencedExecutions = new Set();
    let rpcSeq = 0;
    let disposed = false;

    function recordTimedOutRpc(rpcId, executionId) {
      if (timedOutRpcs.size >= MAX_TIMED_OUT_RPCS) {
        const oldest = timedOutRpcs.keys().next().value;
        if (oldest !== undefined) timedOutRpcs.delete(oldest);
      }
      timedOutRpcs.set(rpcId, { execution_id: executionId, at: nowFn() });
    }

    function nextRpcId() {
      rpcSeq += 1;
      const suffix = typeof globalThis.crypto?.randomUUID === 'function'
        ? globalThis.crypto.randomUUID()
        : String(nowFn()) + '-' + Math.random().toString(16).slice(2, 10) + '-' + rpcSeq;
      return 'ppp-auth-' + suffix;
    }

    function fenceClaim(claimOrId, executionId = null) {
      let claimId = '';
      let execId = '';
      if (claimOrId && typeof claimOrId === 'object') {
        if (typeof claimOrId.claim_id === 'string') claimId = claimOrId.claim_id.trim();
        if (typeof claimOrId.execution_id === 'string') execId = claimOrId.execution_id.trim();
      } else if (typeof claimOrId === 'string') {
        claimId = claimOrId.trim();
      }
      if (typeof executionId === 'string' && executionId.trim()) {
        execId = executionId.trim();
      }
      const registry = getClaimFenceRegistry();
      if (claimId) {
        localFencedClaims.add(claimId);
        const entry = activeClaims.get(claimId);
        if (entry) {
          entry.fenced = true;
          localFencedExecutions.add(entry.execution_id);
          registry.fence(entry.claim_id, entry.execution_id);
        }
      }
      if (execId) {
        localFencedExecutions.add(execId);
        for (const entry of activeClaims.values()) {
          if (entry.execution_id === execId) {
            entry.fenced = true;
            localFencedClaims.add(entry.claim_id);
            registry.fence(entry.claim_id, entry.execution_id);
          }
        }
        for (const [rpcId, pending] of pendingRpcs.entries()) {
          if (pending.req.execution_id === execId) {
            clearTimeout(pending.timer);
            pendingRpcs.delete(rpcId);
            pending.reject(Error('write_claim_fenced'));
          }
        }
      }
      if (claimId || execId) {
        registry.fence(claimId || null, execId || null);
      }
    }

    function fenceAll() {
      const registry = getClaimFenceRegistry();
      for (const entry of activeClaims.values()) {
        entry.fenced = true;
        localFencedClaims.add(entry.claim_id);
        localFencedExecutions.add(entry.execution_id);
        registry.fence(entry.claim_id, entry.execution_id);
      }
      for (const [rpcId, pending] of pendingRpcs.entries()) {
        clearTimeout(pending.timer);
        pendingRpcs.delete(rpcId);
        localFencedExecutions.add(pending.req.execution_id);
        registry.fence(null, pending.req.execution_id);
        pending.reject(Error('write_claim_fenced'));
      }
    }

    function isClaimActive(claim) {
      if (disposed || !claim || typeof claim !== 'object' || Array.isArray(claim)) return false;
      const claimId = typeof claim.claim_id === 'string' ? claim.claim_id.trim() : '';
      const execId = typeof claim.execution_id === 'string' ? claim.execution_id.trim() : '';
      if (!claimId || !execId) return false;
      const entry = activeClaims.get(claimId);
      if (!entry || entry.fenced === true || entry.execution_id !== execId) return false;
      if (claim.claim_expires_at !== undefined && claim.claim_expires_at !== entry.claim_expires_at) return false;
      if (claim.proposal_id !== undefined && claim.proposal_id !== entry.proposal_id) return false;
      if (claim.payload_hash !== undefined && claim.payload_hash !== entry.payload_hash) return false;
      if (localFencedClaims.has(claimId) || localFencedExecutions.has(execId)) {
        entry.fenced = true;
        return false;
      }
      if (globalThis.YODWriteClaimFence?.isFenced?.(claim) === true || globalThis.YODWriteClaimFence?.isFenced?.({ claim_id: entry.claim_id, execution_id: entry.execution_id }) === true) {
        entry.fenced = true;
        return false;
      }
      const expMs = Date.parse(entry.claim_expires_at);
      const nowMs = nowFn();
      if (!Number.isFinite(expMs) || !Number.isFinite(nowMs) || nowMs >= expMs) {
        entry.fenced = true;
        localFencedClaims.add(entry.claim_id);
        localFencedExecutions.add(entry.execution_id);
        const registry = getClaimFenceRegistry();
        registry.fence(entry.claim_id, entry.execution_id);
        registry.fence(claim);
        return false;
      }
      return true;
    }

    function validateReturnedClaim(result, req) {
      if (!plainObj(result) || result.ok !== true) {
        const errCode = typeof result?.error === 'string' && result.error.trim() ? result.error.trim() : 'human_approval_unverified';
        throw Error(errCode);
      }
      const invalidField = result.authorized !== true
        || result.write_claimed !== true
        || result.claim_state !== 'reserved'
        || !safeText(result.claim_id)
        || result.execution_id !== req.execution_id
        || result.receipt_id !== req.receipt_id
        || result.proposal_id !== req.proposal_id
        || result.case_id !== req.case_id
        || result.board_case_id !== req.board_case_id
        || result.scenario_id !== req.scenario_id
        || result.action !== req.action
        || result.base_version !== req.base_version
        || result.payload_hash !== req.payload_hash
        || !isoStr(result.claim_expires_at);
      if (invalidField) {
        const errCode = typeof result.error === 'string' && result.error.trim() ? result.error.trim() : 'human_approval_unverified';
        throw Error(errCode);
      }
      const expMs = Date.parse(result.claim_expires_at);
      const nowMs = nowFn();
      if (!Number.isFinite(expMs) || !Number.isFinite(nowMs) || nowMs >= expMs) {
        fenceClaim(result.claim_id, result.execution_id);
        const errCode = typeof result.error === 'string' && result.error.trim() ? result.error.trim() : 'write_claim_expired';
        throw Error(errCode);
      }
      if (activeClaims.has(result.claim_id) || localFencedClaims.has(result.claim_id) || localFencedExecutions.has(result.execution_id) || globalThis.YODWriteClaimFence?.isFenced?.({ claim_id: result.claim_id, execution_id: result.execution_id }) === true) {
        fenceClaim(result.claim_id, result.execution_id);
        throw Error('write_claim_fenced');
      }
      return { ...result };
    }

    function onMessage(event) {
      const hostOrigin = resolveTrustedHostOrigin(win);
      if (disposed || !hostOrigin) return;
      if (!event || event.origin !== hostOrigin || event.source !== win.parent) return;
      const data = event.data;
      if (!data || typeof data !== 'object' || data.version !== PROTOCOL_VERSION) return;

      if (data.type === 'yod:ppp:fence-claim') {
        if (data.all === true) {
          fenceAll();
        } else if (data.claim_id || data.execution_id || data.claim) {
          fenceClaim(data.claim_id || data.claim || null, data.execution_id || null);
        }
        return;
      }

      if (data.type === 'yod:ppp:verify-approval-result') {
        if (typeof data.rpc_id !== 'string') return;
        if (timedOutRpcs.has(data.rpc_id)) {
          const timedOut = timedOutRpcs.get(data.rpc_id);
          timedOutRpcs.delete(data.rpc_id);
          const lateClaimId = typeof data.result?.claim_id === 'string' && data.result.claim_id.trim() ? data.result.claim_id.trim() : null;
          const lateExecId = (typeof data.result?.execution_id === 'string' && data.result.execution_id.trim() ? data.result.execution_id.trim() : null) || timedOut.execution_id;
          fenceClaim(lateClaimId, lateExecId);
          return;
        }
        if (!pendingRpcs.has(data.rpc_id)) return;
        const pending = pendingRpcs.get(data.rpc_id);
        pendingRpcs.delete(data.rpc_id);
        clearTimeout(pending.timer);
        if (pending.cleanupAbort) pending.cleanupAbort();
        try {
          const verified = validateReturnedClaim(data.result, pending.req);
          activeClaims.set(verified.claim_id, {
            claim_id: verified.claim_id,
            execution_id: verified.execution_id,
            proposal_id: verified.proposal_id,
            receipt_id: verified.receipt_id,
            payload_hash: verified.payload_hash,
            claim_expires_at: verified.claim_expires_at,
            fenced: false
          });
          pending.resolve(verified);
        } catch (err) {
          pending.reject(err);
        }
      }
    }

    function onUnload() {
      fenceAll();
    }

    const listenersAttached = !!(win && typeof win.addEventListener === 'function');
    if (listenersAttached) {
      win.addEventListener('message', onMessage);
      win.addEventListener('pagehide', onUnload);
      win.addEventListener('beforeunload', onUnload);
    }

    async function verifyAuthorization(req, opts = {}) {
      const hostOrigin = resolveTrustedHostOrigin(win);
      if (disposed || !hostOrigin) {
        throw Error('human_approval_unverified');
      }
      const cleanReq = validateAuthRequest(req);
      if (!cleanReq) {
        throw Error('human_approval_unverified');
      }
      if (opts?.signal?.aborted) {
        fenceClaim(null, cleanReq.execution_id);
        throw Error('write_claim_fenced');
      }
      if (localFencedExecutions.has(cleanReq.execution_id) || globalThis.YODWriteClaimFence?.isFenced?.({ execution_id: cleanReq.execution_id }) === true) {
        throw Error('write_claim_fenced');
      }
      const rpcId = nextRpcId();
      const targetCaseId = cleanReq.board_case_id || cleanReq.case_id;
      return new Promise((resolve, reject) => {
        let cleanupAbort = null;
        const signal = opts?.signal;
        const timer = setTimeout(() => {
          if (!pendingRpcs.has(rpcId)) return;
          pendingRpcs.delete(rpcId);
          if (cleanupAbort) cleanupAbort();
          recordTimedOutRpc(rpcId, cleanReq.execution_id);
          localFencedExecutions.add(cleanReq.execution_id);
          getClaimFenceRegistry().fence(null, cleanReq.execution_id);
          reject(Error('human_approval_unverified'));
        }, rpcTimeoutMs);
        if (signal && typeof signal.addEventListener === 'function') {
          const onAbort = () => {
            if (!pendingRpcs.has(rpcId)) return;
            clearTimeout(timer);
            pendingRpcs.delete(rpcId);
            cleanupAbort = null;
            recordTimedOutRpc(rpcId, cleanReq.execution_id);
            fenceClaim(null, cleanReq.execution_id);
            reject(Error('write_claim_fenced'));
          };
          signal.addEventListener('abort', onAbort, { once: true });
          cleanupAbort = () => { try { signal.removeEventListener('abort', onAbort); } catch {} cleanupAbort = null; };
        }
        pendingRpcs.set(rpcId, { req: cleanReq, resolve, reject, timer, get cleanupAbort() { return cleanupAbort; } });
        try {
          win.parent.postMessage({
            type: 'yod:ppp:verify-approval',
            version: PROTOCOL_VERSION,
            contract_version: 'ppp-bridge-v1',
            rpc_id: rpcId,
            case_id: targetCaseId,
            board_case_id: targetCaseId,
            request: cleanReq
          }, hostOrigin);
        } catch {
          clearTimeout(timer);
          pendingRpcs.delete(rpcId);
          if (cleanupAbort) cleanupAbort();
          reject(Error('human_approval_unverified'));
        }
      });
    }

    function dispose() {
      if (disposed) return;
      fenceAll();
      timedOutRpcs.clear();
      disposed = true;
      if (listenersAttached && typeof win.removeEventListener === 'function') {
        win.removeEventListener('message', onMessage);
        win.removeEventListener('pagehide', onUnload);
        win.removeEventListener('beforeunload', onUnload);
      }
    }

    return {
      verifyAuthorization,
      isClaimActive,
      fenceClaim,
      fenceAll,
      isEmbeddedSafeContext: () => isEmbeddedSafeContext(win),
      dispose
    };
  }

  function installDefaultBoardAuth(win = (typeof window !== 'undefined' ? window : null), opts = {}) {
    if (!win || typeof win !== 'object') return null;
    const needVerify = typeof win.YODBoardVerify !== 'function';
    const needFence = typeof win.YODClaimFenceCheck !== 'function';
    if (!needVerify && !needFence) return null;
    const auth = createBoardAuth({ ...opts, win });
    if (needVerify) win.YODBoardVerify = auth.verifyAuthorization;
    if (needFence) win.YODClaimFenceCheck = auth.isClaimActive;
    win.__PPPBoardAuth = auth;
    return auth;
  }

  if (typeof window === 'object' && window && typeof window.document === 'object') {
    installDefaultBoardAuth(window);
  }

  return {
    createBoardAuth,
    installDefaultBoardAuth,
    isEmbeddedSafeContext,
    getClaimFenceRegistry
  };
});

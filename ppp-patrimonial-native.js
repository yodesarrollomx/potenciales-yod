/* Patrimonial nativo: transporte, cantidades y presentación. Las fórmulas viven en Sheets. */
(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.PPPPatrimonialNative=api;})(typeof globalThis!=='undefined'?globalThis:this,function(){
  'use strict';
  const clone=x=>JSON.parse(JSON.stringify(x));
  const own=(o,k)=>Object.prototype.hasOwnProperty.call(o,k);
  function inactiveCapRate(inputs,state){return Array.isArray(state?.inactive_fields)&&state.inactive_fields.length===1&&state.inactive_fields[0]==='inCapRateMercado'&&inputs.inCapRateMercado===0&&typeof inputs.inValorM2Zona==='number'&&Number.isFinite(inputs.inValorM2Zona)&&inputs.inValorM2Zona>0&&state.porM2===true&&state.p?.capMercado===0;}
  function validate(m,id){
    if(!m||m.ok!==true||m.modelo_tipo!=='patrimonial'||m.modelo_revision!=='patrimonial-sheet-v1'||m.caso_id!==id||typeof m.revision!=='string'||!m.revision||!Array.isArray(m.campos)||!Array.isArray(m.escenarios)||!m.escenarios.length)throw Error('modelo_invalido');
    const fields=new Set();m.campos.forEach(c=>{if(!c||typeof c.id!=='string'||!(/^(in[A-Z]\w*|unidad\d{2}_(tipo|nivel|m2|renta))$/).test(c.id)||fields.has(c.id)||!Number.isFinite(c.min)||!Number.isFinite(c.max)||c.min>c.max||typeof c.editable!=='boolean'||typeof c.nullable!=='boolean'||!['number','integer'].includes(c.kind))throw Error('campos_invalidos');fields.add(c.id);});
    const ids=new Set();let active=0,base=0;
    m.escenarios.forEach(e=>{
      if(!e||typeof e.id!=='string'||!e.id||ids.has(e.id)||typeof e.nombre!=='string'||!e.inputs)throw Error('version_invalida');ids.add(e.id);active+=e.activo===true?1:0;base+=e.esBase===true?1:0;
      for(const c of m.campos){const v=e.inputs[c.id];if(v!==null&&(typeof v!=='number'||!Number.isFinite(v)))throw Error('cantidad_invalida');}
      const s=m.estados&&m.estados[e.id];if(!s||!s.p||typeof s.modeloValido!=='boolean'||!['CONFIRMADA','PENDIENTE','EXCEDE_CUS'].includes(s.geometriaEstado)||!Array.isArray(s.rows)||!Array.isArray(s.unidades))throw Error('estado_invalido');
      const cap=m.campos.find(c=>c.id==='inCapRateMercado'),inactive=!!cap&&inactiveCapRate(e.inputs,s);
      if(own(s,'inactive_fields')&&!inactive)throw Error('campos_inactivos_invalidos');
      if(cap&&!inactive){const value=e.inputs.inCapRateMercado;if(value===0||(value===null?!cap.nullable:value<cap.min||value>cap.max))throw Error('cantidad_fuera_rango');}
      if(s.modeloValido){if(s.geometriaEstado!=='CONFIRMADA'||!Number.isInteger(s.p.horizonte)||s.p.horizonte<1||s.p.horizonte>25||s.rows.length!==s.p.horizonte)throw Error('horizonte_invalido');
        for(const k of ['noi','rentaMes','valorCap','equity','patrimH','mensCredito'])if(!Number.isFinite(s[k]))throw Error('resultado_invalido');
        s.rows.forEach((r,i)=>{if(r.a!==i+1||!['valor','noiA','flujo','acum','saldo','patrim','crec'].every(k=>Number.isFinite(r[k])))throw Error('flujo_invalido');});
      }
    });
    if(active!==1||base!==1||!ids.has(m.activo)||!m.escenarios.find(e=>e.id===m.activo&&e.activo))throw Error('version_activa_invalida');
    const result=clone(m);result.state=result.estados[result.activo];result.inputs=result.escenarios.find(e=>e.id===result.activo).inputs;return result;
  }
  const MAX_AGENT_RECEIPTS=8;
  const agentRequest=id=>typeof id==='string'&&/^board-[A-Za-z0-9_.:-]{1,249}$/.test(id);
  const safeAgentId=v=>typeof v==='string'&&/^[A-Za-z0-9_.:-]{1,256}$/.test(v);
  const plainObj=v=>v!==null&&typeof v==='object'&&!Array.isArray(v)&&(Object.getPrototypeOf(v)===Object.prototype||Object.getPrototypeOf(v)===null);
  const hexStr=(v,len)=>typeof v==='string'&&v.length===len&&/^[a-f0-9]+$/.test(v);
  const b64urlStr=v=>typeof v==='string'&&v.length>0&&v.length<=512&&/^[A-Za-z0-9_-]+$/.test(v);
  const isoStr=v=>typeof v==='string'&&Number.isFinite(Date.parse(v));
  const HUMAN_RECEIPT_VERSION=2,HUMAN_CHANNEL='webauthn_l2';
  const HUMAN_APPROVAL_KEYS=['version','receipt_id','case_id','board_case_id','scenario_id','proposal_id','action','base_version','payload_hash','channel','credential_id','challenge_id','sign_count','issued_at','expires_at','consumed_at','nonce','signature'];
  const exactObjKeys=(v,keys)=>plainObj(v)&&Object.keys(v).length===keys.length&&keys.every(k=>own(v,k));
  function hasLoneSurrogate(str){
    if(typeof str!=='string')return false;
    for(let i=0;i<str.length;i++){const c=str.charCodeAt(i);if(c>=0xD800&&c<=0xDBFF){if(i+1>=str.length)return true;const n=str.charCodeAt(i+1);if(n<0xDC00||n>0xDFFF)return true;i++;}else if(c>=0xDC00&&c<=0xDFFF)return true;}
    return false;
  }
  const utf16Order=(a,b)=>(a<b?-1:a>b?1:0);
  function canonicalJson(value){
    if(value===null)return 'null';
    const t=typeof value;
    if(t==='boolean')return value?'true':'false';
    if(t==='number'){if(!Number.isFinite(value))throw Error('invalid_json_number');return Object.is(value,-0)?'0':JSON.stringify(value);}
    if(t==='string'){if(hasLoneSurrogate(value))throw Error('invalid_json_unicode');return JSON.stringify(value);}
    if(Array.isArray(value))return '['+value.map(item=>item===undefined?'null':canonicalJson(item)).join(',')+']';
    if(plainObj(value)){const keys=Object.keys(value).filter(k=>value[k]!==undefined).sort(utf16Order);for(const k of keys)if(hasLoneSurrogate(k))throw Error('invalid_json_unicode');return '{'+keys.map(k=>JSON.stringify(k)+':'+canonicalJson(value[k])).join(',')+'}';}
    throw Error('invalid_json_value');
  }
  async function sha256Hex(str){
    if(typeof globalThis.crypto?.subtle?.digest==='function'){const digest=await globalThis.crypto.subtle.digest('SHA-256',new TextEncoder().encode(str));return Array.from(new Uint8Array(digest),b=>b.toString(16).padStart(2,'0')).join('');}
    if(typeof require==='function')return require('node:crypto').createHash('sha256').update(str,'utf8').digest('hex');
    throw Error('human_approval_unverified');
  }
  function isAgentJob(j){
    return !!(j&&typeof j==='object'&&(agentRequest(j.request_id)||own(j,'human_approval')||own(j,'receipt_id')||own(j,'payload_hash')||own(j,'action')||own(j,'base_version')||own(j,'board_case_id')||own(j,'case_id')));
  }
  function validateAgentJobMetadata(j,storeId,expectedScenarioId){
    if(!j||typeof j!=='object'||!agentRequest(j.request_id))throw Error('borrador_invalido');
    if(j.caso_id!==storeId||j.board_case_id!==storeId||j.escenario_id!==expectedScenarioId)throw Error('borrador_invalido');
    if(!safeAgentId(j.case_id)||j.action!=='ppp_apply_adjustment'||typeof j.revision_esperada!=='string'||!j.revision_esperada||j.base_version!==j.revision_esperada)throw Error('borrador_invalido');
    if(typeof j.receipt_id!=='string'||!/^hclick-[a-f0-9-]{36}$/.test(j.receipt_id)||!hexStr(j.payload_hash,64))throw Error('borrador_invalido');
    const a=j.human_approval;
    if(!exactObjKeys(a,HUMAN_APPROVAL_KEYS)||a.version!==HUMAN_RECEIPT_VERSION||a.channel!==HUMAN_CHANNEL)throw Error('human_presence_proof_required');
    if(a.receipt_id!==j.receipt_id||!/^hchal-[a-f0-9-]{36}$/.test(a.challenge_id)||!b64urlStr(a.credential_id)||!Number.isInteger(a.sign_count)||a.sign_count<1)throw Error('invalid_human_receipt');
    if(a.proposal_id!==j.request_id||a.case_id!==j.case_id||a.board_case_id!==storeId||a.scenario_id!==expectedScenarioId||a.action!=='ppp_apply_adjustment'||a.base_version!==j.base_version)throw Error('human_receipt_mismatch');
    if(a.payload_hash!==j.payload_hash)throw Error('payload_hash_mismatch');
    if(!hexStr(a.nonce,32)||!hexStr(a.signature,64)||!isoStr(a.issued_at)||!isoStr(a.expires_at)||!isoStr(a.consumed_at))throw Error('invalid_human_receipt');
    const issued=Date.parse(a.issued_at),expires=Date.parse(a.expires_at),consumed=Date.parse(a.consumed_at);
    if(expires-issued!==120000||consumed<issued-5000||consumed>=expires)throw Error('invalid_human_receipt');
    const motivo=j.motivo===undefined?'':j.motivo;
    if(typeof motivo!=='string'||motivo.length>1000)throw Error('borrador_invalido');
    if(!Array.isArray(j.cambios)||j.cambios.length<1||j.cambios.length>12)throw Error('borrador_invalido');
    const seen=new Set(),mapped={};
    for(const c of j.cambios){
      if(!plainObj(c)||typeof c.campo!=='string'||!c.campo||seen.has(c.campo)||!own(c,'antes')||!own(c,'valor'))throw Error('borrador_invalido');
      if(c.antes!==null&&(typeof c.antes!=='number'||!Number.isFinite(c.antes)))throw Error('borrador_invalido');
      if(c.valor!==null&&(typeof c.valor!=='number'||!Number.isFinite(c.valor)))throw Error('borrador_invalido');
      seen.add(c.campo);mapped[c.campo]=c.valor;
    }
    const inputKeys=Object.keys(j.inputs||{});
    if(inputKeys.length!==seen.size||inputKeys.some(k=>!seen.has(k)||j.inputs[k]!==mapped[k]))throw Error('payload_hash_mismatch');
    return {board_case_id:j.board_case_id,case_id:j.case_id,base_version:j.base_version,action:j.action,receipt_id:j.receipt_id,payload_hash:j.payload_hash,human_approval:a,motivo,cambios:j.cambios.map(c=>({campo:c.campo,antes:c.antes,valor:c.valor}))};
  }
  function validateReceipts(value,id){
    if(value===undefined)return [];
    if(!Array.isArray(value)||value.length>MAX_AGENT_RECEIPTS)throw Error('recibos_invalidos');
    const seen=new Set();
    return value.map(r=>{
      if(!r||Object.keys(r).sort().join(',')!=='acknowledged_at,case_id,request_id,revision,scenario_id'||!agentRequest(r.request_id)||seen.has(r.request_id)||r.case_id!==id||typeof r.scenario_id!=='string'||!r.scenario_id||r.scenario_id.length>256||typeof r.revision!=='string'||!r.revision||r.revision.length>256||typeof r.acknowledged_at!=='string'||!/^\d{4}-\d\d-\d\dT/.test(r.acknowledged_at)||!Number.isFinite(Date.parse(r.acknowledged_at)))throw Error('recibos_invalidos');
      seen.add(r.request_id);return {request_id:r.request_id,case_id:r.case_id,scenario_id:r.scenario_id,revision:r.revision,acknowledged_at:r.acknowledged_at};
    });
  }
  function getClaimFenceRegistry(){
    if(!globalThis.YODWriteClaimFence||typeof globalThis.YODWriteClaimFence.isFenced!=='function'){
      const fencedClaims=new Set(),fencedExecutions=new Set();
      globalThis.YODWriteClaimFence={
        fence(claimOrId,executionId=null){
          if(claimOrId&&typeof claimOrId==='object'){
            if(typeof claimOrId.claim_id==='string'&&claimOrId.claim_id.trim())fencedClaims.add(claimOrId.claim_id.trim());
            if(typeof claimOrId.execution_id==='string'&&claimOrId.execution_id.trim())fencedExecutions.add(claimOrId.execution_id.trim());
          }else if(typeof claimOrId==='string'&&claimOrId.trim()){
            fencedClaims.add(claimOrId.trim());
          }
          if(typeof executionId==='string'&&executionId.trim())fencedExecutions.add(executionId.trim());
        },
        isFenced(claim){
          if(!claim||typeof claim!=='object')return true;
          return (typeof claim.claim_id==='string'&&fencedClaims.has(claim.claim_id.trim()))
            ||(typeof claim.execution_id==='string'&&fencedExecutions.has(claim.execution_id.trim()));
        },
        clear(){fencedClaims.clear();fencedExecutions.clear();}
      };
    }
    return globalThis.YODWriteClaimFence;
  }
  function fenceWriteClaim(claimOrId,executionId=null){getClaimFenceRegistry().fence(claimOrId,executionId);}
  function isWriteClaimFenced(claim){return getClaimFenceRegistry().isFenced(claim);}
  function clearWriteClaimFence(){getClaimFenceRegistry().clear();}
  function assertWriteClaimActive(claim,{now=Date.now,isClaimActive=null,requireFenceChecker=true}={}){
    if(!plainObj(claim))throw Error('human_approval_unverified');
    if(claim.claim_state!=='reserved')throw Error('human_approval_unverified');
    if(typeof claim.claim_id!=='string'||!claim.claim_id.trim())throw Error('human_approval_unverified');
    if(typeof claim.execution_id!=='string'||!claim.execution_id.trim())throw Error('human_approval_unverified');
    if(typeof claim.request_id!=='string'||!claim.request_id.trim()||claim.proposal_id!==claim.request_id)throw Error('human_approval_unverified');
    if(!hexStr(claim.payload_hash,64))throw Error('payload_hash_mismatch');
    if(!isoStr(claim.claim_expires_at))throw Error('human_approval_unverified');
    const expMs=Date.parse(claim.claim_expires_at),nowMs=typeof now==='function'?now():Date.now();
    if(!Number.isFinite(expMs)||!Number.isFinite(nowMs)||nowMs>=expMs)throw Error('write_claim_expired');
    if(getClaimFenceRegistry().isFenced(claim))throw Error('write_claim_fenced');
    const checker=typeof isClaimActive==='function'?isClaimActive:(typeof globalThis.window?.YODClaimFenceCheck==='function'?globalThis.window.YODClaimFenceCheck:null);
    if(requireFenceChecker!==false&&typeof checker!=='function')throw Error('write_claim_fence_checker_required');
    if(typeof checker==='function'&&checker(claim)!==true){
      getClaimFenceRegistry().fence(claim);
      throw Error('write_claim_fenced');
    }
    return true;
  }
  function createAuthorizedPatrimonialWriter(postFn,{now=Date.now,isClaimActive=null,requireFenceChecker=true}={}){
    if(typeof postFn!=='function')throw Error('invalid_writer');
    return async payload=>{
      if(payload&&typeof payload==='object'&&(agentRequest(payload.request_id)||own(payload,'write_claim')||own(payload,'claim_id'))){
        const claim=payload.write_claim||payload;
        assertWriteClaimActive(claim,{now,isClaimActive,requireFenceChecker});
        if(claim.request_id!==payload.request_id||claim.proposal_id!==payload.request_id||claim.payload_hash!==payload.payload_hash||claim.claim_id!==payload.claim_id||claim.execution_id!==payload.execution_id)throw Error('human_approval_unverified');
      }
      return postFn(payload);
    };
  }
  class Store{
    constructor({id,get,post,changed=()=>{},requestId=()=>globalThis.crypto.randomUUID(),verifyAuthorization=null,now=Date.now,isClaimActive=null}){Object.assign(this,{id,get,post,changed,requestId});this.verifyAuthorization=typeof verifyAuthorization==='function'?verifyAuthorization:null;this.now=typeof now==='function'?now:Date.now;this.isClaimActive=typeof isClaimActive==='function'?isClaimActive:null;this._consumedAgentReceipts=new Map();this.model=null;this.pending={};this.job=null;this.busy=false;this.verified=false;this.error='';this.generation=0;this.replayReady=false;this.receipts=[];this.receiptsPersisted=true;}
    notify(){this.changed(this);}
    load(model){this.model=validate(model,this.id);this.pending={};this.job=null;this.replayReady=false;this.verified=true;this.error='';this.notify();}
    restore(cache){
      this.model=validate(cache.model,this.id);this.receipts=validateReceipts(cache.receipts,this.id);this.pending={};this.job=null;
      for(const [id,value] of Object.entries(cache.pending||{})){this.check(id,value);this.pending[id]=value;}
      if(cache.job){const j=cache.job;if(j.tipo!=='sheet-cantidades'||j.caso_id!==this.id||j.escenario_id!==this.model.activo||typeof j.revision_esperada!=='string'||!j.revision_esperada||typeof j.request_id!=='string'||!j.request_id||!j.inputs||Array.isArray(j.inputs))throw Error('borrador_invalido');
        for(const [id,value] of Object.entries(j.inputs))this.check(id,value);
        if(isAgentJob(j)){
          // R3-01: preserve and validate full agent authorization envelope on restore; reject stripped/tampered agent jobs.
          let validated;try{validated=validateAgentJobMetadata(j,this.id,this.model.activo);}catch{throw Error('borrador_invalido');}
          this.job={tipo:j.tipo,caso_id:this.id,board_case_id:validated.board_case_id,case_id:validated.case_id,escenario_id:j.escenario_id,revision_esperada:j.revision_esperada,base_version:validated.base_version,action:validated.action,inputs:clone(j.inputs),request_id:j.request_id,receipt_id:validated.receipt_id,payload_hash:validated.payload_hash,human_approval:clone(validated.human_approval),motivo:validated.motivo,cambios:clone(validated.cambios)};
        }else{
          this.job={tipo:j.tipo,caso_id:this.id,escenario_id:j.escenario_id,revision_esperada:j.revision_esperada,inputs:clone(j.inputs),request_id:j.request_id};
        }}
      this.verified=false;this.replayReady=false;this.error='copia_local';this.notify();
    }
    snapshot(){return {model:this.model,pending:this.pending,job:this.job,receipts:clone(this.receipts)};}
    canRecordReceipt(id){return !agentRequest(id)||(this.receipts.length<MAX_AGENT_RECEIPTS&&!this.receipts.some(r=>r.request_id===id));}
    readyReceipts(){return this.model&&this.verified&&!this.busy&&!this.error&&!this.dirty()?this.receipts.filter(r=>r.case_id===this.id).map(clone):[];}
    acknowledgeReceipt(receipt){const index=this.receipts.findIndex(r=>r.request_id===receipt?.request_id&&r.revision===receipt?.revision);if(index<0)return false;this.receipts.splice(index,1);this.notify();return true;}
    active(){return this.model.escenarios.find(e=>e.id===this.model.activo);}
    fieldNote(id){return id==='inCapRateMercado'&&this.model&&inactiveCapRate(this.active().inputs,this.model.estados[this.model.activo])?'No aplicado: valuación por m²':'';}
    dirty(){return !!this.job||Object.keys(this.pending).length>0;}
    acceptRead(model,discard=false){const m=validate(model,this.id);const drifted=this.dirty()&&!discard&&(m.revision!==this.model.revision||m.activo!==this.model.activo);this.replayReady=!!this.job&&!discard&&(!isAgentJob(this.job)||!drifted);if(drifted){this.verified=false;this.error='conflicto_revision';this.notify();return false;}this.model=m;this.verified=true;this.error='';if(discard){this.pending={};this.job=null;this.replayReady=false;}this.notify();return true;}
    values(){return Object.assign({},this.active().inputs,this.job?this.job.inputs:{},this.pending);}
    check(id,value){
      const c=this.model.campos.find(c=>c.id===id);
      if(!c||!c.editable||(value===null?!c.nullable:typeof value!=='number'||!Number.isFinite(value)||value<c.min||value>c.max||(c.kind==='integer'&&!Number.isInteger(value))))throw Error('campo_invalido');
    }
    change(id,value){
      if(this.versionBusy)throw Error('pendientes');this.check(id,value);
      this.pending[id]=value;this.notify();
    }
    retryable(){return !this.busy&&this.dirty()&&((this.verified&&this.error!=='conflicto_revision')||!!this.job&&this.replayReady);}
    async flush(opts={}){
      if(!this.retryable())return false;
      if(!this.job){
        const nextId=this.requestId();
        if(agentRequest(nextId)){this.error='human_presence_proof_required';this.notify();return false;}
        this.job={tipo:'sheet-cantidades',caso_id:this.id,escenario_id:this.model.activo,revision_esperada:this.model.revision,inputs:clone(this.pending),request_id:nextId};this.pending={};
      }
      if(!this.canRecordReceipt(this.job.request_id)){this.error='recibos_pendientes';this.notify();return false;}
      if(isAgentJob(this.job)){
        // R3-01 + R3-02: Centralized mandatory authorization guard for EVERY agent write (bridge.apply, UI retry, compact refresh, or direct store.flush).
        const throwOnAuthError=opts.throwOnAuthError===true;
        const failAuth=code=>{this.error=code;this.replayReady=false;this.notify();if(throwOnAuthError)throw Error(code);return false;};
        const nowFn=typeof opts.now==='function'?opts.now:this.now;
        const verifier=typeof opts.verifyAuthorization==='function'?opts.verifyAuthorization:(typeof this.verifyAuthorization==='function'?this.verifyAuthorization:(typeof globalThis.window?.YODBoardVerify==='function'?globalThis.window.YODBoardVerify:null));
        if(!this.verified||!this.model||this.job.caso_id!==this.id||this.job.escenario_id!==this.model.activo)return failAuth('conflicto_revision');
        let validated;
        try{validated=validateAgentJobMetadata(this.job,this.id,this.model.activo);}catch(err){return failAuth(err?.message==='borrador_invalido'?'human_presence_proof_required':(err?.message||'human_presence_proof_required'));}
        const nowMs=nowFn();
        if(nowMs>=Date.parse(validated.human_approval.expires_at))return failAuth('human_receipt_expired');
        if(this.model.revision!==validated.base_version||this.job.revision_esperada!==this.model.revision)return failAuth('conflicto_revision');
        const priorConsumed=this._consumedAgentReceipts.get(validated.receipt_id);
        if(priorConsumed&&(priorConsumed.request_id!==this.job.request_id||priorConsumed.payload_hash!==validated.payload_hash||priorConsumed.completed))return failAuth('human_receipt_reused');
        if(this.receipts.some(r=>r.request_id===this.job.request_id))return failAuth('human_receipt_reused');
        if(typeof verifier!=='function')return failAuth('human_approval_unverified');
        const jobRef=this.job,gen=this.generation;
        this.replayReady=false;this.busy=true;this.error='';this.notify();
        try{
          const recomputed=await sha256Hex(canonicalJson({action:'ppp_apply_adjustment',base_version:validated.base_version,board_case_id:validated.board_case_id,case_id:validated.case_id,kind:'board_adjustment',motivo:validated.motivo,scenario_id:jobRef.escenario_id,cambios:validated.cambios}));
          if(gen!==this.generation)return false;
          if(recomputed!==validated.payload_hash||recomputed!==validated.human_approval.payload_hash){this.busy=false;return failAuth('payload_hash_mismatch');}
          const executionId=typeof opts.execution_id==='string'&&opts.execution_id?opts.execution_id:('exec-'+(globalThis.crypto?.randomUUID?globalThis.crypto.randomUUID():String(nowMs)+'-'+Math.random().toString(16).slice(2,10)));
          const authReq={proposal_id:jobRef.request_id,receipt_id:validated.receipt_id,case_id:validated.case_id,board_case_id:validated.board_case_id,scenario_id:jobRef.escenario_id,action:'ppp_apply_adjustment',base_version:validated.base_version,payload_hash:validated.payload_hash,claim_write:true,execution_id:executionId};
          let auth;
          try{auth=await verifier(authReq);}catch(err){if(gen!==this.generation)return false;this.busy=false;return failAuth(err?.message||'human_approval_unverified');}
          if(gen!==this.generation)return false;
          // INT-04B + H-02: strict confirmation contract — require write_claimed===true, claim_state==='reserved',
          // valid & unexpired claim_expires_at (nowMs < expiresAtMs), non-empty claim_id, exact execution_id, and exact target/hash match.
          if(!auth||auth.ok!==true||auth.authorized!==true||auth.write_claimed!==true||auth.claim_state!=='reserved'||typeof auth.claim_id!=='string'||!auth.claim_id.trim()||auth.execution_id!==executionId||!isoStr(auth.claim_expires_at)||auth.receipt_id!==validated.receipt_id||auth.proposal_id!==jobRef.request_id||auth.case_id!==validated.case_id||auth.board_case_id!==validated.board_case_id||auth.scenario_id!==jobRef.escenario_id||auth.action!=='ppp_apply_adjustment'||auth.base_version!==validated.base_version||auth.payload_hash!==validated.payload_hash){
            this.busy=false;return failAuth(auth?.error==='board_changed'?'conflicto_revision':(auth?.error||'human_approval_unverified'));
          }
          const claimExpiresMs=Date.parse(auth.claim_expires_at);
          const checkClaimActive=typeof opts.isClaimActive==='function'?opts.isClaimActive:(typeof this.isClaimActive==='function'?this.isClaimActive:(typeof globalThis.window?.YODClaimFenceCheck==='function'?globalThis.window.YODClaimFenceCheck:null));
          const requireFence=opts.requireFenceChecker!==false;
          const writeClaim={claim_id:auth.claim_id,execution_id:executionId,request_id:jobRef.request_id,proposal_id:jobRef.request_id,receipt_id:validated.receipt_id,case_id:validated.case_id,board_case_id:validated.board_case_id,scenario_id:jobRef.escenario_id,action:'ppp_apply_adjustment',base_version:validated.base_version,payload_hash:validated.payload_hash,claim_state:auth.claim_state,claim_expires_at:auth.claim_expires_at,...(typeof auth.claim_signature==='string'&&auth.claim_signature?{claim_signature:auth.claim_signature}:{}),...(typeof auth.mutation_hash==='string'&&auth.mutation_hash?{mutation_hash:auth.mutation_hash}:{})};
          // Immediate pre-write TOCTOU, H-02 boundary, and H-01B mandatory fencing check AFTER await verifier(...) before calling this.post().
          const preWriteNow=nowFn();
          if(!Number.isFinite(claimExpiresMs)||preWriteNow>=claimExpiresMs){this.busy=false;return failAuth('write_claim_expired');}
          if(preWriteNow>=Date.parse(validated.human_approval.expires_at)){this.busy=false;return failAuth('human_receipt_expired');}
          try{assertWriteClaimActive(writeClaim,{now:nowFn,isClaimActive:checkClaimActive,requireFenceChecker:requireFence});}catch(err){this.busy=false;return failAuth(err?.message||'write_claim_fenced');}
          if(!this.verified||!this.model||this.job!==jobRef||this.id!==validated.board_case_id||this.model.activo!==jobRef.escenario_id||this.model.revision!==validated.base_version){this.busy=false;return failAuth('conflicto_revision');}
          const postConsumed=this._consumedAgentReceipts.get(validated.receipt_id);
          if(postConsumed&&(postConsumed.request_id!==jobRef.request_id||postConsumed.payload_hash!==validated.payload_hash||postConsumed.completed)){this.busy=false;return failAuth('human_receipt_reused');}
          this._consumedAgentReceipts.set(validated.receipt_id,{request_id:jobRef.request_id,payload_hash:validated.payload_hash,completed:false});
          const wireJob={tipo:jobRef.tipo,caso_id:jobRef.caso_id,escenario_id:jobRef.escenario_id,revision_esperada:jobRef.revision_esperada,inputs:clone(jobRef.inputs),request_id:jobRef.request_id,proposal_id:jobRef.request_id,receipt_id:validated.receipt_id,payload_hash:validated.payload_hash,claim_id:auth.claim_id,execution_id:executionId,claim_state:auth.claim_state,claim_expires_at:auth.claim_expires_at,...(typeof auth.claim_signature==='string'&&auth.claim_signature?{claim_signature:auth.claim_signature}:{}),...(typeof auth.mutation_hash==='string'&&auth.mutation_hash?{mutation_hash:auth.mutation_hash}:{}),write_claim:clone(writeClaim)};
          // Definitive pre-persistence boundary & fencing re-check immediately before invoking post().
          try{assertWriteClaimActive(wireJob.write_claim,{now:nowFn,isClaimActive:checkClaimActive,requireFenceChecker:requireFence});}catch(err){this.busy=false;return failAuth(err?.message||'write_claim_expired');}
          const r=await this.post(wireJob);if(gen!==this.generation)return false;if(!r.ok)throw Error(r.error||'no_confirmado');const m=validate(r,this.id);if(m.activo!==jobRef.escenario_id)throw Error('version_invalida');
          this._consumedAgentReceipts.set(validated.receipt_id,{request_id:jobRef.request_id,payload_hash:validated.payload_hash,completed:true});
          this.receipts.push({request_id:jobRef.request_id,case_id:this.id,scenario_id:jobRef.escenario_id,revision:m.revision,acknowledged_at:new Date().toISOString()});
          this.model=m;this.job=null;this.error='';this.verified=true;
          return true;
        }catch(e){
          if(throwOnAuthError&&!this.busy)throw e;
          const isClaimErr=e?.message==='write_claim_expired'||e?.message==='write_claim_fenced'||e?.message==='write_claim_fence_checker_required'||e?.message==='human_approval_unverified';
          if(isClaimErr){if(gen===this.generation){this.busy=false;return failAuth(e.message);}return false;}
          if(gen===this.generation){this.error=e.message==='conflicto_revision'?'conflicto_revision':'sin_confirmacion';}
          return false;
        }finally{if(gen===this.generation){this.busy=false;this.notify();}}
      }
      const replay=!this.verified&&this.replayReady;this.replayReady=false;this.busy=true;this.error='';this.notify();const gen=this.generation;
      try{const r=await this.post(clone(this.job));if(gen!==this.generation)return false;if(!r.ok)throw Error(r.error||'no_confirmado');const m=validate(r,this.id);if(m.activo!==this.job.escenario_id)throw Error('version_invalida');
        if(agentRequest(this.job.request_id))this.receipts.push({request_id:this.job.request_id,case_id:this.id,scenario_id:this.job.escenario_id,revision:m.revision,acknowledged_at:new Date().toISOString()});
        this.model=m;this.job=null;this.error='';this.verified=true;
        if(replay){const fresh=await this.get({recurso:'sheet-model',id:this.id});if(gen!==this.generation)return false;if(!fresh.ok)throw Error('sin_confirmacion');this.acceptRead(fresh);}
        return true;}
      catch(e){if(gen===this.generation){this.error=e.message==='conflicto_revision'?'conflicto_revision':'sin_confirmacion';if(replay)this.verified=false;}return false;}
      finally{if(gen===this.generation){this.busy=false;this.notify();}}
    }
    async refresh(discard=false){
      if(this.busy)return false;this.busy=true;this.notify();const gen=this.generation;
      try{const r=await this.get({recurso:'sheet-model',id:this.id});if(gen!==this.generation)return false;if(!r.ok)throw Error(r.error||'sin_confirmacion');const m=validate(r,this.id);
        return this.acceptRead(m,discard);
      }catch(e){if(gen===this.generation){this.verified=false;this.error='sin_confirmacion';}return false;}
      finally{if(gen===this.generation){this.busy=false;this.notify();}}
    }
    async version(action,id,name){
      if(this.busy||this.dirty()||!this.verified||this.error)throw Error('pendientes');this.busy=true;this.versionBusy=true;this.notify();const gen=this.generation;
      try{const r=await this.post({tipo:'sheet-version',caso_id:this.id,escenario_id:id,accion:action,nombre:name,revision_esperada:this.model.revision,request_id:this.requestId()});if(gen!==this.generation)return false;if(!r.ok)throw Error(r.error||'sin_confirmacion');this.model=validate(r,this.id);return true;}
      catch(e){if(gen===this.generation){this.error=e.message;this.verified=false;}throw e;}
      finally{if(gen===this.generation){this.busy=false;this.versionBusy=false;this.notify();}}
    }
    destroy(){this.generation++;this.busy=false;this.changed=()=>{};}
  }
  const escape=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const number=(v,percent=false)=>v===null||v===undefined||!Number.isFinite(v)?'—':new Intl.NumberFormat('es-MX',{maximumFractionDigits:percent?2:2,style:percent?'percent':'decimal'}).format(v);
  const CACHE='pyod_patrimonial_native_v1';
  function saveCache(value,storage=globalThis.localStorage){try{const id=value.metadata?.caso_id||value.model?.caso_id;if(!id)return false;storage.setItem(CACHE+':'+id,JSON.stringify(value));storage.setItem(CACHE+':last',id);return true;}catch{return false;}}
  function cached(id,storage=globalThis.localStorage){try{const old=JSON.parse(storage.getItem(CACHE)||'null');id=id||storage.getItem(CACHE+':last')||old?.metadata?.caso_id;if(!id)return null;const value=JSON.parse(storage.getItem(CACHE+':'+id)||'null');if(value?.model?.caso_id===id)return value;if(old?.model?.caso_id===id){saveCache(old,storage);return old;}return null;}catch{return null;}}
  function removeCache(id,storage=globalThis.localStorage){try{storage.removeItem(CACHE+':'+id);const old=JSON.parse(storage.getItem(CACHE)||'null');if(old?.model?.caso_id===id)storage.removeItem(CACHE);if(storage.getItem(CACHE+':last')===id)storage.removeItem(CACHE+':last');}catch{}}
  function bar(label,value,total){const known=Number.isFinite(value)&&Number.isFinite(total)&&total>0;const ratio=known?value/total:null;return `<div class="pn-bar"><span>${escape(label)}: ${known?number(ratio,true):'—'}</span><div class="pn-track"><i style="width:${known?Math.min(100,Math.max(0,ratio*100)):0}%"></i></div></div>`;}
  function mount({model,metadata,get,post,labelFor=id=>id,onNew,onCases,cache=null,verifyAuthorization=null,now=Date.now,isClaimActive=null}){
    const root=document.createElement('main');root.id='patrimonialNative';root.className='container';document.querySelector('main.container').before(root);
    const legacy=[...document.querySelectorAll('main.container, .sticky-header')].filter(e=>e!==root);legacy.forEach(e=>e.hidden=true);document.body.classList.add('patrimonial-native');
    const presentation=new URL(globalThis.location.href).searchParams;
    const compact=presentation.get('agent')==='1'&&presentation.get('view')!=='board'&&!!globalThis.PPPAgentCards;
    let timer=null,destroyed=false,agentBridge=null;const meta=clone(metadata);
    const metaKeys=['nombre_caso','palabra','notas_caso'];let metadataDraft=Object.fromEntries(metaKeys.map(k=>[k,String(cache?.metadataDraft?.[k]??meta[k]??'')]));
    const persist=()=>{store.receiptsPersisted=saveCache({metadata:meta,metadataDraft,...store.snapshot()});return store.receiptsPersisted;};
    const store=new Store({id:meta.caso_id,get,post,verifyAuthorization,now,isClaimActive,changed:()=>{paint();agentBridge?.publish();}});
    agentBridge=globalThis.PPPAgentBridge?.mount(store,{labelFor,verifyAuthorization,now,isClaimActive});
    function paint(){
      if(destroyed||!store.model)return;
      persist();
      const m=store.model,v=store.values(),st=m.estados[m.activo],blocked=store.busy||store.dirty()||!store.verified||!!store.error;
      const status=(store.busy?'Sincronizando cantidades…':store.error==='conflicto_revision'?'Otra edición cambió el libro. Tus cantidades pendientes siguen conservadas.':!store.verified?'Copia local: requiere verificar el libro.':store.error?'Sin confirmación: se conservan los resultados y cambios.':store.dirty()?'Cambios pendientes. Resultados de la última lectura confirmada.':'Lectura confirmada de Sheets')+(store.receipts.length?' · '+store.receipts.length+(store.receipts.length===1?' confirmación pendiente':' confirmaciones pendientes')+' de registrar con el autón.'+(store.receipts.length>=MAX_AGENT_RECEIPTS?' Recupera las confirmaciones antes de enviar otro ajuste del autón.':''):'')+(store.receipts.length&&!store.receiptsPersisted?' · No se pudo conservar la confirmación en este navegador; mantén abierta esta pestaña.':'');
      if(compact){globalThis.PPPAgentCards.render(root,{store,metadata:meta,labelFor,status,refresh:async()=>{const id=store.job?.request_id;await store.refresh();if(id&&store.job?.request_id===id){const ok=await store.flush();agentBridge?.receipt?.({request_id:id,ok,revision:store.model.revision,error:ok?null:(store.error||'sin_confirmacion')});}},onFocus:focus=>{store.viewFocus=focus;agentBridge?.publish();}});persist();return;}
      const fields=m.campos.filter(c=>c.id.startsWith('in'));
      const editor=c=>{const note=store.fieldNote(c.id),empty=v[c.id]===null||!!note&&v[c.id]===0;return `<label class="pn-field"><span>${escape(c.id==='inProf'?'Profundizar (0 no / 1 sí)':labelFor(c.id))}</span><input type="number" data-native-field="${c.id}" value="${empty?'':escape(v[c.id])}" min="${c.min}" max="${c.max}" step="${c.kind==='integer'?1:c.step||'any'}" ${!c.editable?'disabled':''} ${!c.nullable?'required':''} placeholder="${note?'No aplicado':'Pendiente'}"><small>${note|| (c.editable?(c.nullable?'Puede quedar pendiente':'Cantidad capturada'):'Calculado en Sheets')}</small></label>`;};
      const resultNames={capacidadConstruida:'Construcción máxima por CUS (m²)',capacidadRentable:'Capacidad rentable (m²)',promedioCapacidad:'Promedio rentable por puerta (m²)',rentableSeleccionado:'Rentable seleccionado (m²)',rentaMes:'Renta mensual',noi:'NOI anual',valorCap:'Valor del activo',yieldOnCost:'Rendimiento sobre inversión',equity:'Equity',mensCredito:'Pago mensual del crédito',coc:'Cash-on-Cash',dscr:'DSCR',patrimH:'Patrimonio al horizonte'};
      const confirmed=st.modeloValido;const pct=new Set(['yieldOnCost','coc']);
      const book=/^https:\/\/docs\.google\.com\/spreadsheets\/d\/[\w-]+(?:\/.*)?$/.test(m.libro_url||'')?m.libro_url:'';
      const summaries=[['Terreno y arquitectura',bar('Rentable / construido',st.capacidadRentable,st.capacidadConstruida)+bar('Mezcla / capacidad rentable',st.rentableSeleccionado,st.capacidadRentable)],['Renta e ingresos',bar('Renta efectiva / renta bruta',st.rentaEfectiva,st.rentaBrutaAnual)+bar('NOI / renta bruta',st.noi,st.rentaBrutaAnual)],['Inversión y costos',bar('Inversión / valor del activo',st.p.inversion,confirmed?st.valorCap:null)+bar('Seguro / inversión',st.seguroMonto,confirmed?st.p.inversion:null)],['Crédito',bar('Crédito / inversión',st.montoCredito,confirmed?st.p.inversion:null)+bar('Servicio anual / NOI',st.servicioAnual,st.noi)],['Horizonte patrimonial',bar('Valor activo / patrimonio final',st.valorH,st.patrimH)+bar('Flujo acumulado / patrimonio final',st.acumH,st.patrimH)]];
      root.innerHTML=`<div class="breadcrumb"><a href="index.html">Potenciales</a> / Patrimonial</div><h1>${escape(meta.nombre_caso||meta.palabra||'Patrimonial')}</h1><p class="pn-status" role="status">${escape(status)}</p><div class="pn-actions"><button data-action="refresh">Releer libro</button><button data-action="retry" ${store.retryable()?'':'disabled'}>Reintentar pendientes</button>${store.dirty()?'<button data-action="discard">Cargar libro y descartar cambios pendientes</button>':''}${book?`<a href="${escape(book)}" target="_blank" rel="noopener">Abrir libro canónico</a>`:''}<button data-action="cases">Mis casos</button><button data-action="new">Caso nuevo</button></div><div class="pn-summary">${summaries.map(([title,graphic])=>`<section class="pn-card"><h2>${title}</h2>${graphic}</section>`).join('')}</div>
        <section class="pn-card"><h2>Versiones del mismo proyecto</h2><div class="pn-versions">${m.escenarios.map((e,i)=>`<div><b>${i+1}. ${escape(e.nombre)}</b><span>${e.esBase?'Base · ':''}${e.activo?'Activa':''}</span><div class="pn-actions">${['activar','duplicar','renombrar','base','archivar'].map(a=>`<button data-version="${escape(e.id)}" data-operation="${a}" ${blocked||(a==='archivar'&&(e.esBase||e.activo))?'disabled':''}>${({activar:'Usar',duplicar:'Duplicar',renombrar:'Renombrar',base:'Marcar base',archivar:'Archivar'})[a]}</button>`).join('')}</div></div>`).join('')}</div><label>Nombre para duplicar o renombrar <input id="pnVersionName" maxlength="80"></label></section>
        <section class="pn-card"><h2>Capacidad y resultados</h2><p>${st.geometriaEstado==='EXCEDE_CUS'?'La mezcla excede la capacidad rentable por CUS. Se conservan tus cantidades; ajusta la mezcla o el supuesto con su fuente.':st.geometriaEstado==='PENDIENTE'?'Falta capturar terreno, CUS o porcentaje de pasillos. Los resultados financieros permanecen pendientes.':'El CUS capturado determina la capacidad. Verifica su fuente; este supuesto no acredita autorización urbanística.'}</p><div class="pn-grid">${Object.entries(resultNames).map(([k,title])=>`<div class="pn-result"><span>${title}</span><b data-native-result="${k}">${!confirmed&&!k.startsWith('capacidad')&&!['promedioCapacidad','rentableSeleccionado'].includes(k)?'—':number(st[k],pct.has(k))}</b></div>`).join('')}</div></section>
        <section class="pn-card"><h2>Cantidades y supuestos</h2><div class="pn-grid">${fields.map(editor).join('')}</div></section>
        <section class="pn-card"><h2>Mezcla por puerta</h2><p>Activa «Profundizar» para usar esta mezcla. Un espacio vacío conserva el supuesto global o promedio CUS; una renta de cero es una captura válida.</p><div class="pn-table"><table><thead><tr><th>Puerta</th><th>Tipo</th><th>Nivel</th><th>m² capturados</th><th>Renta capturada</th><th>m² usados</th><th>Renta usada</th><th>Fuente</th></tr></thead><tbody>${st.unidades.map((u,i)=>{const prefix='unidad'+String(i+1).padStart(2,'0')+'_';const select=(key,labels)=>`<select data-native-field="${prefix+key}"><option value="" ${v[prefix+key]===null?'selected':''}>Sin capturar</option>${labels.map((s,j)=>`<option value="${j}" ${v[prefix+key]===j?'selected':''}>${s}</option>`).join('')}</select>`;return `<tr><td>${i+1}</td><td>${select('tipo',['Depa','Local'])}</td><td>${select('nivel',['PB','PA','RT'])}</td><td><input type="number" min="0" max="20000" step="any" data-native-field="${prefix}m2" value="${v[prefix+'m2']===null?'':escape(v[prefix+'m2'])}" placeholder="Promedio CUS"></td><td><input type="number" min="0" max="1000000" step="any" data-native-field="${prefix}renta" value="${v[prefix+'renta']===null?'':escape(v[prefix+'renta'])}" placeholder="Renta global"></td><td>${number(u.m2)}</td><td>${number(u.renta)}</td><td>${escape(u.fuente_m2)} / ${escape(u.fuente_renta)}</td></tr>`;}).join('')}</tbody></table></div></section>
        <section class="pn-card"><h2>Comparación confirmada</h2><div class="pn-table"><table><thead><tr><th>Versión</th><th>Capacidad</th><th>NOI anual</th><th>Valor activo</th></tr></thead><tbody>${m.escenarios.map(e=>{const s=m.estados[e.id];return `<tr><td>${escape(e.nombre)}</td><td>${escape(s.geometriaEstado)}</td><td>${s.modeloValido?number(s.noi):'—'}</td><td>${s.modeloValido?number(s.valorCap):'—'}</td></tr>`;}).join('')}</tbody></table></div></section>
        <section class="pn-card"><h2>Horizonte patrimonial</h2><div class="pn-table"><table><thead><tr><th>Año</th><th>Valor</th><th>NOI</th><th>Flujo</th><th>Acumulado</th><th>Saldo deuda</th><th>Patrimonio</th><th>Crecimiento</th></tr></thead><tbody>${st.rows.map(r=>`<tr>${['a','valor','noiA','flujo','acum','saldo','patrim','crec'].map(k=>`<td>${number(r[k],k==='crec')}</td>`).join('')}</tr>`).join('')}</tbody></table></div></section><section class="pn-card"><h2>Datos del caso</h2><label>Nombre <input id="pnCaseName" value="${escape(metadataDraft.nombre_caso)}"></label><label>Palabra <input id="pnCaseWord" value="${escape(metadataDraft.palabra)}"></label><label>Notas <textarea id="pnCaseNotes">${escape(metadataDraft.notas_caso)}</textarea></label><div class="pn-actions"><button data-action="metadata" ${blocked?'disabled':''}>Guardar datos del caso</button><button data-action="export">Exportar lectura confirmada</button></div><p class="pn-message" role="status"></p></section>`;
      root.querySelectorAll('[data-native-field]').forEach(el=>el.addEventListener('change',()=>{try{store.change(el.dataset.nativeField,el.value===''?null:Number(el.value));clearTimeout(timer);timer=setTimeout(async()=>{await store.flush();if(!destroyed&&store.dirty()&&!store.error&&store.verified)timer=setTimeout(()=>store.flush(),450);},450);}catch(e){el.setCustomValidity('Revisa el rango y el tipo de esta cantidad');el.reportValidity();}}));
      root.querySelector('[data-action="refresh"]').onclick=()=>store.refresh();root.querySelector('[data-action="retry"]').onclick=()=>store.flush();
      const discard=root.querySelector('[data-action="discard"]');if(discard)discard.onclick=()=>store.refresh(true);
      root.querySelector('[data-action="new"]').onclick=()=>onNew();root.querySelector('[data-action="cases"]').onclick=()=>onCases();
      root.querySelector('[data-action="export"]').onclick=()=>{const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([JSON.stringify({metadata:meta,...store.snapshot()},null,2)],{type:'application/json'}));a.download='patrimonial-lectura.json';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000);};
      root.querySelector('[data-action="metadata"]').onclick=async()=>{if(blocked)return;const patch=clone(metadataDraft);store.busy=true;paint();try{const r=await post({tipo:'guardar',caso_id:meta.caso_id,...patch,correo:meta.correo,revision_esperada:store.model.revision,version_esperada:meta.version,sendEmail:false,request_id:store.requestId()});if(!r.ok)throw Error(r.error||'sin_confirmacion');if(destroyed)return;const confirmed=validate(r.calculo_sheet,store.id);if(!Number.isInteger(r.version)||r.version<=meta.version)throw Error('sin_confirmacion');store.acceptRead(confirmed);Object.assign(meta,patch,{version:r.version});}catch(e){if(!destroyed)store.error='sin_confirmacion';}finally{if(!destroyed){store.busy=false;paint();}}};
      root.querySelectorAll('[data-operation]').forEach(el=>el.onclick=()=>store.version(el.dataset.operation,el.dataset.version,root.querySelector('#pnVersionName').value).catch(()=>{}));
      root.querySelector('#pnCaseName').oninput=e=>{metadataDraft.nombre_caso=e.target.value;persist();};
      root.querySelector('#pnCaseWord').oninput=e=>{metadataDraft.palabra=e.target.value;persist();};
      root.querySelector('#pnCaseNotes').oninput=e=>{metadataDraft.notas_caso=e.target.value;persist();};
      persist();
    }
    let lastFocusRefreshAt=now();
    const onFocusRefresh=()=>{if(destroyed||compact||store.busy||store.dirty()||document.hidden)return;const ts=now();if(ts-lastFocusRefreshAt<5000)return;lastFocusRefreshAt=ts;void store.refresh();};
    const onVisibilityRefresh=()=>{if(!document.hidden)onFocusRefresh();};
    const hasDocVis=typeof document!=='undefined'&&typeof document.addEventListener==='function';
    const hasWinFocus=typeof window!=='undefined'&&typeof window.addEventListener==='function';
    if(hasDocVis)document.addEventListener('visibilitychange',onVisibilityRefresh);
    if(hasWinFocus)window.addEventListener('focus',onFocusRefresh);
    try{if(cache){store.restore(cache);if(model)store.acceptRead(model);}else store.load(model);}
    catch(err){destroyed=true;if(hasDocVis)document.removeEventListener('visibilitychange',onVisibilityRefresh);if(hasWinFocus)window.removeEventListener('focus',onFocusRefresh);agentBridge?.dispose();clearTimeout(timer);store.destroy();root.remove();legacy.forEach(e=>e.hidden=false);document.body.classList.remove('patrimonial-native');throw err;}
    return {store,destroy(){persist();destroyed=true;if(hasDocVis)document.removeEventListener('visibilitychange',onVisibilityRefresh);if(hasWinFocus)window.removeEventListener('focus',onFocusRefresh);agentBridge?.dispose();clearTimeout(timer);store.destroy();root.remove();legacy.forEach(e=>e.hidden=false);document.body.classList.remove('patrimonial-native');},clearCache(){removeCache(store.id);}};
  }
  return {Store,validate,validateReceipts,assertWriteClaimActive,createAuthorizedPatrimonialWriter,fenceWriteClaim,isWriteClaimFenced,clearWriteClaimFence,MAX_AGENT_RECEIPTS,mount,cached,saveCache,removeCache};
});

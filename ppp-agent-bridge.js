/* Shared PPP surface. Never transmits credentials and never calculates money. */
(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.PPPAgentBridge=api;})(typeof globalThis!=='undefined'?globalThis:this,function(){
 'use strict';
 const safeId=v=>typeof v==='string'&&/^[A-Za-z0-9_.:-]{1,256}$/.test(v);
 const plainObject=v=>v!==null&&typeof v==='object'&&!Array.isArray(v)&&(Object.getPrototypeOf(v)===Object.prototype||Object.getPrototypeOf(v)===null);
 const hex=(v,len)=>typeof v==='string'&&v.length===len&&/^[a-f0-9]+$/.test(v);
 const b64url=v=>typeof v==='string'&&v.length>0&&v.length<=512&&/^[A-Za-z0-9_-]+$/.test(v);
 const isoTime=v=>typeof v==='string'&&Number.isFinite(Date.parse(v));
 const HUMAN_RECEIPT_VERSION=2;
 const HUMAN_CHANNEL='webauthn_l2';
 const HUMAN_APPROVAL_KEYS=['version','receipt_id','case_id','board_case_id','scenario_id','proposal_id','action','base_version','payload_hash','channel','credential_id','challenge_id','sign_count','issued_at','expires_at','consumed_at','nonce','signature'];
 const exactKeys=(v,keys)=>plainObject(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.prototype.hasOwnProperty.call(v,k));

 function hasLoneSurrogate(str){
  if(typeof str!=='string')return false;
  for(let i=0;i<str.length;i++){
   const code=str.charCodeAt(i);
   if(code>=0xD800&&code<=0xDBFF){
    if(i+1>=str.length)return true;
    const next=str.charCodeAt(i+1);
    if(next<0xDC00||next>0xDFFF)return true;
    i++;
   }else if(code>=0xDC00&&code<=0xDFFF){
    return true;
   }
  }
  return false;
 }
 const JSON_NUMBER_RE=/^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?/;
 function parseCanonicalJsonStrict(rawText,{maxDepth=64}={}){
  if(typeof rawText!=='string')throw Error('invalid_json');
  if(hasLoneSurrogate(rawText))throw Error('invalid_json_unicode');
  const len=rawText.length;let i=0;
  const ws=()=>{while(i<len){const c=rawText.charCodeAt(i);if(c===0x20||c===0x09||c===0x0A||c===0x0D)i++;else break;}};
  const parseString=()=>{
   if(rawText.charCodeAt(i)!==0x22)throw Error('invalid_json');
   i++;let out='';
   while(i<len){
    const c=rawText.charCodeAt(i);
    if(c===0x22){i++;if(hasLoneSurrogate(out))throw Error('invalid_json_unicode');return out;}
    if(c<0x20)throw Error('invalid_json');
    if(c===0x5C){
     i++;if(i>=len)throw Error('invalid_json');
     const esc=rawText[i++];
     if(esc==='"'||esc==='\\'||esc==='/')out+=esc;
     else if(esc==='b')out+='\b';
     else if(esc==='f')out+='\f';
     else if(esc==='n')out+='\n';
     else if(esc==='r')out+='\r';
     else if(esc==='t')out+='\t';
     else if(esc==='u'){
      const h=rawText.slice(i,i+4);if(!/^[0-9a-fA-F]{4}$/.test(h))throw Error('invalid_json');
      out+=String.fromCharCode(parseInt(h,16));i+=4;
     }else throw Error('invalid_json');
    }else out+=rawText[i++];
   }
   throw Error('invalid_json');
  };
  const parseNumber=()=>{
   const m=JSON_NUMBER_RE.exec(rawText.slice(i));if(!m)throw Error('invalid_json_number');
   i+=m[0].length;const n=Number(m[0]);if(!Number.isFinite(n))throw Error('invalid_json_number');
   return Object.is(n,-0)?0:n;
  };
  const parseValue=depth=>{
   if(depth>maxDepth)throw Error('invalid_json');
   ws();if(i>=len)throw Error('invalid_json');
   const c=rawText[i];
   if(c==='"')return parseString();
   if(c==='{'){
    i++;ws();const obj={},seen=new Set();
    if(rawText[i]==='}'){i++;return obj;}
    while(true){
     ws();const key=parseString();
     if(seen.has(key))throw Error('duplicate_json_key');
     seen.add(key);ws();if(rawText[i]!==':')throw Error('invalid_json');i++;
     const val=parseValue(depth+1);
     Object.defineProperty(obj,key,{value:val,enumerable:true,writable:true,configurable:true});
     ws();if(rawText[i]==='}'){i++;return obj;}
     if(rawText[i]!==',')throw Error('invalid_json');i++;
    }
   }
   if(c==='['){
    i++;ws();const arr=[];
    if(rawText[i]===']'){i++;return arr;}
    while(true){
     arr.push(parseValue(depth+1));ws();
     if(rawText[i]===']'){i++;return arr;}
     if(rawText[i]!==',')throw Error('invalid_json');i++;
    }
   }
   if(c==='t'&&rawText.startsWith('true',i)){i+=4;return true;}
   if(c==='f'&&rawText.startsWith('false',i)){i+=5;return false;}
   if(c==='n'&&rawText.startsWith('null',i)){i+=4;return null;}
   if(c==='-'||(c>='0'&&c<='9'))return parseNumber();
   throw Error('invalid_json');
  };
  const result=parseValue(0);ws();if(i!==len)throw Error('invalid_json');return result;
 }
 const utf16Order=(a,b)=>(a<b?-1:a>b?1:0);
 function canonicalJson(value){
  if(value===null)return 'null';
  const t=typeof value;
  if(t==='boolean')return value?'true':'false';
  if(t==='number'){if(!Number.isFinite(value))throw Error('invalid_json_number');return Object.is(value,-0)?'0':JSON.stringify(value);}
  if(t==='string'){if(hasLoneSurrogate(value))throw Error('invalid_json_unicode');return JSON.stringify(value);}
  if(Array.isArray(value))return '['+value.map(item=>item===undefined?'null':canonicalJson(item)).join(',')+']';
  if(plainObject(value)){
   const keys=Object.keys(value).filter(k=>value[k]!==undefined).sort(utf16Order);
   for(const k of keys)if(hasLoneSurrogate(k))throw Error('invalid_json_unicode');
   return '{'+keys.map(k=>JSON.stringify(k)+':'+canonicalJson(value[k])).join(',')+'}';
  }
  throw Error('invalid_json_value');
 }
 async function sha256Hex(str){
  if(typeof globalThis.crypto?.subtle?.digest==='function'){
   const digest=await globalThis.crypto.subtle.digest('SHA-256',new TextEncoder().encode(str));
   return Array.from(new Uint8Array(digest),b=>b.toString(16).padStart(2,'0')).join('');
  }
  if(typeof require==='function')return require('node:crypto').createHash('sha256').update(str,'utf8').digest('hex');
  throw Error('human_approval_unverified');
 }
 function proposalBoardCaseId(p){return p?.board_case_id||p?.case_id||'';}
 function proposalLogicalCaseId(p){return p?.agent_case_id||p?.case_id||'';}
 function proposalBaseVersion(p){return p?.base_version||p?.revision||'';}
 function proposalCanonicalPayload(p){
  if(!p||typeof p!=='object')throw Error('propuesta_invalida');
  return{
   action:'ppp_apply_adjustment',
   base_version:proposalBaseVersion(p),
   board_case_id:proposalBoardCaseId(p),
   case_id:proposalLogicalCaseId(p),
   kind:'board_adjustment',
   motivo:p.motivo??'',
   scenario_id:p.scenario_id,
   cambios:(Array.isArray(p.cambios)?p.cambios:[]).map(c=>({campo:c.campo,antes:c.antes,valor:c.valor}))
  };
 }
 async function computeProposalPayloadHash(p){
  return sha256Hex(canonicalJson(proposalCanonicalPayload(p)));
 }
 function validateHumanApprovalEnvelope(p,expectedHash,nowMs){
  const a=p?.human_approval;
  if(p?.user_confirmed!==true||!exactKeys(a,HUMAN_APPROVAL_KEYS))throw Error('human_presence_proof_required');
  if(a.version!==HUMAN_RECEIPT_VERSION||a.channel!==HUMAN_CHANNEL)throw Error('human_presence_proof_required');
  if(!/^hclick-[a-f0-9-]{36}$/.test(a.receipt_id)||!/^hchal-[a-f0-9-]{36}$/.test(a.challenge_id)||!b64url(a.credential_id)||!Number.isInteger(a.sign_count)||a.sign_count<1)throw Error('invalid_human_receipt');
  if(a.proposal_id!==p.request_id||a.case_id!==proposalLogicalCaseId(p)||a.board_case_id!==proposalBoardCaseId(p)||a.scenario_id!==p.scenario_id||a.action!=='ppp_apply_adjustment'||a.base_version!==proposalBaseVersion(p))throw Error('human_receipt_mismatch');
  if(!hex(a.payload_hash,64)||a.payload_hash!==expectedHash||(p.payload_hash&&p.payload_hash!==expectedHash))throw Error('payload_hash_mismatch');
  if(!hex(a.nonce,32)||!hex(a.signature,64)||!isoTime(a.issued_at)||!isoTime(a.expires_at)||!isoTime(a.consumed_at))throw Error('invalid_human_receipt');
  const issued=Date.parse(a.issued_at),expires=Date.parse(a.expires_at),consumed=Date.parse(a.consumed_at);
  if(expires-issued!==120000||consumed<issued-5000||consumed>=expires)throw Error('invalid_human_receipt');
  if(nowMs>=expires)throw Error('human_receipt_expired');
  return a;
 }

 const storeLedger=new WeakMap();
 function ledgerFor(store){
  let entry=storeLedger.get(store);
  if(!entry){entry={consumedReceipts:new Map(),completedRequests:new Map()};storeLedger.set(store,entry);}
  return entry;
 }

 // Units are descriptors of patrimonial-sheet-v1, not conversions or financial calculations.
 // See patrimonial-sheet-schema.json and the labelled inputs in patrimonial.html.
 // Monetary outputs deliberately have no inferred currency.
 const patrimonialInputUnits={inUnidades:'count',inTerrenoM2:'m2',inCus:'ratio',inPasillosPct:'percent',
  inM2Construccion:'m2',inM2Rentable:'m2',inPasillosM2:'m2',inVacanciaPct:'percent',inOpexPct:'percent',
  inSeguroPct:'percent',inCapRateMercado:'percent',inPlusvaliaPct:'percent',inCreditoPct:'percent',
  inTasaCredito:'percent',inPlazoCredito:'year',inHorizonte:'year',inTasaAlternativa:'percent'};
 const patrimonialResultUnits={capacidadConstruida:'m2',yieldOnCost:'ratio',dscr:'ratio',coc:'ratio',recupAnios:'year',capMercado:'ratio'};
 function metadataFor(m,state,inputs,results){
  if(!safeId(m.modelo_tipo)||!safeId(m.modelo_revision))return null;
  const metadata={model_type:m.modelo_tipo,model_revision:m.modelo_revision};
  if(m.modelo_tipo!=='patrimonial'||m.modelo_revision!=='patrimonial-sheet-v1')return metadata;
  const years=state.p?.horizonte;
  if(Number.isInteger(years)&&years>=1&&years<=25)metadata.horizon={value:years,unit:'year'};
  const inputUnits=Object.fromEntries(Object.keys(inputs).map(key=>[key,patrimonialInputUnits[key]||
   (/^unidad(?:0[1-9]|[1-5][0-9]|60)_m2$/.test(key)?'m2':null)]).filter(([,unit])=>typeof unit==='string'));
  const resultUnits=Object.fromEntries(Object.entries(patrimonialResultUnits).filter(([key])=>Object.prototype.hasOwnProperty.call(results,key)));
  if(Object.keys(inputUnits).length)metadata.input_units=inputUnits;
  if(Object.keys(resultUnits).length)metadata.result_units=resultUnits;
  return metadata;
 }
 function snapshot(store,labelFor=id=>id){
  if(!store.model)return null;
  const m=store.model,active=store.active(),state=m.estados[m.activo],results={};
  for(const key of ['modeloValido','geometriaEstado','noi','rentaMes','valorCap','equity','patrimH','mensCredito','yieldOnCost','dscr','coc','capacidadConstruida','areaUtil','recupAnios','unidades']){
   const v=state[key];if(v===null||['string','boolean'].includes(typeof v)||typeof v==='number'&&Number.isFinite(v))results[key]=v;
  }
  if(m.modelo_tipo==='patrimonial'&&m.modelo_revision==='patrimonial-sheet-v1'){
   if(typeof state.porM2==='boolean')results.porM2=state.porM2;
   const cap=state.p?.capMercado;if(cap===null||typeof cap==='number'&&Number.isFinite(cap))results.capMercado=cap;
  }
  const metadata=metadataFor(m,state,active.inputs,results);
  if(metadata&&store.fieldNote?.('inCapRateMercado'))metadata.inactive_fields=['inCapRateMercado'];
  return{case_id:store.id,board_case_id:store.id,revision:m.revision,scenario_id:m.activo,scenario_name:active.nombre,...(metadata?{metadata}:{}),
   confirmed:store.verified&&!store.busy&&!store.error,pending:store.dirty(),observed_at:new Date().toISOString(),
   fields:m.campos.map(c=>({id:c.id,label:String(labelFor(c.id)||c.id).slice(0,160),min:c.min,max:c.max,editable:c.editable,nullable:c.nullable,kind:c.kind})),
   inputs:{...active.inputs},results,...(store.viewFocus?{focus:store.viewFocus}:{})};
 }
 function validateProposal(store,p){
  const targetBoardId=proposalBoardCaseId(p);
  if(!p||targetBoardId!==store.id||!safeId(p.request_id)||p.scenario_id!==store.model.activo||!Array.isArray(p.cambios)||!p.cambios.length||p.cambios.length>12)throw Error('propuesta_invalida');
  if(store.busy||store.versionBusy||!store.verified||store.error||store.dirty()||proposalBaseVersion(p)!==store.model.revision)throw Error('conflicto_revision');
  if(store.canRecordReceipt?.(p.request_id)===false)throw Error('recibos_pendientes');
  const inputs={},seen=new Set();
  for(const c of p.cambios){
   const f=store.model.campos.find(f=>f.id===c.campo),v=c.valor;
   if(!f?.editable||seen.has(c.campo)||(v===null?!f.nullable:typeof v!=='number'||!Number.isFinite(v)||v<f.min||v>f.max||f.kind==='integer'&&!Number.isInteger(v)))throw Error('campo_invalido');
   seen.add(c.campo);inputs[c.campo]=v;
  }
  return inputs;
 }
 async function apply(store,p,{verifyAuthorization=null,now=Date.now,isClaimActive=null}={}){
  if(!p||typeof p!=='object'||!safeId(p.request_id)||!Array.isArray(p.cambios)||!p.cambios.length||p.cambios.length>12)throw Error('propuesta_invalida');
  const targetBoardId=proposalBoardCaseId(p);
  const logicalCaseId=proposalLogicalCaseId(p);
  const baseVersion=proposalBaseVersion(p);
  if(targetBoardId!==store.id||p.scenario_id!==store.model?.activo)throw Error('propuesta_invalida');

  // R2-02 + R2-03 + R2-04: validate cryptographic human_approval envelope and canonical SHA-256 locally.
  const localHash=await computeProposalPayloadHash(p);
  const approval=validateHumanApprovalEnvelope(p,localHash,now());
  const ledger=ledgerFor(store);

  // Single-use & idempotency checks by receipt_id and request_id BEFORE any server call or flush.
  const priorReceipt=ledger.consumedReceipts.get(approval.receipt_id);
  if(priorReceipt){
   if(priorReceipt.request_id!==p.request_id||priorReceipt.payload_hash!==localHash)throw Error('human_receipt_reused');
   if(priorReceipt.completed){
    // Already written & confirmed: never write a second time with the same receipt.
    throw Error('human_receipt_reused');
   }
  }
  const priorRequest=ledger.completedRequests.get(p.request_id);
  if(priorRequest||store.receipts?.some(r=>r.request_id===p.request_id)){
   throw Error('human_receipt_reused');
  }

  // Verify financial version before calling server (S10).
  if(store.model.revision!==baseVersion||approval.base_version!==store.model.revision)throw Error('conflicto_revision');

  // R3-01 + R3-02: authoritative server verification + durable write claim is centralized inside store.flush()
  // so direct manual retries, compact refresh, and bridge.apply all pass the exact same fail-closed gate!
  const verifier=typeof verifyAuthorization==='function'?verifyAuthorization:(typeof store.verifyAuthorization==='function'?store.verifyAuthorization:null);
  if(typeof verifier!=='function')throw Error('human_approval_unverified');

  // Pending-job retry path: validate identity/hash match, then delegate to centralized store.flush() guard.
  if(store.job?.request_id===p.request_id){
   if(store.job.caso_id!==store.id||store.job.board_case_id!==targetBoardId||store.job.case_id!==logicalCaseId||store.job.escenario_id!==p.scenario_id||store.job.revision_esperada!==baseVersion||store.job.base_version!==baseVersion||store.job.action!=='ppp_apply_adjustment'||store.job.receipt_id!==approval.receipt_id||store.job.payload_hash!==localHash||JSON.stringify(store.job.inputs)!==JSON.stringify(Object.fromEntries(p.cambios.map(c=>[c.campo,c.valor]))))throw Error('propuesta_invalida');
   const flushed=await store.flush({verifyAuthorization:verifier,now,isClaimActive,throwOnAuthError:true});
   if(flushed){
    ledger.consumedReceipts.set(approval.receipt_id,{request_id:p.request_id,payload_hash:localHash,completed:true});
    ledger.completedRequests.set(p.request_id,{receipt_id:approval.receipt_id,payload_hash:localHash});
   }
   return flushed;
  }

  const inputs=validateProposal(store,p);
  const newJob={
   tipo:'sheet-cantidades',
   caso_id:store.id,
   board_case_id:targetBoardId,
   case_id:logicalCaseId,
   escenario_id:store.model.activo,
   revision_esperada:store.model.revision,
   base_version:baseVersion,
   action:'ppp_apply_adjustment',
   inputs,
   request_id:p.request_id,
   receipt_id:approval.receipt_id,
   payload_hash:localHash,
   human_approval:JSON.parse(JSON.stringify(approval)),
   motivo:p.motivo??'',
   cambios:p.cambios.map(c=>({campo:c.campo,antes:c.antes,valor:c.valor}))
  };
  store.job=newJob;
  let flushed;
  try{
   flushed=await store.flush({verifyAuthorization:verifier,now,isClaimActive,throwOnAuthError:true});
  }catch(err){
   // Never leave a never-sent rejected proposal dirty in store.job.
   if(store.job===newJob){store.job=null;store.error='';store.notify();}
   throw err;
  }
  ledger.consumedReceipts.set(approval.receipt_id,{request_id:p.request_id,payload_hash:localHash,completed:flushed===true});
  if(flushed){
   ledger.completedRequests.set(p.request_id,{receipt_id:approval.receipt_id,payload_hash:localHash});
  }
  return flushed;
 }
 const SAFE_APPLY_ERRORS=new Set(['conflicto_revision','recibos_pendientes','campo_invalido','propuesta_invalida','human_presence_proof_required','human_approval_unverified','human_receipt_reused','human_receipt_revoked','human_receipt_expired','human_receipt_mismatch','invalid_human_receipt','payload_hash_mismatch','board_changed','write_already_claimed','write_claim_expired','write_claim_fenced','write_claim_fence_checker_required','voice_credential_cannot_approve','human_approver_not_authorized']);
 const OFFICIAL_CLOUDFLARE_HOST_ORIGIN='https://yod-portal.pages.dev';
 function resolveTrustedHostOrigin(win){
  try{
   const origin=win?.location?.origin;
   if(typeof origin!=='string'||!origin||origin==='null')return null;
   const ref=win?.document?.referrer;
   if(typeof ref!=='string'||!ref)return null;
   const u=new URL(ref);
   if(u.origin===origin&&/^\/yod-portal\/despacho3d\//.test(u.pathname))return origin;
   if(u.origin===OFFICIAL_CLOUDFLARE_HOST_ORIGIN&&(/^\/despacho3d\//.test(u.pathname)||u.pathname==='/'))return OFFICIAL_CLOUDFLARE_HOST_ORIGIN;
   return null;
  }catch{return null;}
 }
 function mount(store,{win=window,labelFor=id=>id,verifyAuthorization=null,now=Date.now,isClaimActive=null}={}){
  if(win.parent===win||new URL(win.location.href).searchParams.get('agent')!=='1')return{publish(){},dispose(){}};
  const hostOrigin=resolveTrustedHostOrigin(win);
  if(!hostOrigin)return{publish(){},dispose(){}};
  const verifier=typeof verifyAuthorization==='function'?verifyAuthorization:(typeof win.YODBoardVerify==='function'?win.YODBoardVerify:null);
  const claimChecker=typeof isClaimActive==='function'?isClaimActive:(typeof win.YODClaimFenceCheck==='function'?win.YODClaimFenceCheck:null);
  if(verifier&&typeof store.verifyAuthorization!=='function')store.verifyAuthorization=verifier;
  if(claimChecker&&typeof store.isClaimActive!=='function')store.isClaimActive=claimChecker;
  if(typeof now==='function'&&store.now===Date.now)store.now=now;
  let nonce=null,disposed=false,busy=false;
  function send(payload){if(nonce&&!disposed)win.parent.postMessage({type:'yod:ppp:state',version:1,contract_version:'ppp-bridge-v1',nonce,...payload},hostOrigin);}
  function publish(replay=true){const value=snapshot(store,labelFor);if(value)send({board:value});if(replay&&!busy)for(const receipt of store.readyReceipts?.()||[])send({receipt:{ok:true,...receipt}});}
  async function receive(e){
   if(disposed||e.origin!==hostOrigin||e.source!==win.parent)return;
   const m=e.data;if(!m||m.version!==1||m.case_id!==store.id)return;
   if(m.type==='yod:ppp:hello'&&safeId(m.nonce)){nonce=m.nonce;publish();return;}
   if(m.nonce!==nonce||!nonce)return;
   if(m.type==='yod:ppp:read'){publish();return;}
   if(m.type==='yod:ppp:receipt-ack'){store.acknowledgeReceipt?.({request_id:m.request_id,revision:m.revision});return;}
   if(m.type!=='yod:ppp:apply'||busy)return;
   busy=true;
   try{
    const proposal=m.proposal&&typeof m.proposal==='object'&&m.human_approval&&!m.proposal.human_approval?{...m.proposal,human_approval:m.human_approval}:m.proposal;
    const ok=await apply(store,proposal,{verifyAuthorization:verifier,now,isClaimActive:claimChecker});
    publish();
    const saved=store.receipts?.find(r=>r.request_id===proposal.request_id);
    send({receipt:ok&&saved?{ok:true,...saved}:{request_id:proposal.request_id,ok,revision:store.model.revision,error:ok?null:'sin_confirmacion'}});
   }catch(err){
    const code=SAFE_APPLY_ERRORS.has(err?.message)?err.message:'propuesta_invalida';
    send({receipt:{request_id:m.proposal?.request_id,ok:false,error:code}});
   }finally{busy=false;}
  }
  win.addEventListener('message',receive);
  return{publish,receipt(receipt){publish(false);const saved=store.receipts?.find(r=>r.request_id===receipt.request_id);send({receipt:receipt.ok&&saved?{ok:true,...saved}:receipt});},dispose(){disposed=true;nonce=null;win.removeEventListener('message',receive);}};
 }
 return{snapshot,validateProposal,apply,mount,canonicalJson,parseCanonicalJsonStrict,proposalCanonicalPayload,computeProposalPayloadHash};
});

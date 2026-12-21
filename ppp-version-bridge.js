/* Read the existing PPP and its saved variants. Native volume proposals delegate
   to the authenticated transport; this bridge never calculates finances. */
(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.PPPVersionBridge=api;})(typeof globalThis!=='undefined'?globalThis:this,function(){
 'use strict';
 const id=v=>typeof v==='string'&&/^[A-Za-z0-9_.:-]{1,200}$/.test(v);
 const copy=v=>JSON.parse(JSON.stringify(v));
 const plainObject=v=>v!==null&&typeof v==='object'&&!Array.isArray(v)&&(Object.getPrototypeOf(v)===Object.prototype||Object.getPrototypeOf(v)===null);
 const hex=(v,len)=>typeof v==='string'&&v.length===len&&/^[a-f0-9]+$/.test(v);
 const b64url=v=>typeof v==='string'&&v.length>0&&v.length<=512&&/^[A-Za-z0-9_-]+$/.test(v);
 const isoTime=v=>typeof v==='string'&&Number.isFinite(Date.parse(v));
 const HUMAN_RECEIPT_VERSION=2;
 const HUMAN_CHANNEL='webauthn_l2';
 const HUMAN_APPROVAL_KEYS=['version','receipt_id','case_id','board_case_id','scenario_id','proposal_id','action','base_version','payload_hash','channel','credential_id','challenge_id','sign_count','issued_at','expires_at','consumed_at','nonce','signature'];
 const exactKeys=(v,keys)=>plainObject(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.prototype.hasOwnProperty.call(v,k));
 const FROZEN_EXACT_RE=/^(frozen|congelado)$/i;
 const ARCHIVED_EXACT_RE=/^(archived|archivado)$/i;
 const READONLY_EXACT_RE=/^(read_only|readonly)$/i;
 const SAFE_KIND_RE=/^[A-Za-z0-9_.:-]{1,40}$/;
 function statusTokenOf(v){
  if(!v||typeof v!=='object'||Array.isArray(v))return '';
  const status=typeof v.estado==='string'?v.estado:(typeof v.status==='string'?v.status:'');
  return status.trim();
 }
 function hasFrozenFlag(v){
  if(!v||typeof v!=='object'||Array.isArray(v))return false;
  return v.frozen===true||v.congelado===true||FROZEN_EXACT_RE.test(statusTokenOf(v));
 }
 function hasArchivedFlag(v){
  if(!v||typeof v!=='object'||Array.isArray(v))return false;
  return v.archived===true||v.archivado===true||ARCHIVED_EXACT_RE.test(statusTokenOf(v));
 }
 function hasReadOnlyFlag(v){
  if(!v||typeof v!=='object'||Array.isArray(v))return false;
  return v.read_only===true||v.readOnly===true||READONLY_EXACT_RE.test(statusTokenOf(v));
 }
 function isWriteBlockedEntry(v){
  return hasFrozenFlag(v)||hasArchivedFlag(v)||hasReadOnlyFlag(v);
 }
 function extractScenarioMeta(raw,stateEntry=null,{caseFrozen=false,caseReadOnly=false,caseArchived=false,frozenIds=null,readOnlyIds=null,archivedIds=null,activeId=null}={}){
  const sid=raw?.id;
  const archived=Boolean(caseArchived||(sid&&archivedIds?.has(sid))||hasArchivedFlag(raw)||hasArchivedFlag(stateEntry));
  const frozen=Boolean(caseFrozen||(sid&&frozenIds?.has(sid))||hasFrozenFlag(raw)||hasFrozenFlag(stateEntry));
  const read_only=Boolean(caseReadOnly||(sid&&readOnlyIds?.has(sid))||hasReadOnlyFlag(raw)||hasReadOnlyFlag(stateEntry));
  const parentCandidate=raw?.parent_scenario_id||raw?.parentScenarioId||stateEntry?.parent_scenario_id||stateEntry?.parentScenarioId||null;
  const parent_scenario_id=id(parentCandidate)&&parentCandidate!==sid?parentCandidate:null;
  const kindRaw=raw?.variant_kind||raw?.variantKind||stateEntry?.variant_kind||stateEntry?.variantKind||(raw?.simulated===true||stateEntry?.simulated===true?'simulated':(parent_scenario_id?'simulated':(raw?.base===true||raw?.isBase===true||raw?.esBase===true?'base':null)));
  const variant_kind=typeof kindRaw==='string'&&SAFE_KIND_RE.test(kindRaw.trim())?kindRaw.trim():null;
  const base=Boolean(raw?.base===true||raw?.isBase===true||raw?.esBase===true||variant_kind==='base');
  const active=Boolean(sid&&activeId&&sid===activeId);
  return{
   base,
   active,
   frozen,
   read_only,
   archived,
   ...(parent_scenario_id?{parent_scenario_id}:{}),
   ...(variant_kind?{variant_kind}:{})
  };
 }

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
 function nativeProposalCanonicalPayload(p){
  return{
   action:'ppp_apply_native_volumes',
   base_version:p.base_version||p.base_revision||p.revision,
   board_case_id:p.board_case_id,
   case_id:p.case_id,
   kind:'native_volumes',
   motivo:p.motivo??'',
   scenario_id:p.scenario_id,
   before_volumes:p.before_volumes,
   volumes:p.volumes
  };
 }
 function validateNativeHumanApproval(proposal,expectedHash,nowMs){
  const a=proposal?.human_approval;
  const baseVer=proposal?.base_version||proposal?.base_revision||proposal?.revision||'';
  if(proposal?.user_confirmed!==true||!exactKeys(a,HUMAN_APPROVAL_KEYS))throw Error('human_presence_proof_required');
  if(a.version!==HUMAN_RECEIPT_VERSION||a.channel!==HUMAN_CHANNEL)throw Error('human_presence_proof_required');
  if(!/^hclick-[a-f0-9-]{36}$/.test(a.receipt_id)||!/^hchal-[a-f0-9-]{36}$/.test(a.challenge_id)||!b64url(a.credential_id)||!Number.isInteger(a.sign_count)||a.sign_count<1)throw Error('invalid_human_receipt');
  if(a.proposal_id!==proposal.request_id||a.case_id!==proposal.case_id||a.board_case_id!==proposal.board_case_id||a.scenario_id!==proposal.scenario_id||a.action!=='ppp_apply_native_volumes'||a.base_version!==baseVer)throw Error('human_receipt_mismatch');
  if(!hex(a.payload_hash,64)||a.payload_hash!==expectedHash||(proposal.payload_hash&&proposal.payload_hash!==expectedHash))throw Error('payload_hash_mismatch');
  if(!hex(a.nonce,32)||!hex(a.signature,64)||!isoTime(a.issued_at)||!isoTime(a.expires_at)||!isoTime(a.consumed_at))throw Error('invalid_human_receipt');
  const issued=Date.parse(a.issued_at),expires=Date.parse(a.expires_at),consumed=Date.parse(a.consumed_at);
  if(expires-issued!==120000||consumed<issued-5000||consumed>=expires)throw Error('invalid_human_receipt');
  if(nowMs>=expires)throw Error('human_receipt_expired');
  return a;
 }

 function versions(value){
  if(!Array.isArray(value)||!value.length||value.length>100)throw Error('invalid_versions');
  const seen=new Set();return value.map(v=>{
   if(!v||!id(v.id)||seen.has(v.id)||typeof v.nombre!=='string'||!v.inputs||Array.isArray(v.inputs))throw Error('invalid_versions');
   seen.add(v.id);const inputs={};for(const [k,n]of Object.entries(v.inputs))if(/^in[A-Z]\w*$/.test(k)&&(n===null||typeof n==='number'&&Number.isFinite(n)))inputs[k]=n;
   return {id:v.id,nombre:v.nombre.slice(0,160),inputs};
  });
 }
 // Historical boards append new versions and do not record per-version timestamps.
 // Preserve that registration order; never manufacture a date from a label.
 function latestRegistered(value){return versions(value).at(-1).id;}
 function create({modelType,read,win=globalThis.window,volumeContract=null,applyVolumes=null,verifyAuthorization=null,now=Date.now,isClaimActive=null,requireFenceChecker=true}={}){
  if(!['macrolotes','vertical','patrimonial'].includes(modelType)||typeof read!=='function')throw Error('invalid_adapter');
  let saved=null,defended=null,binding=null,nonce=null,disposed=false,verified=false,focus=null;
  const navigationRequests=new Map(),volumeRequests=new Map(),consumedReceipts=new Map();let volumeBusy=false;
  const navigationTargets=new Set(['plan','terreno','ventas','costos','calendario','volumenes','dArq','dVentas','dCostos','dMacro','dDota','dVolumenes']);
  const verifier=typeof verifyAuthorization==='function'?verifyAuthorization:(typeof win?.YODBoardVerify==='function'?win.YODBoardVerify:null);
  const claimChecker=typeof isClaimActive==='function'?isClaimActive:(typeof win?.YODClaimFenceCheck==='function'?win.YODClaimFenceCheck:null);
  function observeFocus(event){
   const card=event?.target?.closest?.('.ppp-card[data-card],.card[data-card]');
   if(card){const title=card.querySelector('.ppp-title,h3,h2')?.textContent?.trim()||card.dataset.card;focus={card:card.dataset.card,title:String(title).slice(0,160),fields:[...card.querySelectorAll('input[id]')].map(n=>n.id).filter(k=>/^in[A-Z]\w*$/.test(k))};}
   publish();
  }
  const embedded=win&&win.parent!==win&&new URL(win.location.href).searchParams.get('agent')==='1';
  const OFFICIAL_CLOUDFLARE_HOST_ORIGIN='https://yod-portal.pages.dev';
  let hostOrigin=null;
  if(embedded)try{
   const u=new URL(win.document.referrer);
   if(u.origin===win.location.origin&&/^\/yod-portal\/despacho3d\//.test(u.pathname))hostOrigin=win.location.origin;
   else if(u.origin===OFFICIAL_CLOUDFLARE_HOST_ORIGIN&&(/^\/despacho3d\//.test(u.pathname)||u.pathname==='/'))hostOrigin=OFFICIAL_CLOUDFLARE_HOST_ORIGIN;
  }catch{}
  const permitted=Boolean(hostOrigin);
  function isScenarioWriteBlocked(scenarioId,current=null){
   if(saved?.caseFrozen||saved?.caseReadOnly||saved?.caseArchived)return true;
   for(const sid of [scenarioId,defended]){
    if(!sid)continue;
    if(saved?.frozenIds?.has(sid)||saved?.readOnlyIds?.has(sid)||saved?.archivedIds?.has(sid))return true;
   }
   if(current&&(isWriteBlockedEntry(current)||isWriteBlockedEntry(current.scenarios?.find?.(s=>s?.id===scenarioId||s?.id===defended))))return true;
   return false;
  }
  function remember({caseId,revision,scenarios,active,states=null,native=false,volumesByScenario=null,volumeCapability=null,frozen=false,readOnly=false,read_only=false,archived=false,frozenScenarios=null,readOnlyScenarios=null,archivedScenarios=null}){
   if(!id(caseId)||typeof revision!=='string'||!revision)throw Error('invalid_case');
   const list=versions(scenarios);if(!list.some(v=>v.id===active))throw Error('invalid_active');
   if(saved?.caseId!==caseId){defended=null;binding=null;nonce=null;focus=null;navigationRequests.clear();volumeRequests.clear();consumedReceipts.clear();}
   const capability=modelType==='vertical'&&native===true?volumeContract?.capability?.(volumeCapability):null,collections={};
   if(capability)for(const v of list)if(volumesByScenario?.[v.id]!==undefined)collections[v.id]=volumeContract.collection(volumesByScenario[v.id],capability.max_volumes);
   const frozenIds=new Set(),readOnlyIds=new Set(),archivedIds=new Set();
   if(Array.isArray(scenarios))for(const sc of scenarios){
    if(!sc||!id(sc.id))continue;
    const st=states?.[sc.id]||null;
    if(hasFrozenFlag(sc)||hasFrozenFlag(st))frozenIds.add(sc.id);
    if(hasReadOnlyFlag(sc)||hasReadOnlyFlag(st))readOnlyIds.add(sc.id);
    if(hasArchivedFlag(sc)||hasArchivedFlag(st))archivedIds.add(sc.id);
   }
   if(Array.isArray(frozenScenarios))for(const sid of frozenScenarios)if(id(sid))frozenIds.add(sid);
   if(Array.isArray(readOnlyScenarios))for(const sid of readOnlyScenarios)if(id(sid))readOnlyIds.add(sid);
   if(Array.isArray(archivedScenarios))for(const sid of archivedScenarios)if(id(sid))archivedIds.add(sid);
   const caseFrozen=Boolean(frozen);
   const caseReadOnly=Boolean(readOnly||read_only);
   const caseArchived=Boolean(archived);
   const scenarioMeta=new Map();
   if(Array.isArray(scenarios)){
    for(const sc of scenarios){
     if(sc&&id(sc.id))scenarioMeta.set(sc.id,extractScenarioMeta(sc,states?.[sc.id]||null,{caseFrozen,caseReadOnly,caseArchived,frozenIds,readOnlyIds,archivedIds,activeId:active}));
    }
   }
   saved={caseId,revision,list,active,states:copy(states||{}),native:native===true,volumeCapability:capability,volumes:collections,caseFrozen,caseReadOnly,caseArchived,frozenIds,readOnlyIds,archivedIds,scenarioMeta};verified=true;
   if(!defended)defended=binding?.scenario_id||latestRegistered(list);
   publish();
  }
  function snapshot(){
   if(!saved||!binding)return null;
   const current=read(),version=saved.list.find(v=>v.id===defended);
   if(!version||current.caseId!==saved.caseId)return null;
   const live=versions(current.scenarios),viewed=live.find(v=>v.id===current.active);
   const same=JSON.stringify(live)===JSON.stringify(saved.list);
   const keys=[...new Set([...saved.list,...live].flatMap(v=>Object.keys(v.inputs)))];
   const canonical=Object.fromEntries(keys.map(k=>[k,Object.hasOwn(version.inputs,k)?version.inputs[k]:null]));
   const observed={...(viewed?.inputs||{})};
   if(current.pending&&current.draftInputs&&typeof current.draftInputs==='object')for(const[k,v]of Object.entries(current.draftInputs))if(keys.includes(k)&&(v===null||typeof v==='number'&&Number.isFinite(v)))observed[k]=v;
   const sharedFocus=focus&&id(focus.card)&&focus.title?{card:focus.card,title:focus.title,fields:focus.fields.filter(k=>keys.includes(k))}:null;
   const results={};if(saved.native){for(const [k,v]of Object.entries(saved.states[defended]||{}))if(/^[a-zA-Z][a-zA-Z0-9_]{0,60}$/.test(k)&&(v===null||typeof v==='boolean'||typeof v==='number'&&Number.isFinite(v)||typeof v==='string'&&v.length<160))results[k]=v;}
   const liveById=new Map((Array.isArray(current.scenarios)?current.scenarios:[]).filter(s=>s&&id(s.id)).map(s=>[s.id,s]));
   const currentCaseFrozen=Boolean(saved.caseFrozen||hasFrozenFlag(current));
   const currentCaseReadOnly=Boolean(saved.caseReadOnly||hasReadOnlyFlag(current));
   const currentCaseArchived=Boolean(saved.caseArchived||hasArchivedFlag(current));
   const scenarioEntries=saved.list.map(v=>{
    const savedMeta=saved.scenarioMeta?.get(v.id)||extractScenarioMeta(v,saved.states?.[v.id]||null,{caseFrozen:currentCaseFrozen,caseReadOnly:currentCaseReadOnly,caseArchived:currentCaseArchived,frozenIds:saved.frozenIds,readOnlyIds:saved.readOnlyIds,archivedIds:saved.archivedIds,activeId:current.active});
    const liveRaw=liveById.get(v.id);
    const liveMeta=liveRaw?extractScenarioMeta(liveRaw,null,{caseFrozen:currentCaseFrozen,caseReadOnly:currentCaseReadOnly,caseArchived:currentCaseArchived,frozenIds:saved.frozenIds,readOnlyIds:saved.readOnlyIds,archivedIds:saved.archivedIds,activeId:current.active}):null;
    const frozen=Boolean(savedMeta.frozen||liveMeta?.frozen||currentCaseFrozen||saved.frozenIds?.has(v.id));
    const read_only=Boolean(savedMeta.read_only||liveMeta?.read_only||currentCaseReadOnly||saved.readOnlyIds?.has(v.id));
    const archived=Boolean(savedMeta.archived||liveMeta?.archived||currentCaseArchived||saved.archivedIds?.has(v.id));
    const parent_scenario_id=savedMeta.parent_scenario_id||liveMeta?.parent_scenario_id||null;
    const variant_kind=savedMeta.variant_kind||liveMeta?.variant_kind||null;
    const base=Boolean(savedMeta.base||liveMeta?.base);
    return{
     id:v.id,
     name:v.nombre,
     base,
     active:v.id===current.active,
     frozen,
     read_only,
     archived,
     ...(parent_scenario_id?{parent_scenario_id}:{}),
     ...(variant_kind?{variant_kind}:{})
    };
   });
   const defendedEntry=scenarioEntries.find(e=>e.id===defended)||{id:defended,name:version.nombre,base:false,active:defended===current.active,frozen:currentCaseFrozen,read_only:currentCaseReadOnly,archived:currentCaseArchived};
   const defendedBlocked=Boolean(defendedEntry.frozen||defendedEntry.read_only||defendedEntry.archived||isScenarioWriteBlocked(defended,current));
   const defendedEditableVariant=!defendedBlocked&&(Boolean(defendedEntry.parent_scenario_id)||defendedEntry.variant_kind==='simulated');
   return {case_id:binding.case_id,board_case_id:saved.caseId,revision:saved.revision,scenario_id:defended,scenario_name:version.nombre,
    base:defendedEntry.base,active:defendedEntry.active,frozen:defendedEntry.frozen,read_only:defendedEntry.read_only,archived:defendedEntry.archived,
    ...(defendedEntry.parent_scenario_id?{parent_scenario_id:defendedEntry.parent_scenario_id}:{}),
    ...(defendedEntry.variant_kind?{variant_kind:defendedEntry.variant_kind}:{}),
    ...(defendedEditableVariant?{simulated:true}:{}),
    confirmed:verified&&!current.busy&&!current.error,pending:!same||!!current.pending,observed_at:new Date().toISOString(),
    fields:keys.map(k=>({id:k,label:String(current.labels?.[k]||k).slice(0,160),min:-Number.MAX_VALUE,max:Number.MAX_VALUE,editable:false,nullable:true,kind:'number'})),
    inputs:copy(canonical),results,...(saved.volumes[defended]?{volumes:copy(saved.volumes[defended]),capabilities:{volumes:{...saved.volumeCapability,write:saved.volumeCapability.write&&!defendedBlocked&&typeof applyVolumes==='function'&&verified&&!current.busy&&!current.error&&!current.pending&&current.active===defended}}}:{}),...(sharedFocus?{focus:sharedFocus}:{}),metadata:{model_type:modelType,model_revision:saved.native?'sheet-observation-v1':'saved-inputs-v1'},
    version_context:{board_case_id:saved.caseId,defended_scenario_id:defended,viewed_scenario_id:current.active,
     viewed_scenario_name:viewed?.nombre||'',registration_basis:'saved_array_order',read_only:!defendedEditableVariant,
     versions:scenarioEntries,...(viewed?{viewed_inputs:copy(observed)}:{})}};
  }
  function settleAck(ack,proposal,volumes,originalCase,send){
   if(ack?.ok===false&&ack.status==='rejected'){
    if(ack.request_id!==proposal.request_id||ack.case_id!==originalCase||ack.board_case_id!==originalCase||ack.scenario_id!==proposal.scenario_id||ack.base_revision!==proposal.revision||!ack.prewrite_rejection)throw Error('sin_confirmacion');
    const receipt={...ack,case_id:binding.agent_case_id||binding.case_id};volumeRequests.get(proposal.request_id).receipt=copy(receipt);publish();send(receipt);return;
   }
   const superseded=ack?.status==='confirmed_superseded',currentRevision=superseded?ack.current_revision:ack?.revision,currentCollection=superseded?ack.current_collection:ack?.native_collection;
   if(ack?.ok!==true||ack.status!==undefined&&!superseded||ack.request_id!==proposal.request_id||ack.case_id!==originalCase||ack.scenario_id!==proposal.scenario_id||typeof ack.revision!=='string'||saved.revision!==currentRevision||superseded&&ack.revision===currentRevision||!verified||read().caseId!==originalCase||!volumeContract.equalDrivers(ack.native_collection,volumes,saved.volumeCapability.max_volumes)||!volumeContract.equal(saved.volumes[proposal.scenario_id],currentCollection,saved.volumeCapability.max_volumes)||typeof ack.calculated!=='boolean')throw Error('sin_confirmacion');
   const receipt={...ack,case_id:binding.agent_case_id||binding.case_id,base_revision:proposal.revision};volumeRequests.get(proposal.request_id).receipt=copy(receipt);publish();send(receipt);
  }
  function replayCachedReceipt(previous,proposal,send){
   const receipt=copy(previous.receipt),current=getVerifiedContext();
   if(receipt.status==='rejected'){send(receipt);return;}
   if(saved.revision!==receipt.revision){if(!current||!saved.volumes[proposal.scenario_id])throw Error('sin_confirmacion');receipt.status='confirmed_superseded';receipt.current_revision=saved.revision;receipt.current_collection=copy(saved.volumes[proposal.scenario_id]);}
   send(receipt);
  }
  // R2-02: strictly read-only receipt reconciliation route (yod:ppp:volumes-receipt).
  // NEVER initiates a new write and ALWAYS passes reconcile:true, write_allowed:false.
  async function reconcileNativeVolumes(proposal){
   const originalNonce=nonce,originalBinding=binding,originalCase=saved?.caseId;
   const send=receipt=>{if(!disposed&&hostOrigin&&nonce===originalNonce&&binding===originalBinding&&saved?.caseId===originalCase)win.parent.postMessage({type:'yod:ppp:state',version:1,contract_version:'ppp-bridge-v1',nonce,receipt},hostOrigin);};
   if(volumeBusy)return;
   try{
    if(modelType!=='vertical'||!saved?.native||!saved.volumeCapability?.read||typeof applyVolumes!=='function'||proposal?.kind!=='native_volumes'||!id(proposal.request_id)||proposal.case_id!==(binding.agent_case_id||binding.case_id)||proposal.board_case_id!==saved.caseId||proposal.scenario_id!==defended)throw Error('propuesta_invalida');
    const volumes=volumeContract.collection(proposal.volumes,saved.volumeCapability.max_volumes,true);
    const fingerprint=JSON.stringify([proposal.case_id,proposal.scenario_id,proposal.revision,volumes]);
    const previous=volumeRequests.get(proposal.request_id);
    if(previous&&previous.fingerprint!==fingerprint)throw Error('request_id_reused');
    if(previous?.receipt){replayCachedReceipt(previous,proposal,send);return;}
    const current=read();
    if(!verified||current.caseId!==saved.caseId||current.active!==proposal.scenario_id||current.busy||current.error)throw Error('sin_confirmacion');
    if(!previous){
     if(volumeRequests.size>=40)throw Error('recibos_pendientes');
     volumeRequests.set(proposal.request_id,{fingerprint,readOnly:true});
    }
    volumeBusy=true;
    const ack=await applyVolumes({context:{verified:true,ready:true,model_type:'vertical',case_id:originalCase,scenario_id:proposal.scenario_id,revision:proposal.revision,native_collection:copy(saved.volumes[defended]),native_capability:copy(saved.volumeCapability)},volumes,request_id:proposal.request_id,reconcile:true,write_allowed:false});
    if(disposed||saved?.caseId!==originalCase||nonce!==originalNonce||binding!==originalBinding)return;
    settleAck(ack,proposal,volumes,originalCase,send);
   }catch(error){send({ok:false,request_id:proposal?.request_id,error:error.message||'propuesta_invalida'});}
   finally{volumeBusy=false;}
  }
  // R2-02: strictly separated authorized write route (yod:ppp:apply).
  // Demands WebAuthn L2 human_approval + authoritative server verification + exact revision/destination + single-use receipt BEFORE calling applyVolumes.
  async function applyNativeVolumes(proposal){
   const originalNonce=nonce,originalBinding=binding,originalCase=saved?.caseId;
   const send=receipt=>{if(!disposed&&hostOrigin&&nonce===originalNonce&&binding===originalBinding&&saved?.caseId===originalCase)win.parent.postMessage({type:'yod:ppp:state',version:1,contract_version:'ppp-bridge-v1',nonce,receipt},hostOrigin);};
   if(volumeBusy)return;
   volumeBusy=true;
   try{
    if(proposal?.reconcile_only===true)throw Error('propuesta_invalida');
    if(modelType!=='vertical'||!saved?.native||!saved.volumeCapability?.read||typeof applyVolumes!=='function'||proposal?.kind!=='native_volumes'||!id(proposal.request_id)||proposal.case_id!==(binding.agent_case_id||binding.case_id)||proposal.board_case_id!==saved.caseId||proposal.scenario_id!==defended)throw Error('propuesta_invalida');
    if(isScenarioWriteBlocked(proposal.scenario_id,read()))throw Error('escenario_congelado');
    if(!saved.volumeCapability.write)throw Error('propuesta_invalida');
    const volumes=volumeContract.collection(proposal.volumes,saved.volumeCapability.max_volumes,true);
    const fingerprint=JSON.stringify([proposal.case_id,proposal.scenario_id,proposal.revision,volumes]);
    const previous=volumeRequests.get(proposal.request_id);
    if(previous&&previous.fingerprint!==fingerprint)throw Error('request_id_reused');
    if(previous?.receipt){replayCachedReceipt(previous,proposal,send);return;}
    // An uncertain prior attempt on this request_id MUST reconcile read-only, never initiate a blind second write.
    if(previous){
     const ack=await applyVolumes({context:{verified:true,ready:true,model_type:'vertical',case_id:originalCase,scenario_id:proposal.scenario_id,revision:proposal.revision,native_collection:copy(saved.volumes[defended]),native_capability:copy(saved.volumeCapability)},volumes,request_id:proposal.request_id,reconcile:true,write_allowed:false});
     if(disposed||saved?.caseId!==originalCase||nonce!==originalNonce||binding!==originalBinding)return;
     settleAck(ack,proposal,volumes,originalCase,send);
     return;
    }

    // 1. Validate local board context, financial base version (S10), and timing window.
    const context=getVerifiedContext(),requested=Date.parse(proposal.apply_requested_at),expires=Date.parse(proposal.apply_expires_at),nowMs=now();
    if(!context||context.scenario_id!==defended||proposal.revision!==saved.revision||!volumeContract.equal(proposal.before_volumes,saved.volumes[defended],saved.volumeCapability.max_volumes))throw Error('conflicto_revision');
    if(proposal.user_confirmed!==true||!Number.isFinite(requested)||!Number.isFinite(expires)||requested>nowMs+5000||expires<=nowMs||expires<=requested||expires-requested>300000)throw Error('confirmation_required');

    // 2. Validate cryptographic WebAuthn L2 human_approval envelope + RFC 8785 SHA-256 payload_hash.
    const localHash=await sha256Hex(canonicalJson(nativeProposalCanonicalPayload(proposal)));
    const approval=validateNativeHumanApproval(proposal,localHash,nowMs);
    const baseVersion=proposal.base_version||proposal.base_revision||proposal.revision;
    if(approval.base_version!==saved.revision)throw Error('conflicto_revision');

    // 3. Single-use receipt check BEFORE contacting server or mutating state.
    if(consumedReceipts.has(approval.receipt_id))throw Error('human_receipt_reused');

    // 4. R3-02: Mandatory authoritative server verification + durable atomic write claim (fail-closed!).
    if(typeof verifier!=='function')throw Error('human_approval_unverified');
    const executionId='exec-'+(globalThis.crypto?.randomUUID?globalThis.crypto.randomUUID():String(nowMs)+'-'+Math.random().toString(16).slice(2,10));
    let auth;
    try{
     auth=await verifier({
      proposal_id:proposal.request_id,
      receipt_id:approval.receipt_id,
      case_id:proposal.case_id,
      board_case_id:saved.caseId,
      scenario_id:proposal.scenario_id,
      action:'ppp_apply_native_volumes',
      base_version:baseVersion,
      payload_hash:localHash,
      claim_write:true,
      execution_id:executionId
     });
    }catch(err){throw Error(err?.message||'human_approval_unverified');}
    // INT-04B + H-02: strict confirmation contract — require write_claimed===true, claim_state==='reserved',
    // valid & unexpired claim_expires_at (now < expires_at), non-empty claim_id, exact execution_id, and exact target/hash match.
    if(!auth||auth.ok!==true||auth.authorized!==true||auth.write_claimed!==true||auth.claim_state!=='reserved'||typeof auth.claim_id!=='string'||!auth.claim_id.trim()||auth.execution_id!==executionId||!isoTime(auth.claim_expires_at)||auth.receipt_id!==approval.receipt_id||auth.proposal_id!==proposal.request_id||auth.case_id!==proposal.case_id||auth.board_case_id!==saved.caseId||auth.scenario_id!==proposal.scenario_id||auth.action!=='ppp_apply_native_volumes'||auth.base_version!==baseVersion||auth.payload_hash!==localHash){
     throw Error(auth?.error==='board_changed'?'conflicto_revision':auth?.error||'human_approval_unverified');
    }
    const claimExpiresMs=Date.parse(auth.claim_expires_at);
    const writeClaim={claim_id:auth.claim_id,execution_id:executionId,request_id:proposal.request_id,proposal_id:proposal.request_id,receipt_id:approval.receipt_id,case_id:proposal.case_id,board_case_id:saved.caseId,scenario_id:proposal.scenario_id,action:'ppp_apply_native_volumes',base_version:baseVersion,payload_hash:localHash,claim_state:auth.claim_state,claim_expires_at:auth.claim_expires_at,...(typeof auth.claim_signature==='string'&&auth.claim_signature?{claim_signature:auth.claim_signature}:{}),...(typeof auth.mutation_hash==='string'&&auth.mutation_hash?{mutation_hash:auth.mutation_hash}:{})};

    // 5. Immediate pre-write TOCTOU, H-02 boundary, and H-01B mandatory fencing re-check AFTER await verifier(...) before calling applyVolumes.
    if(disposed||saved?.caseId!==originalCase||nonce!==originalNonce||binding!==originalBinding)return;
    const preWriteNow=now();
    if(!Number.isFinite(claimExpiresMs)||preWriteNow>=claimExpiresMs)throw Error('write_claim_expired');
    if(preWriteNow>=Date.parse(approval.expires_at))throw Error('human_receipt_expired');
    if(globalThis.YODWriteClaimFence?.isFenced?.(writeClaim))throw Error('write_claim_fenced');
    if(requireFenceChecker!==false&&typeof claimChecker!=='function')throw Error('write_claim_fence_checker_required');
    if(typeof claimChecker==='function'&&claimChecker(writeClaim)!==true){
     globalThis.YODWriteClaimFence?.fence?.(writeClaim);
     throw Error('write_claim_fenced');
    }
    if(isScenarioWriteBlocked(proposal.scenario_id,read()))throw Error('escenario_congelado');
    const freshContext=getVerifiedContext();
    if(!freshContext||freshContext.scenario_id!==defended||saved.revision!==baseVersion||!volumeContract.equal(proposal.before_volumes,saved.volumes[defended],saved.volumeCapability.max_volumes))throw Error('conflicto_revision');
    if(consumedReceipts.has(approval.receipt_id))throw Error('human_receipt_reused');
    if(volumeRequests.size>=40)throw Error('recibos_pendientes');

    // 6. Atomically record single-use receipt & request intent BEFORE transport write, passing full write_claim envelope to definitive writer.
    if(typeof volumeContract?.assertWriteClaimActive==='function')volumeContract.assertWriteClaimActive(writeClaim,{now,isClaimActive:claimChecker,requireFenceChecker});
    consumedReceipts.set(approval.receipt_id,{request_id:proposal.request_id,payload_hash:localHash,fingerprint});
    volumeRequests.set(proposal.request_id,{fingerprint,receipt_id:approval.receipt_id,claim_id:auth.claim_id,execution_id:executionId});
    const ack=await applyVolumes({context:{verified:true,ready:true,model_type:'vertical',case_id:originalCase,scenario_id:proposal.scenario_id,revision:proposal.revision,native_collection:copy(saved.volumes[defended]),native_capability:copy(saved.volumeCapability)},volumes,request_id:proposal.request_id,proposal_id:proposal.request_id,payload_hash:localHash,claim_id:auth.claim_id,execution_id:executionId,claim_state:auth.claim_state,claim_expires_at:auth.claim_expires_at,...(typeof auth.claim_signature==='string'&&auth.claim_signature?{claim_signature:auth.claim_signature}:{}),...(typeof auth.mutation_hash==='string'&&auth.mutation_hash?{mutation_hash:auth.mutation_hash}:{}),write_claim:copy(writeClaim),reconcile:false,write_allowed:true,human_approval:copy(approval)});
    if(disposed||saved?.caseId!==originalCase||nonce!==originalNonce||binding!==originalBinding)return;
    settleAck(ack,proposal,volumes,originalCase,send);
   }catch(error){send({ok:false,request_id:proposal?.request_id,error:error.message||'propuesta_invalida'});}
   finally{volumeBusy=false;}
  }
  function getVerifiedContext(){
   try{
    if(!saved||!binding||!verified||!saved.native)return null;
    const current=read();if(current.caseId!==saved.caseId||current.busy||current.error||current.pending||!saved.list.some(v=>v.id===current.active)||JSON.stringify(versions(current.scenarios))!==JSON.stringify(saved.list))return null;
    return {case_id:binding.agent_case_id||binding.case_id,board_case_id:saved.caseId,scenario_id:current.active,defended_scenario_id:defended,revision:saved.revision,confirmed:true,pending:false,volume_draft:binding.volume_draft===true};
   }catch{return null;}
  }
  function publish(){if(disposed||!permitted||!nonce)return;try{const board=snapshot();if(board)win.parent.postMessage({type:'yod:ppp:state',version:1,contract_version:'ppp-bridge-v1',nonce,board,capabilities:{navigate:true},navigation_context:getVerifiedContext()},hostOrigin);}catch{/* A local draft cannot be promoted to an authorized snapshot. */}}
  function navigate(m){
   if(!id(m.request_id)||typeof m.target!=='string')return;
   const fingerprint=JSON.stringify([m.target,m.scenario_id,m.revision,m.board_case_id||binding.case_id]);
   let previous=navigationRequests.get(m.request_id);
   if(!previous){if(navigationRequests.size>=40)navigationRequests.delete(navigationRequests.keys().next().value);previous={fingerprint,attempted:false};navigationRequests.set(m.request_id,previous);}
   let status='unavailable',code='view_unavailable',section=null,context=getVerifiedContext();
   if(previous.fingerprint!==fingerprint)code='request_id_reused';
   else if(!navigationTargets.has(m.target)){status='unsupported';code='target_unsupported';}
   else if(!context)code='reading_unconfirmed';
   else if(m.board_case_id!==undefined&&m.board_case_id!==saved.caseId)code='case_changed';
   else if(typeof m.revision!=='string'||m.revision!==context.revision)code='revision_changed';
   else if(!id(m.scenario_id)||m.scenario_id!==context.scenario_id)code='scenario_changed';
   else if(win.document.activeElement?.isContentEditable||win.document.activeElement?.matches?.('input,textarea,select,[contenteditable="true"],[contenteditable=""]')||win.document.activeElement?.closest?.('[contenteditable="true"],[contenteditable=""]'))code='editing_in_progress';
   else if(typeof win.PPPView?.navigate!=='function'||typeof win.PPPView?.navigationState!=='function'){status='unsupported';code='navigation_not_installed';}
   else{
    try{
     if(!previous.attempted){previous.attempted=true;win.PPPView.navigate(m.target);}
     const observed=win.PPPView.navigationState(m.target),fresh=getVerifiedContext();
     if(fresh&&fresh.board_case_id===context.board_case_id&&fresh.scenario_id===context.scenario_id&&fresh.revision===context.revision&&observed?.status==='confirmed'&&typeof observed.section_id==='string'){
      status='confirmed';code=null;section=observed.section_id;context=fresh;
     }else{status=observed?.status==='unsupported'?'unsupported':'unavailable';code=observed?.code||'view_not_confirmed';}
    }catch{code='view_unavailable';}
   }
   win.parent.postMessage({type:'yod:ppp:navigation',version:1,contract_version:'ppp-bridge-v1',nonce,case_id:binding.case_id,request_id:m.request_id,target:m.target,status,...(code?{code}:{}),...(context?{observed:{case_id:context.case_id,board_case_id:context.board_case_id,scenario_id:context.scenario_id,revision:context.revision,tab:'ppp',target:m.target,...(section?{section_id:section}:{})}}:{})},hostOrigin);
  }
  function receive(e){
   if(disposed||!permitted||e.source!==win.parent||e.origin!==hostOrigin)return;
   const m=e.data;if(!m||m.version!==1||!id(m.case_id)||!saved)return;
   if(m.type==='yod:ppp:hello'){
    if(!id(m.nonce)||(m.board_case_id||m.case_id)!==saved.caseId)return;
    if(m.scenario_id!==undefined&&!saved.list.some(v=>v.id===m.scenario_id))return;
    // Binding and pinned version cannot be replaced within one handshake.
    if(nonce&&(nonce!==m.nonce||binding.case_id!==m.case_id||(m.scenario_id!==undefined&&m.scenario_id!==defended)))return;
    binding=binding||{case_id:m.case_id,scenario_id:m.scenario_id,...(id(m.agent_case_id)?{agent_case_id:m.agent_case_id}:{}),volume_draft:m.presentation?.volume_draft===true};nonce=m.nonce;
    if(m.scenario_id)defended=m.scenario_id;publish();return;
   }
   if(m.nonce!==nonce||m.case_id!==binding?.case_id)return;
   if(m.type==='yod:ppp:navigate'){navigate(m);return;}
   if(m.type==='yod:ppp:volumes-receipt'){void reconcileNativeVolumes(m.proposal);return;}
   if(m.type==='yod:ppp:read')publish();
   if(m.type==='yod:ppp:apply'){
    if(m.proposal?.kind==='native_volumes'){
     const proposal=m.human_approval&&!m.proposal.human_approval?{...m.proposal,human_approval:m.human_approval}:m.proposal;
     void applyNativeVolumes(proposal);
     return;
    }
    win.parent.postMessage({type:'yod:ppp:state',version:1,contract_version:'ppp-bridge-v1',nonce,receipt:{ok:false,request_id:m.proposal?.request_id,error:'read_only_model'}},hostOrigin);
   }
  }
  if(permitted){win.addEventListener('message',receive);for(const name of ['click','input','focusin'])win.document.addEventListener?.(name,observeFocus);}
  return {remember,publish,snapshot,getVerifiedContext,selectScenario(scenarioId){if(!saved||!id(scenarioId)||!saved.list.some(v=>v.id===scenarioId))return false;defended=scenarioId;publish();return true;},invalidate(){verified=false;publish();},dispose(){disposed=true;saved=null;binding=null;nonce=null;navigationRequests.clear();volumeRequests.clear();consumedReceipts.clear();if(permitted){win.removeEventListener('message',receive);for(const name of ['click','input','focusin'])win.document.removeEventListener?.(name,observeFocus);}}};
 }
 return {create,latestRegistered,versions,canonicalJson,nativeProposalCanonicalPayload};
});

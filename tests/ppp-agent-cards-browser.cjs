'use strict';
// Actual PPP HTML/Store/bridge, synthetic transport only. Never reaches a business endpoint.
const {chromium,webkit}=require('playwright'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {install}=require('./ppp-fixture.js'),fixture=require('./fixtures/patrimonial-native.json'),bridge=require('../ppp-agent-bridge.js');
async function signProposal(proposal,seq){
 const payload_hash=await bridge.computeProposalPayloadHash(proposal);
 const issued=Date.now(),id=String(seq).padStart(12,'0');
 return{...proposal,user_confirmed:true,payload_hash,human_approval:{version:2,receipt_id:'hclick-11111111-1111-4111-8111-'+id,case_id:proposal.case_id,board_case_id:proposal.board_case_id||proposal.case_id,scenario_id:proposal.scenario_id,proposal_id:proposal.request_id,action:'ppp_apply_adjustment',base_version:proposal.revision,payload_hash,channel:'webauthn_l2',credential_id:'AQIDBA',challenge_id:'hchal-22222222-2222-4222-8222-'+id,sign_count:seq,issued_at:new Date(issued).toISOString(),expires_at:new Date(issued+120000).toISOString(),consumed_at:new Date(issued).toISOString(),nonce:'a'.repeat(32),signature:'b'.repeat(64)}};
}
(async()=>{for(const [name,engine] of Object.entries({chromium,webkit})){
 const browser=await engine.launch();try{for(const width of [1280,390]){
  const context=await browser.newContext({viewport:{width,height:900},reducedMotion:'reduce'});await install(context,{seed:null});
  await context.addInitScript(()=>{
   if(!location.pathname.includes('/potenciales-yod/'))return;
   window.YODBoardVerify=async req=>({ok:true,authorized:true,write_claimed:true,claim_state:'reserved',claim_id:'wclaim-'+req.proposal_id,execution_id:req.execution_id,claim_expires_at:new Date(Date.now()+29000).toISOString(),receipt_id:req.receipt_id,proposal_id:req.proposal_id,case_id:req.case_id,board_case_id:req.board_case_id,scenario_id:req.scenario_id,action:req.action,base_version:req.base_version,payload_hash:req.payload_hash});
   window.YODClaimFenceCheck=()=>true;
  });
  let model=structuredClone(fixture),posts=[],loseReceipt=false;const receipts=new Map();model.escenarios.find(e=>e.id===model.activo).inputs.inTerrenoM2=500;
  await context.route('https://script.google.com/**',async route=>{
   const req=route.request(),u=new URL(req.url());let out={ok:true};
   if(req.method()==='POST'){const b=req.postDataJSON();if(!b)return route.abort();if(b.tipo==='sheet-cantidades'){
    posts.push(b);assert.equal(b.caso_id,model.caso_id);if(receipts.has(b.request_id))out=receipts.get(b.request_id);else if(loseReceipt){assert.equal(b.revision_esperada,model.revision);loseReceipt=false;out={ok:false,error:'sin_confirmacion'};}else{assert.equal(b.revision_esperada,model.revision);
    Object.assign(model.escenarios.find(e=>e.id===model.activo).inputs,b.inputs);model.revision+='x';receipts.set(b.request_id,structuredClone(model));out=model;}
   }}else if(u.searchParams.get('recurso')==='caso')out={ok:true,caso:{caso_id:model.caso_id,nombre_caso:'Proyecto de prueba',palabra:'ensayo',version:1,calculo_sheet:model}};
   else if(u.searchParams.get('recurso')==='sheet-model')out=model;
   else if(u.searchParams.get('recurso')==='canje')out={ok:true,token:'sy-synthetic-browser-session',boards:'PT',rol:'admin'};
   else if(u.searchParams.get('recurso')==='lista')out={ok:true,casos:[],config:{}};
   await route.fulfill({contentType:'application/json',body:JSON.stringify(out)});
  });
  await context.route('https://ppp.test/yod-portal/despacho3d/__cards',route=>route.fulfill({contentType:'text/html',body:'<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1"><body style="margin:0"><iframe src="/potenciales-yod/patrimonial.html?open=synthetic-case&agent=1&embed=1" style="width:100%;height:100vh;border:0"></iframe><script>window.messages=[];window.send=(type,extra={})=>document.querySelector("iframe").contentWindow.postMessage({type,version:1,nonce:"test-cards-102",case_id:"synthetic-case",...extra},location.origin);addEventListener("message",e=>{if(e.source===document.querySelector("iframe").contentWindow&&e.origin===location.origin){messages.push(e.data);if(e.data.board)window.board=e.data.board;}});document.querySelector("iframe").onload=()=>send("yod:ppp:hello");</script>'}));
  const page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto('https://ppp.test/yod-portal/despacho3d/__cards');
  const frame=page.frameLocator('iframe');await frame.locator('.pn-data-card').first().waitFor();
  await page.evaluate(()=>send('yod:ppp:hello'));
  await page.waitForFunction(()=>window.board?.confirmed);
  assert.equal(await frame.locator('.pn-data-card').count(),6);assert.equal(await frame.locator('.pn-data-card[open]').count(),0);
  assert.equal(await frame.locator('#patrimonialNative input').count(),0);
  await frame.locator('[data-card=terreno] summary').click();
  assert.equal(await frame.locator('[data-input=inTerrenoM2] strong').innerText(),'500');
  await page.waitForFunction(()=>window.board?.focus?.card==='terreno');
  assert.equal(await page.evaluate(()=>board.fields.length),269);
  const p1=await signProposal({request_id:'board-synthetic-cards',case_id:model.caso_id,scenario_id:model.activo,revision:model.revision,motivo:'Corrección solicitada',cambios:[{campo:'inTerrenoM2',antes:500,valor:644}]},1);
  await page.evaluate(proposal=>send('yod:ppp:apply',{proposal}),p1);
  await page.waitForFunction(()=>messages.some(m=>m.receipt?.ok));
  assert.equal(posts.length,1);assert.deepEqual(posts[0].inputs,{inTerrenoM2:644});
  assert.equal(await frame.locator('[data-input=inTerrenoM2] strong').innerText(),'644');
  assert.equal(await frame.locator('.pn-data-card[open]').count(),1);
  assert.equal(await page.evaluate(()=>board.inputs.inTerrenoM2),644);
  await frame.locator('[data-card=ingresos] summary').click();
  await frame.locator('[data-card=terreno]:not([open])').waitFor();
  assert.equal(await frame.locator('.pn-data-card[open]').count(),1);
  await frame.locator('[data-card=ingresos] summary').press('Enter');
  assert.equal(await frame.locator('.pn-data-card[open]').count(),0);
  assert.ok(await frame.locator('body').evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  if(process.env.PPP_SCREENSHOTS){fs.mkdirSync(process.env.PPP_SCREENSHOTS,{recursive:true});await page.screenshot({path:path.join(process.env.PPP_SCREENSHOTS,name+'-agent-cards-'+width+'.png')});if(name==='chromium')console.log('PPP_CARDS_'+width+'='+ (await page.screenshot({type:'jpeg',quality:65})).toString('base64'));}
  // Lost ACK: same request, no duplicate write, recovered without manual data entry.
  loseReceipt=true;
  const p2=await signProposal({request_id:'board-synthetic-lost',case_id:model.caso_id,scenario_id:model.activo,revision:model.revision,motivo:'Corrección solicitada',cambios:[{campo:'inTerrenoM2',antes:644,valor:700}]},2);
  await page.evaluate(proposal=>send('yod:ppp:apply',{proposal}),p2);
  await page.waitForFunction(()=>messages.some(m=>m.receipt?.request_id==='board-synthetic-lost'&&!m.receipt.ok));
  await frame.getByRole('button',{name:'Comprobar guardado'}).click();
  await page.waitForFunction(()=>messages.some(m=>m.receipt?.request_id==='board-synthetic-lost'&&m.receipt.ok));
  assert.equal(posts.length,3);assert.equal(posts[1].request_id,posts[2].request_id);assert.equal(receipts.size,2);
  // Reload the canonical, non-embedded PPP against the same synthetic book.
  const canonical=await context.newPage();await canonical.goto('https://ppp.test/potenciales-yod/patrimonial.html?open=synthetic-case');
  await canonical.locator('#patrimonialNative').waitFor();
  assert.equal(await canonical.locator('[data-native-field=inTerrenoM2]').inputValue(),'700');
  // The station uses the original board while retaining the exact same collaboration protocol.
  loseReceipt=false;
  await page.evaluate(()=>{window.board=null;document.querySelector('iframe').src='/potenciales-yod/patrimonial.html?open=synthetic-case&agent=1&embed=1&view=board';});
  await frame.locator('[data-native-field=inTerrenoM2]').waitFor();
  await page.evaluate(()=>send('yod:ppp:hello'));
  await page.waitForFunction(()=>window.board?.confirmed);
  assert.equal(await frame.locator('.pn-data-card').count(),0);
  assert.equal(await frame.locator('[data-native-field=inTerrenoM2]').inputValue(),'700');
  const p3=await signProposal({request_id:'board-original-119',case_id:model.caso_id,scenario_id:model.activo,revision:model.revision,motivo:'Corrección en tablero original',cambios:[{campo:'inTerrenoM2',antes:700,valor:800}]},3);
  await page.evaluate(proposal=>send('yod:ppp:apply',{proposal}),p3);
  await page.waitForFunction(()=>messages.some(m=>m.receipt?.request_id==='board-original-119'&&m.receipt.ok));
  assert.equal(await frame.locator('[data-native-field=inTerrenoM2]').inputValue(),'800');
  await canonical.reload();
  await canonical.locator('[data-native-field=inTerrenoM2]').waitFor();
  assert.equal(await canonical.locator('[data-native-field=inTerrenoM2]').inputValue(),'800');
  assert.ok(await frame.locator('body').evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  if(process.env.PPP_SCREENSHOTS){await page.screenshot({path:path.join(process.env.PPP_SCREENSHOTS,name+'-original-shared-'+width+'.png')});if(name==='chromium')console.log('PPP_ORIGINAL_'+width+'='+ (await page.screenshot({type:'jpeg',quality:65})).toString('base64'));}
  console.log('PASS original embedded board: shared correction, receipt and canonical reload');
  assert.deepEqual(errors,[]);await context.close();
  console.log('PASS '+name+' '+width+': original cards/Store/bridge, 500→644 receipt, focus, keyboard, canonical reload; synthetic book.');
 }}finally{await browser.close();}
}})().catch(e=>{console.error(e);process.exitCode=1;});

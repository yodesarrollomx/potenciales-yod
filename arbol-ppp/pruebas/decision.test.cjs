'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs');
const motor=require('../motor.js'), P=require('../proyecciones.js'), C=require('../controles.js');
const w={};
vm.runInNewContext(fs.readFileSync(require.resolve('../definicion-tablas.js'),'utf8'),{window:w});
const def=motor.carga(w.ARBOL_TABLAS).definicion;
function ejemplo(cambios={}){
  return {tipo:'vertical',valores:{'T-01':{valor:1875,estado:'confirmado',fuente:'prueba'},
    'T-04':{valor:11,estado:'decidido'},'E-15':{estado:'decidido',opcion:'elevador'},
    'P1-05':{estado:'decidido',opcion:'dos_rec'},'K-13':{estado:'decidido',valor:0.4},
    'K-09':{estado:'decidido',valor:0.30},'E-16':{estado:'no_se'},'D-09':{estado:'no_se'},
    'S-03':{estado:'no_se'},...cambios}};
}
const cerca=(a,b)=>assert.ok(Math.abs(a-b)<1e-6);
test('cada plan concilia cobros, caja, costo y pico conjunto',()=>{
  for(const tipo of ['Edificio','Lotes','Casas']){
    const a=P.calcular(motor,def,ejemplo({'DS-01':{estado:'decidido',valor:tipo},...(tipo==='Edificio'?{}:{'L-07':{estado:'decidido',opcion:'lote_160'}})}));
    assert.equal(a.ok,true,a.avisos.join(' '));
    cerca(a.ventas,a.enganches+a.parcialidades+a.saldos);
    cerca(a.cobrado+a.pendiente,a.preventa);
    cerca(a.resultado,a.ventas-a.costo-a.costoDinero);
    cerca(a.pico,Math.max(...a.flujo.ajeno));
    if(a.pico>0)cerca(a.pico,a.capitalPico+a.bancoPico+a.respaldoPico);
    const f=a.flujo;
    f.caja.forEach((x,i)=>cerca(x,(f.caja[i-1]||0)+f.cobranza[i]-f.egresos[i]+f.cap_aporta[i]+f.disposicion[i]+f.respaldo[i]-f.interes[i]-f.apertura[i]-f.pago_capital[i]-f.pago_respaldo[i]-f.pago_banco[i]));
  }
});
test('cambia el resultado sin sobrescribir datos y cancela corridas anteriores',async()=>{
  const q=ejemplo(),original=JSON.stringify(q),abort=new AbortController();
  const x=await P.escenarios(motor,def,q,()=>abort.abort(),abort.signal);
  assert.equal(x.length,1);
  const rows=await P.escenarios(motor,def,q);
  assert.ok(rows.length>5);assert.ok(rows.some(a=>a.ok&&a.pico!==rows[0].pico));
  assert.equal(JSON.stringify(q),original);
  const otra=P.calcular(motor,def,ejemplo({'D-15':{estado:'decidido',valor:7}}));
  assert.ok(otra.banco>rows[0].banco);
});
test('expediente por versión, cambio de dato, caducidad y jurisdicción',()=>{
  const x={proyecto:'Prueba',version:'A',hoy:'2030-01-04'},r={},v={'T-01':900};
  const fila=()=>C.evaluar(v,r,x).filas.find(y=>y.id==='M01');
  assert.equal(C.evaluar(v,r,x).total,82);assert.equal(fila().url,'');
  r.M01={revision:'Validado',fecha:'2030-01-02',vence:'2030-01-05',soporte:'Folio sintético',revisor:'QA',huella:fila().huella};
  assert.equal(fila().estado,'Sustentado');x.version='B';assert.equal(fila().estado,'Revisar cambios');
  x.version='A';v['T-01']=910;assert.equal(fila().estado,'Revisar cambios');
  x.hoy='2030-01-06';assert.equal(fila().estado,'Vencido');
});
test('la integración se instala antes del montaje y no introduce escrituras de red',()=>{
  const html=fs.readFileSync(require.resolve('../arbol.html'),'utf8');
  for(const s of ['decision.js','controles.js','proyecciones.js','decision.css']){
    assert.ok(html.indexOf(s)>0&&html.indexOf(s)<html.indexOf('arranque.js'));
    assert.doesNotMatch(fs.readFileSync(require.resolve('../'+s),'utf8'),/\b(?:fetch|eval|XMLHttpRequest|sendBeacon|localStorage)\b/);
  }
});
test('respeta un presupuesto y un ritmo directos al simular sin cambiar la versión',async()=>{
  const q=ejemplo();q.datos={'C-06':72000000,'K-03':2};
  const antes=JSON.stringify(q),lista=await P.escenarios(motor,def,q);
  const costo=lista.find(x=>x.id==='obra'),ritmo=lista.find(x=>x.id==='ritmo');
  assert.equal(costo.ok,true);assert.equal(ritmo.ok,true);
  cerca(costo.valores['C-07'].valor,79200000);cerca(ritmo.valores['K-03'].valor,1.5);
  assert.ok(costo.costo>lista[0].costo);assert.ok(ritmo.inicio>lista[0].inicio);
  assert.equal(JSON.stringify(q),antes);
});
test('E-15 abierta compara únicamente opciones del catálogo, sin autorizar reparto ni tocar el plan',async()=>{
  const q=ejemplo();delete q.valores['E-15'];
  const antes=JSON.stringify(q),lista=await P.escenarios(motor,def,q);
  assert.equal(lista[0].pico,null);assert.ok(lista.length>1);
  for(const r of lista.slice(1)){
    assert.ok(r.id.startsWith('forma-'));assert.equal(r.aplicada,true);
    assert.equal(r.retener,true);assert.equal(r.dueno,null);assert.equal(r.alianza,null);
    assert.ok(r.valores['E-15'].valor>0);
  }
  assert.equal(JSON.stringify(q),antes);
});

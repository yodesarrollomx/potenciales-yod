/* Árbol PPP. Presentación local del plan y de las corridas del motor activo.
   No escribe en el libro ni lee credenciales. Las capturas auxiliares viven en la pestaña. */
(function (W, D) {
  'use strict';
  const P=W.PPPProyecciones, C=W.PPPControles, host=D.getElementById('arbol-ppp'), barra=D.getElementById('arbol-libro');
  if(!host || !barra || !P || !C || !W.ArbolPantalla || D.getElementById('ppp-decision')) return;
  const el=(tag,cls,text)=>{const x=D.createElement(tag);if(cls)x.className=cls;if(text!=null)x.textContent=String(text);return x;};
  const btn=(label,fn,cls)=>{const b=el('button',cls,label);b.type='button';b.addEventListener('click',fn);return b;};
  const num=Number.isFinite, money=new Intl.NumberFormat('es-MX',{minimumFractionDigits:2,maximumFractionDigits:2});
  const m=x=>num(x)?(x<0?'−$':'$')+money.format(Math.abs(x)):'—';
  const pesos=x=>num(x)?'$'+Math.round(x).toLocaleString('es-MX'):'—';
  const pc=x=>num(x)?money.format(x*100)+'%':'—';
  const n=x=>num(x)?String(x):'—';
  const mes=x=>num(x)?'Mes '+x:'—';
  const dialog=el('dialog','dc');dialog.id='ppp-decision';dialog.setAttribute('aria-labelledby','dc-tit');
  const top=el('header'),tit=el('div'),origin=el('small'),h=el('h2','','Decisión del proyecto');h.id='dc-tit';
  const close=btn('Cerrar',()=>dialog.close(),'dc-close');tit.append(origin,h);top.append(tit,close);
  const nav=el('nav'),main=el('div','dc-main'),status=el('div','dc-status');nav.setAttribute('aria-label','Secciones de decisión');
  status.setAttribute('role','status');dialog.append(top,nav,status,main);D.body.append(dialog);
  const pages=['Resumen','Escenarios','Caja','Reparto','Real vs. plan','Expediente'];
  let api,res,ident,base,rows=[],selected='base',tab=0,total=0,epoch=0,delay,controller,def,problem='',key='',saved=false;
  let data,scope,revision,stage='',filter='',query='',panelId='',prev=null;
  const originals=new WeakMap(), sessions=new Map();
  const montar=W.ArbolPantalla.montar;
  W.ArbolPantalla.montar=function (where,opts) {
    const item=montar.apply(this,arguments);
    if(item && where===host) { originals.set(item,(opts&&(opts.tablas||opts.definicion))||W.ARBOL_TABLAS||W.ARBOL_DEFINICION);schedule(); }
    return item;
  };
  function vigente(a){
    const r=a.reglas();
    if(a.DEF && a.DEF.huella===r.huella)return a.DEF;
    const orig=originals.get(a);
    if(!orig)throw Error('Definición no disponible');
    const b=a.motor.carga(orig).definicion;
    const d=r.cambios.length?a.motor.editaDefinicion(b,r.cambios).definicion:b;
    if(!d||d.huella!==r.huella)throw Error('Revisar definición');
    return d;
  }
  function local(){
    const o=(barra.querySelector('.as-origen')?.textContent||'').trim();
    const match=/^«(.+)» · (.*) · columna ([A-Z]{1,3})$/.exec(o);
    const cmp=api.comparacion?.()?.activo||'';
    saved=!!match;
    const next=match?JSON.stringify([match[1],match[2],match[3],cmp]):'temporal-'+unsavedId+'-'+cmp;
    if(next!==key){
      key=next;filter=stage=query=panelId='';prev=null;
      if(!sessions.has(key))sessions.set(key,{reales:{},revisiones:{},mov:{},sitio:{}});
      data=sessions.get(key);
    }
    scope={proyecto:match?match[1]:'',version:match?match[2]+' · '+match[3]+' '+cmp:'',...data.sitio,reales:data.reales};
    origin.textContent=(o||'Borrador sin vincular')+(cmp?' · Comparación '+cmp:'');
  }
  function revisar(){revision=C.evaluar(base.valores,data.revisiones,{...scope,...data.sitio,reales:data.reales,bancoPico:num(base.bancoPico)?base.bancoPico*1e6:null,pasivos:num(base.pasivos)?base.pasivos*1e6:null,horizonte:base.flujo?.caja?.length});}
  let unsavedId=0,dirty=false;
  function schedule(){
    if(dirty)return;dirty=true;
    queueMicrotask(()=>{dirty=false;sync();});
  }
  function sync(){
    try {
      const a=host.__ppp;
      if(!a){if(dialog.open)dialog.close();return;}
      const st=a.estado(), id=(barra.querySelector('.as-origen')?.textContent||'')+'|'+(a.comparacion?.()?.activo||'');
      install();
      if(api===a&&res===st.res&&id===ident)return;
      if(a!==api||ident!==id)unsavedId++;
      const prior=key,old=base;
      api=a;res=st.res;ident=id;local();
      const seq=++epoch;clearTimeout(delay);controller?.abort();controller=new AbortController();
      const signal=controller.signal,plan=JSON.parse(JSON.stringify(st.plan));
      rows=[];total=0;selected='base';base=null;problem='';
      def=vigente(a);
      base=P.calcular(a.motor,def,plan);rows=[base];prev=prior===key?old:null;
      revisar();summary();
      if(dialog.open)render();
      delay=setTimeout(()=>{
        if(signal.aborted)return;
        P.escenarios(a.motor,def,plan,(row,i,count)=>{
          if(seq!==epoch||signal.aborted)return;
          total=count;rows[i]=i===0?base:row;
          if(dialog.open && tab===1)scenarioProgress(row,i);
        },signal).catch(()=>{if(seq===epoch){problem='Hay escenarios pendientes. Revisa los datos del plan.';if(dialog.open)render();}});
      },250);
    } catch(e) {
      controller?.abort();base=null;rows=[];problem='Falta una definición compatible. Cierra y vuelve a abrir el plan para cargar las reglas vigentes.';
      summary();if(dialog.open)render();
    }
  }
  function install(){
    const bar=barra.querySelector('.as-fila');
    if(bar && !bar.querySelector('.dc-launch') && !bar.querySelector('[data-reintentar-columna]')){
      const b=btn('Decisión',()=>open(0),'dc-launch');
      b.setAttribute('aria-haspopup','dialog');b.title='Fondeo, escenarios y expediente';
      (bar.querySelector('.as-origen')||bar.querySelector('.as-estado'))?.after(b);
      summary();
    }
  }
  function summary(){
    const b=barra.querySelector('.dc-launch');if(!b)return;
    const t='Decisión'+(num(base?.pico)?' · '+m(base.pico)+' M':num(base?.rentaAnual)?' · Renta':'');
    if(b.textContent!==t)b.textContent=t;
    b.setAttribute('aria-label',t+' · Ver fondeo, caja y expediente');
  }
  function open(i){
    sync();if(base)revisar();
    D.querySelector('dialog.vp-menu[open]')?.close();
    tab=i;selected='base';render();if(!dialog.open)dialog.showModal();close.focus();
  }
  function go(i){tab=i;render();main.scrollTop=0;nav.children[i]?.focus({preventScroll:true});}
  pages.forEach((t,i)=>nav.append(btn(t,()=>go(i))));
  function render(keep=false){
    const old=main.scrollTop;main.replaceChildren();
    Array.from(nav.children).forEach((x,i)=>x.setAttribute('aria-current',tab===i?'page':'false'));
    const a=rows.find(x=>x.id===selected)||base;
    status.textContent=problem || (tab>=4?'Seguimiento del plan activo · datos auxiliares en esta pestaña':(a?.nombre||'Calculando')+' · Estimado · millones de MXN');
    if(!base){main.append(el('p','dc-note',problem||'Cargando el proyecto…'));return;}
    if(a!==base && tab<4 && tab!==1){
      const r=el('div','dc-strip');r.append(el('span','',a.descripcion),btn('Volver al plan',()=>{selected='base';render();}));main.append(r);
    }
    [overview,scenarios,cash,distribution,real,records][tab](tab>=4?base:a);
    if(!keep)main.scrollTop=0;else main.scrollTop=old;
  }
  const note=(txt,cls='')=>main.append(el('p','dc-note '+cls,txt));
  function title(txt){main.append(el('h3','',txt));}
  function metrics(list){
    const grid=el('div','dc-grid');for(const [label,x,sub,kind] of list){
      const v=el('div','dc-metric '+(kind||''));v.append(el('small','',label),el('strong','',x??'—'));
      if(sub)v.append(el('small','',sub));grid.append(v);
    }main.append(grid);
  }
  function lines(list){
    const dl=el('dl');for(const [label,x] of list){dl.append(el('dt','',label),el('dd','',x??'—'));}main.append(dl);
  }
  function edits(ids,parent=main){
    const items=res.nodos.filter(v=>ids.includes(v.id)&&!v.oculto && v.tipo!=='calculado');
    if(!items.length)return;
    const line=el('div','dc-tags');for(const x of items)line.append(btn(x.titulo,()=>{dialog.close();if(W.__vpIr)W.__vpIr(x.id);else api.seleccionar(x.id);}));
    parent.append(line);
  }
  const flash=(x,k)=>x===base&&num(x[k])&&num(prev?.[k])&&Math.abs(x[k]-prev[k])>.0001?('Cambio '+(x[k]>prev[k]?'+':'')+m(x[k]-prev[k])):'';
  function overview(a){
    if(a.mezcla)note(a.mezcla);
    if(a===base && !barra.querySelector('.as-estado.libro'))note('Usando la definición local. Al conectar con el Maestro se volverá a calcular el proyecto.','warn');
    if(num(a.rentaAnual))metrics([['Renta anual',m(a.rentaAnual)],['Valor capitalizado',m(a.rentaValor)],['Tasa',pc(a.rentaTasa)],['Rendimiento / costo',pc(a.rentaRinde)]]);
    else metrics([['Fondeo máximo',m(a.pico),[mes(a.mesPico),flash(a,'pico')].filter(Boolean).join(' · '),'hero'],['Banco máximo',m(a.banco),num(a.linea)?'Línea teórica '+m(a.linea):'Según el plan'],['Preventa firmada',m(a.preventa),n(a.firmas)+' de '+n(a.unidades)+' uds. estimadas'],['Cobrado antes de obra',m(a.cobrado),'Por cobrar '+m(a.pendiente)],['Margen sobre costo',pc(a.margen),'Meta '+pc(a.meta),num(a.margen)&&num(a.meta)&&a.margen<a.meta?'bad':''],['Resultado tras fondeo',m(a.resultado),flash(a,'resultado')||'Antes de ajuste fiscal',a.resultado<0?'bad':'']]);
    const missing=a===base?res.nodos.filter(x=>(res.abiertas||[]).includes(x.id)&&!x.oculto):[];
    const context=a===base?res.nodos.filter(v=>!v.oculto && /^FN-(?:5[3-6]|59|6[0-3])$/.test(v.id)&&typeof v.valor==='string').map(v=>v.titulo+' · '+v.valor):[];
    const info=[...context,...a.avisos.filter(x=>!missing.length||!x.startsWith('Completa la superficie'))];
    if(info.length)note([...new Set(info)].join(' '),'warn');
    if(missing.length){
      title('Completar para calcular');edits(missing.map(v=>v.id));
      if(missing.some(v=>v.id==='E-15'))note('En Escenarios puedes comparar las opciones de edificio sin confirmar la eficiencia ni modificar el plan.');
    }
    const links=el('div','dc-tags');[1,2,3,5].forEach(i=>links.append(btn(i===5?'Expediente · '+revision.pendientes+' pendientes':pages[i],()=>go(i))));main.append(links);
    title('Programa y objetivo');
    lines([['Venta proyectada',m(a.ventas)],['Costo con terreno',m(a.costo)],['Valor del suelo',m(a.tierra)],['Inicio de obra',mes(a.inicio)],['Plazo en meses',n(a.plazo)],['Pruebas del motor',a.pruebas||'Pendiente']]);
    if(num(a.ventas)){
      title('Preventa y cobros');
      lines([['Mínimo previsto',n(a.minimo)+' uds. · '+pc(a.tasaPreventa)],['Firmas faltantes',n(a.faltanFirmas)],['Enganches previos',m(a.enganchesPrevios)],['Parcialidades previas',m(a.parcialidadesPrevias)],['Enganches totales',m(a.enganches)],['Parcialidades totales',m(a.parcialidades)],['Saldos de entrega',m(a.saldos)]]);
      if(num(a.brecha)&&a.brecha>0){
        title('Para alcanzar la meta');
        lines([['Brecha de utilidad',m(a.brecha)],['Reducción de costo a ventas constantes',m(a.reducirCosto)],['Precio orientativo por m²',pesos(a.precioMeta)]]);
      }
    }
    title('Editar en el árbol');edits(['T-01','T-04','DS-01','E-15','E-16','P1-03','P1-06','P1-08','K-08','K-09','K-13','D-09','D-15','D-11','S-03','L-02','L-03','L-06','RN-01','RN-02']);
    note('Los importes proyectados dependen de las decisiones y referencias activas. Una raya indica que faltan datos o el concepto no aplica.');
  }
  let scenarioList,progress;
  function scenarioProgress(a,i){
    if(!scenarioList||!progress)return;
    progress.textContent=total?rows.length+' de '+total+' corridas':'Calculando…';
    if(scenarioList.children.length>i)return;
    const b=btn('',()=>{selected=a.id;go(0);},'dc-case');
    const c=el('span');c.append(el('b','',a.nombre),el('small','',a.descripcion));b.append(c);
    const rent=num(base.rentaAnual);
    for(const v of rent?[a.rentaAnual,a.rentaValor]:[a.pico,a.banco,a.resultado])b.append(el('strong',v<0?'dc-red':'',m(v)));
    if(a.id===selected)b.classList.add('active');scenarioList.append(b);
  }
  function scenarios(){
    note('Elige una corrida para ver su caja y reparto. Las simulaciones no cambian el plan ni las capturas.');
    progress=el('small');main.append(progress);
    const wrap=el('div','dc-scroll'),row=el('div','dc-case dc-label');
    const rent=num(base.rentaAnual);
    if(rent)wrap.classList.add('dc-rent');
    for(const x of rent?['Variante','Renta anual','Valor']:['Variante','Fondeo','Banco','Resultado'])row.append(el('b','',x));
    scenarioList=el('div');wrap.append(row,scenarioList);main.append(wrap);rows.forEach(scenarioProgress);
    if(total===1)note('Esta combinación de usos aún no cuenta con sensibilidad comparable. Completa el programa para activar las corridas.');
  }
  function cash(a){
    if(!a.ok){note(a.avisos.join(' ')||'Completa el calendario y las fuentes para abrir la caja.','warn');edits(res.abiertas||[]);return;}
    metrics([['Mes crítico',mes(a.mesPico),m(a.pico)+' de fondeo','hero'],['Caja mínima al pico',m(a.reservaPico)],['Cobro hasta el pico',m(a.cobrosPico)],['Egresos hasta el pico',m(a.egresosPico),'Sin costo del banco']]);
    const f=a.flujo,v=f.ajeno;
    const bars=el('div','dc-bars');bars.setAttribute('aria-label','Fondeo por mes');
    v.forEach((x,i)=>{const bar=el('span',i+1===a.mesPico?'peak':'');bar.style.height=Math.max(2,100*x/Math.max(.00001,a.pico))+'%';bar.title=mes(i+1)+' · '+m(x);bars.append(bar);});main.append(bars);
    const cols=[['Mes'],['Firmas','firmas'],['Cobros','cobranza'],['Egresos','egresos'],['Fondeo','ajeno'],['Caja final','caja'],['Reserva','caja_minima'],['Enganche','enganches'],['Parcialidad','pagos_obra'],['Entrega','saldos'],['Capital','cap_aporta'],['Crédito','disposicion'],['Respaldo','respaldo'],['Intereses','interes'],['Apertura','apertura'],['Pago banco','pago_banco'],['Pago capital','pago_capital'],['Pago respaldo','pago_respaldo'],['Saldo banco','saldo_banco'],['Saldo capital','saldo_capital'],['Saldo respaldo','saldo_respaldo']];
    note('Desliza la tabla para revisar movimientos y saldos. El fondeo incluye capital aportado acumulado, saldo bancario y saldo del respaldo. La tierra se concilia aparte.');
    const wrap=el('div','dc-scroll'),table=el('table'),head=table.createTHead().insertRow(),body=table.createTBody();
    for(const [l] of cols)head.append(el('th','',l));
    v.forEach((x,i)=>{const tr=body.insertRow();if(i+1===a.mesPico)tr.className='peak';cols.forEach(([,k],j)=>tr.insertCell().textContent=j===0?i+1:j===1?n(f[k][i]):m(f[k][i]));});
    wrap.append(table);main.append(wrap);
  }
  function distribution(a){
    if(!a.ok){note(a.avisos.join(' ')||'Pendiente de una corrida de caja completa.','warn');return;}
    title('Fuentes en el mismo mes · '+mes(a.mesPico));
    lines([['Capital aportado',m(a.capitalPico)],['Saldo bancario',m(a.bancoPico)],['Saldo del respaldo',m(a.respaldoPico)],['Fondeo conjunto',m(a.pico)]]);
    title('Fuentes y costos del proyecto');
    lines([['Capital máximo supuesto',m(a.limiteCapital)],['Capital aportado',m(a.aportado)],['Crédito máximo dispuesto',m(a.banco)],['Respaldo aportado',m(a.respaldo)],['Intereses y apertura',m(a.costoBanco)],['Rendimiento del capital',m(a.rendimiento)],['Rendimiento del respaldo',m(a.costoRespaldo)],['Costo financiero',m(a.costoDinero)],['Obligaciones al final',m(a.pasivos)]]);
    title('Distribución estimada');
    if(a.retener)note('Revisar antes de repartir. '+a.avisos.join(' '),'warn');
    lines([['Pagado al banco',m(a.retornoBanco)],['Devuelto al capital con rendimiento',m(a.retorno)],['Pagado al respaldo',m(a.retornoRespaldo)],['Resultado antes del ajuste fiscal',m(a.resultado)],['Dueño según pacto',m(a.dueno)],['Alianza',m(a.alianza)],['Fecha estimada',mes(a.mesReparto)]]);
    note('Las devoluciones incluyen principal. La distribución queda sujeta a obligaciones, reservas y contrato.');edits(['S-02','S-03','S-05','S-06','D-09','D-15','D-01','D-02','D-03','D-05']);
  }
  function field(parent,label,value,type='text',choices=null){
    const l=el('label','',label),i=el(choices?'select':'input');i.autocomplete='off';
    if(choices)for(const [k,v] of choices){const opt=el('option','',v);opt.value=k;i.append(opt);}
    else{i.type=type;if(type==='number'){i.min='0';i.step='any';i.inputMode='decimal';}if(type==='text')i.maxLength=160;}
    i.value=value??'';l.append(i);parent.append(l);return i;
  }
  const err=(form,s)=>{let e=form.querySelector('.dc-error');if(!e){e=el('div','dc-error');e.setAttribute('role','alert');form.append(e);}e.textContent=s;};
  const blankToNull=i=>i.value===''?null:i.valueAsNumber;
  const moneyGap=(a,b)=>num(a)&&num(b)?m(Math.max(0,a-b)):'—';
  function real(a){
    note('Captura importes en pesos, sin signos ni comas. La comparación usa el plan activo. Las entradas permanecen en memoria por versión mientras esta pestaña siga abierta. No se envían al libro.');
    if(!saved)note('Sin versión del libro. Al abrir un proyecto deberás capturar sus propios datos.','warn');
    const r=data.reales,form=el('form','dc-form'),inputs={},loc={};main.append(form);
    for(const [k,label] of [['municipio','Municipio'],['estado','Estado'],['pais','País'],['ejercicio','Ejercicio fiscal']]){
      loc[k]=field(form,label,data.sitio[k]);if(k==='ejercicio'){loc[k].pattern='[0-9]{4}';loc[k].maxLength=4;}
    }
    for(const [k,label] of Object.entries({capitalFirmado:'Capital firmado',capitalDepositado:'Capital depositado',lineaAprobada:'Línea aprobada',disponiblePico:'Crédito disponible al pico',firmas:'Contratos netos · unidades',valorFirmado:'Valor de contratos',cobrado:'Cobrado en preventa',libre:'Efectivo de libre uso'})){
      inputs[k]=field(form,label,r[k],'number');
    }
    inputs.firmas.step='1';if(num(a.unidades))inputs.firmas.max=a.unidades;
    const update=el('button','dc-primary','Aplicar al seguimiento');update.type='submit';form.append(update);
    form.onsubmit=e=>{
      e.preventDefault();
      const out={};for(const [k,item] of Object.entries(inputs)){const v=blankToNull(item);if(v!==null)out[k]=v;}
      if(Object.values(out).some(v=>!num(v)||v<0))return err(form,'Revisa las cifras capturadas.');
      const site=Object.fromEntries(Object.entries(loc).map(([k,v])=>[k,v.value.trim()]));
      data.sitio=site;data.reales=out;revisar();render(true);status.textContent='Seguimiento actualizado en la pestaña · resultados en millones de MXN';
    };
    const mm=k=>num(r[k])?r[k]/1e6:null;
    title('Cobertura documentada · millones de MXN');
    lines([['Firmas que faltan',num(a.minimo)&&num(r.firmas)?Math.max(0,a.minimo-r.firmas):'—'],['Cartera de contratos',moneyGap(mm('valorFirmado'),mm('cobrado'))],['Capital por depositar',moneyGap(mm('capitalFirmado'),mm('capitalDepositado'))],['Capital sin compromiso',moneyGap(a.capital,mm('capitalFirmado'))],['Crédito sin línea aprobada',moneyGap(a.banco,mm('lineaAprobada'))],['Faltante bancario al pico',moneyGap(a.bancoPico,mm('disponiblePico'))],['Cobranza previa sin libre disposición',moneyGap(a.cobrado,mm('libre'))]]);
    for(const a of revision.alertas.filter(x=>['F05','G24','G10','G11','G30','G31','M02'].includes(x.id)))note(a.texto,'warn');
    if(!a.ok)return;
    title('Movimientos operativos · pesos');
    const f=el('form','dc-form'),months=a.flujo.cobranza.map((_,i)=>[String(i+1),mes(i+1)]);main.append(f);
    const month=field(f,'Mes',data.mes||1,'text',months),c=field(f,'Cobros reales',null,'number'),g=field(f,'Egresos reales',null,'number');
    const showMonth=()=>{const v=data.mov[month.value];c.value=v?.c??'';g.value=v?.g??'';};
    month.onchange=showMonth;showMonth();const set=el('button','dc-primary','Registrar el mes');set.type='submit';f.append(set);
    f.onsubmit=e=>{e.preventDefault();if(!num(c.valueAsNumber)||!num(g.valueAsNumber))return err(f,'Registra ambos importes. Usa cero cuando no haya movimiento.');
      data.mes=month.value;data.mov[month.value]={c:c.valueAsNumber,g:g.valueAsNumber};revisar();render(true);};
    const monthsDone=Object.keys(data.mov);let sum=0,count=0;
    const log=monthsDone.map(k=>{
      const i=Number(k)-1,{c,g}=data.mov[k];
      const diff=(c-g)/1e6-(a.flujo.cobranza[i]-a.flujo.egresos[i]);
      if(num(diff)){sum+=diff;count++;}return [mes(Number(k))+' · real menos plan',m(diff)];
    });
    if(log.length)lines([...log,['Desviación acumulada · millones',count?m(sum):'—']]);
  }
  function detail(x,container){
    const body=el('div','dc-detail');container.append(body);
    for(const [k,v] of [['Responsable',x.responsable],['Aplicación',x.aplica],['Evidencia',x.evidencia],['Revisión',x.control],['Impacto',x.efecto]]){
      const l=el('p');l.append(el('b','',k+' · '),D.createTextNode(v||''));body.append(l);
    }
    for(const y of x.alertas)body.append(el('p','dc-note warn',y.texto));
    if(x.url&&/^https:\/\//.test(x.url)){const a=el('a','',x.fuente);a.href=x.url;a.target='_blank';a.rel='noopener noreferrer';body.append(a);}
    else body.append(el('small','',x.fuente));
    edits(x.nodos,body);
    const form=el('form','dc-form'),r=data.revisiones[x.id]||{};
    const items={revision:field(form,'Dictamen',r.revision||'Por revisar','text',C.opciones.map(t=>[t,t]))};
    for(const [k,v,t] of [['soporte','Folio o motivo de exclusión'],['revisor','Revisor'],['fecha','Fecha de revisión','date'],['vence','Vencimiento','date']])items[k]=field(form,v,r[k],t);
    const b=el('button','dc-primary','Registrar revisión');b.type='submit';form.append(b);body.append(form);
    form.onsubmit=e=>{e.preventDefault();const v=Object.fromEntries(Object.entries(items).map(([k,i])=>[k,i.value.trim()]));
      data.revisiones[x.id]={...v,huella:x.huella};revisar();panelId=x.id;render(true);
      status.textContent=x.id+' · '+revision.filas.find(y=>y.id===x.id).estado+' · Registro local';};
  }
  function records(){
    const a=revision;
    metrics([['Por revisar',a.pendientes+' / '+a.total],['Validados',n(a.sustentados-a.excluidos)],['Excluidos',n(a.excluidos)],['Vencidos',n(a.vencidos)]]);
    note('El control corresponde al plan activo. Indica el municipio en Real vs. plan. Registra solo referencias de evidencia. Las revisiones son locales a esta pestaña y se vuelven a evaluar al cambiar los factores.');
    const alerts=el('details');alerts.append(el('summary','',a.alertas.length+' alertas y avisos'));
    for(const v of a.alertas)alerts.append(btn(v.id+' · '+v.texto,()=>{stage=filter=query='';panelId=v.id;render();main.querySelector('.dc-item[open]')?.scrollIntoView({block:'center'});},'dc-alert'));
    if(a.alertas.length)main.append(alerts);
    const controls=el('div','dc-form');main.append(controls);
    const phase=field(controls,'Etapa',stage,'text',[['','Todas las etapas'],...a.etapas.map(v=>[v.nombre,v.nombre+' · '+v.pendientes+'/'+v.total])]);
    const mode=field(controls,'Estado',filter,'text',[['','Todos'],['p','Pendientes'],['c','Revisar cambios'],['o','Con alertas'],['s','Resueltos']]);
    const text=field(controls,'Buscar',query,'search');text.placeholder='Crédito, IVA, uso de suelo…';
    const list=el('section');main.append(list);
    const norm=x=>x.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
    const fill=()=>{
      stage=phase.value;filter=mode.value;query=text.value;
      list.replaceChildren();
      for(const x of a.filas){
        if(stage&&x.etapa!==stage||filter==='p'&&!x.pendiente||filter==='s'&&x.pendiente||filter==='c'&&x.estado!=='Revisar cambios'||filter==='o'&&!x.alertas.length)continue;
        if(query&&!norm([x.id,x.factor,x.area,x.evidencia,x.responsable].join(' ')).includes(norm(query.trim())))continue;
        const box=el('details','dc-item'),label=el('summary');
        label.append(el('b','',x.id+' · '+x.factor),el('small',x.alertas.length?'dc-red':'',(x.alertas.length?'⚠ ':'')+x.estado));
        box.append(label);list.append(box);
        box.ontoggle=()=>{if(box.open){panelId=x.id;if(box.children.length===1)detail(x,box);}else if(panelId===x.id)panelId='';};
        if(panelId===x.id){box.open=true;detail(x,box);}
      }
      if(!list.children.length)list.append(el('p','dc-note','No hay controles con estos filtros.'));
    };
    phase.onchange=mode.onchange=text.oninput=fill;fill();
  }
  new MutationObserver(schedule).observe(host,{childList:true,subtree:true});
  new MutationObserver(schedule).observe(barra,{childList:true,subtree:true});
  new MutationObserver(()=>{
    for(const menu of D.querySelectorAll('dialog.vp-menu[open]')){
      const title=menu.querySelector('h3')?.textContent||'';
      if(!/^(Dinero|Riesgo y estado|Reparto|Resultado)/.test(title)||menu.querySelector('.dc-menu'))continue;
      const risk=title.startsWith('Riesgo'),target=risk?5:title.startsWith('Reparto')?3:0;
      const button=btn(risk?'Abrir expediente y alertas':'Ver fondeo, escenarios y caja',()=>open(target),'dc-menu');
      menu.querySelector('.vp-cabecera')?.after(button);
    }
  }).observe(D.body,{childList:true});
  W.addEventListener('focus',()=>{if(dialog.open && base){revisar();if(tab===5&&!main.querySelector('form:focus-within'))render(true);}});
  schedule();
})(window,document);

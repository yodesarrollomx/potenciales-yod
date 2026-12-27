/* Proyección del plan activo. No escribe en el plan, el libro ni el almacenamiento.
   Valores monetarios en millones de MXN. Factores del motor y precioMeta en unidades originales. */
(function (root, build) {
  'use strict';
  const api = build();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.PPPProyecciones = api;
})(typeof globalThis === 'object' ? globalThis : this, function () {
  'use strict';
  const n = Number.isFinite, num = v => n(v) ? v : null;
  const cerca = (a,b) => n(a) && n(b) && Math.abs(a-b) < 1e-6;
  const red = x => Math.floor(x + 0.5 + 1e-9);
  const campos = ('ventas costo margen meta inicio firmas minimo preventa cobrado pendiente pico mesPico capital banco respaldo costoDinero resultado plazo enganches parcialidades saldos pruebas dueno alianza rendimiento capitalPico bancoPico respaldoPico egresosPico cobrosPico reservaPico costoBanco pasivos aportado retorno enganchesPrevios parcialidadesPrevias saldosPrevios rentaAnual rentaValor rentaTasa rentaRinde unidades retornoBanco retornoRespaldo respaldoMaximo tierra limiteCapital linea brecha reducirCosto precioMeta faltanFirmas porcentajeMeta ventasMeta mesReparto disponible porcentajePreventa tasaPreventa costoRespaldo').split(' ');
  function vacio() {
    const x = {id:'base', nombre:'Plan activo', descripcion:'Valores visibles del árbol', tipo:'', mezcla:'', productos:[], valores:{}, flujo:{}, avisos:[], ok:false, retener:true};
    campos.forEach(k => { x[k] = null; });
    return x;
  }
  // Son datos directos del programa, deliberadamente ocultos en el dibujo del árbol.
  const esDirecto=id=>id==='C-06' || id==='K-03';
  const cifra=x=>Number(x.toFixed(6)).toLocaleString('es-MX',{maximumFractionDigits:6});
  function proyecto(row, id) {
    const a = row.valores[id];
    return a && (a.visible || (esDirecto(id) && a.clase==='dato')) && a.valor != null ? a.valor : null;
  }
  function productos(row) {
    const v = id => proyecto(row,id);
    return Object.keys(row.valores).filter(k => /^P\d+-09$/.test(k)).sort().map(k => {
      const tipo = k.split('-')[0], dato = no => v(tipo+'-'+no), u = dato('09'), t = dato('12');
      if (!(Number(tipo.slice(1)) <= Math.max(1, v('PG-01')||0)) || (!n(u) && !dato('03'))) return null;
      return { id:tipo, nombre:dato('01') || dato('02') || tipo, uso:dato('02'), destino:dato('03'), unidades:num(u), m2:num(dato('10')), precio_m2:num(dato('06')), precio_unidad:n(t)?t/1e6:null, ritmo:num(dato('08')), ventas:n(dato('11'))?dato('11')/1e6:null };
    }).filter(Boolean);
  }
  function objetivo(a, v) {
    const tasa = v('C-10'), costo = a.costo, ventas = a.ventas, meta = a.meta;
    if (!(n(costo) && costo > 0 && n(ventas) && ventas > 0 && n(meta) && meta >= 0)) return;
    a.brecha = Math.max(0,costo*(1+meta)-ventas);
    a.reducirCosto = Math.max(0,costo-ventas/(1+meta));
    if (!n(tasa) || tasa < 0 || tasa*(1+meta) >= 1) return;
    const ideal = (costo-tasa*ventas)*(1+meta)/(1-tasa*(1+meta));
    if (ideal<=0) return;
    a.ventasMeta = ideal;
    a.porcentajeMeta = ideal/ventas-1;
    if (a.productos.length === 1 && v('P1-06')>0) a.precioMeta = v('P1-06')*ideal/ventas;
  }
  // El libro distribuye firmas enteras por tipo y áreas accesorias sin redondeo.
  // Permite calcular preventa aun sin costos o compromisos de fondeo.
  function preventa(a, v, haySerie, horizonte) {
    const ini = v('K-02'), plazo = v('K-04'), obra = a.inicio, fin = v('K-07');
    const eng = v('K-08'), cuotas = v('K-09'), m2 = v('E-18'), precio = v('P1-06');
    const ext = m2 > 0 && precio>0 ? m2*precio/1e6 : 0;
    if (![ini,plazo,obra].every(Number.isInteger) || ini < 1 || plazo<1 || obra<ini || !(a.ventas>0)) return;
    if (!a.productos.every(p=>Number.isInteger(p.unidades) && p.unidades >= 0 && n(p.precio_unidad))) return;
    if (!cerca(a.productos.reduce((s,p)=>s+p.unidades*p.precio_unidad,ext),a.ventas)) {
      a.avisos.push('Los precios por unidad y las áreas no concilian con la venta total.');
      return;
    }
    const meses = Math.min(obra-ini,plazo);
    const firmas = m => a.productos.reduce((s,p)=>s+red(p.unidades*m/plazo),0);
    const contrato = m => a.productos.reduce((s,p)=>s+red(p.unidades*m/plazo)*p.precio_unidad,ext*m/plazo);
    a.firmas = firmas(meses);
    a.preventa = contrato(meses);
    a.porcentajePreventa = a.unidades>0 ? a.firmas/a.unidades : null;
    a.faltanFirmas = n(a.minimo) ? Math.max(0,a.minimo-a.firmas) : null;
    if (!(n(eng) && eng >= 0 && eng <= 1)) return;
    a.enganchesPrevios = eng * a.preventa;
    if (haySerie && obra-1 <= horizonte) {
      const suma = k => a.flujo[k].slice(0,obra-1).reduce((s,t)=>s+t,0);
      if (!cerca(suma('firmas'),a.firmas) || !cerca(suma('enganches'),a.enganchesPrevios)) {
        a.avisos.push('Revisar firmas y enganches por producto.');
        a.firmas = a.preventa = a.faltanFirmas = a.porcentajePreventa = a.enganchesPrevios = null;
        return;
      }
      a.enganchesPrevios=suma('enganches');
      a.parcialidadesPrevias=suma('pagos_obra');
      a.saldosPrevios=suma('saldos');
      a.cobrado=suma('cobranza');
    } else if (n(cuotas) && cuotas>=0 && eng+cuotas<=1+1e-9 && v('K-15')===1 && fin>=obra && obra-1<=horizonte) {
      let parcialidad=0;
      for (let m=1; m<=meses; m++) {
        const firmadoEn=ini+m-1;
        parcialidad+=(contrato(m)-contrato(m-1))*cuotas*(obra-1-firmadoEn)/(fin-firmadoEn);
      }
      a.parcialidadesPrevias=parcialidad;
      a.saldosPrevios=0;
      a.cobrado=a.enganchesPrevios+parcialidad;
    }
    if (n(a.cobrado)) a.pendiente=Math.abs(a.preventa-a.cobrado)<1e-9?0:a.preventa-a.cobrado;
  }
  function calcular(motor,def,plan) {
    const a=vacio();
    let r;
    try { r=motor.paqueteVisor(def,plan,{informe:true}); }
    catch (e) { a.avisos.push('El motor no pudo calcular este plan. Revisa la definición activa.');return a; }
    if (!r || !r.paquete || !r.valores) { a.avisos.push('El plan no tiene una proyección disponible.');return a; }
    a.valores=r.valores;
    const z=r.paquete, salida=z.v||{}, v=k=>proyecto(a,k), mm=k=>n(v(k))?v(k)/1e6:null;
    const f=z.flujo && z.flujo.filas || {}, M=z.flujo && z.flujo.meses || 0;
    a.tipo=z.plan && z.plan.tipo || v('DS-01') || '';
    if(n(v('C-06')))a.avisos.push('El costo directo C-06 de $'+cifra(v('C-06'))+' MXN tiene prioridad sobre los costos unitarios y el ajuste de obra.');
    if(n(v('K-03')))a.avisos.push('El ritmo global K-03 de '+cifra(v('K-03'))+' unidades al mes tiene prioridad sobre los ritmos por producto.');
    if(n(v('E-17')) && n(v('PT-03')) && v('PT-03')>v('E-17')+.01) a.avisos.push('El programa excede la cabida en '+cifra(v('PT-03')-v('E-17'))+' m². Ajusta las áreas por producto antes de aceptar el presupuesto.');
    a.productos=productos(a);
    a.mezcla=a.productos.map(p=>(n(p.unidades)?p.unidades+' × ':'')+p.nombre+(p.destino?' · '+p.destino:'')).join(' / ');
    a.descripcion = a.mezcla || 'Programa por definir';
    a.tierra=mm('T-04');a.unidades=num(v('PT-01'));a.inicio=num(v('K-05'));a.plazo=num(v('K-12'));
    a.meta=num(v('RU-05'));a.costo=mm('C-17');
    const sel=a.productos.filter(p=>p.unidades!==0);
    const vende=sel.length>0 && sel.every(p=>p.destino==='Venta');
    const renta=sel.length>0 && sel.every(p=>p.destino==='Renta');
    if (renta && v('RN-03')>0 && v('RN-01')>0) {
      a.rentaAnual=mm('RN-03');a.rentaValor=mm('RN-04');a.rentaTasa=num(v('RN-02'));a.rentaRinde=num(v('RN-05'));
    }
    if (!vende) {
      a.inicio=null;a.plazo=null;
      if (renta) a.avisos.push(a.rentaAnual?'Renta bruta anual y capitalización. La preventa y el crédito de ventas no aplican.':'Falta la renta mensual del programa.');
      else if (sel.length && sel.some(p=>p.destino && p.destino!=='Venta')) {
        if (sel.some(p=>p.destino==='Venta') && mm('PT-07')>0) a.ventas=mm('PT-07');
        a.avisos.push('Separa los destinos de venta, renta y reserva para proyectar cada flujo sin duplicar ingresos.');
      } else a.avisos.push('Completa la superficie, el producto y su destino.');
      if (z.plan && z.plan.paso_texto) a.avisos.push(z.plan.paso_texto);
      return a;
    }
    a.ventas=mm('PT-07');a.margen=num(v('R-05'));
    a.limiteCapital=mm('D-15');a.linea=v('D-09')==='no'?0:mm('D-10');
    a.tasaPreventa=num(v('D-11'));
    if(n(a.tasaPreventa) && n(a.unidades))a.minimo=Math.ceil(Number((a.tasaPreventa*a.unidades).toFixed(8)));
    objetivo(a,v);
    const series='firmas enganches pagos_obra saldos cobranza egresos caja_minima cap_aporta cap_acum disposicion respaldo interes apertura pago_banco pago_capital pago_respaldo saldo_banco saldo_capital saldo_respaldo caja ajeno'.split(' ');
    const completas=M>0 && series.every(k=>Array.isArray(f[k]) && f[k].length===M && f[k].every(n));
    const sum=(k,h=M)=>f[k].slice(0,h).reduce((s,x)=>s+x,0);
    let causa='';
    if(z.aviso_arbol) causa=(z.aviso_arbol.razones||[]).join('. ') || z.aviso_arbol.estado || 'Revisa el horizonte del plan.';
    else if(!completas) causa=v('RNC-23') || (z.plan && z.plan.paso_texto) || 'Faltan costos, calendario de cobro o condiciones de financiamiento.';
    else if(!cerca(sum('cobranza'),a.ventas) || !cerca(sum('egresos'),mm('C-16')) || !cerca(sum('firmas'),a.unidades) || !cerca(salida.ck_flujo,0)) causa='Revisa las unidades, cobranza, costo y caja mensual.';
    else if(!(a.ventas>0 && a.costo>0 && n(a.tierra) && a.unidades>0 && a.inicio>=1 && a.plazo<=M && n(a.plazo))) causa='Faltan datos o el calendario rebasa el horizonte.';
    else if(!n(v('K-08')) || !n(v('K-09')) || v('K-08')+v('K-09')>1+1e-9 || f.saldos.some(x=>x < -1e-6)) causa='El enganche y las parcialidades exceden la venta.';
    if (causa) a.avisos.push(causa);
    else a.flujo=f;
    preventa(a,v,!causa,M||60);
    if(causa)return a;
    if (a.preventa===null || a.cobrado===null) { a.avisos.push('No se pudo conciliar la preventa del plan con el calendario.');a.flujo={};return a; }
    a.ok=true;a.pico=Math.max(...f.ajeno);
    const i=f.ajeno.indexOf(a.pico);
    a.mesPico=a.pico>1e-9?i+1:null;
    a.capital=Math.max(...f.cap_acum);a.banco=Math.max(...f.saldo_banco);
    a.respaldo=sum('respaldo');a.respaldoMaximo=Math.max(...f.saldo_respaldo);
    a.aportado=sum('cap_aporta');a.retorno=sum('pago_capital');
    a.enganches=sum('enganches');a.parcialidades=sum('pagos_obra');a.saldos=sum('saldos');
    a.costoBanco=sum('interes')+sum('apertura');a.retornoBanco=sum('pago_banco')+a.costoBanco;
    a.retornoRespaldo=sum('pago_respaldo');a.pasivos=f.saldo_banco[M-1]+f.saldo_capital[M-1]+f.saldo_respaldo[M-1];
    a.rendimiento=a.retorno-a.aportado+f.saldo_capital[M-1];
    a.costoRespaldo=a.retornoRespaldo-a.respaldo+f.saldo_respaldo[M-1];
    a.costoDinero=a.costoBanco+a.rendimiento+a.costoRespaldo;
    a.disponible=f.caja[M-1]-a.pasivos;
    a.resultado=a.disponible-a.tierra;
    if (a.mesPico) {
      a.capitalPico=f.cap_acum[i];a.bancoPico=f.saldo_banco[i];a.respaldoPico=f.saldo_respaldo[i];
      a.egresosPico=sum('egresos',i+1);a.cobrosPico=sum('cobranza',i+1);a.reservaPico=f.caja_minima[i];
    }
    if (!cerca(a.resultado,a.ventas-a.costo-a.costoDinero)) {
      a.avisos.push('Los pagos y saldos pendientes no concilian con el resultado.');
      a.ok=false;a.resultado=null;
    }
    a.pruebas=salida.rv_resultado || null;
    const bloqueo=z.cascada && !z.cascada.por_parte;
    a.retener=!a.ok || a.pasivos>1e-6 || a.resultado<0 || !!bloqueo || !z.reparto || !n(salida.dueno_recibe) || !n(salida.alianza_recibe);
    if (a.pasivos>1e-6) a.avisos.push('El cierre conserva obligaciones. El costo incluye rendimientos devengados pendientes de pago.');
    if (!a.retener) {
      a.dueno=salida.dueno_recibe;a.alianza=salida.alianza_recibe;
      a.mesReparto=num(salida.mes_reparto);
    } else a.avisos.push('Retener el reparto y comprobar el contrato, los pasivos y las reservas.');
    if (a.faltanFirmas>0) a.avisos.push('La fecha de obra queda antes del mínimo de firmas.');
    if (a.respaldo>1e-6) a.avisos.push('Hace falta una fuente de respaldo adicional.');
    return a;
  }
  function variantes(base) {
    const v=id=>proyecto(base,id), rows=[], nuevo=(id,nombre,descripcion,cambios)=>rows.push({id,nombre,descripcion,cambios});
    const valor=(id,x)=>({[id]:{estado:'decidido',valor:x}});
    const opcion=(id,x)=>({[id]:{estado:'decidido',opcion:x}});
    const ajustar=(id,m)=>valor(id,v(id)*m);
    if(base.rentaAnual>0) {
      nuevo('renta-baja','Renta −10%','Menor renta mensual por m²',ajustar('RN-01',.90));
      nuevo('renta-alta','Renta +10%','Mayor renta mensual por m²',ajustar('RN-01',1.10));
      if (n(base.rentaTasa)) {
        nuevo('cap-alta','Tasa +1 punto','Mayor tasa de capitalización',valor('RN-02',base.rentaTasa+.01));
        nuevo('cap-baja','Tasa −1 punto','Menor tasa de capitalización',valor('RN-02',base.rentaTasa-.01));
        nuevo('renta-adversa','Renta adversa','Renta −10% y capitalización +1 punto',{...ajustar('RN-01',.90),...valor('RN-02',base.rentaTasa+.01)});
      }
      return rows;
    }
    if(!base.productos.length || !base.productos.every(p=>p.destino==='Venta') || !(base.ventas>0)) return rows;
    const tipologias=(s,m,redondear=false)=> {
      const changes={};
      for(const p of base.productos) {
        const k=p.id+'-'+s;
        if(p.unidades===0)continue;
        if(!(v(k)>0))return null;
        const x=v(k)*m;
        Object.assign(changes,valor(k,redondear?Math.ceil(x*100)/100:x));
      }
      return Object.keys(changes).length?changes:null;
    };
    const dirK=n(v('K-03')),dirC=n(v('C-06'));
    const precio=tipologias('06',.95), ritmo=dirK?(v('K-03')>0?ajustar('K-03',.75):null):tipologias('08',.75);
    const cost=dirC?'C-06':v('DS-01')==='Casas'?'L-06':v('DS-01')==='Lotes'?'L-03':'C-01';
    const obra=v(cost)>0?ajustar(cost,1.10):null;
    const textoK=dirK?'Ritmo global K-03 de '+cifra(v('K-03'))+' a '+cifra(v('K-03')*.75)+' unidades al mes':'Absorción −25% por producto';
    const textoC=dirC?'Costo directo total C-06 de $'+cifra(v('C-06'))+' a $'+cifra(v('C-06')*1.10)+' MXN':'Costo unitario principal +10%';
    const mitad=base.limiteCapital>0?valor('D-15',base.limiteCapital/2):null;
    const regla=n(base.tasaPreventa)?Math.max(base.tasaPreventa,num(v('RU-07'))||0):null;
    const inicio=n(regla)?valor('K-13',regla):null;
    const pc=t=>String(Math.round(t*10000)/100)+'%';
    if (v('DS-01')==='Edificio' && n(v('E-16')) && !n(v('C-06')) && v('PG-05')!==1) {
      nuevo('nivel','A nivel','Estacionamiento en superficie sujeto a cabida',opcion('E-16','a_nivel'));
      nuevo('sotano','En sótano','Estacionamiento subterráneo sujeto a cabida',opcion('E-16','en_sotano'));
    } else if (n(v('L-02'))) {
      nuevo('eficiencia','Eficiencia −5%','Reduce la eficiencia relativa de lotificación',ajustar('L-02',.95));
      nuevo('cesion','Cesiones +5 puntos','Más superficie para cesiones',valor('L-01',v('L-01')+.05));
    }
    if(mitad) {
      nuevo('capital','Capital al 50%','Mitad del tope del plan, sin cambiar el crédito',mitad);
      if(v('D-09')==='si')nuevo('sin-banco','Mitad sin crédito','Mitad del tope del capital y sin banco',{...mitad,...opcion('D-09','sin_banco')});
    }
    if(ritmo)nuevo('ritmo','Ritmo −25%',textoK,ritmo);
    if(precio)nuevo('precio','Precio −5%','Reduce 5% el precio por m² de cada producto',precio);
    if(obra)nuevo('obra',dirC?'Costo directo +10%':cost==='L-03'?'Urbanización +10%':'Obra +10%',textoC,obra);
    if(n(v('K-06')))nuevo('demora','Obra +3 meses','Tres meses adicionales de obra',valor('K-06',v('K-06')+3));
    if(inicio)nuevo('regla','Arranque al '+pc(regla),'Mayor umbral entre la regla y la revisión de fondos',inicio);
    if(n(v('K-13')))nuevo('espera','Arranque +15 puntos','Retrasa el arranque hasta 15 puntos más de preventa',valor('K-13',Math.min(.90,v('K-13')+.15)));
    if(n(v('K-08'))) {
      const eng=v('K-08'), bajo=Math.max(.05,eng-.10);
      if(eng>bajo)nuevo('anticipo','Menor enganche','Enganche de '+pc(eng)+' a '+pc(bajo)+' sin reducir parcialidades',valor('K-08',bajo));
      else nuevo('anticipo','Menor enganche','El anticipo de '+pc(eng)+' ya está en el mínimo del ejercicio o por debajo. Se conserva el plan.',null);
    }
    if(ritmo && precio && obra)nuevo('adverso','Combinado adverso','Precio −5%. '+textoK+'. '+textoC+(mitad?' y mitad del tope de capital':''),{...ritmo,...precio,...obra,...mitad});
    if(ritmo && inicio)nuevo('lento-regla','Ritmo lento con mínimo',textoK+' y arranque al '+pc(regla),{...ritmo,...inicio});
    if(n(v('C-11')))nuevo('cierre','Cierre +1 punto','Sensibilidad de gastos de cierre sobre tierra, sin determinar impuestos',valor('C-11',v('C-11')+.01));
    if(n(base.porcentajeMeta)) {
      const meta=tipologias('06',1+base.porcentajeMeta,true);
      if(meta)nuevo('meta','Precio para margen','Ajuste proporcional de precios con comisión variable para alcanzar '+pc(base.meta)+' sobre costo. Validar mercado.',meta);
    }
    return rows;
  }
  function simular(motor,def,plan,item,base) {
    let {id,nombre,descripcion,cambios}=item;
    const rotula=(a,aplicada=true)=>Object.assign(a,{id,nombre,descripcion,aplicada});
    const pendiente=msg=>{ const a=vacio(); a.avisos=[msg]; descripcion='Sin aplicar. '+msg; return rotula(a,false); };
    if(!cambios)return pendiente(descripcion);
    try {
      // planConCambio sólo acepta nodos. C-06 y K-03 se prueban en una copia de los datos,
      // en pesos y unidades/mes respectivamente, preservando también el formato {valor,...}.
      const edit={},datos={...plan.datos};
      for(const [k,ch] of Object.entries(cambios)) {
        if(!esDirecto(k)){edit[k]=ch;continue;}
        const entry=datos[k], envuelto=entry && typeof entry==='object' && 'valor' in entry;
        if (!cerca(envuelto?entry.valor:entry,proyecto(base,k)) || !(ch.valor>0))return pendiente('Falta la cifra directa verificable de '+k+'.');
        datos[k]=envuelto?{...entry,valor:ch.valor}:ch.valor;
      }
      const copia={...plan,datos};
      const q=Object.keys(edit).length?motor.planConCambio(def,copia,edit):{plan:copia,errores:[]};
      const errores=q.errores||[];
      if (!q.plan || errores.some(e=>e.codigo!=='fuera_de_rango' || !/^P[0-9]+-08$/.test(e.id))) {
        return pendiente('Fuera de los límites del plan. Revisa '+errores.map(e=>e.id).join(', ')+'.');
      }
      const a=calcular(motor,def,q.plan);
      if (errores.length) {
        const topes=errores.map(e=>e.id+' a '+proyecto(a,e.id)+' por mes').join(', ');
        nombre=nombre.replace('Ritmo −25%','Ritmo con límite');
        descripcion=descripcion.replace('−25%','hasta −25%')+'. El catálogo limita '+topes+'.';
        a.avisos.unshift('Ritmo limitado por el catálogo. '+topes+'.');
      }
      for(const [key,c] of Object.entries(cambios)) {
        if(n(c.valor) && !errores.some(e=>e.id===key) && !cerca(proyecto(a,key),c.valor*(key==='D-15'?1e6:1)))return pendiente('El motor no pudo aplicar '+key+' en este plan.');
        if(c.opcion && (!q.plan.valores[key] || q.plan.valores[key].opcion!==c.opcion || !a.valores[key]?.visible)) return pendiente('Opción no disponible para '+key+'.');
      }
      if(cambios['C-06'] && !cerca(proyecto(a,'C-07'),cambios['C-06'].valor)) return pendiente('El presupuesto de obra no refleja el nuevo costo directo C-06.');
      if(cambios['K-03']) {
        const ritmo=cambios['K-03'].valor;
        if (!(a.unidades>0) || !cerca(proyecto(a,'K-04'), Math.max(1,Math.ceil(a.unidades/ritmo-1e-9)))) return pendiente('El calendario no refleja el ritmo global K-03.');
      }
      const observacion=msg=>{descripcion+='. '+msg;a.avisos.unshift(msg);};
      if (id==='obra' && (!n(proyecto(a,'C-07')) || cerca(proyecto(a,'C-07'),proyecto(base,'C-07')))) return pendiente('El costo de obra queda fijo o falta definirlo. Revisa el presupuesto y la cabida.');
      if (['ritmo','lento-regla','adverso'].includes(id) && cerca(proyecto(base,'K-04'),proyecto(a,'K-04')) && cerca(a.inicio,base.inicio)) {
        const msg='El redondeo a meses completos o el límite de absorción conserva el calendario.';
        if(id==='ritmo')return pendiente(msg);
        observacion(msg);
      }
      if (['eficiencia','cesion'].includes(id) && cerca(a.unidades,base.unidades) && cerca(a.ventas,base.ventas)) {
        observacion(proyecto(a,'PG-01')>0?'El programa conserva las superficies asignadas por producto y las ventas.':'El redondeo conserva las unidades y las ventas.');
      }
      if (['regla','espera'].includes(id) && cerca(a.inicio,base.inicio)) observacion('El umbral deja el inicio en el mismo mes.');
      if (id==='capital' && cerca(a.aportado,base.aportado)) observacion('El nuevo tope sigue cubriendo el capital del escenario base.');
      if (id==='anticipo' && !(proyecto(a,'K-08')>=0 && proyecto(a,'K-08')<proyecto(base,'K-08'))) return pendiente('El enganche no admite una reducción válida.');
      if(id.startsWith('forma-')){
        const p=proyecto(a,'E-15'),c=proyecto(a,'E-17');
        descripcion='E-15 sin confirmar. '+(n(p)?'Eficiencia '+cifra(p*100)+'%. ':'')+(n(c)?'Cabida estimada '+cifra(c)+' m². ':'')+'Verifica áreas y costos.';
        a.retener=true;a.dueno=a.alianza=a.mesReparto=null;
        a.avisos.unshift('Solo simulación. Elige la forma en el árbol para evaluar el reparto.');
      }
      return rotula(a);
    } catch(e) { return pendiente('No fue posible evaluar esta variante del programa.'); }
  }
  // Una copia por corrida. Un cambio en pantalla cancela la corrida anterior mediante AbortSignal.
  async function escenarios(motor,def,plan,callback,signal) {
    if(signal && signal.aborted)return [];
    const foto=JSON.parse(JSON.stringify(plan||{})), base=calcular(motor,def,foto);
    const cambios=variantes(base);
    // Cuando se desconoce la forma, probar las alternativas que ofrece el propio árbol.
    // La hipótesis nunca pasa a ser el plan activo ni evidencia de cabida.
    if(!base.ok && !cambios.length && base.valores['E-15']?.visible && base.valores['E-15'].valor==null && !foto.valores?.['E-15']){
      const r=motor.evalua(def,foto,null,{sugerencias:'no',rutas:'no'});
      const nodo=r.nodos.find(v=>v.id==='E-15');
      if(r.abiertas.includes('E-15') && nodo)for(const o of nodo.opciones||[]){
        if(!o.disponible || !o.clave || o.clave==='personalizado')continue;
        cambios.push({id:'forma-'+o.clave,nombre:'Hipótesis · '+o.nombre,
          descripcion:'E-15 pendiente. Verificar superficies, cabida y costos antes de decidir.',
          cambios:{'E-15':{estado:'decidido',opcion:o.clave}}});
      }
    }
    const total=1+cambios.length, filas=[];
    function recibir(a) { filas.push(a); if(typeof callback==='function')callback(a,filas.length-1,total); }
    recibir(base);
    for (const x of cambios) {
      if(signal && signal.aborted)break;
      await new Promise(resolve=>setTimeout(resolve,0));
      if(signal && signal.aborted)break;
      const fila=simular(motor,def,foto,x,base);
      if(signal && signal.aborted)break;
      recibir(fila);
    }
    return filas;
  }
  return Object.freeze({calcular,escenarios});
});

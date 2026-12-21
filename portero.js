/* PORTERO YOD · capa compartida de accesos y bitácora
 * - Captura ?sesion=TOKEN de la liga mágica y lo guarda como credencial (viaja como k).
 * - Si no hay credencial, superpone un gate con Google (One Tap automático); el enlace por correo queda como plan B.
 * - Bitácora codificada por visita: ● entrada · ◉ abrió caso · ✎ guardó · ⚑ estado
 *   · ☎ WhatsApp · ⤓ export · (Nm ×E) minutos y eventos al cerrar.
 */
(() => {
  /* Dos porteros: el de siempre (dominio aurumarquitectos.com, hoy con la
     suscripción suspendida) y el de respaldo (cuenta personal). Si el original
     falla — no contesta, contesta HTML de login, o su OAuth de Google truena —
     se usa el respaldo automáticamente. Al reactivar el dominio, basta borrar
     'pyod_portero' del navegador para volver al original. */
  /* 25-sep-2026: la dirección vive SOLO en yod-portal/os/yod-acceso.js. Si la página
     no la cargó en su <head>, se pide aquí; todo lo que habla con el Portero la espera. */
  const ACCESO = 'https://yodesarrollomx.github.io/yod-portal/os/yod-acceso.js?v=1';
  const ACCESO_LISTO = window.YOD_PORTERO ? Promise.resolve() : new Promise(ok => {
    const sc = document.createElement('script'); sc.src = ACCESO; sc.onload = sc.onerror = () => ok(); document.head.appendChild(sc);
  });
  const P_ = () => window.YOD_PORTERO || {};
  /* El ORIGINAL siempre va primero, en cada llamada. El respaldo entra solo si
     el original falla en ese momento, y NUNCA queda guardado como destino: la
     versión anterior lo pegaba en localStorage y, al reactivarse Google, el
     navegador seguía hablándole al respaldo (que no sabe de Google ni conoce
     los correos) — por eso "ya no entra" tras pagar. Limpiamos ese resto. */
  try { localStorage.removeItem('pyod_portero'); } catch(e){}
  let ENDPOINT = '';
  /* 23-sep: el respaldo contesta 404 «Page Not Found» (esa implementación ya no existe en
     Google, medido por el vigía de yod-portal). Saltar a él convertía cada tardanza del original
     en «No se pudo con Google: servidor». Mientras no haya un respaldo vivo, el segundo intento
     vuelve a ser el ORIGINAL. Para reactivarlo: RESPALDO_VIVO = true con una URL que conteste. */
  const RESPALDO_VIVO = false;
  function pyodUsarRespaldo(){
    if (!RESPALDO_VIVO) return true;               // reintento contra el original
    if (ENDPOINT === P_().respaldo) return false;
    ENDPOINT = P_().respaldo;
    return true;
  }
  function pyodVolverAlOriginal(){ ENDPOINT = P_().original; }
  /* 13-nov-2026 (issue 22): un plazo que SÍ corta la petición. Promise.race dejaba la petición
     viva en la red aunque ya se hubiera dado por perdida. El reloj cubre también la lectura de la
     respuesta. Sin AbortController (navegador viejo) se comporta como antes. */
  async function pyodTraerJSON(url, opciones, ms){
    const C = typeof AbortController === 'function' ? new AbortController() : null;
    let reloj;
    const corte = new Promise((_, rj) => { reloj = setTimeout(() => { try { if (C) C.abort(); } catch(e){} rj(new Error('timeout')); }, ms || 12000); });
    try {
      const t = await Promise.race([fetch(url, C ? Object.assign({}, opciones, { signal: C.signal }) : opciones).then(r => r.text()), corte]);
      try { return JSON.parse(t); } catch(e){ return { ok:false, error:'servidor' }; }
    } finally { clearTimeout(reloj); }
  }
  /* Una sola verificación a la vez: si Google llama dos veces seguidas (One Tap y el botón), la
     segunda espera a la primera en vez de mandar otra. Al terminar, bien o mal, se puede volver a intentar. */
  function pyodUnaALaVez(fn){
    let enVuelo = null;
    return function(){
      if (enVuelo) return enVuelo;
      const args = arguments, self = this;
      enVuelo = Promise.resolve().then(() => fn.apply(self, args));
      const libera = () => { enVuelo = null; };
      enVuelo.then(libera, libera);
      return enVuelo;
    };
  }
  /* Éxito claro = el portero resolvió la entrada. Cualquier otra cosa (no
     autorizado, error, HTML de login, tardanza) hace que se pruebe el respaldo:
     el portero viejo puede contestar "no autorizado" con toda normalidad porque
     su Sheet ya no conoce las credenciales nuevas. */
  function pyodOk(j){ return !!(j && j.ok !== false && (j.autorizado || j.token || j.enviado)); }

  /* POST al portero (acceso-google, acceso-solicitar): tiene efecto — crea una sesión o manda un
     correo. Si el original no contestó, NO se repite contra el mismo original: la petición pudo haber
     llegado (issue 22: dos POST seguidos podían sumar más de 61 s). Sólo un respaldo vivo, que es
     otro servidor, recibe un segundo intento. */
  async function pyodManda(cuerpo){
    const intenta = base => pyodTraerJSON(base, { method:'POST', headers:{'Content-Type':'text/plain;charset=utf-8'},
      credentials:'omit', body: JSON.stringify(cuerpo) }, 30000);
    await ACCESO_LISTO;
    pyodVolverAlOriginal();
    let j;
    try { j = await intenta(ENDPOINT); } catch(e){ j = { ok:false, error:'servidor' }; }
    if (!pyodOk(j) && RESPALDO_VIVO && pyodUsarRespaldo()) {
      try { j = await intenta(ENDPOINT); } catch(e){ j = { ok:false, error:'servidor' }; }
    }
    return j;
  }

  function pyodErrorTransitorio(j){
    return !j || j.error === 'servidor' || j.error === 'lock_busy' || j.error === 'ocupado' || j.error === 'timeout';
  }

  /* Pide a un portero y, si el original falla con error transitorio, reintenta con backoff corto (techo total 45 s). */
  async function pyodPide(qs){
    const limite = Date.now() + 45000;
    const intenta = base => {
      const restante = Math.min(25000, limite - Date.now());
      if (restante <= 0) return Promise.resolve({ ok:false, error:'timeout' });
      return pyodTraerJSON(base + qs, { credentials: 'omit' }, restante);   // GET: leer no tiene efecto; sí se reintenta
    };
    await ACCESO_LISTO;
    pyodVolverAlOriginal();
    let j;
    try { j = await intenta(ENDPOINT); } catch(e){ j = { ok:false, error: (e && e.message === 'timeout') ? 'timeout' : 'servidor' }; }
    if (RESPALDO_VIVO) {
      if (!(j && j.ok) && limite - Date.now() >= 4000 && pyodUsarRespaldo()) {
        try { j = await intenta(ENDPOINT); } catch(e){ j = { ok:false, error: (e && e.message === 'timeout') ? 'timeout' : 'servidor' }; }
      }
      return j;
    }
    for (let reintento = 1; reintento <= 2 && !(j && j.ok) && pyodErrorTransitorio(j) && pyodUsarRespaldo(); reintento++) {
      const esperaMs = reintento === 1 ? 1500 : (2500 + Math.floor(Math.random() * 800));
      if (limite - Date.now() - esperaMs < 4000) break;
      await new Promise(ok => setTimeout(ok, esperaMs));
      if (limite - Date.now() < 4000) break;
      try { j = await intenta(ENDPOINT); } catch(e){ j = { ok:false, error: (e && e.message === 'timeout') ? 'timeout' : 'servidor' }; }
    }
    return j;
  }
  const LSC = 'pyod_clave_v1';
  const GCID = '920448126277-couctb56pjm4p5vm0tebsj1g592heka9.apps.googleusercontent.com';   // OAuth client_id (público) — 'PENDIENTE' oculta el botón de Google
  const pagina = (location.pathname.split('/').pop() || 'index.html').replace('.html', '') || 'index';
  const SIN_GATE = !!(document.currentScript && document.currentScript.dataset && document.currentScript.dataset.singate !== undefined);
  const MODO_SUAVE = !!(document.currentScript && document.currentScript.dataset && document.currentScript.dataset.gate === 'suave');
  const EN_MIRAMAR = /real-miramar-board/.test(location.pathname);
  const CODIGO = EN_MIRAMAR
    ? ({ index: 'MR', tramites: 'MT', direccion: 'MD', evidencia: 'ME', cuentas: 'MC' }[pagina] || 'M' + pagina.slice(0, 1).toUpperCase())
    : ({ index: 'PT', mapa: 'MP', macrolotes: 'MA', mixto: 'MX', unifamiliar: 'UN', residencial: 'RE', patrimonial: 'PA', 'track-alysa': 'TA', 'track-maria': 'TM', 'track-codesarrollos': 'TC', accesos: 'AC' }[pagina] || pagina.slice(0, 2).toUpperCase());

  /* 1) canje de liga: ?sesion=TOKEN → credencial local */
  const q = new URLSearchParams(location.search);
  const st = q.get('sesion');
  if (st) {
    try { localStorage.setItem(LSC, st); } catch (e) {}
    q.delete('sesion');
    history.replaceState(null, '', location.pathname + (q.toString() ? '?' + q : '') + location.hash);
  }
  /* 1b) liga de UN SOLO USO: ?liga=TOKEN → se intercambia por una sesión (la sesión NO queda en la URL) */
  const lg = q.get('liga');
  if (lg) {
    pyodPide('?recurso=activar&liga=' + encodeURIComponent(lg))
      .then(r => { if (r && r.ok && r.token) { try { localStorage.setItem(LSC, r.token); } catch (e) {} try { sessionStorage.removeItem('pyod_rol'); } catch (e) {} } })
      .catch(() => {})
      .finally(() => { q.delete('liga'); history.replaceState(null, '', location.pathname + (q.toString() ? '?' + q : '') + location.hash); location.reload(); });
    return;   // esperamos el intercambio; la recarga re-ejecuta el flujo ya con la sesión
  }

  /* 2) bitácora codificada */
  const buf = []; const t0 = Date.now(); let nueva = 1, nEv = 0, cerrado = false;
  const MES = ['ene','feb','mar','abr','may','jun','jul','ago','sep','oct','nov','dic'];
  const d0 = new Date();
  const ev = s => { if (s) { buf.push(String(s).replace(/\s+/g, '·').slice(0, 40)); nEv++; } };
  ev(d0.getDate() + MES[d0.getMonth()] + '·' + d0.toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit', hour12: false }) + '·' + CODIGO + '●');
  const openId = new URLSearchParams(location.search).get('open');
  if (openId) ev('◉…' + String(openId).slice(-5));
  document.addEventListener('click', e => {
    const b = e.target.closest('button,a'); if (!b) return;
    if (b.id === 'gGuardarSolo' || b.id === 'gGuardarEnviar') ev('✎' + (document.getElementById('gPalabra')?.value || ''));
    else if (b.id === 'btnWhats') ev('☎');
    else if (b.id === 'exportJson') ev('⤓');
    else if (b.dataset && b.dataset.estado) ev('⚑' + b.dataset.estado.slice(0, 4));
    else if (b.id === 'btnAbrirPalabra') ev('◉' + (document.getElementById('abrirPalabra')?.value || ''));
    else if (b.classList.contains('lt-item')) ev('◉' + (b.querySelector('.dt')?.textContent.split(' ·')[0] || ''));
    else if (b.classList.contains('pp-a')) ev('◉pin');
    else if (b.id === 'btnNuevo') ev('∅nuevo');
  }, true);
  /* Fase 1 «Un cargador»: el cargador mide el primer dato, el canje y el catálogo; sus códigos cortos (≤ 40, sin espacios)
     viajan en esta misma bitácora, junto a los eventos de la visita. La telemetría nunca puede romper la bitácora. */
  function codigosDelCargador() {
    try {
      const C = window.YodCargador;
      if (!(C && C.telemetria && typeof C.telemetria.codigos === 'function')) return '';
      return (C.telemetria.codigos() || []).map(c => ' ' + String(c).replace(/\s+/g, '·').slice(0, 40)).join('');
    } catch (e) { return ''; }
  }
  function flush(fin) {
    let k = null;
    try { k = localStorage.getItem(LSC); } catch (e) {}
    if (!k || cerrado) return;
    /* Los códigos del cargador cuentan como contenido: un primer dato que llegó después del envío de los 5 s, en una
       visita sin clics, se manda en el cierre en vez de perderse (O8 de Astra, Fase 1). */
    const codigos = codigosDelCargador(); if (!buf.length && !codigos) return;
    let txt = (buf.splice(0).join(' ') + codigos).trim();
    if (fin) { txt += ' (' + Math.max(1, Math.round((Date.now() - t0) / 6e4)) + 'm ×' + nEv + ')'; cerrado = true; }
    const body = JSON.stringify({ k, tipo: 'bitacora', eventos: txt, nueva, request_id: (crypto.randomUUID?.() || Date.now() + '' + Math.random()) });
    nueva = 0;
    if (!ENDPOINT) ENDPOINT = P_().original; if (!ENDPOINT) return;
    if (fin && navigator.sendBeacon) navigator.sendBeacon(ENDPOINT, new Blob([body], { type: 'text/plain;charset=utf-8' }));
    else fetch(ENDPOINT, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body, credentials: 'omit' }).catch(() => {});
  }
  setTimeout(() => flush(false), 5000);
  setInterval(() => { if (buf.length) flush(false); }, 45000);
  addEventListener('pagehide', () => flush(true));

  /* 3) gate: Google (One Tap automático) · enlace por correo solo como plan B */
  function overlayCorreo() {
    if (document.getElementById('porteroGate')) return;
    // Sistema de diseño YOD OS: asegurar fuentes Instrument (se ignora si el board ya las tiene)
    if (!document.getElementById('pyod-os-fonts')) {
      const fl = document.createElement('link'); fl.id = 'pyod-os-fonts'; fl.rel = 'stylesheet';
      fl.href = 'https://fonts.googleapis.com/css2?family=Instrument+Sans:wght@400;500;600;700&family=Instrument+Serif&display=swap';
      document.head.appendChild(fl);
    }
    const dv = document.createElement('div'); dv.id = 'porteroGate';
    dv.innerHTML = `
    <style>
      /* Gate del Portero · sistema de diseño YOD OS (editorial claro/oscuro) */
      #porteroGate{position:fixed;inset:0;z-index:2147483000;display:flex;align-items:center;justify-content:center;padding:20px;
        font-family:'Instrument Sans',system-ui,-apple-system,sans-serif;-webkit-font-smoothing:antialiased;
        background:radial-gradient(720px 400px at 78% 6%,rgba(176,124,46,.14),transparent 60%),#14110cf7}
      #porteroGate *{box-sizing:border-box}
      .pg-box{width:min(388px,94vw);text-align:left;background:#F6F3ED;border:1px solid #E7E1D6;border-radius:18px;padding:32px 30px;color:#2C2718;box-shadow:0 30px 80px rgba(0,0,0,.5)}
      .pg-eyebrow{font-size:10.5px;letter-spacing:.16em;text-transform:uppercase;color:#7d5f1e;font-weight:600;margin-bottom:13px}
      .pg-box h2{font-family:'Instrument Serif',Georgia,serif;font-weight:400;font-size:31px;line-height:1.04;margin:0 0 9px;color:#2C2718}
      .pg-box p{color:#57503F;font-size:13px;margin:0 0 18px;line-height:1.55}
      .pg-box p b{color:#2C2718;font-weight:600}
      .pg-box input{width:100%;background:#fff;border:1px solid #E7E1D6;border-radius:10px;padding:12px 13px;color:#2C2718;font:inherit;font-size:14px;text-align:left}
      .pg-box input::placeholder{color:#A79E8C}
      .pg-box input:focus{outline:2px solid rgba(176,124,46,.4);border-color:#B07C2E}
      .pg-btn{width:100%;margin-top:10px;background:#17140F;color:#F6F3ED;border:0;border-radius:10px;padding:13px;font:inherit;font-weight:600;font-size:13.5px;cursor:pointer;transition:filter .15s}
      .pg-btn:hover{filter:brightness(1.4)}
      .pg-btn.ws{background:#25D366;color:#08361c;display:none}
      #pgGoogle{margin-top:10px;display:flex;justify-content:center}
      .pg-msg{font-size:12.5px;font-weight:600;min-height:18px;margin-top:12px;color:#7d5f1e;line-height:1.4}
      .pg-sep{height:1px;background:#E7E1D6;margin:17px 0 3px}
      .pg-alt{font-size:11.5px;color:#7d5f1e;background:none;border:0;text-decoration:underline;text-underline-offset:2px;cursor:pointer;font-family:inherit;padding:0}
    </style>
    <div class="pg-box">
      <div class="pg-eyebrow">Sistema interno · YOD OS</div>
      <h2>Entra con Google</h2>
      <p>Usa tu cuenta de Google del equipo. Una vez dentro, <b>te quedas conectado</b> en este dispositivo; la próxima vez entra solo.</p>
      <div id="pgGoogle"></div>
      <button class="pg-btn ws" id="pgWs">Pedir acceso por WhatsApp</button>
      <div class="pg-msg" id="pgMsg"></div>
      <div class="pg-sep"></div>
      <button class="pg-alt" id="pgPlanB">¿Google no responde? Recibir un enlace en mi correo</button>
      <div id="pgCorreoBox" style="display:none;margin-top:10px">
        <input type="email" id="pgCorreo" placeholder="tucorreo@…" autocomplete="email">
        <button class="pg-btn" id="pgEnviar">Enviarme el enlace</button>
      </div>
    </div>`;
    document.body.appendChild(dv);
    const $ = id => document.getElementById(id);
    if (typeof almacenamientoBloqueado !== 'undefined' && almacenamientoBloqueado) mostrarAvisoAlmacenamientoBloqueado($('pgMsg'));
    /* Plan B, escondido: el Portero de respaldo no conoce Google. Si Google
       falla, el enlace por correo evita quedarse afuera. La clave de equipo
       ya no se ofrece. */
    $('pgPlanB').onclick = () => { $('pgCorreoBox').style.display = 'block'; $('pgPlanB').style.display = 'none'; $('pgCorreo').focus(); };
    $('pgEnviar').onclick = async () => {
      const correo = $('pgCorreo').value.trim();
      if (!correo || correo.indexOf('@') < 1) { $('pgMsg').textContent = 'Escribe un correo válido'; return; }
      $('pgEnviar').disabled = true; $('pgMsg').textContent = 'Verificando…';
      try {
        const r = await pyodManda({ tipo: 'acceso-solicitar', correo, destino: location.href.split('#')[0], request_id: (crypto.randomUUID?.() || Date.now() + '') });
        if (r.ok && r.autorizado) { $('pgMsg').textContent = '📬 Enlace enviado: ábrelo en este dispositivo.'; }
        else if (r.ok && !r.autorizado) {
          $('pgMsg').textContent = 'Ese correo aún no tiene acceso — pídelo por WhatsApp:';
          const ws = $('pgWs'); ws.style.display = 'block';
          ws.onclick = () => window.open('https://wa.me/' + (r.whatsapp || '525518331100') + '?text=' + encodeURIComponent('Hola Alejandro, solicito acceso a los boards YOD (' + pagina + '). Mi correo: ' + correo), '_blank');
        } else $('pgMsg').textContent = 'No se pudo: ' + (r.error || 'reintenta');
      } catch (e) { $('pgMsg').textContent = 'Sin conexión — reintenta'; }
      $('pgEnviar').disabled = false;
    };
    $('pgCorreo').addEventListener('keydown', e => { if (e.key === 'Enter') $('pgEnviar').click(); });
    // botón "Continuar con Google" (GSI · id_token — sin redirect_uri, sin ciclo de transform)
    if (GCID && GCID !== 'PENDIENTE') {
      const arma = () => {
        try {
          google.accounts.id.initialize({ client_id: GCID, auto_select: true, use_fedcm_for_prompt: true, cancel_on_tap_outside: false, itp_support: true, callback: pyodUnaALaVez(async resp => {
            $('pgMsg').textContent = 'Verificando con Google… (puede tardar hasta 30 s)';
            try {
              const r = await pyodManda({ tipo: 'acceso-google', credential: resp.credential, request_id: (crypto.randomUUID?.() || Date.now() + '') });
              if (r.ok && r.autorizado && r.token) {
                if (!guardarClaveLocal(r.token)) { almacenamientoBloqueado = true; mostrarAvisoAlmacenamientoBloqueado($('pgMsg')); return; }
                try { sessionStorage.removeItem('pyod_rol'); } catch (e) {}
                $('pgMsg').textContent = '✓ Dentro — cargando…';
                location.reload();
              }
              else if (r.ok && !r.autorizado) { $('pgMsg').textContent = 'Tu cuenta de Google aún no tiene acceso — pídelo por WhatsApp:'; const ws = $('pgWs'); ws.style.display = 'block'; ws.onclick = () => window.open('https://wa.me/' + (r.whatsapp || '525518331100') + '?text=' + encodeURIComponent('Hola Alejandro, solicito acceso a los boards YOD (' + pagina + ').'), '_blank'); }
              else $('pgMsg').textContent = r.error === 'servidor' ? 'El servidor de acceso no contestó a tiempo — vuelve a tocar «Continuar con Google»' : 'No se pudo con Google: ' + (r.error || 'reintenta');
            } catch (e) { $('pgMsg').textContent = 'Sin conexión — reintenta'; }
          }) });
          google.accounts.id.renderButton(document.getElementById('pgGoogle'), { theme: 'outline', size: 'large', text: 'continue_with', locale: 'es', width: 280 });
          // One Tap: si ya diste permiso antes, Google te mete solo, sin clic
          google.accounts.id.prompt();
        } catch (e) {}
      };
      if (window.google && google.accounts) arma();
      else { const sc = document.createElement('script'); sc.src = 'https://accounts.google.com/gsi/client'; sc.async = true; sc.onload = arma; document.head.appendChild(sc); }
    }
  }
  // La sesión se valida en esta carga. Un cache de rol no concede acceso.
  var almacenamientoBloqueado = false;
  function leerClaveLocal() {
    try { return localStorage.getItem(LSC); } catch (e) { return null; }
  }
  function guardarClaveLocal(v) {
    try { localStorage.setItem(LSC, v); return localStorage.getItem(LSC) === String(v); } catch (e) { return false; }
  }
  function urlSinAgent() {
    try {
      const base = (typeof location !== 'undefined' && location && typeof location.href === 'string' && location.href)
        ? location.href
        : (((typeof location !== 'undefined' && location && location.origin) || '') + ((typeof location !== 'undefined' && location && location.pathname) || '') + ((typeof location !== 'undefined' && location && location.search) || ''));
      if (!base) return '';
      const u = new URL(base);
      u.searchParams.delete('agent');
      u.searchParams.delete('embed');
      return u.toString();
    } catch (e) { return ''; }
  }
  function mostrarAvisoAlmacenamientoBloqueado(destino) {
    try {
      const target = destino || (typeof document !== 'undefined' && document.getElementById && (document.getElementById('pgMsg') || document.getElementById('gateErr')));
      if (!target) return;
      const prev = typeof document !== 'undefined' && document.getElementById && document.getElementById('pyodAbrirAparte');
      if (prev && typeof prev.remove === 'function') prev.remove();
      target.textContent = 'Tu navegador bloquea guardar la sesión dentro de este marco. ';
      const href = urlSinAgent();
      if (href && typeof document !== 'undefined' && typeof document.createElement === 'function' && typeof target.appendChild === 'function') {
        const a = document.createElement('a');
        a.id = 'pyodAbrirAparte';
        a.href = href;
        a.target = '_blank';
        a.rel = 'noopener noreferrer';
        a.textContent = 'Abrir PPP en pestaña aparte ↗';
        target.appendChild(a);
      }
    } catch (e) {}
  }
  let sesionValidada = '';
  let validacionId = 0;
  let reintentosCanje = 0;
  function reintentoCanje(k,peticion) {
    reintentosCanje++;
    // También en una apertura nueva: esperar a Google sin pedir login de nuevo.
    // El candado permanece hasta una validación auténtica del servidor.
    const demora = Math.min(300000,15000*Math.pow(2,Math.min(5,reintentosCanje-1)));
    setTimeout(() => {
      if (peticion === validacionId && k === leerClaveLocal()) engraneAdmin();
    }, demora);
  }
  function sesionYaValidada() {
    const k = leerClaveLocal();
    return !!k && k === sesionValidada;
  }
  function quitarSubGates(k) {
    if (!k || k !== leerClaveLocal() || k !== sesionValidada) return;
    ['gate', 'mapGate'].forEach(id => {
      const g = document.getElementById(id);
      if (!g || !g.querySelector('.gate-box, .mg-box')) return;
      g.classList.add('off');
      g.style.setProperty('display', 'none', 'important');
      g.setAttribute('aria-hidden', 'true');
    });
    const pg = document.getElementById('porteroGate');
    if (pg) pg.remove(); // no dejar un modal oculto que impida reautenticarse
    const retry = document.getElementById('pyodReintentar');
    if (retry) retry.remove();
    const reloadBtn = document.getElementById('pyodRecargarTablero');
    if (reloadBtn) reloadBtn.remove();
    window.dispatchEvent(new Event('resize'));
  }
  function ofrecerReintento() {
    if (document.getElementById('pyodReintentar')) return;
    const g = document.getElementById('gate') || document.getElementById('mapGate');
    const caja = g && g.querySelector('.gate-box, .mg-box');
    if (!caja) return;
    const b = document.createElement('button');
    b.id = 'pyodReintentar'; b.type = 'button';
    b.textContent = 'Reintentar mi sesión de Google';
    b.onclick = () => engraneAdmin();
    caja.appendChild(b);
  }
  function ofrecerRecargaTablero() {
    const pg = document.getElementById('porteroGate');
    const cajaPg = pg && typeof pg.querySelector === 'function' && pg.querySelector('.pg-box');
    const g = document.getElementById('gate') || document.getElementById('mapGate');
    const cajaGate = !cajaPg && g && typeof g.querySelector === 'function' && g.querySelector('.gate-box, .mg-box');
    if (g && cajaGate) {
      if (g.classList && typeof g.classList.remove === 'function') g.classList.remove('off');
      if (g.style) {
        if (typeof g.style.removeProperty === 'function') g.style.removeProperty('display');
        else g.style.display = '';
      }
      if (typeof g.removeAttribute === 'function') g.removeAttribute('aria-hidden');
    }
    if (document.getElementById('pyodRecargarTablero')) return;
    const caja = cajaPg || cajaGate || document.body;
    if (!caja) return;
    const b = document.createElement('button');
    b.id = 'pyodRecargarTablero'; b.type = 'button';
    b.textContent = 'Recargar tablero';
    if (caja === document.body && b.style) {
      b.style.cssText = 'position:fixed;right:16px;bottom:16px;z-index:2147483001;padding:12px 16px;border-radius:10px;border:1px solid #d4af37;background:#17140F;color:#F6F3ED;font:600 13.5px system-ui,-apple-system,sans-serif;cursor:pointer;box-shadow:0 12px 32px rgba(0,0,0,.45)';
    }
    b.onclick = () => location.reload();
    caja.appendChild(b);
  }
  // Puente de sesión embebida fail-closed (misma regla de origen que ppp-agent-bridge.js).
  // Jamás concede acceso sin canje: sólo recibe el token y recarga 1 sola vez para validarlo contra el Portero.
  const ORIGEN_PORTAL_PAGES = 'https://yod-portal.pages.dev';
  const EMB_SYNC_KEY = 'pyod_emb_sync_v1';
  let syncEmbebidaEnCurso = false;
  let gatesPendientesTrasSync = false;
  const callbacksFalloSync = [];
  function pyodHashCorto(s) {
    let h = 0x811c9dc5;
    const str = String(s || '');
    for (let i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 0x01000193);
    }
    return (h >>> 0).toString(16).padStart(8, '0');
  }
  function leerUltimoHashSync() {
    try { return sessionStorage.getItem(EMB_SYNC_KEY) || ''; } catch (e) { return ''; }
  }
  function guardarUltimoHashSync(hash) {
    try {
      sessionStorage.setItem(EMB_SYNC_KEY, hash);
      return sessionStorage.getItem(EMB_SYNC_KEY) === hash;
    } catch (e) { return false; }
  }
  function resolverOrigenPadreConfiable() {
    try {
      if (!window || !window.parent || window.parent === window) return null;
      const search = (typeof location !== 'undefined' && location && typeof location.search === 'string') ? location.search : '';
      if (new URLSearchParams(search).get('agent') !== '1') return null;
      const origin = (typeof location !== 'undefined' && location && typeof location.origin === 'string') ? location.origin : '';
      if (!origin || origin === 'null') return null;
      const ref = (typeof document !== 'undefined' && document && typeof document.referrer === 'string') ? document.referrer : '';
      if (!ref) return null;
      const u = new URL(ref);
      if (u.origin === origin && /^\/yod-portal\/despacho3d\//.test(u.pathname)) return origin;
      if (u.origin === ORIGEN_PORTAL_PAGES && (/^\/despacho3d\//.test(u.pathname) || u.pathname === '/')) return ORIGEN_PORTAL_PAGES;
      return null;
    } catch (e) { return null; }
  }
  function generarNonceEmbebido() {
    try {
      if (typeof crypto !== 'undefined' && crypto && typeof crypto.randomUUID === 'function') {
        return crypto.randomUUID();
      }
    } catch (e) {}
    try {
      if (typeof crypto !== 'undefined' && crypto && typeof crypto.getRandomValues === 'function') {
        const bytes = new Uint8Array(16);
        crypto.getRandomValues(bytes);
        let hex = '';
        for (let i = 0; i < bytes.length; i++) hex += bytes[i].toString(16).padStart(2, '0');
        return hex;
      }
    } catch (e) {}
    return (Date.now().toString(16) + Math.random().toString(16).slice(2) + Math.random().toString(16).slice(2)).slice(0, 32).padEnd(16, '0');
  }
  function tokenEmbebidoValido(token) {
    return typeof token === 'string' && token.length >= 16 && token.length <= 512 && !/[\s\u0000-\u001f]/.test(token);
  }
  function iniciarSyncEmbebida(opciones) {
    const opts = opciones || {};
    const alFallar = typeof opts.alFallar === 'function' ? opts.alFallar : null;
    if (syncEmbebidaEnCurso) {
      if (alFallar) callbacksFalloSync.push(alFallar);
      return true;
    }
    const reemplazar = typeof opts.reemplazarRechazado === 'string' && opts.reemplazarRechazado ? opts.reemplazarRechazado : '';
    const hostOrigin = resolverOrigenPadreConfiable();
    if (!hostOrigin) return false;
    const actual = leerClaveLocal();
    if (!reemplazar && actual) return false;
    if (reemplazar && actual && actual !== reemplazar) return false;
    const ultimoHash = leerUltimoHashSync();
    const nonce = generarNonceEmbebido();
    let terminado = false;
    let timerId = null;
    syncEmbebidaEnCurso = true;
    function cerrarSync(tokenRecibido) {
      if (terminado) return;
      terminado = true;
      syncEmbebidaEnCurso = false;
      if (timerId !== null && typeof clearTimeout === 'function') { try { clearTimeout(timerId); } catch (e) {} }
      timerId = null;
      try {
        if (typeof removeEventListener === 'function') removeEventListener('message', onMensaje);
        else if (window && typeof window.removeEventListener === 'function') window.removeEventListener('message', onMensaje);
      } catch (e) {}
      if (tokenRecibido) {
        callbacksFalloSync.length = 0;
        const hash = pyodHashCorto(tokenRecibido);
        const antiBucleOk = guardarUltimoHashSync(hash);
        if (antiBucleOk) {
          location.reload();
          return;
        }
        ofrecerRecargaTablero();
        return;
      }
      const extras = callbacksFalloSync.splice(0);
      if (alFallar) {
        alFallar();
      } else if (gatesPendientesTrasSync) {
        gatesPendientesTrasSync = false;
        engancharGates();
      }
      for (let i = 0; i < extras.length; i++) {
        try { extras[i](); } catch (e) {}
      }
    }
    function onMensaje(e) {
      if (terminado) return;
      if (!e || e.origin !== hostOrigin || e.source !== window.parent) return;
      const d = e.data;
      if (!d || typeof d !== 'object' || d.type !== 'yod:ppp:session-grant' || d.version !== 1 || d.nonce !== nonce) return;
      if (tokenEmbebidoValido(d.token)) {
        const hashNuevo = pyodHashCorto(d.token);
        if ((reemplazar && d.token === reemplazar) || (ultimoHash && hashNuevo === ultimoHash)) {
          cerrarSync(null);
          return;
        }
        const claveActual = leerClaveLocal();
        if ((!reemplazar && !claveActual) || (reemplazar && (!claveActual || claveActual === reemplazar))) {
          if (!guardarClaveLocal(d.token)) {
            almacenamientoBloqueado = true;
            cerrarSync(null);
            mostrarAvisoAlmacenamientoBloqueado();
            return;
          }
          try { sessionStorage.removeItem('pyod_rol'); } catch (err) {}
          cerrarSync(d.token);
          return;
        }
      }
      cerrarSync(null);
    }
    if (typeof addEventListener === 'function') addEventListener('message', onMensaje);
    else if (window && typeof window.addEventListener === 'function') window.addEventListener('message', onMensaje);
    timerId = setTimeout(() => cerrarSync(null), 2200);
    try {
      window.parent.postMessage({ type: 'yod:ppp:session-request', version: 1, nonce }, hostOrigin);
    } catch (e) {
      cerrarSync(null);
      return false;
    }
    return true;
  }
  function sincronizarEmbebida(tokenRechazado, alFallar) {
    return iniciarSyncEmbebida({
      reemplazarRechazado: typeof tokenRechazado === 'string' ? tokenRechazado : '',
      alFallar: typeof alFallar === 'function' ? alFallar : null
    });
  }
  // Entrar de forma explícita conserva el mismo login de Google.
  window.YODPortero = { entrar: overlayCorreo, verificar: () => engraneAdmin(), sincronizarEmbebida };
  function engancharGates() {
    if (sesionYaValidada()) { quitarSubGates(sesionValidada); return; }
    if (!leerClaveLocal()) {
      if (syncEmbebidaEnCurso) { gatesPendientesTrasSync = true; return; }
      if (!SIN_GATE && !MODO_SUAVE) overlayCorreo();
      if (almacenamientoBloqueado) mostrarAvisoAlmacenamientoBloqueado();
    }
    // Los gates propios conservan su salida; nunca crear otra ventana por un fallo de red.
    const g = document.getElementById('gate') || document.getElementById('mapGate');
    const caja = g && g.querySelector('.gate-box, .mg-box');
    if (caja && !caja.querySelector('.pg-alt2')) {
      const b = document.createElement('button'); b.type = 'button'; b.className = 'pg-alt2';
      b.textContent = 'Entrar con Google';
      b.style.cssText = 'display:block;margin:12px auto 0;font-size:12px;background:none;border:0;text-decoration:underline;cursor:pointer;font-family:inherit';
      b.onclick = () => leerClaveLocal() ? engraneAdmin() : overlayCorreo();
      caja.appendChild(b);
    }
  }
  /* Fase 1 «Un cargador»: con YodCargador activo el canje sale de él (se comparte con shell.js y la cabina, y su caché evita
     esperar al Portero en cada carga); sin él, o con ?cargador=legacy, es el GET de siempre. Devuelve la forma del Portero:
     {ok:true, rol, …} | {ok:false, error}. Qué es un rechazo lo sigue decidiendo ESTA lista, no la del cargador. */
  function cargadorActivo() { const C = window.YodCargador; return C && C.v && !C.legacy ? C : null; }
  function canjeDeSesion(k) {
    const C = cargadorActivo();
    if (!C) return pyodPide('?recurso=canje&t=' + encodeURIComponent(k));
    escucharRechazoDeFondo();   // si el cargador llegó después de portero.js, igual se escucha lo que su caché pudo dar por bueno
    const modo = resolverOrigenPadreConfiable() ? { modo: 'red' } : {};
    return C.sesion.canjear(modo).then(x => x && x.ok === true
      ? { ok: true, token: x.token, rol: x.rol, boards: x.boards, nombre: x.nombre, correo: x.correo }
      : { ok: false, error: x && x.error });
  }
  function purgarCargador() { try { const C = cargadorActivo(); if (C && typeof C.purgar === 'function') C.purgar(); } catch (e) {} }
  async function engraneAdmin() {
    const k = leerClaveLocal();
    if (!k || pagina === 'accesos') return;
    const yaValidada = k === sesionValidada;
    const peticion = ++validacionId;
    let r;
    try { r = await canjeDeSesion(k); }
    catch (e) { r = null; }
    // No aplicar respuestas anteriores a otra persona o a un cierre de sesión.
    if (peticion !== validacionId || k !== leerClaveLocal()) return;
    if (!r || r.ok !== true) {
      const rechazo = r && ['liga','clave','expirado','revocado','sin_sesion','unauthorized','forbidden'].includes(String(r.error || '').toLowerCase());
      if (rechazo) {
        reintentosCanje = 0;
        sesionValidada = '';
        try { sessionStorage.removeItem('pyod_rol'); } catch (e) {}
        const admin = document.getElementById('engraneBtn'); if (admin) admin.remove();
        purgarCargador();
        const pidioNuevo = iniciarSyncEmbebida({
          reemplazarRechazado: k,
          alFallar: () => { if (!SIN_GATE && !MODO_SUAVE) overlayCorreo(); }
        });
        if (!pidioNuevo && !SIN_GATE && !MODO_SUAVE) overlayCorreo();
      } else {
        if (yaValidada) quitarSubGates(k);
        else ofrecerReintento(); // sigue cerrado hasta canje de la identidad actual
        reintentoCanje(k,peticion);
      }
      return;
    }
    sesionValidada = k;
    reintentosCanje = 0;
    const rol = r.rol || 'vista';
    // Compatibilidad de presentación; esta caché nunca se lee para validar.
    try {
      localStorage.removeItem('yod_canje_fail');
      sessionStorage.setItem('pyod_rol', JSON.stringify({ f: k.slice(0, 14), rol }));
    } catch (e) {}
    quitarSubGates(k);
    if (rol !== 'admin' || document.getElementById('engraneBtn')) return;
    const b = document.createElement('button'); b.id = 'engraneBtn'; b.type = 'button'; b.textContent = '⚙️';
    b.title = 'Accesos · quién entra a qué (solo tú lo ves)';
    b.style.cssText = 'position:fixed;right:14px;bottom:64px;z-index:1300;width:42px;height:42px;border-radius:50%;border:1px solid var(--lineaf,rgba(255,255,255,.16));background:var(--card,#131317);color:var(--text,#f4f1ea);font-size:17px;cursor:pointer;box-shadow:0 6px 18px rgba(0,0,0,.35);display:flex;align-items:center;justify-content:center';
    b.onclick = () => { location.href = 'https://yodesarrollomx.github.io/potenciales-yod/accesos.html'; };
    document.body.appendChild(b);
  }
  /* La caché del cargador pudo abrir la puerta con un canje anterior; si el refresco de fondo dice que esa sesión ya no vale,
     se cierra igual que ante un rechazo del canje (candado, sin engrane, copias privadas fuera). */
  function sesionRechazadaEnFondo(e) {
    const detalle = (e && e.detail) || {}, k = leerClaveLocal();
    if (!k || (detalle.token && detalle.token !== k)) return;
    validacionId++; reintentosCanje = 0; sesionValidada = '';
    try { sessionStorage.removeItem('pyod_rol'); } catch (err) {}
    const admin = document.getElementById('engraneBtn'); if (admin) admin.remove();
    purgarCargador();
    const pidioNuevo = iniciarSyncEmbebida({
      reemplazarRechazado: k,
      alFallar: () => { if (!SIN_GATE && !MODO_SUAVE) overlayCorreo(); }
    });
    if (!pidioNuevo && !SIN_GATE && !MODO_SUAVE) overlayCorreo();
  }
  /* Un solo oyente, y solo si el Portero usa al cargador: al cargar la página o, si el cargador llegó después, al primer canje. */
  function escucharRechazoDeFondo() {
    if (escucharRechazoDeFondo.hecho) return;
    escucharRechazoDeFondo.hecho = true;
    addEventListener('yodcargador:sesion-rechazada', sesionRechazadaEnFondo);
  }
  if (cargadorActivo()) escucharRechazoDeFondo();
  /* Cerrar sesión: el Portero nunca borra pyod_clave_v1 por un rechazo; la borra reabrirGate de cada motor (y el arranque de
     index/mapa). Desde la entrega 2 de la Fase 1, con el cargador activo, eso pasa por YodCargador.sesion.cerrar({token, motivo}),
     que borra la llave sólo si todavía vale el token rechazado (guardia de carrera, O-T1 de Astra) y purga las copias; sin cargador,
     o con ?cargador=legacy, reabrirGate de cada motor sigue SIN guardia de carrera (el borrado literal de siempre). */
  addEventListener('storage', e => {
    if (e.key !== LSC && e.key !== null) return;
    sesionValidada = ''; validacionId++;
    // Una navegación recarga también las variables de nube privadas de cada board.
    location.reload();
  });
  iniciarSyncEmbebida();
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', engancharGates);
    document.addEventListener('DOMContentLoaded', engraneAdmin);
  } else { engancharGates(); engraneAdmin(); }
})();

/* ================== TEMA CLARO / OSCURO ==================
 * Arranca según la configuración del sistema del usuario (prefers-color-scheme)
 * y se puede cambiar con el botón flotante; el gusto se guarda por dispositivo. */
(() => {
  const LST = 'yod_tema';
  const css = `
  [data-tema="claro"]{--bg:#f4f1e9;--card:#ffffff;--surface:rgba(0,0,0,.04);--text:#1a1814;--muted:#6d6455;--suave:#5f594e;--linea:rgba(0,0,0,.10);--lineaf:rgba(0,0,0,.20);--box:rgba(0,0,0,.05);
    --gold:#b3873f;--goldc:#7d5f1e;--blue:#2f5fc0;--teal:#0f7e95;--pink:#b8455e;--orange:#9c6410;--purple:#5f55c2;--green:#2e7d44;--red:#c23a34;
    --crema:#f4f1e9;--crema-2:#ece7db;--oro:#b3873f;--oro-d:#7d5f1e;--tinta:#1a1814;--tinta-2:#5f594e;
    --c-macrolotes:#b3873f;--c-vertical:#2f5fc0;--c-unifamiliar:#2e7d44;--c-residencial:#0f7e95;--c-patrimonial:#5f55c2;
    --negro:#1a1814;--arena:#ece7db;--piedra:#6d6455;--carbon:#5f594e;--verde:#2e7d44;--amar:#9c6410;--rojo:#c23a34;--rojoclaro:#b8455e;--azul:#7d5f1e;--oro:#b3873f;--oroc:#7d5f1e}
  [data-tema="claro"] body{background:linear-gradient(rgba(0,0,0,.014) 1px,transparent 1px) 0 0/60px 60px,linear-gradient(90deg,rgba(0,0,0,.014) 1px,transparent 1px) 0 0/60px 60px,var(--bg);color:var(--text)}
  [data-tema="claro"] .sticky-header,[data-tema="claro"] header{background:rgba(244,241,233,.95)!important;border-bottom-color:#b3873f66!important;box-shadow:0 4px 18px rgba(0,0,0,.08)!important}
  [data-tema="claro"] .hero{background:linear-gradient(160deg,#ffffff,#f0ebe0)!important}
  [data-tema="claro"] .ppp{background:linear-gradient(160deg,#ffffff,#f3eee4)!important}
  [data-tema="claro"] .drawer{background:#f0ece1}
  [data-tema="claro"] .json-editor{background:#f6f3ec;color:#4a4438}
  [data-tema="claro"] .factor-tooltip{background:#fff;color:#1a1814;border-color:rgba(0,0,0,.22)}
  [data-tema="claro"] .factor-tooltip b{color:#1a1814}
  [data-tema="claro"] #toast{background:#fff;color:#1a1814;box-shadow:0 10px 30px rgba(0,0,0,.25)}
  [data-tema="claro"] .panel{background:rgba(255,255,255,.94)}
  [data-tema="claro"] .pie{background:rgba(255,255,255,.8)}
  [data-tema="claro"] #listaTodos{background:rgba(255,255,255,.98)}
  [data-tema="claro"] .lt-tipo{background:#efe9dc}
  [data-tema="claro"] .pg-box,[data-tema="claro"] .mg-box,[data-tema="claro"] .sheet{background:#fff;color:#1a1814}
  [data-tema="claro"] #porteroGate{background:rgba(244,241,233,.96)}
  [data-tema="claro"] #mapGate{background:rgba(244,241,233,.88)}
  [data-tema="claro"] #gate{background:var(--bg)}
  [data-tema="claro"] .pg-alt2{color:#7d5f1e!important}
  [data-tema="claro"] .gate-box img,[data-tema="claro"] .brandrow img,[data-tema="claro"] header img{filter:brightness(0) opacity(.82)!important}
  [data-tema="claro"] .viz-card{background:#14141a!important;border-color:#2c2c34!important}
  [data-tema="claro"] .viz-card .k{color:#9a958a!important}
  [data-tema="claro"] .suelo-bar{background:rgba(0,0,0,.18)}
  [data-tema="claro"] .urban-hud{border-top-color:rgba(0,0,0,.12)!important;border-bottom-color:rgba(0,0,0,.12)!important}
  [data-tema="claro"] .urban-item b{color:var(--text)}
  [data-tema="claro"] .hud-row{color:#4a453c!important;border-bottom-color:rgba(0,0,0,.12)!important}
  [data-tema="claro"] .lectura{color:#4a4438}
  [data-tema="claro"] .reference-strip{background:#2e7d440f;border-color:#2e7d4440;color:#3f5c42}
  [data-tema="claro"] .reference-strip b{color:#2e6b3a}
  [data-tema="claro"] .partner-guide{background:#b3873f14;color:#6d5426}
  [data-tema="claro"] .partner-guide b{color:#5a431a}
  [data-tema="claro"] .clave-banner{color:#8a6a2a}
  [data-tema="claro"] .notas-log,[data-tema="claro"] .micro-readout,[data-tema="claro"] .formula-detail,[data-tema="claro"] .proforma-card,[data-tema="claro"] .u-visitas{background:rgba(0,0,0,.035)}
  [data-tema="claro"] .land-mode,[data-tema="claro"] .waterfall-step,[data-tema="claro"] .advanced-board,[data-tema="claro"] details.advanced{background:rgba(0,0,0,.03)}
  [data-tema="claro"] .land-mode.active{background:#b3873f1f}
  [data-tema="claro"] .val-display,[data-tema="claro"] .edit-pill{background:rgba(0,0,0,.06);color:var(--text)}
  [data-tema="claro"] input[type=range]::-webkit-slider-runnable-track{background:rgba(0,0,0,.14)}
  [data-tema="claro"] input[type=range]::-webkit-slider-thumb{background:#3a352c}
  [data-tema="claro"] .gate-box input,[data-tema="claro"] .seg-row input,[data-tema="claro"] .fld input,[data-tema="claro"] .fld textarea,[data-tema="claro"] .pg-box input,[data-tema="claro"] .mg-box input,[data-tema="claro"] .fila-alta input,[data-tema="claro"] .fila-alta select{background:rgba(0,0,0,.05);color:var(--text)}
  [data-tema="claro"] .small-btn.secondary{background:rgba(0,0,0,.06)}
  [data-tema="claro"] .caso-item:hover,[data-tema="claro"] .lt-item:hover,[data-tema="claro"] .cstep:hover{background:rgba(0,0,0,.04)}
  [data-tema="claro"] .leaflet-popup-content-wrapper,[data-tema="claro"] .leaflet-popup-tip{background:#fff;color:#1a1814;border-color:rgba(0,0,0,.15)}
  [data-tema="claro"] .flow-table th,[data-tema="claro"] .flow-table td{border-bottom-color:rgba(0,0,0,.08)}
  [data-tema="claro"] .badge.hecho{background:#2e7d4422;color:#2e6b3a}
  [data-tema="claro"] .badge.encurso{background:#9c641022;color:#7d5310}
  [data-tema="claro"] .badge.pendiente{background:#c23a341a;color:#a03530}
  [data-tema="claro"] .badge.porconfirmar{background:#2f5fc01f;color:#2b52a4}
  [data-tema="claro"] .thumb{background:#ece7db}
  #temaBtn{position:fixed;right:14px;bottom:14px;z-index:1300;width:42px;height:42px;border-radius:50%;border:1px solid var(--lineaf);background:var(--card);color:var(--text);font-size:18px;cursor:pointer;box-shadow:0 6px 18px rgba(0,0,0,.35);display:flex;align-items:center;justify-content:center}
  [data-tema="claro"] #temaBtn{box-shadow:0 6px 18px rgba(0,0,0,.18)}
  [data-tema="claro"] .pg-msg{color:#8a6a2a}
  [data-tema="claro"] .pg-alt{color:#5f594e}
  [data-tema="claro"] .pg-box p,[data-tema="claro"] .pp-l,[data-tema="claro"] .panel .sub,[data-tema="claro"] .pie,[data-tema="claro"] .urban-item span{color:#5f594e}
  [data-tema="claro"] .badge.active,[data-tema="claro"] .badge.activo{color:#2e6b3a}
  [data-tema="claro"] .badge.review{color:#2b52a4}
  [data-tema="claro"] .badge.maintenance,[data-tema="claro"] .badge.soon{color:#8a5a10}
  [data-tema="claro"] .badge.revocado{color:#a03530}
  [data-tema="claro"] .gate-agua.g0{color:#a03530;background:#e0605a1a}
  [data-tema="claro"] .gate-agua.g1{color:#8a5a10;background:#d9a45b26}
  [data-tema="claro"] .gate-agua.g2{color:#2e6b3a;background:#8fbf8b26}
  [data-tema="claro"] .echip.on,[data-tema="claro"] .esc-chip.on,[data-tema="claro"] .estr-btn.on{color:#fff}`;
  const st = document.createElement('style'); st.textContent = css; document.head.appendChild(st);

  let guardado = null;
  try { guardado = localStorage.getItem(LST); } catch (e) {}
  const sistema = () => (matchMedia && matchMedia('(prefers-color-scheme: light)').matches) ? 'claro' : 'oscuro';
  let tema = guardado || sistema();
  function aplicar(t) {
    tema = t;
    document.documentElement.dataset.tema = t;
    const b = document.getElementById('temaBtn'); if (b) { b.textContent = t === 'claro' ? '🌙' : '☀️'; b.title = t === 'claro' ? 'Cambiar a modo oscuro' : 'Cambiar a modo claro'; }
    ajustarMapa(t);
  }
  function ajustarMapa(t) {
    try {
      const m = window._pyodMap || window._map; if (!m || !window.L) return;
      m.eachLayer(l => { if (l instanceof L.TileLayer && /basemaps\.cartocdn/.test(l._url || '')) l.setUrl('https://{s}.basemaps.cartocdn.com/' + (t === 'claro' ? 'light_all' : 'dark_all') + '/{z}/{x}/{y}{r}.png'); });
    } catch (e) {}
  }
  function boton() {
    if (document.getElementById('temaBtn')) return;
    const b = document.createElement('button'); b.id = 'temaBtn'; b.type = 'button';
    b.onclick = () => { const nuevo = tema === 'claro' ? 'oscuro' : 'claro'; try { localStorage.setItem(LST, nuevo); } catch (e) {} aplicar(nuevo); };
    document.body.appendChild(b); aplicar(tema);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boton); else boton();
  // si el usuario no ha elegido, seguir los cambios del sistema en vivo
  if (!guardado && window.matchMedia) matchMedia('(prefers-color-scheme: light)').addEventListener?.('change', e => aplicar(e.matches ? 'claro' : 'oscuro'));
  // los mapas se crean async: reintentar el ajuste de tiles unos segundos
  let n = 10; const iv = setInterval(() => { ajustarMapa(tema); if (--n <= 0) clearInterval(iv); }, 800);
})();

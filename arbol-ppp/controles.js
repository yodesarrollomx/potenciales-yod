/* PPP · Revisión de expediente. Solo usa valores del plan indicado y sus respaldos.
   Importes en pesos, razones en fracciones y fechas de calendario AAAA-MM-DD. */
(function (root, factory) {
  'use strict';
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.PPPControles = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';
  const etapas = ['Predio y cabida','Mercado y preventa','Recursos y fiscalidad','Obra y permisos','Entrega y operación','Gobierno y cierre'];
  const opciones = ['Por revisar','En curso','Observado','Validado','No aplica'];
  // El prefijo geográfico limita la referencia jurídica, nunca otorga un permiso.
  // id, etapa, ámbito, área, factor, supuesto, evidencia, prueba, efecto, rol, fuente, liga.
  const catalogo = [
    ["M01",0,"hmo","Municipal","Identidad y dominio del predio","Antes de comprometer tierra o garantías.","Escritura inscrita, folio real, gravámenes, poderes, clave catastral y levantamiento del polígono.","Cruzar titulares, linderos y superficie. Resolver discrepancias antes de adoptar la superficie del plan.","Recalcular superficie útil, valor de aportación, garantía y fecha de cierre.","Jurídico y topografía","Hermosillo · expediente de desarrollo inmobiliario","https://hmodigital.hermosillo.gob.mx/soporte_hermosillo_7e887937/autorizacion_de_desarrollos_inmobiliarios_2f0921ff-8448-452c-aacd-c145a24a41d6"],
    ["M02",0,"hmo","Municipal","Zonificación y restricciones","Al ubicar el predio y al cambiar la propuesta.","Polígono georreferenciado sobre programa vigente, corredores, vialidades y escurrimientos.","Conservar versión, fecha y plano. La consulta cartográfica requiere cotejo con la licencia del inmueble.","Descontar afectaciones. Ajustar huella, accesos, unidades y ventas.","Urbanismo","IMPLAN · PMDUH y cartografía","https://implanhermosillo.gob.mx/programas/"],
    ["M03",0,"hmo","Municipal","Uso de suelo y capacidad autorizada","Para cada uso, predio y etapa.","Licencia vigente con uso, densidad, COS, CUS, altura, alineamiento, número oficial y condiciones.","Comparar densidad, ocupación, intensidad y altura sobre la misma base de cálculo. Confirmar las referencias del modelo con el documento del predio.","Limitar desplante, superficie computable y pisos. Recalcular venta, costo y deuda.","Gestoría urbana","Hermosillo · licencia de uso de suelo","https://hmodigital.hermosillo.gob.mx/soporte_hermosillo_7e887937/licencia_de_uso_de_suelo_b60f120d-a8c6-4516-bf6b-015549032ac4"],
    ["M04",0,"hmo","Municipal","Ruta de urbanización","Si se habilitan vialidades, lotificación o nueva infraestructura de urbanización.","Criterio sobre modalidad, congruencia, anteproyecto y autorizaciones de desarrollo y urbanización, si proceden.","Confirmar con Municipio si el proyecto se tramita como edificación en lote servido o añade urbanización. Separar los requisitos por ruta.","Ajustar áreas de cesión, lotes netos, derechos, garantías, etapas y entrega de redes.","Gestoría y jurídico","Hermosillo · secuencia de urbanización","https://hmodigital.hermosillo.gob.mx/public/procedure_sequences/licencia_de_urbanizacion_272ee444-3656-4898-b99d-586e357cf922"],
    ["M05",1,"son","Municipal","Ventas de lotes por etapas","Si se enajenan lotes antes de concluir la urbanización.","Autorización municipal de venta y fianza aplicable, o entrega de las obras por etapa.","Distinguir venta de lotes y preventa de departamentos. Verificar el permiso y las garantías de cada etapa.","Mover fecha de cobros admisibles y provisionar prima, garantías y liberación de efectivo.","Jurídico y tesorería","Ley de Ordenamiento Territorial de Sonora · arts. 83–86","https://proteccioncivil.sonora.gob.mx/images/LEY-DE-ORDENAMIENTO-TERRITORIAL-Y-DESARROLLO-URBANO-DEL-ESTADO-DE-SONORA-1.pdf#page=43"],
    ["M06",0,"hmo","Técnica","Clasificación de obra y responsables","Por superficie, altura, ocupantes y uso.","Cuadro de áreas computables, aforo, altura, responsables registrados y firmas de diseño.","Clasificar por superficie, uso, ocupación y altura. Verificar las áreas excluidas y la modalidad aplicable.","Sumar honorarios y revisión de arquitectura, estructura e instalaciones al predesarrollo.","Director responsable de obra","Hermosillo · Reglamento de Construcción, art. 6, tabla CER","https://pmt.hermosillo.gob.mx/uploads/REGLAMENTO%20CONSTRUCCION.pdf#page=6"],
    ["M07",0,"hmo","Técnica","Cajones por uso","Al cambiar viviendas, comercio, oficinas o consultorios.","Cuadro por giro, unidades y áreas computables, criterio de visitas, accesibilidad y bicicletas.","Sumar demanda por uso y documentar redondeos, excepciones y accesibilidad. Cotejar la capacidad teórica con los planos.","Recalcular cajones requeridos, uso de planta baja, sótanos, inversión y ventas.","Arquitectura y movilidad","Hermosillo · NTC-PA-2018, tabla VIII y numerales IX–XI","https://pruebastransparencia.hermosillo.gob.mx/uploads/NTC_PA-2018.pdf#page=40"],
    ["M08",0,"hmo","Técnica","Cabida comprobada y accesibilidad","Antes de fijar unidades comercializables y estacionamiento.","Plantas y cortes acotados con columnas, núcleos, rutas accesibles, rampas, transiciones, maniobras y ventilación.","Contrastar cada espacio utilizable con el plano. Si faltan lugares, estudiar rediseño o solución autorizada antes de validar ventas.","Recalcular cajones efectivos, m² por cajón, eficiencia vendible y costo por planta.","Arquitectura y estructura","Hermosillo · NTC-PA-2018, estacionamientos y accesibilidad","https://pruebastransparencia.hermosillo.gob.mx/uploads/NTC_PA-2018.pdf#page=27"],
    ["M09",0,"hmo","Técnica","Geotecnia y contención","Al intervenir el subsuelo, proyectar cimentaciones o cambiar la profundidad de excavación.","Estudio firmado por especialista, datos del subsuelo, criterios de cimentación, excavación, agua y colindancias.","Verificar predio, profundidad y solución de la versión presupuestada. Reabrir revisión si cambia el número de sótanos.","Reestimar cimentación, contenciones, bombeo, seguridad, contingencia y programa de obra.","Geotecnista y responsable estructural","Sonora · NTC-PE-2018 de Hermosillo, arts. 27–29","https://boletinoficial.sonora.gob.mx/boletin/images/boletinesPdf/2018/09/2018CCII19III.pdf#page=42"],
    ["M10",0,"hmo","Servicios","Agua y drenaje habitacional","Con vivienda, según modalidad del organismo operador.","Oficio del operador de agua con capacidades de suministro y descarga, conexión, vigencia, costos y obras a cargo.","Verificar que el oficio cubra las viviendas proyectadas y el alcance actual. Distinguir prefactibilidad y factibilidad.","Ajustar unidades atendibles, reservas, equipamiento, obras de enlace y fecha de entrega.","Instalaciones hidrosanitarias","Agua de Hermosillo · factibilidad habitacional","https://hmodigital.hermosillo.gob.mx/soporte_hermosillo_7e887937/prefactibilidad_de_servicios_4597cb4f-dc0e-407c-a8ec-bab2a431395f"],
    ["M11",0,"hmo","Servicios","Agua para giros comerciales","Si se añaden locales, servicios o actividades especiales.","Análisis de demanda por giro y documento del operador con diámetros, descargas y conexión propuesta.","Comprobar que la factibilidad cubra toda la mezcla y que las capacidades compartidas se cuenten una vez.","Modificar instalaciones, costos de adecuación, derechos y fecha de ocupación por giro.","Ingeniería y gestoría","Agua de Hermosillo · factibilidad comercial","https://hmodigital.hermosillo.gob.mx/soporte_hermosillo_7e887937/factibilidad_de_servicios_comerciales_c671ca3d-9c0e-405d-8695-db6fdccaeb91"],
    ["M12",0,"hmo","Servicios","Potencia y suministro eléctrico","Obra nueva o ampliación de carga.","Demanda por fase, equipos y capacidad de conexión confirmada por el proveedor.","Verificar carga simultánea, punto de entrega, aportaciones y fecha de energización con el proveedor.","Presupuestar acometida, transformación y obra externa. Ajustar puesta en servicio y cobro final.","Ingeniería eléctrica","Hermosillo · factibilidad CFE en desarrollos","https://hmodigital.hermosillo.gob.mx/soporte_hermosillo_7e887937/autorizacion_de_desarrollos_inmobiliarios_2f0921ff-8448-452c-aacd-c145a24a41d6"],
    ["M13",0,"hmo","Movilidad","Accesos y mitigación vial","Al definir o cambiar accesos, usos y afluencia.","Estudio, aforos del crucero, anteproyecto georreferenciado, resolutivo y obligaciones de mitigación.","Confirmar vigencia, fecha y cobertura de los aforos. Cotejar el dictamen con el proyecto actual.","Recalcular accesos, áreas comerciales, obras en vía pública, permisos y mes de arranque.","Especialista en movilidad","Hermosillo · impacto de movilidad e infraestructura verde","https://hmodigital.hermosillo.gob.mx/soporte_hermosillo_7e887937/dictamen_de_estudio_de_impacto_vial_-_persona_moral_7f9e4097-67da-42ed-af7c-721df750370f"],
    ["M14",0,"hmo","Ambiental","Escurrimientos e infraestructura verde","Revisión de vegetación y drenaje. Estudio hidrológico si existe riesgo o cruce de escurrimientos.","Inventario de árboles, plano de intervención, memoria de infraestructura verde y análisis pluvial aplicable.","Cruzar riesgos con zonificación y topografía. Verificar el periodo de retorno exigible para el estudio local.","Revisar cotas de acceso a sótanos, captación, superficie libre, retiro o trasplante y costo de mitigación.","Hidrología y paisaje","Hermosillo · infraestructura verde y pluviales","https://hmodigital.hermosillo.gob.mx/soporte_hermosillo_7e887937/dictamen_de_estudio_de_impacto_vial_-_persona_moral_7f9e4097-67da-42ed-af7c-721df750370f"],
    ["M15",0,"hmo","Ambiental","Competencia ambiental","Obra multifamiliar o con componente comercial y de servicios.","Licencia ambiental integral o resolución de autoridad competente, condicionantes y plazos.","Verificar jurisdicción municipal, estatal o federal, según el sitio y la actividad. Documentar cualquier exención.","Calendarizar estudios, mitigaciones, seguimiento ambiental y liberación de obra.","Responsable ambiental","Hermosillo · Reglamento de Construcción, art. 21, I, h","https://pmt.hermosillo.gob.mx/uploads/REGLAMENTO%20CONSTRUCCION.pdf#page=17"],
    ["M16",3,"son","Ambiental","Residuos de obra","Si la demolición, excavación o construcción genera residuos de manejo especial.","Clasificación, estimación por etapa, registro aplicable, transportista autorizado y comprobantes de destino.","Conciliar volúmenes generados, reutilizados y enviados con los comprobantes. Tratar por separado residuos peligrosos.","Añadir separación, acopio, viajes y disposición al costo directo de cada fase.","Obra y ambiente","Sonora · residuos de manejo especial","https://www.sonora.gob.mx/servicios-y-tramites/589/modalidades?id=589&slug=Permiso+y+Registro+para+Manejo+de+Residuos+de+Manejo+Especial"],
    ["M17",0,"mx","Municipal","Patrimonio y colindancias","Si el inmueble es monumento histórico, colinda con uno o está dentro de una zona protegida.","Cotejo de catálogo y polígono. Permiso patrimonial de la autoridad competente cuando corresponda.","Verificar cada predio antes de demoler o intervenir. Registrar la base documental para excluir el trámite.","Actualizar intervenciones admisibles, costos de conservación y fecha de inicio.","Jurídico y arquitectura","INAH · permiso de obra 02-002","https://normateca.inah.gob.mx/normateca/4414"],
    ["M18",3,"son","Protección civil","Diagnóstico de riesgo y competencia","Al definir capacidad, uso, población y riesgos del conjunto.","Determinación de competencia, diagnóstico estatal autorizado cuando proceda y acciones preventivas.","Determinar competencia, trámites y plazos. Si se exige autorización previa, el acuse de solicitud no libera el inicio.","Agregar estudios, adecuaciones y plazos previos a la licencia.","Especialista en protección civil","Sonora · Ley de Protección Civil, arts. 24, 65 y 71","https://salud.sonora.gob.mx/images/marco-normativo/leyes-locales/ley-de-proteccion-civil-11062018.pdf#page=33"],
    ["M19",3,"hmo","Protección civil","Incendios y usos de salud","En proyectos que requieran evaluación de seguridad o incluyan servicios médicos.","Proyecto de seguridad, aforos, salidas, sistemas contra incendios y dictámenes aplicables.","Verificar el giro real del servicio médico. Revisar por separado estudio preventivo de salud e impacto regional cuando corresponda.","Modificar núcleos, equipos, reserva de agua, superficie útil, costo y fecha de inspección.","Protección civil y arquitectura","Hermosillo · Reglamento de Construcción, arts. 21, 24 y 40","https://pmt.hermosillo.gob.mx/uploads/REGLAMENTO%20CONSTRUCCION.pdf#page=19"],
    ["M20",3,"hmo","Municipal","Licencia y vigencia de obra","Antes del inicio de cada alcance autorizado y sus modificaciones.","Licencia, planos sellados, responsivas, derechos, situación de adeudos, vigencias y autorizaciones vinculadas.","Controlar modalidad y vigencia. Programar la solicitud de prórroga antes del límite exigible para esa modalidad y ubicación.","Condicionar inicio y desembolsos al alcance autorizado. Cargar derechos y demora al flujo.","Gestoría y director responsable de obra","Hermosillo · Reglamento de Construcción, arts. 21 y 26","https://pmt.hermosillo.gob.mx/uploads/REGLAMENTO%20CONSTRUCCION.pdf#page=19"],
    ["M21",3,"hmo","Municipal","Vía pública y reposiciones","Si hay rampas, excavaciones, instalaciones o afectaciones al espacio público.","Permiso aplicable, secciones de banqueta, programa de obra, garantías y acta de restitución.","Acreditar paso peatonal continuo. Distinguir garantía recuperable de gasto y asignar responsable de reposición.","Añadir desvíos, señalamiento, reposiciones y salida y devolución de depósitos a caja.","Residente de obra","Hermosillo · Reglamento de Construcción, arts. 17–20","https://pmt.hermosillo.gob.mx/uploads/REGLAMENTO%20CONSTRUCCION.pdf#page=16"],
    ["M22",4,"son","Condominio","Unidades, indivisos y registro","Si se transmitirán unidades privativas en condominio.","Autorización municipal, memoria con áreas y reglamento, claves y manifestaciones catastrales, escritura e inscripción.","Conciliar identificadores, cajones, áreas comunes y exclusivas. Indivisos al 100%. Bloquear unidades duplicadas o sin expediente.","Ajustar inventario escriturable, cuotas, gasto notarial, individualización y liquidación del crédito.","Notaría y jurídico","Sonora · Ley de Propiedad en Condominio, arts. 4, 7 y 8","https://buengobierno.sonora.gob.mx/servicios-e-informacion/informacion-de-interes/compendio-legislativo-basico-estatal/leyes/8189-ley-de-propiedad-en-condominio-de-inmuebles-para-el-estado-de-sonora-3/file.html#page=12"],
    ["M23",4,"hmo","Municipal","Terminación, uso y ocupación","Tras concluir los trabajos autorizados.","Aviso del responsable, planos finales, inspecciones, certificado de terminación y permiso de ocupación aplicable.","Programar aviso, inspecciones y certificados según los plazos de la autorización aplicable.","Separar fin físico, habilitación, entrega y cobro de saldos. Extender intereses y vigilancia si se retrasa.","Director responsable de obra y entregas","Hermosillo · Reglamento de Construcción, arts. 35 y 35 Bis","https://pmt.hermosillo.gob.mx/uploads/REGLAMENTO%20CONSTRUCCION.pdf#page=22"],
    ["M24",4,"son","Protección civil","Operación y mantenimiento del condominio","Cuando el uso, aforo o riesgo active el programa interno.","Unidad y programa internos, dictamen, seguro, capacitación, simulacros y calendario de revalidación.","Entregar el expediente al administrador y calendarizar capacitación, simulacros y renovaciones que correspondan.","Agregar prima, personal, pruebas y mantenimiento a cuotas y presupuesto operativo.","Administración y protección civil","Sonora · Ley de Protección Civil, arts. 65–67","https://salud.sonora.gob.mx/images/marco-normativo/leyes-locales/ley-de-proteccion-civil-11062018.pdf#page=31"],
    ["F01",2,"mx","Jurídico","Fideicomiso inmobiliario y facultades","Cuando el predio o los cobros se afecten a un fideicomiso.","Instrumento, inscripción registral, facultades, reglas de disposición, garantías y prelación de pagos.","Conciliar por cuenta los saldos restringidos y los liberados. Toda disposición requiere el supuesto y las firmas previstos.","Fecha para disponer de cobros, honorarios fiduciarios y distribución de recursos.","Jurídico y fiduciaria","LGTOC, arts. 381 y 385–388","https://www.diputados.gob.mx/LeyesBiblio/pdf/LGTOC.pdf"],
    ["F02",2,"mx","Fiscal","Transmisión o aportación de tierra","Compra, aportación a sociedad, fideicomiso o cesión de derechos.","Escritura propuesta, facultad de readquirir, beneficiarios, valor y calendario de contraprestaciones.","Separar el momento de enajenación del pago. Validar la figura con fedatario antes de suponer que diferir el pago difiere el impuesto.","Fechas fiscal y financiera de transmisión, efectivo al propietario y tributos por actor.","Fiscalista y notaría","CFF, art. 14, fraccs. I, III, V y VI","https://www.diputados.gob.mx/LeyesBiblio/pdf/CFF.pdf"],
    ["F03",2,"hmo","Fiscal","Predial y traslado de dominio","Tenencia, adquisición o transmisión de inmuebles.","Cuenta catastral, avalúo, base, fecha del acto, adquirente y desglose notarial por unidad.","Identificar acto, fecha, adquirente, base, exenciones y tarifa aplicable. Verificar avisos, plazos y la sustitución de provisiones para evitar duplicidades.","Impuesto por acto, predial mientras se mantenga inventario y desembolso del cierre.","Notaría y tesorería","Ley de Ingresos de Hermosillo 2026, arts. 13–23","https://pmt.hermosillo.gob.mx/uploads/Ley%20de%20Ingresos%20Hermosillo%202026%20con%20Fe%20de%20Erratas.pdf"],
    ["F04",5,"mx","Jurídico","Beneficiario controlador fiscal","Sociedad o fideicomiso sujeto al CFF.","Cadena de participación y control, identificación, documentos de respaldo y fecha de modificaciones.","Volver a revisar ante cambios de voto, control o beneficiarios. Separar este expediente del correspondiente a prevención de lavado.","Fecha de actualización del expediente fiscal y de la revisión societaria.","Secretaría corporativa y fiscalista","CFF, arts. 32-B Ter a 32-B Quinquies","https://www.diputados.gob.mx/LeyesBiblio/pdf/CFF.pdf"],
    ["F05",2,"mx","Jurídico","Capital comprometido frente a capital ofrecido","Antes de difundir una invitación de inversión o estructurar títulos.","Instrumento, destinatarios, medio de difusión, dictamen de aplicabilidad, compromisos firmados y fechas de aportación.","Analizar si existe oferta de valores y su modalidad antes de difundir. Considerar la intención sin firma únicamente en escenarios.","Efectivo comprometido, calendario de llamadas de capital y déficit por cubrir.","Dirección y jurídico financiero","Ley del Mercado de Valores, arts. 7 y 8","https://www.diputados.gob.mx/LeyesBiblio/pdf/LMV.pdf"],
    ["F06",2,"mx","Financiamiento","Crédito autorizado y disponible","Línea simple, revolvente o crédito puente.","Contrato o propuesta identificada como tal, límite, plazo, garantías, comisiones, hitos de disposición y liberación por unidad.","Reconciliar el límite con las restricciones pactadas y avances certificados. Solo reutilizar amortizaciones si el contrato lo permite.","Desembolso mensual posible, interés, garantías pendientes y saldo máximo.","Tesorería y jurídico financiero","LGTOC, arts. 291–298","https://www.diputados.gob.mx/LeyesBiblio/pdf/LGTOC.pdf"],
    ["F07",2,"mx","Fiscal","ISR del vehículo y de los participantes","Especialmente si el fideicomiso realiza actividades empresariales.","Dictamen del régimen fiscal, contrato, cálculos fiduciarios y comprobantes por beneficiario.","Separar resultado fiscal, caja, reembolso de capital y reparto de utilidades. Conciliar las obligaciones de la fiduciaria con las de cada participante.","Pagos provisionales, ISR anual, resultados por beneficiario y efectivo distribuible.","Fiscalista y fiduciaria","LISR, arts. 13 y 14","https://www.diputados.gob.mx/LeyesBiblio/pdf/LISR.pdf"],
    ["F08",2,"mx","Fiscal","Fecha de acumulación del ingreso","Venta por persona moral del Título II, sujeto a reglas especiales.","Contrato, fecha de exigibilidad, comprobante fiscal, cobro o anticipo, entrega y cancelación.","Cuando rija el art. 17, fracción I, evaluar el primer evento aplicable. No tomar automáticamente la escritura como fecha de acumulación.","Ingreso fiscal por periodo, anticipos de ISR y necesidad máxima de caja.","Contabilidad fiscal","LISR, arts. 14, 16 y 17","https://www.diputados.gob.mx/LeyesBiblio/pdf/LISR.pdf"],
    ["F09",2,"mx","Fiscal","Costo fiscal por obra y suelo","Si se estudia optar por costos estimados o deducir el terreno al adquirirlo.","Presupuesto por obra, ingresos estimados, soporte de elección fiscal, escritura y fecha de adquisición.","Validar requisitos y plazos de cada opción. Excluir del factor de costos el suelo ya deducido bajo el art. 191. Conciliar estimaciones contra costos reales.","Factor de costo deducible, ajuste anual y acumulación por terreno pendiente de venta.","Contraloría fiscal","LISR, arts. 30 y 191","https://www.diputados.gob.mx/LeyesBiblio/pdf/LISR.pdf"],
    ["F10",2,"mx","Fiscal","Deducibilidad del financiamiento","Crédito puente, préstamos entre socios o fondeo de distintas fuentes.","Contratos, destino de cada disposición, intereses devengados y relaciones entre partes.","Separar costo financiero de deducción. Verificar destino empresarial, límites y la excepción específica para ciertas construcciones en México.","Interés desembolsado, monto deducible por ejercicio, ISR y rendimiento neto.","Fiscalista y tesorería","LISR, arts. 27 VII y 28 XXVII y XXXII","https://www.diputados.gob.mx/LeyesBiblio/pdf/LISR.pdf"],
    ["F11",2,"mx","Fiscal","IVA por uso y modalidad","Suelo, vivienda, locales, oficinas, renta y hospedaje.","Matriz por unidad con uso comprobado, destino, porción de suelo, construcción y precio con o sin IVA.","Asignar el tratamiento por componente. Separar vivienda exenta de usos comerciales y revisar renta amueblada u hospedaje. No equiparar exención con tasa cero.","Precio final, venta neta, IVA trasladado, cobro y entero mensual.","Fiscalista y comercial","LIVA, arts. 1, 1-B, 9, 20 y 5-D","https://www.diputados.gob.mx/LeyesBiblio/pdf/LIVA.pdf"],
    ["F12",2,"mx","Fiscal","IVA recuperable y costo no acreditable","Compras directas y gastos comunes de proyectos con usos mixtos.","CFDI, pago efectivo, destino de partidas, proporción justificada, inversiones y etapa preoperativa.","Distribuir por destino exclusivo o común. Comprobar ajustes de inversiones y etapa preoperativa. Evitar contar una devolución como ingreso disponible antes del cobro.","IVA acreditable, costo incorporado, saldo a favor y necesidad de capital mensual.","Contabilidad fiscal y costos","LIVA, arts. 5, 5-A a 5-D y 6","https://www.diputados.gob.mx/LeyesBiblio/pdf/LIVA.pdf"],
    ["F13",5,"mx","Fiscal","Conciliación de facturas y cobros","Pagos diferidos o en parcialidades que requieran complemento.","Folio de factura, complemento, depósito, unidad, parcialidad, saldo previo y saldo insoluto.","Ligar cada abono al comprobante correcto. Impedir que el importe facturado y su cobro se sumen como dos ingresos. Revisar aparte anticipos y cancelaciones.","Calendario cobrado, cartera vencida y cierre fiscal de cada unidad.","Cuentas por cobrar y contabilidad","SAT, complemento de recepción de pagos","https://wwwmat.sat.gob.mx/consultas/92764/comprobante-de-recepcion-de-pagos"],
    ["F14",4,"son","Operación","Hospedaje y estancias temporales","Si se explotan unidades turísticas directamente o mediante plataformas.","Contrato de operación, reservas, noches, tarifa, comisiones, cancelaciones y retenciones.","Verificar modalidad, responsable del entero, base y tasa vigentes. Conciliar impuestos retenidos por plataforma con lo que corresponda al operador.","Ocupación, ingreso neto, impuesto estatal de hospedaje y caja del operador.","Operación y fiscalista","Ley de Hacienda de Sonora, arts. 5 y siguientes. Verificar ejercicio","https://nuevohacienda.sonora.gob.mx/images/documentos/Contribuyentes/MarcoNormativo/LEY%20DE%20HACIENDA%20DEL%20ESTADO.pdf"],
    ["F15",3,"mx","Contratistas","Alcance de obra y registro de servicios especializados","Antes de contratar servicios u obras con personal de un tercero.","Objeto social y actividad preponderante del beneficiario, alcance, contrato, trabajadores aproximados y registro REPSE si corresponde.","Determinar si existe subcontratación regulada. Verificar especialidad permitida, registro vigente y documentos de cumplimiento antes de dar por conciliada la estimación.","Inicio del contrato, riesgo laboral, deducciones y pago a proveedor.","Compras y jurídico laboral","LFT, arts. 12–15. Revisar también LIVA, art. 5 II","https://www.diputados.gob.mx/LeyesBiblio/pdf/LFT.pdf"],
    ["F16",3,"mx","Contratistas","Registro de obra e incidencias ante el IMSS","Patrones y demás sujetos obligados por cada obra o fase.","Contrato, responsable patronal, inicio real, acuse SIROC, incidencias y aviso de terminación.","Programar registro dentro de los cinco días hábiles siguientes al inicio y aviso de terminación dentro de los cinco días hábiles posteriores al fin. Conciliar con bitácora.","Fechas de alta, suspensión, reanudación y cierre del contratista.","Obra y seguridad social","IMSS, Reglamento de trabajadores de la construcción, art. 12","https://imss.gob.mx/sites/all/statics/pdf/reglamentos/4044_RSSOTCOTD.pdf"],
    ["F17",3,"son","Fiscal","Impuesto sobre remuneraciones","Personal subordinado con remuneraciones sujetas en el estado.","Padrón estatal, nómina, conceptos en dinero o especie, exclusiones justificadas, declaraciones y pagos.","Confirmar base, tasa, eventuales obligaciones de retención y vencimientos del ejercicio. Separar nómina propia de mano de obra ya incluida en contratos.","Costo laboral mensual, indirectos, impuesto estatal y previsión de tesorería.","Nómina y fiscalista","Hacienda de Sonora, impuesto sobre remuneración al trabajo personal","https://hacienda.sonora.gob.mx/contribuyentes/impuesto-sobre-remuneracion-al-trabajo-personal-isrtp"],
    ["F18",1,"son","Comercial","Licencia del intermediario inmobiliario","Cuando se contrata intermediación inmobiliaria.","Persona que efectúa la intermediación, número de licencia, vigencia, consulta del registro y convenio de comisión.","Comprobar vigencia individual antes de asignar intermediación y revalidar al cierre. Controlar una sola comisión por concepto y operación.","Asignación de prospectos, comisión por operación y fecha de renovación.","Dirección comercial","Ley de Servicios Inmobiliarios de Sonora, arts. 10–13","https://economiayturismo.sonora.gob.mx/media/attachments/2024/07/29/ley_servicios_inmobiliarios_sonora.pdf"],
    ["F19",1,"mx","Protección al comprador","Publicidad y preventa de vivienda","Oferta habitacional a consumidores dentro del ámbito de la NOM-247.","Proyecto autorizado, facultades para vender, información comercial, gravámenes y contrato de adhesión con registro aplicable ante Profeco.","Cotejar precio, áreas, equipamiento y fechas entre publicidad, inventario, contrato y permisos. Distinguir reserva, contrato válido y preventa aceptada por el banco.","Fecha de lanzamiento, unidades comercializables, precio y ventas elegibles para el banco.","Comercial y jurídico","NOM-247-SE-2021, numerales 4.6, 5, 6 y 6.3. LFPC, arts. 73 a 73 Ter","https://sidof.segob.gob.mx/notas/docFuente/5646251"],
    ["F20",1,"mx","Protección al comprador","Anticipos, cambios y devoluciones","Antes de recibir dinero de un comprador de vivienda o cambiar el proyecto contratado.","Comprobante, condiciones comunicadas, devolución pactada, notificación y decisión escrita ante modificaciones.","Aplicar el anticipo una sola vez al precio. Si se cancela, revertir la preventa y registrar la devolución y posibles penalizaciones en su mes.","Caja utilizable, saldo por cobrar, reserva de reembolso y reposición de inventario.","Cobranza y jurídico","NOM-247-SE-2021, numeral 4.4","https://sidof.segob.gob.mx/notas/docFuente/5646251"],
    ["F21",4,"mx","Protección al comprador","Entrega real y garantía de vivienda","Unidades habitacionales cubiertas por la norma.","Acta de entrega real, póliza, reporte de defecto, reparación y recepción por el cliente.","Validar mínimos desde entrega real de cinco años en estructura, tres en impermeabilización y uno en los demás elementos. Recalcular plazos por reparaciones.","Reserva de posventa, fechas de garantía y costo de correcciones por unidad.","Posventa y obra","NOM-247-SE-2021, numeral 7. LFPC, arts. 73 Quáter y Quíntus","https://sidof.segob.gob.mx/notas/docFuente/5646251"],
    ["F22",2,"mx","Prevención de lavado","Recursos del desarrollo y avisos por operación","Si el actor realiza las actividades del art. 17 V o V Bis, incluidas recepciones de fondos para desarrollar con destino a venta o renta.","Registro del sujeto, identidad, beneficiario controlador, origen y destino, contraparte, UMA aplicable y acuses.","Separar ambas actividades. Revisar aviso desde 8,025 UMA diarias por acto y acumulación en seis meses. Calendarizar el día 17 del mes siguiente y las alertas especiales según reglas vigentes.","Fecha del acto, vencimiento del aviso y recursos sujetos a revisión.","Responsable de cumplimiento","LFPIORPI, arts. 17 V y V Bis, 18 y 23","https://www.diputados.gob.mx/LeyesBiblio/pdf/LFPIORPI.pdf"],
    ["F23",2,"mx","Prevención de lavado","Medio de pago y trazabilidad","Constitución o transmisión de derechos reales inmobiliarios.","Valor de la operación, fecha, UMA, instrumento de pago y soporte por parcialidad.","Revisar la restricción del art. 32 I desde 8,025 UMA diarias y rechazar medios prohibidos. Distinguir esta prueba de la presentación de avisos y del tamaño de cada abono.","Cobranza validada, saldo pendiente y fecha en que procede el cierre.","Tesorería y cumplimiento","LFPIORPI, arts. 32 I y 33","https://www.diputados.gob.mx/LeyesBiblio/pdf/LFPIORPI.pdf"],
    ["F24",5,"mx","Administración","Privacidad en expediente y visor","Al recabar, consultar o transferir datos de prospectos, compradores, socios y personal.","Aviso vigente, finalidad, base jurídica, consentimiento cuando proceda, permisos de acceso y fechas de conservación.","Separar expedientes privados de cifras agregadas. Verificar consentimiento expreso para datos financieros o patrimoniales salvo excepción legal. Limitar copias y accesos por función.","Fecha de habilitación para uso comercial, vencimientos de conservación y circulación del reporte.","Responsable de privacidad y sistemas","LFPDPPP, arts. 7–20","https://www.diputados.gob.mx/LeyesBiblio/pdf/LFPDPPP.pdf"],
    ["G01",5,"interno","Administración interna","Identidad del proyecto y versión","Desde la evaluación del predio","Clave de proyecto, versión, fecha de corte y registro de cambios","Rechazar un movimiento sin proyecto o de otra versión. El saldo ajeno debe quedar intacto.","Cada importe se atribuye a un solo proyecto, versión y periodo.","Control de proyectos","Control interno propuesto",""],
    ["G02",5,"interno","Administración interna","Plan, escenario, aprobado y real","Al simular o autorizar cambios","Plan original, supuestos de la simulación, autorización y movimientos reales","Cambiar un supuesto en la simulación y comprobar que las otras tres series conservan sus importes.","Medir por partida escenario menos plan, aprobado menos plan y real menos aprobado al mismo corte.","Dirección de proyecto","Control interno propuesto",""],
    ["G03",0,"interno","Administración interna","Precio y forma de pago del predio","Compra o aportación de tierra","Superficie validada, precio pactado y calendario de pagos o aportación","Simular una aportación sin pago inicial. El valor del predio debe conservarse sin salida de caja inicial.","Distinguir valor de la tierra, efectivo pagado y saldo pendiente por mes.","Adquisiciones","T-01, T-04",""],
    ["G04",2,"interno","Administración interna","Anticipos y gastos de adquisición","Reserva del predio y cierre","Recibos, condición de devolución y desglose de gastos de cierre","Aplicar dos veces el mismo anticipo y exigir que se descuente una sola vez.","Pago al cierre = precio pactado menos anticipos acreditables y otros abonos más gastos del cierre.","Adquisiciones","T-04, C-11, C-15",""],
    ["G05",5,"interno","Administración interna","Autorización de compromisos","Al contratar o ampliar un pedido","Solicitud, partida, monto, nivel de autorización y orden vigente","Retener una ampliación que exceda el disponible o carezca de autorización independiente.","Disponible = presupuesto aprobado menos costo devengado y compromisos pendientes de devengar.","Administración de contratos","Control interno propuesto",""],
    ["G06",5,"interno","Administración interna","Conciliación mensual de tesorería","Cada cierre de mes","Estado de cuenta, comprobantes y auxiliares de ingresos y egresos","Introducir un pago duplicado y una transferencia pendiente. Exigir aclaración separada antes del cierre.","Diferencia = saldo bancario conciliado menos saldo en libros. Meta de cierre de $0.","Contraloría","Control interno propuesto",""],
    ["G07",1,"interno","Mercado y ventas","Precio neto por producto","Antes de adquirir y al revisar la oferta","Comparables fechados, superficie vendible, lista y descuentos vigentes","Excluir precios sin unidad de medida y duplicados del mismo inmueble. Mostrar el efecto sobre el promedio.","Ventas netas por tipo = unidades por m² por unidad por precio neto por m².","Inteligencia de mercado","P1-05, P1-06, PT-06, PT-07",""],
    ["G08",1,"interno","Mercado y ventas","Inventario y mezcla de productos","Al ajustar superficies o liberar unidades","Cuadro de áreas y padrón de unidades con estado comercial","Rechazar dos contratos vigentes para la misma unidad y detectar m² vendidos por encima de la capacidad.","Conciliar unidades disponibles, apartadas, firmadas y entregadas contra inventario total, sin solaparlas.","Coordinación comercial","PT-01, E-17, PG-01",""],
    ["G09",1,"interno","Mercado y ventas","Ritmo neto de ventas","Durante comercialización","Firmas y cancelaciones por mes y tipo de unidad","Con absorción cero o negativa, marcar el plazo como indeterminado y conservar el inventario pendiente.","Absorción neta mensual = firmas nuevas menos cancelaciones. Recalcular el mes probable de agotamiento.","Dirección comercial","P1-08, K-04",""],
    ["G10",1,"interno","Mercado y ventas","Preventa mínima y fecha de arranque","Antes de iniciar obra o disponer crédito","Contratos vigentes, total de unidades y umbrales aprobados","Calcular el mínimo en unidades enteras para las ventas elegibles. Excluir apartados y revisar el arranque si no alcanza el mínimo convenido.","Unidades requeridas = redondeo hacia arriba del umbral por inventario. Comparar contra firmas antes del arranque.","Dirección comercial","K-13, D-11, K-05, PT-01",""],
    ["G11",1,"interno","Mercado y ventas","Cobranza de cada preventa","Desde la firma hasta la liquidación","Calendario individual de enganche, parcialidades y saldo contra recibos","Rechazar porcentajes que excedan el precio. Una firma sin pago debe sumar $0 a la caja.","Separar importe firmado, cobro vencido, cobro futuro y efectivo recibido. Sumar enganche, obra y entrega al 100%.","Crédito y cobranza","K-08, K-09, K-10",""],
    ["G12",1,"interno","Mercado y ventas","Cancelaciones y cobranza vencida","Ante cambios de contrato o retrasos","Fechas de vencimiento, devoluciones, cancelaciones y convenios de pago","Cancelar una venta con enganche. Liberar la unidad una sola vez y separar el reembolso pendiente del pagado.","Medir cartera vencida por antigüedad, reembolsos por mes y caída de preventa neta.","Crédito y cobranza","Control interno propuesto",""],
    ["G13",3,"interno","Presupuesto","Costo base de construcción","Al evaluar el diseño y cotizar","Presupuesto por partidas, superficies, costos unitarios y fecha de precios","Cuando se use un presupuesto integral, impedir que se agreguen otra vez los costos calculados por m².","Costo directo = suma de cantidades por precios unitarios más conceptos adicionales no incluidos.","Costos y presupuestos","C-01, C-04, C-07, L-03, L-06",""],
    ["G14",3,"interno","Presupuesto","Estacionamiento y obra exterior","Al comparar alternativas de diseño","Cuadro de cajones por ubicación, m² por cajón y precios de cada solución","Si faltan ubicación o precios, marcar costo pendiente. No asignar un costo de cero ni duplicar plazas.","Comparar costo de cajones en superficie y sótano más obras exteriores contra el presupuesto aprobado.","Coordinación de diseño","E-09, E-12, E-16, C-04, C-07",""],
    ["G15",3,"interno","Presupuesto","Indirectos y predesarrollo","Desde estudios iniciales hasta entrega","Honorarios, administración de obra y calendario de desembolsos","Rechazar una distribución mensual que exceda el total o contabilice dos veces los honorarios previos.","Indirectos totales = base de obra por tasa. Separar el importe previo al arranque y el remanente durante obra.","Costos y presupuestos","C-08, C-12, C-19, K-01",""],
    ["G16",3,"interno","Presupuesto","Contingencia y cambios de alcance","Al solicitar partidas extraordinarias","Reserva aprobada, órdenes de cambio y registro de aplicaciones","Simular una orden sin aprobar. Mostrar su posible impacto sin consumir la reserva ni cambiar el aprobado.","Reserva disponible = importe inicial más ampliaciones autorizadas menos aplicaciones aprobadas.","Control de costos","C-09, C-13",""],
    ["G17",3,"interno","Presupuesto","Comisiones comerciales","En cada pago asociado a una venta","Esquema de comisión, base pactada y comprobante del pago del cliente","Aplicar tasas sobre firmas y sobre cobros de una misma operación para detectar el doble cargo.","Calcular comisión devengada y pagada por venta. Conciliar el total presupuestado con la base de cálculo.","Administración comercial","C-10, C-14",""],
    ["G18",3,"interno","Presupuesto","Costo estimado al terminar","En cada cierre y ante cambios de precios","Costos devengados, compromisos pendientes y estimación del trabajo sin contratar","Excluir pagos de partidas ya devengadas del costo pendiente. Alertar si quedan trabajos sin estimación.","Pronóstico final = devengado más compromisos por devengar más obra pendiente no contratada. Medir desvío contra aprobado.","Control de costos","C-16, C-17",""],
    ["G19",3,"interno","Obra y posventa","Programa físico y financiero","Al iniciar obra y reprogramar","Programa aprobado, avance por partida y fechas reales","Simular dos meses de retraso y recalcular cobros ligados a entrega y necesidad máxima de fondos.","Medir atraso en meses, avance físico ponderado y desviación de desembolsos contra la curva aprobada.","Planeación de obra","K-05, K-06, K-07, K-16",""],
    ["G20",3,"interno","Obra y posventa","Estimaciones y pagos de contratistas","En cada corte de obra","Generadores, avance validado, anticipos, retenciones y estimaciones anteriores","Rechazar una estimación repetida o que eleve la cantidad acumulada sobre la contratada sin autorización.","Neto a pagar = obra aceptada del periodo menos amortización de anticipos y retenciones más liberaciones.","Supervisión de obra","Control interno propuesto",""],
    ["G21",3,"interno","Obra y posventa","Compras, entregas y consumos","Al recibir o cargar materiales a obra","Pedido, recepción física, factura y salida de almacén","Detectar una factura que supere lo recibido y una entrega registrada dos veces antes de pagar.","Medir diferencias de cantidad y precio entre pedido, recepción y factura por partida.","Compras y almacén","Control interno propuesto",""],
    ["G22",4,"interno","Obra y posventa","Entrega y cobro final","Al terminar una etapa o unidad","Acta de entrega, pendientes y calendario de pagos del comprador","Diferir una entrega y confirmar que el saldo aún no recibido siga en cuentas por cobrar.","Medir unidades entregadas y saldo pendiente por mes. Desplazar el cobro si cambia el hito pactado.","Coordinación de entregas","K-07, K-10, K-11, K-15",""],
    ["G23",4,"interno","Obra y posventa","Garantías y cierre de posventa","Desde la entrega hasta resolver incidencias","Registro por unidad, costo de reparación, responsable y aceptación de cierre","Reabrir un defecto repetido sin crear un segundo costo. Impedir el cierre sin constancia de solución.","Cuantificar costo por unidad, reclamaciones abiertas, días de resolución y provisión pendiente.","Posventa","Control interno propuesto",""],
    ["G24",2,"interno","Inversionistas","Aportaciones comprometidas y recibidas","En cada solicitud de capital","Acuerdo de aportación, calendario por socio y comprobantes de depósito","Una promesa de capital sin depósito debe aumentar el saldo pendiente y aportar $0 a caja.","Saldo por aportar = compromiso vigente menos depósitos acreditados. Separar tierra y efectivo.","Relación con inversionistas","D-15, D-19",""],
    ["G25",2,"interno","Inversionistas","Rendimiento y devolución de capital","Al devengar rendimientos o devolver principal","Saldo por socio, tasa acordada, base temporal y fechas de devolución","Comprobar que una aportación tardía no devengue antes de su recepción ni después de ser devuelta.","Separar principal, rendimiento devengado, rendimiento pagado y saldo exigible por inversionista.","Administración de inversiones","D-01, D-17, D-19",""],
    ["G26",2,"interno","Inversionistas","Liquidación del aportante de tierra","Al pactar o liquidar la contraprestación","Esquema elegido, base de cálculo, anticipos y pagos reconocidos","Probar una aportación a cambio de participación sin pago adicional. Excluir una segunda compra de la tierra.","Calcular pago pendiente de tierra y participación en utilidad según el acuerdo aprobado.","Dirección de proyecto","S-02, S-03, T-04",""],
    ["G27",5,"interno","Inversionistas","Distribución de excedentes","Antes de repartir utilidades","Orden de pagos aprobado, saldos pendientes, reservas y participación por beneficiario","Si existen obligaciones prioritarias sin cubrir, retener el excedente afectado. Rechazar reparto superior a caja libre.","Conciliar efectivo distribuible con pagos a socios y saldo retenido. Medir diferencia por beneficiario.","Comité de inversión","S-03, S-04, S-05, S-06",""],
    ["G28",5,"interno","Inversionistas","Resultado por inversionista","Cada trimestre y al cierre","Flujos fechados de aportaciones, devoluciones y distribuciones por socio","Sin aportaciones o sin flujos de ambos signos, indicar si el múltiplo o la tasa de retorno no son calculables.","Comparar retorno real y autorizado con las mismas fechas. Medir múltiplo de efectivo recibido sobre aportado.","Relación con inversionistas","Control interno propuesto",""],
    ["G29",2,"interno","Financiamiento","Necesidad máxima de fondos","En cada escenario y corte mensual","Cobros y egresos mensuales, saldo inicial y política de caja mínima","Mover una cobranza un mes y comprobar que el pico se recalcule. Marcar datos faltantes sin convertirlos en cero.","Antes del fondeo, hallar el mayor faltante acumulado tras reservar caja mínima y señalar el mes crítico.","Planeación financiera","R-11, D-16, D-20",""],
    ["G30",2,"interno","Financiamiento","Disposición por avance y aforo","Al negociar y solicitar disposiciones","Oferta bancaria, topes, calendario de avance y disposiciones acumuladas","Probar crédito desactivado y avance cero. Una línea estimada sin autorización no debe convertirse en efectivo.","Separar tope teórico, crédito autorizado, disponibilidad por avance y saldo utilizado.","Tesorería","D-06, D-07, D-08, D-09, D-10",""],
    ["G31",2,"interno","Financiamiento","Mezcla de capital, banco y respaldo","Durante predesarrollo, construcción y entrega","Calendario de aportaciones, disposiciones, amortizaciones y faltantes","Forzar picos de banco y capital en meses distintos y verificar que el total no sume máximos aislados.","Mostrar las tres fuentes en el mismo mes de máxima necesidad conjunta. Separar respaldo requerido y confirmado.","Planeación financiera","D-18, D-19, D-20",""],
    ["G32",2,"interno","Financiamiento","Intereses y comisiones financieras","Al disponer crédito o modificar tasas","Tasa base, sobretasa, comisión pactada y estados de deuda","Probar un mes con saldo inicial cero y dos disposiciones. Evitar interés sin saldo y apertura duplicada.","Separar intereses sobre saldo, comisión de apertura y costo del capital. Cuantificar el efecto de subir un punto de tasa.","Tesorería","D-02, D-03, D-04, D-05, D-21",""],
    ["G33",2,"interno","Financiamiento","Escenarios de liquidez","Antes de invertir y al actualizar previsiones","Supuestos por escenario y resultados mensuales comparables","Ejecutar cada supuesto por separado y en conjunto. Restaurar el escenario base y exigir las mismas cifras iniciales.","Cuantificar el efecto de variar absorción, precios, costos, calendario y fuentes sobre el pico de fondeo y caja final.","Planeación financiera","Control interno propuesto",""],
    ["G34",5,"interno","Financiamiento","Cierre de caja y deuda","Al cancelar financiamiento y terminar el proyecto","Saldos bancarios, pagos pendientes, cartera, reservas y comprobantes de liquidación","Acortar el calendario dejando deuda o ventas por cobrar. Impedir que se informe una liquidación completa.","Conciliar caja inicial más entradas menos salidas con caja final. Mostrar deuda remanente y cobros posteriores al horizonte.","Contraloría","D-18, D-22",""],
  ];
  const grupos = {
    suelo: 'T-01 T-04 T-05',
    norma: 'N-02 N-03 N-04 E-01 E-02 E-07 E-08',
    espacio: 'T-01 E-05 E-15 E-17 E-18 L-01 L-02 L-04 L-05 L-07 PG-04 PG-06 PG-07 PG-08',
    mezcla: 'PG-01 PG-03 P1-01 P2-01 P3-01 P4-01 PT-01 PT-02 PT-03 PT-04 PT-05 P1-02 P2-02 P3-02 P4-02 P1-03 P2-03 P3-03 P4-03',
    cupo: 'P1-04 P2-04 P3-04 P4-04 P1-05 P2-05 P3-05 P4-05 P1-09 P2-09 P3-09 P4-09 PG-10 PG-11 P2-14 P3-14',
    parqueo: 'N-05 N-06 N-07 N-08 E-09 E-12 E-13 E-14 E-16 RNC-16 RNC-17 RNC-18 RNC-25 RNC-20 RNC-21 RNC-22 RNC-23 RNC-24',
    precio: 'P1-06 P2-06 P3-06 P4-06 P1-12 P2-12 P3-12 P4-12 PT-06 PT-07 RN-01 RN-02 RN-03 RN-04',
    ritmo: 'P1-08 P2-08 P3-08 P4-08 PT-10 K-02 K-04 K-05 K-12',
    cobros: 'PT-07 K-08 K-09 K-10 K-11 K-14 K-15 FN-03 FN-06 FN-07 FN-08 FN-15 FN-16 RPF-01 RPF-22 RPF-23',
    firmas: 'PT-01 K-02 K-05 K-13 D-11 RU-07 RU-08 RV-07 RV-08 FN-01 FN-02',
    obra: 'L-03 L-06 C-01 C-04 C-05 C-07 PG-05 RPF-18',
    plazo: 'K-01 K-05 K-06 K-07 K-12 K-16',
    costo: 'C-07 C-12 C-13 C-14 C-15 C-16 C-17 D-21 RPF-02 RPF-03',
    banco: 'D-06 D-07 D-08 D-09 D-10 D-18 RPF-04 RPF-05',
    interes: 'D-02 D-03 D-04 D-05 D-21 FN-11 RPF-06 RPF-07 RPF-08 RPF-24 RPF-25',
    capital: 'D-01 D-15 D-17 D-19 FN-12 FN-17 RPF-30',
    fondeo: 'D-16 D-18 D-19 D-20 D-21 RV-06 RU-06 FN-09 FN-10 FN-18',
    trato: 'T-04 S-02 S-03 S-04 S-05 S-06 RPF-10 RPF-11 RPF-14 RPF-28 RPF-29 RPF-31',
    reparto: 'D-22 R-19 R-21 R-22 R-24 R-25 RPF-09 RPF-13',
    // Los nombres con @ son capturas conciliables, nunca entradas implícitas al motor.
    contratos: '@firmas @valorFirmado @cobrado @libre',
    inversor: '@capitalFirmado @capitalDepositado',
    linea: '@lineaAprobada @disponiblePico',
  };
  const reglas = {
    M01:'suelo S-02', M02:'norma espacio mezcla', M03:'norma espacio mezcla cupo',
    M04:'espacio L-03 C-04 plazo', M05:'espacio PT-01 K-02 K-05 K-07 K-08 contratos',
    M06:'espacio mezcla E-01 plazo', M07:'mezcla cupo parqueo', M08:'parqueo espacio E-01 E-02 E-03',
    M09:'T-01 E-01 E-02 E-05 E-16 L-05 C-04 C-09', M10:'T-01 mezcla L-05 K-07',
    M11:'T-01 mezcla cupo K-07', M12:'espacio mezcla K-05 K-07', M13:'T-01 mezcla parqueo E-02 C-04',
    M14:'T-01 E-02 E-16 L-01 L-02 C-04', M15:'espacio mezcla E-01 E-02 C-04',
    M16:'espacio E-16 C-04 plazo', M17:'T-01 E-01 E-02 E-05 E-16 C-04',
    M18:'mezcla E-01 E-05 E-16 L-05', M19:'mezcla cupo E-01 E-05 E-16',
    M20:'norma espacio mezcla plazo C-04', M21:'E-02 E-16 C-04 plazo',
    M22:'espacio mezcla cupo parqueo K-15', M23:'espacio mezcla K-07 K-11 K-15',
    M24:'espacio mezcla K-07 E-16 RN-01',
    F01:'suelo trato cobros banco contratos', F02:'suelo trato C-11 C-15',
    F03:'suelo S-02 C-11 C-15 K-12 RPF-14', F04:'S-03 S-04 S-05 RPF-28 RPF-29 RPF-31',
    F05:'capital trato inversor', F06:'banco interes firmas linea', F07:'trato reparto costo PT-07 RN-03',
    F08:'mezcla ritmo cobros contratos', F09:'suelo costo PT-07 K-12', F10:'interes banco capital',
    F11:'mezcla cupo precio E-18', F12:'mezcla espacio costo', F13:'cobros contratos K-12',
    F14:'mezcla RN-01 RN-02 RN-03 RN-04', F15:'obra plazo C-08', F16:'obra plazo',
    F17:'plazo C-07 C-08 C-12', F18:'C-10 C-14 K-02 K-04 PT-07',
    F19:'mezcla espacio cupo precio plazo firmas', F20:'mezcla cobros plazo contratos',
    F21:'mezcla cupo K-07 K-12 K-15', F22:'mezcla PT-07 capital inversor contratos',
    F23:'suelo PT-07 contratos', F24:'mezcla K-02 K-12 S-02 S-03',
    G01:'T-01 PG-01', G02:'costo precio mezcla ritmo fondeo reparto', G03:'suelo trato',
    G04:'suelo C-11 C-15 S-02', G05:'obra costo plazo', G06:'cobros fondeo costo contratos linea inversor',
    G07:'mezcla precio cupo', G08:'mezcla espacio cupo @firmas', G09:'mezcla ritmo @firmas',
    G10:'firmas mezcla ritmo @firmas', G11:'cobros contratos firmas', G12:'ritmo cobros contratos',
    G13:'espacio obra', G14:'parqueo obra espacio', G15:'C-07 C-08 C-12 C-19 K-01 K-05',
    G16:'C-09 C-13 C-07 C-16 plazo', G17:'C-10 C-14 PT-07 ritmo @valorFirmado',
    G18:'costo obra R-03 R-05 RU-05 PT-07 FN-13', G19:'plazo K-13 K-15 firmas obra',
    G20:'plazo obra C-09 C-13', G21:'espacio plazo obra', G22:'mezcla K-07 K-12 cobros contratos',
    G23:'mezcla K-07 K-12 C-09 C-13', G24:'capital inversor D-20', G25:'capital inversor D-21 R-25 K-12',
    G26:'suelo trato R-22 R-23', G27:'trato reparto capital inversor fondeo @libre',
    G28:'capital inversor reparto R-09 RN-05', G29:'fondeo cobros ritmo R-11 costo plazo contratos',
    G30:'banco linea firmas RV-09 RU-09 K-05 K-07 K-16', G31:'banco linea capital inversor fondeo',
    G32:'interes banco capital fondeo K-06', G33:'costo mezcla precio ritmo cobros fondeo plazo RV-11',
    G34:'cobros fondeo D-22 K-12 reparto contratos linea inversor',
  };
  const matriz = catalogo.map(([id, fase, ambito, area, factor, aplica, evidencia, control, efecto, responsable, fuente, url]) => {
    const campos = Array.from(new Set(('DS-01 ' + reglas[id]).split(' ').flatMap(g => (grupos[g] || g).split(' '))));
    const nodos = campos.filter(s => !s.startsWith('@'));
    const capturas = campos.filter(s => s.startsWith('@')).map(s => s.slice(1));
    return {id, etapa:etapas[fase], fase, ambito, area, factor, aplica, evidencia, control, efecto, responsable, fuente, url, nodos, capturas};
  }).sort((a,b) => a.fase - b.fase);

  const txt = s => typeof s === 'string' ? s.trim() : typeof s === 'number' && Number.isFinite(s) ? String(s) : '';
  const normal = s => txt(s).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  const num = Number.isFinite;
  const entero = n => Number.isInteger(n) && n >= 0;
  const pct = n => String(+(n*100).toFixed(2)) + '%';
  const red = n => String(+n.toFixed(3));
  const mxn = n => '$' + n.toLocaleString('es-MX', {minimumFractionDigits:2,maximumFractionDigits:2}) + ' MXN';
  function ambitos(ctx) {
    const pais=normal(ctx.pais), entidad=normal(ctx.estado), ciudad=normal(ctx.municipio);
    const son = ['sonora','son','mx-son'].includes(entidad);
    const mx = ['mx','mexico','mex','estados unidos mexicanos'].includes(pais) || (!pais && son);
    return {interno:true,mx,son:mx && son,hmo:mx && son && ciudad === 'hermosillo'};
  }
  function jurisdiccion(f, amb, ctx) {
    const x = {...f, nodos:f.nodos.slice(), capturas:f.capturas.slice()};
    const ejercicio = txt(ctx.ejercicio) || txt(ctx.hoy).slice(0,4);
    if (amb[x.ambito] && (f.id !== 'F03' || ejercicio === '2026')) return x;
    x.url = '';
    x.fuente = f.ambito === 'hmo' ? 'Cotejar con el municipio y ejercicio del proyecto' :
      f.ambito === 'son' ? 'Cotejar con la autoridad estatal aplicable' : 'Confirmar jurisdicción y legislación aplicable';
    if (f.ambito === 'mx') {
      // No trasladar artículos, plazos ni cuantías de un país a otro.
      const pruebas = {
        F04:'Identificar a las personas que ejercen control y verificar las actualizaciones del registro.',
        F08:'Determinar la fecha fiscal de cada ingreso a partir de los contratos, cobros y entregas.',
        F09:'Comprobar opciones de deducción, plazos y costo del terreno sin duplicarlo.',
        F10:'Separar el costo pagado de los intereses deducibles según las reglas del vehículo.',
        F11:'Asignar el tratamiento indirecto por uso y operación. Comprobar exenciones, tasas y retenciones.',
        F16:'Verificar altas, cambios, suspensiones, terminación y plazos ante el organismo competente.',
        F21:'Verificar plazos de garantía por elemento desde la entrega y efecto de las reparaciones.',
        F22:'Revisar origen, acumulación, umbrales, actividades y calendario de avisos según jurisdicción.',
        F23:'Verificar medios de pago permitidos, umbrales y avisos por operación.'
      };
      if (pruebas[f.id]) x.control = pruebas[f.id];
      const supuestos = {F04:'Cuando se exija identificar a los beneficiarios del vehículo.',F08:'Al reconocer ingresos por enajenación.',F19:'Oferta de vivienda a consumidores.',F22:'Cuando se reciban recursos para venta, renta o desarrollo inmobiliario.'};
      if (supuestos[f.id]) x.aplica = supuestos[f.id];
      x.evidencia = x.evidencia.replace(/CFDI/g,'Comprobante fiscal').replace('registro REPSE','registro de servicios').replace('acuse SIROC','registro de obra').replace(' ante Profeco',' ante la autoridad local').replace(/UMA/g,'unidad de referencia');
    }
    return x;
  }
  function fechaValida(s) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
    const d = new Date(s+'T00:00:00Z');
    return num(d.getTime()) && d.toISOString().slice(0,10) === s;
  }
  function hoyLocal() {
    const d = new Date();
    return [d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-');
  }
  function primitivo(x) {
    return typeof x === 'boolean' || num(x) || typeof x === 'string' ? x : null;
  }
  // Identificador de cambios para la interfaz. No sustituye firma o autorización.
  function marca(partes) {
    const s = JSON.stringify(partes);
    let a = 2166136261, b = 5381;
    for (let i=0;i<s.length;i++) {
      a = Math.imul(a ^ s.charCodeAt(i),16777619);
      b = Math.imul(b,33) ^ s.charCodeAt(i);
    }
    return 'ppp2.'+(a>>>0).toString(36)+'.'+(b>>>0).toString(36)+'.'+s.length;
  }
  function lectura(rev, huella, ctx) {
    const modo = txt(rev.revision);
    if (modo === 'Observado' || modo === 'En curso') return modo;
    if (modo !== 'Validado' && modo !== 'No aplica') return 'Por revisar';
    if (!txt(ctx.proyecto) || !txt(ctx.version)) return 'Falta versión';
    const fecha = txt(rev.fecha), vence = txt(rev.vence);
    if (txt(rev.soporte).length < 4 || txt(rev.revisor).length < 2 || !fecha) return 'Falta sustento';
    if (!fechaValida(fecha) || fecha > ctx.hoy || fecha < '2000-01-01' || (vence && (!fechaValida(vence) || vence < fecha))) return 'Revisar fecha';
    if (vence && vence < ctx.hoy) return 'Vencido';
    if (rev.huella !== huella) return 'Revisar cambios';
    return modo === 'No aplica' ? 'Excluido con motivo' : 'Sustentado';
  }

  function evaluar(valores, revisiones, contexto) {
    const vs = valores || {}, revs = revisiones || {}, ctx = {...contexto};
    ctx.hoy = fechaValida(txt(ctx.hoy)) ? txt(ctx.hoy) : hoyLocal();
    const amb = ambitos(ctx), capt = ctx.reales || {};
    const v = k => {
      const z = vs[k];
      return primitivo(z && typeof z === 'object' ? z.visible === false ? null : z.valor : z);
    };
    const dato = k => num(capt[k]) ? capt[k] : null;
    const base = [txt(ctx.proyecto),txt(ctx.version),normal(ctx.pais),normal(ctx.estado),normal(ctx.municipio)];
    const resumen = etapas.map(nombre => ({nombre,total:0,sustentados:0,pendientes:0,excluidos:0,vencidos:0}));
    const filas = matriz.map(f => {
      const x = jurisdiccion(f,amb,ctx);
      const entradas = x.nodos.map(k => [k,v(k),txt(vs[k]?.estado),txt(vs[k]?.opcion)]);
      const referencias = x.capturas.map(k => [k,dato(k)]);
      if (x.id==='G30') referencias.push(['bancoPico',num(ctx.bancoPico)?ctx.bancoPico:null]);
      if (x.id==='G27'||x.id==='G34') referencias.push(['pasivos',num(ctx.pasivos)?ctx.pasivos:null]);
      const huella = marca([base, x.id, entradas, referencias, x.fuente, x.ambito === 'interno' ? '' : txt(ctx.ejercicio) || ctx.hoy.slice(0,4)]);
      const rev = revs[x.id] || {}, estado = lectura(rev,huella,ctx);
      const pendiente = estado !== 'Sustentado' && estado !== 'Excluido con motivo';
      const e = resumen[x.fase]; e.total++;
      if (pendiente) e.pendientes++;
      else e.sustentados++;
      if (estado === 'Excluido con motivo') e.excluidos++;
      if (estado === 'Vencido') e.vencidos++;
      return {...x,huella,estado,pendiente,alertas:[]};
    });
    const tabla = Object.fromEntries(filas.map(x => [x.id,x]));
    const alertas = [];
    function alerta(id,texto,nivel='riesgo') {
      const a = {id,texto,nivel};
      alertas.push(a); tabla[id].alertas.push(a);
    }
    const aviso = (id,s) => alerta(id,s,'aviso');
    const todos = (...ids) => ids.every(k => num(v(k)));
    const comparacion = (id, a, b, titulo, fmt=red) => {
      if (todos(a,b) && v(a)>v(b)+1e-8) alerta(id,titulo+' de '+fmt(v(a))+' supera la referencia de '+fmt(v(b))+'. Revisar capacidad y costo.');
    };
    const tipo = v('DS-01'), total = v('PT-01');
    const destinos = [1,2,3,4].slice(0,Math.max(1, v('PG-01') || 1)).map(i=>v('P'+i+'-03'));
    const soloVenta = destinos.every(x=>x==='Venta') || (destinos.every(x=>x==null) && v('PT-07')>0 && !(v('RN-03')>0));
    const pendienteUbicacion = !txt(ctx.municipio) || !txt(ctx.estado) || (!txt(ctx.pais) && !amb.mx);
    if (!base[0] || !base[1]) aviso('G01','Falta identificar proyecto o versión para atribuir la evidencia a este plan.');
    if (pendienteUbicacion) aviso('M02','Falta ubicar el predio. Antes de validar normas o impuestos, identifica municipio, entidad y país.');
    if (!num(v('T-01')) || v('T-01')<=0) alerta('M01','Sin superficie válida del predio no puede comprobarse la cabida.');
    if (vs['E-16']?.estado==='no_se' && tipo==='Edificio') aviso('G14','La solución de estacionamiento es provisional. Comprobar cabida y costo por plaza.');
    if (vs['D-09']?.estado==='no_se') aviso('F06','El uso de crédito sigue por confirmar. Las condiciones supuestas no acreditan disponibilidad.');
    if (vs['S-03']?.estado==='no_se') aviso('G26','El trato con el propietario es provisional. Confirmar contrapartida, fechas y prioridad del pago.');
    if (tipo==='Edificio' || (!tipo && todos('E-07','E-08'))) {
      comparacion('M03','E-07','N-02','El COS',pct);
      comparacion('M03','E-08','N-03','El CUS');
      comparacion('M03','E-01','N-04','La cantidad de niveles');
      if (todos('RNC-20','RNC-25') && v('RNC-20')>v('RNC-25') && !num(v('E-13'))) aviso('M08','La sensibilidad interna supera en '+red(v('RNC-20')-v('RNC-25'))+' cajones la alternativa de sótanos. Verificar la configuración aplicable.');
      if (v('E-13')>0) alerta('M08','Faltan '+red(v('E-13'))+' cajones según la cabida modelada. Confirmar demanda y plano antes de cerrar el presupuesto.');
      if (v('E-14')>0) alerta('M07','Revisar el incumplimiento documentado para el estacionamiento de esta versión.');
      if (v('E-09')>0 && v('E-16')==null) aviso('G14','La demanda de cajones requiere seleccionar y costear una solución de estacionamiento.');
    }
    if (tipo==='Lotes'||tipo==='Casas') {
      if (todos('L-01','L-02') && (v('L-01')<0 || v('L-01')>=1 || v('L-02')<=0 || v('L-02')>1)) alerta('M04','Revisar las cesiones y la eficiencia. Debe quedar superficie aprovechable sin exceder el predio.');
      if (!(v('L-07')>0)) aviso('G08','Falta un tamaño de lote válido para calcular las unidades.');
      if (tipo==='Casas' && !(v('L-05')>0)) aviso('G13','Sin superficie construida por casa no se puede cerrar el costo de edificación.');
    }
    if (!num(total)) aviso('G08','Sin inventario calculado. Completar superficie, producto y unidades de las tipologías activas.');
    if (destinos.some(x=>x===null)) aviso('G07','Falta identificar qué unidades son de venta, renta o reserva para calcular los ingresos.');
    if (num(total) && (!entero(total) || total===0)) alerta('G08','La capacidad no arroja unidades enteras comercializables. Revisar superficies y mezcla.');
    if (todos('PT-03','E-17') && v('PT-03')>v('E-17')+0.01) alerta('G08','Los metros asignados a productos exceden la superficie vendible del diseño.');
    if (destinos.includes('Venta y renta')) aviso('G08','Divide las unidades de venta y renta en tipologías distintas para calcular ambos flujos.');
    if (!soloVenta && destinos.some(x=>x!=null && x!=='Venta')) {
      aviso('G10','Separar las unidades vendibles de renta o reserva antes de aplicar el porcentaje de preventa.');
      if (destinos.includes('Renta') && !(v('RN-01')>0)) aviso('G07','La renta proyectada requiere una tarifa mensual documentada.');
    }
    if (soloVenta && num(total) && total>0) {
      if (!(v('PT-07')>0)) aviso('G07','Falta completar precio, superficie o destino para estimar la venta del inventario.');
      if (!(v('PT-10')>0) && !num(v('K-04'))) aviso('G09','Falta un ritmo de venta positivo para proyectar la colocación.');
      const min = v('D-11'), meta = v('K-13'), minRev = v('RU-07');
      const metaMin = num(min) && min>=0 && min<=1 ? Math.ceil(+(total*min).toFixed(8)) : null;
      const previo = num(v('FN-02')) ? v('FN-02') : num(v('RV-07')) ? Math.round(total*v('RV-07')) : null;
      if (num(min) && num(meta) && meta+1e-8<min) aviso('G10','Arranque en '+pct(meta)+' frente a '+pct(min)+' de referencia. Verificar firmas completas si cambia el ritmo.');
      if (num(metaMin) && num(previo) && previo<metaMin) alerta('G10','Se proyectan '+previo+' firmas antes de obra. Faltan '+(metaMin-previo)+' para alcanzar el mínimo de '+metaMin+'.');
      if (num(minRev) && num(min) && Math.abs(minRev-min)>1e-8) aviso('G10','El criterio de revisión de fondos ('+pct(minRev)+') y el mínimo del plan ('+pct(min)+') difieren. Verificar el contrato.');
      if (num(metaMin) && entero(dato('firmas')) && dato('firmas')<metaMin) alerta('G10','Faltan '+(metaMin-dato('firmas'))+' firmas vigentes para llegar al mínimo de '+metaMin+'.');
      if (dato('firmas')===null && metaMin>0) aviso('G10','El umbral equivale a '+metaMin+' contratos. Sin firmas vigentes capturadas, la preventa sigue siendo una proyección.');
      if (todos('K-08','K-09') && (v('K-08')<0 || v('K-09')<0 || v('K-08')+v('K-09')>1+1e-8)) alerta('G11','La suma de enganche y parcialidades debe estar entre 0% y 100%, sin montos negativos.');
      else if (todos('K-08','K-09','K-10') && Math.abs(v('K-08')+v('K-09')+v('K-10')-1)>1e-8) alerta('G11','El enganche, las parcialidades y el saldo de entrega no concilian con el precio completo.');
      if (todos('FN-06','FN-07','FN-08','PT-07') && Math.abs(v('FN-06')+v('FN-07')+v('FN-08')-v('PT-07'))>0.01) alerta('G11','Los cobros previstos no coinciden con las ventas. Revisar los meses fuera del flujo y el saldo de entrega.');
    }
    if (!num(v('D-20')) && soloVenta) aviso('G29','El pico de fondeo aún no es calculable. Verificar programa, costos, calendario y fuentes antes de usar el resultado.');
    if (todos('R-05','RU-05') && v('R-05')+1e-8<v('RU-05')) alerta('G18','Margen sobre costo de '+pct(v('R-05'))+' frente a la meta de '+pct(v('RU-05'))+'. Revisar precio y costo a terminación.');
    if (v('D-19')>0 && dato('capitalFirmado')===null) aviso('F05','El flujo utiliza '+mxn(v('D-19'))+' de capital. Falta comprobar compromisos, disponibilidad y fechas.');
    if (num(dato('capitalFirmado')) && num(v('D-19')) && dato('capitalFirmado')+0.01<v('D-19')) alerta('G24','Falta comprometer '+mxn(v('D-19')-dato('capitalFirmado'))+' del capital usado en la simulación.');
    if (num(dato('capitalFirmado')) && num(dato('capitalDepositado'))) {
      const dif = dato('capitalFirmado')-dato('capitalDepositado');
      if (dif < -0.01) alerta('G24','Los depósitos superan el compromiso registrado. Conciliar procedencia y contrato.');
      if (dif > 0.01) aviso('G24','Quedan '+mxn(dif)+' comprometidos por depositar. Cotejar el calendario de aportación.');
    }
    if (v('D-18')>0) {
      if (!num(dato('lineaAprobada'))) aviso('F06','La simulación necesita '+mxn(v('D-18'))+' de deuda máxima. Falta cotejar el límite aprobado.');
      else if (dato('lineaAprobada')+0.01<v('D-18')) alerta('G30','La línea aprobada queda '+mxn(v('D-18')-dato('lineaAprobada'))+' por debajo del saldo bancario máximo.');
      if (todos('RV-08','RU-08') && v('RV-08')+1e-8<v('RU-08')) alerta('G30','Preventa antes del primer desembolso de '+pct(v('RV-08'))+' frente al umbral de '+pct(v('RU-08'))+'. Revisar calendario de crédito.');
      if (todos('RV-09','RU-09') && v('RV-09')+1e-8<v('RU-09')) alerta('G30','Cobertura de cartera de '+red(v('RV-09'))+' veces, inferior al mínimo de '+red(v('RU-09'))+' veces.');
    }
    if (num(dato('disponiblePico')) && num(dato('lineaAprobada')) && dato('disponiblePico')>dato('lineaAprobada')+0.01) alerta('G30','El crédito disponible informado al pico supera la línea aprobada.');
    if (num(dato('disponiblePico')) && num(ctx.bancoPico) && dato('disponiblePico')+0.01<ctx.bancoPico) alerta('G30','Faltan '+mxn(ctx.bancoPico-dato('disponiblePico'))+' de disponibilidad bancaria en el mes de fondeo máximo.');
    const respaldo = v('FN-10') ?? v('RV-06');
    if (respaldo>0.01) alerta('G31','El modelo necesita aportaciones adicionales por '+mxn(respaldo)+'. Identificar quién las cubre y su costo.');
    if (v('FN-17')>0.01 || (num(v('FN-12')) && v('FN-12') < -0.01)) alerta('G25','El capital reembolsado es inferior al principal aportado. Revisar saldos pendientes y costo financiero.');
    if ((num(v('R-21')) && v('R-21') < -0.01) || (num(v('R-19')) && v('R-19') < -0.01) || (num(ctx.pasivos) && ctx.pasivos>0.01)) alerta('G27','Hay pérdida o pasivos pendientes. Retener el reparto hasta conciliar contratos, obligaciones y reservas.');
    if (todos('S-03','S-04','S-05') && (Math.abs(v('S-03')+v('S-04')+v('S-05')-1)>1e-8 || Math.min(v('S-03'),v('S-04'),v('S-05'))<0)) alerta('G27','Las participaciones del reparto deben sumar 100% y ser no negativas.');
    if (num(v('K-12')) && v('K-12')>(num(ctx.horizonte) && ctx.horizonte>0 ? ctx.horizonte : 60)) alerta('G34','La duración prevista excede el horizonte mensual. Revisar cobros, devolución de capital y pasivos posteriores.');
    if (num(dato('firmas')) && (!entero(dato('firmas')) || (num(total) && dato('firmas')>total))) alerta('G08','Las firmas netas deben ser unidades enteras entre cero y el inventario disponible.');
    if (num(dato('valorFirmado')) && num(dato('cobrado')) && dato('cobrado')>dato('valorFirmado')+0.01) alerta('G11','Lo cobrado excede el total de los contratos registrados. Revisar las mismas unidades y fechas.');
    if (num(dato('cobrado')) && num(dato('libre')) && dato('libre')>dato('cobrado')+0.01) alerta('G11','El efectivo libre supera los cobros registrados. Conciliar las restricciones y los depósitos.');
    if (num(dato('libre')) && num(v('FN-15')) && dato('libre')+0.01<v('FN-15')) aviso('G11','Efectivo libre inferior por '+mxn(v('FN-15')-dato('libre'))+' al cobro previsto antes de obra. Cotejar el mes de corte.');
    if (Object.values(capt).some(x=>num(x)&&x<0)) alerta('G06','Se registraron importes o unidades negativos. Conciliar movimientos, cancelaciones y reversos antes de usarlos.');
    for (const x of filas) {
      const st = x.estado;
      if (st==='Vencido') alerta(x.id,'Venció la evidencia de '+x.factor+'. Actualizarla antes de sustentar la decisión.');
      if (st==='Revisar cambios') aviso(x.id,'Cambió el plan o la versión de '+x.factor+'. Comprobar que la evidencia aún corresponde.');
      if (st==='Falta sustento' || st==='Revisar fecha') aviso(x.id,'Revisar folio, responsable y fechas de '+x.factor+' para poder contabilizar la revisión.');
      if (st==='Observado') alerta(x.id,'Se registró una observación en '+x.factor+'. Resolverla y adjuntar evidencia.');
    }
    const suma = k => resumen.reduce((a,e)=>a+e[k],0);
    return {filas,alertas:alertas.sort((a,b)=>Number(a.nivel==='aviso')-Number(b.nivel==='aviso')),etapas:resumen,
      total:filas.length,pendientes:suma('pendientes'),sustentados:suma('sustentados'),excluidos:suma('excluidos'),vencidos:suma('vencidos')};
  }
  return Object.freeze({evaluar,opciones:Object.freeze(opciones),etapas:Object.freeze(etapas)});
});

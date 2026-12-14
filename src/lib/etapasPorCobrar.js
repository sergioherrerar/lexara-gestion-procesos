// «Etapas por cobrar» (2026-11-27, pedido del usuario): en Formas de pago cada contrato tiene hasta 6 etapas (Pago 1…6: etapa y valor en salarios) y, cuando se factura una etapa, el portal pone el número de la factura.
// Aquí se hace lo que falta ANTES de facturar: detectar qué etapas YA PASARON en el proceso y todavía no tienen factura ni orden de compra, para saber qué cobrar. Se revisan TODOS los procesos que tienen etapas sin cobrar.
// Detecta con las actuaciones de la Rama y el Histórico del proceso; la «Entrega de poder» (la envía el cliente) se detecta por el correo del poder. Es una PISTA con su evidencia (fecha y actuación): nunca marca
// «cumplida» ni factura sola; la decisión de cobrar es de una persona. Funciones puras, sin red.
const norm = s => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9% ]+/g, ' ').replace(/\s+/g, ' ').trim();
const iso = v => String(v || '').slice(0, 10);

// Una orden de compra o una factura puede cobrar VARIAS etapas a la vez (2026-12-05, OC-2026-0273: la etapa del documento es «Entrega poder Demanda» y en sus líneas también cobra «Contestación de la demanda»).
// Una etapa cuenta como cobrada si es la del documento O si aparece en la descripción de alguna de sus líneas. Cada etapa se reconoce por su nombre o por sus frases habituales; se busca primero lo más largo
// para que «Entrega poder Demanda» no cuente también como «Entrega poder».
const TABLA_ETAPAS = [
  // Cada etapa se reconoce por su nombre y por las palabras que la identifican (2026-12-05, aclaración del usuario: antes las facturas no se escribían con el nombre exacto de la etapa, pero siempre nombran la clave:
  // «audiencia», «contestación», «sentencia», «admisión»…). Se busca primero lo más largo, así lo específico gana a lo general («entrega poder Demanda» no cuenta como «entrega poder»; «sentencia de segunda instancia»
  // no cuenta como «sentencia 1ra»; «audiencia del artículo 72» no cuenta como una audiencia cualquiera). Lo que queda genérico («sentencia», «audiencia»…) se asigna a la etapa por defecto de esa familia.
  ['entrega poder demanda', ['entrega poder demanda', 'entrega de poder demanda', 'entrega de poder para presentar la demanda', 'entrega del poder para presentar la demanda', 'poder para presentar la demanda', 'poder para demandar']],
  ['entrega poder', ['entrega poder', 'entrega de poder', 'entrega del poder', 'otorgamiento de poder', 'otorgamiento del poder', 'recibo del poder', 'poder otorgado']],
  ['contestacion', ['contestacion', 'contestacion de la demanda', 'contestacion a la demanda', 'presentacion de la contestacion de la demanda', 'radicacion de contestacion', 'radicacion de la contestacion', 'radicacion contestacion', 'contestar la demanda', 'contesta la demanda']],   // «Radicacion de contestacion» es la misma etapa en las opciones de la forma de pago
  ['sentencia 2da', ['sentencia 2da', 'sentencia de segunda instancia', 'sentencia segunda instancia', 'sentencia de 2da instancia', 'sentencia segunda', 'sentencia de segunda', 'fallo de segunda instancia', 'segunda instancia', '2da instancia']],
  ['sentencia 1ra', ['sentencia 1ra', 'sentencia de primera instancia', 'sentencia primera instancia', 'sentencia de primera o unica instancia', 'sentencia de 1ra instancia', 'sentencia primera', 'sentencia de primera', 'fallo de primera instancia', 'primera instancia', '1ra instancia', 'sentencia', 'fallo']],
  ['admision', ['admision', 'admision de la demanda', 'auto admisorio', 'admite la demanda', 'admitida la demanda']],
  ['radicacion demanda', ['radicacion demanda', 'radicacion de la demanda', 'presentacion de la demanda', 'radica la demanda']],
  ['radicacion conciliacion', ['radicacion conciliacion', 'radicacion de la solicitud de conciliacion', 'solicitud de conciliacion']],
  ['audiencia de conciliacion', ['audiencia de conciliacion', 'audiencia conciliacion']],
  ['auto de pruebas', ['auto de pruebas', 'auto de decreto de pruebas', 'decreto de pruebas', 'decreta las pruebas', 'auto que decreta las pruebas']],
  ['pro frente a las exepciones', ['pro frente a las exepciones', 'pro frente a las excepciones', 'pronunciamiento frente a las excepciones', 'pronunciamiento frente a las exepciones', 'excepciones', 'exepciones']],
  ['escrito de oposicion', ['escrito de oposicion', 'oposicion']],
  ['recurso de reposicion', ['recurso de reposicion', 'reposicion']],
  ['reforma', ['reforma', 'reforma de la demanda']],
  ['aud articulo 72', ['aud articulo 72', 'audiencia articulo 72', 'audiencia del articulo 72', 'audiencia de articulo 72']],
  ['aud articulo 77 del cpl y ss', ['aud articulo 77 del cpl y ss', 'aud articulo 77', 'audiencia articulo 77', 'audiencia del articulo 77']],
  ['acta de audiencia', ['acta de audiencia', 'acta audiencia', 'audiencia']],   // cualquier otra mención de «audiencia» (acta, inicial, de trámite…) es la etapa de audiencia
  ['cuota litis', ['cuota litis']],
  ['administracion proceso', ['administracion proceso', 'administracion del proceso']],
  ['asesoria', ['asesoria', 'asesorias']],
  ['tutelas', ['tutela', 'tutelas', 'accion de tutela']],
];
const PATRONES = TABLA_ETAPAS.flatMap(([clave, alias]) => alias.map(a => ({ clave, alias: norm(a) }))).sort((a, b) => b.alias.length - a.alias.length);
/** Nombre canónico de una etapa (para compararla aunque se escriba «Entrega de Poder» o «Entrega Poder»). Si no está en la tabla, el nombre normalizado. */
export function claveEtapa(etapa){
  const n = norm(etapa);
  const e = TABLA_ETAPAS.find(([, alias]) => alias.some(a => norm(a) === n));
  return e ? e[0] : n;
}
/** Etapas (claves) que se nombran en un texto, p. ej. la descripción de una línea de la orden o de la factura. */
export function etapasDeTexto(texto){
  let s = ' ' + norm(texto) + ' ';
  const salida = new Set();
  for(const { clave, alias } of PATRONES){
    const k = ' ' + alias + ' ';
    if(s.includes(k)){ salida.add(clave); s = s.split(k).join('  '); }
  }
  return salida;
}
const cacheCubiertas = new WeakMap();
/** Todas las etapas que cobra un documento (orden o factura): la suya y las de las descripciones de sus 6 líneas. → Set de claves. */
export function etapasCubiertas(doc){
  if(!doc || typeof doc !== 'object') return new Set();
  let s = cacheCubiertas.get(doc);
  if(s) return s;
  s = new Set();
  if(String(doc.EtapaContrato || '').trim()) s.add(claveEtapa(doc.EtapaContrato));
  [1, 2, 3, 4, 5, 6].forEach(n => etapasDeTexto(doc['Descripcion' + n]).forEach(c => s.add(c)));
  cacheCubiertas.set(doc, s);
  return s;
}
const cubreEtapa = (doc, etapa) => etapasCubiertas(doc).has(claveEtapa(etapa));

// Cómo se reconoce que pasó cada etapa (nombres de ETAPA_CONTRATO_OPTIONS, normalizados). 'poder' se detecta por correo; sin regla = manual.
const REGLAS = [
  { etapas: ['entrega de poder', 'entrega poder', 'entrega poder demanda'], tipo: 'poder', nombre: 'El cliente envió el poder' },
  { etapas: ['radicacion demanda'], re: /acta de reparto|reparto|radicacion de la demanda|demanda radicada|radica demanda/, nombre: 'Radicación de la demanda' },
  { etapas: ['admision'], re: /admite (la )?demanda|admision de la demanda|auto admite|admitir la demanda|admitase la demanda/, nombre: 'Auto que admite la demanda' },
  { etapas: ['reforma'], re: /reforma (de )?(la )?demanda/, nombre: 'Reforma de la demanda' },
  { etapas: ['contestacion', 'radicacion de contestacion'], re: /contestacion (de )?(la )?demanda|contesta(r)? (la )?demanda|por contestada|tiene por contestada|traslado (de )?(las )?excepciones/, nombre: 'Contestación de la demanda' },
  { etapas: ['pronunciamiento frente a las exepciones', 'pronunciamiento frente a las excepciones', 'pro frente a las exepciones', 'pro frente a las excepciones'], re: /pronunciamiento.*excepciones|descorre.*excepciones|traslado (de )?(las )?excepciones/, nombre: 'Traslado o pronunciamiento sobre excepciones' },
  { etapas: ['escrito de oposicion'], re: /oposicion/, nombre: 'Escrito de oposición' },
  { etapas: ['audiencia de conciliacion', 'acta audiencia', 'acta de audiencia'], re: /acta (de )?audiencia|acta audiencia|registro de audiencia|audiencia (inicial|de conciliacion|de tramite|de pruebas|de juzgamiento) (realizada|celebrada|llevada)|se (realizo|llevo a cabo) (la )?audiencia/, nombre: 'Audiencia realizada (acta)' },
  // Agregadas 2026-12-01: etapas que estaban en la lista de etapas del contrato y no tenían regla (audiencias del CPTSS, conciliación y recurso de reposición).
  { etapas: ['aud articulo 72', 'audiencia articulo 72'], re: /articulo 72|art 72/, excluir: /fija fecha|fijar fecha|auto fija|senala fecha/, nombre: 'Audiencia del artículo 72 (CPTSS)' },
  { etapas: ['aud articulo 77 del cpl y ss', 'audiencia articulo 77'], re: /articulo 77|art 77/, excluir: /fija fecha|fijar fecha|auto fija|senala fecha/, nombre: 'Audiencia del artículo 77 (CPTSS)' },
  { etapas: ['radicacion conciliacion'], re: /solicitud de conciliacion|radicacion (de la )?(solicitud de )?conciliacion|radica (la )?(solicitud de )?conciliacion|conciliacion extrajudicial/, nombre: 'Radicación de la conciliación' },
  { etapas: ['recurso de reposicion'], re: /recurso de reposicion|escrito de reposicion|interpone (el )?recurso de reposicion|presenta (el )?recurso de reposicion/, nombre: 'Recurso de reposición' },
  { etapas: ['auto de pruebas'], re: /decreta(n)? (las )?pruebas|auto (de )?pruebas|decreto de pruebas|abre a pruebas|auto que decreta/, nombre: 'Auto que decreta pruebas' },
  { etapas: ['sentencia 2da'], re: /segunda instancia|sentencia.*(2da|2a instancia)|apelacion de (la )?sentencia.*(confirma|revoca|modifica)|(confirma|revoca|modifica) (la )?sentencia/, nombre: 'Sentencia de segunda instancia' },
  { etapas: ['sentencia 1ra'], re: /sentencia|fallo de primera|fallo/, excluir: /segunda instancia|2da|2a instancia|proyecto de sentencia|fija fecha.*sentencia|audiencia de (juzgamiento|sentencia)/, nombre: 'Sentencia de primera instancia' },
];
export function reglaDeEtapa(etapa){
  const e = norm(etapa);
  return REGLAS.find(r => r.etapas.includes(e)) || null;
}

/** Busca la evidencia en las actuaciones de la Rama: la más antigua que cumpla la regla → { fecha, texto, origen: 'Rama' } o null. */
export function detectarEnActuaciones(regla, actuaciones){
  if(!regla || !regla.re) return null;
  const hallazgos = (actuaciones || []).filter(a => {
    const t = norm((a.actuacion || '') + ' ' + (a.anotacion || ''));
    const titulo = norm(a.actuacion || '');
    return (regla.re.test(titulo) || regla.re.test(t)) && !(regla.excluir && regla.excluir.test(titulo));
  }).sort((a, b) => String(a.fecha).localeCompare(String(b.fecha)));
  const h = hallazgos[0];
  return h ? { fecha: iso(h.fecha), texto: String(h.actuacion || '').trim(), origen: 'Rama' } : null;
}
/** Igual, en el texto del Histórico del proceso (sin etiquetas): { texto: fragmento, origen: 'Histórico' } o null. */
export function detectarEnHistorico(regla, textoPlano){
  if(!regla || !regla.re) return null;
  const t = String(textoPlano || '');
  const n = norm(t);
  const m = regla.re.exec(n);
  if(!m || (regla.excluir && regla.excluir.test(n.slice(Math.max(0, m.index - 40), m.index + 80)))) return null;
  return { fecha: '', texto: n.slice(Math.max(0, m.index - 30), m.index + 90).trim(), origen: 'Histórico' };
}
/** El poder lo envía el cliente por correo: de los correos ya leídos, el primero cuyo asunto o texto habla del poder y apunta al proceso. { fecha, texto, origen: 'Correo' } o null. */
export function detectarPoderEnCorreos(correos, proceso, procesosDeCorreo){
  const hallados = (correos || []).filter(c => /\bpoder(es)?\b/.test(norm(c.asunto + ' ' + (c.resumen || ''))) && !/@lexaraabogados\.com$/i.test(String(c.remitente || ''))
    && procesosDeCorreo(c.asunto + ' ' + (c.resumen || ''), [proceso]).length > 0).sort((a, b) => String(a.fecha).localeCompare(String(b.fecha)));
  const c = hallados[0];
  return c ? { fecha: iso(c.fecha), texto: String(c.asunto || '').trim(), origen: 'Correo' } : null;
}

// Contratos que se cobran MENSUALMENTE (2026-11-28, aclaración del usuario): todos los procesos de ese contrato tienen sus etapas incluidas en la mensualidad, así que NINGUNA etapa se cobra por separado y no salen en «Etapas por cobrar».
// GJU-31-03-2025-431 = SOS (la factura mensual de $7.000.000). Para agregar otro contrato mensual basta con sumarlo aquí.
export const CONTRATOS_MENSUALES = ['GJU-31-03-2025-431'];
export const esContratoMensual = contrato => CONTRATOS_MENSUALES.some(c => norm(c) === norm(contrato));
const mismoContrato = (a, b) => !!norm(a) && norm(a) === norm(b);

// Cobro de VARIAS etapas por el valor (2026-12-07, pedido del usuario): si el documento vale más salarios que la etapa que dice cobrar, lo más probable es que cobre también las siguientes etapas del contrato.
// Ej.: Aliansalud 2021-01428 = contestación 2 salarios + admisión 2 + sentencia 3; la orden OC-2022-0015 ($4.000.000 = 4 salarios de 2022) llevaba «Contestación» pero cobra contestación Y admisión.
const SALARIOS_MINIMOS = { 2013: 589500, 2014: 616000, 2015: 644350, 2016: 689455, 2017: 737717, 2018: 781242, 2019: 828116, 2020: 877803, 2021: 908526, 2022: 1000000, 2023: 1160000, 2024: 1300000, 2025: 1423500, 2026: 1750905 };
const anioDelDoc = doc => { const m = /(\d{4})/.exec(String(doc.Fecha || doc.Anio || '')); let a = m ? +m[1] : +doc.Anio || 0; if(a && a < 1990) a += 100; return a; };   // las órdenes mal fechadas (1923/1924…) se corrigen sumando 100
const subtotalDelDoc = (doc, parseMonto) => {
  const pm = parseMonto || (v => Number(String(v || '').replace(/\./g, '').replace(',', '.')) || 0);
  const guardado = pm(doc.Subtotal);
  if(guardado > 0) return guardado;
  return [1, 2, 3, 4, 5, 6].reduce((t, n) => { const x = pm(doc['Total' + n]); return t + (x > 0 ? x : pm(doc['Cantidad' + n]) * pm(doc['ValorUnitario' + n])); }, 0);
};
/**
 * Etapas EXTRA que cobra un documento por su valor. Toma el subtotal, lo pasa a salarios mínimos del año del documento y, si sobra después de la etapa que ya dice cobrar,
 * va cubriendo las siguientes etapas del contrato (en el orden de la forma de pago) mientras alcancen los salarios. → Set de claves de etapa (sin las que el documento ya nombra).
 */
export function etapasCubiertasPorValor(doc, fp, parseMonto, smmlvDe){
  const salida = new Set();
  if(!doc || !fp) return salida;
  const anio = anioDelDoc(doc);
  const smmlv = (smmlvDe && smmlvDe(anio)) || SALARIOS_MINIMOS[anio] || 0;
  if(!smmlv) return salida;
  const etapas = [1, 2, 3, 4, 5, 6].map(n => ({ etapa: String(fp['Pago' + n] || '').trim(), sal: parseMonto ? parseMonto(fp['ValorPago' + n]) : Number(String(fp['ValorPago' + n] || '').replace(',', '.')) || 0 }))
    .filter(e => e.etapa && !/^s*%/.test(e.etapa) && e.sal > 0 && e.sal <= 50);
  const nombradas = etapasCubiertas(doc);
  if(!etapas.some(e => nombradas.has(claveEtapa(e.etapa)))) return salida;   // si no nombra ninguna etapa del contrato (p. ej. «Honorarios» mensuales) el valor no dice nada de etapas
  let restante = subtotalDelDoc(doc, parseMonto) / smmlv;
  etapas.filter(e => nombradas.has(claveEtapa(e.etapa))).forEach(e => { restante -= e.sal; });   // lo que ya paga la etapa que el documento nombra
  if(restante < 0.5) return salida;
  for(const e of etapas){
    if(nombradas.has(claveEtapa(e.etapa)) || salida.has(claveEtapa(e.etapa))) continue;
    if(restante + 0.05 >= e.sal){ salida.add(claveEtapa(e.etapa)); restante -= e.sal; }
  }
  return salida;
}
export const cubreEtapaDeContrato = (doc, etapa, fp, parseMonto, smmlvDe) => cubreEtapa(doc, etapa) || etapasCubiertasPorValor(doc, fp, parseMonto, smmlvDe).has(claveEtapa(etapa));
/**
 * Las etapas de las formas de pago que todavía NO se han cobrado: sin número de factura guardado y sin factura ni orden de compra con el mismo contrato y etapa.
 * Una etapa con valor 0 (en salarios o en porcentaje) NO se cuenta como por cobrar (2026-12-14, pedido del usuario: un contrato de un solo salario, p. ej. 2022-00011, dejaba nombres de etapa sueltos con valor 0 y el portal
 * los trataba como etapas por cobrar). Con { sinValor: true } devuelve justamente esas, para poder mostrarlas aparte.
 */
export function etapasSinCobrar({ formasPago, facturas, ordenesCompra, procesos, parseMonto, smmlvDe, sinValor = false }){
  const salida = [];
  (formasPago || []).forEach(fp => {
    if(esContratoMensual(fp.Contrato)) return;   // sus etapas van incluidas en la mensualidad
    const proceso = (procesos || []).find(p => mismoContrato(p.NumeroContrato, fp.Contrato)) || null;
    [1, 2, 3, 4, 5, 6].forEach(n => {
      const etapa = String(fp['Pago' + n] || '').trim();
      if(!etapa) return;
      if(String(fp['FacturaPago' + n] || '').trim()) return;
      const cobrada = (facturas || []).some(f => mismoContrato(f.Contrato, fp.Contrato) && cubreEtapaDeContrato(f, etapa, fp, parseMonto, smmlvDe))
        || (ordenesCompra || []).some(o => mismoContrato(o.Contrato, fp.Contrato) && cubreEtapaDeContrato(o, etapa, fp, parseMonto, smmlvDe));
      if(cobrada) return;
      const valor = parseMonto ? parseMonto(fp['ValorPago' + n]) : Number(String(fp['ValorPago' + n] || '').replace(',', '.')) || 0;
      if((valor > 0) === sinValor) return;   // normal: solo las que tienen valor; sinValor: solo las de valor 0
      // Cuota de éxito («% Por Sentencia»…): el valor es un porcentaje, no salarios mínimos: no se suma como salarios.
      const esPorcentaje = /^\s*%/.test(etapa);
      const salarios = esPorcentaje ? 0 : valor;
      salida.push({ clave: String(fp.id) + ':' + n, fp, n, etapa, salarios, porcentaje: esPorcentaje ? valor : 0, proceso, cumplidaMarcada: fp['EtapaProcesalCumplida' + n] === true || /^(s[ií]|true|1)$/i.test(String(fp['EtapaProcesalCumplida' + n] || '')) });
    });
  });
  return salida;
}

/** Cuántas etapas de las formas de pago se dejaron fuera por ser de un contrato mensual (para decirlo en pantalla). */
export function etapasDeContratosMensuales(formasPago){
  let n = 0;
  (formasPago || []).forEach(fp => { if(esContratoMensual(fp.Contrato)) [1, 2, 3, 4, 5, 6].forEach(i => { if(String(fp['Pago' + i] || '').trim()) n++; }); });
  return n;
}

/** Datos para abrir el borrador de la orden de compra o de la factura de esa etapa (no se guarda hasta «Guardar cambios»). `smmlv` (pesos) es opcional: si se da, el valor sale de salarios × smmlv. */
export function borradorDeCobro(item, { smmlv = 0, clientes = [], hoy = new Date(), etiquetaEtapa = e => e, fmtMonto = v => String(v) } = {}){
  const p = item.proceso || {};
  const cli = (clientes || []).find(c => String(c.RazonSocial || '') === String(p.Cliente || ''));
  const valor = smmlv > 0 && item.salarios > 0 && item.salarios <= 500 ? item.salarios * smmlv : 0;   // más de 500 «salarios» es un dato mal escrito: no se calcula el valor
  return {
    CodigoCliente: cli ? String(cli.id) : '',
    Contrato: item.fp.Contrato || p.NumeroContrato || '',
    Ciudad: (cli && cli.Ciudad) || 'Bogota D.C',
    Proceso: p.Radicado || '',
    EtapaContrato: item.etapa,
    Observacion: item.salarios > 0 ? String(item.salarios).replace('.', ',') + (item.salarios === 1 ? ' salario mínimo mensual' : ' salarios mínimos mensuales') : '',
    Dia: String(hoy.getDate()),
    Mes: String(hoy.getMonth() + 1).padStart(2, '0'),
    Anio: String(hoy.getFullYear()),
    Descripcion1: 'Honorarios por la etapa ' + etiquetaEtapa(item.etapa) + (p.Radicado ? ' del proceso ' + p.Radicado : '') + (p.Demandante ? ' de ' + p.Demandante : '') + (p.Demandado ? ' contra ' + p.Demandado : ''),
    Cantidad1: '1',
    ValorUnitario1: valor ? fmtMonto(valor) : '',
  };
}

// Revisión recordada y salario mínimo por año (2026-12-01).
/** Huella corta de un texto (para saber si el Histórico de un proceso cambió desde la última revisión). */
export function hashTexto(s){ let h = 5381; const t = String(s || ''); for(let i = 0; i < t.length; i++) h = ((h << 5) + h + t.charCodeAt(i)) | 0; return String(h); }
/** Salario mínimo por año de referencia cuando nadie lo ha guardado todavía: 2026 = $1.750.905. */
export const SMMLV_PREDETERMINADO = { 2026: 1750905 };
/** Salario mínimo del año: el que se guardó para todo el equipo; si no hay, el predeterminado. → { valor, origen: 'guardado' | 'predeterminado' | null } */
export function smmlvDelAnio(parametros, anio){
  const g = parametros && parametros.smmlv && Number(parametros.smmlv[anio]);
  if(g > 0) return { valor: g, origen: 'guardado' };
  if(SMMLV_PREDETERMINADO[anio]) return { valor: SMMLV_PREDETERMINADO[anio], origen: 'predeterminado' };
  return { valor: 0, origen: null };
}

/**
 * Etapas que ya tienen ORDEN DE COMPRA pero todavía NO factura (2026-12-01): es plata ya autorizada que falta facturar. Mismas reglas de coincidencia que etapasSinCobrar (mismo contrato y etapa).
 * → [{ clave, fp, n, etapa, salarios, proceso, orden }] (orden = la más reciente de esa etapa).
 */
export function etapasConOrdenSinFactura({ formasPago, facturas, ordenesCompra, procesos, parseMonto, smmlvDe, facturasManuales }){
  const salida = [];
  (formasPago || []).forEach(fp => {
    if(esContratoMensual(fp.Contrato)) return;
    const proceso = (procesos || []).find(p => mismoContrato(p.NumeroContrato, fp.Contrato)) || null;
    [1, 2, 3, 4, 5, 6].forEach(n => {
      const etapa = String(fp['Pago' + n] || '').trim();
      if(!etapa) return;
      if(String(fp['FacturaPago' + n] || '').trim()) return;
      if((facturas || []).some(f => mismoContrato(f.Contrato, fp.Contrato) && cubreEtapaDeContrato(f, etapa, fp, parseMonto, smmlvDe))) return;
      // una orden a la que se le escribió a mano el número de la factura ya está facturada (2026-12-14)
      const ordenes = (ordenesCompra || []).filter(o => mismoContrato(o.Contrato, fp.Contrato) && cubreEtapaDeContrato(o, etapa, fp, parseMonto, smmlvDe) && !(facturasManuales && facturasManuales[o.id] && String(facturasManuales[o.id].numero || '').trim()));
      if(!ordenes.length) return;
      const orden = ordenes.slice().sort((a, b) => (Number(b.id) || 0) - (Number(a.id) || 0))[0];
      const salarios = parseMonto ? parseMonto(fp['ValorPago' + n]) : Number(String(fp['ValorPago' + n] || '').replace(',', '.')) || 0;
      salida.push({ clave: String(fp.id) + ':' + n, fp, n, etapa, salarios, proceso, orden });
    });
  });
  return salida;
}

// Avisos de la campana (2026-12-01): lo de «Etapas por cobrar» que pide acción. Funciones puras; la lectura de lo guardado la hace useAlertasCobros.
const diasDesdeISO = f => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(f || ''); return m ? Math.floor((Date.now() - new Date(+m[1], +m[2] - 1, +m[3]).getTime()) / 86400000) : null; };
/**
 * Filas para la campana:
 *  · «Validar etapa»: etapas que la última revisión encontró ya pasadas y que aún no se han validado → para el abogado del proceso (Abogado encargado o Apoderado).
 *  · «Orden sin facturar»: órdenes de compra que llevan más de 20 días sin factura → para Administración (responsable «Soporte»).
 * pendientes = etapasSinCobrar(...); sinFacturar = etapasConOrdenSinFactura(...); cache = lo guardado de la última revisión; validaciones = las certificaciones del abogado.
 */
// Pendientes «Solicitar orden de compra del proceso X por la etapa Y» (se crean con «Validar la etapa»): cuando la etapa ya no está por cobrar (ya tiene factura u orden de compra, se marcó «No aplica» o la forma de pago
// cambió —por ejemplo se corrigió cómo estaba escrita la etapa—) el pendiente deja de tener sentido. Esta función devuelve los que hay que quitar. Solo toca los vigentes creados por esa función (texto + observación
// «Etapas por cobrar»); si el proceso no está cargado (datos a medias) no decide nada.
export const PREFIJO_PENDIENTE_OC = 'Solicitar orden de compra del proceso ';
export const textoPendienteOC = (radicado, etiqueta) => PREFIJO_PENDIENTE_OC + (radicado || '') + ' por la etapa ' + etiqueta;
export function pendientesObsoletosDeCobro({ pendientesPortal, porCobrar, procesos, etiquetaEtapa }){
  const activos = new Set((porCobrar || []).filter(x => x.proceso).map(x => textoPendienteOC(x.proceso.Radicado, etiquetaEtapa(x.etapa))));
  const radicados = new Set((procesos || []).map(p => String(p.Radicado || '')));
  return (pendientesPortal || []).filter(q => {
    const t = String(q.Pendiente || '');
    if(q.Estado === 'Terminado' || !t.startsWith(PREFIJO_PENDIENTE_OC) || !/etapas por cobrar/i.test(String(q.Observacion || '')) || activos.has(t)) return false;
    const i = t.indexOf(' por la etapa ');
    return i > 0 && radicados.has(t.slice(PREFIJO_PENDIENTE_OC.length, i));
  });
}
export function filasDeCobros({ cache, validaciones, observaciones, pendientes, sinFacturar, claveValidacion, etiquetaEtapa, fechaOrden, hoyISO }){
  const filas = [];
  (pendientes || []).forEach(x => {
    if(!x.proceso) return;
    const e = cache && cache.procesos && cache.procesos[String(x.proceso.id)] && cache.procesos[String(x.proceso.id)].etapas[x.clave];
    if(!e || e.etapa !== x.etapa || !e.res || e.res.estado !== 'pasada') return;
    if(validaciones && validaciones[claveValidacion(x.fp.Contrato, x.etapa)]) return;
    const ob = observaciones && observaciones[claveValidacion(x.fp.Contrato, x.etapa)];
    if(ob && (ob.enEspera || ob.noAplica)) return;   // se dejó pendiente con una observación: no avisa hasta que se quite
    const fe = (e.res.evidencia && e.res.evidencia.fecha) || '';
    const d = diasDesdeISO(fe);
    filas.push({
      clave: 'cobros|validar|' + x.clave, tipo: 'cobros', fecha: fe || hoyISO, hora: '', radicado: x.proceso.Radicado || '', cliente: x.proceso.Cliente || '',
      responsable: x.proceso.AbogadoEncargado || x.proceso.Apoderado || '', vencido: d != null && d > 60, color: d != null && d > 30 ? 'rojo' : 'naranja', etiqueta: 'Validar etapa',
      texto: 'La etapa «' + etiquetaEtapa(x.etapa) + '» ya pasó' + (e.res.nombre ? ' (' + e.res.nombre + ')' : '') + ': hay que validarla con la pieza que la demuestra para pedir la orden de compra.',
    });
  });
  (sinFacturar || []).forEach(x => {
    const fo = fechaOrden ? fechaOrden(x) : '';
    const d = diasDesdeISO(fo);
    if(d == null || d <= 20) return;
    filas.push({
      clave: 'cobros|factura|' + x.clave, tipo: 'cobros', fecha: fo, hora: '', radicado: (x.proceso && x.proceso.Radicado) || '', cliente: (x.proceso && x.proceso.Cliente) || '',
      responsable: 'Soporte', vencido: d > 60, color: d > 60 ? 'rojo' : 'naranja', etiqueta: 'Orden sin facturar',
      texto: 'La orden de compra de la etapa «' + etiquetaEtapa(x.etapa) + '» (contrato ' + (x.fp.Contrato || '—') + ') lleva ' + d + ' días sin factura.',
    });
  });
  return filas.sort((a, b) => (a.color === b.color ? String(a.fecha).localeCompare(String(b.fecha)) : a.color === 'rojo' ? -1 : 1));
}

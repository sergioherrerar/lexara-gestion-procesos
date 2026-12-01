// «Solicitud de propuesta» (2026-11-27, pedido del usuario): un cliente le escribe a Gerencia pidiendo una propuesta de honorarios (p. ej. Aliansalud, 23-nov: «Solicitud de Propuesta de honorarios – Demanda proceso
// monitorio IDU contra Aliansalud EPS»). Aquí se RECONOCE ese correo y se sacan de él los datos para llenar la propuesta (quién la pidió, su cargo, a quién va, el proceso y las partes). La propuesta se responde
// en el MISMO hilo. Funciones puras, sin red; los datos extraídos son una ayuda: la persona los revisa y los corrige.
const sinTildes = s => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
const limpiar = s => String(s || '').replace(/\s+/g, ' ').replace(/^[\s,;:.\-–]+|[\s,;:\-–]+$/g, '').trim();

/** ¿El correo pide una propuesta de honorarios o de servicios? (de alguien de afuera, no de nuestro propio equipo) */
export function esSolicitudDePropuesta(asunto, vista, remitente){
  if(/@lexaraabogados\.com$/i.test(String(remitente || '').trim())) return false;
  const a = sinTildes(asunto), t = a + ' ' + sinTildes(vista);
  if(/^(re|rv|fw|fwd)\s*:\s*(aprobacion|aceptacion)/.test(a) || /^(aprobacion|aceptacion)/.test(a)) return false;   // las respuestas de aprobación no son solicitudes
  return /solicitud de (una )?(propuesta|cotizacion)|solicit\w+ (tu |su |la )?(amable )?(colaboracion con )?(una )?propuesta (de )?(honorarios|servicios)|propuesta de (honorarios|servicios profesionales)|cotizacion de honorarios/.test(t);
}

const ENTIDADES_POR_DOMINIO = [
  [/aliansalud\.com\.co$/i, { entidad: 'ALIANSALUD EPS', corta: 'la EPS' }],
  [/colmedica\.com$/i, { entidad: 'COLMÉDICA', corta: 'la compañía' }],
  [/umd\.com\.co$/i, { entidad: 'UMD', corta: 'la compañía' }],
  [/sos\.com\.co$/i, { entidad: 'SERVICIO OCCIDENTAL DE SALUD EPS', corta: 'la EPS' }],
  [/famisanar\.com\.co$/i, { entidad: 'FAMISANAR EPS', corta: 'la EPS' }],
];
function entidadDeCorreo(correo){
  const dom = String(correo || '').split('@')[1] || '';
  const conocida = ENTIDADES_POR_DOMINIO.find(([re]) => re.test(dom));
  if(conocida) return conocida[1];
  const nucleo = dom.split('.')[0] || '';
  return { entidad: nucleo ? nucleo.toUpperCase() : '', corta: 'la entidad' };
}

/**
 * Datos para llenar la propuesta, a partir del correo de solicitud.
 * entrada: { asunto, texto (cuerpo en texto plano, con el hilo citado), remitente (correo), remitenteNombre, cc: [correos] }
 * salida: { atteNombre, atteCargo, tratamiento, correoPara, cc, entidad, entidadCorta, tipoProceso, numeroProceso, demandante, demandado, rol, asuntoProceso, despacho }
 */
// Quita lo que mete el correo en texto plano en lugar de las imágenes y los enlaces de la firma: «[cid:image001.png@…]», «[image: …]», «<https://…>», «<mailto:…>». Antes, ese «[cid:…]» (la imagen de la firma)
// quedaba como «nombre» y el nombre real como «cargo» (2026-12-01, caso real: la solicitud de Aliansalud del 23-nov).
const sinMarcas = s => String(s || '').replace(/\[cid:[^\]]*\]/gi, '').replace(/\[image:[^\]]*\]/gi, '').replace(/<(?:https?:|mailto:)[^>\s]*>/gi, '');
// Un dato de contacto (correo, enlace, dominio, teléfono) no es un nombre ni un cargo.
const esDatoDeContacto = l => /@|https?:|www\.|\.com\b|\.co\b|\.gov|^\s*(tel|cel|cll|calle|carrera|cra|av)\b|^[\s+()\d.-]{7,}$/i.test(l);
// «JUZGADO 006 LABORAL DEL CIRCUITO DE BOGOTÁ» → «Juzgado 006 Laboral del Circuito de Bogotá»
const aTitulo = s => { const peq = new Set(['de', 'del', 'la', 'las', 'el', 'los', 'y', 'e', 'en']); return String(s || '').toLowerCase().split(/\s+/).map((w, i) => (i > 0 && peq.has(w) ? w : w.charAt(0).toUpperCase() + w.slice(1))).join(' '); };
// Las partes de un proceso a veces traen «… PERO TAMBIEN PODRA UTILIZAR LAS DENOMINACIONES …» (alias de la entidad): se quita esa aclaración hasta la siguiente coma.
const sinAlias = s => limpiar(String(s || '').replace(/\s+(?:pero\s+)?tambi[eé]n podr[aá]\b[^,]*/gi, ''));
// Radicados de 23 dígitos aunque vengan con guiones, puntos o espacios («110013105006-20260006200», «11001-31-05-006-2026-00062-00»).
function radicados23(texto){
  const salida = new Set();
  for(const m of String(texto || '').matchAll(/(?<![\d])(?:\d[-.\s]?){22}\d(?![\d])/g)){ const d = m[0].replace(/\D/g, ''); if(d.length === 23) salida.add(d); }
  return [...salida];
}

export function extraerDatosSolicitud({ asunto, texto, remitente, remitenteNombre, cc }){
  const t = sinMarcas(texto).replace(/\r/g, '');
  // lo que escribió quien pide: hasta donde empieza el hilo citado («De: …»)
  const propio = t.split(/\n\s*(?:De|From)\s*:\s/)[0];
  const tratamiento = /respetad[oa]s?\s+doctora/i.test(propio) ? 'Dra.' : /respetad[oa]s?\s+doctor\b/i.test(propio) ? 'Dr.' : 'Señores';

  // firma: las dos líneas que siguen a «Cordialmente» (nombre y cargo)
  let atteNombre = '', atteCargo = '';
  const cord = /(?:cordialmente|cordial saludo|atentamente|saludos cordiales)[,.\s]*\n([\s\S]{0,500})/i.exec(propio);
  if(cord){
    const lineas = cord[1].split('\n').map(l => limpiar(l)).filter(Boolean);
    const esNombre = l => !esDatoDeContacto(l) && l.length <= 70 && !/\d/.test(l) && /^[A-Za-zÁÉÍÓÚÑáéíóúñ]/.test(l) && l.split(/\s+/).length >= 2 && l.split(/\s+/).length <= 7;
    const i = lineas.findIndex(esNombre);
    if(i >= 0){
      atteNombre = lineas[i].replace(/\.+$/, '');
      const cargo = lineas[i + 1] || '';
      if(cargo && !esDatoDeContacto(cargo) && cargo.length <= 100) atteCargo = cargo.replace(/\.+$/, '');
    }
  }
  if(!atteNombre || atteNombre.length > 70) atteNombre = limpiar(String(remitenteNombre || '').replace(/\s*[-–]\s*(aliansalud|colm[eé]dica|umd|sos|famisanar)\s*$/i, ''));

  const { entidad, corta } = entidadDeCorreo(remitente);

  // el proceso: tabla «Referencia / Demandante / Demandada» del correo original (suele ir en el hilo citado) o, si no, el asunto
  const campo = re => { const m = re.exec(t); return m ? limpiar(m[1]) : ''; };
  const referencia = campo(/referencia\s*:\s*([^\n]+)/i);
  let demandante = sinAlias(campo(/demandante\s*:\s*([^\n]+)/i));
  let demandado = sinAlias(campo(/demandad[oa]\s*:\s*([^\n]+)/i));
  const asuntoProceso = limpiar(String(asunto || '').replace(/^\s*((re|rv|fw|fwd)\s*:\s*)+/i, '').replace(/^solicitud de (una )?propuesta( de honorarios| de servicios)?\s*[-–:]?\s*/i, ''));
  if((!demandante || !demandado)){
    const m = /\b(?:demanda|proceso)[^–\-]*?\s(.+?)\s+contra\s+(.+)$/i.exec(asuntoProceso);
    if(m){ if(!demandante) demandante = limpiar(m[1]); if(!demandado) demandado = limpiar(m[2]); }
  }
  // Una lista de demandados larguísima no sirve para el asunto de la carta: se usa lo que dice el asunto del correo («… contra X y otros»), o el primero y «Y OTROS».
  if(demandado.length > 150){
    const m2 = /\bcontra\s+(.+)$/i.exec(asuntoProceso);
    demandado = m2 && limpiar(m2[1]).length <= 150 ? limpiar(m2[1]) : (limpiar(demandado.split(/,\s+/)[0]) + ' Y OTROS');
  }
  let tipoProceso = '';
  if(referencia){
    tipoProceso = limpiar(referencia.replace(/\(.*$/, '').replace(/^proceso\s+/i, '')).toUpperCase();
  }else if(/monitorio/i.test(asuntoProceso)) tipoProceso = 'MONITORIO DEL TRABAJO Y LA SEGURIDAD SOCIAL';
  const radicados = radicados23(t);
  const mDesp = /\b(JUZGADO|TRIBUNAL|CORTE|SALA)\b[^\n\t,;]{3,100}/i.exec(t);
  const despacho = mDesp ? aTitulo(limpiar(mDesp[0])) : '';
  const numeroProceso = radicados.length === 1 ? radicados[0] : '';
  const nombreEntidad = sinTildes(entidad.split(' ')[0]);
  const rol = demandado && nombreEntidad && sinTildes(demandado).includes(nombreEntidad) ? 'parte demandada' : (demandante && nombreEntidad && sinTildes(demandante).includes(nombreEntidad) ? 'parte demandante' : 'parte demandada');
  return {
    atteNombre, atteCargo, tratamiento, correoPara: String(remitente || '').trim(), cc: (cc || []).filter(Boolean),
    entidad, entidadCorta: corta, tipoProceso, numeroProceso, demandante, demandado, rol, asuntoProceso, despacho,
  };
}

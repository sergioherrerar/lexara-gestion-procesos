import { radicadosEnTexto, clasificarCorreo, procesosDeCorreo, audienciaRegistrada, datosParaTermino } from './ramaResumen';
import { fechaLocalISO, horaLocalHHMM, fechaNotificacionEfectiva } from './vencimientoTutela';
import { leerArchivoCorreos, guardarArchivoCorreos, leerCorreosBandeja } from './graph';

// Lógica compartida de «Correo de despachos» (2026-12-01): la usan la pestaña y los avisos de la campana.
// Un correo es «de despacho» por QUIEN lo envía (dominio de la Rama, SAMAI, Consejo de Estado, Procuraduría, Supersociedades… o un nombre de juzgado/tribunal). Antes también contaba cualquier correo que citara un radicado,
// y así entraban los de nuestro propio equipo (p. ej. los de Daniel al cliente o a RDL): esos quedan en «Todos» (2026-11-27).
export function esDeDespacho(m){
  const remitente = String(m.remitente || '').toLowerCase();
  if(/@lexaraabogados\.com$/.test(remitente) || /@rdinlaw\.com$/.test(remitente)) return false;
  return /@[\w.-]*(ramajudicial|cendoj|samai|consejodeestado|procuraduria|supersociedades|supersalud|dian)\./.test(remitente) || /^(juzgado|tribunal|oficina|secretar|sala|corte|centro de servicios|despacho)/i.test(m.remitenteNombre || '');
}
// Notificación judicial REENVIADA POR UN CLIENTE (2026-11-27, caso real: Carlos Andrés Castro, de SOS, reenvió «COMUNICA ACTUACION PROCESAL RAD 2024-00329-00» con el auto adjunto): el correo no sale del despacho sino
// del cliente, pero avisa una actuación de un proceso. Cuenta cuando lo envía alguien de afuera (no nuestro equipo, ni RDL, ni SharePoint/Microsoft), cita un número de proceso y habla de una actuación o notificación.
const nrm = s => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
const PALABRAS_NOTIFICACION = /comunica(n|cion)?\s+(la\s+)?(actuacion|auto|providencia)|actuacion procesal|notificacion (judicial|de auto|de providencia|por estado|personal|electronica)|se notifica|le notifican|auto (admite|inadmite|requiere|decreta|ordena|reforma|de)|providencia|traslado|citacion|audiencia|sentencia|oficio|requerimiento/;
export function esReenviadoDeCliente(m, texto){
  const remitente = String(m.remitente || '').toLowerCase();
  if(/@(lexaraabogados\.com|rdinlaw\.com)$/.test(remitente) || /(sharepointonline|microsoft|onmicrosoft|outlook\.com)/.test(remitente) && !/@sos\.|@aliansalud|@colmedica|@umd|@famisanar/.test(remitente)) return false;
  const rad = radicadosEnTexto(texto);
  return (rad.c21.length > 0 || rad.cortos.length > 0) && PALABRAS_NOTIFICACION.test(nrm(texto));
}

// Fecha (yyyy-mm-dd) en hora de Bogotá de un instante ISO.
export function isoBogota(iso){
  try{ const p = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Bogota', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(iso)); return p; }catch(e){ return String(iso || '').slice(0, 10); }
}

// Avisos que SharePoint Online envía de nuestras propias listas (Audiencias y Términos): «39 está 1 días desde Fecha Audiencia», «Fulano actualizó un elemento en Audiencia»…
// Como esas audiencias y términos ya los creamos nosotros, no hace falta verlos entre los correos de despachos (pedido del usuario, 2026-11-30).
export function esAlertaDeSharePoint(m){
  return /sharepoint ?online|sharepointonline|no-?reply@sharepoint/i.test(String((m && m.remitente) || '') + ' ' + String((m && m.remitenteNombre) || ''));
}


/** Los correos de la bandeja ya con su clase y el proceso del portal al que apuntan (misma lógica que usa la pestaña «Correo de despachos»). */
export function clasificarMensajes(mensajes, procesos, cuerpos = {}, adjuntosDe = {}, asignaciones = {}){
  return (mensajes || []).filter(m => !esAlertaDeSharePoint(m)).map(m => {
    const completo = m.resumen + ' ' + (cuerpos[m.id] || '');
    const texto = m.asunto + ' ' + completo;
    const rad = radicadosEnTexto(texto);
    const adj = adjuntosDe[m.id] || [];
    const cls = clasificarCorreo(m.asunto, completo, m.remitente + ' ' + m.remitenteNombre, undefined, adj.join(' '));
    const via = esDeDespacho(m) ? 'despacho' : (esReenviadoDeCliente(m, texto) ? 'cliente' : '');
    let procs = cls.ruido ? [] : procesosDeCorreo(texto, procesos);
    // Asignado a mano a un proceso (cuando el radicado no se reconoce): manda sobre lo detectado solo si no se detectó ninguno.
    let asignado = false;
    if(!procs.length && !cls.ruido && asignaciones && asignaciones[m.id]){
      const p = (procesos || []).find(x => String(x.id) === String(asignaciones[m.id].proceso));
      if(p){ procs = [p]; asignado = true; }
    }
    return { ...m, rad, cls, procesos: procs, asignado, despacho: !!via, via, adjuntos: adj, conTexto: !!cuerpos[m.id] };
  });
}

// ---------- Término de un correo (2026-12-01) ----------
// El término corre desde que el JUZGADO envió el correo, con el horario hábil (lunes a viernes, hasta las 5:00 p. m., sin festivos): si llegó más tarde o en día no hábil, se toma como notificado el siguiente día hábil.
// Devuelve lo que va en el formulario de Términos: { fecha (de notificación; el portal cuenta desde el día siguiente), diasHabiles, nota }. Si el texto dice «calendario»/«corridos», se pasan a hábiles contando
// los días corridos y el último día hábil que alcanzan (verifique: si el último cae en día no hábil, el término se corre al siguiente hábil).
export function terminoDeCorreo(f){
  const dias = (f && f.cls && f.cls.terminoDias) || 0;
  const recibido = fechaLocalISO(f.fecha), hhmm = horaLocalHHMM(f.fecha);
  const ef = fechaNotificacionEfectiva(recibido, hhmm, true);   // término de un proceso ordinario: la vacancia judicial no cuenta
  const base = ef.fecha || recibido;
  let diasHabiles = dias, nota = '';
  if(f.cls && f.cls.terminoTipo === 'calendario' && base){
    const [y, m, d] = base.split('-').map(Number); const fin = new Date(y, m - 1, d + dias);
    const finISO = `${fin.getFullYear()}-${String(fin.getMonth() + 1).padStart(2, '0')}-${String(fin.getDate()).padStart(2, '0')}`;
    diasHabiles = datosParaTermino(base, '', finISO).dias;
    nota = dias + ' días calendario (' + diasHabiles + ' hábiles)';
  }else{
    nota = dias + ' días' + (f.cls && f.cls.terminoTipo === 'habiles' ? ' hábiles' : ' (se asumen hábiles)');
  }
  if(ef.ajustada) nota += ' · ' + ef.motivo + ': se toma como notificado el ' + base.split('-').reverse().join('-');
  return { fecha: base, diasHabiles, nota };
}
/** Renglón para el Histórico del proceso a partir de un correo: «DD-MM-AAAA Correo del despacho: <asunto>.» */
export function renglonDeCorreo(f){
  const dd = isoBogota(f.fecha).split('-').reverse().join('-');
  const asunto = String(f.asunto || '').replace(/\s+/g, ' ').trim().replace(/[.…]+$/, '');
  return `${dd} Correo del despacho: ${asunto}.`;
}

// ---------- Avisos en la campana (2026-12-01) ----------
// Lo que pide acción: una audiencia con fecha, un término con días, una sentencia, un desistimiento o un traslado. Los autos sueltos y las notificaciones comunes NO avisan (se ven en la pestaña).
const TIPOS_AVISO = ['audiencia', 'traslado', 'sentencia', 'desistimiento'];
export function esAvisable(f){
  return !!f.despacho && !f.cls.ruido && (TIPOS_AVISO.includes(f.cls.tipo) || !!f.cls.audiencia || f.cls.terminoDias > 0);
}
/** Versión chiquita de un correo para guardarla en SharePoint (avisos.json): lo justo para armar la fila de la campana. */
export function avisoDeFila(f){
  return {
    id: f.id, recibido: isoBogota(f.fecha), asunto: String(f.asunto || '').slice(0, 160), de: f.remitenteNombre || f.remitente || '', tipo: f.cls.tipo,
    procesos: (f.procesos || []).map(p => p.id), audiencia: f.cls.audiencia ? { fecha: f.cls.audiencia.fecha, hora: f.cls.audiencia.hora || '', cancelada: !!f.cls.audiencia.cancelada } : null,
    terminoDias: f.cls.terminoDias || 0, enlace: f.enlace || '',
  };
}
const DIAS_AVISO = 14;     // un correo avisa durante 14 días desde que llegó; después queda solo en la pestaña
const hoyLocal = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const diasEntre = (aISO, bISO) => { const f = s => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s || ''); return m ? Date.UTC(+m[1], +m[2] - 1, +m[3]) : null; }; const x = f(aISO), y = f(bISO); return x == null || y == null ? null : Math.round((y - x) / 86400000); };
const dmaTexto = iso => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso || ''); return m ? `${m[3]}/${m[2]}/${m[1]}` : ''; };

/**
 * Filas de la campana a partir de los avisos guardados. estados = { idCorreo: { estado, por, cuando } } (los atendidos o descartados no salen);
 * si la audiencia que cita el correo ya está en la lista de Audiencias del portal, tampoco avisa. → mismo formato que las demás filas de la campana.
 */
export function filasDeAvisosCorreo({ avisos, estados, procesos, audiencias, hoyISO = hoyLocal() }){
  const porId = new Map((procesos || []).map(p => [String(p.id), p]));
  const filas = [];
  (avisos || []).forEach(a => {
    if(!a || !a.id || (estados && estados[a.id])) return;
    const edad = diasEntre(a.recibido, hoyISO);
    if(edad != null && edad > DIAS_AVISO) return;
    const procs = (a.procesos || []).map(id => porId.get(String(id))).filter(Boolean);
    const p = procs[0] || null;
    const aud = a.audiencia && a.audiencia.fecha ? a.audiencia : null;
    if(aud && aud.fecha < hoyISO) return;     // la audiencia ya pasó
    if(aud && !aud.cancelada && procs.some(x => audienciaRegistrada(aud, (audiencias || []).filter(r => String(r.Proceso) === String(x.id))))) return;   // ya está en Audiencias
    let etiqueta, color, texto, fecha = a.recibido;
    if(aud){
      const falta = diasEntre(hoyISO, aud.fecha);
      etiqueta = aud.cancelada ? 'Audiencia cancelada' : 'Audiencia nueva';
      color = !aud.cancelada && falta != null && falta <= 3 ? 'rojo' : 'naranja';
      texto = (aud.cancelada ? 'El despacho canceló la audiencia del ' : 'El despacho informó una audiencia el ') + dmaTexto(aud.fecha) + (aud.hora ? ' a las ' + aud.hora : '') + '. Registrarla en Audiencias.';
      fecha = aud.fecha;
    }else if(a.terminoDias > 0){
      etiqueta = 'Término'; color = 'naranja';
      texto = 'El correo del despacho menciona un término de ' + a.terminoDias + ' días (verifique si son hábiles y desde cuándo corre). Registrarlo en Términos.';
    }else if(a.tipo === 'sentencia'){ etiqueta = 'Sentencia'; color = 'rojo'; texto = 'Llegó un correo de sentencia o fallo: ' + a.asunto; }
    else if(a.tipo === 'desistimiento'){ etiqueta = 'Desistimiento'; color = 'naranja'; texto = 'Llegó un correo sobre un desistimiento: ' + a.asunto; }
    else { etiqueta = 'Traslado'; color = 'naranja'; texto = 'Llegó un traslado del despacho: ' + a.asunto; }
    filas.push({
      clave: 'correos|' + a.id, tipo: 'correos', id: a.id, fecha, hora: '', radicado: (p && p.Radicado) || '', cliente: (p && p.Cliente) || '', responsable: (p && (p.AbogadoEncargado || p.Apoderado)) || '',
      vencido: false, color, etiqueta, texto, enlace: a.enlace || '',
    });
  });
  return filas.sort((x, y) => (x.color === y.color ? String(x.fecha).localeCompare(String(y.fecha)) : x.color === 'rojo' ? -1 : 1));
}

// ---------- Estados y avisos guardados en SharePoint (ADMINISTRACION/Correos) ----------
const DIAS_ESTADO = 120;
/** { idCorreo: { estado: 'atendido'|'descartado', por, cuando } } */
export async function leerEstadosCorreos(config){
  const e = await leerArchivoCorreos(config, 'estados.json').catch(() => null);
  return e && typeof e === 'object' && !Array.isArray(e) ? e : {};
}
/** Marca (estado 'atendido' | 'descartado') o reabre (estado null) un correo. Lee antes de escribir para no pisar lo que marcó otra persona. */
export async function marcarCorreo(config, id, estado, por){
  const actual = await leerEstadosCorreos(config);
  const sig = {};
  Object.entries(actual).forEach(([k, v]) => { if(v && v.cuando && (Date.now() - new Date(v.cuando).getTime()) < DIAS_ESTADO * 86400000) sig[k] = v; });
  if(estado) sig[id] = { estado, por: por || '', cuando: new Date().toISOString() }; else delete sig[id];
  await guardarArchivoCorreos(config, 'estados.json', sig);
  return sig;
}
/** { idCorreo: { proceso (id), por, cuando } }: correos asignados a mano a un proceso (ADMINISTRACION/Correos/asignaciones.json). */
export async function leerAsignacionesCorreos(config){
  const e = await leerArchivoCorreos(config, 'asignaciones.json').catch(() => null);
  return e && typeof e === 'object' && !Array.isArray(e) ? e : {};
}
export async function asignarCorreo(config, id, procesoId, por){
  const actual = await leerAsignacionesCorreos(config);
  const sig = {};
  Object.entries(actual).forEach(([k, v]) => { if(v && v.cuando && (Date.now() - new Date(v.cuando).getTime()) < 400 * 86400000) sig[k] = v; });
  if(procesoId != null && procesoId !== '') sig[id] = { proceso: procesoId, por: por || '', cuando: new Date().toISOString() }; else delete sig[id];
  await guardarArchivoCorreos(config, 'asignaciones.json', sig);
  return sig;
}
export async function leerAvisosCorreos(config){
  const c = await leerArchivoCorreos(config, 'avisos.json').catch(() => null);
  return c && Array.isArray(c.avisos) ? c : null;
}
/** Guarda los avisos nuevos junto con los anteriores que sigan vigentes (los nuevos mandan si el correo es el mismo). */
export async function guardarAvisosCorreos(config, nuevos, anteriores){
  const hoy = hoyLocal();
  const mapa = new Map();
  (anteriores || []).forEach(a => { const e = diasEntre(a.recibido, hoy); if(a && a.id && (e == null || e <= DIAS_AVISO)) mapa.set(a.id, a); });
  (nuevos || []).forEach(a => mapa.set(a.id, a));
  const avisos = [...mapa.values()];
  await guardarArchivoCorreos(config, 'avisos.json', { actualizado: new Date().toISOString(), avisos });
  return avisos;
}
/** Lee la bandeja SIN ventanas (solo con el permiso ya concedido), clasifica con la vista previa y guarda los avisos. Falla en silencio para quien no tenga acceso al buzón. */
export async function refrescarAvisosCorreos({ config, buzon, procesos, anteriores, dias = 7 }){
  const d = new Date(); d.setDate(d.getDate() - dias);
  const desde = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const lista = await leerCorreosBandeja(buzon, desde, 300, true);
  const asignaciones = await leerAsignacionesCorreos(config).catch(() => ({}));
  const nuevos = clasificarMensajes(lista, procesos, {}, {}, asignaciones).filter(esAvisable).map(avisoDeFila);
  return guardarAvisosCorreos(config, nuevos, anteriores);
}

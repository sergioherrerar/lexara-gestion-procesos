// Seguimiento de Tutelas (2026-12-01, mejoras aprobadas por el usuario): funciones puras para la lista (chips de vencimiento, filtros rápidos, búsqueda), los avisos al guardar, el
// informe de cumplimiento de contestaciones y la alerta diaria del correo de tutelas. Sin SharePoint ni pantalla: se prueban solas.
import { esDiaHabilJudicial } from './audienciasTerminos';
import { motivoDiaNoHabil, fechaLocalISO } from './vencimientoTutela';
import { vencimientoEfectivo } from './contestacionesEnviadas';

// Una tutela que venció hace más de 15 días sin contestar es imposible (se contesta o se pierde la oportunidad mucho antes): lo más viejo sin registro de contestación se asume contestado y no se marca como pendiente (2026-12-01, pedido del usuario).
export const DIAS_SEGUIMIENTO_TUTELAS = 15;
const dia = v => String(v || '').slice(0, 10);
const pad = n => String(n).padStart(2, '0');
const aISO = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const hoyISO = () => aISO(new Date());
export function sumarDiasISO(iso, n){
  const [y, m, d] = dia(iso).split('-').map(Number);
  return aISO(new Date(y, m - 1, d + n));
}
/** Días de calendario entre hoy y una fecha (negativo si ya pasó). null si no hay fecha. */
export function diasParaVencer(venc, hoy = hoyISO()){
  const v = dia(venc), h = dia(hoy);
  if(!/^\d{4}-\d{2}-\d{2}$/.test(v)) return null;
  return Math.round((Date.UTC(+v.slice(0, 4), +v.slice(5, 7) - 1, +v.slice(8, 10)) - Date.UTC(+h.slice(0, 4), +h.slice(5, 7) - 1, +h.slice(8, 10))) / 86400000);
}

/**
 * Chip del Vencimiento en la lista: { texto, tono: 'rojo' | 'naranja' | 'gris', dias } o null si no hay nada que decir.
 * `enviada`: ya se contestó (no se marca). `conocido`: ya se revisó Tutelas@ (si no, no se afirma que algo esté vencida: solo se avisa lo que viene).
 * Lo que venció hace más de `limiteDias` días queda fuera del seguimiento y no se marca.
 */
export function chipVencimiento(venc, { enviada = false, conocido = true, hoy = hoyISO(), limiteDias = DIAS_SEGUIMIENTO_TUTELAS } = {}){
  const d = diasParaVencer(venc, hoy);
  if(d == null || enviada) return null;
  if(d < 0){
    if(!conocido || -d > limiteDias) return null;
    return { texto: `Vencida hace ${-d} ${d === -1 ? 'día' : 'días'}`, tono: 'rojo', dias: d };
  }
  if(d === 0) return { texto: 'Vence hoy', tono: 'rojo', dias: 0 };
  if(d === 1) return { texto: 'Mañana', tono: 'naranja', dias: 1 };
  return { texto: `En ${d} días`, tono: d <= 3 ? 'naranja' : 'gris', dias: d };
}

/** Filtros rápidos de vencimiento. `enviada`: ya se contestó esa fila. */
export function coincideFiltroVencimiento(filtro, venc, { enviada = false, hoy = hoyISO() } = {}){
  if(!filtro || filtro === 'todas') return true;
  const d = diasParaVencer(venc, hoy);
  if(d == null) return false;
  if(filtro === 'hoy') return d === 0;
  if(filtro === 'semana'){ const [y, m, dd] = hoy.split('-').map(Number); const dow = new Date(y, m - 1, dd).getDay(); const hastaDomingo = dow === 0 ? 0 : 7 - dow; return d >= 0 && d <= hastaDomingo; }
  if(filtro === 'vencidas') return d < 0 && -d <= DIAS_SEGUIMIENTO_TUTELAS && !enviada;
  return true;
}

/** Texto en el que busca el cuadro de búsqueda: número, cliente, entidad y también el paciente, la cédula, el juzgado, el proceso, el abogado y el tema. */
export function textoBuscableTutela(t){
  return [t.NoTutela, t.Cliente, t.Entidad, t.Usuario, t.NoIdentificacion, t.Juzgado, t.Proceso, t.AbogadoRespuesta, t.Tema, t.TipoRespuesta, t.Ciudad].map(x => String(x ?? '')).join(' ').toLowerCase();
}
export const soloDigitos = v => String(v ?? '').replace(/\D/g, '');

/**
 * Avisos al guardar una tutela (no bloquean: la persona decide). `form` = lo que está en el formulario; `idActual` = id de la tutela que se edita (null si es nueva).
 */
export function avisosDeGuardado(form, tutelas, idActual){
  const avisos = [];
  const no = String(form.NoTutela ?? '').trim();
  const norm = s => String(s ?? '').trim().toLowerCase().replace(/\s+/g, ' ');
  if(no){
    const igual = (tutelas || []).find(x => x.id !== idActual && String(x.NoTutela ?? '').trim() === no && norm(x.Cliente) === norm(form.Cliente) && norm(x.TipoRespuesta) === norm(form.TipoRespuesta));
    if(igual) avisos.push(`Ya existe la tutela ${no} de ${igual.Cliente || 'ese cliente'} con tipo de respuesta «${igual.TipoRespuesta || '—'}»: puede ser un duplicado.`);
  }
  const faltan = [];
  if(!no) faltan.push('No. Tutela');
  if(!String(form.Cliente ?? '').trim()) faltan.push('Cliente');
  if(!String(form.Entidad ?? '').trim()) faltan.push('Entidad');
  if(!dia(form.FechaVencimiento)) faltan.push('Fecha Vencimiento');
  if(faltan.length) avisos.push('Falta: ' + faltan.join(', ') + '.');
  const noti = dia(form.FechaNotificacion), venc = dia(form.FechaVencimiento);
  if(noti && venc && venc < noti) avisos.push(`El vencimiento (${venc}) es anterior a la notificación (${noti}).`);
  if(venc){
    const motivo = motivoDiaNoHabil(venc);
    if(motivo) avisos.push(`El vencimiento ${venc} cae en ${motivo}: revise que la fecha sea la correcta.`);
  }
  return avisos;
}

/** Día hábil anterior a `hoy` (sin sábados, domingos ni festivos). */
export function diaHabilAnterior(hoy){
  let f = sumarDiasISO(hoy, -1);
  for(let i = 0; i < 15 && !esDiaHabilJudicial(f, false); i++) f = sumarDiasISO(f, -1);
  return f;
}

/**
 * Fila de la campana: «Enviar el correo de tutelas notificadas y con vencimiento» de cada día hábil. Aparece si hay tutelas notificadas el día hábil anterior o con vencimiento hoy,
 * y se quita cuando el correo ya salió de Tutelas@ (`enviadoHoy`) o con «Hecho» (`hechas`, por clave).
 */
export function filaCorreoTutelasDiario({ hoy, tutelas, enviadoHoy, hechas }){
  if(!esDiaHabilJudicial(hoy, false)) return null;
  const clave = 'diario:tutelas-correo:' + hoy;
  if(enviadoHoy || (hechas && hechas[clave])) return null;
  const ant = diaHabilAnterior(hoy);
  const nNot = (tutelas || []).filter(t => dia(t.FechaNotificacion) === ant).length;
  const nVen = (tutelas || []).filter(t => dia(t.FechaVencimiento) === hoy).length;
  if(!nNot && !nVen) return null;
  return {
    clave, tipo: 'diarios', fecha: hoy, hora: '', radicado: '', cliente: '', responsable: 'Soporte', esFijo: true, orden: 0, vencido: false, color: 'naranja', etiqueta: 'Hoy',
    texto: `Enviar el correo de tutelas: ${nNot} notificada${nNot === 1 ? '' : 's'} el ${ant.split('-').reverse().join('-')} y ${nVen} con vencimiento hoy`,
    donde: 'Informes → Tutelas → Informe diario → correo',
  };
}
/** ¿Alguno de los correos enviados hoy desde Tutelas@ es el informe diario? (`mensajes` = [{ asunto, fecha }], `hoy` = AAAA-MM-DD en Bogotá). */
export function correoDiarioEnviadoHoy(mensajes, hoy){
  return (mensajes || []).some(m => /^\s*notificaci[oó]n de tutelas del/i.test(m.asunto || '') && fechaLocalISO(m.fecha) === hoy);
}

// ---------- Cumplimiento de contestaciones ----------
const esSi = v => String(v ?? '').trim().toUpperCase() === 'SI';
/**
 * Una fila por tutela cuyo vencimiento cae en el año (y el mes, si se da `mes` 0-11): { t, venc, ef, fc, estado }.
 * estado: 'a-tiempo' (contestada hasta el vencimiento efectivo), 'tarde', 'sin-fecha' (marcada contestada pero sin fecha de contestación), 'vencida' (sin contestar, venció en los últimos 15 días), 'sin-registro' (venció hace más de 15 días y no quedó registrada: se asume contestada), 'pendiente'.
 * El vencimiento efectivo suma el día de plazo extra cuando ya se envió el aplazamiento del mismo número (ver vencimientoEfectivo).
 */
export function cumplimientoContestaciones(tutelas, { anio, mes = null }, hoy = hoyISO()){
  const filas = [];
  (tutelas || []).forEach(t => {
    const venc = dia(t.FechaVencimiento);
    if(!venc || Number(venc.slice(0, 4)) !== anio) return;
    if(mes != null && Number(venc.slice(5, 7)) - 1 !== mes) return;
    const ef = vencimientoEfectivo(t, tutelas, x => esSi(x.Contestada)).fecha || venc;
    const fcBruta = String(t.FechaContestacion || '');
    const fc = fcBruta.length > 10 ? (fechaLocalISO(fcBruta) || dia(fcBruta)) : dia(fcBruta);
    let estado;
    if(esSi(t.Contestada)) estado = !fc ? 'sin-fecha' : (fc <= ef ? 'a-tiempo' : 'tarde');
    else estado = ef >= hoy ? 'pendiente' : (diasParaVencer(ef, hoy) < -DIAS_SEGUIMIENTO_TUTELAS ? 'sin-registro' : 'vencida');   // 'sin-registro': venció hace más de 15 días y no quedó registrada la contestación
    filas.push({ t, venc, ef, fc, estado });
  });
  return filas;
}
/** Agrupa las filas por 'Entidad' o 'Cliente': [{ nombre, total, aTiempo, tarde, sinFecha, vencida, pendiente, pct }] (pct: % a tiempo de las ya resueltas o vencidas; null si no hay ninguna). */
export function agruparCumplimiento(filas, por = 'Cliente'){
  const m = new Map();
  filas.forEach(f => {
    const nombre = String(f.t[por] || '').trim() || '(sin ' + por.toLowerCase() + ')';
    if(!m.has(nombre)) m.set(nombre, { nombre, total: 0, aTiempo: 0, tarde: 0, sinFecha: 0, vencida: 0, pendiente: 0 });
    const g = m.get(nombre);
    g.total++;
    if(f.estado === 'a-tiempo') g.aTiempo++; else if(f.estado === 'tarde') g.tarde++; else if(f.estado === 'sin-fecha' || f.estado === 'sin-registro') g.sinFecha++; else if(f.estado === 'vencida') g.vencida++; else g.pendiente++;
  });
  const lista = [...m.values()].map(g => { const base = g.aTiempo + g.tarde + g.vencida; return { ...g, pct: base ? g.aTiempo / base : null }; });
  return lista.sort((a, b) => b.total - a.total || a.nombre.localeCompare(b.nombre));
}
export function totalCumplimiento(grupos){
  const t = grupos.reduce((s, g) => ({ total: s.total + g.total, aTiempo: s.aTiempo + g.aTiempo, tarde: s.tarde + g.tarde, sinFecha: s.sinFecha + g.sinFecha, vencida: s.vencida + g.vencida, pendiente: s.pendiente + g.pendiente }), { total: 0, aTiempo: 0, tarde: 0, sinFecha: 0, vencida: 0, pendiente: 0 });
  const base = t.aTiempo + t.tarde + t.vencida;
  return { nombre: 'Total', ...t, pct: base ? t.aTiempo / base : null };
}

// Alertas dentro de la ficha del proceso (2026-11-30, pedido del usuario): lo que un abogado querría que el portal le avise al abrir la pestaña «Rama Judicial».
// Son funciones puras sobre las actuaciones que ya trajo la Rama y los datos del portal; nada se escribe.
import { resumenDeActuaciones, clasificarActuacion, audienciaRegistrada, terminoRegistrado } from './ramaResumen';
import { actualizacionDesdeRama, esDeTramite, fechaDMA, yaEstaEnHistorico } from './ramaJudicial';
import { renglonesDelHistorico, estadoDesdeHistorico } from './historicoOrden';
import { estadoComoTexto } from './graph';

const iso = v => String(v || '').slice(0, 10);
function diasEntre(desdeISO, hastaISO){
  const p = s => { const [a, m, d] = iso(s).split('-').map(Number); return Date.UTC(a, (m || 1) - 1, d || 1); };
  return Math.round((p(hastaISO) - p(desdeISO)) / 86400000);
}
const terminado = proceso => /termin/i.test(String(proceso && proceso.EstadoVT || ''));

const PALABRAS_VACIAS = new Set(['de', 'del', 'la', 'las', 'los', 'el', 'por', 'para', 'con', 'que', 'una', 'uno', 'sin', 'por']);
const normT = s => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();
const tokensDe = s => new Set(normT(s).split(' ').filter(w => w.length > 2 && !PALABRAS_VACIAS.has(w)));
function isoDeRenglon(texto){
  const m = /^\s*(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})(?!\d)/.exec(texto);
  return m ? m[3] + '-' + String(m[2]).padStart(2, '0') + '-' + String(m[1]).padStart(2, '0') : '';
}
/**
 * ¿El Histórico ya trae la ÚLTIMA actuación de fondo de la Rama? Igual (misma fecha y nombre) o MUY parecida (misma fecha, o la de su registro, y la mayoría de las palabras en común).
 * → { actualizada: bool, ultima: { fecha, nombre } | null }
 */
export function ultimaActuacionEnHistorico(acts, historico){
  const fondo = (acts || []).filter(a => !esDeTramite(a) && a.fecha)
    .slice().sort((a, b) => iso(b.fecha).localeCompare(iso(a.fecha)) || (b.consecutivo || 0) - (a.consecutivo || 0));
  const u = fondo[0];
  if(!u) return { actualizada: false, ultima: null };
  const ultima = { fecha: iso(u.fecha), nombre: String(u.actuacion || '').trim() };
  if(yaEstaEnHistorico(u, historico)) return { actualizada: true, ultima };
  const dias = new Set([iso(u.fecha), iso(u.registro)].filter(Boolean));
  const A = tokensDe(u.actuacion);
  const parecida = renglonesDelHistorico(historico).some(r => {
    if(!dias.has(isoDeRenglon(r.texto))) return false;
    const B = tokensDe(r.texto.replace(/^\s*\d{1,2}[-/.]\d{1,2}[-/.]\d{4}/, ''));
    if(!A.size || !B.size) return false;
    let comunes = 0; A.forEach(w => { if(B.has(w)) comunes++; });
    // muy parecida: la mitad de las palabras del más largo coinciden, o al menos 2 palabras y la mitad de las del más corto (el Histórico suele resumir la actuación)
    return comunes / Math.max(A.size, B.size) >= 0.5 || (comunes >= 2 && comunes / Math.min(A.size, B.size) >= 0.5);
  });
  return { actualizada: parecida, ultima };
}

/**
 * → [{ id, nivel: 'alta' | 'media' | 'info', texto, accion?: 'impulso' | 'actualizar' | 'rdl' }], las más urgentes primero.
 * rdl: { cargado: bool, entry: { drive, fechas[] } | null } (lo que RDL reportó de este proceso en sus informes; cargado=false si aún no se leyeron).
 */
export function calcularAlertas({ acts, proceso, audiencias, terminos, hoy, historico, estadoActual, fechaEstado, rdl }){
  const alertas = [];
  if(!acts || !acts.length || terminado(proceso)) return alertas;
  const r = resumenDeActuaciones(acts, hoy);

  // 1. Sin movimiento o esperando decisión mucho tiempo → impulso procesal
  const sinMov = r.ultima ? diasEntre(r.ultima.fecha, hoy) : 0;
  if(sinMov > 180){
    alertas.push({ id: 'sinMovimiento', nivel: 'alta', accion: 'impulso', texto: 'Sin movimiento hace ' + (sinMov >= 730 ? Math.floor(sinMov / 365) + ' años' : Math.floor(sinMov / 30) + ' meses') + ' (última actuación: ' + r.ultima.nombre + ', ' + fechaDMA(r.ultima.fecha) + '). Conviene presentar un impulso procesal.' });
  }else if(r.alDespacho && r.alDespacho.hace > 45){
    alertas.push({ id: 'alDespacho', nivel: 'media', accion: 'impulso', texto: 'Está «al despacho» hace ' + r.alDespacho.hace + ' días (desde ' + fechaDMA(r.alDespacho.fecha) + '): espera decisión del juez. Se puede pedir impulso.' });
  }

  // 2. Audiencia de la Rama frente a la del portal
  if(r.audiencia){
    const futurasPortal = (audiencias || []).map(a => iso(a.FechaAudiencia)).filter(f => f && f >= hoy);
    if(!audienciaRegistrada(r.audiencia, audiencias)){
      alertas.push(futurasPortal.length
        ? { id: 'audienciaDistinta', nivel: 'alta', texto: 'La Rama dice audiencia el ' + fechaDMA(r.audiencia.fecha) + (r.audiencia.hora ? ' a las ' + r.audiencia.hora : '') + ', pero en Audiencias del portal figura ' + [...new Set(futurasPortal)].map(fechaDMA).join(' y ') + '. Verifique cuál es la correcta.' }
        : { id: 'audienciaSinRegistrar', nivel: 'media', texto: 'La Rama cita una audiencia el ' + fechaDMA(r.audiencia.fecha) + (r.audiencia.hora ? ' a las ' + r.audiencia.hora : '') + ' que aún no está en Audiencias del portal.' });
    }
    if(r.audiencia.posibleCambio) alertas.push({ id: 'audienciaPosibleCambio', nivel: 'alta', texto: 'Hay una actuación posterior que habla de aplazar o cambiar la audiencia del ' + fechaDMA(r.audiencia.fecha) + ': verifique la fecha.' });
  }

  // 3. Términos que corren y no están registrados
  (r.terminos || []).slice(0, 3).forEach((t, i) => {
    if(!terminoRegistrado(t, terminos)) alertas.push({ id: 'termino' + i, nivel: t.restantes !== undefined && t.restantes <= 5 ? 'alta' : 'media', texto: 'Corre un término que finaliza el ' + fechaDMA(t.finaliza) + ' (' + t.actuacion + ') y no está en Términos del portal.' });
  });

  // 4. Histórico / Estado desactualizados frente a la Rama
  try{
    const u = actualizacionDesdeRama(acts, historico, fechaEstado, estadoActual);
    const alDia = ultimaActuacionEnHistorico(acts, historico);
    if(u.nuevas.length && !alDia.actualizada){
      const ult = u.nuevas[u.nuevas.length - 1];
      alertas.push({ id: 'historico', nivel: 'media', accion: 'actualizar', texto: 'La Rama tiene ' + (u.nuevas.length === 1 ? '1 actuación nueva' : u.nuevas.length + ' actuaciones nuevas') + ' que no están en el Histórico (la más reciente, del ' + fechaDMA(iso(ult.fecha)) + ').' });
    }
    // El Estado y su fecha deben ser las 4 últimas actuaciones del Histórico
    const e = estadoDesdeHistorico(historico, hoy);
    if(e && (normT(estadoComoTexto(estadoActual)) !== normT(e.estado) || iso(fechaEstado) !== e.fecha)){
      alertas.push({ id: 'estadoHistorico', nivel: 'info', accion: 'estadoHistorico', texto: 'El Estado y la Fecha último estado no coinciden con las 4 últimas actuaciones del Histórico (se actualizan solos al guardar el Histórico, o con el botón).' });
    }
  }catch(e){ /* sin esa alerta */ }

  // 5. Lo que RDL no ha reportado (solo si ya se leyeron sus informes)
  if(rdl && rdl.cargado){
    if(!rdl.entry){
      alertas.push({ id: 'rdlSinProceso', nivel: 'media', texto: 'RDL no ha incluido este proceso en sus informes de los últimos 120 días.' });
    }else{
      const reportadas = new Set(rdl.entry.fechas || []);
      const sinReportar = acts.filter(a => !esDeTramite(a) && clasificarActuacion(a).importante && diasEntre(iso(a.fecha), hoy) >= 3 && diasEntre(iso(a.fecha), hoy) <= 45 && !reportadas.has(iso(a.fecha)));
      sinReportar.slice(0, 3).forEach((a, i) => alertas.push({ id: 'rdl' + i, nivel: 'media', texto: 'RDL no ha reportado la actuación «' + a.actuacion + '» del ' + fechaDMA(iso(a.fecha)) + '.' }));
    }
  }
  const orden = { alta: 0, media: 1, info: 2 };
  return alertas.sort((a, b) => orden[a.nivel] - orden[b.nivel]);
}

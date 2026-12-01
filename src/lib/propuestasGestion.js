// Gestión de las propuestas de servicios (2026-12-01, mejoras aprobadas): honorarios sugeridos por cliente, equivalente en pesos, resumen mensual, seguimiento de las que no han recibido respuesta y solicitudes ya
// respondidas. Funciones puras, sin red. `lista` = las propuestas guardadas (ADMINISTRACION/Propuestas/_datos).
import { normCliente } from './propuestasAceptadas.js';
import { smmlvDelAnio } from './etapasPorCobrar.js';

const iso = v => String(v || '').slice(0, 10);
const diasEntre = (a, b) => { const f = s => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s || ''); return m ? Date.UTC(+m[1], +m[2] - 1, +m[3]) : null; }; const x = f(a), y = f(b); return x == null || y == null ? null : Math.round((y - x) / 86400000); };
const hoyLocal = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const numero = v => Number(String(v == null ? '' : v).replace(',', '.')) || 0;
/** Total de salarios de una propuesta (suma de sus etapas). */
export const salariosDe = p => (Array.isArray(p && p.honorarios) ? p.honorarios : []).reduce((s, h) => s + numero(h.salarios), 0);
const aceptada = p => p && (p.estado === 'aceptada' || p.estado === 'proceso-creado');

/**
 * Los honorarios de la última propuesta del mismo cliente (de preferencia una aceptada): { p, honorarios } o null. Compara el nombre sin tildes ni «S.A.S.».
 * `nombres`: los nombres con que se puede llamar al cliente (entidad, cliente del portal).
 */
export function honorariosSugeridos(lista, nombres){
  const claves = (nombres || []).map(normCliente).filter(Boolean);
  if(!claves.length) return null;
  const mias = (lista || []).filter(p => p.estado !== 'reemplazada' && Array.isArray(p.honorarios) && p.honorarios.length && [p.entidad, p.cliente].map(normCliente).some(c => c && claves.includes(c)));
  if(!mias.length) return null;
  const orden = (a, b) => (aceptada(b) ? 1 : 0) - (aceptada(a) ? 1 : 0) || iso(b.fecha).localeCompare(iso(a.fecha));
  const p = mias.slice().sort(orden)[0];
  return { p, honorarios: p.honorarios };
}

/** Equivalente en pesos de un número de salarios mínimos del año de la carta: { valor (salario mínimo), pesos } o null si no se conoce el salario de ese año. */
export function pesosDeSalarios(salarios, fechaISO, parametros){
  const anio = Number(iso(fechaISO).slice(0, 4)) || new Date().getFullYear();
  const { valor } = smmlvDelAnio(parametros, anio);
  return valor > 0 ? { valor, pesos: Math.round(numero(salarios) * valor), anio } : null;
}

/** Resumen por mes de envío: [{ mes, enviadas, aceptadas, tasa (%), diasPromedio (hasta la aceptación), salariosPropuestos, salariosAceptados }], de la más reciente a la más antigua. */
export function resumenPropuestas(lista){
  const meses = new Map();
  (lista || []).filter(p => p.estado !== 'reemplazada').forEach(p => {
    const mes = iso(p.fecha).slice(0, 7);
    if(!mes) return;
    if(!meses.has(mes)) meses.set(mes, { mes, enviadas: 0, aceptadas: 0, dias: [], salariosPropuestos: 0, salariosAceptados: 0 });
    const m = meses.get(mes);
    m.enviadas++; m.salariosPropuestos += salariosDe(p);
    if(aceptada(p)){
      m.aceptadas++; m.salariosAceptados += salariosDe(p);
      const d = diasEntre(iso(p.fecha), iso(p.aceptadaEl)); if(d != null && d >= 0) m.dias.push(d);
    }
  });
  return [...meses.values()].map(m => ({ mes: m.mes, enviadas: m.enviadas, aceptadas: m.aceptadas, tasa: m.enviadas ? Math.round(m.aceptadas / m.enviadas * 100) : 0,
    diasPromedio: m.dias.length ? Math.round(m.dias.reduce((a, b) => a + b, 0) / m.dias.length) : null, salariosPropuestos: m.salariosPropuestos, salariosAceptados: m.salariosAceptados })).sort((a, b) => b.mes.localeCompare(a.mes));
}

/** Propuestas enviadas (estado «creada») que llevan 7 días o más sin respuesta: [{ p, dias, nivel: 'revisar' (7+) | 'urgente' (15+) }], las más viejas primero. */
export function seguimientoDePropuestas(lista, hoy = hoyLocal()){
  const salida = [];
  (lista || []).forEach(p => {
    if(p.estado !== 'creada' && p.estado) return;
    const dias = diasEntre(iso((p.seguimientos || []).slice(-1)[0] || p.creadoEn || p.fecha), hoy);   // si ya se hizo un seguimiento, se cuenta desde ese
    if(dias == null || dias < 7) return;
    salida.push({ p, dias, nivel: dias >= 15 ? 'urgente' : 'revisar' });
  });
  return salida.sort((a, b) => b.dias - a.dias);
}

/** ¿Esa solicitud (correo) ya tiene una propuesta? Por el hilo del correo (conversación) o por el id del correo guardado al crear la propuesta. */
export function solicitudRespondida(correo, lista){
  return (lista || []).some(p => p.estado !== 'reemplazada' && ((p.solicitudId && p.solicitudId === correo.id) || (correo.conversacion && p.conversacion && p.conversacion === correo.conversacion)));
}

/** Filas de la campana: «Seguimiento» (7 días o más sin respuesta; rojo desde 15) y «Cliente respondió» (respondió pero no parece una aceptación; las aceptaciones ya salen como «Confirmar aceptación»). */
export function filasSeguimientoCampana({ lista, hoyISO = hoyLocal() }){
  const nombre = p => p.etiqueta || p.numero;
  const cliente = p => p.entidad || p.cliente || '';
  const filas = seguimientoDePropuestas(lista, hoyISO).map(({ p, dias, nivel }) => ({
    clave: 'propuestas|seguimiento|' + p.numero, tipo: 'propuestas', fecha: iso(p.creadoEn || p.fecha), hora: '', radicado: '', cliente: cliente(p), responsable: '', vencido: false,
    color: nivel === 'urgente' ? 'rojo' : 'naranja', etiqueta: 'Seguimiento',
    texto: 'La propuesta ' + nombre(p) + ' lleva ' + dias + ' días sin respuesta del cliente: haga el seguimiento (Administración → Propuesta de servicios → Propuestas enviadas → «Borrador de seguimiento»).',
  }));
  (lista || []).filter(p => p.estado === 'respondida' && p.respuesta && p.respuesta.tipo !== 'aceptacion').forEach(p => filas.push({
    clave: 'propuestas|respondio|' + p.numero, tipo: 'propuestas', fecha: iso(p.respuesta.fecha) || hoyISO, hora: '', radicado: '', cliente: cliente(p), responsable: '', vencido: false, color: 'naranja', etiqueta: 'Cliente respondió',
    texto: 'El cliente respondió a la propuesta ' + nombre(p) + ' (' + (p.respuesta.de || '') + '): revise el correo y decida si es una aceptación o hay que contestarle.',
  }));
  return filas;
}

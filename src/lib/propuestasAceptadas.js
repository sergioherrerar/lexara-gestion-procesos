// «Propuestas aceptadas» (2026-12-01): funciones puras para clasificar las propuestas de servicios (por crear proceso, por confirmar, ya convertidas), reconocer si el proceso ya existe en el portal, cruzar el
// cliente con tolerancia y armar los avisos de la campana. Sin red.
const sinTildes = s => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
const SUFIJOS = /\b(s ?a ?s|s ?a|ltda|limitada|cia|s ?en ?c|e ?s ?p)\b/g;
/** Nombre de un cliente sin tildes, mayúsculas, puntuación ni sufijos legales («S.A.S.», «Ltda.»), para compararlo con tolerancia. */
export function normCliente(s){
  return sinTildes(s).replace(/[^a-z0-9ñ ]+/g, ' ').replace(SUFIJOS, ' ').replace(/\s+/g, ' ').trim();
}
const nombreDe = c => c && (c.RazonSocial || c.Nombre || '');
/** El cliente (de la lista de Clientes) al que se refiere la propuesta: igual sin tildes ni sufijos; si no, el único que contiene al otro (mínimo 6 letras). null si no hay o hay duda. */
export function buscarClienteDePropuesta(p, clientes){
  const objetivo = normCliente(p && p.cliente);
  if(!objetivo) return null;
  const lista = (clientes || []).filter(c => normCliente(nombreDe(c)));
  const exacto = lista.filter(c => normCliente(nombreDe(c)) === objetivo);
  if(exacto.length) return exacto[0];
  if(objetivo.length < 6) return null;
  const parecidos = lista.filter(c => { const n = normCliente(nombreDe(c)); return n.length >= 6 && (n.includes(objetivo) || objetivo.includes(n)); });
  return parecidos.length === 1 ? parecidos[0] : null;
}

const digitos = v => String(v || '').replace(/\D/g, '');
/** El proceso del portal que ya tiene el número de la propuesta, o null. Por número completo (21 dígitos) o, si no, por número corto único del mismo cliente. */
export function procesoExistenteDePropuesta(p, procesos){
  const rad = digitos(p && p.numeroProceso);
  if(rad.length < 21) return null;
  const c21 = rad.slice(0, 21);
  const completos = v => String(v || '').split(/\s+/).map(digitos).filter(d => d.length >= 21).map(d => d.slice(0, 21));
  const porCompleto = (procesos || []).find(x => completos(x.NoCompleto).includes(c21) || completos(x.HistoricoNumerosCompletos).includes(c21));
  if(porCompleto) return porCompleto;
  const corto = rad.length === 23 ? rad.slice(12, 16) + '-' + rad.slice(16, 21) : '';
  if(!corto) return null;
  const cli = normCliente(p.cliente);
  const mismos = (procesos || []).filter(x => x.Radicado === corto && (!cli || normCliente(x.Cliente) === cli));
  return mismos.length === 1 ? mismos[0] : null;
}

const diasEntre = (aISO, bISO) => { const f = s => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s || ''); return m ? Date.UTC(+m[1], +m[2] - 1, +m[3]) : null; }; const x = f(aISO), y = f(bISO); return x == null || y == null ? null : Math.round((y - x) / 86400000); };
const hoyLocal = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
/** Total de salarios de los honorarios de la propuesta y su cantidad de etapas: { salarios, etapas }. */
export function resumenHonorarios(p){
  const h = Array.isArray(p && p.honorarios) ? p.honorarios : [];
  const filas = h.map(x => ({ etapa: String(x.etapa || '').trim(), v: Number(String(x.salarios || '').replace(',', '.')) })).filter(x => x.etapa && x.v > 0);
  return { salarios: filas.reduce((s, x) => s + x.v, 0), etapas: filas.length, filas };
}

/**
 * Clasifica las propuestas: porCrear (aceptadas sin proceso en el portal), yaExiste (aceptadas cuyo proceso ya está en el portal pero la propuesta no se cerró), porConfirmar (el cliente respondió con una aceptación y Gerencia no la
 * ha confirmado) y convertidas (proceso creado). Cada ítem: { p, existente, dias (desde que se aceptó), honorarios }.
 */
export function clasificarPropuestas(lista, procesos, hoyISO = hoyLocal()){
  const salida = { porCrear: [], yaExiste: [], porConfirmar: [], convertidas: [] };
  (lista || []).forEach(p => {
    const existente = procesoExistenteDePropuesta(p, procesos);
    const dias = diasEntre(String(p.aceptadaEl || p.respuesta?.fecha || '').slice(0, 10), hoyISO);
    const item = { p, existente, dias, honorarios: resumenHonorarios(p) };
    if(p.estado === 'proceso-creado') salida.convertidas.push(item);
    else if(p.estado === 'aceptada') (existente ? salida.yaExiste : salida.porCrear).push(item);
    else if(p.estado === 'respondida' && p.respuesta && p.respuesta.tipo === 'aceptacion') salida.porConfirmar.push(item);
  });
  const masViejaPrimero = (a, b) => (b.dias == null ? -1 : b.dias) - (a.dias == null ? -1 : a.dias);
  salida.porCrear.sort(masViejaPrimero); salida.yaExiste.sort(masViejaPrimero); salida.porConfirmar.sort(masViejaPrimero);
  salida.convertidas.sort((a, b) => String(b.p.procesoCreado || '').localeCompare(String(a.p.procesoCreado || '')));
  return salida;
}

/** Filas de la campana: «Crear proceso» (aceptada sin proceso) y «Por confirmar» (parece aceptación). verConfirmar: solo Soporte y quienes ven al equipo. → mismo formato que las demás filas. */
export function filasPropuestasCampana({ lista, procesos, hoyISO = hoyLocal(), verConfirmar }){
  const c = clasificarPropuestas(lista, procesos, hoyISO);
  const filas = [];
  const nombre = p => p.etiqueta || p.numero;
  c.porCrear.forEach(({ p, dias }) => filas.push({
    clave: 'propuestas|crear|' + p.numero, tipo: 'propuestas', fecha: String(p.aceptadaEl || '').slice(0, 10) || hoyISO, hora: '', radicado: p.numeroProceso ? String(p.numeroProceso).slice(0, 30) : '', cliente: p.entidad || p.cliente || '', responsable: '',
    vencido: dias != null && dias > 14, color: dias != null && dias > 7 ? 'rojo' : 'naranja', etiqueta: 'Crear proceso',
    texto: 'La propuesta ' + nombre(p) + ' fue aceptada' + (dias != null ? ' hace ' + dias + (dias === 1 ? ' día' : ' días') : '') + ' y todavía no tiene proceso: Informes → Propuestas aceptadas → «Crear proceso».',
  }));
  if(verConfirmar) c.porConfirmar.forEach(({ p, dias }) => filas.push({
    clave: 'propuestas|confirmar|' + p.numero, tipo: 'propuestas', fecha: String((p.respuesta && p.respuesta.fecha) || p.creadoEn || p.fecha || '').slice(0, 10) || hoyISO, hora: '', radicado: '', cliente: p.entidad || p.cliente || '', responsable: '',
    vencido: false, color: 'naranja', etiqueta: 'Confirmar aceptación',
    texto: 'El cliente parece haber aceptado la propuesta ' + nombre(p) + (dias != null ? ' (hace ' + dias + ' días)' : '') + ': confírmela en Administración → Propuesta de servicios para poder crear el proceso.',
  }));
  return filas.sort((a, b) => (a.color === b.color ? String(a.fecha).localeCompare(String(b.fecha)) : a.color === 'rojo' ? -1 : 1));
}

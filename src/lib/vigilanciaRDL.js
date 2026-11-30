// «Vigilancia RDL» (2026-12-01): orquestación de la comparación mensual (informes diarios de RDL contra la Rama), guardado de cada resultado en SharePoint (ADMINISTRACION/RDL), memoria de reclamos, calificación del mes,
// historial y filas de la campana. Lo que se guarda es lo CRUDO (informes parseados y actuaciones del mes de la Rama): el resultado se vuelve a calcular al abrir, así siempre refleja los procesos actuales del portal.
import { consultarRama, numerosDelProceso, radicadosDelProceso } from './ramaJudicial';
import { resumenesDeLote } from './novedadesRama';
import { parsearInformeRDL, compararCobertura, rangoDelMes, c21De } from './coberturaRDL';
import { compararConProcesos } from './revisionProcesos';
import { refinarRevision } from './cruceRDL';
import { hoyISO } from './ramaResumen';
import { leerInformesRDL, leerArchivoRDL, guardarArchivoRDL } from './graph';

const iso = v => String(v || '').slice(0, 10);
const sinTildes = s => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
const slug = s => sinTildes(s).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40);
const dma = f => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(f || ''); return m ? `${m[3]}/${m[2]}/${m[1]}` : ''; };
const esVigente = p => String(p.EstadoVT || '').trim().toUpperCase() === 'VIGENTE';

/** Los números de 21 dígitos de un proceso: el principal primero y luego los del histórico. */
export function c21sDeProceso(p){
  const t = radicadosDelProceso(p).map(c21De).filter(Boolean);
  const pr = c21De(numerosDelProceso(p).principal);
  return pr ? [pr, ...t.filter(x => x !== pr)] : t;
}
/** Procesos vigentes con número completo (23 dígitos), uno por expediente: [{ k (21 dígitos), rad }]. */
export function objetivosRama(procesos){
  const salida = []; const vistos = new Set();
  (procesos || []).filter(esVigente).forEach(p => { const rad = numerosDelProceso(p).principal; const k = c21De(rad); if(rad && rad.length === 23 && k && !vistos.has(k)){ vistos.add(k); salida.push({ k, rad }); } });
  return salida;
}

// ---------- ejecutar la comparación ----------
let enCurso = false;
export const vigilanciaEnCurso = () => enCurso;
const oyentes = new Set();
/** Para que la pestaña se entere cuando la comparación diaria (en segundo plano) guarda un resultado nuevo. */
export function suscribirVigilancia(fn){ oyentes.add(fn); return () => { oyentes.delete(fn); }; }

const recortarActuaciones = (acts, desde) => (acts || []).filter(a => iso(a.fecha) >= desde).map(a => ({ fecha: iso(a.fecha), actuacion: a.actuacion, anotacion: String(a.anotacion || '').slice(0, 300) }));
const recortarInformes = informes => informes.map(i => ({ recibido: i.recibido, filas: i.filas.map(f => ({
  c21: f.c21, radicado: f.radicado, consecutivo: f.consecutivo, despacho: f.despacho, demandante: f.demandante, demandado: f.demandado, apoderado: f.apoderado,
  actuaciones: (f.actuaciones || []).map(a => ({ fecha: a.fecha, titulo: a.titulo })), registro: f.registro, drive: f.drive, recibido: f.recibido })) }));

/**
 * Lee los informes de RDL del mes y las actuaciones del mes de la Rama de cada proceso vigente. Para no consultar todo, primero pide a la Rama la fecha de la última actuación de cada proceso (por lotes de 20):
 * los que no se han movido desde antes del mes no se consultan a fondo. → { mes, actualizado, rango, informes, mapa, fallos: [{ k, rad }], cancelado }
 * Con soloFallos + previo solo se reintentan los procesos que fallaron la vez anterior. silencioso: sin ventanitas de permisos (comparación diaria en segundo plano).
 */
export async function ejecutarVigilancia({ procesos, buzon, url, mes, liveMode, silencioso = false, previo = null, soloFallos = false, onFase, onProgreso, cancelar }){
  if(enCurso) throw new Error('Ya hay una comparación en marcha.');
  enCurso = true;
  try{
    const hoy = hoyISO();
    const [anio, m] = mes.split('-').map(Number);
    const rango = rangoDelMes(anio, m, hoy);
    onFase?.('correos');
    let informes = [];
    if(liveMode){
      const crudos = await leerInformesRDL(buzon, rango.ini, undefined, silencioso);
      informes = crudos.filter(i => i.recibido >= rango.ini).map(i => ({ recibido: i.recibido, filas: parsearInformeRDL(i.html, i.recibido) }));
      if(!informes.length) throw new Error(`No encontré informes de RDL en ${buzon} desde ${dma(rango.ini)}. Revise el buzón o el mes.`);
    }
    onFase?.('rama');
    const todos = objetivosRama(procesos);
    const mapa = soloFallos && previo ? { ...(previo.mapa || {}) } : {};
    const objetivos = soloFallos && previo ? (previo.fallos || []).map(x => todos.find(o => o.k === x.k)).filter(Boolean) : todos;
    onProgreso?.({ hecho: 0, total: objetivos.length });
    let hechos = 0;
    if(liveMode && url){
      // 1) la fecha de la última actuación de cada uno, por lotes: si fue antes del mes, no tuvo movimiento y no hace falta consultarlo a fondo
      const aFondo = [];
      const lotes = []; for(let i = 0; i < objetivos.length; i += 20) lotes.push(objetivos.slice(i, i + 20));
      let li = 0;
      await Promise.all(Array.from({ length: silencioso ? 1 : 2 }, async () => {
        while(li < lotes.length && !(cancelar && cancelar.current)){
          const lote = lotes[li++];
          const res = await resumenesDeLote(url, lote.map(o => o.rad)).catch(() => ({}));
          lote.forEach(o => {
            const r = res && res[o.rad];
            if(r && r.ok && !r.sinProceso && r.fechaUltimaActuacion && iso(r.fechaUltimaActuacion) < rango.ini){ mapa[o.k] = []; hechos++; }
            else aFondo.push(o);
          });
          onProgreso?.({ hecho: hechos, total: objetivos.length });
        }
      }));
      // 2) consulta a fondo de los que sí tuvieron movimiento (o no se pudo saber)
      let idx = 0;
      await Promise.all(Array.from({ length: silencioso ? 2 : 3 }, async () => {
        while(idx < aFondo.length && !(cancelar && cancelar.current)){
          const o = aFondo[idx++];
          try{ const d = await consultarRama(url, o.rad, { paginas: 1 }); const pr = d.procesos && d.procesos[0]; if(pr) mapa[o.k] = recortarActuaciones(pr.actuaciones, rango.ini); }
          catch(e){ /* queda como fallido */ }
          hechos++; onProgreso?.({ hecho: hechos, total: objetivos.length });
        }
      }));
    }else{
      // Demo: unas actuaciones de ejemplo para ver la pantalla
      objetivos.slice(0, 3).forEach((o, i) => { mapa[o.k] = [{ fecha: `${rango.ini.slice(0, 8)}0${i + 2}`, actuacion: i === 1 ? 'SENTENCIA' : 'AUTO REQUIERE', anotacion: '' }]; });
    }
    const fallos = (liveMode && url) ? objetivos.filter(o => mapa[o.k] === undefined).map(o => ({ k: o.k, rad: o.rad })) : [];
    return { mes, actualizado: new Date().toISOString(), rango, informes: recortarInformes(informes), mapa, fallos, cancelado: !!(cancelar && cancelar.current) };
  }finally{ enCurso = false; }
}

/** Vuelve a calcular el resultado a partir de lo guardado y de los procesos de hoy. */
export function calcularVigilancia(doc, { procesos, filasExcel }){
  const R = compararCobertura({ informes: doc.informes || [], procesos, actuacionesRama: doc.mapa || {}, filasExcel, mes: { ini: doc.rango.ini, fin: doc.rango.hasta }, hoy: hoyISO(), gracia: 2, c21sProceso: c21sDeProceso });
  R.rango = doc.rango;
  return R;
}
export const calcularRevision = (filasExcel, procesos) => (filasExcel && filasExcel.length ? refinarRevision(compararConProcesos(filasExcel, procesos), procesos) : null);

// ---------- calificación del mes e historial ----------
/** { total, pct, color }: de las actuaciones importantes del mes, qué porcentaje reportó RDL a tiempo. */
export function calificacionDeMes(R){
  const S = R.resumen;
  const total = S.reportadas + S.tardias + S.noReportadas;
  const pct = total ? Math.round(S.reportadas / total * 100) : null;
  return { total, pct, color: pct == null ? 'gris' : pct >= 90 ? 'verde' : pct >= 70 ? 'naranja' : 'rojo' };
}
export function entradaHistorial(R, revision){
  const S = R.resumen, c = calificacionDeMes(R);
  return { pct: c.pct, total: c.total, reportadas: S.reportadas, tardias: S.tardias, noReportadas: S.noReportadas, sinNovedad: S.sinNovedadRDL, terminadosQueCobra: S.terminadosQueReporta + (revision ? revision.terminados.length : 0), fecha: new Date().toISOString() };
}

// ---------- reclamos: qué ya se le reclamó a RDL ----------
export const ESTADOS_RECLAMO = [['', 'Pendiente'], ['reclamado', 'Reclamado a RDL'], ['respondio', 'RDL respondió'], ['resuelto', 'Resuelto']];
export const claveHallazgo = {
  noReportada: f => `nr|${f.c21}|${f.fecha}|${slug(f.actuacion)}`,
  tardia: f => `td|${f.c21}|${f.fecha}|${slug(f.actuacion)}`,
  sinNovedad: (f, mes) => `sn|${f.c21}|${mes}`,
  cobradoSinNovedad: (f, mes) => `cs|${c21De(f.radicado) || slug(f.radicado || f.consecutivo)}|${mes}`,
  terminado: (f, mes) => `te|${f.c21}|${mes}`,
  noPortal: (f, mes) => `ep|${f.c21}|${mes}`,
  excelNoEncontrado: (f, mes) => `xn|${c21De(f.radicado) || slug(f.radicado || f.consecutivo)}|${mes}`,
  excelTerminado: (f, mes) => `xt|${c21De(f.radicado) || slug(f.radicado || f.consecutivo)}|${mes}`,
  excelFaltante: (f, mes) => `xf|${c21De(f.radicado) || slug(f.radicado || f.consecutivo)}|${mes}`,
};
const pendiente = (reclamos, k) => !(reclamos && reclamos[k] && reclamos[k].estado);
/** El resultado sin lo que ya se reclamó (para el correo a RDL): solo queda lo pendiente. Los resúmenes se ajustan a lo que queda. */
export function soloPendientes(R, reclamos, mes){
  const out = { ...R };
  out.noReportadas = R.noReportadas.filter(f => pendiente(reclamos, claveHallazgo.noReportada(f)));
  out.tardias = R.tardias.filter(f => pendiente(reclamos, claveHallazgo.tardia(f)));
  out.sinNovedadRDL = R.sinNovedadRDL.filter(f => pendiente(reclamos, claveHallazgo.sinNovedad(f, mes)));
  out.cobradosSinNovedad = R.cobradosSinNovedad.filter(f => pendiente(reclamos, claveHallazgo.cobradoSinNovedad(f, mes)));
  out.terminadosQueReporta = R.terminadosQueReporta.filter(f => pendiente(reclamos, claveHallazgo.terminado(f, mes)));
  out.enRdlNoPortal = R.enRdlNoPortal.filter(f => pendiente(reclamos, claveHallazgo.noPortal(f, mes)));
  out.resumen = { ...R.resumen, noReportadas: out.noReportadas.length, tardias: out.tardias.length, sinNovedadRDL: out.sinNovedadRDL.length, cobradosSinNovedad: out.cobradosSinNovedad.length, terminadosQueReporta: out.terminadosQueReporta.length, enRdlNoPortal: out.enRdlNoPortal.length };
  return out;
}
export function soloPendientesRevision(revision, reclamos, mes){
  if(!revision) return null;
  return { ...revision,
    noEncontrados: revision.noEncontrados.filter(f => pendiente(reclamos, claveHallazgo.excelNoEncontrado(f, mes))),
    terminados: revision.terminados.filter(f => pendiente(reclamos, claveHallazgo.excelTerminado(f, mes))),
    faltantesEnArchivo: revision.faltantesEnArchivo.filter(f => pendiente(reclamos, claveHallazgo.excelFaltante(f, mes))) };
}
/** Las claves de lo que va en el correo a RDL según las secciones marcadas (para marcarlo «Reclamado» al crear el borrador). */
export function clavesDelCorreo(Rp, revisionP, incluir, mes){
  const on = id => !!(incluir && incluir[id]);
  const k = [];
  if(on('noReportadas')) Rp.noReportadas.forEach(f => k.push(claveHallazgo.noReportada(f)));
  if(on('tardias')) Rp.tardias.forEach(f => k.push(claveHallazgo.tardia(f)));
  if(on('sinNovedad')) Rp.sinNovedadRDL.forEach(f => k.push(claveHallazgo.sinNovedad(f, mes)));
  if(on('terminadosDiarios')) Rp.terminadosQueReporta.forEach(f => k.push(claveHallazgo.terminado(f, mes)));
  if(on('noPortal')) Rp.enRdlNoPortal.forEach(f => k.push(claveHallazgo.noPortal(f, mes)));
  if(revisionP){
    if(on('excelNoEstan')) revisionP.noEncontrados.forEach(f => k.push(claveHallazgo.excelNoEncontrado(f, mes)));
    if(on('excelTerminados')) revisionP.terminados.forEach(f => k.push(claveHallazgo.excelTerminado(f, mes)));
    if(on('excelFaltantes')) revisionP.faltantesEnArchivo.forEach(f => k.push(claveHallazgo.excelFaltante(f, mes)));
  }
  return k;
}

// ---------- guardado en SharePoint ----------
export const leerVigilancia = (config, mes) => leerArchivoRDL(config, `resultado-${mes}.json`).catch(() => null);
export async function leerReclamos(config){ const e = await leerArchivoRDL(config, 'reclamos.json').catch(() => null); return e && typeof e === 'object' && !Array.isArray(e) ? e : {}; }
/** Marca (o limpia, con estado vacío) varios hallazgos a la vez. Lee antes de escribir para no pisar lo que marcó otra persona. */
export async function marcarReclamos(config, claves, estado, por){
  const actual = await leerReclamos(config);
  const sig = { ...actual };
  claves.forEach(k => { if(estado) sig[k] = { estado, por: por || '', fecha: new Date().toISOString() }; else delete sig[k]; });
  await guardarArchivoRDL(config, 'reclamos.json', sig);
  return sig;
}
export async function leerHistorialRDL(config){ const e = await leerArchivoRDL(config, 'historial.json').catch(() => null); return e && typeof e === 'object' && !Array.isArray(e) ? e : {}; }
export const leerExcelMensual = config => leerArchivoRDL(config, 'excel-mensual.json').catch(() => null);
export const guardarExcelMensual = (config, datos) => guardarArchivoRDL(config, 'excel-mensual.json', datos);
export const leerParametrosRDL = config => leerArchivoRDL(config, 'parametros.json').catch(() => null);
export const guardarParametrosRDL = (config, datos) => guardarArchivoRDL(config, 'parametros.json', datos);
/** Guarda el resultado del mes y actualiza el historial; avisa a quienes estén escuchando. → entrada del historial */
export async function guardarResultadoVigilancia(config, doc, { procesos, filasExcel }){
  await guardarArchivoRDL(config, `resultado-${doc.mes}.json`, doc);
  const R = calcularVigilancia(doc, { procesos, filasExcel });
  const entrada = entradaHistorial(R, calcularRevision(filasExcel, procesos));
  const hist = await leerHistorialRDL(config);
  hist[doc.mes] = entrada;
  await guardarArchivoRDL(config, 'historial.json', hist);
  oyentes.forEach(f => f(doc, hist));
  return entrada;
}

// ---------- campana ----------
const diasEntre = (aISO, bISO) => { const f = s => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s || ''); return m ? Date.UTC(+m[1], +m[2] - 1, +m[3]) : null; }; const x = f(aISO), y = f(bISO); return x == null || y == null ? null : Math.round((y - x) / 86400000); };
const MAX_INDIVIDUALES = 8;
/**
 * Avisos de la campana: cada actuación importante que RDL no reportó y todavía no se reclamó (hasta 8; si hay más, un solo aviso con el total). Las individuales se cierran con «Reclamado» (queda en los
 * reclamos); el aviso resumen con «Atendido» (7 días). → filas con el formato de la campana (tipo 'rdl').
 */
export function filasRDLCampana({ R, reclamos, mes, hoyISO: hoy = hoyISO() }){
  if(!R) return [];
  const pend = R.noReportadas.filter(f => pendiente(reclamos, claveHallazgo.noReportada(f)));
  if(!pend.length) return [];
  const fila = (f, extra) => ({ tipo: 'rdl', fecha: f.fecha, hora: '', radicado: (f.proceso && f.proceso.Radicado) || '', cliente: (f.proceso && f.proceso.Cliente) || '', responsable: '', vencido: false, ...extra });
  if(pend.length > MAX_INDIVIDUALES){
    return [{ tipo: 'rdl', clave: 'rdl|resumen|' + mes, agregado: true, fecha: pend[0].fecha, hora: '', radicado: '', cliente: '', responsable: '', vencido: false, color: 'naranja', etiqueta: 'RDL no reportó',
      texto: 'RDL no reportó ' + pend.length + ' actuaciones importantes de ' + mes + ' que ya pasaron los 2 días hábiles: Informes → Vigilancia RDL, para reclamarlas.' }];
  }
  return pend.map(f => {
    const d = diasEntre(f.fecha, hoy);
    return fila(f, { clave: 'rdl|' + claveHallazgo.noReportada(f), clave2: claveHallazgo.noReportada(f), color: d != null && d > 10 ? 'rojo' : 'naranja', etiqueta: 'RDL no reportó',
      texto: 'RDL no reportó «' + String(f.actuacion || '').slice(0, 80) + '» del ' + dma(f.fecha) + ' en el proceso ' + ((f.proceso && f.proceso.Radicado) || '') + '. Va en el reclamo del mes (Informes → Vigilancia RDL).' });
  });
}

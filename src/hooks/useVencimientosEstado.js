import { useState, useEffect, useCallback } from 'react';
import { leerArchivoVenc, guardarArchivoVenc, listarEventosPersonalizadosRango } from '../lib/graph';
import { CALENDARIO_AUDIENCIAS_TERMINOS } from '../config';
import { configurarCalendarioJudicial, calendarioJudicialActual, registrarDiasDelCalendario, agregarDiaDelCalendario } from '../lib/calendarioJudicial';

// Estado compartido de Vencimientos (2026-12-01): qué audiencias y términos ya se CUMPLIERON (con fecha y quién) y el calendario judicial (vacancias). Se guardan en SharePoint
// (ADMINISTRACION/Vencimientos/cumplidos.json y calendario-judicial.json) sin crear columnas nuevas en las listas. Un almacén en memoria compartido: la campana, la lista de Vencimientos, las tablas
// de cada proceso y el resumen leen lo mismo y se actualizan juntos. Sin sesión real (modo demo) todo vive solo en memoria.
// Cada marca: { estado: 'cumplido' | 'archivado', por, fecha (ISO) }. «Archivado» = cierre masivo de lo viejo sin marcar (no cuenta como alerta, pero tampoco como cumplido).
const store = { cumplidos: {}, calendario: calendarioJudicialActual(), version: 0, config: null, live: false, cargado: false };
const oyentes = new Set();
const avisar = () => { store.version++; oyentes.forEach(f => f(store.version)); };
const DIAS_GUARDADO = 400;   // las marcas muy viejas se podan al guardar

export const claveVenc = (tipo, id) => (tipo === 'audiencias' ? 'a|' : 't|') + id;
export const getCumplidos = () => store.cumplidos;
export const estaCumplido = (tipo, id) => !!store.cumplidos[claveVenc(tipo, id)];

/** Busca en el calendario del portal los días marcados «Día de la Rama Judicial» (del mes pasado a 18 meses adelante) y los deja listos para el cálculo. */
export async function refrescarDiasDelCalendario(){
  if(!store.live || !store.config) return;
  const hoy = new Date();
  const f = d => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  try{
    const eventos = await listarEventosPersonalizadosRango({ ...store.config, CALENDARIO_AUDIENCIAS_TERMINOS }, f(new Date(hoy.getFullYear(), hoy.getMonth() - 1, 1)), f(new Date(hoy.getFullYear(), hoy.getMonth() + 18, 1)));
    registrarDiasDelCalendario(eventos);
    avisar();
  }catch(e){ /* sin calendario configurado o sin permiso: no se tiene en cuenta */ }
}
/** Se llama cuando se crea un evento en el calendario: si es un «Día de la Rama Judicial», se aplica al instante. → true si lo era. */
export function eventoCreadoEnCalendario(fechaISO, asunto){
  const era = agregarDiaDelCalendario(fechaISO, asunto);
  if(era) avisar();
  return era;
}

/** Se llama una vez al abrir el portal: carga de SharePoint lo cumplido y el calendario judicial. */
export async function iniciarVencimientos(config, liveMode){
  store.config = config; store.live = !!liveMode;
  if(!liveMode || !config || store.cargado) return;
  store.cargado = true;
  try{
    const [c, cal] = await Promise.all([leerArchivoVenc(config, 'cumplidos.json').catch(() => null), leerArchivoVenc(config, 'calendario-judicial.json').catch(() => null)]);
    if(c && typeof c === 'object' && !Array.isArray(c)) store.cumplidos = c;
    if(cal && typeof cal === 'object'){ store.calendario = cal; configurarCalendarioJudicial(cal); }
  }catch(e){ /* sin permiso o sin conexión: queda lo de memoria */ }
  avisar();
  refrescarDiasDelCalendario();
}

/** Marca (o limpia, con estado null) varias a la vez: items = [{ tipo, id }]. Lee antes de escribir para no pisar lo que marcó otra persona. */
export async function marcarVencimientos(items, estado, por){
  const ahora = new Date().toISOString();
  const aplicar = base => { const n = { ...base }; items.forEach(({ tipo, id }) => { const k = claveVenc(tipo, id); if(estado) n[k] = { estado, por: por || '', fecha: ahora }; else delete n[k]; }); return n; };
  store.cumplidos = aplicar(store.cumplidos); avisar();
  if(store.live && store.config){
    const actual = await leerArchivoVenc(store.config, 'cumplidos.json').catch(() => null);
    const base = actual && typeof actual === 'object' && !Array.isArray(actual) ? actual : {};
    const podado = {};
    Object.entries(aplicar(base)).forEach(([k, v]) => { if(v && v.fecha && (Date.now() - new Date(v.fecha).getTime()) < DIAS_GUARDADO * 86400000) podado[k] = v; });
    await guardarArchivoVenc(store.config, 'cumplidos.json', podado);
    store.cumplidos = podado; avisar();
  }
}
/** Guarda el calendario judicial (vacancias y cierres extraordinarios) para todo el equipo. */
export async function guardarCalendarioJudicial(nuevo, por){
  const cal = { ...nuevo, actualizado: new Date().toISOString(), por: por || '' };
  store.calendario = cal; configurarCalendarioJudicial(cal); avisar();
  if(store.live && store.config) await guardarArchivoVenc(store.config, 'calendario-judicial.json', cal);
}

/** Lo cumplido y la función para marcarlo; se vuelve a dibujar cuando algo cambia. */
export function useCumplidos(){
  const [, setV] = useState(store.version);
  useEffect(() => { oyentes.add(setV); setV(store.version); return () => { oyentes.delete(setV); }; }, []);
  const marcar = useCallback((tipo, id, estado, por) => marcarVencimientos([{ tipo, id }], estado, por), []);
  return { cumplidos: store.cumplidos, marcar, marcarVarios: marcarVencimientos, version: store.version };
}
export function useCalendarioJudicial(){
  const [, setV] = useState(store.version);
  useEffect(() => { oyentes.add(setV); setV(store.version); return () => { oyentes.delete(setV); }; }, []);
  return { calendario: store.calendario, guardar: guardarCalendarioJudicial, version: store.version };
}

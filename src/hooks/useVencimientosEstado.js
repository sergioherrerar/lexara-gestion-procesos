import { useState, useEffect, useCallback } from 'react';
import { leerArchivoVenc, guardarArchivoVenc } from '../lib/graph';
import { configurarCalendarioJudicial, calendarioJudicialActual } from '../lib/calendarioJudicial';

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

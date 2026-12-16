import { useState, useEffect, useMemo, useCallback } from 'react';
import { leerArchivoCobros, guardarArchivoCobros } from '../lib/graph';

// Cortes especiales de las Novedades de nómina (2026-12-16, pedido del usuario): un mes puntual se corta en otra fecha (p. ej. diciembre al 17) y lo que sigue pasa al mes siguiente.
// Se guarda para todo el equipo en SharePoint (ADMINISTRACION/Cobros/novedades-cortes.json) como { cortes: { "2026-12": { fin: "2026-12-17", por, fecha } } }.
// Sin sesión real (modo demo) vive solo en memoria. Un almacén compartido: la pestaña y cualquier otra vista leen lo mismo.
const ARCHIVO = 'novedades-cortes.json';
const store = { cortes: {}, version: 0, config: null, live: false, cargado: false };
const oyentes = new Set();
const avisar = () => { store.version++; oyentes.forEach(f => f(store.version)); };
const normalizar = j => { const c = j && typeof j === 'object' && j.cortes && typeof j.cortes === 'object' && !Array.isArray(j.cortes) ? j.cortes : {}; const o = {}; Object.keys(c).forEach(k => { if(c[k] && /^\d{4}-\d{2}-\d{2}$/.test(String(c[k].fin || ''))) o[k] = c[k]; }); return o; };

async function cambiar(aplicar){
  store.cortes = aplicar(normalizar({ cortes: store.cortes })); avisar();
  if(store.live && store.config){
    const actual = normalizar(await leerArchivoCobros(store.config, ARCHIVO).catch(() => null));
    const nuevo = aplicar(actual);
    await guardarArchivoCobros(store.config, ARCHIVO, { cortes: nuevo });
    store.cortes = nuevo; avisar();
  }
}

export function useNovedadesCortes(config, liveMode){
  const [, setV] = useState(store.version);
  useEffect(() => {
    oyentes.add(setV); setV(store.version);
    store.config = config; store.live = !!liveMode;
    if(liveMode && config && !store.cargado){
      store.cargado = true;
      leerArchivoCobros(config, ARCHIVO).then(j => { store.cortes = normalizar(j); avisar(); }).catch(() => { store.cargado = false; });
    }
    return () => { oyentes.delete(setV); };
  }, [config, liveMode]);
  const ponerCorte = useCallback((clave, fin, por) => cambiar(c => ({ ...c, [clave]: { fin, por: por || '', fecha: new Date().toISOString() } })), []);
  const quitarCorte = useCallback(clave => cambiar(c => { const n = { ...c }; delete n[clave]; return n; }), []);
  const mapa = useMemo(() => Object.fromEntries(Object.entries(store.cortes).map(([k, v]) => [k, v.fin])), [store.version]);
  return { cortes: mapa, ponerCorte, quitarCorte };
}

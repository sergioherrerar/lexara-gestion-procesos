import { useState, useEffect, useCallback } from 'react';
import { listarRevisionesProcesos, marcarProcesoRevisado } from '../lib/graph';

// Revisiones de procesos (2026-11-30): «Revisado el [fecha] por [persona]». En vivo se guarda en SharePoint (compartido por todo el equipo, ver graph.js); en modo demo, solo en este navegador.
const LLAVE_DEMO = 'lexara.revisiones.demo.v1';
const leerDemo = () => { try{ return JSON.parse(localStorage.getItem(LLAVE_DEMO) || '{}'); }catch(e){ return {}; } };
const guardarDemo = o => { try{ localStorage.setItem(LLAVE_DEMO, JSON.stringify(o)); }catch(e){ /* sin almacenamiento */ } };

export function useRevisiones({ config, liveMode, nombre }){
  const [revisiones, setRevisiones] = useState(() => (liveMode ? {} : leerDemo()));
  const [error, setError] = useState('');

  useEffect(() => {
    if(!liveMode){ setRevisiones(leerDemo()); return undefined; }
    let cancelado = false;
    listarRevisionesProcesos(config).then(r => { if(!cancelado) setRevisiones(r); }).catch(e => { console.warn('Revisiones de procesos:', e); if(!cancelado) setError(e.message || String(e)); });
    return () => { cancelado = true; };
  }, [liveMode, config]);

  /** Marca el proceso como revisado hoy. → { fecha, por } (lanza error si no se pudo guardar). */
  const marcar = useCallback(async proceso => {
    const por = nombre || 'Usuario';
    let r;
    if(liveMode) r = await marcarProcesoRevisado(config, { procesoId: proceso.id, radicado: proceso.Radicado || '', por });
    else r = { fecha: new Date().toISOString(), por };
    setRevisiones(prev => {
      const n = { ...prev, [String(proceso.id)]: r };
      if(!liveMode) guardarDemo(n);
      return n;
    });
    return r;
  }, [config, liveMode, nombre]);

  return { revisiones, marcar, error };
}

/** Días desde una fecha ISO hasta hoy (0 si es hoy); null si no hay fecha. */
export function diasDesde(fechaISO){
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(fechaISO || ''));
  if(!m) return null;
  const a = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  const h = new Date();
  const b = Date.UTC(h.getFullYear(), h.getMonth(), h.getDate());
  return Math.round((b - a) / 86400000);
}

import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { procesosParaRevisar, revisarRama, novedadesGuardadas, marcarRamaVista } from '../lib/novedadesRama';

// Novedades de la Rama Judicial para la campana: revisa una vez al día (unos segundos después de cargar los procesos) y expone la lista.
// 2026-12-01 (el usuario vio que «Revisar ahora» no parecía hacer nada): ahora dice QUÉ revisó (cuántos procesos, a qué hora, cuántas novedades) y, si la persona no tiene procesos asignados como
// Apoderado o Abogado encargado (como la cuenta de Soporte), lo explica y deja incluir los procesos de todo el equipo.
const LLAVE_TODOS = 'lexara.rama.todos.v1';
export function useNovedadesRama({ procesos, nombre, liveMode, url, todos = false }){
  const [todosEquipo, setTodosEquipo] = useState(() => { try{ return localStorage.getItem(LLAVE_TODOS) === '1'; }catch(e){ return false; } });
  const incluirTodos = todos || todosEquipo;
  const lista = useMemo(() => (liveMode && nombre ? procesosParaRevisar(procesos, nombre, incluirTodos) : []), [procesos, nombre, liveMode, incluirTodos]);
  const [novedades, setNovedades] = useState([]);
  const [revisando, setRevisando] = useState(false);
  const [ultima, setUltima] = useState(null);   // { ts, total, nuevas, error } de la última revisión hecha en esta sesión
  const forzarProxima = useRef(false);
  const habilitado = !!(liveMode && nombre && url);
  const cantidad = lista.length;

  useEffect(() => {
    if(!habilitado || !cantidad){ setNovedades([]); return undefined; }
    setNovedades(novedadesGuardadas(nombre, lista));
    let cancelado = false;
    const forzar = forzarProxima.current; forzarProxima.current = false;
    const t = setTimeout(async () => {
      try{
        setRevisando(true);
        const r = await revisarRama({ url, lista, usuario: nombre, forzar });
        if(!cancelado){ setNovedades(r); if(forzar) setUltima({ ts: Date.now(), total: lista.length, nuevas: r.length, error: '' }); }
      }catch(e){ console.warn('Novedades de la Rama:', e); if(!cancelado && forzar) setUltima({ ts: Date.now(), total: lista.length, nuevas: 0, error: e.message || String(e) }); }
      finally{ if(!cancelado) setRevisando(false); }
    }, forzar ? 200 : 6000);
    return () => { cancelado = true; clearTimeout(t); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [habilitado, cantidad, nombre, url, incluirTodos]);

  const marcarVista = useCallback((radicado, fecha) => {
    marcarRamaVista(nombre, radicado, fecha);
    setNovedades(prev => prev.filter(n => n.radicado !== radicado));
  }, [nombre]);

  const revisarAhora = useCallback(async () => {
    if(!habilitado) return;
    if(!lista.length){ setUltima({ ts: Date.now(), total: 0, nuevas: 0, error: '' }); return; }   // nada asignado: se explica en la ventana
    setRevisando(true);
    try{
      const r = await revisarRama({ url, lista, usuario: nombre, forzar: true });
      setNovedades(r);
      setUltima({ ts: Date.now(), total: lista.length, nuevas: r.length, error: '' });
    }catch(e){ console.warn(e); setUltima({ ts: Date.now(), total: lista.length, nuevas: 0, error: e.message || String(e) }); }
    finally{ setRevisando(false); }
  }, [habilitado, url, lista, nombre]);

  // «Incluir los procesos de todo el equipo»: se recuerda en este navegador y se revisa de inmediato (la primera vez solo toma la foto de partida de los procesos nuevos: avisa de lo que cambie después).
  const cambiarTodos = useCallback(v => {
    try{ localStorage.setItem(LLAVE_TODOS, v ? '1' : '0'); }catch(e){ /* sin almacenamiento */ }
    forzarProxima.current = true;
    setTodosEquipo(!!v);
  }, []);

  return { novedades, revisando, marcarVista, revisarAhora, ultima, totalRevisados: cantidad, todosEquipo: incluirTodos, cambiarTodos };
}

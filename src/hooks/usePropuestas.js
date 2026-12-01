import { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { listarPropuestas, leerArchivoCobros, guardarArchivoCobros } from '../lib/graph';
import { filasPropuestasCampana, clasificarPropuestas } from '../lib/propuestasAceptadas';
import { filasSeguimientoCampana } from '../lib/propuestasGestion';
import { revisarRespuestas } from '../lib/propuestasRespuestas';

// Propuestas de servicios compartidas (2026-12-01): la pestaña «Propuestas aceptadas», el número de esa pestaña y el aviso de la campana leen la MISMA lista, que se guarda en memoria por 2 minutos para no
// volver a leer los archivos de SharePoint cada vez. recargarPropuestas() la renueva y avisa a todos los que la usan.
let datos = null, cargadoEn = 0;
const oyentes = new Set();
const VIGENCIA_MS = 2 * 60 * 1000;
export function recargarPropuestas(config){
  return listarPropuestas(config).then(l => { datos = l; cargadoEn = Date.now(); oyentes.forEach(f => f(datos)); return l; });
}
export function usePropuestas({ activo, config, liveMode }){
  const [lista, setLista] = useState(datos);
  useEffect(() => {
    if(!activo || !liveMode || !config) return undefined;
    oyentes.add(setLista);
    if(!datos || Date.now() - cargadoEn > VIGENCIA_MS) recargarPropuestas(config).catch(() => {});
    else setLista(datos);
    return () => { oyentes.delete(setLista); };
  }, [activo, liveMode, config]);
  const recargar = useCallback(() => recargarPropuestas(config), [config]);
  return { lista, recargar };
}

/** Cuántas propuestas están esperando que se cree su proceso (número de la pestaña). */
export function usePropuestasPorCrear({ activo, config, liveMode, procesos }){
  const { lista } = usePropuestas({ activo, config, liveMode });
  return useMemo(() => (lista ? clasificarPropuestas(lista, procesos).porCrear.length : 0), [lista, procesos]);
}

// Avisos de la campana: «Crear proceso» (aceptada sin proceso) y «Confirmar aceptación» (solo para Soporte y quienes ven al equipo). «Atendido» apaga un aviso 7 días para todo el equipo.
const DIAS_ATENDIDO = 7;
const vigente = a => !!a && !!a.cuando && (Date.now() - new Date(a.cuando).getTime()) < DIAS_ATENDIDO * 86400000;
// Revisión automática de respuestas (2026-12-01): una vez al día por navegador, quien pueda leer el buzón de Gerencia (Soporte) revisa si algún cliente respondió a sus propuestas; sin ventanas de permisos.
const LLAVE_REVISION = 'lexara.propuestas.revision';
const hoyLocal = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
export function useAlertasPropuestas({ activo, config, liveMode, nombre, procesos, verConfirmar, puedeRevisar }){
  const { lista } = usePropuestas({ activo, config, liveMode });
  const revisado = useRef(false);
  useEffect(() => {
    if(!activo || !liveMode || !config || !puedeRevisar || !lista || revisado.current) return;
    let ultima = ''; try{ ultima = localStorage.getItem(LLAVE_REVISION) || ''; }catch(e){ /* sin almacenamiento */ }
    revisado.current = true;
    if(ultima === hoyLocal()) return;
    (async () => {
      try{
        const r = await revisarRespuestas(config, lista, { silencioso: true });
        try{ localStorage.setItem(LLAVE_REVISION, hoyLocal()); }catch(e){ /* sin almacenamiento */ }
        if(r.nuevas.length) await recargarPropuestas(config);
      }catch(e){ /* sin permiso sobre el buzón o sin conexión: se revisa al abrir «Propuestas enviadas» */ }
    })();
  }, [activo, liveMode, config, puedeRevisar, lista]);
  const [atendidos, setAtendidos] = useState({});
  useEffect(() => {
    if(!activo || !liveMode || !config) return undefined;
    let vivo = true;
    leerArchivoCobros(config, 'avisos-propuestas.json').catch(() => null).then(a => { if(vivo) setAtendidos(a && typeof a === 'object' && !Array.isArray(a) ? a : {}); });
    return () => { vivo = false; };
  }, [activo, liveMode, config]);
  const filas = useMemo(() => (activo && lista ? [...filasPropuestasCampana({ lista, procesos, verConfirmar }), ...(verConfirmar ? filasSeguimientoCampana({ lista }) : [])].filter(f => !vigente(atendidos[f.clave])) : []), [activo, lista, procesos, verConfirmar, atendidos]);
  const atender = useCallback(async clave => {
    const sig = {};
    Object.entries(atendidos).forEach(([k, v]) => { if(vigente(v)) sig[k] = v; });
    sig[clave] = { por: nombre || '', cuando: new Date().toISOString() };
    setAtendidos(sig);
    if(liveMode && config) await guardarArchivoCobros(config, 'avisos-propuestas.json', sig);
  }, [atendidos, liveMode, config, nombre]);
  return { filas, atender };
}

import { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { filasDeAvisosCorreo, leerEstadosCorreos, marcarCorreo, leerAvisosCorreos, refrescarAvisosCorreos } from '../lib/correosDespachos';
import { CORREO_GERENCIA_ACCESO } from '../lib/solicitudAccesoExpediente';

// Avisos de «Correo de despachos» para la campana (2026-12-01): audiencia con fecha, término con días, sentencia, desistimiento o traslado que llegaron al correo de Gerencia.
// Todos leen los avisos guardados en SharePoint (ADMINISTRACION/Correos/avisos.json). Solo quien puede leer ese buzón (Soporte) los renueva, sin ventanas y como mucho cada 30 minutos;
// la pestaña «Correo de despachos» también los renueva al leer. «Atendido» deja el correo marcado para todo el equipo (estados.json) y no vuelve a avisar.
const MINUTOS_ENTRE_LECTURAS = 30;

export function useAlertasCorreos({ activo, config, liveMode, nombre, puedeLeer, procesos, audiencias }){
  const [avisos, setAvisos] = useState(null);
  const [estados, setEstados] = useState({});
  const [cargado, setCargado] = useState(false);
  const procesosRef = useRef(procesos);
  procesosRef.current = procesos;
  const refrescado = useRef(false);
  const hayProcesos = !!(procesos && procesos.length);

  useEffect(() => {
    if(!activo || !liveMode || !config) return undefined;
    let vivo = true;
    (async () => {
      const [cache, est] = await Promise.all([leerAvisosCorreos(config).catch(() => null), leerEstadosCorreos(config).catch(() => ({}))]);
      if(!vivo) return;
      setAvisos(cache ? cache.avisos : []);
      setEstados(est || {});
      setCargado({ actualizado: cache ? cache.actualizado : null, avisos: cache ? cache.avisos : [] });
    })();
    return () => { vivo = false; };
  }, [activo, liveMode, config]);

  // Renovar desde el buzón: solo Soporte, una vez por sesión, y solo si lo guardado tiene más de 30 minutos.
  useEffect(() => {
    if(!activo || !liveMode || !config || !puedeLeer || !cargado || !hayProcesos || refrescado.current) return undefined;
    const viejo = !cargado.actualizado || (Date.now() - new Date(cargado.actualizado).getTime()) > MINUTOS_ENTRE_LECTURAS * 60000;
    refrescado.current = true;
    if(!viejo) return undefined;
    let vivo = true;
    refrescarAvisosCorreos({ config, buzon: CORREO_GERENCIA_ACCESO || 'gerencia@lexaraabogados.com', procesos: procesosRef.current, anteriores: cargado.avisos })
      .then(nuevos => { if(vivo) setAvisos(nuevos); })
      .catch(() => { /* sin permiso sobre el buzón o sin sesión de correo: queda lo guardado y el botón manual de la pestaña */ });
    return () => { vivo = false; };
  }, [activo, liveMode, config, puedeLeer, cargado, hayProcesos]);

  const filas = useMemo(() => (activo && avisos ? filasDeAvisosCorreo({ avisos, estados, procesos, audiencias }) : []), [activo, avisos, estados, procesos, audiencias]);

  /** Marca un correo como atendido para todo el equipo. */
  const atender = useCallback(async id => {
    setEstados(prev => ({ ...prev, [id]: { estado: 'atendido', por: nombre || '', cuando: new Date().toISOString() } }));
    if(liveMode && config) await marcarCorreo(config, id, 'atendido', nombre);
  }, [liveMode, config, nombre]);

  return { filas, atender };
}

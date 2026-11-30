import { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { hoyISO } from '../lib/ramaResumen';
import { CORREO_GERENCIA_ACCESO } from '../lib/solicitudAccesoExpediente';
import { leerArchivoRDL, guardarArchivoRDL } from '../lib/graph';
import {
  ejecutarVigilancia, calcularVigilancia, filasRDLCampana, leerVigilancia, leerReclamos, marcarReclamos, leerExcelMensual, guardarResultadoVigilancia, suscribirVigilancia, vigilanciaEnCurso,
} from '../lib/vigilanciaRDL';

// Avisos de «Vigilancia RDL» en la campana (2026-12-01): una vez al día (solo Soporte, con la sesión abierta y sin ventanas) se compara lo que RDL reportó con la Rama del mes en curso y se guarda el resultado en
// SharePoint; todos los que ven estos avisos (Soporte y Administrador/Jefe) leen lo guardado. Cada actuación importante que RDL no reportó avisa hasta que se marque «Reclamado» (o se resuelva en la pestaña).
const HORAS_ENTRE_COMPARACIONES = 20;
const DIAS_ATENDIDO = 7;
const vigente = a => !!a && !!a.cuando && (Date.now() - new Date(a.cuando).getTime()) < DIAS_ATENDIDO * 86400000;

export function useAlertasRDL({ activo, config, liveMode, nombre, procesos, puedeComparar, urlRama }){
  const mes = hoyISO().slice(0, 7);
  const [doc, setDoc] = useState(null);
  const [reclamos, setReclamos] = useState({});
  const [filasExcel, setFilasExcel] = useState(null);
  const [atendidos, setAtendidos] = useState({});
  const [cargado, setCargado] = useState(false);
  const corrida = useRef(false);
  const procesosRef = useRef(procesos); procesosRef.current = procesos;
  const filasExcelRef = useRef(filasExcel); filasExcelRef.current = filasExcel;
  const hayProcesos = !!(procesos && procesos.length);

  useEffect(() => {
    if(!activo || !liveMode || !config) return undefined;
    let vivo = true;
    (async () => {
      const [d, r, x, a] = await Promise.all([leerVigilancia(config, mes), leerReclamos(config), leerExcelMensual(config), leerArchivoRDL(config, 'avisos-atendidos.json').catch(() => null)]);
      if(!vivo) return;
      setDoc(d && d.informes ? d : null); setReclamos(r || {}); setFilasExcel(x && Array.isArray(x.filas) ? x.filas : null);
      setAtendidos(a && typeof a === 'object' && !Array.isArray(a) ? a : {});
      setCargado(true);
    })();
    const baja = suscribirVigilancia(nuevo => { if(vivo && nuevo && nuevo.mes === mes) setDoc(nuevo); });
    return () => { vivo = false; baja(); };
  }, [activo, liveMode, config, mes]);

  // Comparación diaria: solo Soporte, una vez por sesión y solo si lo guardado tiene más de 20 horas (o no hay nada del mes).
  useEffect(() => {
    if(!activo || !liveMode || !config || !puedeComparar || !urlRama || !cargado || !hayProcesos || corrida.current || vigilanciaEnCurso()) return undefined;
    const viejo = !doc || (Date.now() - new Date(doc.actualizado).getTime()) > HORAS_ENTRE_COMPARACIONES * 3600000;
    corrida.current = true;
    if(!viejo) return undefined;
    const cancelar = { current: false };
    (async () => {
      try{
        const nuevo = await ejecutarVigilancia({ procesos: procesosRef.current, buzon: CORREO_GERENCIA_ACCESO || 'gerencia@lexaraabogados.com', url: urlRama, mes, liveMode: true, silencioso: true, cancelar });
        if(cancelar.current) return;
        await guardarResultadoVigilancia(config, nuevo, { procesos: procesosRef.current, filasExcel: filasExcelRef.current });
      }catch(e){ /* sin permiso sobre el buzón, sin informes todavía este mes o sin conexión: queda lo guardado y el botón de la pestaña */ }
    })();
    return () => { cancelar.current = true; };
  }, [activo, liveMode, config, puedeComparar, urlRama, cargado, hayProcesos, doc, mes]);

  const R = useMemo(() => (doc && hayProcesos ? calcularVigilancia(doc, { procesos, filasExcel }) : null), [doc, procesos, filasExcel, hayProcesos]);
  const filas = useMemo(() => filasRDLCampana({ R, reclamos, mes }).filter(f => !(f.agregado && vigente(atendidos[f.clave]))), [R, reclamos, mes, atendidos]);

  /** «Reclamado»: deja constancia en los reclamos de la pestaña (para todo el equipo). */
  const reclamar = useCallback(async f => {
    setReclamos(prev => ({ ...prev, [f.clave2]: { estado: 'reclamado', por: nombre || '', fecha: new Date().toISOString() } }));
    if(liveMode && config) await marcarReclamos(config, [f.clave2], 'reclamado', nombre);
  }, [liveMode, config, nombre]);
  /** «Atendido» del aviso resumen: lo apaga 7 días para todo el equipo. */
  const atender = useCallback(async clave => {
    const sig = {};
    Object.entries(atendidos).forEach(([k, v]) => { if(vigente(v)) sig[k] = v; });
    sig[clave] = { por: nombre || '', cuando: new Date().toISOString() };
    setAtendidos(sig);
    if(liveMode && config) await guardarArchivoRDL(config, 'avisos-atendidos.json', sig);
  }, [atendidos, liveMode, config, nombre]);
  return { filas, reclamar, atender };
}

import { useState, useEffect, useMemo, useCallback } from 'react';
import { filasDeRedes, fusionarEnVivo } from '../lib/redesSociales';
import { aplicarVinculos } from '../lib/redesExtras';
import { actualizarEstados, filasDeNovedades } from '../lib/redesNovedades';
import { leerRedesVivo, leerArchivoRedes, guardarArchivoRedes } from '../lib/graph';

// Avisos de redes sociales para la campana (2026-12-01): lee los mismos archivos del informe de redes y calcula lo que pide acción (ver filasDeRedes).
// Para no avisar de lo que ya se resolvió, antes de calcular aplica lo que el portal ya sabe:
//   · la última lectura en vivo de YouTube/Spotify/Instagram (guardada en SharePoint) — si una pieza programada ya salió, se enlaza sola y deja de avisar;
//   · los vínculos que el equipo hizo a mano en el informe («Vincular publicación»);
//   · los avisos marcados como «Atendido» (para todo el equipo, durante 7 días: si pasa ese tiempo y sigue igual, vuelve a avisar).
// Solo se activa para quien ve esos avisos (Soporte y Administrador/Jefe); los demás no hacen ninguna lectura.
const DIAS_ATENDIDO = 7;
let promesa = null;
function cargarDatos(){
  if(!promesa){
    const base = import.meta.env.BASE_URL;
    promesa = Promise.all([
      fetch(`${base}data/redes-sociales.json?v=${Date.now()}`, { cache: 'no-store' }).then(r => { if(!r.ok) throw new Error('HTTP ' + r.status); return r.json(); }),
      fetch(`${base}data/redes-publicaciones.json?v=${Date.now()}`, { cache: 'no-store' }).then(r => (r.ok ? r.json() : null)).catch(() => null),
    ]).then(([principal, todas]) => (todas ? { ...principal, publicacionesRedes: todas } : principal)).catch(e => { promesa = null; throw e; });
  }
  return promesa;
}
const LLAVE_DEMO = 'lexara.redes.demo.avisos-atendidos.json';
const LLAVE_ESTADOS_DEMO = 'lexara.redes.demo.estados-bustral.json';
const hoyLocal = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const vigente = a => !!a && !!a.cuando && (Date.now() - new Date(a.cuando).getTime()) < DIAS_ATENDIDO * 86400000;

export function useAlertasRedes({ activo, config, liveMode, nombre }){
  const [datos, setDatos] = useState(null);
  const [extras, setExtras] = useState({ vivo: null, vinculos: {} });
  const [atendidos, setAtendidos] = useState({});
  const [estadosBustral, setEstadosBustral] = useState(null);   // { leido, estados, novedades } (ver redesNovedades.js)

  useEffect(() => {
    if(!activo) return undefined;
    let vivo = true;
    (async () => {
      try{ const d = await cargarDatos(); if(vivo) setDatos(d); }catch(e){ console.warn('Avisos de redes:', e); return; }
      let lectura = null, vinculos = {}, aten = {};
      try{
        if(liveMode && config){
          [lectura, vinculos, aten] = await Promise.all([
            leerRedesVivo(config).catch(() => null),
            leerArchivoRedes(config, 'vinculos.json').catch(() => null),
            leerArchivoRedes(config, 'avisos-atendidos.json').catch(() => null),
          ]);
        }else{
          try{ aten = JSON.parse(localStorage.getItem(LLAVE_DEMO) || 'null'); }catch(e){ aten = null; }
        }
      }catch(e){ console.warn('Avisos de redes (lectura guardada):', e); }
      // Novedades de Bustral: se compara la lectura actual del calendario con la foto guardada de la anterior; el primero que abre después de una lectura nueva deja el resultado guardado para todos.
      try{
        const d = await cargarDatos();
        let arch = null;
        if(liveMode && config) arch = await leerArchivoRedes(config, 'estados-bustral.json').catch(() => null);
        else { try{ arch = JSON.parse(localStorage.getItem(LLAVE_ESTADOS_DEMO) || 'null'); }catch(e){ arch = null; } }
        const r = actualizarEstados(arch, d, hoyLocal());
        if(r.archivo){
          arch = r.archivo;
          try{ if(liveMode && config) await guardarArchivoRedes(config, 'estados-bustral.json', arch); else localStorage.setItem(LLAVE_ESTADOS_DEMO, JSON.stringify(arch)); }catch(e){ console.warn('No se pudo guardar la foto de estados de Bustral:', e); }
        }
        if(vivo) setEstadosBustral(arch);
      }catch(e){ console.warn('Novedades de Bustral:', e); }
      if(vivo){
        setExtras({ vivo: lectura && lectura.ok ? lectura : null, vinculos: vinculos && typeof vinculos === 'object' && !Array.isArray(vinculos) ? vinculos : {} });
        setAtendidos(aten && typeof aten === 'object' && !Array.isArray(aten) ? aten : {});
      }
    })();
    return () => { vivo = false; };
  }, [activo, liveMode, config]);

  const filas = useMemo(() => {
    if(!activo || !datos) return [];
    let d = datos;
    try{ if(extras.vivo) d = fusionarEnVivo(d, extras.vivo).datos; }catch(e){ console.warn(e); }
    d = aplicarVinculos(d, extras.vinculos);
    const lectura = (datos.bustralPanel && datos.bustralPanel.calendarioLeido) || datos.leido;
    const novedades = estadosBustral ? filasDeNovedades(estadosBustral.novedades, lectura) : [];
    return [...filasDeRedes(d), ...novedades].filter(f => !vigente(atendidos[f.clave]));
  }, [activo, datos, extras, atendidos, estadosBustral]);

  /** Marca un aviso como atendido para todo el equipo durante 7 días. */
  const atender = useCallback(async clave => {
    const sig = {};
    Object.entries(atendidos).forEach(([k, v]) => { if(vigente(v)) sig[k] = v; });   // se limpian los vencidos
    sig[clave] = { por: nombre || '', cuando: new Date().toISOString() };
    setAtendidos(sig);   // al instante, sin esperar a SharePoint
    try{
      if(liveMode && config) await guardarArchivoRedes(config, 'avisos-atendidos.json', sig);
      else localStorage.setItem(LLAVE_DEMO, JSON.stringify(sig));
    }catch(e){ console.warn('No se pudo guardar el aviso como atendido:', e); throw e; }
  }, [atendidos, liveMode, config, nombre]);

  return { filas, atender };
}

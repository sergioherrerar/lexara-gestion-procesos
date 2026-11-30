import { useState, useEffect, useMemo } from 'react';
import { filasDeRedes } from '../lib/redesSociales';

// Avisos de redes sociales para la campana (2026-12-01): lee los mismos archivos del informe de redes una sola vez por sesión y calcula lo que pide acción (ver filasDeRedes).
// Solo se activa para quien ve esos avisos (Soporte y Administrador); los demás no hacen ninguna lectura.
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

export function useAlertasRedes(activo){
  const [datos, setDatos] = useState(null);
  useEffect(() => {
    if(!activo) return undefined;
    let vivo = true;
    cargarDatos().then(d => { if(vivo) setDatos(d); }).catch(e => console.warn('Avisos de redes:', e));
    return () => { vivo = false; };
  }, [activo]);
  return useMemo(() => (activo && datos ? filasDeRedes(datos) : []), [activo, datos]);
}

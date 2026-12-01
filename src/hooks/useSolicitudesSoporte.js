import { useState, useEffect, useCallback } from 'react';
import { leerSolicitudesDeSoporte } from '../lib/graph';
import { PREFIJOS_ASUNTO_SOLICITUD } from '../lib/correoSolicitudDocumento';

// Lo que se ve en el correo de Soporte sobre las solicitudes de factura electrónica y de orden de compra (ver lib/solicitudesSoporte.js). Un almacén compartido: la lista de Facturas y la de Órdenes
// de compra leen lo mismo y se leen UNA vez (se vuelve a leer si pasaron más de 10 minutos o al presionar «Revisar el correo de Soporte»). Sin sesión real (demo) no se lee nada.
const DIAS_ATRAS = 120;
const VIGENCIA_MS = 10 * 60 * 1000;
const store = { datos: null, estado: 'idle', error: '', ultima: 0, desde: '', cargando: null };
const oyentes = new Set();
const avisar = () => oyentes.forEach(f => f(Date.now()));

function desdeISO(){ const d = new Date(); d.setDate(d.getDate() - DIAS_ATRAS); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; }

export async function cargarSolicitudesSoporte(forzar = false){
  if(store.cargando) return store.cargando;
  if(!forzar && store.datos && Date.now() - store.ultima < VIGENCIA_MS) return null;
  store.estado = 'cargando'; store.error = ''; avisar();
  store.cargando = (async () => {
    try{
      const desde = desdeISO();
      store.datos = await leerSolicitudesDeSoporte(desde, PREFIJOS_ASUNTO_SOLICITUD);
      store.desde = desde; store.ultima = Date.now(); store.estado = 'ok';
    }catch(err){ console.error('Solicitudes de Soporte:', err); store.estado = 'error'; store.error = String((err && err.message) || err); }
    finally{ store.cargando = null; avisar(); }
  })();
  return store.cargando;
}

/** `activo`: solo con sesión real. Devuelve { datos, estado ('idle'|'cargando'|'ok'|'error'), error, desde, ultima, recargar }. */
export function useSolicitudesSoporte(activo){
  const [, setV] = useState(0);
  useEffect(() => { oyentes.add(setV); return () => { oyentes.delete(setV); }; }, []);
  useEffect(() => { if(activo) cargarSolicitudesSoporte(false); }, [activo]);
  const recargar = useCallback(() => cargarSolicitudesSoporte(true), []);
  return { datos: store.datos, estado: store.estado, error: store.error, desde: store.desde, ultima: store.ultima, recargar };
}

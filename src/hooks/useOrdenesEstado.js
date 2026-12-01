import { useState, useEffect, useCallback } from 'react';
import { leerArchivoCobros, guardarArchivoCobros } from '../lib/graph';

// Estado compartido de las Órdenes de compra (2026-12-01): qué órdenes están ANULADAS y a cuáles se les creó el correo de solicitud (quién y cuándo). Se guarda en SharePoint
// (ADMINISTRACION/Cobros/ordenes-estado.json) sin crear columnas nuevas en la lista. Un almacén en memoria compartido: la lista de órdenes, Etapas por cobrar y la campana leen lo mismo.
// Sin sesión real (modo demo) todo vive solo en memoria. Una orden anulada conserva su número y su rastro (quién y cuándo) pero deja de contar como «sin factura» o «cobrada».
const store = { estado: { anuladas: {}, solicitudes: {} }, version: 0, config: null, live: false, cargado: false };
const oyentes = new Set();
const avisar = () => { store.version++; oyentes.forEach(f => f(store.version)); };
const vacio = () => ({ anuladas: {}, solicitudes: {} });
const normalizar = j => ({ anuladas: (j && typeof j.anuladas === 'object' && !Array.isArray(j.anuladas) && j.anuladas) || {}, solicitudes: (j && typeof j.solicitudes === 'object' && !Array.isArray(j.solicitudes) && j.solicitudes) || {} });

export const getEstadoOrdenes = () => store.estado;

/** Una vez al abrir el portal: carga de SharePoint lo anulado y las solicitudes. */
export async function iniciarOrdenesEstado(config, liveMode){
  store.config = config; store.live = !!liveMode;
  if(!liveMode || !config || store.cargado) return;
  store.cargado = true;
  try{ store.estado = normalizar(await leerArchivoCobros(config, 'ordenes-estado.json').catch(() => null)); }
  catch(e){ /* sin permiso o sin conexión: queda lo de memoria */ }
  avisar();
}

// Lee antes de escribir para no pisar lo que marcó otra persona, aplica el cambio y guarda.
async function cambiar(aplicar){
  store.estado = aplicar(normalizar(store.estado)); avisar();
  if(store.live && store.config){
    const actual = normalizar(await leerArchivoCobros(store.config, 'ordenes-estado.json').catch(() => null));
    const nuevo = aplicar(actual);
    await guardarArchivoCobros(store.config, 'ordenes-estado.json', nuevo);
    store.estado = nuevo; avisar();
  }
}
export const anularOrden = (id, por, motivo) => cambiar(e => ({ ...e, anuladas: { ...e.anuladas, [id]: { por: por || '', fecha: new Date().toISOString(), motivo: motivo || '' } } }));
export const restaurarOrden = id => cambiar(e => { const a = { ...e.anuladas }; delete a[id]; return { ...e, anuladas: a }; });
/** Anota que se creó el correo de solicitud de esa orden (la última vez cuenta). */
export const registrarSolicitudOrden = (id, por) => cambiar(e => ({ ...e, solicitudes: { ...e.solicitudes, [id]: { por: por || '', fecha: new Date().toISOString() } } }));

/** Lo anulado y las solicitudes; se vuelve a dibujar cuando algo cambia. */
export function useOrdenesEstado(){
  const [, setV] = useState(store.version);
  useEffect(() => { oyentes.add(setV); setV(store.version); return () => { oyentes.delete(setV); }; }, []);
  const anular = useCallback(anularOrden, []);
  return { estado: store.estado, anular, restaurar: restaurarOrden, registrarSolicitud: registrarSolicitudOrden, version: store.version, vacio };
}

// Revisión de respuestas a las propuestas (2026-12-01): busca en el correo de Gerencia, en el mismo hilo de cada propuesta que sigue «Creada» o «Respondida», si el cliente respondió (y si parece una aceptación).
// Antes vivía dentro de «Propuestas enviadas» y solo corría al abrir esa lista; ahora también la hace sola una vez al día quien tenga acceso al buzón (ver usePropuestas.js). Solo LEE el correo; lo que se guarda es el aviso
// en el archivo de datos de la propuesta.
import { leerCorreosBandeja, actualizarPropuesta } from './graph';
import { respuestaDePropuesta } from './respuestaPropuesta';
import { CORREO_GERENCIA_ACCESO } from './solicitudAccesoExpediente';

/** → { propuestas (con lo nuevo ya aplicado), nuevas: [{ p, tipo }] }. `silencioso`: sin ventanitas de permisos (revisión automática). Lanza el error si no se pudo leer el correo. */
export async function revisarRespuestas(config, propuestas, { silencioso = false } = {}){
  let lista = propuestas;
  const nuevas = [];
  const vigilar = propuestas.filter(p => p.conversacion && (p.estado === 'creada' || p.estado === 'respondida' || !p.estado));
  if(!vigilar.length) return { propuestas: lista, nuevas };
  const desde = vigilar.map(p => String(p.creadoEn || p.fecha).slice(0, 10)).sort()[0];
  const correos = await leerCorreosBandeja(CORREO_GERENCIA_ACCESO || 'gerencia@lexaraabogados.com', desde, 300, silencioso);
  for(const p of vigilar){
    const r = respuestaDePropuesta(p, correos);
    if(!r || (p.respuesta && p.respuesta.correoId === r.correo.id)) continue;
    const respuesta = { tipo: r.tipo, correoId: r.correo.id, fecha: r.correo.fecha, de: r.correo.remitenteNombre || r.correo.remitente, asunto: r.correo.asunto, resumen: String(r.correo.resumen || '').slice(0, 300), enlace: r.correo.enlace || '', total: r.total };
    try{ const nuevo = await actualizarPropuesta(config, p.numero, { estado: 'respondida', respuesta }); lista = lista.map(x => x.numero === p.numero ? nuevo : x); nuevas.push({ p, tipo: r.tipo }); }
    catch(e){ console.error(e); }
  }
  return { propuestas: lista, nuevas };
}

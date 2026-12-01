// Solicitudes de factura electrónica y de orden de compra vistas en el correo de Soporte (2026-12-01, pedido del usuario: «mirar el correo de Soporte las solicitudes tanto de órdenes de compra como
// facturas electrónicas»). El portal arma cada correo con un asunto que depende del documento («Emisión de factura electrónica …», «Generación de número de orden de compra …»); aquí se reconoce, en
// «Elementos enviados» de Soporte, qué correo corresponde a cada documento y si ya tiene respuesta en la Bandeja de entrada (misma conversación). NO se mira nada de pagos: eso lo maneja Beatriz.
// Funciones puras, sin red. `datos` = { enviados, respuestas } de leerSolicitudesDeSoporte.
import { asuntoSolicitudDocumento } from './correoSolicitudDocumento';

const normAsunto = s => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/^\s*((re|rv|fw|fwd|enc)\s*:\s*)+/i, '').replace(/\s+/g, ' ').trim();
const dia = v => String(v || '').slice(0, 10);
const diasEntre = (a, b) => { const f = s => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s || ''); return m ? Date.UTC(+m[1], +m[2] - 1, +m[3]) : null; }; const x = f(a), y = f(b); return x == null || y == null ? null : Math.round((y - x) / 86400000); };
const hoyLocal = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const fechaBogota = instante => { const d = new Date(instante); return isNaN(d) ? dia(instante) : d.toLocaleDateString('en-CA', { timeZone: 'America/Bogota' }); };

/**
 * Empareja cada documento con su correo de solicitud. Si varios documentos comparten asunto (mismo cliente, etapa y proceso), se emparejan en orden: el documento más reciente con el correo más
 * reciente, y así hacia atrás. → Map(id del documento → { enviada: { fecha, para, asunto, conversacion } | null, respuesta: { fecha, de, nombre, resumen, enlace, cantidad } | null }).
 * `clienteDe(doc)` devuelve el registro del cliente del documento.
 */
export function emparejarSolicitudes({ tipo, documentos, clienteDe, datos }){
  const salida = new Map();
  const enviados = (datos && datos.enviados) || [], respuestas = (datos && datos.respuestas) || [];
  const porAsunto = new Map();
  enviados.forEach(e => { const k = normAsunto(e.asunto); if(!porAsunto.has(k)) porAsunto.set(k, []); porAsunto.get(k).push(e); });
  porAsunto.forEach(l => l.sort((a, b) => String(a.fecha).localeCompare(String(b.fecha))));
  const gruposDocs = new Map();
  (documentos || []).forEach(d => {
    const k = normAsunto(asuntoSolicitudDocumento({ tipo, documento: d, cliente: clienteDe ? clienteDe(d) : null }));
    if(!gruposDocs.has(k)) gruposDocs.set(k, []);
    gruposDocs.get(k).push(d);
  });
  gruposDocs.forEach((docs, k) => {
    docs.sort((a, b) => (Number(a.id) || 0) - (Number(b.id) || 0));
    const correos = porAsunto.get(k) || [];
    docs.forEach((d, i) => {
      const e = correos[correos.length - (docs.length - i)] || null;   // alineado por el final: el último documento con el último correo
      let respuesta = null;
      if(e){
        const mias = respuestas.filter(r => r.conversacion && r.conversacion === e.conversacion && String(r.fecha) > String(e.fecha)).sort((a, b) => String(a.fecha).localeCompare(String(b.fecha)));
        if(mias.length) respuesta = { fecha: mias[0].fecha, de: mias[0].de, nombre: mias[0].nombre, resumen: mias[0].resumen, enlace: mias[0].enlace, cantidad: mias.length };
      }
      salida.set(d.id, { enviada: e ? { fecha: e.fecha, para: e.para, asunto: e.asunto, conversacion: e.conversacion } : null, respuesta });
    });
  });
  return salida;
}

/**
 * Estado de la solicitud de un documento, para mostrar: { clave: 'respondida' | 'enviada' | 'borrador' | 'sin' | 'antigua', texto, detalle, tono: 'verde' | 'naranja' | 'amarillo' | 'rojo' | 'gris', dias }.
 * `par` = lo emparejado (o undefined); `registro` = {por, fecha} del borrador creado en el portal (si se anotó); `fechaDoc` = fecha del documento; `desdeISO` = desde cuándo se leyó el correo (lo anterior no se puede afirmar);
 * `leido` = si ya se leyó el correo de Soporte (si no, no se afirma nada).
 */
export function estadoSolicitud({ par, registro, fechaDoc, desdeISO, leido = true, hoy = hoyLocal() }){
  const dma = f => dia(f).split('-').reverse().join('-');
  if(par && par.respuesta){
    const quien = par.respuesta.nombre || par.respuesta.de || '';
    return { clave: 'respondida', texto: 'Respondida ' + dma(fechaBogota(par.respuesta.fecha)), tono: 'verde', detalle: 'Respondió ' + quien + (par.respuesta.cantidad > 1 ? ' (' + par.respuesta.cantidad + ' respuestas)' : '') + ': «' + String(par.respuesta.resumen || '').replace(/\s+/g, ' ').slice(0, 160) + '»' };
  }
  if(par && par.enviada){
    const f = fechaBogota(par.enviada.fecha), d = diasEntre(f, hoy);
    return { clave: 'enviada', texto: 'Enviada ' + dma(f), tono: d != null && d >= 3 ? 'naranja' : 'gris', dias: d, detalle: 'Enviada el ' + dma(f) + ' a ' + (par.enviada.para || []).join(', ') + (d != null ? ' (hace ' + d + (d === 1 ? ' día' : ' días') + ' y sin respuesta en la bandeja de Soporte)' : '') };
  }
  if(registro) return { clave: 'borrador', texto: 'Borrador ' + dma(registro.fecha), tono: 'amarillo', detalle: 'Se creó el correo el ' + dma(registro.fecha) + (registro.por ? ' (' + registro.por + ')' : '') + ' pero no aparece enviado en Soporte todavía.' };
  if(!leido) return null;
  if(desdeISO && dia(fechaDoc) && dia(fechaDoc) < dia(desdeISO)) return { clave: 'antigua', texto: '', tono: 'gris', detalle: 'Es anterior al período que se revisa en el correo de Soporte.' };
  return { clave: 'sin', texto: 'Sin solicitud', tono: 'gris', detalle: 'No encontré en Elementos enviados de Soporte el correo de solicitud de este documento.' };
}

export const textoEstadoSolicitud = s => (s && s.texto) || '';
/** Filtro de los chips de solicitud: 'todas' | 'sin' (sin solicitud) | 'esperando' (enviada sin respuesta) | 'respondida'. */
export function coincideSolicitud(chip, s){
  if(!chip || chip === 'todas') return true;
  if(!s) return false;
  if(chip === 'sin') return s.clave === 'sin';
  if(chip === 'esperando') return s.clave === 'enviada' || s.clave === 'borrador';
  if(chip === 'respondida') return s.clave === 'respondida';
  return true;
}

// Gestión de las Órdenes de compra (2026-12-01, mejoras aprobadas por el usuario): qué órdenes siguen sin factura, cuánto está pendiente de facturar, órdenes anuladas, aviso de duplicados y
// búsqueda ampliada. Funciones puras, sin red. `estado` = { anuladas: { [id]: { por, fecha } }, solicitudes: { [id]: { por, fecha } } } (lo guarda useOrdenesEstado en SharePoint).
import { computeOrdenCompraTotals, fechaFromPartes, clienteForOrdenCompra, procesoForOrdenCompra, ordenCompraNumero, facturaNumero, fmtMonto } from './graph';
import { facturaDeOrden } from './cruceFacturasOrdenes';

const norm = s => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9% ]+/g, ' ').replace(/\s+/g, ' ').trim();
const hoyLocal = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const diasEntre = (a, b) => { const f = s => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s || ''); return m ? Date.UTC(+m[1], +m[2] - 1, +m[3]) : null; }; const x = f(a), y = f(b); return x == null || y == null ? null : Math.round((y - x) / 86400000); };

export const fechaDeOrden = oc => fechaFromPartes(oc.Dia, oc.Mes, oc.Anio) || String(oc.Fecha || '').slice(0, 10) || '';
/** Seguimiento de «Sin factura» (2026-12-14, pedido del usuario): solo cuentan las órdenes de este año en adelante; las anteriores quedan en «Todas» pero no en «Sin factura». Si la orden no tiene fecha se deja (no se sabe que sea vieja). */
export const ANIO_SEGUIMIENTO = 2026;
export const enSeguimiento = f => !f.fecha || Number(String(f.fecha).slice(0, 4)) >= ANIO_SEGUIMIENTO;
export const estaAnulada = (estado, id) => !!(estado && estado.anuladas && estado.anuladas[id]);
/** Las órdenes que cuentan (sin las anuladas): para los cálculos de «Etapas por cobrar» y los avisos. */
export const ordenesVigentes = (ordenes, estado) => (ordenes || []).filter(o => !estaAnulada(estado, o.id));

/**
 * Una fila por orden: { oc, factura, metodo, anulada, solicitud, fecha, dias (desde que se hizo, solo si no tiene factura), total, dudoso (cruce no exacto) }.
 * `ordenes` debe ser la lista COMPLETA (el cruce con facturas se hace sobre todas, anuladas incluidas, como siempre).
 */
export function filasOrdenes({ ordenes, facturas, estado, hoy = hoyLocal() }){
  return (ordenes || []).map(oc => {
    const { factura, metodo } = facturaDeOrden(facturas, oc, ordenes);
    const anulada = estaAnulada(estado, oc.id);
    const fecha = fechaDeOrden(oc);
    return {
      oc, factura, metodo, anulada, solicitud: (estado && estado.solicitudes && estado.solicitudes[oc.id]) || null, fecha,
      dias: !factura && !anulada && fecha ? diasEntre(fecha, hoy) : null, total: computeOrdenCompraTotals(oc).total || 0,
      dudoso: !!factura && !!metodo && metodo !== 'Exacto' && metodo !== 'Manual',
    };
  });
}

/** Contadores de arriba: sin factura (y cuánto suman, y la más vieja), con factura, cruces dudosos y anuladas. */
export function resumenFilas(filas){
  const sin = filas.filter(f => !f.factura && !f.anulada && enSeguimiento(f));
  const dias = sin.map(f => f.dias).filter(d => d != null);
  return {
    total: filas.filter(f => !f.anulada).length,
    sinFactura: sin.length, totalPendiente: sin.reduce((s, f) => s + (Number(f.total) || 0), 0), masVieja: dias.length ? Math.max(...dias) : null,
    conFactura: filas.filter(f => !!f.factura && !f.anulada).length, dudosos: filas.filter(f => f.dudoso && !f.anulada).length, anuladas: filas.filter(f => f.anulada).length,
  };
}

/** Filtro de los chips: 'todas' | 'sin' | 'con' | 'dudoso' | 'anuladas'. Las anuladas solo salen en «Todas» y «Anuladas». */
export function coincideChip(chip, f){
  if(chip === 'anuladas') return f.anulada;
  if(chip === 'sin') return !f.factura && !f.anulada && enSeguimiento(f);
  if(chip === 'con') return !!f.factura && !f.anulada;
  if(chip === 'dudoso') return f.dudoso && !f.anulada;
  return true;
}

/** Texto en que busca el cuadro de búsqueda: número, contrato, proceso, cliente, etapa, descripciones de las líneas y número de la factura. */
export function textoBuscableOrden(oc, { clientes, procesos, factura }){
  const cliente = clienteForOrdenCompra(clientes, oc);
  const proceso = procesoForOrdenCompra(procesos, oc);
  const lineas = [1, 2, 3, 4, 5, 6].map(n => oc['Descripcion' + n] || oc['Descripción' + n] || '').join(' ');
  return [ordenCompraNumero(oc), oc.Contrato, oc.Proceso, proceso && proceso.Radicado, cliente && cliente.RazonSocial, oc.EtapaContrato, oc.Observacion, lineas, factura ? facturaNumero(factura) : ''].map(x => String(x ?? '')).join(' ').toLowerCase();
}

/** ¿Ya hay una orden vigente del mismo contrato y la misma etapa? (para avisar al guardar). Devuelve esa orden o null. */
export function duplicadoDeOrden(form, ordenes, idActual, estado){
  const contrato = norm(form && form.Contrato), etapa = norm(form && form.EtapaContrato);
  if(!contrato || !etapa) return null;
  return (ordenes || []).find(o => o.id !== idActual && !estaAnulada(estado, o.id) && norm(o.Contrato) === contrato && norm(o.EtapaContrato) === etapa) || null;
}

export const textoDias = d => d == null ? '' : d <= 0 ? 'hoy' : d === 1 ? 'hace 1 día' : `hace ${d} días`;
export { fmtMonto };

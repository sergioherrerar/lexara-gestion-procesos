// Factura de RDL del mes (2026-12-01, para «Vigilancia RDL»): cada mes RDL factura la vigilancia judicial POR PROCESO («SERVICIO DE VIGILANCIA JUDICIAL A NIVEL NACIONAL», cantidad × $4.200 + IVA 19%) y a veces
// otros servicios (p. ej. radicación de documentos). La factura se guarda como «Factura RDL.pdf» en «ADMINISTRACION / 1 Soportes de gastos MD / {Año} / {Mes}». Aquí se LEE ese PDF en el navegador (sin IA)
// para saber cuántos procesos cobraron y a qué tarifa, y así calcular cuánto cuestan los procesos terminados que siguen cobrando. Solo lee.
import { listarSoportesGastosDelMes, graphDescargarArchivo } from './graph';
import { textoDePdf } from './adjuntosLexIA';

const monto = s => Number(String(s || '').replace(/,/g, '')) || 0;   // «4,200.00» → 4200 (la factura usa coma de miles y punto decimal)
const MAYUS = 'A-ZÁÉÍÓÚÑ';

/** Del texto de la factura: { numero, fecha (AAAA-MM-DD), cantidad, precio, subtotalVigilancia, otros: [{ item, cantidad, precio }], subtotal, iva, total } o null si no parece una factura de RDL. */
export function parsearFacturaRDL(texto){
  const t = String(texto || '').replace(/\s+/g, ' ');
  if(!/VIGILANCIA JUDICIAL/i.test(t)) return null;
  // número de factura: el primero «RDL####» que no sea el rango de numeración autorizado («Desde N° RDL1783 hasta RDL2000»)
  let numero = '';
  for(const m of t.matchAll(/RDL\s?(\d{3,5})/g)){
    const antes = t.slice(Math.max(0, m.index - 14), m.index);
    if(/Desde N°\s*$|hasta\s*$|N°\s*$/i.test(antes)) continue;
    numero = 'RDL' + m[1]; break;
  }
  const f = /Fecha de creaci[oó]n:?\s*(\d{2})\/(\d{2})\/(\d{4})/i.exec(t);
  const lineas = [];
  const re = new RegExp('(?:^|\\s)(\\d{1,2})\\s+([' + MAYUS + '][' + MAYUS + ' ,.\\-/]{6,}?)\\s+Servicio\\s+(\\d{1,5})\\s+\\$\\s*([\\d.,]+)', 'g');
  for(const m of t.matchAll(re)) lineas.push({ item: m[2].trim(), cantidad: Number(m[3]), precio: monto(m[4]) });
  const vig = lineas.find(l => /VIGILANCIA JUDICIAL/.test(l.item));
  if(!vig) return null;
  const subtotal = /Subtotal\s+\$\s*([\d.,]+)\s+Iva/i.exec(t), iva = /Iva\s*\(?[\d.,]*%?\)?\s+\$\s*([\d.,]+)/i.exec(t), total = /\bTotal\s+\$\s*([\d.,]+)/.exec(t);
  return {
    numero, fecha: f ? `${f[3]}-${f[2]}-${f[1]}` : '', cantidad: vig.cantidad, precio: vig.precio, subtotalVigilancia: vig.cantidad * vig.precio,
    otros: lineas.filter(l => l !== vig), subtotal: subtotal ? monto(subtotal[1]) : 0, iva: iva ? monto(iva[1]) : 0, total: total ? monto(total[1]) : 0,
  };
}

/**
 * Busca y lee «Factura RDL» de un mes (AAAA-MM) en la carpeta de soportes de gastos. → { estado: 'ok', factura, archivo, url } | { estado: 'sin-factura' } | { estado: 'no-legible', archivo, url }.
 * Si hay más de una factura de RDL ese mes, toma la primera que se pueda leer.
 */
export async function leerFacturaRDLDelMes(shareUrl, mes){
  if(!shareUrl) return { estado: 'sin-factura' };
  const archivos = (await listarSoportesGastosDelMes(shareUrl, mes + '-01')).filter(a => /\.pdf$/i.test(a.nombre) && /rdl|research ?& ?development/i.test(a.nombre));
  if(!archivos.length) return { estado: 'sin-factura' };
  for(const a of archivos){
    try{
      const file = await graphDescargarArchivo(a.driveId, a.itemId);
      const factura = parsearFacturaRDL(await textoDePdf(new Uint8Array(await file.arrayBuffer())));
      if(factura) return { estado: 'ok', factura, archivo: a.nombre, url: a.url };
    }catch(err){ console.error(err); }
  }
  return { estado: 'no-legible', archivo: archivos[0].nombre, url: archivos[0].url };
}

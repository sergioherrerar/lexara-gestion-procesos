// Excel de la lista de Órdenes de compra (lo que se está viendo, con los chips, la búsqueda y los filtros ya aplicados) — formato Lexara: encabezado verde #004941 con Aptos Narrow blanco,
// fila congelada, filtros, valores en pesos y números a la derecha. (2026-12-01.)
import { estilizarEncabezadoXlsx, fechaISOaExcel } from './informeTutelas';

const BORDE = { style: 'thin', color: { argb: 'FFE0E2E0' } };

/** `filas`: [{ numero, cliente, contrato, proceso, etapa, fecha, subtotal, iva, total, factura, fechaFactura, estado, dias, solicitud }] */
export async function generarExcelOrdenesCompra(filas, filtrosTexto = ''){
  const { default: ExcelJS } = await import('exceljs');
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Órdenes de compra');
  const columnas = ['No. orden', 'Cliente', 'Contrato', 'Proceso', 'Etapa', 'Fecha', 'Subtotal', 'IVA', 'Total', 'Factura', 'Fecha factura', 'Estado', 'Días sin facturar', 'Solicitud del correo'];
  ws.columns = [14, 36, 24, 16, 22, 13, 16, 16, 16, 12, 14, 16, 12, 30].map(width => ({ width }));
  estilizarEncabezadoXlsx(ws.addRow(columnas));
  filas.forEach(f => ws.addRow([f.numero, f.cliente, f.contrato, f.proceso, f.etapa, fechaISOaExcel(f.fecha), f.subtotal, f.iva, f.total, f.factura, fechaISOaExcel(f.fechaFactura), f.estado, f.dias == null ? '' : f.dias, f.solicitud]));
  const derecha = [7, 8, 9, 10, 13];
  ws.eachRow((row, n) => {
    if(n === 1) return;
    row.eachCell({ includeEmpty: true }, (cell, col) => {
      cell.font = { name: 'Aptos Narrow', size: 11, color: { argb: 'FF1C2624' } };
      cell.border = { top: BORDE, bottom: BORDE, left: BORDE, right: BORDE };
      cell.alignment = { vertical: 'middle', wrapText: true, horizontal: derecha.includes(col) || col === 6 || col === 11 ? 'right' : 'left' };
      if(n % 2 === 1) cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF7F8F7' } };
    });
  });
  [7, 8, 9].forEach(c => { ws.getColumn(c).numFmt = '"$"#,##0.00'; });
  [6, 11].forEach(c => { ws.getColumn(c).numFmt = 'dd/mm/yyyy'; });
  ws.views = [{ state: 'frozen', ySplit: 1 }];
  ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: columnas.length } };
  if(filtrosTexto){ const n = wb.addWorksheet('Filtros'); n.addRow(['Lo que se veía al descargar: ' + filtrosTexto]); n.getColumn(1).width = 100; }
  const buffer = await wb.xlsx.writeBuffer();
  const url = URL.createObjectURL(new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
  const a = document.createElement('a');
  a.href = url; a.download = `Órdenes de compra ${new Date().toISOString().slice(0, 10)}.xlsx`;
  document.body.appendChild(a); a.click(); a.remove(); URL.revokeObjectURL(url);
}

/** `filas`: [{ numero, cliente, contrato, proceso, etapa, fecha, subtotal, iva, total, estado, solicitud }] — la lista de Facturas (sin nada de pagos). */
export async function generarExcelFacturasLista(filas, filtrosTexto = ''){
  const { default: ExcelJS } = await import('exceljs');
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Facturas');
  const columnas = ['No. factura', 'Cliente', 'Contrato', 'Proceso', 'Etapa', 'Fecha', 'Subtotal', 'IVA', 'Total', 'Estado', 'Solicitud en Soporte'];
  ws.columns = [14, 36, 24, 16, 22, 13, 16, 16, 16, 16, 28].map(width => ({ width }));
  estilizarEncabezadoXlsx(ws.addRow(columnas));
  filas.forEach(f => ws.addRow([f.numero, f.cliente, f.contrato, f.proceso, f.etapa, fechaISOaExcel(f.fecha), f.subtotal, f.iva, f.total, f.estado, f.solicitud]));
  const derecha = [6, 7, 8, 9];
  ws.eachRow((row, n) => {
    if(n === 1) return;
    row.eachCell({ includeEmpty: true }, (cell, col) => {
      cell.font = { name: 'Aptos Narrow', size: 11, color: { argb: 'FF1C2624' } };
      cell.border = { top: BORDE, bottom: BORDE, left: BORDE, right: BORDE };
      cell.alignment = { vertical: 'middle', wrapText: true, horizontal: derecha.includes(col) ? 'right' : 'left' };
      if(n % 2 === 1) cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF7F8F7' } };
    });
  });
  [7, 8, 9].forEach(c => { ws.getColumn(c).numFmt = '"$"#,##0.00'; });
  ws.getColumn(6).numFmt = 'dd/mm/yyyy';
  ws.views = [{ state: 'frozen', ySplit: 1 }];
  ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: columnas.length } };
  if(filtrosTexto){ const n = wb.addWorksheet('Filtros'); n.addRow(['Lo que se veía al descargar: ' + filtrosTexto]); n.getColumn(1).width = 100; }
  const buffer = await wb.xlsx.writeBuffer();
  const url = URL.createObjectURL(new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
  const a = document.createElement('a');
  a.href = url; a.download = `Facturas ${new Date().toISOString().slice(0, 10)}.xlsx`;
  document.body.appendChild(a); a.click(); a.remove(); URL.revokeObjectURL(url);
}

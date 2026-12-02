// Excel de la lista de Tutelas (lo que se ve en pantalla, ya filtrado) y del informe de cumplimiento de contestaciones — formato Lexara: encabezado verde #004941 con Aptos Narrow blanco,
// fila congelada, números y fechas a la derecha. (2026-12-01.)
import { estilizarEncabezadoXlsx, fechaISOaExcel, COLOR_ENCABEZADO_XLSX } from './informeTutelas';

function descargar(buffer, nombre){
  const blob = new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = nombre;
  document.body.appendChild(a); a.click(); a.remove();
  URL.revokeObjectURL(url);
}
const hoy = () => new Date().toISOString().slice(0, 10);
const BORDE = { style: 'thin', color: { argb: 'FFE0E2E0' } };
function estilizarCuerpo(ws, desdeFila, derechaDesde = []){
  ws.eachRow((row, n) => {
    if(n < desdeFila) return;
    row.eachCell({ includeEmpty: true }, (cell, col) => {
      cell.font = { name: 'Aptos Narrow', size: 11, color: { argb: 'FF1C2624' } };
      cell.border = { top: BORDE, bottom: BORDE, left: BORDE, right: BORDE };
      cell.alignment = { vertical: 'middle', wrapText: true, horizontal: derechaDesde.includes(col) ? 'right' : 'left' };
      if((n - desdeFila) % 2 === 1) cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF7F8F7' } };
    });
  });
}

/** `filas`: [{ NoTutela, Entidad, Cliente, TipoRespuesta, FechaNotificacion, FechaVencimiento, Dias (texto), Abogado, Tema, Contestacion (texto), FechaContestacion }] */
export async function generarExcelListaTutelas(filas, filtrosTexto = ''){
  const { default: ExcelJS } = await import('exceljs');
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Tutelas');
  const columnas = ['No Tutela', 'Entidad', 'Cliente', 'Tipo Respuesta', 'Fecha Notificación', 'Vencimiento', 'Plazo', 'Abogado Respuesta', 'Tema', 'Contestación', 'Fecha contestación'];
  ws.columns = [12, 18, 36, 18, 16, 16, 20, 26, 28, 22, 18].map(width => ({ width }));
  estilizarEncabezadoXlsx(ws.addRow(columnas));
  filas.forEach(f => {
    const no = f.NoTutela == null || f.NoTutela === '' ? '' : (Number.isFinite(Number(f.NoTutela)) ? Number(f.NoTutela) : f.NoTutela);
    ws.addRow([no, f.Entidad || '', f.Cliente || '', f.TipoRespuesta || '', fechaISOaExcel(f.FechaNotificacion), fechaISOaExcel(f.FechaVencimiento), f.Dias || '', f.Abogado || '', f.Tema || '', f.Contestacion || '', fechaISOaExcel(f.FechaContestacion)]);
  });
  estilizarCuerpo(ws, 2, [1, 5, 6, 11]);
  [5, 6, 11].forEach(c => { ws.getColumn(c).numFmt = 'dd/mm/yyyy'; });
  ws.views = [{ state: 'frozen', ySplit: 1 }];
  ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: columnas.length } };
  if(filtrosTexto){ const n = wb.addWorksheet('Filtros'); n.addRow(['Lo que se veía al descargar: ' + filtrosTexto]); n.getColumn(1).width = 100; }
  descargar(await wb.xlsx.writeBuffer(), `Tutelas ${hoy()}.xlsx`);
}

/** `grupos`: salida de agruparCumplimiento; `total`: totalCumplimiento; `detalle`: filas de cumplimientoContestaciones. */
export async function generarExcelCumplimientoTutelas({ titulo, porNombre, grupos, total, detalle }){
  const { default: ExcelJS } = await import('exceljs');
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Resumen', { views: [{ showGridLines: false }] });
  ws.columns = [{ width: 44 }, ...[10, 12, 10, 14, 12, 12, 12].map(width => ({ width }))];
  const t1 = ws.addRow([titulo]); ws.mergeCells(t1.number, 1, t1.number, 8);
  t1.getCell(1).font = { name: 'Aptos Narrow', size: 15, bold: true, color: { argb: COLOR_ENCABEZADO_XLSX } }; t1.height = 24;
  const n1 = ws.addRow(['% a tiempo = contestadas hasta el vencimiento ÷ (a tiempo + tarde + vencidas sin contestar). No cuenta las pendientes ni las marcadas contestadas sin fecha.']); ws.mergeCells(n1.number, 1, n1.number, 8);
  n1.getCell(1).font = { name: 'Aptos Narrow', size: 10, italic: true, color: { argb: 'FF5B6663' } }; n1.getCell(1).alignment = { wrapText: true }; n1.height = 28;
  ws.addRow([]);
  const cab = ws.addRow([porNombre, 'Total', 'A tiempo', 'Tarde', 'Sin dato', 'Vencidas', 'Pendientes', '% a tiempo']);
  estilizarEncabezadoXlsx(cab);
  const primera = cab.number + 1;
  [...grupos, total].forEach(g => ws.addRow([g.nombre, g.total, g.aTiempo, g.tarde, g.sinFecha, g.vencida, g.pendiente, g.pct == null ? '' : g.pct]));
  estilizarCuerpo(ws, primera, [2, 3, 4, 5, 6, 7, 8]);
  ws.getColumn(8).numFmt = '0%';
  const ult = ws.getRow(ws.rowCount);
  ult.eachCell(c => { c.font = { name: 'Aptos Narrow', size: 11, bold: true, color: { argb: COLOR_ENCABEZADO_XLSX } }; c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF52BBB5' } }; });
  const d = wb.addWorksheet('Detalle');
  d.columns = [12, 18, 36, 18, 14, 14, 16, 16, 18].map(width => ({ width }));
  estilizarEncabezadoXlsx(d.addRow(['No Tutela', 'Entidad', 'Cliente', 'Tipo Respuesta', 'Vencimiento', 'Venc. efectivo', 'Contestada el', 'Estado', 'Abogado']));
  const ETIQUETA = { 'a-tiempo': 'A tiempo', tarde: 'Tarde', 'sin-fecha': 'Contestada sin fecha', 'sin-registro': 'Sin registro (venció hace más de 15 días)', vencida: 'Vencida sin contestar', pendiente: 'Pendiente' };
  detalle.forEach(f => {
    const no = Number.isFinite(Number(f.t.NoTutela)) && f.t.NoTutela !== '' ? Number(f.t.NoTutela) : (f.t.NoTutela || '');
    d.addRow([no, f.t.Entidad || '', f.t.Cliente || '', f.t.TipoRespuesta || '', fechaISOaExcel(f.venc), fechaISOaExcel(f.ef), fechaISOaExcel(f.fc), ETIQUETA[f.estado] || f.estado, f.t.AbogadoRespuesta || '']);
  });
  estilizarCuerpo(d, 2, [1, 5, 6, 7]);
  [5, 6, 7].forEach(c => { d.getColumn(c).numFmt = 'dd/mm/yyyy'; });
  d.views = [{ state: 'frozen', ySplit: 1 }];
  d.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: 9 } };
  descargar(await wb.xlsx.writeBuffer(), `Cumplimiento de contestaciones de tutelas ${hoy()}.xlsx`);
}

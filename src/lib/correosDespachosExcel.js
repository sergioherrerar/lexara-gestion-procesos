// Excel de «Correo de despachos» (2026-12-01): una hoja con cada correo (clase, proceso, lo detectado y si ya se atendió) y otra con el resumen por proceso y por clase. Las columnas numéricas, a la derecha.
import { COLOR_ENCABEZADO } from './informeSOS';
import { TIPOS_CORREO } from './ramaResumen';
import { isoBogota } from './correosDespachos';

const dma = iso => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso || ''); return m ? `${m[3]}/${m[2]}/${m[1]}` : ''; };
function encabezar(ws, columnas){
  ws.columns = columnas;
  ws.getRow(1).eachCell(cell => {
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLOR_ENCABEZADO } };
    cell.font = { name: 'Calibri', size: 11, bold: true, color: { argb: 'FFFFFFFF' } };
    cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
  });
  ws.views = [{ state: 'frozen', ySplit: 1 }];
}

/** filas: correos clasificados (clasificarMensajes) ya filtrados; estados: { id: { estado, por, cuando } }; textoTermino(f) → texto del término (opcional). */
export async function generarExcelCorreos(nombreArchivo, { filas, estados, textoTermino }){
  const { default: ExcelJS } = await import('exceljs');
  const wb = new ExcelJS.Workbook();
  const w1 = wb.addWorksheet('Correos');
  encabezar(w1, [{ header: 'Recibido', key: 'r', width: 14 }, { header: 'De', key: 'de', width: 32 }, { header: 'Asunto', key: 'a', width: 60 }, { header: 'Clase', key: 'c', width: 18 }, { header: 'Proceso', key: 'p', width: 24 }, { header: 'Cliente', key: 'cl', width: 30 }, { header: 'Abogado', key: 'ab', width: 22 }, { header: 'Audiencia detectada', key: 'au', width: 22 }, { header: 'Término detectado', key: 't', width: 34 }, { header: 'Estado', key: 'e', width: 26 }]);
  const orden = filas.slice().sort((a, b) => String(b.fecha).localeCompare(String(a.fecha)));
  orden.forEach(f => {
    const p = f.procesos[0] || null;
    const est = estados && estados[f.id];
    w1.addRow({
      r: dma(isoBogota(f.fecha)), de: f.remitenteNombre || f.remitente, a: f.asunto, c: TIPOS_CORREO[f.cls.tipo] || '', p: f.procesos.map(x => x.Radicado || x.NoCompleto).join(' / '), cl: p ? p.Cliente || '' : '', ab: p ? p.AbogadoEncargado || p.Apoderado || '' : '',
      au: f.cls.audiencia ? dma(f.cls.audiencia.fecha) + (f.cls.audiencia.hora ? ' ' + f.cls.audiencia.hora : '') + (f.cls.audiencia.cancelada ? ' (cancelada)' : '') : '',
      t: f.cls.terminoDias > 0 ? (textoTermino ? textoTermino(f) : f.cls.terminoDias + ' días') : '', e: est ? (est.estado === 'descartado' ? 'Descartado' : 'Atendido') + (est.por ? ' por ' + est.por : '') : (f.cls.ruido ? '' : 'Pendiente'),
    });
  });

  // Resumen por proceso: cuántos correos de cada clase
  const w2 = wb.addWorksheet('Por proceso');
  encabezar(w2, [{ header: 'Proceso', key: 'p', width: 24 }, { header: 'Cliente', key: 'cl', width: 30 }, { header: 'Abogado', key: 'ab', width: 22 }, { header: 'Correos', key: 'n', width: 10 }, { header: 'Audiencias', key: 'au', width: 12 }, { header: 'Traslados y términos', key: 'tr', width: 14 }, { header: 'Sentencias', key: 'se', width: 12 }, { header: 'Desistimientos', key: 'de', width: 14 }, { header: 'Autos y oficios', key: 'ao', width: 14 }, { header: 'Pendientes de atender', key: 'pe', width: 14 }]);
  const mapa = new Map();
  filas.filter(f => !f.cls.ruido).forEach(f => {
    const claves = f.procesos.length ? f.procesos : [null];
    claves.forEach(p => {
      const k = p ? String(p.id) : '(sin proceso)';
      if(!mapa.has(k)) mapa.set(k, { p: p ? p.Radicado || p.NoCompleto : '(sin proceso del portal)', cl: p ? p.Cliente || '' : '', ab: p ? p.AbogadoEncargado || p.Apoderado || '' : '', n: 0, au: 0, tr: 0, se: 0, de: 0, ao: 0, pe: 0 });
      const x = mapa.get(k); x.n++;
      const t = f.cls.tipo;
      if(t === 'audiencia') x.au++; else if(t === 'traslado' || f.cls.terminoDias > 0) x.tr++; else if(t === 'sentencia') x.se++; else if(t === 'desistimiento') x.de++; else if(t === 'auto' || t === 'oficio') x.ao++;
      if(!(estados && estados[f.id])) x.pe++;
    });
  });
  [...mapa.values()].sort((a, b) => b.pe - a.pe || b.n - a.n).forEach(x => w2.addRow(x));
  ['n', 'au', 'tr', 'se', 'de', 'ao', 'pe'].forEach(k => { w2.getColumn(k).alignment = { horizontal: 'right' }; });

  const buffer = await wb.xlsx.writeBuffer();
  const blob = new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = `${nombreArchivo}.xlsx`;
  document.body.appendChild(a); a.click(); a.remove();
  URL.revokeObjectURL(url);
}

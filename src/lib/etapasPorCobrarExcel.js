// Excel de «Etapas por cobrar» (2026-12-01): una hoja de resumen por cliente (salarios mínimos pendientes), una con las etapas por cobrar, con la evidencia y la validación, y una con las que ya tienen orden de compra
// y falta facturar. Los salarios van en CANTIDADES (no en pesos: los procesos largos se cobran en años distintos) y las columnas numéricas, alineadas a la derecha.
import { COLOR_ENCABEZADO } from './informeSOS';

const dma = f => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(f || ''); return m ? `${m[3]}/${m[2]}/${m[1]}` : ''; };
const dias = f => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(f || ''); return m ? Math.floor((Date.now() - new Date(+m[1], +m[2] - 1, +m[3]).getTime()) / 86400000) : null; };
function encabezar(ws, columnas){
  ws.columns = columnas;
  ws.getRow(1).eachCell(cell => {
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLOR_ENCABEZADO } };
    cell.font = { name: 'Calibri', size: 11, bold: true, color: { argb: 'FFFFFFFF' } };
    cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
  });
  ws.views = [{ state: 'frozen', ySplit: 1 }];
}
const salariosOk = x => (x.salarios > 0 && x.salarios <= 500 ? x.salarios : 0);

/**
 * Excel para que el CLIENTE (Grupo Colmédica) valide las etapas de contrato por cobrar (2026-12-14, pedido del usuario). Va en dos hojas, para que se vea clarísimo:
 *  · «1 Con pieza» — etapas que el equipo YA VALIDÓ con la pieza asociada (la contestación, el auto, la sentencia…): son las que están listas para solicitar la orden de compra.
 *  · «2 En espera» — etapas que parecen por cobrar pero que el equipo revisó y considera que todavía NO han ocurrido; el cliente confirma o corrige.
 * No lleva valores ni salarios. filas (de cada grupo): [{ entidad, cliente, radicado, completo, despacho, estadoProceso, etapa, contrato, observacion, pieza, certificadaPor, fechaCertificacion, detectado }].
 */
export async function generarExcelValidacionCliente(nombreArchivo, { conPieza = [], enEspera = [], etapasContrato = [], nombreCliente = 'Grupo Colmédica' }){
  const { default: ExcelJS } = await import('exceljs');
  const wb = new ExcelJS.Workbook();
  const COMUN = 'No encontramos en el proceso evidencia de que esta etapa haya ocurrido.';
  const OPC1 = ['Sí - la etapa ocurrió', 'No - la etapa no ha ocurrido', 'Por revisar'];
  const OPC2 = ['Sí - aún no ha ocurrido', 'No - ya ocurrió', 'Por revisar'];
  const wi = wb.addWorksheet('Instrucciones');
  wi.columns = [{ width: 120 }];
  [['Etapas por validar — ' + nombreCliente, 'titulo'], [''],
    ['Fecha de generación: ' + new Date().toLocaleDateString('es-CO'), ''], [''],
    ['Este archivo tiene cuatro hojas:', 'negrita'], [''],
    ['HOJA «Resumen por proceso» — ' + new Set(etapasContrato.map(e => e.contrato + '|' + e.radicado)).size + ' proceso(s)', 'azul'],
    ['Una fila por proceso, con sus etapas en columnas: ✓ = etapa por cobrar; si ya se cobró, el número de la factura. A la derecha, el enlace a la pieza que demuestra cada etapa por cobrar y el enlace al contrato.', ''], [''],
    ['HOJA «1 Con pieza» — ' + conPieza.length + ' etapa(s)', 'verde'],
    ['Son etapas del contrato que YA tienen asociada la pieza que las demuestra (por ejemplo, la contestación, el auto admisorio o la sentencia). Son las que estamos listos para cobrar, por lo que les solicitamos la orden de compra. Les pedimos confirmar que la etapa sí ocurrió.', ''], [''],
    ['HOJA «2 En espera» — ' + enEspera.length + ' etapa(s)', 'naranja'],
    ['Son etapas que en el sistema podrían parecer por cobrar, pero que al revisar el proceso consideramos que TODAVÍA NO han ocurrido. Les pedimos confirmar si es así o contarnos si ya ocurrieron.', ''], [''],
    ['HOJA «3 Cobro por contrato» — ' + new Set(etapasContrato.map(e => e.contrato)).size + ' contrato(s)', 'azul'],
    ['Para cada contrato muestra TODAS sus etapas en orden: las que ya se cobraron (con el número de factura), las que tienen orden de compra y falta la factura, y las que están por cobrar. La etapa marcada con «► SIGUIENTE POR COBRAR» es la próxima que corresponde cobrar en ese contrato.', ''], [''],
    ['Cómo responder:', 'negrita'],
    ['  1. En la columna de confirmación (celdas en amarillo) elijan una opción de la lista.', ''],
    ['  2. Si algo no coincide con lo que ustedes tienen, escríbannos en la columna de comentarios (fecha de la actuación, providencia o soporte).', ''],
    ['  3. Devuélvannos el archivo con sus respuestas.', '']].forEach(([t, e]) => {
    const r = wi.addRow([t]); r.alignment = { wrapText: true, vertical: 'top' };
    if(e === 'titulo') r.font = { name: 'Calibri', size: 16, bold: true };
    else if(e === 'negrita') r.font = { name: 'Calibri', size: 12, bold: true };
    else if(e === 'verde') r.font = { name: 'Calibri', size: 12, bold: true, color: { argb: 'FF1B6B3A' } };
    else if(e === 'naranja') r.font = { name: 'Calibri', size: 12, bold: true, color: { argb: 'FFB3590A' } };
    else if(e === 'azul') r.font = { name: 'Calibri', size: 12, bold: true, color: { argb: 'FF1F4E79' } };
  });
  // Hoja «Resumen por proceso» (2026-12-14, pedido del usuario): una fila por proceso/contrato, las etapas en columnas (✓ = por cobrar; si ya se cobró, el número de la factura) y los enlaces a la pieza y al contrato.
  {
    const norm = s => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9% ]+/g, ' ').replace(/\s+/g, ' ').trim();
    const ORDEN = ['entrega poder demanda', 'entrega poder', 'entrega de poder', 'radicacion conciliacion', 'audiencia de conciliacion', 'radicacion demanda', 'admision', 'reforma', 'contestacion', 'radicacion de contestacion', 'pro frente', 'pronunciamiento', 'oposicion', 'auto de pruebas', 'aud art', 'audiencia', 'acta', 'sentencia 1ra', 'recurso', 'sentencia 2da', '% '];
    const posicion = e => { const n = norm(e); const i = ORDEN.findIndex(k => n.startsWith(k) || n.includes(k)); return i < 0 ? 99 : i; };
    const filasProc = new Map();
    etapasContrato.forEach(f => { const k = f.contrato + '|' + f.radicado; if(!filasProc.has(k)) filasProc.set(k, { entidad: f.entidad, cliente: f.cliente, radicado: f.radicado, completo: f.completo, contrato: f.contrato, linkContrato: f.linkContrato || '', etapas: [] }); filasProc.get(k).etapas.push(f); });
    const nombresEtapas = [...new Set(etapasContrato.map(f => f.etapa))].sort((a, b) => posicion(a) - posicion(b) || String(a).localeCompare(String(b), 'es'));
    const ws = wb.addWorksheet('Resumen por proceso', { properties: { tabColor: { argb: 'FF1F4E79' } } });
    const maxPiezas = Math.min(3, Math.max(1, ...[...filasProc.values()].map(p => p.etapas.filter(e => /^Por cobrar/.test(e.estado) && e.piezaUrl).length)));
    const colsBase = [{ header: 'Entidad', width: 22 }, { header: 'Cliente', width: 30 }, { header: 'Proceso (número corto)', width: 22 }, { header: 'Radicado completo', width: 26 }, { header: 'Contrato', width: 22 }];
    ws.columns = [...colsBase, ...nombresEtapas.map(e => ({ header: e, width: 17 })), ...Array.from({ length: maxPiezas }, (_, i) => ({ header: maxPiezas > 1 ? 'Pieza de la etapa por cobrar ' + (i + 1) : 'Pieza de la etapa por cobrar', width: 44 })), { header: 'Contrato (documento)', width: 26 }];
    ws.getRow(1).eachCell(cell => { cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLOR_ENCABEZADO } }; cell.font = { name: 'Calibri', size: 11, bold: true, color: { argb: 'FFFFFFFF' } }; cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true }; });
    ws.getRow(1).height = 48; ws.views = [{ state: 'frozen', xSplit: 5, ySplit: 1 }];
    const relleno = argb => ({ type: 'pattern', pattern: 'solid', fgColor: { argb } });
    const enlace = (cell, texto, url) => { cell.value = { text: texto, hyperlink: url }; cell.font = { name: 'Calibri', size: 11, color: { argb: 'FF0563C1' }, underline: true }; };
    [...filasProc.values()].forEach(p => {
      const r = ws.addRow([p.entidad, p.cliente, p.radicado, p.completo, p.contrato]);
      r.alignment = { vertical: 'top', wrapText: true };
      nombresEtapas.forEach((nom, i) => {
        const c = r.getCell(6 + i); c.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
        const es = p.etapas.filter(e => e.etapa === nom); if(!es.length) return;
        const partes = es.map(e => /^Por cobrar/.test(e.estado) ? (e.estado === 'Por cobrar - en espera' ? '✓ (en espera)' : '✓') : e.estado === 'Cobrada' ? 'Factura ' + (e.factura || '—') : e.estado === 'Con orden de compra - falta factura' ? (e.orden || 'Orden') + ' (falta factura)' : e.estado === 'No aplica' ? 'No aplica' : 'Sin valor');
        c.value = partes.join(' / ');
        const ee = es[0];
        if(/^Por cobrar/.test(ee.estado)){ c.fill = relleno(ee.estado === 'Por cobrar - con pieza asociada' ? 'FFC6E7CF' : ee.estado === 'Por cobrar - en espera' ? 'FFFFE5C4' : 'FFFFF8E1'); c.font = { name: 'Calibri', size: 12, bold: true, color: { argb: 'FF1B6B3A' } }; }
        else if(ee.estado === 'Cobrada'){ c.fill = relleno('FFD5EBDC'); }
        else if(ee.estado === 'Con orden de compra - falta factura'){ c.fill = relleno('FFDCE9F7'); }
        else c.font = { name: 'Calibri', size: 10, color: { argb: 'FF808080' } };
      });
      p.etapas.filter(e => /^Por cobrar/.test(e.estado) && e.piezaUrl).slice(0, maxPiezas).forEach((e, i) => enlace(r.getCell(6 + nombresEtapas.length + i), e.etapa + ': ' + e.pieza, e.piezaUrl));
      const cc = r.getCell(6 + nombresEtapas.length + maxPiezas);
      if(p.linkContrato) enlace(cc, p.contrato || 'Abrir el contrato', p.linkContrato); else { cc.value = 'Sin documento vinculado'; cc.font = { name: 'Calibri', size: 10, italic: true, color: { argb: 'FF808080' } }; }
    });
    ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: 5 + nombresEtapas.length + maxPiezas + 1 } };
    ws.addRow([]);
    const lg = ws.addRow(['Cómo leerla: ✓ = etapa por cobrar (verde: ya tiene la pieza asociada; amarillo: falta validarla; naranja: en espera, no ha ocurrido). «Factura N» = ya se cobró con esa factura. Celda vacía = el contrato no tiene esa etapa.']);
    lg.font = { italic: true, size: 10 };
    if(!filasProc.size){ const r = ws.addRow(['No hay procesos para mostrar.']); r.font = { italic: true }; }
  }
  const comunes = f => ({ en: f.entidad, cl: f.cliente, pr: f.radicado, co: f.completo, de: f.despacho, es: f.estadoProceso, et: f.etapa, ct: f.contrato });
  const colsComunes = [{ header: 'N.º', key: 'n', width: 6 }, { header: 'Entidad', key: 'en', width: 22 }, { header: 'Cliente', key: 'cl', width: 34 }, { header: 'Proceso (número corto)', key: 'pr', width: 24 }, { header: 'Radicado completo', key: 'co', width: 28 },
    { header: 'Despacho / juzgado', key: 'de', width: 34 }, { header: 'Estado del proceso', key: 'es', width: 14 }, { header: 'Etapa', key: 'et', width: 24 }, { header: 'Contrato', key: 'ct', width: 24 }];
  const amarillo = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFF8E1' } };
  function hoja(nombre, color, cols, filas, armar, opciones, tituloConfirma){
    const w = wb.addWorksheet(nombre, { properties: { tabColor: { argb: color } } });
    encabezar(w, cols);
    w.getRow(1).height = 42;
    filas.forEach((f, i) => {
      const r = w.addRow({ n: i + 1, ...comunes(f), ...armar(f), cf: '', cm: '' });
      r.alignment = { vertical: 'top', wrapText: true };
      r.getCell('cf').dataValidation = { type: 'list', allowBlank: true, formulae: ['"' + opciones.join(',') + '"'], showErrorMessage: true, errorTitle: 'Elija una opción', error: 'Elija una de las opciones de la lista.' };
      ['cf', 'cm'].forEach(k => { r.getCell(k).fill = amarillo; });
    });
    w.getColumn('n').alignment = { horizontal: 'center', vertical: 'top' };
    w.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: cols.length } };
    if(!filas.length){ const r = w.addRow({ n: '', en: 'No hay etapas en este grupo.' }); r.font = { italic: true }; }
    return w;
  }
  // Hoja 1: con la pieza asociada
  hoja('1 Con pieza', 'FF1B6B3A', [...colsComunes, { header: 'Pieza asociada (la que demuestra la etapa)', key: 'pz', width: 44 }, { header: 'Lo que detectamos en el proceso', key: 'dt', width: 40 }, { header: 'Validada por', key: 'vp', width: 24 }, { header: 'Fecha de validación', key: 'vf', width: 14 },
    { header: '¿Confirma que la etapa ocurrió?', key: 'cf', width: 26 }, { header: 'Comentarios de ' + nombreCliente, key: 'cm', width: 46 }],
    conPieza, f => ({ pz: f.pieza || '', dt: f.detectado || '', vp: f.certificadaPor || '', vf: f.fechaCertificacion || '' }), OPC1);
  // Hoja 2: en espera
  hoja('2 En espera', 'FFB3590A', [...colsComunes, { header: 'Lo que vemos en el proceso', key: 'ob', width: 60 }, { header: '¿Confirma que la etapa aún no ha ocurrido?', key: 'cf', width: 26 }, { header: 'Comentarios de ' + nombreCliente, key: 'cm', width: 46 }],
    enEspera, f => ({ ob: f.observacion || COMUN }), OPC2);
  // Hoja 3: todas las etapas de cada contrato, en orden, con su estado de cobro (y la factura de las ya cobradas) y la SIGUIENTE por cobrar.
  const COLOR_ESTADO = { 'Cobrada': 'FFD5EBDC', 'Con orden de compra - falta factura': 'FFDCE9F7', 'Por cobrar - con pieza asociada': 'FFC6E7CF', 'Por cobrar - en espera': 'FFFFE5C4', 'No aplica': 'FFEDEDED', 'Sin valor - no se cobra': 'FFEDEDED', 'Por cobrar - sin validar': 'FFFFF8E1' };
  const w3 = wb.addWorksheet('3 Cobro por contrato', { properties: { tabColor: { argb: 'FF1F4E79' } } });
  encabezar(w3, [{ header: 'Entidad', key: 'en', width: 22 }, { header: 'Cliente', key: 'cl', width: 34 }, { header: 'Proceso (número corto)', key: 'pr', width: 24 }, { header: 'Radicado completo', key: 'co', width: 28 }, { header: 'Contrato', key: 'ct', width: 24 },
    { header: 'N.º de etapa', key: 'ne', width: 8 }, { header: 'Etapa', key: 'et', width: 26 }, { header: 'Estado de cobro', key: 'es', width: 32 }, { header: 'N.º de factura', key: 'fa', width: 14 }, { header: 'Fecha de la factura', key: 'ff', width: 14 },
    { header: 'Orden de compra', key: 'oc', width: 18 }, { header: 'Pieza asociada', key: 'pz', width: 40 }, { header: '¿Cuál sigue?', key: 'sg', width: 26 }, { header: 'Comentarios de ' + nombreCliente, key: 'cm', width: 46 }]);
  w3.getRow(1).height = 36;
  etapasContrato.forEach(f => {
    const r = w3.addRow({ en: f.entidad, cl: f.cliente, pr: f.radicado, co: f.completo, ct: f.contrato, ne: f.n, et: f.etapa, es: f.estado, fa: f.factura || '', ff: f.fechaFactura || '', oc: f.orden || '', pz: f.pieza || '', sg: f.siguiente ? '► SIGUIENTE POR COBRAR' : '', cm: '' });
    r.alignment = { vertical: 'top', wrapText: true };
    const ce = r.getCell('es'); if(COLOR_ESTADO[f.estado]) ce.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLOR_ESTADO[f.estado] } };
    if(f.siguiente){ r.getCell('sg').font = { bold: true, color: { argb: 'FF1F4E79' } }; r.getCell('et').font = { bold: true }; }
    r.getCell('cm').fill = amarillo;
  });
  w3.getColumn('ne').alignment = { horizontal: 'center', vertical: 'top' };
  w3.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: 14 } };
  if(!etapasContrato.length){ const r = w3.addRow({ en: 'No hay contratos para mostrar.' }); r.font = { italic: true }; }
  const buffer = await wb.xlsx.writeBuffer();
  const blob = new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = `${nombreArchivo}.xlsx`;
  document.body.appendChild(a); a.click(); a.remove();
  URL.revokeObjectURL(url);
}

/**
 * pendientes: etapasSinCobrar(); resultados: { clave: { estado, evidencia, nombre } } | null; validaciones: { clave contrato+etapa: certificación }; sinFacturar: etapasConOrdenSinFactura();
 * etiquetaEtapa(etapa), claveValidacion(contrato, etapa), numeroOrden(orden), fechaOrden(x) → 'AAAA-MM-DD', textoPendiente(x) → texto del pendiente de la orden (para saber si ya se pidió).
 */
export async function generarExcelEtapas(nombreArchivo, { pendientes, resultados, validaciones, sinFacturar, etiquetaEtapa, claveValidacion, numeroOrden, fechaOrden, pedidas }){
  const { default: ExcelJS } = await import('exceljs');
  const wb = new ExcelJS.Workbook();
  const ESTADO = { pasada: 'Ya pasó', 'sin-evidencia': 'Sin evidencia todavía', manual: 'A revisar a mano', 'en-espera': 'En espera (con observación)', 'sin-proceso': 'Sin proceso con ese contrato' };
  const r = k => (resultados && resultados[k]) || null;

  // ---- Resumen por cliente
  const porCliente = new Map();
  const cli = x => (x.proceso && x.proceso.Cliente) || '(sin proceso)';
  const fila = c => { if(!porCliente.has(c)) porCliente.set(c, { c, pasadas: 0, salPasadas: 0, todas: 0, salTodas: 0, conOrden: 0, salConOrden: 0 }); return porCliente.get(c); };
  pendientes.forEach(x => { const f = fila(cli(x)); f.todas++; f.salTodas += salariosOk(x); if((r(x.clave) || {}).estado === 'pasada'){ f.pasadas++; f.salPasadas += salariosOk(x); } });
  sinFacturar.forEach(x => { const f = fila(cli(x)); f.conOrden++; f.salConOrden += salariosOk(x); });
  const wr = wb.addWorksheet('Resumen por cliente');
  encabezar(wr, [{ header: 'Cliente', key: 'c', width: 40 }, { header: 'Etapas que ya pasaron', key: 'p', width: 16 }, { header: 'Salarios mínimos de las que ya pasaron', key: 'sp', width: 22 }, { header: 'Etapas sin factura ni orden', key: 't', width: 16 }, { header: 'Salarios mínimos sin factura ni orden', key: 'st', width: 22 }, { header: 'Etapas con orden, falta factura', key: 'o', width: 16 }, { header: 'Salarios mínimos con orden, falta factura', key: 'so', width: 22 }]);
  [...porCliente.values()].sort((a, b) => b.salTodas + b.salConOrden - (a.salTodas + a.salConOrden)).forEach(f => wr.addRow({ c: f.c, p: f.pasadas, sp: f.salPasadas, t: f.todas, st: f.salTodas, o: f.conOrden, so: f.salConOrden }));
  const tot = wr.addRow({ c: 'TOTAL', p: [...porCliente.values()].reduce((s, f) => s + f.pasadas, 0), sp: [...porCliente.values()].reduce((s, f) => s + f.salPasadas, 0), t: [...porCliente.values()].reduce((s, f) => s + f.todas, 0), st: [...porCliente.values()].reduce((s, f) => s + f.salTodas, 0), o: [...porCliente.values()].reduce((s, f) => s + f.conOrden, 0), so: [...porCliente.values()].reduce((s, f) => s + f.salConOrden, 0) });
  tot.font = { bold: true };
  ['p', 'sp', 't', 'st', 'o', 'so'].forEach(k => { wr.getColumn(k).alignment = { horizontal: 'right' }; wr.getColumn(k).numFmt = k.startsWith('s') ? '#,##0.0' : '0'; });
  wr.addRow({});
  wr.addRow({ c: 'Cantidades en salarios mínimos, no en pesos: los procesos largos se cobran en años distintos. Un valor de más de 500 «salarios» (parece pesos) no se suma.' });
  if(!resultados) wr.addRow({ c: 'Las etapas todavía no se habían revisado contra la Rama: «Etapas que ya pasaron» sale en cero hasta que se revise.' });

  // ---- Etapas por cobrar
  const w1 = wb.addWorksheet('Por cobrar');
  encabezar(w1, [{ header: 'Proceso', key: 'pr', width: 28 }, { header: 'Cliente', key: 'cl', width: 32 }, { header: 'Contrato', key: 'co', width: 22 }, { header: 'Etapa', key: 'e', width: 28 }, { header: 'Salarios', key: 's', width: 10 }, { header: 'Qué se encontró', key: 'q', width: 26 }, { header: 'Evidencia', key: 'ev', width: 46 }, { header: 'Fecha de la evidencia', key: 'fe', width: 16 }, { header: 'Días desde que pasó', key: 'd', width: 14 }, { header: 'Validada por', key: 'v', width: 22 }, { header: 'Fecha de validación', key: 'fv', width: 16 }, { header: 'Pieza que la demuestra', key: 'pz', width: 36 }, { header: 'Orden de compra', key: 'oc', width: 22 }]);
  pendientes.slice().sort((a, b) => String(cli(a)).localeCompare(String(cli(b)), 'es') || String((a.proceso && a.proceso.Radicado) || '').localeCompare(String((b.proceso && b.proceso.Radicado) || ''))).forEach(x => {
    const res = r(x.clave) || {};
    const v = validaciones[claveValidacion(x.fp.Contrato, x.etapa)];
    const ev = res.evidencia || null;
    w1.addRow({
      pr: (x.proceso && x.proceso.Radicado) || '', cl: cli(x), co: x.fp.Contrato || '', e: etiquetaEtapa(x.etapa), s: x.salarios || null,
      q: resultados ? (ESTADO[res.estado] || 'Sin revisar') : 'Sin revisar', ev: ev ? [ev.origen, ev.texto].filter(Boolean).join(': ') : (res.nombre ? 'Se busca: ' + res.nombre : ''),
      fe: ev ? dma(ev.fecha) : '', d: ev && ev.fecha ? dias(ev.fecha) : null, v: v ? v.certificadoPor || '' : '', fv: v ? dma(v.fecha) : '', pz: v && v.pieza ? v.pieza.nombre : '', oc: pedidas && pedidas.has(x.clave) ? 'Pedida' : '',
    });
  });
  ['s', 'd'].forEach(k => { w1.getColumn(k).alignment = { horizontal: 'right' }; });

  // ---- Con orden de compra, falta facturar
  const w2 = wb.addWorksheet('Con orden, falta factura');
  encabezar(w2, [{ header: 'Proceso', key: 'pr', width: 28 }, { header: 'Cliente', key: 'cl', width: 32 }, { header: 'Contrato', key: 'co', width: 22 }, { header: 'Etapa', key: 'e', width: 28 }, { header: 'Salarios', key: 's', width: 10 }, { header: 'Orden de compra', key: 'oc', width: 18 }, { header: 'Fecha de la orden', key: 'fo', width: 16 }, { header: 'Días sin facturar', key: 'd', width: 14 }]);
  sinFacturar.slice().sort((a, b) => String(fechaOrden(a)).localeCompare(String(fechaOrden(b)))).forEach(x => {
    const fo = fechaOrden(x);
    w2.addRow({ pr: (x.proceso && x.proceso.Radicado) || '', cl: cli(x), co: x.fp.Contrato || '', e: etiquetaEtapa(x.etapa), s: x.salarios || null, oc: numeroOrden(x.orden), fo: dma(fo), d: dias(fo) });
  });
  ['s', 'd'].forEach(k => { w2.getColumn(k).alignment = { horizontal: 'right' }; });

  const buffer = await wb.xlsx.writeBuffer();
  const blob = new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = `${nombreArchivo}.xlsx`;
  document.body.appendChild(a); a.click(); a.remove();
  URL.revokeObjectURL(url);
}

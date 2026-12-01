import { useState, useMemo } from 'react';
import { ICON_SVG } from '../config';
import { clienteForFactura, procesoForFactura, facturaNumero, computeFacturaTotals, fmtMonto, fmtDate, fechaFromPartes, estadoFacturaBadgeClass, compareFacturaNumero, abrirFacturaSiigo, mensajeError } from '../lib/graph';
import { generarExcelFacturasLista } from '../lib/ordenesCompraExcel';
import { emparejarSolicitudes, estadoSolicitud, coincideSolicitud } from '../lib/solicitudesSoporte';
import { useSolicitudesSoporte } from '../hooks/useSolicitudesSoporte';
import { useOrdenesEstado } from '../hooks/useOrdenesEstado';
import IconButton, { IconTextButton } from './IconButton';
import ColumnHeaderMenu from './ColumnHeaderMenu';
import SolicitudChip from './SolicitudChip';
import MasAcciones from './MasAcciones';
import { useColumnFilters } from '../hooks/useColumnFilters';
import { useColumnSort } from '../hooks/useColumnSort';

function fechaOrdenable(f){
  return fechaFromPartes(f.Dia, f.Mes, f.Anio) || f.Fecha || "";
}
const CHIPS = [['todas', 'Todas'], ['sin', 'Sin solicitud'], ['esperando', 'Esperando respuesta'], ['respondida', 'Respondidas']];

export default function FacturacionView({ facturas, clientes, procesos, searchQuery, onOpenFactura, onCreateFactura, onDuplicateFactura, onPrintFactura, printingId, onCrearCorreo, generandoCorreoId, onActualizar, actualizando, config, notify, liveMode }){
  const { filters, setFilter, clearFilters, rowMatches, hasActiveFilters } = useColumnFilters();
  const { sort, setSortKey, sortRows } = useColumnSort();
  const [buscandoSiigo, setBuscandoSiigo] = useState(null); // id de la factura mientras se busca su PDF
  const [chip, setChip] = useState('todas');
  const [generandoExcel, setGenerandoExcel] = useState(false);

  async function handleBuscarSiigo(f){
    setBuscandoSiigo(f.id);
    try{
      await abrirFacturaSiigo(f, config.SIIGO_SHARE_URL);
    }catch(err){
      console.error(err);
      notify(mensajeError(err), 'error');
    }
    setBuscandoSiigo(null);
  }

  // Solicitudes de factura electrónica vistas en el correo de Soporte (2026-12-01): «Elementos enviados» (el correo con asunto «Emisión de factura electrónica …») y las respuestas en la Bandeja de entrada.
  // No se mira nada de pagos: eso lo maneja Beatriz.
  const sop = useSolicitudesSoporte(!!liveMode);
  const { estado: estadoLocal } = useOrdenesEstado();
  const pares = useMemo(() => sop.datos ? emparejarSolicitudes({ tipo: 'factura', documentos: facturas, clienteDe: f => clienteForFactura(clientes, f), datos: sop.datos }) : new Map(), [sop.datos, facturas, clientes]);
  const solicitudes = useMemo(() => new Map(facturas.map(f => [f.id, estadoSolicitud({ par: pares.get(f.id), registro: estadoLocal.solicitudes && estadoLocal.solicitudes['f:' + f.id], fechaDoc: fechaOrdenable(f), desdeISO: sop.desde, leido: sop.estado === 'ok' })])), [facturas, pares, estadoLocal, sop.desde, sop.estado]);
  const cuenta = k => facturas.filter(f => coincideSolicitud(k, solicitudes.get(f.id))).length;

  // Memoizado: antes se recreaba en cada render y obligaba a ColumnHeaderMenu a
  // recalcular las opciones de filtro de cada columna (miles de filas) cada vez.
  const COLUMNS = useMemo(() => [
    {key:'numero', label:'No. factura', value: f => facturaNumero(f)},
    {key:'cliente', label:'Cliente', value: f => clienteForFactura(clientes, f)?.RazonSocial || ""},
    {key:'contrato', label:'Contrato', value: f => f.Contrato || ""},
    {key:'proceso', label:'Proceso', value: f => procesoForFactura(procesos, f)?.Radicado || f.Proceso || ""},
    {key:'fecha', label:'Fecha', value: f => fmtDate(fechaOrdenable(f))},
    {key:'subtotal', label:'Subtotal', align:'right', value: f => fmtMonto(computeFacturaTotals(f).subtotal)},
    {key:'iva', label:'IVA', align:'right', value: f => fmtMonto(computeFacturaTotals(f).iva)},
    {key:'total', label:'Total', align:'right', value: f => fmtMonto(computeFacturaTotals(f).total)},
    {key:'estado', label:'Estado', value: f => f.EstadoFactura || ""},
    ...(liveMode ? [{key:'solicitud', label:'Solicitud en Soporte', value: f => { const s = solicitudes.get(f.id); return s && s.texto ? s.texto.replace(/ \d{2}-\d{2}-\d{4}$/, '') : ''; }}] : []),
    {key:'acciones', label:'Acciones', filterable:false},
  ], [clientes, procesos, liveMode, solicitudes]);

  const query = (searchQuery||"").trim().toLowerCase();
  // La búsqueda mira número, contrato, proceso y cliente y también etapa, descripción de las líneas, observación y estado.
  const rows = facturas.filter(f => {
    if(!rowMatches(f, COLUMNS)) return false;
    if(!coincideSolicitud(chip, solicitudes.get(f.id))) return false;
    if(!query) return true;
    const cliente = clienteForFactura(clientes, f);
    const lineas = [1, 2, 3, 4, 5, 6].map(n => f['Descripcion' + n] || '').join(' ');
    return [facturaNumero(f), f.Contrato, f.Proceso, cliente?.RazonSocial, f.EtapaContrato, f.Observacion, f.EstadoFactura, lineas].map(x => String(x ?? '')).join(' ').toLowerCase().includes(query);
  }).sort(compareFacturaNumero);
  const sortedRows = sortRows(rows, COLUMNS);

  async function descargarExcel(){
    setGenerandoExcel(true);
    try{
      const filas = sortedRows.map(f => { const t = computeFacturaTotals(f); const s = solicitudes.get(f.id); return {
        numero: facturaNumero(f), cliente: clienteForFactura(clientes, f)?.RazonSocial || '', contrato: f.Contrato || '', proceso: procesoForFactura(procesos, f)?.Radicado || f.Proceso || '', etapa: f.EtapaContrato || '',
        fecha: fechaOrdenable(f), subtotal: t.subtotal, iva: t.iva, total: t.total, estado: f.EstadoFactura || '', solicitud: s && s.texto ? s.texto : '' }; });
      const partes = [];
      if(chip !== 'todas') partes.push(CHIPS.find(c => c[0] === chip)[1].toLowerCase());
      if(query) partes.push('búsqueda «' + searchQuery + '»');
      if(hasActiveFilters) partes.push('filtros de columna');
      await generarExcelFacturasLista(filas, partes.join(', '));
      notify?.('Excel de la lista generado con ' + filas.length + ' facturas' + (partes.length ? ' (' + partes.join(', ') + ')' : '') + '.', 'success');
    }catch(err){ console.error(err); notify?.('No se pudo generar el Excel: ' + mensajeError(err), 'error'); }
    finally{ setGenerandoExcel(false); }
  }

  const chipSolicitud = f => { const par = pares.get(f.id); return <SolicitudChip s={solicitudes.get(f.id)} enlace={par && par.respuesta ? par.respuesta.enlace : ''} />; };
  const acciones = f => (
    <div className="row-actions">
      <IconButton icon="edit" variant="edit" label="Ver / editar factura" onClick={e => { e.stopPropagation(); onOpenFactura(f.id); }} />
      {onCrearCorreo && <IconButton icon="mail" variant="mail" label="Crear correo de solicitud de factura (Beatriz, con copia a Gerencia)" spinning={generandoCorreoId === 'factura:' + f.id} onClick={e => { e.stopPropagation(); onCrearCorreo(f); }} />}
      <IconButton icon="pdf" variant="pdf" label="Guardar factura en PDF" spinning={printingId===f.id} onClick={e => { e.stopPropagation(); onPrintFactura(f.id); }} />
      <IconButton icon="open" variant="open" label="Buscar y abrir factura electrónica (Siigo)" spinning={buscandoSiigo===f.id} onClick={e => { e.stopPropagation(); handleBuscarSiigo(f); }} />
      <MasAcciones items={[{ texto: 'Duplicar la factura', onClick: () => onDuplicateFactura(f.id) }]} etiqueta="Más acciones de esta factura" />
    </div>
  );

  return (
    <div className="view">
      <div className="view-header">
        <div>
          <h1>Factura Electrónica</h1>
          <p>{rows.length} de {facturas.length} facturas{hasActiveFilters && <> · <button type="button" className="clear-filters-link" onClick={clearFilters}>Limpiar filtros de columna</button></>}</p>
        </div>
        <div style={{display:'flex', alignItems:'center', gap:10, flexWrap:'wrap'}}>
          {onActualizar && <IconTextButton icon="refresh" variant="secondary" onClick={onActualizar} disabled={actualizando}>{actualizando ? 'Actualizando…' : 'Actualizar facturas y órdenes'}</IconTextButton>}
          {liveMode && <IconTextButton icon="mail" variant="secondary" onClick={sop.recargar} disabled={sop.estado === 'cargando'}>{sop.estado === 'cargando' ? 'Leyendo Soporte…' : 'Revisar el correo de Soporte'}</IconTextButton>}
          <IconTextButton icon="excel" variant="secondary" onClick={descargarExcel} disabled={generandoExcel || !sortedRows.length}>{generandoExcel ? 'Generando…' : 'Excel de esta lista'}</IconTextButton>
          <IconTextButton icon="add" variant="primary" onClick={onCreateFactura}>Nueva factura</IconTextButton>
        </div>
      </div>

      {liveMode && sop.estado === 'error' && <div className="rama-error" role="alert" style={{ marginBottom: 12 }}><strong>No se pudo leer el correo de Soporte.</strong> {sop.error} Las solicitudes no se muestran; presione «Revisar el correo de Soporte» para reintentar.</div>}
      {liveMode && sop.estado === 'ok' && (
        <div className="oc-franja" aria-label="Solicitudes de factura electrónica en el correo de Soporte">
          <div className={"oc-dato" + (cuenta('esperando') ? " alerta" : "")}><strong>{cuenta('esperando')}</strong><span>solicitudes enviadas esperando respuesta</span></div>
          <div className="oc-dato"><strong>{cuenta('respondida')}</strong><span>solicitudes respondidas</span></div>
          <div className="oc-dato"><strong>{cuenta('sin')}</strong><span>facturas sin solicitud en Soporte (últimos 120 días)</span></div>
        </div>
      )}
      {liveMode && (
        <div className="rama-chips" role="group" aria-label="Filtrar por solicitud" style={{ margin: '0 0 12px' }}>
          {CHIPS.map(([k, nombre]) => <button key={k} type="button" className={'rama-chip' + (chip === k ? ' activo' : '')} aria-pressed={chip === k} onClick={() => setChip(k)}>{nombre}{k !== 'todas' && sop.estado === 'ok' && <> <span>{cuenta(k)}</span></>}</button>)}
        </div>
      )}

      <div className="table-wrap oc-tabla">
        <table>
          <thead>
            <tr>
              {COLUMNS.map(c => (
                <ColumnHeaderMenu key={c.key} column={c} sort={sort} onSort={setSortKey} filterValue={filters[c.key]} onFilterChange={setFilter} rows={facturas} />
              ))}
            </tr>
          </thead>
          <tbody>
            {sortedRows.length ? sortedRows.map(f => {
              const cliente = clienteForFactura(clientes, f);
              const proceso = procesoForFactura(procesos, f);
              const totals = computeFacturaTotals(f);
              return (
                <tr
                  key={f.id}
                  onClick={() => onOpenFactura(f.id)}
                  role="button" tabIndex={0}
                  onKeyDown={e => { if(e.target === e.currentTarget && (e.key==='Enter' || e.key===' ')){ e.preventDefault(); onOpenFactura(f.id); } }}
                >
                  <td>{facturaNumero(f)}</td>
                  <td className="cliente">{cliente?.RazonSocial || "—"}</td>
                  <td>{f.Contrato || "—"}</td>
                  <td>{proceso?.Radicado || f.Proceso || "—"}</td>
                  <td>{fmtDate(fechaOrdenable(f))}</td>
                  <td className="num">{fmtMonto(totals.subtotal)}</td>
                  <td className="num">{fmtMonto(totals.iva)}</td>
                  <td className="num">{fmtMonto(totals.total)}</td>
                  <td><span className={"badge " + estadoFacturaBadgeClass(f.EstadoFactura)}>{f.EstadoFactura || "—"}</span></td>
                  {liveMode && <td>{chipSolicitud(f) || '—'}</td>}
                  <td style={{whiteSpace:'nowrap'}}>{acciones(f)}</td>
                </tr>
              );
            }) : (
              <tr><td colSpan={liveMode ? 11 : 10}><div className="empty-state"><div className="mark" dangerouslySetInnerHTML={{__html: ICON_SVG}} />No se encontraron facturas con ese criterio.</div></td></tr>
            )}
          </tbody>
        </table>
      </div>

      {/* Celular: una tarjeta por factura en vez de la tabla ancha. */}
      <div className="oc-tarjetas" aria-label="Facturas">
        {sortedRows.map(f => {
          const cliente = clienteForFactura(clientes, f);
          const proceso = procesoForFactura(procesos, f);
          const totals = computeFacturaTotals(f);
          return (
            <div key={f.id} className="oc-tarjeta" onClick={() => onOpenFactura(f.id)} role="button" tabIndex={0} onKeyDown={e => { if(e.target === e.currentTarget && (e.key==='Enter' || e.key===' ')){ e.preventDefault(); onOpenFactura(f.id); } }}>
              <div className="oc-tarjeta-cab"><strong>{facturaNumero(f)}</strong><span className="oc-tarjeta-total">$ {fmtMonto(totals.total)}</span></div>
              <div>{cliente?.RazonSocial || '—'}</div>
              <div className="save-hint" style={{margin:0}}>{f.Contrato || '—'} · {proceso?.Radicado || f.Proceso || '—'} · {fmtDate(fechaOrdenable(f))}</div>
              <div><span className={"badge " + estadoFacturaBadgeClass(f.EstadoFactura)}>{f.EstadoFactura || "—"}</span> {liveMode && chipSolicitud(f)}</div>
              <div onClick={e => e.stopPropagation()}>{acciones(f)}</div>
            </div>
          );
        })}
        {!sortedRows.length && <div className="empty-state empty-state-compact">No se encontraron facturas con ese criterio.</div>}
      </div>
    </div>
  );
}

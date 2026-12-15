import { useMemo, useState } from 'react';
import { ICON_SVG } from '../config';
import { clienteForOrdenCompra, procesoForOrdenCompra, ordenCompraNumero, computeOrdenCompraTotals, facturaNumero, fmtMonto, fmtDate, mensajeError } from '../lib/graph';
import { textoCruce, fechaDeRegistro } from '../lib/cruceFacturasOrdenes';
import { filasOrdenes, resumenFilas, coincideChip, enSeguimiento, ANIO_SEGUIMIENTO, textoBuscableOrden, textoDias, ordenesVigentes } from '../lib/ordenesCompraGestion';
import { generarExcelOrdenesCompra } from '../lib/ordenesCompraExcel';
import { useOrdenesEstado } from '../hooks/useOrdenesEstado';
import { useSolicitudesSoporte } from '../hooks/useSolicitudesSoporte';
import { emparejarSolicitudes, estadoSolicitud, coincideSolicitud } from '../lib/solicitudesSoporte';
import SolicitudChip from './SolicitudChip';
import MasAcciones from './MasAcciones';
import IconButton, { IconTextButton } from './IconButton';
import ColumnHeaderMenu from './ColumnHeaderMenu';
import OrdenDesdeEtapaModal from './OrdenDesdeEtapaModal';
import { useColumnFilters } from '../hooks/useColumnFilters';
import { useColumnSort } from '../hooks/useColumnSort';

const dma = f => String(f || '').slice(0, 10).split('-').reverse().join('-');
const CHIPS = [['todas', 'Todas'], ['sin', 'Sin factura (desde 2026)'], ['con', 'Con factura'], ['dudoso', 'Cruce dudoso (≈)'], ['sinSol', 'Sin solicitud'], ['espera', 'Esperando respuesta'], ['anuladas', 'Anuladas']];

export default function OrdenesCompraView({ ordenesCompra, clientes, procesos, facturas, formasPago, searchQuery, onOpenOrdenCompra, onCreateOrdenCompra, onDuplicateOrdenCompra, onPrintOrdenCompra, printingId, onCrearCorreo, generandoCorreoId, onActualizar, actualizando, onCreateFacturaFromOrdenCompra, onAbrirBorradorOrdenCompra, requestConfirm, notify, config, liveMode, canWrite = true, miNombre }){
  const { filters, setFilter, clearFilters, rowMatches, hasActiveFilters } = useColumnFilters();
  const { sort, setSortKey, sortRows } = useColumnSort();
  const { estado, anular, restaurar, ponerFacturaManual, quitarFacturaManual } = useOrdenesEstado();
  const [facturaManual, setFacturaManual] = useState(null);   // { oc, valor, guardando } — ventana para escribir a mano el número de la factura
  const [chip, setChip] = useState('todas');
  const [desdeEtapa, setDesdeEtapa] = useState(false);
  const [generandoExcel, setGenerandoExcel] = useState(false);

  // Una fila por orden con su factura, si está anulada, la solicitud del correo y los días sin facturar.
  const filasTodas = useMemo(() => filasOrdenes({ ordenes: ordenesCompra, facturas, estado }), [ordenesCompra, facturas, estado]);
  const porId = useMemo(() => new Map(filasTodas.map(f => [f.oc.id, f])), [filasTodas]);
  const resumen = useMemo(() => resumenFilas(filasTodas), [filasTodas]);

  // Solicitudes vistas en el correo de Soporte (Elementos enviados y respuestas en la Bandeja de entrada), emparejadas con cada orden por el asunto del correo.
  const sop = useSolicitudesSoporte(!!liveMode);
  const pares = useMemo(() => sop.datos ? emparejarSolicitudes({ tipo: 'ordenCompra', documentos: ordenesCompra, clienteDe: oc => clienteForOrdenCompra(clientes, oc), datos: sop.datos }) : new Map(), [sop.datos, ordenesCompra, clientes]);
  const solicitudes = useMemo(() => new Map(filasTodas.map(f => [f.oc.id, estadoSolicitud({ par: pares.get(f.oc.id), registro: estado.solicitudes && estado.solicitudes[f.oc.id], fechaDoc: f.fecha, desdeISO: sop.desde, leido: sop.estado === 'ok' })])), [filasTodas, pares, estado, sop.desde, sop.estado]);
  const nEspera = useMemo(() => filasTodas.filter(f => !f.factura && !f.anulada && enSeguimiento(f) && coincideSolicitud('esperando', solicitudes.get(f.oc.id))).length, [filasTodas, solicitudes]);
  const nSinSol = useMemo(() => filasTodas.filter(f => !f.factura && !f.anulada && enSeguimiento(f) && coincideSolicitud('sin', solicitudes.get(f.oc.id))).length, [filasTodas, solicitudes]);

  // Memoizado (ver FacturacionView).
  const COLUMNS = useMemo(() => [
    {key:'numero', label:'No. orden', value: oc => ordenCompraNumero(oc)},
    {key:'cliente', label:'Cliente', value: oc => clienteForOrdenCompra(clientes, oc)?.RazonSocial || ""},
    {key:'contrato', label:'Contrato', value: oc => oc.Contrato || ""},
    {key:'proceso', label:'Proceso', value: oc => procesoForOrdenCompra(procesos, oc)?.Radicado || oc.Proceso || ""},
    {key:'fecha', label:'Fecha', value: oc => fmtDate(porId.get(oc.id)?.fecha || "")},
    {key:'subtotal', label:'Subtotal', align:'right', value: oc => fmtMonto(computeOrdenCompraTotals(oc).subtotal)},
    {key:'iva', label:'IVA', align:'right', value: oc => fmtMonto(computeOrdenCompraTotals(oc).iva)},
    {key:'total', label:'Total', align:'right', value: oc => fmtMonto(computeOrdenCompraTotals(oc).total)},
    {key:'factura', label:'Factura', value: oc => { const f = porId.get(oc.id)?.factura; return f ? facturaNumero(f) : ""; }},
    {key:'acciones', label:'Acciones', filterable:false},
  ], [clientes, procesos, porId]);

  const query = (searchQuery||"").trim().toLowerCase();
  // La búsqueda mira número, contrato, proceso, cliente y también etapa, descripción de las líneas, observación y número de factura.
  const rows = ordenesCompra.filter(oc => {
    const f = porId.get(oc.id);
    if(!f) return false;
    const sol = solicitudes.get(oc.id);
    if(chip === 'sinSol'){ if(f.factura || f.anulada || !enSeguimiento(f) || !coincideSolicitud('sin', sol)) return false; }
    else if(chip === 'espera'){ if(f.factura || f.anulada || !enSeguimiento(f) || !coincideSolicitud('esperando', sol)) return false; }
    else if(!coincideChip(chip, f)) return false;
    if(!rowMatches(oc, COLUMNS)) return false;
    return !query || textoBuscableOrden(oc, { clientes, procesos, factura: f.factura }).includes(query);
  }).sort((a,b) => Number(b.id) - Number(a.id)); // ordenCompraNumero ya no es un número puro (formato "OC-año-####")
  const sortedRows = sortRows(rows, COLUMNS);

  const quien = miNombre || '';
  function anularOrden(id){
    const oc = ordenesCompra.find(o => o.id === id);
    requestConfirm?.('¿Anular la orden de compra ' + (oc ? ordenCompraNumero(oc) : '') + '? Conserva su número y queda marcada como «Anulada» (con su nombre y la fecha): deja de contar como «sin factura» y como cobrada en Etapas por cobrar. Se puede restaurar cuando quiera.', async () => {
      try{ await anular(id, quien); notify?.('Orden anulada. Queda en la lista con la marca «Anulada» y se puede restaurar.', 'success'); }
      catch(err){ console.error(err); notify?.('Se anuló en esta sesión, pero no se pudo guardar para el equipo: ' + mensajeError(err), 'info'); }
    }, 'Sí, anular');
  }
  async function restaurarOrden(id){
    try{ await restaurar(id); notify?.('Orden restaurada: vuelve a contar como una orden vigente.', 'success'); }
    catch(err){ console.error(err); notify?.('Se restauró en esta sesión, pero no se pudo guardar para el equipo: ' + mensajeError(err), 'info'); }
  }
  async function guardarFacturaManual(){
    const { oc, valor } = facturaManual; const num = String(valor || '').trim();
    if(!num){ notify?.('Escriba el número de la factura.', 'info'); return; }
    setFacturaManual(m => ({ ...m, guardando: true }));
    try{ await ponerFacturaManual(oc.id, num, quien); notify?.('Quedó la factura ' + num + ' en la orden ' + ordenCompraNumero(oc) + ' (escrita a mano, para todo el equipo).', 'success'); setFacturaManual(null); }
    catch(err){ console.error(err); notify?.('Quedó en esta sesión, pero no se pudo guardar para el equipo: ' + mensajeError(err), 'info'); setFacturaManual(null); }
  }
  async function quitarFacturaDeOrden(oc){
    try{ await quitarFacturaManual(oc.id); notify?.('Se quitó el número escrito a mano: la orden vuelve al cruce automático.', 'success'); setFacturaManual(null); }
    catch(err){ console.error(err); notify?.('Se quitó en esta sesión, pero no se pudo guardar para el equipo: ' + mensajeError(err), 'info'); setFacturaManual(null); }
  }
  async function descargarExcel(){
    setGenerandoExcel(true);
    try{
      const filas = sortedRows.map(oc => {
        const f = porId.get(oc.id) || {};
        const t = computeOrdenCompraTotals(oc);
        return { numero: ordenCompraNumero(oc), cliente: clienteForOrdenCompra(clientes, oc)?.RazonSocial || '', contrato: oc.Contrato || '', proceso: procesoForOrdenCompra(procesos, oc)?.Radicado || oc.Proceso || '', etapa: oc.EtapaContrato || '',
          fecha: f.fecha || '', subtotal: t.subtotal, iva: t.iva, total: t.total, factura: f.factura ? facturaNumero(f.factura) : '', fechaFactura: f.factura ? (fechaDeRegistro(f.factura) || '') : '',
          estado: f.anulada ? 'Anulada' : (f.factura ? (f.dudoso ? 'Con factura (cruce dudoso)' : 'Con factura') : 'Sin factura'), dias: f.dias,
          solicitud: (solicitudes.get(oc.id) && solicitudes.get(oc.id).texto) ? solicitudes.get(oc.id).texto : '' };
      });
      const partes = [];
      if(chip !== 'todas') partes.push(CHIPS.find(c => c[0] === chip)[1].toLowerCase());
      if(query) partes.push('búsqueda «' + searchQuery + '»');
      if(hasActiveFilters) partes.push('filtros de columna');
      await generarExcelOrdenesCompra(filas, partes.join(', '));
      notify?.('Excel de la lista generado con ' + filas.length + ' órdenes' + (partes.length ? ' (' + partes.join(', ') + ')' : '') + '.', 'success');
    }catch(err){ console.error(err); notify?.('No se pudo generar el Excel: ' + mensajeError(err), 'error'); }
    finally{ setGenerandoExcel(false); }
  }

  const estadoFactura = f => {
    if(f.anulada) return <span className="badge badge-gris">Anulada</span>;
    if(f.factura) return (
      <>
        {facturaNumero(f.factura)}
        {f.metodo === 'Manual' && <span className="badge badge-gris" style={{marginLeft:6}} title={'Número escrito a mano' + (estado.facturasManuales && estado.facturasManuales[f.oc.id] && estado.facturasManuales[f.oc.id].por ? ' por ' + estado.facturasManuales[f.oc.id].por : '')}>a mano</span>}
        {f.dudoso && <span className="badge badge-amarillo" style={{marginLeft:6}} title={textoCruce(f.metodo) + ' — revísala'}>≈</span>}
        {fechaDeRegistro(f.factura) && <div className="save-hint" style={{margin:0}}>{fmtDate(fechaDeRegistro(f.factura))}</div>}
      </>
    );
    return <>— {f.dias != null && <span className={"badge " + (f.dias > 60 ? "badge-rojo" : f.dias > 20 ? "badge-naranja" : "badge-gris")} title="Días desde la fecha de la orden, sin factura">Sin factura · {textoDias(f.dias)}</span>}</>;
  };
  const chipSolicitud = oc => { const s = solicitudes.get(oc.id); const par = pares.get(oc.id); return <SolicitudChip s={s} enlace={par && par.respuesta ? par.respuesta.enlace : ''} />; };
  const acciones = oc => {
    const f = porId.get(oc.id) || {};
    return (
      <div className="row-actions">
        <IconButton icon="edit" variant="edit" label="Ver / editar orden de compra" onClick={e => { e.stopPropagation(); onOpenOrdenCompra(oc.id); }} />
        {onCrearCorreo && <IconButton icon="mail" variant="mail" label="Crear correo de solicitud de orden de compra (con copia a Gerencia)" spinning={generandoCorreoId === 'ordenCompra:' + oc.id} onClick={e => { e.stopPropagation(); onCrearCorreo(oc); }} />}
        <IconButton icon="pdf" variant="pdf" label="Guardar orden de compra en PDF" spinning={printingId===oc.id} onClick={e => { e.stopPropagation(); onPrintOrdenCompra(oc.id); }} />
        <MasAcciones items={[{ texto: 'Duplicar la orden', onClick: () => onDuplicateOrdenCompra(oc.id) }, { texto: 'Generar factura con estos datos', onClick: () => onCreateFacturaFromOrdenCompra(oc.id) }, { texto: f.metodo === 'Manual' ? 'Cambiar el número de factura escrito a mano' : 'Escribir el número de la factura a mano', oculto: !canWrite || !!f.anulada, onClick: () => setFacturaManual({ oc, valor: f.metodo === 'Manual' && f.factura ? String(facturaNumero(f.factura)) : '', guardando: false }) }, { texto: 'Quitar el número de factura escrito a mano', oculto: !canWrite || f.metodo !== 'Manual', onClick: () => quitarFacturaDeOrden(oc) }, { texto: 'Anular la orden', oculto: !canWrite || !!f.anulada, onClick: () => anularOrden(oc.id) }, { texto: 'Restaurar la orden', oculto: !canWrite || !f.anulada, onClick: () => restaurarOrden(oc.id) }]} etiqueta="Más acciones de esta orden de compra" />
      </div>
    );
  };

  return (
    <div className="view">
      <div className="view-header">
        <div>
          <h1>Órdenes de compra</h1>
          <p>{rows.length} de {ordenesCompra.length} órdenes de compra{hasActiveFilters && <> · <button type="button" className="clear-filters-link" onClick={clearFilters}>Limpiar filtros de columna</button></>}</p>
        </div>
        <div style={{display:'flex', alignItems:'center', gap:10, flexWrap:'wrap'}}>
          {onActualizar && <IconTextButton icon="refresh" variant="secondary" onClick={onActualizar} disabled={actualizando}>{actualizando ? 'Actualizando…' : 'Actualizar facturas y órdenes'}</IconTextButton>}
          {liveMode && <IconTextButton icon="mail" variant="secondary" onClick={sop.recargar} disabled={sop.estado === 'cargando'}>{sop.estado === 'cargando' ? 'Leyendo Soporte…' : 'Revisar el correo de Soporte'}</IconTextButton>}
          <IconTextButton icon="excel" variant="secondary" onClick={descargarExcel} disabled={generandoExcel || !sortedRows.length}>{generandoExcel ? 'Generando…' : 'Excel de esta lista'}</IconTextButton>
          {canWrite && formasPago && onAbrirBorradorOrdenCompra && <IconTextButton icon="checklist" variant="secondary" onClick={() => setDesdeEtapa(true)}>Nueva desde una etapa</IconTextButton>}
          <IconTextButton icon="add" variant="primary" style={{background:'var(--verde-claro)'}} onClick={onCreateOrdenCompra}>Nueva orden de compra</IconTextButton>
        </div>
      </div>

      {liveMode && sop.estado === 'error' && <div className="rama-error" role="alert" style={{ marginBottom: 12 }}><strong>No se pudo leer el correo de Soporte.</strong> {sop.error} Las solicitudes no se muestran; presione «Revisar el correo de Soporte» para reintentar.</div>}
      <div className="oc-franja" aria-label="Resumen de las órdenes de compra">
        <div className={"oc-dato" + (resumen.sinFactura ? " alerta" : "")}><strong>{resumen.sinFactura}</strong><span>sin factura desde {ANIO_SEGUIMIENTO}{resumen.sinFactura ? ' · $ ' + fmtMonto(resumen.totalPendiente) + ' por facturar' : ''}</span></div>
        <div className="oc-dato"><strong>{resumen.masVieja == null ? '—' : resumen.masVieja + ' d'}</strong><span>la orden sin facturar más antigua</span></div>
        <div className="oc-dato"><strong>{resumen.conFactura}</strong><span>con factura (de {resumen.total} vigentes)</span></div>
        <div className="oc-dato"><strong>{resumen.dudosos}</strong><span>cruces dudosos (≈) por revisar</span></div>
        {liveMode && sop.estado === 'ok' && <div className={"oc-dato" + (nEspera ? " alerta" : "")}><strong>{nEspera}</strong><span>solicitudes enviadas esperando respuesta{nSinSol ? ' · ' + nSinSol + ' sin solicitud' : ''}</span></div>}
        {resumen.anuladas > 0 && <div className="oc-dato"><strong>{resumen.anuladas}</strong><span>anuladas</span></div>}
      </div>
      <div className="rama-chips" role="group" aria-label="Filtrar las órdenes" style={{ margin: '0 0 12px' }}>
        {CHIPS.filter(([k]) => liveMode || (k !== 'sinSol' && k !== 'espera')).map(([k, nombre]) => (
          <button key={k} type="button" className={'rama-chip' + (chip === k ? ' activo' : '')} aria-pressed={chip === k} onClick={() => setChip(k)}>{nombre}{k !== 'todas' && (k !== 'sinSol' && k !== 'espera' || sop.estado === 'ok') && <> <span>{k === 'sin' ? resumen.sinFactura : k === 'con' ? resumen.conFactura : k === 'dudoso' ? resumen.dudosos : k === 'sinSol' ? nSinSol : k === 'espera' ? nEspera : resumen.anuladas}</span></>}</button>
        ))}
      </div>

      <div className="table-wrap oc-tabla">
        <table>
          <thead>
            <tr>
              {COLUMNS.map(c => (
                <ColumnHeaderMenu key={c.key} column={c} sort={sort} onSort={setSortKey} filterValue={filters[c.key]} onFilterChange={setFilter} rows={ordenesCompra} />
              ))}
            </tr>
          </thead>
          <tbody>
            {sortedRows.length ? sortedRows.map(oc => {
              const cliente = clienteForOrdenCompra(clientes, oc);
              const proceso = procesoForOrdenCompra(procesos, oc);
              const f = porId.get(oc.id) || {};
              const totals = computeOrdenCompraTotals(oc);
              return (
                <tr
                  key={oc.id}
                  className={f.anulada ? 'oc-fila-anulada' : undefined}
                  onClick={() => onOpenOrdenCompra(oc.id)}
                  role="button" tabIndex={0}
                  onKeyDown={e => { if(e.target === e.currentTarget && (e.key==='Enter' || e.key===' ')){ e.preventDefault(); onOpenOrdenCompra(oc.id); } }}
                >
                  <td>{ordenCompraNumero(oc)}<div style={{textDecoration:'none'}}>{chipSolicitud(oc)}</div></td>
                  <td className="cliente">{cliente?.RazonSocial || "—"}</td>
                  <td>{oc.Contrato || "—"}</td>
                  <td>{proceso?.Radicado || oc.Proceso || "—"}</td>
                  <td>{fmtDate(f.fecha)}</td>
                  <td className="num">{fmtMonto(totals.subtotal)}</td>
                  <td className="num">{fmtMonto(totals.iva)}</td>
                  <td className="num">{fmtMonto(totals.total)}</td>
                  <td>{estadoFactura(f)}</td>
                  <td style={{whiteSpace:'nowrap'}}>{acciones(oc)}</td>
                </tr>
              );
            }) : (
              <tr><td colSpan={10}><div className="empty-state"><div className="mark" dangerouslySetInnerHTML={{__html: ICON_SVG}} />No se encontraron órdenes de compra con ese criterio.</div></td></tr>
            )}
          </tbody>
        </table>
      </div>

      {/* Celular: una tarjeta por orden en vez de la tabla de diez columnas. */}
      <div className="oc-tarjetas" aria-label="Órdenes de compra">
        {sortedRows.map(oc => {
          const cliente = clienteForOrdenCompra(clientes, oc);
          const proceso = procesoForOrdenCompra(procesos, oc);
          const f = porId.get(oc.id) || {};
          const totals = computeOrdenCompraTotals(oc);
          return (
            <div key={oc.id} className={"oc-tarjeta" + (f.anulada ? " anulada" : "")} onClick={() => onOpenOrdenCompra(oc.id)} role="button" tabIndex={0} onKeyDown={e => { if(e.target === e.currentTarget && (e.key==='Enter' || e.key===' ')){ e.preventDefault(); onOpenOrdenCompra(oc.id); } }}>
              <div className="oc-tarjeta-cab"><strong>{ordenCompraNumero(oc)}</strong><span className="oc-tarjeta-total">$ {fmtMonto(totals.total)}</span></div>
              <div>{cliente?.RazonSocial || '—'}</div>
              <div className="save-hint" style={{margin:0}}>{oc.Contrato || '—'} · {proceso?.Radicado || oc.Proceso || '—'} · {fmtDate(f.fecha)}</div>
              <div>{estadoFactura(f)}</div>
              <div>{chipSolicitud(oc)}</div>
              <div onClick={e => e.stopPropagation()}>{acciones(oc)}</div>
            </div>
          );
        })}
        {!sortedRows.length && <div className="empty-state empty-state-compact">No se encontraron órdenes de compra con ese criterio.</div>}
      </div>

      {facturaManual && (
        <div className="confirm-overlay" onClick={e => { if(e.target === e.currentTarget) setFacturaManual(null); }}>
          <div className="rama-modal" role="dialog" aria-modal="true" aria-label="Escribir el número de la factura" style={{ maxWidth: 460 }}>
            <h4>Factura de la orden {ordenCompraNumero(facturaManual.oc)}</h4>
            <p className="rama-res-suave">Escriba el número de la factura con la que se cobró esta orden cuando el portal no la encuentra o se equivoca. Se guarda para todo el equipo y manda sobre el cruce automático; la orden deja de salir como «sin factura».</p>
            <label style={{ display: 'block' }}>Número de factura
              <input type="text" inputMode="numeric" autoFocus value={facturaManual.valor} onChange={e => setFacturaManual(m => ({ ...m, valor: e.target.value }))} onKeyDown={e => { if(e.key === 'Enter') guardarFacturaManual(); }} placeholder="Ej.: 837" style={{ width: '100%', marginTop: 4 }} /></label>
            <div className="confirm-actions">
              <button type="button" className="btn-secondary" onClick={() => setFacturaManual(null)}>Cancelar</button>
              <button type="button" className="btn-primary" onClick={guardarFacturaManual} disabled={facturaManual.guardando || !String(facturaManual.valor || '').trim()}>{facturaManual.guardando ? 'Guardando…' : 'Guardar la factura'}</button>
            </div>
          </div>
        </div>
      )}
      {desdeEtapa && (
        <OrdenDesdeEtapaModal formasPago={formasPago} facturas={facturas} ordenesCompra={ordenesVigentes(ordenesCompra, estado)} procesos={procesos} clientes={clientes} config={config} liveMode={liveMode}
          onElegir={datos => { setDesdeEtapa(false); onAbrirBorradorOrdenCompra(datos); }} onCerrar={() => setDesdeEtapa(false)} />
      )}
    </div>
  );
}

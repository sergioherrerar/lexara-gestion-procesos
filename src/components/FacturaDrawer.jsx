import { useState, useEffect } from 'react';
import { clienteForFactura, procesoForFactura, facturaNumero, parseMonto, fmtMonto, IVA_RATE_DEFAULT, ETAPA_CONTRATO_OPTIONS, nombreArchivoSeguro, nombrePdfDocumento, aplicarReglaContrato, contratoSinNumeroCorto, mensajeError, subirCopiaPdfSoportes, fechaISODeDocumento, computeFacturaTotals, estadoFacturaBadgeClass } from '../lib/graph';
import { generarPdfDesdeNodo, generarPdfBytesDesdeNodo, precargarImagen, precalentarLibreriasPdf } from '../lib/generarPdfDocumento';
import { obtenerQrRedesDataUrl } from '../lib/qr';
import { useEscapeToClose } from '../hooks/useEscapeToClose';
import membrete from '../assets/Membrete Lexara.png';

const LINE_NUMS = [1,2,3,4,5,6];
const OTHER_FIELDS = ["Proceso","Dia","Mes","Anio","EtapaContrato","EstadoFactura","Observacion"];
const ESTADO_FACTURA_OPTIONS = ["Pagada","Radicada","Anulada"];

function emptyForm(factura, clientes){
  const cliente = clienteForFactura(clientes, factura);
  const initial = { CodigoCliente: factura.CodigoCliente || "", Contrato: factura.Contrato || "", Ciudad: cliente?.Ciudad || "Bogota D.C" };
  OTHER_FIELDS.forEach(key => { initial[key] = factura[key] || ""; });
  LINE_NUMS.forEach(n => {
    initial[`Descripcion${n}`] = factura[`Descripcion${n}`] || "";
    initial[`Cantidad${n}`] = factura[`Cantidad${n}`] || "";
    // Normaliza a formato pesos con 2 decimales al cargar, sin importar cómo
    // haya llegado el valor desde SharePoint (número crudo o texto).
    const vu = factura[`ValorUnitario${n}`];
    initial[`ValorUnitario${n}`] = vu ? fmtMonto(parseMonto(vu)) : "";
  });
  return initial;
}

function lineTotal(form, n){
  return parseMonto(form[`Cantidad${n}`]) * parseMonto(form[`ValorUnitario${n}`]);
}
// Vista previa en la app — Fecha/TotalN/Subtotal/IVA/Total/Ret IVA/Valor a pagar
// son columnas calculadas por fórmula en SharePoint; esto solo estima el resultado
// mientras se edita, con el 19% fijo. El valor definitivo lo calcula SharePoint al guardar.
function computeLive(form){
  const subtotal = LINE_NUMS.reduce((sum,n) => sum + lineTotal(form,n), 0);
  const iva = subtotal * (IVA_RATE_DEFAULT/100);
  return { subtotal, iva, total: subtotal + iva };
}

// Nombre del PDF — pedido explícito del usuario 2026-09-15 (reemplaza el
// formato anterior "FE (No. factura) (Cliente) (Proceso)" de 2026-09-07):
// "FE" + Entidad + Número Corto + Etapa contrato.
function nombreArchivoFacturaPDF(factura, clientes, procesos){
  // 2026-11-11: «FE número, cliente resumido, etapa y número corto» (ver nombrePdfDocumento en graph.js).
  const f = aplicarReglaContrato(factura);   // un registro viejo del contrato de Administración todavía puede traer el número corto en Proceso
  return nombrePdfDocumento('FE ' + facturaNumero(f), clienteForFactura(clientes, f), procesoForFactura(procesos, f), f.EtapaContrato, f.Proceso);
}

export default function FacturaDrawer({ factura, clientes, procesos, liveMode, onClose, onSave, onUpdateCliente, autoPrint, soloCopia, subirCopia = true, alPdfListo, shareUrlSoportes, onAutoPrinted, saving, notify }){
  const [form, setForm] = useState(null);
  const [generandoPdf, setGenerandoPdf] = useState(false);
  // Una factura que ya existe se abre primero en VISTA PREVIA (2026-12-07, pedido del usuario) y se entra a modificar con el botón «Modificar factura»; una nueva se abre directo en el formulario.
  const [editando, setEditando] = useState(false);

  useEffect(() => {
    setEditando(!factura || factura.id == null);
    setForm(factura ? aplicarReglaContrato(emptyForm(factura, clientes)) : null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [factura]);

  // Pedido explícito del usuario 2026-09-15: el botón "Guardar en PDF" ya NO
  // abre el cuadro de impresión del navegador (window.print) — genera el
  // archivo directo y lo manda a Descargas, usando el nodo ".print-sheet" de
  // más abajo (siempre renderizado con su diseño final, ver styles.css).
  async function guardarComoPdf(){
    setGenerandoPdf(true);
    try{
      // El QR se genera una sola vez (misma URL siempre) y se aplica al
      // <img> del nodo imprimible justo antes de capturarlo — más simple y
      // sin depender del tiempo de un re-render de React.
      // En paralelo: librerías del PDF, membrete y QR (antes iban en fila).
      const [qrDataUrl] = await Promise.all([
        obtenerQrRedesDataUrl(),
        precargarImagen(membrete),
        precalentarLibreriasPdf(),
      ]);
      const qrImgEl = document.getElementById('factura-print-qr');
      if(qrImgEl) qrImgEl.src = qrDataUrl;
      await precargarImagen(qrDataUrl);
      if(soloCopia){
        // Sin descargar: la copia va directo a «1 Soportes de gastos MD / Año / Mes» (ver subirCopiaPdfSoportes).
        const bytes = new Uint8Array(await generarPdfBytesDesdeNodo('factura-print-sheet'));
        const nombrePdf = nombreArchivoFacturaPDF(factura, clientes, procesos);
        if(subirCopia){
          const r = await subirCopiaPdfSoportes(shareUrlSoportes, fechaISODeDocumento(form), nombrePdf, bytes);
          notify?.('✓ Copia del PDF guardada en Soportes de gastos MD / ' + r.ruta + ' como «' + r.nombre + '».', 'success');
        }
        if(alPdfListo) await alPdfListo({ bytes, nombre: nombrePdf.replace(/\.pdf$/i, '') + '.pdf' });
      }else{
        await generarPdfDesdeNodo('factura-print-sheet', nombreArchivoFacturaPDF(factura, clientes, procesos));
        notify?.("PDF generado — revisa tu carpeta de Descargas.", 'success');
      }
    }catch(err){
      console.error(err);
      notify?.(soloCopia ? "La factura se guardó, pero NO se pudo guardar la copia del PDF en la carpeta de soportes: " + mensajeError(err) : "No se pudo generar el PDF: " + mensajeError(err), 'error');
    }finally{
      setGenerandoPdf(false);
    }
  }

  // Botón de PDF de la tabla: abre la factura y genera el PDF en cuanto el
  // formulario (y su hoja imprimible) ya están montados.
  useEffect(() => {
    if(autoPrint && form){
      guardarComoPdf().then(() => { onAutoPrinted && onAutoPrinted(); });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoPrint, form]);

  useEscapeToClose(!!factura, onClose);

  if(!factura || !form) return null;

  function setField(key, value){ setForm(prev => ({...prev, [key]: value})); }

  function setLineField(n, field, value){
    setField(`${field}${n}`, value);
  }

  // Fecha/TotalN/Subtotal/IVA/Total/Ret IVA/Valor a pagar son columnas calculadas
  // por fórmula en SharePoint — la app nunca les escribe un valor, solo las lee.
  // Se guardan los campos de origen (Día/Mes/Año, Cantidad, Valor unitario, etc.)
  // y SharePoint recalcula esas columnas por su cuenta.
  function handleSave(){
    const payload = {...form};
    LINE_NUMS.forEach(n => { delete payload[`Total${n}`]; });
    delete payload.Fecha;
    delete payload.Subtotal;
    delete payload.Iva;
    delete payload.Total;
    delete payload.RetIva;
    delete payload.ValorAPagar;
    // Los campos numéricos siempre se envían como número plano (parseMonto ya
    // convierte "" a 0, para no romper las fórmulas/sumas de SharePoint). Valor
    // unitario se muestra formateado en pesos ("1.471.348,75") para que se lea
    // bien, pero eso NO es lo que se guarda — SharePoint rechaza ese texto en
    // una columna numérica ("Graph 400: Invalid request").
    ['Dia','Mes','Anio','CodigoCliente'].forEach(k => { payload[k] = parseMonto(payload[k]); });
    LINE_NUMS.forEach(n => {
      payload[`Cantidad${n}`] = parseMonto(payload[`Cantidad${n}`]);
      payload[`ValorUnitario${n}`] = parseMonto(payload[`ValorUnitario${n}`]);
    });
    // Ciudad es del Cliente, no de la Factura — se guarda aparte en el registro
    // del cliente relacionado, no como columna de esta lista.
    const ciudad = payload.Ciudad;
    delete payload.Ciudad;
    const clienteOriginal = clienteForFactura(clientes, factura);
    if(clienteOriginal && ciudad !== (clienteOriginal.Ciudad || "") && onUpdateCliente){
      onUpdateCliente(clienteOriginal.id, { Ciudad: ciudad });
    }
    onSave(payload);
  }

  const linkedCliente = clienteForFactura(clientes, form);
  const linkedProceso = procesoForFactura(procesos, form);
  const totals = computeLive(form);
  const numero = facturaNumero(factura);
  const ahora = new Date();
  const fechaImpresion = `${ahora.toLocaleDateString('es-CO')} ${ahora.toLocaleTimeString('es-CO', {hour:'2-digit', minute:'2-digit'})}`;

  return (
    <>
      {/* Pedido explícito del usuario 2026-09-15: el botón de PDF de la tabla
          ("Guardar factura en PDF") NUNCA debe mostrar el formulario — con
          autoPrint=true solo se monta el nodo imprimible de abajo (fuera de
          pantalla) para que se pueda generar el PDF, sin que el usuario vea
          nada abrirse. */}
      {!autoPrint && !editando && (
        <>
          <div id="factura-overlay" className="active" onClick={onClose}></div>
          <div id="factura-drawer" className="active">
            <div className="drawer-head">
              <button className="drawer-close" onClick={onClose} aria-label="Cerrar">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M18 6L6 18M6 6l12 12"/></svg>
              </button>
              <div className="eyebrow">FACTURA · VISTA PREVIA</div>
              <h2>{numero ? `No. ${numero}` : 'Factura'}</h2>
              {form.EstadoFactura && <span className={'badge ' + estadoFacturaBadgeClass(form.EstadoFactura)}>{form.EstadoFactura}</span>}
            </div>
            <div className="drawer-body">
              <div className="field-section">
                <h4>Datos de la factura</h4>
                <div className="field-grid">
                  <div className="field"><label>Cliente</label><div className="field-info" style={{ margin: 0 }}>{linkedCliente?.RazonSocial || '—'}</div></div>
                  <div className="field"><label>Fecha</label><div className="field-info" style={{ margin: 0 }}>{form.Dia || '—'}/{form.Mes || '—'}/{form.Anio || '—'}</div></div>
                  <div className="field"><label>Contrato</label><div className="field-info" style={{ margin: 0 }}>{form.Contrato || '—'}</div></div>
                  <div className="field"><label>Proceso</label><div className="field-info" style={{ margin: 0 }}>{form.Proceso || '—'}</div></div>
                  <div className="field full" style={{ gridColumn: '1/-1' }}><label>Etapa contrato</label><div className="field-info" style={{ margin: 0 }}>{form.EtapaContrato || '—'}</div></div>
                  {form.Observacion && <div className="field full" style={{ gridColumn: '1/-1' }}><label>Observación</label><div className="field-info" style={{ margin: 0, whiteSpace: 'pre-wrap' }}>{form.Observacion}</div></div>}
                </div>
              </div>
              <div className="field-section">
                <h4>Detalle</h4>
                <div className="table-wrap">
                  <table className="lineas-factura">
                    <thead><tr><th>Descripción</th><th style={{ textAlign: 'right' }}>Cant.</th><th style={{ textAlign: 'right' }}>Valor unitario</th><th style={{ textAlign: 'right' }}>Total</th></tr></thead>
                    <tbody>
                      {LINE_NUMS.filter(n => form[`Descripcion${n}`] || form[`Cantidad${n}`] || form[`ValorUnitario${n}`]).map(n => (
                        <tr key={n}>
                          <td style={{ whiteSpace: 'pre-wrap' }}>{form[`Descripcion${n}`]}</td>
                          <td style={{ textAlign: 'right' }}>{form[`Cantidad${n}`]}</td>
                          <td style={{ textAlign: 'right' }}>{form[`ValorUnitario${n}`] ? fmtMonto(parseMonto(form[`ValorUnitario${n}`])) : ''}</td>
                          <td style={{ textAlign: 'right' }}>{lineTotal(form, n) ? fmtMonto(lineTotal(form, n)) : ''}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
              <div className="field-section">
                <h4>Totales</h4>
                {(() => { const t = computeFacturaTotals(factura); return (
                  <div className="totales-resumen">
                    <div><span>Subtotal</span><strong>{fmtMonto(t.subtotal)}</strong></div>
                    <div><span>IVA ({IVA_RATE_DEFAULT}%)</span><strong>{fmtMonto(t.iva)}</strong></div>
                    <div className="totales-resumen-total"><span>Total</span><strong>{fmtMonto(t.total)}</strong></div>
                  </div>
                ); })()}
              </div>
            </div>
            <div className="drawer-foot">
              <button className="btn-primary" onClick={() => setEditando(true)}>Modificar factura</button>
              <button className="btn-secondary" onClick={guardarComoPdf} disabled={generandoPdf}>{generandoPdf ? 'Generando PDF…' : 'Guardar en PDF'}</button>
              <button className="btn-secondary" onClick={onClose}>Cerrar</button>
            </div>
          </div>
        </>
      )}
      {!autoPrint && editando && (
      <>
      <div id="factura-overlay" className="active" onClick={onClose}></div>
      <div id="factura-drawer" className="active">
        <div className="drawer-head">
          <button className="drawer-close" onClick={onClose}>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M18 6L6 18M6 6l12 12"/></svg>
          </button>
          <div className="eyebrow">FACTURA</div>
          <h2>{numero ? `No. ${numero}` : "Nueva factura (No. se asigna al guardar)"}</h2>
        </div>
        <div className="drawer-body">
          <div className="field-section">
            <h4>Relaciones</h4>
            <div className="field-grid">
              <div className="field">
                <label>Cliente</label>
                <select value={form.CodigoCliente} onChange={e => {
                  const codigoCliente = e.target.value;
                  const cliente = clientes.find(c => String(c.id) === codigoCliente);
                  setForm(prev => ({...prev, CodigoCliente: codigoCliente, Ciudad: cliente ? (cliente.Ciudad || "Bogota D.C") : prev.Ciudad}));
                }}>
                  <option value="">— seleccionar cliente —</option>
                  {clientes.map(c => <option value={c.id} key={c.id}>{c.RazonSocial}</option>)}
                </select>
                {form.CodigoCliente && !linkedCliente && (
                  <div className="field-warning">Este código no coincide con ningún cliente registrado.</div>
                )}
              </div>
              <div className="field">
                <label>Ciudad</label>
                <input type="text" value={form.Ciudad} onChange={e => setField('Ciudad', e.target.value)} />
              </div>
              <div className="field">
                <label>Número de contrato</label>
                <input type="text" list="lista-contratos" value={form.Contrato} onChange={e => {
                  const contrato = e.target.value;
                  const matched = procesos.find(p => p.NumeroContrato === contrato);
                  setForm(prev => aplicarReglaContrato({...prev, Contrato: contrato, Proceso: matched ? matched.Radicado : prev.Proceso}));
                }} placeholder="Escribe para buscar…" />
                <datalist id="lista-contratos">
                  {procesos.filter(p => p.NumeroContrato).map(p => (
                    <option value={p.NumeroContrato} key={p.id}>{p.NumeroContrato} · {p.Radicado}</option>
                  ))}
                </datalist>
                {form.Contrato && !linkedProceso && !contratoSinNumeroCorto(form.Contrato) && (
                  <div className="field-warning">Este contrato no coincide con ningún proceso registrado.</div>
                )}
                {linkedProceso && !contratoSinNumeroCorto(form.Contrato) && (
                  <div className="field-info">Numero corto: {linkedProceso.Radicado || "—"}</div>
                )}
              </div>
            </div>
          </div>
          <div className="field-section">
            <h4>Datos generales</h4>
            <div className="field-grid">
              <div className="field"><label>Proceso</label><input type="text" value={form.Proceso} onChange={e => setField('Proceso', e.target.value)} /></div>
              <div className="field"><label>Contrato</label><input type="text" value={form.Contrato} readOnly /></div>
              <div className="field">
                <label>Estado de factura</label>
                <select value={form.EstadoFactura} onChange={e => setField('EstadoFactura', e.target.value)}>
                  <option value="">— seleccionar estado —</option>
                  {ESTADO_FACTURA_OPTIONS.map(o => <option value={o} key={o}>{o}</option>)}
                </select>
              </div>
              <div className="field-grid-3" style={{gridColumn:'1/-1'}}>
                <div className="field"><label>Día</label><input type="text" inputMode="numeric" maxLength={2} value={form.Dia} onChange={e => setField('Dia', e.target.value)} /></div>
                <div className="field"><label>Mes</label><input type="text" inputMode="numeric" maxLength={2} value={form.Mes} onChange={e => setField('Mes', e.target.value)} /></div>
                <div className="field"><label>Año</label><input type="text" inputMode="numeric" maxLength={4} value={form.Anio} onChange={e => setField('Anio', e.target.value)} /></div>
              </div>
              <div className="field full" style={{gridColumn:'1/-1'}}>
                <label>Etapa contrato</label>
                {/* Si el valor ya guardado no coincide con ninguna opción fija
                    (una factura vieja con un texto que ya no existe en
                    SharePoint) se agrega igual como opción, para no perderlo
                    de vista ni pisarlo con "" al guardar sin querer. */}
                <select value={form.EtapaContrato} onChange={e => setField('EtapaContrato', e.target.value)}>
                  <option value="">— seleccionar etapa —</option>
                  {form.EtapaContrato && !ETAPA_CONTRATO_OPTIONS.includes(form.EtapaContrato) && <option value={form.EtapaContrato}>{form.EtapaContrato}</option>}
                  {ETAPA_CONTRATO_OPTIONS.map(o => <option value={o} key={o}>{o}</option>)}
                </select>
              </div>
              <div className="field full" style={{gridColumn:'1/-1'}}><label>Observación</label><textarea value={form.Observacion} onChange={e => setField('Observacion', e.target.value)} /></div>
            </div>
          </div>
          <div className="field-section">
            <h4>Líneas de detalle</h4>
            <div className="table-wrap">
              <table className="lineas-factura">
                <thead>
                  <tr><th>Descripción</th><th>Cantidad</th><th>Valor unitario</th><th>Total</th></tr>
                </thead>
                <tbody>
                  {LINE_NUMS.map(n => (
                    <tr key={n}>
                      <td><textarea rows={6} value={form[`Descripcion${n}`]} onChange={e => setLineField(n,'Descripcion',e.target.value)} /></td>
                      <td><input type="text" value={form[`Cantidad${n}`]} onChange={e => setLineField(n,'Cantidad',e.target.value)} /></td>
                      <td><input type="text" value={form[`ValorUnitario${n}`]} onChange={e => setLineField(n,'ValorUnitario',e.target.value)} /></td>
                      <td><div className="linea-total">{(form[`Cantidad${n}`] || form[`ValorUnitario${n}`]) ? fmtMonto(lineTotal(form,n)) : ""}</div></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
          <div className="field-section">
            <h4>Totales</h4>
            <p style={{fontSize:12.5, color:'var(--texto-suave)', marginTop:-6, marginBottom:12}}>
              Los calcula SharePoint automáticamente (IVA fijo del {IVA_RATE_DEFAULT}%). Lo de aquí abajo es una vista previa mientras editas; el valor definitivo aparece al guardar y actualizar.
            </p>
            <div className="totales-resumen">
              <div><span>Subtotal</span><strong>{fmtMonto(totals.subtotal)}</strong></div>
              <div><span>IVA ({IVA_RATE_DEFAULT}%)</span><strong>{fmtMonto(totals.iva)}</strong></div>
              <div className="totales-resumen-total"><span>Total</span><strong>{fmtMonto(totals.total)}</strong></div>
            </div>
          </div>
        </div>
        <div className="drawer-foot">
          <button className="btn-primary" onClick={handleSave} disabled={saving}>
            {saving && <span className="btn-spinner" />}{saving ? "Guardando…" : "Guardar cambios"}
          </button>
          <button className="btn-secondary" onClick={guardarComoPdf} disabled={saving || generandoPdf}>{generandoPdf ? "Generando PDF…" : "Guardar en PDF"}</button>
          <button className="btn-secondary" onClick={onClose} disabled={saving}>Cancelar</button>
          <span className="save-hint">{liveMode ? "Los cambios se guardan en SharePoint." : "Modo demo — los cambios no se guardan."}</span>
        </div>
      </div>
      </>
      )}

      <div className="print-sheet" id="factura-print-sheet">
        {/* <img> real en vez de CSS background-image: los navegadores no
            imprimen fondos CSS salvo que el usuario active "Gráficos de fondo"
            manualmente — una imagen normal siempre se imprime, sin depender de esa opción. */}
        <img src={membrete} alt="" className="print-membrete-bg" />
        <div className="print-body">
        <div className="print-head">
          <div className="print-title">
            <h1>SOLICITUD DE FACTURACIÓN ELECTRÓNICA</h1>
            <h2>MD ABOGADOS Nit: 900495788-3</h2>
          </div>
          <div className="print-numero">{numero}</div>
        </div>
        <div className="print-cliente">
          <div><label>Fecha</label><span>{form.Dia || "—"}/{form.Mes || "—"}/{form.Anio || "—"}</span></div>
          <div><label>Cliente</label><span>{linkedCliente?.RazonSocial || "—"}</span></div>
          <div><label>Ciudad</label><span>{form.Ciudad || "—"}</span></div>
          <div><label>NIT</label><span>{linkedCliente?.Nit || "—"}</span></div>
          <div><label>Dirección</label><span>{linkedCliente?.Direccion || "—"}</span></div>
          <div><label>Teléfono</label><span>{linkedCliente?.Telefono || "—"}</span></div>
          <div><label>Contrato</label><span>{form.Contrato || "—"}</span></div>
        </div>
        <table className="print-lineas">
          <thead>
            <tr><th>Descripción</th><th>Cantidad</th><th>Valor unitario</th><th>Total</th></tr>
          </thead>
          <tbody>
            {LINE_NUMS.map(n => (
              <tr key={n}>
                <td>{form[`Descripcion${n}`]}</td>
                <td>{form[`Cantidad${n}`]}</td>
                <td>{form[`ValorUnitario${n}`] ? fmtMonto(parseMonto(form[`ValorUnitario${n}`])) : ""}</td>
                <td>{lineTotal(form,n) ? fmtMonto(lineTotal(form,n)) : ""}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className="print-foot">
          <div className="print-foot-left">
            <div><label>Etapa</label><span>{form.EtapaContrato || "—"}</span></div>
            <div><label>Proceso</label><span>{form.Proceso || "—"}</span></div>
            <div><label>Estado</label><span>{form.EstadoFactura || "—"}</span></div>
          </div>
          <div className="print-foot-right">
            <div><label>Subtotal</label><span>{fmtMonto(totals.subtotal)}</span></div>
            <div><label>IVA ({IVA_RATE_DEFAULT}%)</label><span>{fmtMonto(totals.iva)}</span></div>
            <div className="print-total"><label>Total</label><span>{fmtMonto(totals.total)}</span></div>
          </div>
        </div>
        </div>
        <div className="print-page-footer">
          <div className="print-page-footer-contact">
            <span><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="12" cy="12" r="10"/><path d="M2 12h20M12 2a15 15 0 0 1 0 20 15 15 0 0 1 0-20z"/></svg> www.lexaraabogados.com</span>
            <span><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><rect x="2" y="4" width="20" height="16" rx="2"/><path d="m2 7 10 6 10-6"/></svg> Gerencia@lexaraabogados.com</span>
            <span><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3 19.5 19.5 0 0 1-6-6 19.8 19.8 0 0 1-3-8.7A2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1 1 .3 2 .7 3a2 2 0 0 1-.5 2.1L8 10a16 16 0 0 0 6 6l1.2-1.3a2 2 0 0 1 2.1-.5c1 .4 2 .6 3 .7a2 2 0 0 1 1.7 2z"/></svg> +57 312 442 0026</span>
          </div>
          <div className="print-page-footer-meta">
            <img id="factura-print-qr" alt="Redes sociales" className="print-qr" />
            <span>Generado el {fechaImpresion}</span>
          </div>
        </div>
      </div>
    </>
  );
}

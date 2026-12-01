import { useEffect, useState } from 'react';
import { datosParaVigilancia } from '../lib/solicitudVigilanciaRDL';

// Ventana al presionar «Guardar» en un proceso NUEVO (2026-12-01, pedido del usuario: «una ventana con las cosas que quiera hacer, con chulos»): antes de crear el proceso se elige, con casillas, qué más se hace.
// Todo lo que se puede hacer viene marcado; lo que no se puede (falta un dato, o no hay sesión real) aparece apagado con el motivo. El proceso en sí siempre se crea.
function Opcion({ marcada, onCambiar, deshabilitada, titulo, detalle, motivo }){
  return (
    <label style={{ display: 'flex', gap: 10, alignItems: 'flex-start', padding: '8px 10px', border: '1px solid var(--gris-linea, #d9d9d9)', borderRadius: 8, opacity: deshabilitada ? .6 : 1, cursor: deshabilitada ? 'default' : 'pointer' }}>
      <input type="checkbox" checked={!!marcada && !deshabilitada} disabled={deshabilitada} onChange={e => onCambiar(e.target.checked)} style={{ marginTop: 3 }} />
      <span style={{ flex: 1 }}>
        <strong>{titulo}</strong>
        {detalle && <><br /><span className="rama-res-suave">{detalle}</span></>}
        {deshabilitada && motivo && <><br /><span className="rama-res-alerta">{motivo}</span></>}
      </span>
    </label>
  );
}

export default function CrearProcesoOpcionesModal({ updates, propuesta, liveMode, formasPago, verificarRDL, onConfirmar, onCancelar }){
  const d = datosParaVigilancia(updates);
  const entidad = String(updates.Entidad || '').trim();
  const corto = String(updates.Radicado || '').trim();
  const carpetaOk = !!entidad && /^\d{4}-\d{5}$/.test(corto);
  const motivoCarpeta = !entidad ? 'Falta la Entidad del proceso.' : (!/^\d{4}-\d{5}$/.test(corto) ? 'El número corto debe tener el formato AAAA-NNNNN.' : '');
  const rdlOk = liveMode && !!d.c23;
  const motivoRDL = !liveMode ? 'Solo se envía con sesión real (no en el modo demo).' : 'Falta el número completo de 23 dígitos.';
  const esCuota = h => /^%/.test(String(h.etapa || ''));
  const honorarios = propuesta && Array.isArray(propuesta.honorarios) ? propuesta.honorarios.filter(h => String(h.etapa || '').trim() && Number(String((esCuota(h) ? h.porcentaje : h.salarios) || '').replace(',', '.')) > 0) : [];
  const totalSalarios = honorarios.filter(h => !esCuota(h)).reduce((s, h) => s + Number(String(h.salarios).replace(',', '.')), 0);
  const nCuotas = honorarios.filter(esCuota).length;
  const contratoDado = String(updates.NumeroContrato || '').trim();
  const yaHayFormaPago = !!contratoDado && (formasPago || []).some(f => String(f.Contrato || '').trim().toLowerCase() === contratoDado.toLowerCase());

  const [op, setOp] = useState({ carpeta: carpetaOk, rdl: rdlOk, copiarPropuesta: carpetaOk && !!(propuesta && propuesta.pdfItemId), formaPago: honorarios.length > 0 && !yaHayFormaPago, contrato: !!propuesta && !contratoDado });
  const [previaRDL, setPreviaRDL] = useState(null);
  useEffect(() => {
    if(!rdlOk || !verificarRDL) return undefined;
    let vivo = true;
    verificarRDL(updates).then(p => { if(vivo && p){ setPreviaRDL(p); setOp(prev => ({ ...prev, rdl: false })); } }).catch(() => {});
    return () => { vivo = false; };
  }, []);   // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const k = e => { if(e.key === 'Escape') onCancelar(); };
    window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k);
  }, [onCancelar]);

  const poner = (k, v) => setOp(prev => ({ ...prev, [k]: v, ...(k === 'carpeta' && !v ? { copiarPropuesta: false } : {}) }));
  const copiarPosible = carpetaOk && op.carpeta && !!(propuesta && propuesta.pdfItemId);
  const hayAlgo = op.carpeta || op.rdl || op.copiarPropuesta || op.formaPago || op.contrato;
  const fechaPrevia = previaRDL && String(previaRDL.fecha || '').slice(0, 10).split('-').reverse().join('-');

  return (
    <div className="confirm-overlay" onClick={e => { if(e.target === e.currentTarget) onCancelar(); }}>
      <div className="rama-modal" role="dialog" aria-modal="true" aria-label="Crear proceso nuevo" style={{ maxWidth: 640, width: '96vw' }}>
        <h4>Crear proceso nuevo</h4>
        <p className="rama-res-suave" style={{ margin: '0 0 10px' }}>
          <strong>{corto || 'Sin número corto'}</strong>{updates.Cliente ? ' · ' + updates.Cliente : ''}{updates.Demandante || updates.Demandado ? <><br />{[updates.Demandante, updates.Demandado].filter(Boolean).join(' vs. ')}</> : null}
          <br />El proceso se crea siempre. Marque con un chulo lo que quiere que se haga además:
        </p>
        <div style={{ display: 'grid', gap: 8 }}>
          <Opcion marcada={op.carpeta} onCambiar={v => poner('carpeta', v)} deshabilitada={!carpetaOk} motivo={motivoCarpeta}
            titulo="Crear la carpeta del proceso en SharePoint" detalle={'Entidad → número corto, con sus subcarpetas: 0. Contrato, 1. Escritos, 2. Poder, 3. Pruebas y 4 .Digitales. Si la carpeta ya existe, no se toca.'} />
          <Opcion marcada={op.rdl} onCambiar={v => poner('rdl', v)} deshabilitada={!rdlOk || !!previaRDL} motivo={previaRDL ? 'Ya se le pidió a RDL la vigilancia de este proceso el ' + fechaPrevia + ': no se repite.' : motivoRDL}
            titulo="Pedir a RDL que lo incluya en su vigilancia" detalle="Correo automático a informacion@rdinlaw.com desde su buzón (con el que entró al portal), con copia a Gerencia, con el radicado, el despacho, las partes y el apoderado." />
          {propuesta && (
            <>
              <Opcion marcada={op.copiarPropuesta} onCambiar={v => poner('copiarPropuesta', v)} deshabilitada={!copiarPosible} motivo={!propuesta.pdfItemId ? 'La propuesta no tiene el PDF guardado.' : 'Necesita que la carpeta esté marcada.'}
                titulo={'Copiar la propuesta ' + (propuesta.etiqueta || propuesta.numero) + ' a «0. Contrato»'} detalle="Deja el PDF de la propuesta dentro de la carpeta del contrato del proceso." />
              <Opcion marcada={op.formaPago} onCambiar={v => poner('formaPago', v)} deshabilitada={honorarios.length === 0 || yaHayFormaPago} motivo={honorarios.length === 0 ? 'La propuesta no tiene honorarios por etapas.' : 'Ya existe una forma de pago con el contrato «' + contratoDado + '».'}
                titulo="Crear la forma de pago con los honorarios de la propuesta" detalle={honorarios.length ? honorarios.length + (honorarios.length === 1 ? ' etapa' : ' etapas') + ', ' + String(Math.round(totalSalarios * 10) / 10).replace('.', ',') + ' salarios mínimos' + (nCuotas ? ' y ' + nCuotas + (nCuotas === 1 ? ' cuota de éxito (%)' : ' cuotas de éxito (%)') : '') + (honorarios.length > 6 ? ' (la forma de pago admite 6 etapas: se usan las 6 primeras)' : '') + '. Si ya hay una con ese contrato, no se crea otra.' : ''} />
              {!contratoDado && <Opcion marcada={op.contrato} onCambiar={v => poner('contrato', v)} titulo="Asignar el número de contrato automático" detalle={'«' + (propuesta.etiqueta || propuesta.numero) + '-» más el ID del proceso nuevo. Solo se asigna porque no escribió uno.'} />}
            </>
          )}
        </div>
        <div style={{ display: 'flex', gap: 14, margin: '10px 0 0', fontSize: 13 }}>
          <button type="button" className="clear-filters-link" onClick={() => setOp(prev => ({ ...prev, carpeta: carpetaOk, rdl: rdlOk && !previaRDL, copiarPropuesta: copiarPosible || (carpetaOk && !!(propuesta && propuesta.pdfItemId)), formaPago: honorarios.length > 0 && !yaHayFormaPago, contrato: !!propuesta && !contratoDado }))}>Marcar todo lo posible</button>
          <button type="button" className="clear-filters-link" onClick={() => setOp({ carpeta: false, rdl: false, copiarPropuesta: false, formaPago: false, contrato: false })}>Quitar todos los chulos</button>
        </div>
        <div className="confirm-actions">
          <button type="button" className="btn-secondary" onClick={onCancelar}>Volver a la ficha</button>
          <button type="button" className="btn-primary" onClick={() => onConfirmar({ carpeta: op.carpeta && carpetaOk, rdl: op.rdl && rdlOk && !previaRDL, copiarPropuesta: op.copiarPropuesta && copiarPosible, formaPago: op.formaPago && honorarios.length > 0 && !yaHayFormaPago, contrato: op.contrato })}>{hayAlgo ? 'Crear el proceso y lo marcado' : 'Crear solo el proceso'}</button>
        </div>
      </div>
    </div>
  );
}

import { useMemo, useState } from 'react';
import { actualizacionDesdeRama, renglonHistorico, fechaDMA } from '../lib/ramaJudicial';
import { estadoComoTexto } from '../lib/graph';
import { estadoDesdeHistorico } from '../lib/historicoOrden';

// Vista previa EDITABLE de «Actualizar Histórico y Estado» (2026-11-30, pedido del usuario): antes de tocar el formulario se ve qué renglones se van a agregar al Histórico y qué Estado / Fecha último estado
// quedarían, y se puede quitar un renglón, corregir su texto o cambiar la fecha. Nada se guarda hasta «Guardar cambios» del proceso; «Marcar como revisado» sí deja constancia aparte.
const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const desescapar = s => String(s).replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
const soloFecha = v => String(v || '').slice(0, 10);

export default function ActualizarDesdeRamaModal({ acts, historico, estadoActual, fechaEstado, puedeMarcar, onAplicar, onCerrar }){
  const r = useMemo(() => actualizacionDesdeRama(acts, historico, fechaEstado, estadoActual), [acts, historico, fechaEstado, estadoActual]);
  const marcaInicial = useMemo(() => {
    const m = /<div>([^<]*Actualizado desde la Rama Judicial[^<]*)<\/div>\s*$/.exec(r.historicoHtml || '');
    return m ? desescapar(m[1]) : '';
  }, [r]);
  const estadoBase = estadoComoTexto(estadoActual || '');
  const [lineas, setLineas] = useState(() => r.nuevas.map(a => ({ id: a.consecutivo + '|' + a.fecha, fecha: soloFecha(a.fecha), incluir: true, texto: renglonHistorico(a) })));
  const [conMarca, setConMarca] = useState(true);
  const [marca, setMarca] = useState(marcaInicial);
  // Estado y Fecha último estado: por defecto salen de las 4 ÚLTIMAS actuaciones del Histórico (con los renglones que se van a agregar) y se recalculan al quitar o editar renglones;
  // si el abogado los escribe a mano, se respeta lo escrito.
  const [estadoPropio, setEstadoPropio] = useState(null);   // texto escrito a mano (null = automático)
  const [fechaPropia, setFechaPropia] = useState(null);
  const auto = useMemo(() => {
    const nuevas = lineas.filter(l => l.incluir && l.texto.trim()).map(l => '<div>' + esc(l.texto.trim()) + '</div>').join('');
    return estadoDesdeHistorico((historico || '') + nuevas);
  }, [lineas, historico]);
  const estado = estadoPropio !== null ? estadoPropio : (auto ? auto.estado : estadoBase);
  const fecha = fechaPropia !== null ? fechaPropia : (auto ? auto.fecha : soloFecha(fechaEstado));
  const setEstado = v => setEstadoPropio(v);
  const setFecha = v => setFechaPropia(v);
  const [marcarRevisado, setMarcarRevisado] = useState(!!puedeMarcar);

  const incluidas = lineas.filter(l => l.incluir && l.texto.trim());
  const estadoCambia = estado.trim() !== estadoBase.trim();
  const fechaCambia = fecha !== soloFecha(fechaEstado);
  const hayAlgo = incluidas.length > 0 || estadoCambia || fechaCambia || (conMarca && marca.trim()) || marcarRevisado;

  function aplicar(){
    const historicoHtml = incluidas.map(l => `<div>${esc(l.texto.trim())}</div>`).join('') + (conMarca && marca.trim() ? `<div>${esc(marca.trim())}</div>` : '');
    onAplicar({ historicoHtml, estado: estadoCambia ? estado.replace(/[ \t]+$/gm, '').trim() : null, fechaEstado: fechaCambia && fecha ? fecha : null, marcarRevisado });
  }
  const cambiarLinea = (id, parche) => setLineas(prev => prev.map(l => l.id === id ? { ...l, ...parche } : l));

  return (
    <div className="confirm-overlay" onClick={e => { if(e.target === e.currentTarget) onCerrar(); }}>
      <div className="rama-modal act-modal" role="dialog" aria-modal="true" aria-label="Revisar lo que se va a agregar desde la Rama Judicial">
        <h4>Revisar antes de actualizar</h4>
        <p className="rama-res-suave">Esto es lo que se agregaría desde la Rama Judicial. Corrija lo que quiera: nada queda guardado hasta que presione «Guardar cambios» del proceso.</p>

        <h5>Renglones nuevos para el Histórico ({incluidas.length})</h5>
        {lineas.length === 0 ? <p className="rama-res-suave">No hay actuaciones nuevas de fondo desde el último renglón con fecha del Histórico.</p> : (
          <div className="act-lineas">
            {lineas.map(l => (
              <div key={l.id} className={'act-lin' + (l.incluir ? '' : ' act-lin--off')}>
                <input type="checkbox" checked={l.incluir} onChange={e => cambiarLinea(l.id, { incluir: e.target.checked })} aria-label={'Incluir el renglón del ' + fechaDMA(l.fecha)} />
                <input type="text" value={l.texto} onChange={e => cambiarLinea(l.id, { texto: e.target.value })} disabled={!l.incluir} aria-label={'Texto del renglón del ' + fechaDMA(l.fecha)} />
              </div>
            ))}
          </div>
        )}
        <label className="act-check"><input type="checkbox" checked={conMarca} onChange={e => setConMarca(e.target.checked)} /> Dejar la marca de la actualización en el Histórico</label>
        {conMarca && <input type="text" className="act-marca" value={marca} onChange={e => setMarca(e.target.value)} aria-label="Texto de la marca de actualización" />}

        <h5>Estado y Fecha último estado <span className="rama-res-suave">(las 4 últimas actuaciones del Histórico)</span></h5>
        <label className="act-etq">Estado {estadoCambia ? <span className="badge badge-verde">cambia</span> : <span className="rama-res-suave">(sin cambios)</span>}
          <textarea rows={4} value={estado} onChange={e => setEstado(e.target.value)} />
        </label>
        <label className="act-etq">Fecha último estado {fechaCambia ? <span className="badge badge-verde">cambia</span> : <span className="rama-res-suave">(sin cambios)</span>}
          <input type="date" value={fecha} onChange={e => setFecha(e.target.value)} />
        </label>

        {puedeMarcar && <label className="act-check"><input type="checkbox" checked={marcarRevisado} onChange={e => setMarcarRevisado(e.target.checked)} /> Marcar el proceso como <strong>revisado hoy</strong> (queda registrado para todo el equipo)</label>}

        <div className="confirm-actions">
          <button type="button" className="btn-secondary" onClick={onCerrar}>Cancelar</button>
          <button type="button" className="btn-primary" onClick={aplicar} disabled={!hayAlgo}>Aplicar al proceso</button>
        </div>
      </div>
    </div>
  );
}

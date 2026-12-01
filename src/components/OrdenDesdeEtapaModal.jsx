import { useEffect, useMemo, useState } from 'react';
import { parseMonto, fmtMonto, leerArchivoCobros } from '../lib/graph';
import { etiquetaEtapa } from '../lib/propuestaServicios';
import { etapasSinCobrar, borradorDeCobro, smmlvDelAnio } from '../lib/etapasPorCobrar';

// «Nueva desde una etapa» (2026-12-01, mejora aprobada): lista las etapas de las formas de pago que todavía no tienen orden de compra ni factura y, al elegir una, abre el borrador de la orden con el
// cliente, el contrato, el proceso, la etapa y las líneas ya puestas (el valor sale de los salarios por el salario mínimo del año). No guarda nada hasta «Guardar cambios».
export default function OrdenDesdeEtapaModal({ formasPago, facturas, ordenesCompra, procesos, clientes, config, liveMode, onElegir, onCerrar }){
  const [q, setQ] = useState('');
  const [parametros, setParametros] = useState({});
  useEffect(() => { if(liveMode) leerArchivoCobros(config, 'parametros.json').then(p => setParametros(p && typeof p === 'object' ? p : {})).catch(() => {}); }, [liveMode]);   // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const k = e => { if(e.key === 'Escape') onCerrar(); };
    window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k);
  }, [onCerrar]);
  const anio = new Date().getFullYear();
  const smmlv = smmlvDelAnio(parametros, anio).valor || 0;
  const todas = useMemo(() => etapasSinCobrar({ formasPago, facturas, ordenesCompra, procesos, parseMonto }), [formasPago, facturas, ordenesCompra, procesos]);
  const filas = useMemo(() => {
    const t = q.trim().toLowerCase();
    return todas.filter(x => !t || [x.fp.Contrato, x.proceso && x.proceso.Radicado, x.proceso && x.proceso.Cliente, etiquetaEtapa(x.etapa)].map(s => String(s || '').toLowerCase()).join(' ').includes(t));
  }, [todas, q]);

  return (
    <div className="confirm-overlay" onClick={e => { if(e.target === e.currentTarget) onCerrar(); }}>
      <div className="rama-modal" role="dialog" aria-modal="true" aria-label="Nueva orden de compra desde una etapa" style={{ maxWidth: 820, width: '96vw', maxHeight: '88vh', display: 'flex', flexDirection: 'column' }}>
        <h4>Nueva orden de compra desde una etapa</h4>
        <p className="rama-res-suave" style={{ margin: '0 0 8px' }}>Etapas de las formas de pago que <strong>no tienen orden de compra ni factura</strong>. Al elegir una se abre el borrador con el cliente, el contrato, el proceso, la etapa y el valor ya puestos{smmlv ? ' (salario mínimo ' + anio + ': $' + fmtMonto(smmlv) + ')' : ' (falta el salario mínimo del año: el valor se escribe a mano)'}. No se guarda nada hasta «Guardar cambios».</p>
        <input type="search" value={q} onChange={e => setQ(e.target.value)} placeholder="Buscar por contrato, proceso, cliente o etapa…" aria-label="Buscar etapa" autoFocus style={{ marginBottom: 8 }} />
        <div className="table-wrap" style={{ overflow: 'auto', flex: 1 }}>
          <table className="rama-tabla">
            <thead><tr><th>Contrato</th><th>Proceso</th><th>Etapa</th><th className="rama-num">Salarios</th><th></th></tr></thead>
            <tbody>
              {filas.slice(0, 150).map(x => (
                <tr key={x.clave}>
                  <td className="rama-nota">{x.fp.Contrato || '(sin número)'}</td>
                  <td>{x.proceso ? <><strong>{x.proceso.Radicado}</strong><br /><span className="rama-res-suave">{x.proceso.Cliente || ''}</span></> : <span className="rama-res-suave">sin proceso con este contrato</span>}</td>
                  <td><strong>{etiquetaEtapa(x.etapa)}</strong></td>
                  <td className="rama-num">{x.salarios ? String(x.salarios).replace('.', ',') : (x.porcentaje ? String(x.porcentaje).replace('.', ',') + ' %' : '—')}</td>
                  <td className="rama-acc"><button type="button" className="rama-btn rama-btn--crear" onClick={() => onElegir(borradorDeCobro(x, { smmlv, clientes, etiquetaEtapa, fmtMonto }))}>Crear orden</button></td>
                </tr>
              ))}
              {!filas.length && <tr><td colSpan={5}><div className="empty-state empty-state-compact">{todas.length ? 'Ninguna etapa coincide con la búsqueda.' : 'Todas las etapas ya tienen orden de compra o factura.'}</div></td></tr>}
            </tbody>
          </table>
        </div>
        {filas.length > 150 && <p className="rama-res-suave" style={{ margin: '6px 0 0' }}>Se muestran las primeras 150 de {filas.length}: afine la búsqueda.</p>}
        <div className="confirm-actions"><button type="button" className="btn-secondary" onClick={onCerrar}>Cerrar</button></div>
      </div>
    </div>
  );
}

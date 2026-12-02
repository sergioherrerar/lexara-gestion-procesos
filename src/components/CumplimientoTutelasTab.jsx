import { useMemo, useState } from 'react';
import IconButton from './IconButton';
import { MESES_NOMBRES } from '../lib/informeAbogadosTutelas';
import { mensajeError } from '../lib/graph';
import { cumplimientoContestaciones, agruparCumplimiento, totalCumplimiento } from '../lib/tutelasSeguimiento';
import { generarExcelCumplimientoTutelas } from '../lib/tutelasExcel';

// «Cumplimiento de contestaciones» (2026-12-01, mejora aprobada por el usuario): por Cliente o por Entidad, de las tutelas cuyo vencimiento cae en el mes (o en todo el año): cuántas se
// contestaron a tiempo, tarde, siguen vencidas sin contestar o pendientes, y el % a tiempo. Usa lo ya guardado en SharePoint (Contestada y Fecha contestación) y el plazo extra que da el
// aplazamiento enviado del mismo número. Una tutela marcada contestada pero sin fecha no se puede medir y se cuenta aparte.
const pct = v => v == null ? '—' : Math.round(v * 100) + ' %';

export default function CumplimientoTutelasTab({ tutelas, notify }){
  const hoy = new Date();
  const [anio, setAnio] = useState(hoy.getFullYear());
  const [mes, setMes] = useState(hoy.getMonth());   // 0-11, o 'todo'
  const [por, setPor] = useState('Cliente');
  const [generando, setGenerando] = useState(false);
  const anios = useMemo(() => {
    const s = new Set([hoy.getFullYear()]);
    (tutelas || []).forEach(t => { const y = Number(String(t.FechaVencimiento || '').slice(0, 4)); if(y > 2000) s.add(y); });
    return [...s].sort((a, b) => b - a);
  }, [tutelas]);   // eslint-disable-line react-hooks/exhaustive-deps
  const filas = useMemo(() => cumplimientoContestaciones(tutelas, { anio, mes: mes === 'todo' ? null : mes }), [tutelas, anio, mes]);
  const grupos = useMemo(() => agruparCumplimiento(filas, por), [filas, por]);
  const total = useMemo(() => totalCumplimiento(grupos), [grupos]);
  const periodo = (mes === 'todo' ? 'todo ' : MESES_NOMBRES[mes].toLowerCase() + ' de ') + anio;

  async function excel(){
    setGenerando(true);
    try{ await generarExcelCumplimientoTutelas({ titulo: 'Cumplimiento de contestaciones de tutelas — ' + periodo, porNombre: por, grupos, total, detalle: filas }); notify?.('Excel de cumplimiento generado (resumen y detalle).', 'success'); }
    catch(err){ console.error(err); notify?.('No se pudo generar el Excel: ' + mensajeError(err), 'error'); }
    finally{ setGenerando(false); }
  }

  return (
    <div className="panel" style={{ marginTop: 20 }}>
      <div className="panel-head"><h3>Cumplimiento de contestaciones</h3></div>
      <div className="panel-body">
        <p style={{ margin: '0 0 14px', color: 'var(--texto-suave)', fontSize: 13 }}>
          De las tutelas cuyo <strong>Vencimiento</strong> cae en {periodo}: cuántas se contestaron <strong>a tiempo</strong> (hasta el vencimiento, contando el día extra del aplazamiento enviado), <strong>tarde</strong>, siguen <strong>vencidas sin contestar</strong> o están <strong>pendientes</strong>. Se mide con «Contestada» y «Fecha contestación» de cada tutela (se llenan solas al revisar los enviados de Tutelas@, o a mano desde la ficha).
        </p>
        <div style={{ display: 'flex', alignItems: 'flex-end', gap: 14, flexWrap: 'wrap', marginBottom: 16 }}>
          <div className="field" style={{ maxWidth: 190 }}><label>Mes</label>
            <select value={mes} onChange={e => setMes(e.target.value === 'todo' ? 'todo' : Number(e.target.value))}>
              <option value="todo">Todo el año</option>
              {MESES_NOMBRES.map((m, i) => <option key={m} value={i}>{m}</option>)}
            </select>
          </div>
          <div className="field" style={{ maxWidth: 120 }}><label>Año</label>
            <select value={anio} onChange={e => setAnio(Number(e.target.value))}>{anios.map(a => <option key={a} value={a}>{a}</option>)}</select>
          </div>
          <div className="field" style={{ maxWidth: 190 }}><label>Agrupar por</label>
            <select value={por} onChange={e => setPor(e.target.value)}><option value="Cliente">Cliente</option><option value="Entidad">Entidad</option></select>
          </div>
          <IconButton icon="excel" variant="excel" label="Descargar Excel del cumplimiento (resumen y detalle)" spinning={generando} onClick={excel} />
        </div>
        {filas.length === 0 ? <div className="empty-state empty-state-compact">No hay tutelas con vencimiento en {periodo}.</div> : (
          <div className="table-wrap">
            <table className="rama-tabla">
              <thead><tr><th>{por}</th><th className="rama-num">Total</th><th className="rama-num">A tiempo</th><th className="rama-num">Tarde</th><th className="rama-num" title="No se pueden medir: marcadas contestadas sin fecha de contestación, o vencidas hace más de 15 días sin registro (se asume que se contestaron)">Sin dato</th><th className="rama-num">Vencidas</th><th className="rama-num">Pendientes</th><th className="rama-num">% a tiempo</th></tr></thead>
              <tbody>
                {grupos.map(g => (
                  <tr key={g.nombre}>
                    <td><strong>{g.nombre}</strong></td>
                    <td className="rama-num">{g.total}</td><td className="rama-num">{g.aTiempo}</td>
                    <td className="rama-num">{g.tarde > 0 ? <span className="badge badge-naranja">{g.tarde}</span> : 0}</td>
                    <td className="rama-num">{g.sinFecha}</td>
                    <td className="rama-num">{g.vencida > 0 ? <span className="badge badge-rojo">{g.vencida}</span> : 0}</td>
                    <td className="rama-num">{g.pendiente}</td>
                    <td className="rama-num"><strong>{pct(g.pct)}</strong></td>
                  </tr>
                ))}
                <tr style={{ background: 'var(--gris-claro)' }}>
                  <td><strong>Total</strong></td><td className="rama-num"><strong>{total.total}</strong></td><td className="rama-num"><strong>{total.aTiempo}</strong></td><td className="rama-num"><strong>{total.tarde}</strong></td>
                  <td className="rama-num"><strong>{total.sinFecha}</strong></td><td className="rama-num"><strong>{total.vencida}</strong></td><td className="rama-num"><strong>{total.pendiente}</strong></td><td className="rama-num"><strong>{pct(total.pct)}</strong></td>
                </tr>
              </tbody>
            </table>
          </div>
        )}
        <p className="save-hint" style={{ marginTop: 12 }}>% a tiempo = a tiempo ÷ (a tiempo + tarde + vencidas sin contestar); no cuenta las pendientes ni las «sin dato» (sin fecha de contestación, o vencidas hace más de 15 días sin registro: se asume que se contestaron). El Excel trae el resumen y el detalle tutela por tutela.</p>
      </div>
    </div>
  );
}

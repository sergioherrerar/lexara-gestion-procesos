import { useMemo, useState } from 'react';
import { useCalendarioJudicial } from '../hooks/useVencimientosEstado';
import { rangosDelAnio, calendarioJudicialActual, FUENTES_CALENDARIO, terminosAfectadosPorVacancia, diasDelCalendario } from '../lib/calendarioJudicial';
import { sumarDiasHabilesJudiciales } from '../lib/audienciasTerminos';
import { mensajeError } from '../lib/graph';

// «Calendario judicial» (2026-12-01): los días que NO cuentan en los términos además de fines de semana y festivos — la vacancia judicial de fin de año (20 de diciembre al 10 de enero), la de Semana Santa y los cierres
// extraordinarios que decrete el Consejo Superior de la Judicatura (paros, ajustes, «Día de la Rama Judicial» si lo decretan, etc.). Se corrige aquí, en un solo lugar, y se aplica a todos los términos y alertas.
// También muestra los términos ya registrados cuyo vencimiento cambia con este calendario, para corregirlos (siempre con confirmación).
const dma = f => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(f || ''); return m ? `${m[3]}-${m[2]}-${m[1]}` : ''; };
const hoyISO = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

export default function CalendarioJudicialTab({ terminos, procesos, onEditarTermino, canWrite, miNombre, notify }){
  const { calendario, guardar, version } = useCalendarioJudicial();
  const [guardando, setGuardando] = useState(false);
  const [corrigiendo, setCorrigiendo] = useState(null);
  const [nuevo, setNuevo] = useState({ nombre: '', desde: '', hasta: '' });
  const anio = new Date().getFullYear();
  const cfg = calendarioJudicialActual();
  const diasRama = diasDelCalendario();   // «Día de la Rama Judicial» marcados en el calendario del portal
  const rangos = useMemo(() => [...rangosDelAnio(anio), ...rangosDelAnio(anio + 1)].filter((r, i, a) => a.findIndex(x => x.id === r.id) === i).sort((a, b) => a.desde.localeCompare(b.desde)), [anio, calendario, version]);   // eslint-disable-line react-hooks/exhaustive-deps
  const afectados = useMemo(() => terminosAfectadosPorVacancia(terminos, procesos, sumarDiasHabilesJudiciales, hoyISO()), [terminos, procesos, calendario, version]);   // eslint-disable-line react-hooks/exhaustive-deps

  async function guardarCambios(cambios){
    setGuardando(true);
    try{ await guardar({ ...cfg, ...cambios }, miNombre); notify?.('Calendario judicial guardado para todo el equipo.', 'success'); }
    catch(err){ notify?.('Se aplicó en esta sesión, pero no se pudo guardar para el equipo: ' + mensajeError(err), 'info'); }
    finally{ setGuardando(false); }
  }
  const alternar = r => {
    const des = new Set(cfg.desactivadas || []);
    if(des.has(r.id)) des.delete(r.id); else des.add(r.id);
    return guardarCambios({ desactivadas: [...des] });
  };
  const ajustarFecha = (r, campo, valor) => {
    if(!valor) return;
    const base = { desde: r.desde, hasta: r.hasta };
    return guardarCambios({ ajustes: { ...(cfg.ajustes || {}), [r.id]: { ...base, [campo]: valor } } });
  };
  const restablecer = r => { const aj = { ...(cfg.ajustes || {}) }; delete aj[r.id]; return guardarCambios({ ajustes: aj }); };
  async function agregarExtra(e){
    e.preventDefault();
    if(!nuevo.nombre.trim() || !nuevo.desde){ notify?.('Escriba el motivo y la fecha de inicio.', 'info'); return; }
    const hasta = nuevo.hasta || nuevo.desde;
    if(hasta < nuevo.desde){ notify?.('La fecha final no puede ser anterior a la inicial.', 'info'); return; }
    await guardarCambios({ extras: [...(cfg.extras || []), { id: 'extra-' + Date.now(), nombre: nuevo.nombre.trim(), desde: nuevo.desde, hasta }] });
    setNuevo({ nombre: '', desde: '', hasta: '' });
  }
  const quitarExtra = id => guardarCambios({ extras: (cfg.extras || []).filter(x => x.id !== id) });

  async function corregir(lista){
    setCorrigiendo(lista.length === 1 ? lista[0].termino.id : 'todos');
    let ok = 0;
    try{
      for(const x of lista){ await onEditarTermino?.(x.termino.id, { VencimientoTermino: x.nuevo }); ok++; }
      notify?.(ok + (ok === 1 ? ' término corregido.' : ' términos corregidos.'), 'success');
    }catch(err){ notify?.('Se corrigieron ' + ok + ' y se detuvo: ' + mensajeError(err), 'error'); }
    finally{ setCorrigiendo(null); }
  }

  return (
    <div className="panel" style={{ marginTop: 20 }}>
      <div className="panel-head"><h3>Calendario judicial</h3></div>
      <div className="panel-body">
        <p className="rama-fuente">Además de sábados, domingos y festivos, en los términos en días <strong>no se cuentan los días de vacancia judicial</strong> (Código General del Proceso, art. 118): la de <strong>fin de año</strong> (del 20 de diciembre al 10 de enero, Decreto 546 de 1971 y Ley 270 de 1996 art. 146), la de <strong>Semana Santa</strong> y los <strong>cierres extraordinarios</strong> que decrete el Consejo Superior de la Judicatura. No aplica a las tutelas (sus términos no se suspenden) ni a los términos de caducidad. Si un año el Consejo Superior fija otras fechas, cámbielas aquí una sola vez y se aplican a todo el portal.</p>
        <p className="rama-res-suave" style={{ margin: '0 0 10px' }}>Dónde consultarlo: {FUENTES_CALENDARIO.map((f, i) => <span key={f.url}>{i ? ' · ' : ''}<a href={f.url} target="_blank" rel="noopener noreferrer">{f.texto}</a></span>)}.</p>
        <label style={{ display: 'inline-flex', gap: 8, alignItems: 'center', margin: '4px 0 12px', cursor: canWrite ? 'pointer' : 'default' }}>
          <input type="checkbox" checked={cfg.usarVacancias !== false} disabled={!canWrite || guardando} onChange={e => guardarCambios({ usarVacancias: e.target.checked })} />
          <strong>Descontar las vacancias judiciales al contar los términos</strong>
        </label>

        <div className="table-wrap">
          <table className="rama-tabla">
            <thead><tr><th>Vacancia o cierre</th><th>Desde</th><th>Hasta</th><th>Se aplica</th><th></th></tr></thead>
            <tbody>
              {rangos.map(r => (
                <tr key={r.id} className={r.activa ? '' : 'rama-atendido'}>
                  <td><strong>{r.nombre}</strong>{r.base ? <><br /><span className="rama-res-suave">{r.ajustada ? 'Fechas ajustadas (la ley dice ' + dma(r.legal.desde) + ' a ' + dma(r.legal.hasta) + ')' : 'Fechas de la ley'}</span></> : <><br /><span className="rama-res-suave">Cierre extraordinario</span></>}</td>
                  <td>{r.base && canWrite ? <input type="date" value={r.desde} onChange={e => ajustarFecha(r, 'desde', e.target.value)} disabled={guardando} /> : dma(r.desde)}</td>
                  <td>{r.base && canWrite ? <input type="date" value={r.hasta} onChange={e => ajustarFecha(r, 'hasta', e.target.value)} disabled={guardando} /> : dma(r.hasta)}</td>
                  <td>{r.base ? <label><input type="checkbox" checked={r.activa} disabled={!canWrite || guardando} onChange={() => alternar(r)} /> {r.activa ? 'Sí' : 'No'}</label> : 'Sí'}</td>
                  <td className="rama-acc">
                    {r.base && r.ajustada && canWrite && <button type="button" className="rama-btn" onClick={() => restablecer(r)} disabled={guardando}>Restablecer a la ley</button>}
                    {!r.base && canWrite && <button type="button" className="rama-btn" onClick={() => quitarExtra(r.id)} disabled={guardando}>Quitar</button>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div style={{ margin: '14px 0', padding: '10px 14px', border: '1px solid var(--gris-linea, #d9d9d9)', borderRadius: 10, background: '#fafaf8' }}>
          <strong>Día de la Rama Judicial</strong>
          <p className="rama-res-suave" style={{ margin: '4px 0 6px' }}>Se da cada año en la última semana antes de la vacancia, pero el Consejo Superior no fija el día con anticipación. Cuando se sepa, agréguelo en el <strong>calendario del portal</strong> (el botón «Calendario» de la parte de arriba → ese día → «+ Otro evento») con el título exacto <strong>«Día de la Rama Judicial»</strong>: de ahí lo toma el cálculo y ese día deja de contar como hábil en los términos.</p>
          {diasRama.length === 0
            ? <p className="rama-res-suave" style={{ margin: 0 }}>Todavía no hay ninguno marcado en el calendario.</p>
            : <ul style={{ margin: 0, paddingLeft: 18 }}>{diasRama.map(d => <li key={d.fecha}><strong>{dma(d.fecha)}</strong> — {d.asunto} <span className="rama-res-suave">(tomado del calendario; no cuenta como hábil)</span></li>)}</ul>}
        </div>

        {canWrite && (
          <form onSubmit={agregarExtra} style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'flex-end', margin: '14px 0' }}>
            <div className="field" style={{ flex: '1 1 260px' }}><label>Cierre extraordinario (motivo)</label><input type="text" value={nuevo.nombre} onChange={e => setNuevo({ ...nuevo, nombre: e.target.value })} placeholder="Ej. paro judicial, cierre por ajustes, Acuerdo PCSJA…" /></div>
            <div className="field"><label>Desde</label><input type="date" value={nuevo.desde} onChange={e => setNuevo({ ...nuevo, desde: e.target.value })} /></div>
            <div className="field"><label>Hasta (si es un solo día, déjelo vacío)</label><input type="date" value={nuevo.hasta} onChange={e => setNuevo({ ...nuevo, hasta: e.target.value })} /></div>
            <button type="submit" className="btn-primary rama-btn" disabled={guardando}>Agregar cierre</button>
          </form>
        )}

        <h4 style={{ margin: '20px 0 4px' }}>Términos registrados que cambian con este calendario ({afectados.length})</h4>
        <p className="rama-res-suave" style={{ margin: '0 0 8px' }}>Son términos vigentes cuyo vencimiento se guardó contando esos días como hábiles. Revíselos con la abogada y corríjalos: el vencimiento nuevo es el que sale al descontar la vacancia.</p>
        {afectados.length === 0 ? <div className="empty-state empty-state-compact">Ningún término vigente cruza una vacancia: no hay nada que corregir.</div> : (
          <>
            <div className="table-wrap">
              <table className="rama-tabla">
                <thead><tr><th>Proceso</th><th>Término</th><th>Notificación</th><th className="rama-num">Días</th><th>Vencimiento guardado</th><th>Vencimiento con la vacancia</th><th></th></tr></thead>
                <tbody>
                  {afectados.map(x => (
                    <tr key={x.termino.id}>
                      <td><strong>{x.proceso ? x.proceso.Radicado : '—'}</strong>{x.proceso && x.proceso.Cliente ? <><br /><span className="rama-res-suave">{x.proceso.Cliente}</span></> : null}</td>
                      <td>{x.termino.Descripcion || '—'}</td>
                      <td>{dma(String(x.termino.FechaNotificacion).slice(0, 10))}</td>
                      <td className="rama-num">{x.termino.DiasHabiles}</td>
                      <td>{dma(x.guardado)}</td>
                      <td><strong>{dma(x.nuevo)}</strong></td>
                      <td className="rama-acc">{canWrite && onEditarTermino && <button type="button" className="rama-btn rama-btn--crear" onClick={() => corregir([x])} disabled={!!corrigiendo}>{corrigiendo === x.termino.id ? 'Guardando…' : 'Corregir'}</button>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {canWrite && onEditarTermino && afectados.length > 1 && <div style={{ marginTop: 10 }}><button type="button" className="btn-secondary rama-btn" onClick={() => { if(window.confirm('Se cambiará el vencimiento de ' + afectados.length + ' términos al que sale descontando la vacancia. ¿Continuar?')) corregir(afectados); }} disabled={!!corrigiendo}>{corrigiendo === 'todos' ? 'Corrigiendo…' : 'Corregir todos (' + afectados.length + ')'}</button></div>}
          </>
        )}
      </div>
    </div>
  );
}

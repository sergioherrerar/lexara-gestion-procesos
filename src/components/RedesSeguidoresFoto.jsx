import { useMemo, useState } from 'react';
import { tendenciaSeguidores, REDES_SEGUIDORES } from '../lib/redesExtras';
import { RED_NOMBRE, fechaLarga } from '../lib/redesSociales';

// «Foto semanal de seguidores» (2026-12-01): una vez por semana se anota cuántos seguidores tiene cada red; el portal guarda la foto, calcula el cambio frente a la anterior y dibuja la tendencia.
// Es lo que faltaba para medir el crecimiento (el historial tenía un solo punto). Tarda menos de un minuto: los campos vienen con el último conteo.
const fmt = n => (n == null ? '—' : Number(n).toLocaleString('es-CO'));
const hoyLocal = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

function Linea({ serie }){
  if(!serie || serie.length < 2) return <span className="redes-sin">—</span>;
  const w = 90, h = 26, p = 3;
  const v = serie.map(s => s.valor);
  const min = Math.min(...v), max = Math.max(...v), rango = max - min || 1;
  const pts = serie.map((s, i) => [p + i * (w - 2 * p) / (serie.length - 1), h - p - (s.valor - min) / rango * (h - 2 * p)]);
  const ult = pts[pts.length - 1];
  return (
    <svg className="redes-linea" viewBox={`0 0 ${w} ${h}`} width={w} height={h} role="img" aria-label={'Tendencia: ' + serie.map(s => s.valor).join(', ')}>
      <polyline points={pts.map(q => q.join(',')).join(' ')} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" strokeLinecap="round" />
      <circle cx={ult[0]} cy={ult[1]} r="2.6" fill="currentColor" />
    </svg>
  );
}

export default function RedesSeguidoresFoto({ historial, onGuardar, guardando }){
  const tend = useMemo(() => tendenciaSeguidores(historial), [historial]);
  const ultimaFecha = (historial || []).length ? historial[historial.length - 1].fecha : '';
  const [fecha, setFecha] = useState(hoyLocal());
  const [vals, setVals] = useState(() => Object.fromEntries(REDES_SEGUIDORES.map(r => [r, ''])));
  const valorDe = r => (vals[r] !== '' ? vals[r] : (tend.find(t => t.red === r)?.hoy ?? ''));
  const hayDeHoy = (historial || []).some(h => h.fecha === fecha);
  function guardar(){
    const foto = { fecha };
    REDES_SEGUIDORES.forEach(r => { const n = Number(String(valorDe(r)).replace(/\./g, '').replace(',', '.')); foto[r] = String(valorDe(r)) === '' || !Number.isFinite(n) ? null : n; });
    onGuardar(foto);
    setVals(Object.fromEntries(REDES_SEGUIDORES.map(r => [r, ''])));
  }
  return (
    <div className="redes-seccion redes-foto">
      <h3>Seguidores: foto semanal y tendencia</h3>
      <p className="save-hint" style={{ margin: '0 0 8px' }}>
        {ultimaFecha ? <>Última foto: <strong>{fechaLarga(ultimaFecha)}</strong>. </> : null}Una vez por semana (por ejemplo, el lunes) anota cuántos seguidores tiene cada red. El portal guarda la foto, calcula el cambio frente a la anterior y dibuja la tendencia; con fotos de hace un mes, también calcula los «seguidores nuevos del mes». Se guarda para todo el equipo.
      </p>
      <div className="table-wrap">
        <table className="redes-tabla">
          <thead><tr><th>Red</th><th className="redes-num">Hoy</th><th className="redes-num">Cambio</th><th>Frente a la foto del</th><th>Tendencia</th></tr></thead>
          <tbody>
            {tend.map(t => (
              <tr key={t.red}>
                <td><span className={'redes-envivo-red redes-envivo-' + t.red}>{RED_NOMBRE[t.red]}</span></td>
                <td className="redes-num">{fmt(t.hoy)}</td>
                <td className={'redes-num' + (t.cambio > 0 ? ' redes-sube' : t.cambio < 0 ? ' redes-baja' : '')}>{t.cambio == null ? <span className="redes-sin">—</span> : (t.cambio > 0 ? '+' : '') + fmt(t.cambio) + (t.pct != null ? ' (' + (t.pct > 0 ? '+' : '') + t.pct.toFixed(1).replace('.', ',') + '%)' : '')}</td>
                <td className="redes-fecha">{t.desde ? fechaLarga(t.desde) : <span className="redes-sin">Aún no hay una foto anterior</span>}</td>
                <td><Linea serie={t.serie} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="redes-foto-form" role="group" aria-label="Anotar los seguidores de hoy">
        <label>Fecha <input type="date" value={fecha} max={hoyLocal()} onChange={e => setFecha(e.target.value)} /></label>
        {REDES_SEGUIDORES.map(r => (
          <label key={r}>{RED_NOMBRE[r]}
            <input type="text" inputMode="numeric" value={vals[r] !== '' ? vals[r] : (valorDe(r) === '' ? '' : String(valorDe(r)))} onChange={e => setVals(v => ({ ...v, [r]: e.target.value }))} placeholder="—" />
          </label>
        ))}
        <button type="button" className="btn-primary" onClick={guardar} disabled={guardando || !fecha}>{guardando ? 'Guardando…' : hayDeHoy ? 'Reemplazar la foto de esa fecha' : 'Guardar la foto'}</button>
      </div>
      <p className="save-hint" style={{ margin: '4px 0 0' }}>Los campos traen el último conteo: cambia solo los que subieron o bajaron. Deja vacío lo que la red no entrega (Spotify no muestra seguidores públicamente).</p>
    </div>
  );
}

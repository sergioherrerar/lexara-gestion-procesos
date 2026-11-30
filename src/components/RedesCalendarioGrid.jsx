import { useMemo } from 'react';
import { diasEntre } from '../lib/redesSociales';

// Calendario del mes en cuadrícula (2026-12-01): cada día muestra sus piezas con un color según qué les pasó (salió a tiempo, con retraso, vencida sin publicar, objetada, por aprobar, programada).
// Un clic en una pieza abre su detalle (copy, enlaces y estadísticas). La lista de abajo sigue disponible para ver las columnas completas.
const DIAS = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'];
const CLASES = {
  ok: { nombre: 'Salió a tiempo', clase: 'ok' },
  tarde: { nombre: 'Salió con retraso', clase: 'tarde' },
  vencida: { nombre: 'Vencida sin publicar', clase: 'vencida' },
  objetada: { nombre: 'Video objetado', clase: 'objetada' },
  aprobar: { nombre: 'Por aprobar', clase: 'aprobar' },
  prog: { nombre: 'Programada / aprobada', clase: 'prog' },
  extra: { nombre: 'Publicada sin programar', clase: 'extra' },
};
const corto = (t, max = 26) => { const s = String(t || '').replace(/\s+/g, ' ').trim().replace(/^Publicación:\s*/i, ''); return s.length > max ? s.slice(0, max - 1) + '…' : s; };

function claseDe(f){
  if(f.tipo === 'publicada') return 'extra';
  if(f.salioEn) return diasEntre(f.fecha, f.salioEn) > 0 ? 'tarde' : 'ok';
  if(f.diasVencida) return 'vencida';
  if(f.g.estado === 'video_objetado') return 'objetada';
  if(f.g.estado === 'por_aprobar') return 'aprobar';
  return 'prog';
}

export default function RedesCalendarioGrid({ filas, mes, onAbrir }){
  const [anio, m] = mes.split('-').map(Number);
  const porDia = useMemo(() => {
    const mapa = new Map();
    (filas || []).forEach(f => { const d = Number(String(f.fecha).slice(8, 10)); if(!mapa.has(d)) mapa.set(d, []); mapa.get(d).push(f); });
    return mapa;
  }, [filas]);
  const primero = (new Date(anio, m - 1, 1).getDay() + 6) % 7;   // lunes = 0
  const dias = new Date(anio, m, 0).getDate();
  const hoy = new Date();
  const hoyDia = hoy.getFullYear() === anio && hoy.getMonth() === m - 1 ? hoy.getDate() : null;
  const celdas = [];
  for(let i = 0; i < primero; i++) celdas.push(null);
  for(let d = 1; d <= dias; d++) celdas.push(d);
  while(celdas.length % 7) celdas.push(null);
  const usadas = new Set();
  (filas || []).forEach(f => usadas.add(claseDe(f)));
  const objetadaYSalio = f => f.tipo === 'programada' && f.salioEn && f.g.estado === 'video_objetado';
  const hayObjetadaSalio = (filas || []).some(objetadaYSalio);
  return (
    <div className="redes-grid-wrap">
      <div className="redes-grid-leyenda" aria-label="Colores del calendario">
        {Object.entries(CLASES).filter(([k]) => usadas.has(k)).map(([k, c]) => <span key={k}><i className={'redes-gc redes-gc--' + k} aria-hidden="true" />{c.nombre}</span>)}
        {hayObjetadaSalio && <span><b className="redes-obj-marca" aria-hidden="true">⚠</b>Objetada en Bustral aunque ya salió</span>}
      </div>
      <div className="redes-grid" role="grid" aria-label="Calendario del mes">
        {DIAS.map(d => <div key={d} className="redes-grid-dia-nombre" role="columnheader">{d}</div>)}
        {celdas.map((d, i) => (
          <div key={i} role="gridcell" className={'redes-grid-celda' + (d == null ? ' vacia' : '') + (d === hoyDia ? ' hoy' : '') + (i % 7 >= 5 ? ' finde' : '')}>
            {d != null && <span className="redes-grid-num">{d}</span>}
            {d != null && (porDia.get(d) || []).map((f, k) => {
              const c = claseDe(f);
              const nota = f.tipo === 'programada' && f.salioEn && f.salioEn !== f.fecha ? ' · salió el ' + Number(String(f.salioEn).slice(8, 10)) : '';
              return (
                <button key={k} type="button" className={'redes-grid-pieza redes-gc redes-gc--' + c} onClick={() => onAbrir(f)} title={f.titulo + ' — ' + CLASES[c].nombre + nota + (objetadaYSalio(f) ? ' — Bustral la sigue teniendo como «Video objetado»' : '')}>
                  {corto(f.titulo)}{nota && <small>{nota.replace(' · ', '')}</small>}{objetadaYSalio(f) && <small className="redes-obj-marca">⚠ objetada en Bustral</small>}
                </button>
              );
            })}
          </div>
        ))}
      </div>
    </div>
  );
}

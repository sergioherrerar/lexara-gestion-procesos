import { useMemo } from 'react';
import { serieMensual, vistasPorPieza, RED_NOMBRE, MESES } from '../lib/redesSociales';

// Gráficas de tendencia del informe de redes (2026-12-01): qué piezas tuvieron más vistas en el mes (con lo que aportó cada red) y cómo van las piezas publicadas y las vistas mes a mes.
// Son barras sencillas, con el número escrito, para que se lean igual en el computador y en el celular.
const COLOR = { youtube: '#c4302b', tiktok: '#25282f', instagram: '#c13584', facebook: '#3b5998', spotify: '#1db954', linkedin: '#0a66c2' };
const fmt = n => Number(n).toLocaleString('es-CO');
const corto = (t, max = 58) => { const s = String(t || '').replace(/\s+/g, ' ').trim(); return s.length > max ? s.slice(0, max - 1) + '…' : s; };
const mesCorto = m => MESES[Number(m.slice(5, 7)) - 1].slice(0, 3) + ' ' + m.slice(2, 4);

function Columnas({ titulo, serie, campo, mesActual, formato = fmt }){
  const max = Math.max(1, ...serie.map(s => s[campo]));
  return (
    <div className="redes-cols-bloque">
      <h4>{titulo}</h4>
      <div className="redes-cols" role="img" aria-label={titulo + ': ' + serie.map(s => mesCorto(s.mes) + ' ' + formato(s[campo])).join(', ')}>
        {serie.map(s => (
          <div key={s.mes} className={'redes-col' + (s.mes === mesActual ? ' actual' : '')}>
            <span className="redes-col-valor">{formato(s[campo])}</span>
            <div className="redes-col-barra" style={{ height: Math.max(3, s[campo] / max * 110) + 'px' }} />
            <span className="redes-col-mes">{mesCorto(s.mes)}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

export default function RedesGraficas({ datos, mes }){
  const piezas = useMemo(() => vistasPorPieza(datos, mes, 10), [datos, mes]);
  const serie = useMemo(() => serieMensual(datos), [datos]);
  const redes = useMemo(() => [...new Set(piezas.flatMap(p => p.partes.map(x => x.red)))], [piezas]);
  const [anio, m] = mes.split('-').map(Number);
  const maxTotal = Math.max(1, ...piezas.map(p => p.total));
  if(!piezas.length && serie.length < 2) return null;
  return (
    <div className="redes-seccion redes-graficas">
      <h3>Gráficas: vistas y tendencia</h3>
      {piezas.length > 0 && (
        <div className="redes-barras-bloque">
          <h4>Vistas por pieza en {MESES[m - 1]} {anio}</h4>
          <div className="redes-barras-leyenda">{redes.map(r => <span key={r}><i style={{ background: COLOR[r] || '#8aa0a8' }} aria-hidden="true" />{RED_NOMBRE[r] || r}</span>)}</div>
          <ul className="redes-barras">
            {piezas.map((p, i) => (
              <li key={i} aria-label={p.titulo + ': ' + fmt(p.total) + ' vistas'}>
                <span className="redes-barra-titulo" title={p.titulo}>{corto(p.titulo)}</span>
                <span className="redes-barra-pista" aria-hidden="true">
                  {p.partes.map(x => <span key={x.red} className="redes-barra-seg" style={{ width: (x.valor / maxTotal * 100) + '%', background: COLOR[x.red] || '#8aa0a8' }} title={(RED_NOMBRE[x.red] || x.red) + ': ' + fmt(x.valor)} />)}
                </span>
                <span className="redes-barra-total">{fmt(p.total)}</span>
              </li>
            ))}
          </ul>
          <p className="save-hint" style={{ margin: '4px 0 0' }}>Vistas que entrega cada red por pieza (Facebook y LinkedIn no las entregan). Cada color es lo que aportó esa red.</p>
        </div>
      )}
      {serie.length > 1 && (
        <div className="redes-cols-fila">
          <Columnas titulo="Piezas publicadas por mes" serie={serie} campo="piezas" mesActual={mes} />
          <Columnas titulo="Vistas por mes" serie={serie} campo="vistas" mesActual={mes} />
        </div>
      )}
    </div>
  );
}

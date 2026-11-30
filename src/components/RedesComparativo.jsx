import { useMemo, useState } from 'react';
import { comparativoMes, fechaCorta } from '../lib/redesSociales';

// «Comparativo: Bustral frente a lo publicado» (2026-12-01): las diferencias del mes entre lo que dice el calendario de Bustral y lo que de verdad salió en las redes, de la más grave a la más leve.
// Es lo que antes se armaba a mano en el chat; ahora se calcula solo con los mismos datos del calendario.
const NIVELES = {
  alta: { nombre: 'Para atender', clase: 'rojo', ayuda: 'Objetadas que igual se publicaron, o piezas vencidas sin publicar.' },
  media: { nombre: 'Para revisar', clase: 'amarillo', ayuda: 'Retrasos y piezas que se acercan sin video.' },
  info: { nombre: 'Informativo', clase: 'gris', ayuda: 'Publicadas antes de tiempo, movidas en Bustral o publicadas sin estar programadas.' },
};

export default function RedesComparativo({ vista, mesNombre, onAbrir }){
  const comp = useMemo(() => comparativoMes(vista), [vista]);
  const [nivel, setNivel] = useState('todos');
  if(!vista || !vista.hayProgramacion) return null;
  const lista = comp.items.filter(i => nivel === 'todos' || i.nivel === nivel);
  return (
    <div className="redes-seccion redes-comparativo">
      <h3>Comparativo: Bustral frente a lo publicado en {mesNombre}</h3>
      <p className="save-hint" style={{ margin: '0 0 8px' }}>Qué dice el calendario de Bustral de cada pieza y qué salió de verdad en las redes. Haz clic en una fila para ver la pieza.</p>
      {comp.total === 0
        ? <p className="redes-vacio">Sin diferencias: todo lo programado salió como lo tiene Bustral.</p>
        : (
          <>
            <div className="redes-comp-resumen" role="group" aria-label="Filtrar por gravedad">
              <button type="button" className={'redes-chip redes-chip--gris' + (nivel === 'todos' ? ' redes-comp-act' : '')} onClick={() => setNivel('todos')}>Todas: <strong>{comp.total}</strong></button>
              {Object.entries(NIVELES).map(([k, n]) => (
                <button key={k} type="button" className={'redes-chip redes-chip--' + n.clase + (nivel === k ? ' redes-comp-act' : '')} onClick={() => setNivel(k)} title={n.ayuda} disabled={!comp.resumen[k]}>
                  <i aria-hidden="true" />{n.nombre}: <strong>{comp.resumen[k]}</strong>
                </button>
              ))}
            </div>
            <ul className="redes-comp-lista">
              {lista.map((i, k) => (
                <li key={i.clave + i.fecha + k} className={'redes-comp-item redes-comp-item--' + i.nivel}>
                  <button type="button" onClick={() => onAbrir && onAbrir(i.fila)}>
                    <span className="redes-comp-fecha">{fechaCorta(i.fecha)}</span>
                    <span className="redes-comp-cuerpo"><strong>{i.titulo}</strong><br />{i.texto}</span>
                  </button>
                </li>
              ))}
            </ul>
          </>
        )}
    </div>
  );
}

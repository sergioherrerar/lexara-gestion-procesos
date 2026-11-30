import { RED_NOMBRE, fechaCorta } from '../lib/redesSociales';

// «Vincular publicación» (2026-12-01): para una pieza programada que Bustral tiene sin publicar, el portal sugiere las publicaciones de las redes que podrían ser esa pieza (misma semana, palabras del título
// en común) y con un clic se vincula. Bustral y las redes nombran distinto la misma pieza, por eso a veces no se enlazan solas. El vínculo se guarda para todo el equipo y se puede quitar.
const fmt = n => (n == null ? '' : Number(n).toLocaleString('es-CO'));

export default function RedesVincularModal({ g, candidatos, vinculado, onVincular, onQuitar, onCerrar }){
  return (
    <div className="confirm-overlay" role="presentation" onClick={onCerrar}>
      <div className="redes-modal" role="dialog" aria-modal="true" aria-label="Vincular publicación" onClick={e => e.stopPropagation()}>
        <div className="redes-modal-cab">
          <h3>Vincular publicación</h3>
          <button type="button" className="redes-cerrar" onClick={onCerrar} aria-label="Cerrar">✕</button>
        </div>
        <p className="save-hint" style={{ margin: '0 0 8px' }}>Pieza de Bustral: <strong>{g.titulo}</strong> · programada el {fechaCorta(g.fecha)}. Elige la publicación de las redes que es esta pieza.</p>
        {vinculado && (
          <p className="redes-vinculado">Ya está vinculada a una publicación. <button type="button" className="btn-secondary" onClick={onQuitar}>Quitar el vínculo</button></p>
        )}
        {candidatos.length === 0
          ? <p className="redes-vacio">No encontré publicaciones cercanas a esa fecha que no sean de otra pieza. Si ya salió, pide «actualiza redes» para leerla.</p>
          : (
            <ul className="redes-cand-lista">
              {candidatos.map(c => (
                <li key={c.clave}>
                  <div>
                    <span className={'redes-envivo-red redes-envivo-' + c.red}>{RED_NOMBRE[c.red] || c.red}</span>
                    <a href={c.url} target="_blank" rel="noopener noreferrer">{c.titulo}</a>
                    <span className="redes-envivo-meta">{fechaCorta(c.fecha)} · {c.dias === 0 ? 'el mismo día' : c.dias > 0 ? c.dias + (c.dias === 1 ? ' día después' : ' días después') : (-c.dias) + (c.dias === -1 ? ' día antes' : ' días antes')}{c.vistas != null ? ' · ' + fmt(c.vistas) + ' vistas' : ''}{c.comunes ? ' · ' + c.comunes + (c.comunes === 1 ? ' palabra' : ' palabras') + ' del título en común' : ''}</span>
                  </div>
                  <button type="button" className="btn-primary" onClick={() => onVincular(c)}>Vincular</button>
                </li>
              ))}
            </ul>
          )}
      </div>
    </div>
  );
}

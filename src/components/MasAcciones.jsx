import { useEffect, useRef, useState } from 'react';

// Menú «⋯» de una fila: lo que se usa de vez en cuando, para no llenar la fila de íconos. `items`: [{ texto, onClick, oculto? }].
export default function MasAcciones({ items, etiqueta = 'Más acciones' }){
  const [abierto, setAbierto] = useState(false);
  const ref = useRef(null);
  useEffect(() => {
    if(!abierto) return undefined;
    const fuera = e => { if(ref.current && !ref.current.contains(e.target)) setAbierto(false); };
    const tecla = e => { if(e.key === 'Escape') setAbierto(false); };
    document.addEventListener('mousedown', fuera); document.addEventListener('keydown', tecla);
    return () => { document.removeEventListener('mousedown', fuera); document.removeEventListener('keydown', tecla); };
  }, [abierto]);
  const visibles = (items || []).filter(i => i && !i.oculto);
  if(!visibles.length) return null;
  return (
    <span className="oc-mas" ref={ref} onClick={e => e.stopPropagation()}>
      <button type="button" className="oc-mas-boton" aria-label={etiqueta} aria-expanded={abierto} title="Más acciones" onClick={() => setAbierto(v => !v)}>⋯</button>
      {abierto && (
        <div className="oc-mas-menu" role="menu">
          {visibles.map(i => <button key={i.texto} type="button" role="menuitem" onClick={e => { e.stopPropagation(); setAbierto(false); i.onClick(); }}>{i.texto}</button>)}
        </div>
      )}
    </span>
  );
}

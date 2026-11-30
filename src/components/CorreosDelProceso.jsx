// Correos del despacho junto a la actuación (2026-11-30, pedido del usuario): se buscan en el buzón de Gerencia los correos que citan el proceso y se enlazan a la actuación del mismo día;
// de cada uno se puede abrir el correo y guardar sus adjuntos (el auto suele venir adjunto) en la carpeta Digitales del proceso. Solo lectura del correo: no se borra ni se mueve nada.
const dma = iso => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || '')); return m ? `${m[3]}-${m[2]}-${m[1]}` : ''; };

export function LineaCorreo({ m, canWrite, guardandoId, onGuardarAdjuntos }){
  return (
    <div className="rama-correo-lin">
      <span className="rama-correo-ico" aria-hidden="true">✉</span>
      <span><strong>{dma(m.dia)}</strong> · {m.remitenteNombre || m.remitente} · <span className="rama-res-suave">{m.asunto.length > 90 ? m.asunto.slice(0, 88) + '…' : m.asunto}</span></span>
      {m.enlace && <a className="rama-mas" href={m.enlace} target="_blank" rel="noopener noreferrer">Abrir correo</a>}
      {canWrite && m.tieneAdjuntos && <button type="button" className="rama-btn rama-btn--exp" disabled={guardandoId === m.id} onClick={() => onGuardarAdjuntos(m)} title="Guarda los adjuntos de este correo en la carpeta Digitales del proceso (SharePoint), con la fecha del correo y el nombre del adjunto">{guardandoId === m.id ? 'Guardando…' : 'Adjuntos → Digitales'}</button>}
    </div>
  );
}

export default function CorreosDelProceso({ estado, onBuscar, canWrite, guardandoId, onGuardarAdjuntos }){
  const { cargado, cargando, lista, error } = estado;
  return (
    <div className="rama-correos">
      <div className="rama-alertas-cab">
        <h5>Correos del despacho de este proceso {cargado ? <span className="badge badge-verde">{lista.length}</span> : null}</h5>
        <button type="button" className="rama-btn" onClick={onBuscar} disabled={cargando} title="Busca en el correo de Gerencia (últimos 150 días) los correos que citan este proceso, y los enlaza a la actuación del mismo día">{cargando ? 'Buscando…' : cargado ? 'Volver a buscar' : 'Buscar en el correo de Gerencia'}</button>
      </div>
      {error && <p className="rama-error" role="alert">{error}</p>}
      {cargado && (lista.length === 0
        ? <p className="rama-res-suave">No encontré correos que citen este proceso en los últimos 150 días.</p>
        : <details><summary>Ver los {lista.length} correos</summary>{lista.map(m => <LineaCorreo key={m.id} m={m} canWrite={canWrite} guardandoId={guardandoId} onGuardarAdjuntos={onGuardarAdjuntos} />)}</details>)}
    </div>
  );
}

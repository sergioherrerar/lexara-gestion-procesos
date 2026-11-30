// Alertas de la ficha del proceso (2026-11-30): ver lib/alertasProceso.js. Cada alerta puede traer su acción (impulso procesal, revisar y actualizar); también se puede comparar con lo que RDL reportó.
export default function AlertasDelProceso({ alertas, rdlCargado, puedeComparar, comparandoRdl, onComparar, onUltimoAuto, cargandoAuto, onImpulsoWord, onImpulsoCorreo, onActualizar, onEstadoDesdeHistorico, canWrite }){
  const hayImpulso = alertas.some(a => a.accion === 'impulso');
  return (
    <div className="rama-alertas" aria-label="Alertas del proceso">
      <div className="rama-alertas-cab">
        <h5>Alertas del proceso {alertas.length ? <span className="badge badge-naranja">{alertas.length}</span> : null}</h5>
        {puedeComparar && onUltimoAuto && <button type="button" className="rama-btn rama-btn--exp" onClick={onUltimoAuto} disabled={cargandoAuto} title="RDL enlaza en sus informes el ÚLTIMO auto de cada proceso (un solo archivo en su Drive): lo abre para comparar su fecha y número con las actuaciones de la Rama">{cargandoAuto ? 'Abriendo…' : 'Último auto en el Drive de RDL'}</button>}
        {puedeComparar && !rdlCargado && <button type="button" className="rama-btn" onClick={onComparar} disabled={comparandoRdl} title="Lee los informes diarios de RDL en el correo de Gerencia y compara lo que reportó de este proceso con las actuaciones de la Rama">{comparandoRdl ? 'Comparando con RDL…' : 'Comparar con lo que reportó RDL'}</button>}
      </div>
      {alertas.length === 0
        ? <p className="rama-res-suave">Sin alertas: el proceso se mueve con normalidad y el portal coincide con la Rama{rdlCargado ? ' y con RDL' : ''}.</p>
        : (
          <ul className="rama-alertas-lista">
            {alertas.map(a => (
              <li key={a.id} className={'rama-alerta rama-alerta--' + a.nivel}>
                <span>{a.texto}</span>
                {a.accion === 'estadoHistorico' && canWrite && <button type="button" className="rama-btn rama-btn--act" onClick={onEstadoDesdeHistorico}>Poner las 4 últimas en el Estado</button>}
                {a.accion === 'actualizar' && canWrite && <button type="button" className="rama-btn rama-btn--act" onClick={onActualizar}>Revisar y actualizar</button>}
              </li>
            ))}
          </ul>
        )}
      {hayImpulso && canWrite && (
        <div className="rama-alertas-acc">
          <button type="button" className="rama-btn rama-btn--crear" onClick={onImpulsoWord} title="Genera en Word el memorial de Impulso Procesal de este proceso">Impulso procesal (Word)</button>
          <button type="button" className="rama-btn rama-btn--crear" onClick={onImpulsoCorreo} title="Crea el borrador del correo de Impulso Procesal al despacho; no se envía solo">Correo de impulso al despacho</button>
        </div>
      )}
    </div>
  );
}

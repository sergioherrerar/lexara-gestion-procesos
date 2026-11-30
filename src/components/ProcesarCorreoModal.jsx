import { useEffect, useState } from 'react';
import { leerAdjuntosParaGuardar, guardarPiezaEnDigitales, getAccount, mensajeError } from '../lib/graph';
import { RUTAS_CARPETAS_ENTIDAD } from '../config';
import { isoBogota, renglonDeCorreo, terminoDeCorreo } from '../lib/correosDespachos';

// «Procesar» un correo de un despacho (2026-12-01): en un solo paso anota el correo en el Histórico del proceso, guarda sus adjuntos (el auto) en la carpeta Digitales del proceso y lo marca como atendido.
// Cada paso se marca o desmarca aparte, y si uno falla los demás siguen: al final dice qué se hizo y qué no. La audiencia o el término se crean desde los botones de abajo (siempre los confirma una persona).
export default function ProcesarCorreoModal({ f, proceso, buzon, config, liveMode, notify, onAnotarHistorico, onMarcarAtendido, puedeCrear, audienciaYaRegistrada, onCrear, onCerrar }){
  const [anotar, setAnotar] = useState(!!onAnotarHistorico);
  const [texto, setTexto] = useState(renglonDeCorreo(f));
  const [guardarAdj, setGuardarAdj] = useState(!!f.tieneAdjuntos);
  const [marcar, setMarcar] = useState(true);
  const [procesando, setProcesando] = useState(false);
  const [resultado, setResultado] = useState(null);   // [{ ok, texto }]
  useEffect(() => {
    const k = e => { if(e.key === 'Escape' && !procesando) onCerrar(); };
    window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k);
  }, [onCerrar, procesando]);

  async function procesar(){
    setProcesando(true);
    const out = [];
    if(anotar && onAnotarHistorico){
      try{
        const r = await onAnotarHistorico(proceso.id, texto);
        out.push({ ok: true, texto: r && r.yaEstaba ? 'El Histórico ya tenía ese renglón; no se tocó.' : 'Anotado en el Histórico (queda en orden de fechas y el Estado se actualiza con las últimas actuaciones).' });
      }catch(err){ out.push({ ok: false, texto: 'No se pudo anotar en el Histórico: ' + mensajeError(err) }); }
    }
    if(guardarAdj){
      if(!liveMode || !getAccount()) out.push({ ok: false, texto: 'Guardar los adjuntos en SharePoint requiere iniciar sesión con Microsoft (en el modo demo no hay carpeta).' });
      else{
        try{
          const archivos = await leerAdjuntosParaGuardar(buzon, f.id);
          if(!archivos.length) out.push({ ok: true, texto: 'El correo no tiene adjuntos para guardar (solo imágenes de la firma).' });
          else{
            let nuevos = 0, repetidos = 0;
            for(const a of archivos){
              const r = await guardarPiezaEnDigitales(config, RUTAS_CARPETAS_ENTIDAD, proceso, { fechaISO: isoBogota(f.fecha), nombrePieza: a.name, archivo: a });
              if(r.yaExistia) repetidos++; else nuevos++;
            }
            out.push({ ok: true, texto: 'Adjuntos en Digitales del proceso: ' + nuevos + ' nuevo' + (nuevos === 1 ? '' : 's') + (repetidos ? ' · ' + repetidos + ' ya estaba' + (repetidos === 1 ? '' : 'n') : '') + '.' });
          }
        }catch(err){ out.push({ ok: false, texto: 'No se pudieron guardar los adjuntos: ' + mensajeError(err) }); }
      }
    }
    if(marcar){
      try{ await onMarcarAtendido(f); out.push({ ok: true, texto: 'Marcado como atendido para todo el equipo.' }); }
      catch(err){ out.push({ ok: false, texto: 'No se pudo marcar como atendido: ' + mensajeError(err) }); }
    }
    if(!out.length) out.push({ ok: true, texto: 'No marcó ningún paso: no se hizo nada.' });
    setResultado(out);
    setProcesando(false);
  }

  const aud = f.cls.audiencia && !f.cls.audiencia.cancelada ? f.cls.audiencia : null;
  const term = f.cls.terminoDias > 0 ? terminoDeCorreo(f) : null;
  return (
    <div className="confirm-overlay" onClick={e => { if(e.target === e.currentTarget && !procesando) onCerrar(); }}>
      <div className="rama-modal" role="dialog" aria-modal="true" aria-label="Procesar correo del despacho">
        <h4>Procesar correo del despacho</h4>
        <p className="rama-res-suave"><strong>{proceso.Radicado || proceso.NoCompleto}</strong>{proceso.Cliente ? ' · ' + proceso.Cliente : ''}<br />{f.asunto}</p>
        {!resultado ? (
          <>
            <div className="field-section" style={{ display: 'grid', gap: 10 }}>
              {onAnotarHistorico && (
                <div>
                  <label style={{ display: 'flex', gap: 8, alignItems: 'center', cursor: 'pointer' }}><input type="checkbox" checked={anotar} onChange={e => setAnotar(e.target.checked)} /> <strong>Anotar en el Histórico</strong></label>
                  <input type="text" value={texto} onChange={e => setTexto(e.target.value)} disabled={!anotar} style={{ width: '100%', marginTop: 6 }} aria-label="Renglón para el Histórico" />
                </div>
              )}
              <label style={{ display: 'flex', gap: 8, alignItems: 'center', cursor: f.tieneAdjuntos ? 'pointer' : 'default', opacity: f.tieneAdjuntos ? 1 : .55 }}><input type="checkbox" checked={guardarAdj} disabled={!f.tieneAdjuntos} onChange={e => setGuardarAdj(e.target.checked)} /> <span><strong>Guardar los adjuntos en Digitales</strong> del proceso{f.tieneAdjuntos ? ' (' + (f.adjuntos && f.adjuntos.length ? f.adjuntos.join(', ') : 'el auto o el oficio adjunto') + ')' : ' — este correo no trae adjuntos'}</span></label>
              <label style={{ display: 'flex', gap: 8, alignItems: 'center', cursor: 'pointer' }}><input type="checkbox" checked={marcar} onChange={e => setMarcar(e.target.checked)} /> <strong>Marcar como atendido</strong> <span className="rama-res-suave">(se oculta para todo el equipo)</span></label>
            </div>
            {(aud || term) && puedeCrear && <p className="rama-res-suave" style={{ marginTop: 10 }}>{aud ? 'Este correo cita una audiencia' + (audienciaYaRegistrada ? ' (ya está en Audiencias)' : '') + '. ' : ''}{term ? 'Cita un término de ' + term.nota + '. ' : ''}Después de procesar, créelos desde los botones de abajo.</p>}
            <div className="confirm-actions">
              <button type="button" className="btn-secondary" onClick={onCerrar} disabled={procesando}>Cancelar</button>
              <button type="button" className="btn-primary" onClick={procesar} disabled={procesando}>{procesando ? 'Procesando…' : 'Procesar'}</button>
            </div>
          </>
        ) : (
          <>
            <ul className="rama-resultado-proceso" style={{ listStyle: 'none', padding: 0, display: 'grid', gap: 6 }}>
              {resultado.map((r, i) => <li key={i} className={r.ok ? 'rama-res-ok' : 'rama-error'}>{r.ok ? '✓ ' : '✗ '}{r.texto}</li>)}
            </ul>
            <div className="confirm-actions">
              {puedeCrear && aud && !audienciaYaRegistrada && <button type="button" className="rama-btn rama-btn--crear" onClick={() => onCrear('audiencias')}>Crear audiencia…</button>}
              {puedeCrear && term && <button type="button" className="rama-btn rama-btn--crear" onClick={() => onCrear('terminos')}>Crear término…</button>}
              <button type="button" className="btn-primary" onClick={onCerrar}>Listo</button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

import { useMemo, useState } from 'react';
import { sugerirPendienteDeActuacion } from '../lib/tareaDeActuacion';
import { fechaDMA } from '../lib/ramaJudicial';

// «Crear pendiente» desde una actuación de la Rama (2026-11-30, pedido del usuario): el formulario viene con lo que normalmente deja ese tipo de actuación (texto, fecha y quién), el abogado lo corrige
// y solo se guarda al presionar «Crear pendiente». Queda en Vencimientos (lista Pendientes) ligado al proceso.
export default function CrearPendienteModal({ proceso, act, hoy, audienciaISO, colaboradores, miNombre, pendientes, onCrear, onCerrar, notify }){
  const sug = useMemo(() => sugerirPendienteDeActuacion(act, hoy, audienciaISO), [act, hoy, audienciaISO]);
  const nombres = useMemo(() => [...new Set((colaboradores || []).map(c => c.Nombre).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'es')), [colaboradores]);
  const inicialPara = proceso.AbogadoEncargado || proceso.Apoderado || miNombre || '';
  const [texto, setTexto] = useState(sug.texto);
  const [para, setPara] = useState(inicialPara);
  const [fecha, setFecha] = useState(sug.fecha);
  const [obs, setObs] = useState(sug.observacion);
  const [guardando, setGuardando] = useState(false);
  const opciones = nombres.includes(para) || !para ? nombres : [para, ...nombres];
  const ref = proceso.Radicado || proceso.NoCompleto || '';
  const textoFinal = (texto.trim() + (ref ? ' · ' + ref : '')).trim();
  const duplicado = (pendientes || []).some(p => p.Estado !== 'Terminado' && String(p.ProcesoMD) === String(proceso.id) && String(p.Pendiente || '').trim() === textoFinal);

  async function crear(){
    if(!texto.trim() || !fecha){ notify?.('Falta el texto o la fecha del pendiente.', 'info'); return; }
    setGuardando(true);
    try{
      await onCrear({ Pendiente: textoFinal, PendienteDe: miNombre || '', PendientePara: para || miNombre || '', FechaPendiente: fecha, Estado: 'Vigente', ProcesoMD: proceso.id, Observacion: obs.trim() });
      notify?.('✓ Pendiente creado para ' + (para || miNombre || 'usted') + ' el ' + fechaDMA(fecha) + ': «' + textoFinal + '». Lo ve en Vencimientos.', 'success');
      onCerrar();
    }catch(err){ console.error(err); notify?.('No se pudo crear el pendiente: ' + (err && err.message ? err.message : err), 'error'); }
    finally{ setGuardando(false); }
  }

  return (
    <div className="confirm-overlay" onClick={e => { if(e.target === e.currentTarget) onCerrar(); }}>
      <div className="rama-modal act-modal" role="dialog" aria-modal="true" aria-label="Crear pendiente desde la actuación">
        <h4>Crear pendiente desde la actuación</h4>
        <p className="rama-res-suave"><strong>{act.actuacion}</strong> · {fechaDMA(String(act.fecha || '').slice(0, 10))}. Corrija lo que quiera; no se guarda nada hasta «Crear pendiente».</p>
        <label className="act-etq">Qué hay que hacer
          <input type="text" value={texto} onChange={e => setTexto(e.target.value)} />
        </label>
        <label className="act-etq">Para quién
          <select value={para} onChange={e => setPara(e.target.value)}>
            <option value="">— seleccionar —</option>
            {opciones.map(n => <option key={n} value={n}>{n}</option>)}
          </select>
        </label>
        <label className="act-etq">Para cuándo
          <input type="date" value={fecha} onChange={e => setFecha(e.target.value)} />
        </label>
        <label className="act-etq">Observación
          <textarea rows={3} value={obs} onChange={e => setObs(e.target.value)} />
        </label>
        <p className="rama-res-suave">Quedará como: <strong>{textoFinal}</strong>{duplicado ? <span className="badge badge-naranja" style={{ marginLeft: 8 }}>ya hay uno igual vigente</span> : null}</p>
        <div className="confirm-actions">
          <button type="button" className="btn-secondary" onClick={onCerrar}>Cancelar</button>
          <button type="button" className="btn-primary" onClick={crear} disabled={guardando || duplicado}>{guardando ? 'Creando…' : 'Crear pendiente'}</button>
        </div>
      </div>
    </div>
  );
}

import { useEffect, useMemo, useState } from 'react';

// «Asignar a un proceso» (2026-12-01): cuando el radicado de un correo de despacho no se reconoce (mal escrito, de un proceso que está con otro número…), se busca el proceso a mano. La asignación queda guardada para todo el equipo.
const nrm = s => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\s+/g, ' ').trim();
export default function AsignarCorreoModal({ f, procesos, onAsignar, onCerrar }){
  const [q, setQ] = useState('');
  const [guardando, setGuardando] = useState(null);
  useEffect(() => {
    const k = e => { if(e.key === 'Escape') onCerrar(); };
    window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k);
  }, [onCerrar]);
  const resultados = useMemo(() => {
    const t = nrm(q);
    if(t.length < 2) return [];
    const solo = t.replace(/\D/g, '');
    return (procesos || []).filter(p => nrm([p.Radicado, p.Cliente, p.AbogadoEncargado, p.Entidad].join(' ')).includes(t) || (solo.length >= 4 && String(p.NoCompleto || '').replace(/\D/g, '').includes(solo))).slice(0, 8);
  }, [q, procesos]);
  async function elegir(p){
    setGuardando(p.id);
    try{ await onAsignar(p); }finally{ setGuardando(null); }
  }
  return (
    <div className="confirm-overlay" onClick={e => { if(e.target === e.currentTarget) onCerrar(); }}>
      <div className="rama-modal" role="dialog" aria-modal="true" aria-label="Asignar el correo a un proceso">
        <h4>Asignar el correo a un proceso</h4>
        <p className="rama-res-suave">{f.asunto}<br />Busque por número corto, número completo o cliente. Queda guardado para todo el equipo y el correo cuenta como de ese proceso.</p>
        <input type="text" autoFocus value={q} onChange={e => setQ(e.target.value)} placeholder="Número corto, número completo o cliente…" style={{ width: '100%' }} aria-label="Buscar proceso" />
        <div style={{ display: 'grid', gap: 6, marginTop: 10 }}>
          {q.trim().length >= 2 && resultados.length === 0 && <p className="rama-res-suave">No encontré procesos con eso.</p>}
          {resultados.map(p => (
            <button key={p.id} type="button" className="rama-btn" style={{ textAlign: 'left' }} disabled={guardando != null} onClick={() => elegir(p)}>
              <strong>{p.Radicado || p.NoCompleto}</strong>{p.Cliente ? ' · ' + p.Cliente : ''}{p.AbogadoEncargado ? ' · ' + p.AbogadoEncargado : ''}{guardando === p.id ? ' — guardando…' : ''}
            </button>
          ))}
        </div>
        <div className="confirm-actions"><button type="button" className="btn-secondary" onClick={onCerrar}>Cancelar</button></div>
      </div>
    </div>
  );
}

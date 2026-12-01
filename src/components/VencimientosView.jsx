import { useState, useMemo, useEffect } from 'react';
import { FormularioNuevo, TablaRegistros } from './AudienciasTerminosTab';
import { PendientesSection, PendienteForm } from './PendientesSection';
import CalendarioJudicialTab from './CalendarioJudicialTab';
import IconButton from './IconButton';
import { sumarDiasHabilesJudiciales, diasHabilesRestantes, colorCuentaRegresiva, etiquetaCuentaRegresiva } from '../lib/audienciasTerminos';
import { fmtDate, mensajeError, abogadosDisponibles, nombreAbogadoCanonico } from '../lib/graph';
import { useCumplidos, useCalendarioJudicial, claveVenc } from '../hooks/useVencimientosEstado';
import { construirMensajeWhatsAppAudienciasTerminos } from '../lib/whatsappAudienciasTerminos';
import { generarAudienciasTerminosExcel } from '../lib/informeAudienciasTerminosExcel';

// Módulo "Vencimientos" (2026-09-17, pedido explícito del usuario: "que tal si creamos un nuevo modulo llamado vencimientos en el cual esté audiencias termino pendientes") — junta las 3 listas de
// "lo que hay que hacer y para cuándo". Rediseño 2026-12-01 (revisión a fondo, todo aprobado por el usuario):
//   · Se puede marcar «Cumplido» una audiencia o un término (con fecha y quién; se guarda en SharePoint sin columnas nuevas) y lo cumplido sale de las alertas y de la campana, aparte de lo realmente vencido.
//   · «Todos» agrupa por urgencia (Atrasados sin cumplir, Hoy, Mañana, Esta semana, Próxima semana, Más adelante) con una franja de contadores, y permite actuar: cumplido, editar, crear pendiente y abrir el proceso.
//   · El responsable de un término sale del proceso; hay buscador y filtros «Mis vencimientos» y «Por abogado». Vuelven el Excel y el WhatsApp. Vista de tarjetas (celular) y de tabla.
//   · Una audiencia de hoy cuya hora ya pasó se muestra como realizada. Pestaña «Calendario judicial» con la vacancia judicial y la Semana Santa como días no hábiles.
const SUB_TABS = [
  {key:'todos', label:'Todos'},
  {key:'audiencias', label:'Audiencias'},
  {key:'terminos', label:'Términos'},
  {key:'pendientes', label:'Pendientes'},
  {key:'calendario', label:'Calendario judicial'},
];
const TIPOS = {
  audiencias: { label:'Audiencia', plural:'Audiencias', cls:'badge-tipo-audiencia' },
  terminos:   { label:'Término',   plural:'Términos',   cls:'badge-tipo-termino' },
  pendientes: { label:'Pendiente', plural:'Pendientes', cls:'badge-tipo-pendiente' },
};
// Grupos de la lista, en el orden en que se muestran
const GRUPOS = [
  { id:'atrasados',  nombre:'Atrasados sin cumplir', ayuda:'Ya pasó la fecha y nadie lo marcó como cumplido: ábralo, márquelo «Cumplido» si ya se hizo o atiéndalo.', color:'rojo' },
  { id:'hoy',        nombre:'Hoy', color:'rojo' },
  { id:'manana',     nombre:'Mañana', color:'naranja' },
  { id:'semana',     nombre:'Esta semana', color:'naranja' },
  { id:'proxSemana', nombre:'Próxima semana', color:'gris' },
  { id:'despues',    nombre:'Más adelante', color:'gris' },
  { id:'sinFecha',   nombre:'Sin fecha', ayuda:'Registros incompletos: les falta la fecha.', color:'gris' },
];

const soloFechaISO = v => String(v || '').slice(0, 10);
const pad = n => String(n).padStart(2, '0');
const aISO = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const sumarDiasISO = (iso, n) => { const [y, m, d] = iso.split('-').map(Number); return aISO(new Date(y, m - 1, d + n)); };
const clave = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
const mismaPersona = (a, b) => !!clave(a) && clave(nombreAbogadoCanonico(a)) === clave(nombreAbogadoCanonico(b));
function vistaGuardada(){ try{ const v = localStorage.getItem('lexara.vencimientos.vista'); if(v === 'tabla' || v === 'tarjetas') return v; }catch(e){ /* sin almacenamiento */ } return (typeof window !== 'undefined' && window.innerWidth < 700) ? 'tarjetas' : 'tabla'; }

// Cálculo de fechas de hoy: lunes a domingo de esta semana y de la siguiente
function referencias(){
  const ahora = new Date();
  const hoy = aISO(ahora);
  const dow = ahora.getDay();   // 0 domingo
  const domingo = sumarDiasISO(hoy, dow === 0 ? 0 : 7 - dow);
  return { hoy, manana: sumarDiasISO(hoy, 1), domingo, domingoSiguiente: sumarDiasISO(domingo, 7), hace30: sumarDiasISO(hoy, -30), hora: `${pad(ahora.getHours())}:${pad(ahora.getMinutes())}` };
}
function bucketDe(f, r){
  if(f.cumplido) return 'cumplidos';
  if(!f.fecha) return 'sinFecha';
  if(f.fecha < r.hoy) return f.fecha >= r.hace30 ? 'atrasados' : 'antiguos';
  if(f.fecha === r.hoy) return 'hoy';
  if(f.fecha === r.manana) return 'manana';
  if(f.fecha <= r.domingo) return 'semana';
  if(f.fecha <= r.domingoSiguiente) return 'proxSemana';
  return 'despues';
}

// ---------- ventanas ----------
function Modal({ titulo, onCerrar, children, ancho }){
  useEffect(() => {
    const k = e => { if(e.key === 'Escape') onCerrar(); };
    window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k);
  }, [onCerrar]);
  return (
    <div className="confirm-overlay" onClick={e => { if(e.target === e.currentTarget) onCerrar(); }}>
      <div className="rama-modal" role="dialog" aria-modal="true" aria-label={titulo} style={ancho ? { maxWidth: ancho, width: '96vw' } : undefined}>
        <h4>{titulo}</h4>
        {children}
      </div>
    </div>
  );
}
// Edición de una audiencia o un término sin salir de la lista
function EditarVencimiento({ f, colaboradores, onGuardar, onCerrar }){
  const esAud = f.tipo === 'audiencias';
  const r = f.raw;
  const [d, setD] = useState(() => esAud
    ? { Descripcion: r.Descripcion || '', FechaAudiencia: soloFechaISO(r.FechaAudiencia), HoraAudiencia: r.HoraAudiencia || '', Abogado: r.Abogado || '', Observacion: r.Observacion || '' }
    : { Descripcion: r.Descripcion || '', FechaNotificacion: soloFechaISO(r.FechaNotificacion), DiasHabiles: r.DiasHabiles || '', Observacion: r.Observacion || '' });
  const [guardando, setGuardando] = useState(false);
  const venc = !esAud ? sumarDiasHabilesJudiciales(d.FechaNotificacion, String(d.DiasHabiles).replace(',', '.')) : '';
  async function guardar(){
    setGuardando(true);
    try{ await onGuardar(esAud ? d : { ...d, VencimientoTermino: venc }); onCerrar(); }
    catch(err){ /* el aviso de error lo da quien guarda */ }
    finally{ setGuardando(false); }
  }
  const abogados = abogadosDisponibles(colaboradores);
  return (
    <Modal titulo={'Editar ' + (esAud ? 'audiencia' : 'término') + (f.proceso ? ' · ' + f.proceso.Radicado : '')} onCerrar={onCerrar}>
      <div style={{ display: 'grid', gap: 10 }}>
        <div className="field"><label>{esAud ? 'Tipo de audiencia' : 'Tipo de término'}</label><input type="text" value={d.Descripcion} onChange={e => setD({ ...d, Descripcion: e.target.value })} /></div>
        {esAud ? (
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
            <div className="field"><label>Fecha</label><input type="date" value={d.FechaAudiencia} onChange={e => setD({ ...d, FechaAudiencia: e.target.value })} /></div>
            <div className="field"><label>Hora</label><input type="time" value={d.HoraAudiencia} onChange={e => setD({ ...d, HoraAudiencia: e.target.value })} /></div>
            <div className="field" style={{ flex: '1 1 200px' }}><label>Abogado</label>
              <select value={d.Abogado} onChange={e => setD({ ...d, Abogado: e.target.value })}>
                <option value="">Selecciona…</option>
                {d.Abogado && !abogados.some(c => c.Nombre === d.Abogado) && <option value={d.Abogado}>{d.Abogado}</option>}
                {abogados.map(c => <option value={c.Nombre} key={c.id}>{c.Nombre}</option>)}
              </select>
            </div>
          </div>
        ) : (
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
            <div className="field"><label>Fecha de notificación</label><input type="date" value={d.FechaNotificacion} onChange={e => setD({ ...d, FechaNotificacion: e.target.value })} /></div>
            <div className="field"><label>Días hábiles</label><input type="text" inputMode="decimal" style={{ width: 90 }} value={d.DiasHabiles} onChange={e => setD({ ...d, DiasHabiles: e.target.value })} /></div>
            <div className="field"><label>Vencimiento (calculado)</label><input type="text" value={venc || '—'} readOnly disabled /></div>
          </div>
        )}
        <div className="field"><label>Observación</label><input type="text" value={d.Observacion} onChange={e => setD({ ...d, Observacion: e.target.value })} /></div>
      </div>
      <div className="confirm-actions"><button type="button" className="btn-secondary" onClick={onCerrar}>Cancelar</button><button type="button" className="btn-primary" onClick={guardar} disabled={guardando}>{guardando ? 'Guardando…' : 'Guardar'}</button></div>
    </Modal>
  );
}

// ---------- «Todos» ----------
function TodosVencimientos({ audiencias, terminos, pendientes, procesos, colaboradores, canWrite, miNombre, onIrATab, onAbrirProceso, onEditarAudiencia, onEditarTermino, onEditarPendiente, onCrearPendiente, notify }){
  const { cumplidos, marcar, marcarVarios, version } = useCumplidos();
  const { version: calVer } = useCalendarioJudicial();
  const [tick, setTick] = useState(0);
  const [filtroTipo, setFiltroTipo] = useState('todos');
  const [filtroBucket, setFiltroBucket] = useState(null);
  const [busqueda, setBusqueda] = useState('');
  const [soloMios, setSoloMios] = useState(false);
  const [abogado, setAbogado] = useState('');
  const [vista, setVista] = useState(vistaGuardada);
  const [editando, setEditando] = useState(null);
  const [creandoPendiente, setCreandoPendiente] = useState(null);
  const [trabajando, setTrabajando] = useState(null);
  useEffect(() => { const t = setInterval(() => setTick(x => x + 1), 60000); return () => clearInterval(t); }, []);   // cada minuto: una audiencia de hoy puede pasar de hora
  const cambiarVista = v => { setVista(v); try{ localStorage.setItem('lexara.vencimientos.vista', v); }catch(e){ /* sin almacenamiento */ } };

  const ref = useMemo(() => referencias(), [tick, version]);   // eslint-disable-line react-hooks/exhaustive-deps
  const filas = useMemo(() => {
    const procesoPorId = new Map((procesos || []).map(p => [String(p.id), p]));
    const lista = [];
    (audiencias || []).forEach(a => {
      const p = procesoPorId.get(String(a.Proceso)) || null;
      lista.push({ clave: 'a' + a.id, id: a.id, tipo: 'audiencias', fecha: soloFechaISO(a.FechaAudiencia), hora: a.HoraAudiencia || '', texto: a.Descripcion || '', responsable: a.Abogado || '', proceso: p, observacion: a.Observacion || '', raw: a, cumplido: cumplidos[claveVenc('audiencias', a.id)] || null });
    });
    (terminos || []).forEach(t => {
      const p = procesoPorId.get(String(t.Proceso)) || null;
      const fecha = soloFechaISO(t.VencimientoTermino) || sumarDiasHabilesJudiciales(soloFechaISO(t.FechaNotificacion), t.DiasHabiles) || '';
      // El término no tiene abogado propio: el responsable es el apoderado del proceso (igual que en la campana)
      lista.push({ clave: 't' + t.id, id: t.id, tipo: 'terminos', fecha, hora: '', texto: t.Descripcion || '', responsable: (p && p.Apoderado) || '', proceso: p, observacion: t.Observacion || '', raw: t, cumplido: cumplidos[claveVenc('terminos', t.id)] || null });
    });
    (pendientes || []).forEach(pe => {
      const p = procesoPorId.get(String(pe.ProcesoMD ?? pe.Proceso)) || null;
      lista.push({ clave: 'p' + pe.id, id: pe.id, tipo: 'pendientes', fecha: soloFechaISO(pe.FechaPendiente), hora: '', texto: pe.Pendiente || '', responsable: pe.PendientePara || '', proceso: p, observacion: pe.Observacion || '', raw: pe, cumplido: pe.Estado === 'Terminado' ? { estado: 'cumplido', por: '', fecha: '' } : null });
    });
    return lista.map(f => {
      const bucket = bucketDe(f, ref);
      // Una audiencia de hoy cuya hora ya pasó se muestra como realizada
      const realizada = f.tipo === 'audiencias' && bucket === 'hoy' && !!f.hora && f.hora < ref.hora;
      return { ...f, bucket, realizada };
    });
  }, [audiencias, terminos, pendientes, procesos, cumplidos, ref, calVer]);   // eslint-disable-line react-hooks/exhaustive-deps

  const abogados = useMemo(() => [...new Set(filas.map(f => f.responsable).filter(Boolean).map(nombreAbogadoCanonico))].sort((a, b) => a.localeCompare(b, 'es')), [filas]);
  const t = clave(busqueda);
  const base = filas.filter(f => {
    if(filtroTipo !== 'todos' && f.tipo !== filtroTipo) return false;
    if(soloMios && !mismaPersona(f.responsable, miNombre)) return false;
    if(abogado && !mismaPersona(f.responsable, abogado)) return false;
    if(t && !clave([f.texto, f.responsable, f.observacion, f.proceso && f.proceso.Radicado, f.proceso && f.proceso.Cliente, TIPOS[f.tipo].label].join(' ')).includes(t)) return false;
    return true;
  });
  const orden = (a, b) => (a.fecha || '9999').localeCompare(b.fecha || '9999') || (a.hora || '').localeCompare(b.hora || '');
  const porBucket = id => base.filter(f => f.bucket === id).sort(orden);
  const conteo = id => (id === 'hoy' ? base.filter(f => f.bucket === 'hoy' && !f.realizada).length : base.filter(f => f.bucket === id).length);
  const nAntiguos = base.filter(f => f.bucket === 'antiguos').length;
  const nTipo = tipo => filas.filter(f => f.tipo === tipo && !['cumplidos', 'antiguos'].includes(f.bucket)).length;

  async function cumplido(f, estado){
    setTrabajando(f.clave);
    try{
      if(f.tipo === 'pendientes') await onEditarPendiente?.(f.id, { Estado: estado ? 'Terminado' : 'Vigente' });
      else await marcar(f.tipo, f.id, estado ? 'cumplido' : null, miNombre);
      if(f.tipo !== 'pendientes') notify?.(estado ? 'Marcado como cumplido para todo el equipo.' : 'Reabierto: vuelve a contar como pendiente.', 'success');
    }catch(err){ notify?.('No se pudo guardar para el equipo: ' + mensajeError(err), 'info'); }
    finally{ setTrabajando(null); }
  }
  async function archivarAntiguos(){
    const lista = filas.filter(f => f.bucket === 'antiguos' && f.tipo !== 'pendientes');
    if(!lista.length) return;
    if(!window.confirm('Se archivarán ' + lista.length + ' audiencias y términos vencidos hace más de 30 días que nadie marcó como cumplidos. Dejan de contar como atrasados (no se borra nada). ¿Continuar?')) return;
    setTrabajando('antiguos');
    try{ await marcarVarios(lista.map(f => ({ tipo: f.tipo, id: f.id })), 'archivado', miNombre); notify?.(lista.length + ' registros archivados.', 'success'); }
    catch(err){ notify?.('No se pudo guardar para el equipo: ' + mensajeError(err), 'info'); }
    finally{ setTrabajando(null); }
  }
  async function guardarEdicion(f, datos){
    try{
      if(f.tipo === 'audiencias') await onEditarAudiencia?.(f.id, datos); else await onEditarTermino?.(f.id, datos);
    }catch(err){ notify?.(mensajeError(err), 'error'); throw err; }
  }

  function cuenta(f){
    if(f.cumplido) return { texto: f.cumplido.estado === 'archivado' ? 'Archivado' : 'Cumplido', color: 'verde' };
    if(f.realizada) return { texto: 'Ya pasó la hora', color: 'gris' };
    if(!f.fecha) return { texto: '—', color: 'gris' };
    const restantes = f.fecha < ref.hoy ? -1 : diasHabilesRestantes(f.fecha);
    return { texto: f.fecha < ref.hoy ? 'Sin cumplir' : etiquetaCuentaRegresiva(restantes), color: f.fecha < ref.hoy ? 'rojo' : colorCuentaRegresiva(restantes) };
  }
  const radicado = f => (f.proceso
    ? <>{onAbrirProceso ? <button type="button" className="celda-enlace" onClick={() => onAbrirProceso(f.proceso.id)} title="Abrir este proceso"><strong>{f.proceso.Radicado}</strong></button> : f.proceso.Radicado}{f.proceso.Cliente ? <div className="save-hint">{f.proceso.Cliente}</div> : null}</>
    : '—');
  const detalle = f => (
    <div className="detalle-con-aviso">
      {f.observacion ? (
        <svg className="icono-aviso-obs" viewBox="0 0 24 24" width="22" height="22" role="img" aria-label="Tiene observación" focusable="false"><title>Tiene observación</title><path d="M12 2.8 22 20.5H2L12 2.8Z" fill="#fbbc33" stroke="#b07a00" strokeWidth="1.5" strokeLinejoin="round"/><path d="M12 9.2v5.4" stroke="#3a2a00" strokeWidth="2.2" strokeLinecap="round"/><circle cx="12" cy="17.4" r="1.25" fill="#3a2a00"/></svg>
      ) : null}
      <div>{f.texto || '—'}{f.observacion ? <div className="save-hint">{f.observacion}</div> : null}</div>
    </div>
  );
  const acciones = f => (
    <div className="venc-acciones">
      {canWrite && (f.cumplido
        ? <button type="button" className="rama-btn" onClick={() => cumplido(f, false)} disabled={trabajando === f.clave} title="Vuelve a contarlo como pendiente">Reabrir</button>
        : <button type="button" className="rama-btn rama-btn--crear" onClick={() => cumplido(f, true)} disabled={trabajando === f.clave} title={f.tipo === 'pendientes' ? 'Pasa el pendiente a Terminado' : 'Ya se cumplió: sale de las alertas y de la campana para todo el equipo'}>{f.tipo === 'pendientes' ? 'Hecho' : 'Cumplido'}</button>)}
      {canWrite && <button type="button" className="rama-btn" onClick={() => setEditando(f)} title="Editar sin salir de esta lista">Editar</button>}
      {canWrite && onCrearPendiente && f.tipo !== 'pendientes' && <button type="button" className="rama-btn" onClick={() => setCreandoPendiente(f)} title="Crea un pendiente ligado a este proceso (por ejemplo, preparar la audiencia)">+ Pendiente</button>}
    </div>
  );
  const tipoBadge = f => <button type="button" className={'badge ' + TIPOS[f.tipo].cls} style={{ border: 'none', cursor: 'pointer' }} title={'Ir a la pestaña ' + TIPOS[f.tipo].plural} onClick={() => onIrATab(f.tipo)}>{TIPOS[f.tipo].label}</button>;
  const fechaCelda = f => <>{f.fecha ? fmtDate(f.fecha) : '—'}{f.hora ? <div className="save-hint">{f.hora}</div> : null}</>;

  function renderGrupo(items){
    if(vista === 'tarjetas'){
      return (
        <div className="correo-tarjetas">
          {items.map(f => { const c = cuenta(f); return (
            <article key={f.clave} className={'correo-tarjeta' + (f.cumplido || f.realizada ? ' rama-atendido' : '')}>
              <div className="correo-tarjeta-cab">{tipoBadge(f)}<span className="rama-fecha">{fechaCelda(f)}</span><span className={'badge badge-' + c.color} style={{ marginLeft: 'auto' }}>{c.texto}</span></div>
              <div className="correo-tarjeta-proceso">{radicado(f)}</div>
              <div className="correo-tarjeta-detectado">{detalle(f)}</div>
              <p className="rama-res-suave" style={{ margin: 0 }}>{f.responsable ? 'Responsable: ' + f.responsable : 'Sin responsable'}{f.cumplido && f.cumplido.por ? ' · cumplido por ' + f.cumplido.por + (f.cumplido.fecha ? ' el ' + soloFechaISO(f.cumplido.fecha).split('-').reverse().join('-') : '') : ''}</p>
              {acciones(f)}
            </article>); })}
        </div>
      );
    }
    return (
      <div className="table-wrap">
        <table className="table-compact venc-tabla">
          <thead><tr><th>Tipo</th><th>Fecha</th><th>Estado</th><th>Proceso</th><th>Detalle</th><th>Responsable</th><th></th></tr></thead>
          <tbody>
            {items.map(f => { const c = cuenta(f); return (
              <tr key={f.clave} className={f.cumplido || f.realizada ? 'rama-atendido' : ''}>
                <td data-label="Tipo">{tipoBadge(f)}</td>
                <td data-label="Fecha" style={{ whiteSpace: 'nowrap' }}>{fechaCelda(f)}</td>
                <td data-label="Estado"><span className={'badge badge-' + c.color} title={f.cumplido && f.cumplido.por ? 'Marcado por ' + f.cumplido.por : undefined}>{c.texto}</span></td>
                <td data-label="Proceso">{radicado(f)}</td>
                <td data-label="Detalle">{detalle(f)}</td>
                <td data-label="Responsable">{f.responsable || '—'}</td>
                <td data-label="">{acciones(f)}</td>
              </tr>); })}
          </tbody>
        </table>
      </div>
    );
  }

  const gruposVisibles = GRUPOS.filter(g => (filtroBucket ? filtroBucket === g.id : true) && porBucket(g.id).length > 0);
  const cumplidosLista = porBucket('cumplidos').sort((a, b) => (b.cumplido.fecha || '').localeCompare(a.cumplido.fecha || ''));
  const FRANJA = [['atrasados', 'Atrasados sin cumplir', 'rojo'], ['hoy', 'Hoy', 'rojo'], ['manana', 'Mañana', 'naranja'], ['semana', 'Esta semana', 'naranja'], ['proxSemana', 'Próxima semana', 'gris'], ['cumplidos', 'Cumplidos', 'verde']];
  const hayFiltros = filtroTipo !== 'todos' || soloMios || abogado || busqueda || filtroBucket;

  return (
    <div style={{ marginTop: 20 }}>
      <div className="correo-franja" role="group" aria-label="Resumen de vencimientos">
        {FRANJA.map(([id, nombre, color]) => (
          <button key={id} type="button" className={'correo-franja-item correo-franja-item--' + color + (filtroBucket === id ? ' activo' : '') + (conteo(id) ? '' : ' vacio')} aria-pressed={filtroBucket === id} onClick={() => setFiltroBucket(filtroBucket === id ? null : id)} title={'Ver solo: ' + nombre}>
            <strong>{conteo(id)}</strong><span>{nombre}</span>
          </button>
        ))}
      </div>
      <div className="venc-filtros">
        <div className="rama-chips" role="group" aria-label="Tipo">
          <button type="button" className={'rama-chip' + (filtroTipo === 'todos' ? ' activo' : '')} onClick={() => setFiltroTipo('todos')}>Todos</button>
          {Object.entries(TIPOS).map(([k, x]) => <button key={k} type="button" className={'rama-chip' + (filtroTipo === k ? ' activo' : '')} onClick={() => setFiltroTipo(k)}>{x.plural} <span>{nTipo(k)}</span></button>)}
        </div>
        <input type="search" className="venc-buscar" value={busqueda} onChange={e => setBusqueda(e.target.value)} placeholder="Buscar por proceso, cliente, tipo o abogado…" aria-label="Buscar" />
        {miNombre && <label className="venc-check"><input type="checkbox" checked={soloMios} onChange={e => setSoloMios(e.target.checked)} /> Mis vencimientos</label>}
        <select value={abogado} onChange={e => setAbogado(e.target.value)} aria-label="Por abogado"><option value="">Todos los abogados</option>{abogados.map(a => <option key={a} value={a}>{a}</option>)}</select>
        {hayFiltros && <button type="button" className="clear-filters-link" onClick={() => { setFiltroTipo('todos'); setSoloMios(false); setAbogado(''); setBusqueda(''); setFiltroBucket(null); }}>Limpiar filtros</button>}
        <span className="correo-vista" role="group" aria-label="Forma de ver">
          <button type="button" className={'rama-chip' + (vista === 'tarjetas' ? ' activo' : '')} aria-pressed={vista === 'tarjetas'} onClick={() => cambiarVista('tarjetas')}>Tarjetas</button>
          <button type="button" className={'rama-chip' + (vista === 'tabla' ? ' activo' : '')} aria-pressed={vista === 'tabla'} onClick={() => cambiarVista('tabla')}>Tabla</button>
        </span>
      </div>

      {filtroBucket !== 'cumplidos' && (gruposVisibles.length === 0
        ? <div className="empty-state empty-state-compact">{filas.length === 0 ? 'Todavía no hay registros.' : 'No hay nada pendiente con estos filtros.'}</div>
        : gruposVisibles.map(g => (
          <section key={g.id} className="venc-grupo">
            <h4 className={'venc-grupo-titulo venc-grupo-titulo--' + g.color}>{g.nombre} <span className="rama-res-suave">({porBucket(g.id).length})</span></h4>
            {g.ayuda && <p className="rama-res-suave" style={{ margin: '0 0 8px' }}>{g.ayuda}</p>}
            {renderGrupo(porBucket(g.id))}
          </section>
        )))}

      {(filtroBucket == null || filtroBucket === 'cumplidos') && cumplidosLista.length > 0 && (
        <details className="venc-grupo" open={filtroBucket === 'cumplidos'}>
          <summary className="venc-grupo-titulo venc-grupo-titulo--verde">Cumplidos ({cumplidosLista.length})</summary>
          {renderGrupo(cumplidosLista.slice(0, 200))}
        </details>
      )}
      {filtroBucket == null && nAntiguos > 0 && (
        <details className="venc-grupo">
          <summary className="venc-grupo-titulo venc-grupo-titulo--gris">Vencidos hace más de 30 días sin marcar ({nAntiguos})</summary>
          <p className="rama-res-suave" style={{ margin: '4px 0 8px' }}>Son registros viejos que nadie marcó como cumplidos. No cuentan como atrasados.{canWrite && ' Si ya no importan, puede archivarlos (no se borra nada).'}</p>
          {canWrite && <button type="button" className="rama-btn" onClick={archivarAntiguos} disabled={trabajando === 'antiguos'}>{trabajando === 'antiguos' ? 'Archivando…' : 'Archivar los de audiencias y términos'}</button>}
          {renderGrupo(porBucket('antiguos').sort((a, b) => b.fecha.localeCompare(a.fecha)).slice(0, 100))}
        </details>
      )}

      {editando && (editando.tipo === 'pendientes'
        ? <Modal titulo="Editar pendiente" onCerrar={() => setEditando(null)} ancho={900}><PendienteForm inicial={editando.raw} colaboradores={colaboradores} procesos={procesos} onGuardar={async d => { try{ await onEditarPendiente?.(editando.id, d); setEditando(null); }catch(err){ notify?.(mensajeError(err), 'error'); } }} onCancelar={() => setEditando(null)} /></Modal>
        : <EditarVencimiento f={editando} colaboradores={colaboradores} onGuardar={d => guardarEdicion(editando, d)} onCerrar={() => setEditando(null)} />)}
      {creandoPendiente && (
        <Modal titulo={'Nuevo pendiente · ' + (creandoPendiente.proceso ? creandoPendiente.proceso.Radicado : TIPOS[creandoPendiente.tipo].label)} onCerrar={() => setCreandoPendiente(null)} ancho={900}>
          <PendienteForm
            inicial={{ Pendiente: (creandoPendiente.tipo === 'audiencias' ? 'Preparar la audiencia: ' : 'Atender el término: ') + (creandoPendiente.texto || ''), PendientePara: creandoPendiente.responsable || '', ProcesoMD: creandoPendiente.proceso ? creandoPendiente.proceso.id : null, FechaPendiente: creandoPendiente.fecha ? sumarDiasISO(creandoPendiente.fecha, -1) : '', Estado: 'Vigente' }}
            colaboradores={colaboradores} procesos={procesos} onCancelar={() => setCreandoPendiente(null)}
            onGuardar={async d => { try{ await onCrearPendiente?.(d); setCreandoPendiente(null); }catch(err){ notify?.(mensajeError(err), 'error'); } }}
          />
        </Modal>
      )}
    </div>
  );
}

export default function VencimientosView({
  procesos, tiposAccion, colaboradores,
  audiencias, terminos, pendientes, notify,
  onCrearAudiencia, onEditarAudiencia, onEliminarAudiencia,
  onCrearTermino, onEditarTermino, onEliminarTermino,
  onCrearPendiente, onEditarPendiente, onEliminarPendiente,
  onCreateTipoTermino,
  canWrite = true,
  miNombre = '', onAbrirProceso,
}){
  const [subTab, setSubTab] = useState('todos');
  const { cumplidos } = useCumplidos();
  const [generandoExcel, setGenerandoExcel] = useState(false);
  // WhatsApp con lo que vence en los próximos 5 días hábiles: sin lo que ya se cumplió
  const vivas = useMemo(() => ({
    audiencias: (audiencias || []).filter(a => !cumplidos[claveVenc('audiencias', a.id)]),
    terminos: (terminos || []).filter(t => !cumplidos[claveVenc('terminos', t.id)]),
  }), [audiencias, terminos, cumplidos]);
  function compartirWhatsApp(){
    const mensaje = construirMensajeWhatsAppAudienciasTerminos(vivas.audiencias, vivas.terminos, procesos);
    window.open(`https://wa.me/?text=${encodeURIComponent(mensaje)}`, '_blank');
  }
  async function descargarExcel(){
    setGenerandoExcel(true);
    try{ await generarAudienciasTerminosExcel(audiencias, terminos, procesos); }
    catch(err){ console.error(err); notify?.('No se pudo generar el Excel: ' + mensajeError(err), 'error'); }
    finally{ setGenerandoExcel(false); }
  }
  return (
    <div className="view">
      <div className="view-header" style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
        <div>
          <h1>Vencimientos</h1>
          <p>Audiencias, términos y pendientes del equipo, todo en un solo lugar.</p>
        </div>
        <div style={{ display: 'flex', gap: 6 }}>
          <IconButton icon="excel" variant="excel" label="Descargar Excel agrupado por Número Corto" spinning={generandoExcel} onClick={descargarExcel} />
          <IconButton icon="whatsapp" variant="whatsapp" label="Compartir por WhatsApp (próximos 5 días hábiles)" onClick={compartirWhatsApp} />
        </div>
      </div>
      <div className="subnav-panel">
        <div className="subtabs">
          {SUB_TABS.map(t => (
            <button key={t.key} type="button" className={"subtab" + (subTab===t.key ? " active" : "")} onClick={() => setSubTab(t.key)}>{t.label}</button>
          ))}
        </div>
      </div>
      {subTab==='todos' && (
        <TodosVencimientos audiencias={audiencias} terminos={terminos} pendientes={pendientes} procesos={procesos} colaboradores={colaboradores} canWrite={canWrite} miNombre={miNombre}
          onIrATab={setSubTab} onAbrirProceso={onAbrirProceso} onEditarAudiencia={onEditarAudiencia} onEditarTermino={onEditarTermino} onEditarPendiente={onEditarPendiente} onCrearPendiente={onCrearPendiente} notify={notify} />
      )}
      {subTab==='audiencias' && (
        <div style={{marginTop:20}}>
          {canWrite && <FormularioNuevo tipo="audiencias" procesos={procesos} tiposAccion={tiposAccion} colaboradores={colaboradores} notify={notify} onCrear={onCrearAudiencia} existentes={audiencias} />}
          <TablaRegistros tipo="audiencias" registros={audiencias} procesos={procesos} colaboradores={colaboradores} notify={notify} onEditar={canWrite ? onEditarAudiencia : undefined} onEliminar={onEliminarAudiencia} miNombre={miNombre} />
        </div>
      )}
      {subTab==='terminos' && (
        <div style={{marginTop:20}}>
          {canWrite && <FormularioNuevo tipo="terminos" procesos={procesos} tiposAccion={tiposAccion} colaboradores={colaboradores} notify={notify} onCrear={onCrearTermino} onCreateTipoTermino={onCreateTipoTermino} existentes={terminos} />}
          <TablaRegistros tipo="terminos" registros={terminos} procesos={procesos} colaboradores={colaboradores} notify={notify} onEditar={canWrite ? onEditarTermino : undefined} onEliminar={onEliminarTermino} miNombre={miNombre} />
        </div>
      )}
      {subTab==='pendientes' && (
        <div style={{marginTop:20}}>
          <PendientesSection pendientes={pendientes} colaboradores={colaboradores} procesos={procesos} onCrear={onCrearPendiente} onEditar={onEditarPendiente} onEliminar={onEliminarPendiente} canWrite={canWrite} />
        </div>
      )}
      {subTab==='calendario' && <CalendarioJudicialTab terminos={terminos} procesos={procesos} onEditarTermino={onEditarTermino} canWrite={canWrite} miNombre={miNombre} notify={notify} />}
    </div>
  );
}

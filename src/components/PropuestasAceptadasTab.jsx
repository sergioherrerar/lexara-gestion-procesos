import { useEffect, useMemo, useRef, useState } from 'react';
import { etiquetaPropuesta, actualizarPropuesta, mensajeError } from '../lib/graph';
import { procesoDesdePropuesta } from './PropuestaServiciosTab';
import { usePropuestas } from '../hooks/usePropuestas';
import { clasificarPropuestas, buscarClienteDePropuesta } from '../lib/propuestasAceptadas';

// «Propuestas aceptadas» (Informes, 2026-11-27, pedido del usuario: «la que crea el nuevo proceso debería ir también desde Informes, porque Daniel no tiene acceso a Administración»). Muestra las propuestas de
// servicios que el cliente aceptó (las confirma Gerencia en Administración → Propuesta de servicios) y todavía no tienen proceso. «Crear proceso» abre el formulario de proceso nuevo ya lleno con los datos de la
// propuesta; no guarda nada hasta Guardar, y al guardar se crea la carpeta del proceso y la propuesta se copia a su «0. Contrato».
// Mejoras 2026-12-01: reconoce si el proceso ya existe (no deja crear otro por error), la lista se actualiza sola al guardar el proceso, muestra las que están «por confirmar» (el cliente parece haber aceptado),
// honorarios, días de espera y las ya convertidas; aviso en la campana y número en la pestaña; vista de tarjetas y de tabla.
const dma = f => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(f || ''); return m ? m[3] + '-' + m[2] + '-' + m[1] : ''; };
const hoyMenos = n => { const d = new Date(); d.setDate(d.getDate() - n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const nrm = s => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
const sal = n => (Math.round(n * 10) / 10).toLocaleString('es-CO', { maximumFractionDigits: 1 });
function vistaGuardada(){ try{ return localStorage.getItem('lexara.propuestas.vista') === 'tabla' ? 'tabla' : 'tarjetas'; }catch(e){ return 'tarjetas'; } }

// Ejemplo para el modo demo (no hay SharePoint): cuatro propuestas inventadas, una de cada situación.
function ejemploDemo(){
  return [
    { numero: 'PS-2026-101', etiqueta: 'PS-2026-101', estado: 'aceptada', aceptadaEl: hoyMenos(9), cliente: 'Aliansalud EPS S.A.', entidad: 'Aliansalud', tipoProceso: 'Nulidad y restablecimiento del derecho', numeroProceso: '05001233300020260015000', demandante: 'Aliansalud EPS', demandado: 'Superintendencia de Salud', honorarios: [{ etapa: 'Admisión de la demanda', salarios: '3' }, { etapa: 'Sentencia de primera instancia', salarios: '5' }, { etapa: 'Sentencia de segunda instancia', salarios: '2,5' }], pdf: 'Propuesta.pdf', pdfItemId: 'demo', pdfWebUrl: '' },
    { numero: 'PS-2026-102', etiqueta: 'PS-2026-102', estado: 'aceptada', aceptadaEl: hoyMenos(2), cliente: 'EPS Ejemplo Laboral', entidad: 'EPS Ejemplo', tipoProceso: 'Ordinario laboral', numeroProceso: '11001310500820240010000', demandante: 'Persona Ejemplo', demandado: 'EPS Ejemplo Laboral S.A.', honorarios: [{ etapa: 'Contestación de la demanda', salarios: '4' }] },
    { numero: 'PS-2026-103', etiqueta: 'PS-2026-103', estado: 'respondida', respuesta: { tipo: 'aceptacion', fecha: new Date(Date.now() - 86400000).toISOString(), de: 'Cliente Ejemplo', asunto: 'Aprobación de Propuesta de honorarios', enlace: '' }, cliente: 'Cliente Sin Registrar S.A.S.', tipoProceso: 'Ejecutivo', demandante: 'Cliente Sin Registrar', honorarios: [{ etapa: 'Mandamiento de pago', salarios: '6' }] },
    { numero: 'PS-2026-099', etiqueta: 'PS-2026-099', estado: 'proceso-creado', procesoRadicado: '2025-00099', procesoCreado: hoyMenos(20), cliente: 'EPS Ejemplo de Salud S.A.', entidad: 'EPS Ejemplo', honorarios: [{ etapa: 'Admisión de la demanda', salarios: '3' }] },
  ];
}

export default function PropuestasAceptadasTab({ config, liveMode, notify, canWrite, clientes, onCrearProceso, procesos, onAbrirProceso }){
  const { lista: listaReal, recargar } = usePropuestas({ activo: liveMode, config, liveMode });
  const [cargando, setCargando] = useState(false);
  const [error, setError] = useState('');
  const [busqueda, setBusqueda] = useState('');
  const [vista, setVista] = useState(vistaGuardada);
  const [verConvertidas, setVerConvertidas] = useState(false);
  const [enCurso, setEnCurso] = useState(() => new Set());   // propuestas cuyo formulario de proceso ya se abrió en esta sesión
  const [marcando, setMarcando] = useState(null);
  const [demoCerradas, setDemoCerradas] = useState({});
  const lista = liveMode ? listaReal : ejemploDemo().map(p => (demoCerradas[p.numero] ? { ...p, estado: 'proceso-creado', procesoRadicado: p.numeroProceso || '' } : p));

  async function cargar(){
    if(!liveMode) return;
    setCargando(true); setError('');
    try{ await recargar(); }
    catch(err){ console.error(err); setError(mensajeError(err)); }
    finally{ setCargando(false); }
  }
  // Al guardar un proceso (la lista de procesos cambia) se vuelve a leer la lista: la propuesta pasa sola a «ya convertida».
  const nProcesos = (procesos || []).length;
  const primera = useRef(true);
  useEffect(() => {
    if(primera.current){ primera.current = false; return undefined; }
    if(!liveMode) return undefined;
    const t = setTimeout(() => { recargar().catch(() => {}); }, 3500);
    return () => clearTimeout(t);
  }, [nProcesos]);   // eslint-disable-line react-hooks/exhaustive-deps
  function cambiarVista(v){ setVista(v); try{ localStorage.setItem('lexara.propuestas.vista', v); }catch(e){ /* sin almacenamiento */ } }

  const clasif = useMemo(() => clasificarPropuestas(lista, procesos), [lista, procesos]);
  const filtra = it => { const t = nrm(busqueda).trim(); if(!t) return true; const p = it.p; return nrm([p.numero, p.etiqueta, p.cliente, p.entidad, p.numeroProceso, p.tipoProceso, p.demandante, p.demandado, p.procesoRadicado].join(' ')).includes(t); };
  const porCrear = clasif.porCrear.filter(filtra), yaExiste = clasif.yaExiste.filter(filtra), porConfirmar = clasif.porConfirmar.filter(filtra), convertidas = clasif.convertidas.filter(filtra);
  const hayAlgo = clasif.porCrear.length + clasif.yaExiste.length + clasif.porConfirmar.length > 0;

  function crearProceso(p){
    if(!liveMode){ notify?.('En el modo demo no se crea el proceso; con sesión real se abre el formulario ya lleno con los datos de la propuesta.', 'info'); return; }
    if(!p.pdfItemId) notify?.('Esta propuesta no tiene el PDF guardado: se crea el proceso pero no se copiará nada a «0. Contrato».', 'info');
    setEnCurso(prev => new Set(prev).add(p.numero));
    onCrearProceso?.(procesoDesdePropuesta(p, clientes), p.pdfItemId ? { numero: p.numero, etiqueta: p.etiqueta || etiquetaPropuesta(p.fecha), pdf: p.pdf, pdfItemId: p.pdfItemId, pdfDriveId: p.pdfDriveId, honorarios: p.honorarios } : { numero: p.numero, etiqueta: p.etiqueta || etiquetaPropuesta(p.fecha), honorarios: p.honorarios });
    notify?.('Se abrió el formulario del proceso nuevo con los datos de la propuesta ' + p.numero + '. Revíselo y presione Guardar: ahí se crea el proceso, su carpeta, su forma de pago con los honorarios de la propuesta y se copia la propuesta a «0. Contrato».', 'info');
  }
  async function marcarCreada(it){
    const p = it.p, ex = it.existente;
    if(!liveMode){ setDemoCerradas(prev => ({ ...prev, [p.numero]: true })); return; }
    setMarcando(p.numero);
    try{
      await actualizarPropuesta(config, p.numero, { estado: 'proceso-creado', procesoRadicado: ex ? ex.Radicado || '' : '', procesoCreado: hoyMenos(0) });
      notify?.('Propuesta ' + p.numero + ' marcada como «proceso creado».', 'success');
      await recargar();
    }catch(err){ notify?.('No se pudo marcar la propuesta: ' + mensajeError(err), 'error'); }
    finally{ setMarcando(null); }
  }
  const procesoDeConvertida = p => (procesos || []).find(x => x.Radicado && x.Radicado === p.procesoRadicado && (!p.cliente || x.Cliente === p.cliente)) || (procesos || []).find(x => x.Radicado && x.Radicado === p.procesoRadicado) || null;

  // ---- piezas que se repiten en tarjetas y tabla
  const avisosCliente = p => {
    const cli = buscarClienteDePropuesta(p, clientes);
    if(!cli) return <span className="badge badge-naranja" title="No encontré este cliente en la lista de Clientes: en el formulario del proceso elija la Entidad a mano.">Cliente no encontrado: elija la Entidad en el formulario</span>;
    if(!cli.Entidad) return <span className="badge badge-naranja" title="El cliente existe pero no tiene Entidad: complétela en el formulario del proceso (define la carpeta).">El cliente no tiene Entidad</span>;
    return null;
  };
  const clienteDe = p => <><strong>{p.entidad || p.cliente || '—'}</strong>{p.entidad && p.cliente && p.entidad !== p.cliente ? <><br /><span className="rama-res-suave">{p.cliente}</span></> : null}</>;
  const procesoDe = p => <>{[p.tipoProceso, p.numeroProceso].filter(Boolean).join(' · ') || '—'}{p.demandante || p.demandado ? <><br /><span className="rama-res-suave">{[p.demandante, p.demandado].filter(Boolean).join(' vs. ')}</span></> : null}</>;
  const honorariosDe = it => (it.honorarios.etapas
    ? <><strong>{sal(it.honorarios.salarios)} salarios</strong><br /><span className="rama-res-suave">{it.honorarios.etapas} {it.honorarios.etapas === 1 ? 'etapa' : 'etapas'}</span></>
    : <span className="rama-res-suave">—</span>);
  const esperaDe = it => (it.dias == null ? '—' : <span className={'badge badge-' + (it.dias > 14 ? 'rojo' : it.dias > 7 ? 'naranja' : 'gris')}>{it.dias} {it.dias === 1 ? 'día' : 'días'}</span>);
  const accionesDe = (it, grupo) => {
    const p = it.p;
    return (
      <>
        {p.pdfWebUrl && <a className="btn-secondary rama-btn" href={p.pdfWebUrl} target="_blank" rel="noopener noreferrer">Ver PDF</a>}
        {grupo === 'porCrear' && canWrite && (enCurso.has(p.numero)
          ? <button type="button" className="rama-btn" onClick={() => crearProceso(p)} title="Ya se abrió el formulario en esta sesión. Si lo guardó, la propuesta pasa sola a «ya convertida»; si lo cerró sin guardar, vuelva a abrirlo aquí.">Volver a abrir el formulario</button>
          : <button type="button" className="rama-btn rama-btn--crear" onClick={() => crearProceso(p)} title="Abre el formulario de proceso nuevo con los datos de la propuesta; no guarda nada hasta Guardar">Crear proceso</button>)}
        {grupo === 'yaExiste' && <button type="button" className="rama-btn" onClick={() => onAbrirProceso?.(it.existente.id)} title="Abre el proceso que ya está en el portal con este número">Abrir proceso</button>}
        {grupo === 'yaExiste' && canWrite && <button type="button" className="rama-btn rama-btn--crear" onClick={() => marcarCreada(it)} disabled={marcando === p.numero} title="Cierra esta propuesta como «proceso creado» sin crear otro proceso">{marcando === p.numero ? 'Guardando…' : 'Marcar como ya creada'}</button>}
        {grupo === 'porConfirmar' && p.respuesta && p.respuesta.enlace && <a className="btn-secondary rama-btn" href={p.respuesta.enlace} target="_blank" rel="noopener noreferrer">Ver la respuesta</a>}
        {grupo === 'convertida' && (() => { const x = procesoDeConvertida(p); return x ? <button type="button" className="rama-btn" onClick={() => onAbrirProceso?.(x.id)} title="Abre el proceso creado desde esta propuesta">Abrir proceso</button> : null; })()}
      </>
    );
  };
  const notaDe = (it, grupo) => {
    const p = it.p;
    if(grupo === 'porCrear') return avisosCliente(p);
    if(grupo === 'yaExiste') return <span className="badge badge-naranja">Ya hay un proceso con este número: {it.existente.Radicado || it.existente.NoCompleto}</span>;
    if(grupo === 'porConfirmar') return <span className="rama-res-suave"><strong>Parece una ACEPTACIÓN</strong> ({dma(String(p.respuesta.fecha).slice(0, 10))} · {p.respuesta.de}). Gerencia debe confirmarla en Administración → Propuesta de servicios.</span>;
    if(grupo === 'convertida') return <span className="rama-res-suave">Proceso {p.procesoRadicado || '—'}{p.procesoCreado ? ' · creado el ' + dma(p.procesoCreado) : ''}</span>;
    return null;
  };
  const GRUPOS = [
    ['porCrear', 'Por crear proceso', porCrear, 'Aceptadas por el cliente que todavía no tienen proceso en el portal.'],
    ['yaExiste', 'Con proceso ya creado', yaExiste, 'Están aceptadas, pero el proceso con ese número ya existe en el portal: ábralo o cierre la propuesta (no cree otro).'],
    ['porConfirmar', 'Por confirmar', porConfirmar, 'El cliente respondió y parece haber aceptado; falta que Gerencia lo confirme.'],
  ];
  const render = (items, grupo) => (vista === 'tarjetas'
    ? <div className="correo-tarjetas">{items.map(it => (
        <article key={it.p.numero} className={'correo-tarjeta' + (grupo === 'porCrear' && it.dias > 7 ? ' rama-importante' : '')}>
          <div className="correo-tarjeta-cab"><strong>{it.p.etiqueta || etiquetaPropuesta(it.p.fecha)}</strong><span className="rama-res-suave">{it.p.numero}</span>{grupo !== 'convertida' && <span style={{ marginLeft: 'auto' }}>{esperaDe(it)}</span>}</div>
          <div className="correo-tarjeta-proceso">{clienteDe(it.p)}</div>
          <div className="correo-tarjeta-detectado">{procesoDe(it.p)}</div>
          <div className="correo-tarjeta-detectado">{honorariosDe(it)}</div>
          {grupo !== 'convertida' && it.p.aceptadaEl && <p className="rama-res-suave" style={{ margin: 0 }}>Aceptada el {dma(it.p.aceptadaEl)}</p>}
          <div>{notaDe(it, grupo)}</div>
          <div className="correo-tarjeta-acciones">{accionesDe(it, grupo)}</div>
        </article>))}</div>
    : <div className="table-wrap"><table className="rama-tabla"><thead><tr><th>Propuesta</th><th>Aceptada el</th><th>Cliente</th><th>Proceso</th><th className="rama-num">Honorarios</th><th>Espera</th><th></th></tr></thead>
        <tbody>{items.map(it => (
          <tr key={it.p.numero} className={grupo === 'porCrear' && it.dias > 7 ? 'rama-importante' : ''}>
            <td><strong>{it.p.etiqueta || etiquetaPropuesta(it.p.fecha)}</strong><br /><span className="rama-res-suave">{it.p.numero}</span></td>
            <td className="rama-fecha">{dma(it.p.aceptadaEl) || '—'}</td>
            <td>{clienteDe(it.p)}<div>{notaDe(it, grupo)}</div></td>
            <td>{procesoDe(it.p)}</td>
            <td className="rama-num">{honorariosDe(it)}</td>
            <td>{grupo === 'convertida' ? '—' : esperaDe(it)}</td>
            <td className="rama-acc">{accionesDe(it, grupo)}</td>
          </tr>))}</tbody></table></div>);

  return (
    <div className="field-section">
      <p className="rama-fuente">Propuestas de servicios que el cliente ya <strong>aceptó</strong> y todavía no tienen proceso en el portal. Presione <strong>«Crear proceso»</strong>: se abre el formulario ya lleno con los datos de la propuesta; <strong>no se guarda nada hasta que presione Guardar</strong>. Al guardar se crea la carpeta del proceso, se copia la propuesta a «0. Contrato» y se crea la forma de pago con los honorarios. Si el proceso con ese número ya existe, el portal lo avisa para que no se cree otro.</p>
      {!liveMode && <div className="rama-hist-aviso" role="status"><span><strong>Modo demo:</strong> estas son propuestas de ejemplo (una por cada situación) para practicar. Con sesión real se leen las de SharePoint.</span></div>}
      <div className="rama-fechas">
        {liveMode && <button type="button" className="btn-secondary rama-btn" onClick={cargar} disabled={cargando}>{cargando ? 'Leyendo…' : 'Actualizar la lista'}</button>}
        <label>Buscar <input type="search" value={busqueda} onChange={e => setBusqueda(e.target.value)} placeholder="Cliente, número, partes…" style={{ minWidth: 220 }} /></label>
        <span className="correo-vista" role="group" aria-label="Forma de ver las propuestas">
          <button type="button" className={'rama-chip' + (vista === 'tarjetas' ? ' activo' : '')} aria-pressed={vista === 'tarjetas'} onClick={() => cambiarVista('tarjetas')}>Tarjetas</button>
          <button type="button" className={'rama-chip' + (vista === 'tabla' ? ' activo' : '')} aria-pressed={vista === 'tabla'} onClick={() => cambiarVista('tabla')}>Tabla</button>
        </span>
      </div>
      {error && <div className="rama-error" role="alert"><strong>No se pudo leer la lista de propuestas.</strong> {/403|Access|denied/i.test(error) ? 'Su usuario no tiene permiso para ver la carpeta «Propuestas» de Administración Lexara: pídaselo a Soporte.' : 'Intente de nuevo en un momento.'}<br /><span className="rama-res-suave">Detalle técnico: {error}</span></div>}
      {liveMode && !listaReal && !error && <p className="rama-res-suave">Leyendo las propuestas…</p>}
      {lista && !hayAlgo && !error && <div className="empty-state empty-state-compact">No hay propuestas aceptadas esperando proceso.</div>}
      {GRUPOS.map(([clave, titulo, items, ayuda]) => items.length > 0 && (
        <section key={clave} style={{ marginTop: 14 }}>
          <h4 style={{ margin: '0 0 2px' }}>{titulo} <span className="rama-res-suave">({items.length})</span></h4>
          <p className="rama-res-suave" style={{ margin: '0 0 8px' }}>{ayuda}</p>
          {render(items, clave)}
        </section>
      ))}
      {lista && hayAlgo && busqueda && porCrear.length + yaExiste.length + porConfirmar.length === 0 && <div className="empty-state empty-state-compact">Ninguna propuesta coincide con la búsqueda.</div>}
      {clasif.convertidas.length > 0 && (
        <section style={{ marginTop: 18 }}>
          <label className="rama-ver-atendidos"><input type="checkbox" checked={verConvertidas} onChange={e => setVerConvertidas(e.target.checked)} /> Ver las ya convertidas en proceso ({clasif.convertidas.length})</label>
          {verConvertidas && (convertidas.length ? render(convertidas, 'convertida') : <p className="rama-res-suave">Ninguna coincide con la búsqueda.</p>)}
        </section>
      )}
    </div>
  );
}

import { buscarClienteDePropuesta } from '../lib/propuestasAceptadas';
import { useEffect, useMemo, useRef, useState } from 'react';
import { usePropuestas, recargarPropuestas } from '../hooks/usePropuestas';
import { honorariosSugeridos, pesosDeSalarios, salariosDe, resumenPropuestas, solicitudRespondida } from '../lib/propuestasGestion';
import { revisarRespuestas } from '../lib/propuestasRespuestas';
import { leerArchivoPropMeta, guardarArchivoPropMeta, leerArchivoCobros } from '../lib/graph';
import { IconTextButton } from './IconButton';
import membrete from '../assets/Membrete Lexara.png';   // el membrete real de Lexara (el mismo de los PDF del portal)
import { getAccount, crearBorradorConImagenesInline, firmaComoImagenInline, firmaHtml, mensajeError, guardarCopiaPropuesta, etiquetaPropuesta, listarPropuestas, actualizarPropuesta, leerCorreosBandeja, leerCuerpoCorreo, crearRespuestaBorrador } from '../lib/graph';
import { esSolicitudDePropuesta, extraerDatosSolicitud } from '../lib/solicitudPropuesta';
import { respuestaDePropuesta } from '../lib/respuestaPropuesta';
import { CORREO_GERENCIA_ACCESO } from '../lib/solicitudAccesoExpediente';
import {
  EQUIPO_LEXARA, ETAPAS_POR_SALARIOS, ETAPAS_CUOTA_EXITO, esCuotaExito, porcentajeDe, textoPorcentaje, FRASE_ETAPA, etiquetaEtapa, textoSalarios, textoAsunto, textoPresentacion, serviciosPorDefecto, conceptoPorDefecto,
  CONDICIONES_POR_DEFECTO, CLIENTES_POR_DEFECTO, CIERRE_POR_DEFECTO, contactoPredeterminado, CONTACTO_GRUPO_COLMEDICA, generarPropuestaPDF, propuestaComoAdjunto, propuestaComoURL,
} from '../lib/propuestaServicios';

// Administración → «Propuesta de servicios» (2026-11-25, pedido del usuario): arma la carta de propuesta de servicios profesionales con el modelo de la última propuesta (Aliansalud 2026-00062).
// Como es una propuesta, no hay datos de un proceso del portal: el cliente se elige de la lista del portal o se escribe (entidad ajena), y el proceso, las partes y los textos se llenan aquí.
// Los honorarios usan las mismas etapas de las órdenes de compra y facturas, con un número de salarios mínimos por etapa. Se puede ver, descargar en PDF o dejar un borrador de correo con el PDF adjunto.
const HOY = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const ROLES = ['parte demandada', 'parte demandante', 'parte vinculada', 'tercero interesado'];
const TIPOS_PROCESO = ['ORDINARIO LABORAL', 'EJECUTIVO LABORAL', 'ORDINARIO LABORAL DE PRIMERA INSTANCIA', 'NULIDAD Y RESTABLECIMIENTO DEL DERECHO', 'REPARACIÓN DIRECTA', 'EJECUTIVO', 'VERBAL', 'ACCIÓN DE TUTELA'];
const filaHonorarios = (etapa, salarios) => ({ etapa, frase: FRASE_ETAPA[etapa] || '', salarios: String(salarios) });
const filaCuotaExito = (etapa, porcentaje, frase) => ({ etapa, frase: frase || FRASE_ETAPA[etapa] || '', salarios: '', porcentaje: String(porcentaje ?? '') });
// Una fila guardada (con salarios o con porcentaje) vuelta a fila del formulario.
const filaDeGuardada = h => esCuotaExito(h) ? filaCuotaExito(h.etapa, h.porcentaje, h.frase) : filaHonorarios(h.etapa, h.salarios);
const valorHonorarioTexto = h => esCuotaExito(h) ? textoPorcentaje(h) : String(h.salarios).replace('.', ',');
function inicial(){
  const equipo = {}; EQUIPO_LEXARA.forEach(m => { equipo[m.id] = true; });
  return {
    fecha: HOY(), clienteSel: '', entidad: '', entidadCorta: 'la entidad', tratamiento: 'Dra.', atteNombre: '', atteCargo: '', correoPara: '',
    tipoProceso: 'ORDINARIO LABORAL', numeroProceso: '', demandante: '', demandado: '', despacho: '', rol: 'parte demandada', vinculada: false,
    honorarios: [filaHonorarios('Entrega Poder', 1), filaHonorarios('Sentencia 1ra', 1), filaHonorarios('Sentencia 2da', 1)],
    cambioCompetencia: true, cambioCompetenciaSalarios: '1', condiciones: CONDICIONES_POR_DEFECTO, clientes: CLIENTES_POR_DEFECTO, equipo, cierre: CIERRE_POR_DEFECTO,
  };
}
const SALUDOS = { 'Dra.': 'Respetada Doctora:', 'Dr.': 'Respetado Doctor:', 'Señores': 'Respetados señores:' };
// Saludo del CUERPO DEL CORREO (más cercano que el de la carta; pedido del usuario, 2026-11-25): «Estimada Yessica, me complace mucho saludarte.»
function saludoCorreo(tratamiento, atteNombre){
  const primero = String(atteNombre || '').trim().split(/\s+/)[0];
  if(tratamiento === 'Dra.') return primero ? `Estimada ${primero}, me complace mucho saludarte.` : 'Estimada doctora, me complace mucho saludarla.';
  if(tratamiento === 'Dr.') return primero ? `Estimado ${primero}, me complace mucho saludarte.` : 'Estimado doctor, me complace mucho saludarlo.';
  return 'Estimados señores, me complace mucho saludarlos.';
}

function Campo({ etiqueta, ayuda, children, ancho }){
  return <div className="field" style={ancho ? { gridColumn: 'span ' + ancho } : undefined}><label>{etiqueta}</label>{children}{ayuda && <div className="field-info" style={{ marginTop: 4 }}>{ayuda}</div>}</div>;
}
const GRID = { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 12, marginBottom: 12 };

// «Propuestas enviadas» (2026-11-27): lo guardado en ADMINISTRACION/Propuestas/_datos al crear cada correo. Estados: creada → aceptada (la confirma una persona) → proceso creado. «Crear proceso» abre el formulario de proceso
// nuevo ya lleno con los datos de la propuesta; al GUARDARLO se crea la carpeta del proceso y el PDF de la propuesta se copia a su «0. Contrato».
const ESTADO_PROPUESTA = { creada: ['Creada', 'badge-gris'], respondida: ['Respondida', 'badge-naranja'], aceptada: ['Aceptada', 'badge-naranja'], 'proceso-creado': ['Proceso creado', 'badge-verde'], reemplazada: ['Reemplazada', 'badge-gris'] };
const dmaP = f => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(f || ''); return m ? m[3] + '-' + m[2] + '-' + m[1] : ''; };
export function procesoDesdePropuesta(p, clientes){
  const rad23 = String(p.numeroProceso || '').replace(/\D/g, '');
  const cli = buscarClienteDePropuesta(p, clientes);   // sin tildes ni «S.A.S.»; si hay duda queda vacío y el formulario avisa
  const o = {};
  if(rad23.length >= 21) o.Radicado = rad23.slice(12, 16) + '-' + rad23.slice(16, 21);
  if(rad23.length === 23) o.NoCompleto = rad23;
  if(p.cliente) o.Cliente = p.cliente;
  if(cli && cli.Entidad) o.Entidad = cli.Entidad;
  if(p.tipoProceso) o.TipoProceso = p.tipoProceso;
  if(p.demandante) o.Demandante = p.demandante;
  if(p.demandado) o.Demandado = p.demandado;
  if(/demandante/i.test(p.rol || '')) o.ParteActuamos = 'Demandante'; else if(/demandad/i.test(p.rol || '')) o.ParteActuamos = 'Demandado';
  return o;
}
const pesos = n => '$ ' + Math.round(n).toLocaleString('es-CO');
const nombreMes = m => { const [a, x] = String(m).split('-').map(Number); return ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'][x - 1] + ' ' + a; };
const diasDesde = f => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(f || '')); return m ? Math.floor((Date.now() - new Date(+m[1], +m[2] - 1, +m[3]).getTime()) / 86400000) : null; };
function vistaPropuestas(){ try{ const v = localStorage.getItem('lexara.propuestas.enviadas.vista'); if(v === 'tabla' || v === 'tarjetas') return v; }catch(e){ /* sin almacenamiento */ } return (typeof window !== 'undefined' && window.innerWidth < 700) ? 'tarjetas' : 'tabla'; }

function PropuestasEnviadas({ config, liveMode, notify, canWrite, clientes, onCrearProceso, onUsarBase }){
  const { lista } = usePropuestas({ activo: liveMode, config, liveMode });
  const [cargando, setCargando] = useState(false);
  const [error, setError] = useState('');
  const [abierta, setAbierta] = useState(false);
  const [vista, setVista] = useState(vistaPropuestas);
  const [verReemplazadas, setVerReemplazadas] = useState(false);
  const [trabajando, setTrabajando] = useState('');
  const yaRevisado = useRef(false);
  const cambiarVista = v => { setVista(v); try{ localStorage.setItem('lexara.propuestas.enviadas.vista', v); }catch(e){ /* sin almacenamiento */ } };

  // Lee la lista y revisa si algún cliente respondió (solo lee el correo de Gerencia; lo que se guarda es el aviso en el archivo de datos de la propuesta).
  async function cargar(){
    if(!liveMode) return;
    setCargando(true); setError('');
    try{
      const propuestas = await recargarPropuestas(config);
      try{
        const r = await revisarRespuestas(config, propuestas, { silencioso: false });
        if(r.nuevas.length) await recargarPropuestas(config);
        r.nuevas.forEach(n => notify?.(n.tipo === 'aceptacion' ? 'El cliente respondió a la propuesta ' + n.p.numero + ' y parece que la ACEPTÓ. Revise el correo y confirme la aceptación.' : 'El cliente respondió a la propuesta ' + n.p.numero + '. Revise el correo.', 'info'));
      }catch(e){ console.error(e); setError('No se pudo revisar si hubo respuestas en el correo de Gerencia: ' + mensajeError(e)); }
    }
    catch(err){ console.error(err); setError(mensajeError(err)); }
    finally{ setCargando(false); }
  }
  useEffect(() => { if(abierta && !yaRevisado.current){ yaRevisado.current = true; cargar(); } }, [abierta]);   // eslint-disable-line react-hooks/exhaustive-deps

  async function cambiar(p, cambios, aviso){
    try{ await actualizarPropuesta(config, p.numero, cambios); if(aviso) notify?.(aviso, 'success'); await recargarPropuestas(config); }
    catch(err){ notify?.('No se pudo cambiar la propuesta: ' + mensajeError(err), 'error'); }
  }
  const aceptar = p => cambiar(p, { estado: 'aceptada', aceptadaEl: new Date().toISOString().slice(0, 10) }, 'Propuesta ' + p.numero + ' marcada como aceptada.');
  const reabrir = p => cambiar(p, { estado: 'creada', aceptadaEl: '' });
  function crearProceso(p){
    if(!p.pdfItemId) notify?.('Esta propuesta no tiene el PDF guardado: se crea el proceso pero no se copiará nada a «0. Contrato».', 'info');
    onCrearProceso?.(procesoDesdePropuesta(p, clientes), p.pdfItemId ? { numero: p.numero, etiqueta: p.etiqueta || etiquetaPropuesta(p.fecha), pdf: p.pdf, pdfItemId: p.pdfItemId, pdfDriveId: p.pdfDriveId, honorarios: p.honorarios } : { numero: p.numero, etiqueta: p.etiqueta || etiquetaPropuesta(p.fecha), honorarios: p.honorarios });
    notify?.('Se abrió el formulario del proceso nuevo con los datos de la propuesta ' + p.numero + '. Revíselo y presione Guardar: ahí se crea el proceso, su carpeta, su forma de pago con los honorarios de la propuesta y se copia la propuesta a «0. Contrato».', 'info');
  }
  // Borrador de seguimiento: un correo nuevo, SIN enviar, en los Borradores de Gerencia, para preguntar si ya revisaron la propuesta. Queda anotado en la propuesta (así deja de avisar por 7 días).
  async function seguimiento(p){
    if(!getAccount()){ notify?.('El borrador se crea en el Outlook de Gerencia al iniciar sesión con Microsoft; en el modo demo no hay buzón.', 'info'); return; }
    setTrabajando(p.numero);
    try{
      const firma = await firmaComoImagenInline('gerencia').catch(() => null);
      const ent = String(p.entidad || p.cliente || '').trim();
      const esc = t => String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
      const fo = p.formulario || {};
      const proceso = p.numeroProceso ? ` en el proceso ${p.tipoProceso ? p.tipoProceso.toLowerCase() + ' ' : ''}No. ${p.numeroProceso}` : '';
      const htmlBody = `<html><body style="font-family:Calibri,Arial,sans-serif;font-size:14px;color:#1c2624;">` +
        `<p>${esc(saludoCorreo(fo.tratamiento || 'Señores', fo.atteNombre || ''))}</p>` +
        `<p>Queremos saber si tuvieron oportunidad de revisar la propuesta de servicios profesionales que les enviamos el ${esc(dmaP(p.fecha))} para la representación judicial de ${esc(ent)}${esc(proceso)}. Si necesitan algún ajuste o tienen alguna inquietud, con gusto la atendemos.</p>` +
        `<p>Quedamos atentos.</p><p>Cordial saludo,</p>` + (firma ? firmaHtml('gerencia', 'cid:' + firma.cid) : '') + `</body></html>`;
      const r = await crearBorradorConImagenesInline({ to: p.correoPara ? [p.correoPara] : [], subject: `Seguimiento – Propuesta de servicios profesionales – ${ent}${p.numeroProceso ? ' – proceso ' + p.numeroProceso : ''}`, htmlBody, imagenes: firma ? [firma] : [], adjuntos: [], categorias: ['Propuesta de servicios (seguimiento)'], buzon: CORREO_GERENCIA_ACCESO, caerAlBuzonPropio: true });
      await actualizarPropuesta(config, p.numero, { seguimientos: [...(p.seguimientos || []), new Date().toISOString().slice(0, 10)] });
      await recargarPropuestas(config);
      notify?.(r.enBuzonPropio ? '⚠ No pude crear el borrador en ' + CORREO_GERENCIA_ACCESO + '. Quedó en TUS Borradores: revísalo y cambia el «De» a Gerencia si tienes permiso.' : '✓ Borrador de seguimiento creado en los Borradores de ' + CORREO_GERENCIA_ACCESO + (p.correoPara ? ', para ' + p.correoPara : ' (sin destinatario: agrégalo)') + '. Revíselo y envíelo: no se envía solo.', r.enBuzonPropio ? 'info' : 'success');
    }catch(err){ console.error(err); notify?.('No se pudo crear el borrador de seguimiento: ' + mensajeError(err), 'error'); }
    finally{ setTrabajando(''); }
  }

  const visibles = useMemo(() => (lista || []).filter(p => verReemplazadas || p.estado !== 'reemplazada'), [lista, verReemplazadas]);
  const nReemplazadas = (lista || []).filter(p => p.estado === 'reemplazada').length;
  const pendientes = (lista || []).filter(p => p.estado !== 'proceso-creado' && p.estado !== 'reemplazada').length;
  const respondidas = (lista || []).filter(p => p.estado === 'respondida').length;
  const resumen = useMemo(() => resumenPropuestas(lista), [lista]);

  const acciones = p => (
    <>
      {p.pdfWebUrl && <a className="btn-secondary rama-btn" href={p.pdfWebUrl} target="_blank" rel="noopener noreferrer">Ver PDF</a>}
      {p.estado === 'respondida' && p.respuesta && p.respuesta.enlace && <a className="btn-secondary rama-btn" href={p.respuesta.enlace} target="_blank" rel="noopener noreferrer">Ver la respuesta</a>}
      {canWrite && (p.estado === 'creada' || p.estado === 'respondida') && <button type="button" className="rama-btn rama-btn--crear" onClick={() => aceptar(p)} title="Confírmela cuando el cliente haya aceptado la propuesta">{p.estado === 'respondida' && p.respuesta && p.respuesta.tipo === 'aceptacion' ? 'Confirmar aceptación' : 'Marcar aceptada'}</button>}
      {canWrite && p.estado === 'creada' && <button type="button" className="rama-btn" onClick={() => seguimiento(p)} disabled={trabajando === p.numero} title="Crea en los Borradores de Gerencia un correo para preguntar si ya revisaron la propuesta (no se envía solo)">{trabajando === p.numero ? 'Creando…' : 'Borrador de seguimiento'}</button>}
      {canWrite && p.estado === 'aceptada' && <><button type="button" className="rama-btn rama-btn--crear" onClick={() => crearProceso(p)} title="Abre el formulario de proceso nuevo con los datos de la propuesta; no guarda nada hasta Guardar">Crear proceso</button><button type="button" className="rama-mas" onClick={() => reabrir(p)}>quitar «aceptada»</button></>}
      {canWrite && p.estado !== 'reemplazada' && onUsarBase && <button type="button" className="rama-btn" onClick={() => onUsarBase(p, { corregir: false })} title="Abre el formulario con los datos de esta propuesta (por ejemplo, para el mismo cliente en otro proceso)">Usar como base</button>}
      {canWrite && (p.estado === 'creada' || p.estado === 'respondida') && onUsarBase && <button type="button" className="rama-btn" onClick={() => onUsarBase(p, { corregir: true })} title="Abre el formulario con esta propuesta para corregirla: al crear el correo nuevo, esta queda como «Reemplazada»">Corregir y reenviar</button>}
    </>
  );
  const estadoDe = p => {
    const [txt, cls] = ESTADO_PROPUESTA[p.estado] || ESTADO_PROPUESTA.creada;
    const d = (p.estado === 'creada' || !p.estado) ? diasDesde((p.seguimientos || []).slice(-1)[0] || p.creadoEn || p.fecha) : null;
    return (
      <>
        <span className={'badge ' + cls}>{txt}</span>
        {d != null && <span className={'badge badge-' + (d >= 15 ? 'rojo' : d >= 7 ? 'naranja' : 'gris')} style={{ marginLeft: 6 }} title={'Días desde el envío' + ((p.seguimientos || []).length ? ' o el último seguimiento' : '')}>{d} {d === 1 ? 'día' : 'días'}</span>}
        {(p.seguimientos || []).length > 0 && <><br /><span className="rama-res-suave">{(p.seguimientos || []).length === 1 ? '1 seguimiento' : (p.seguimientos || []).length + ' seguimientos'} · el último {dmaP((p.seguimientos || []).slice(-1)[0])}</span></>}
        {p.estado === 'proceso-creado' && p.procesoRadicado ? <><br /><span className="rama-res-suave">{p.procesoRadicado}</span></> : null}
        {p.estado === 'reemplazada' && p.reemplazadaPor ? <><br /><span className="rama-res-suave">por {p.reemplazadaPor}</span></> : null}
        {p.estado === 'respondida' && p.respuesta ? <><br /><strong>{p.respuesta.tipo === 'aceptacion' ? 'Parece una ACEPTACIÓN' : 'El cliente respondió'}</strong><br /><span className="rama-res-suave">{dmaP(String(p.respuesta.fecha).slice(0, 10))} · {p.respuesta.de}<br />«{p.respuesta.asunto}»</span></> : null}
      </>
    );
  };
  const procesoDe = p => <>{[p.tipoProceso, p.numeroProceso].filter(Boolean).join(' · ') || '—'}{p.demandante || p.demandado ? <><br /><span className="rama-res-suave">{[p.demandante, p.demandado].filter(Boolean).join(' vs. ')}</span></> : null}</>;
  const salarios = p => { const s = salariosDe(p); return s > 0 ? <strong>{String(Math.round(s * 10) / 10).replace('.', ',')} salarios</strong> : <span className="rama-res-suave">—</span>; };

  return (
    <section className="rama-seccion" style={{ margin: '0 0 16px' }}>
      <button type="button" className="cob-cab" onClick={() => setAbierta(v => !v)} aria-expanded={abierta}>
        <strong>Propuestas enviadas</strong>{lista && <span className={'badge ' + (pendientes ? 'badge-naranja' : 'badge-verde')}>{lista.length - nReemplazadas}{pendientes ? ' · ' + pendientes + ' sin proceso' : ''}</span>}{respondidas > 0 && <span className="badge badge-alerta">{respondidas} {respondidas === 1 ? 'respondida' : 'respondidas'}</span>}
        <span className="cob-mas">{abierta ? 'ocultar' : 'ver'}</span>
      </button>
      {abierta && (
        <div style={{ marginTop: 8 }}>
          <p className="rama-res-suave" style={{ margin: '0 0 8px' }}>Cada vez que usa «Crear correo con la propuesta», el portal guarda una copia del PDF en <strong>Administración Lexara → ADMINISTRACION → Propuestas</strong> con un número (PS-año-consecutivo). Cuando el cliente la acepte, márquela como aceptada y use «Crear proceso»: al guardar el proceso nuevo se crea su carpeta en SharePoint y la propuesta se copia a su <strong>0. Contrato</strong>. Si una propuesta lleva 7 días sin respuesta, avisa en la campana y puede crear el borrador de seguimiento.</p>
          {!liveMode && <div className="empty-state empty-state-compact">En el modo demo no hay SharePoint: aquí aparecerán las propuestas guardadas.</div>}
          <div className="venc-filtros">
            {liveMode && <button type="button" className="btn-secondary rama-btn" onClick={cargar} disabled={cargando}>{cargando ? 'Leyendo…' : 'Actualizar la lista'}</button>}
            {nReemplazadas > 0 && <label className="venc-check"><input type="checkbox" checked={verReemplazadas} onChange={e => setVerReemplazadas(e.target.checked)} /> Ver las reemplazadas ({nReemplazadas})</label>}
            <span className="correo-vista" role="group" aria-label="Forma de ver">
              <button type="button" className={'rama-chip' + (vista === 'tarjetas' ? ' activo' : '')} aria-pressed={vista === 'tarjetas'} onClick={() => cambiarVista('tarjetas')}>Tarjetas</button>
              <button type="button" className={'rama-chip' + (vista === 'tabla' ? ' activo' : '')} aria-pressed={vista === 'tabla'} onClick={() => cambiarVista('tabla')}>Tabla</button>
            </span>
          </div>
          {error && <div className="rama-error" role="alert"><strong>No se pudo leer la lista.</strong> {error}</div>}
          {lista && lista.length === 0 && <div className="empty-state empty-state-compact">Todavía no hay propuestas guardadas. Aparecen al crear el primer correo con la propuesta.</div>}
          {resumen.length > 0 && (
            <details style={{ margin: '4px 0 12px' }}>
              <summary style={{ cursor: 'pointer', fontWeight: 600 }}>Resumen por mes</summary>
              <div className="table-wrap"><table className="rama-tabla">
                <thead><tr><th>Mes</th><th className="rama-num">Enviadas</th><th className="rama-num">Aceptadas</th><th className="rama-num">% aceptación</th><th className="rama-num">Días hasta aceptar</th><th className="rama-num">Salarios propuestos</th><th className="rama-num">Salarios aceptados</th></tr></thead>
                <tbody>{resumen.map(m => (
                  <tr key={m.mes}><td>{nombreMes(m.mes)}</td><td className="rama-num">{m.enviadas}</td><td className="rama-num">{m.aceptadas}</td><td className="rama-num">{m.tasa}%</td><td className="rama-num">{m.diasPromedio == null ? '—' : m.diasPromedio}</td>
                    <td className="rama-num">{String(Math.round(m.salariosPropuestos * 10) / 10).replace('.', ',')}</td><td className="rama-num">{String(Math.round(m.salariosAceptados * 10) / 10).replace('.', ',')}</td></tr>))}</tbody>
              </table></div>
            </details>
          )}
          {visibles.length > 0 && (vista === 'tarjetas' ? (
            <div className="correo-tarjetas">
              {visibles.map(p => (
                <article key={p.numero} className={'correo-tarjeta' + (p.estado === 'respondida' ? ' rama-importante' : '') + (p.estado === 'reemplazada' ? ' rama-atendido' : '')}>
                  <div className="correo-tarjeta-cab"><strong>{p.etiqueta || etiquetaPropuesta(p.fecha)}</strong><span className="rama-res-suave">{p.numero}</span><span className="rama-fecha">{dmaP(p.fecha)}</span></div>
                  <div className="correo-tarjeta-proceso"><strong>{p.entidad || p.cliente}</strong></div>
                  <div className="correo-tarjeta-detectado">{procesoDe(p)}</div>
                  <div>{salarios(p)}</div>
                  <div>{estadoDe(p)}</div>
                  <div className="correo-tarjeta-acciones">{acciones(p)}</div>
                </article>
              ))}
            </div>
          ) : (
            <div className="table-wrap"><table className="rama-tabla"><thead><tr><th>Propuesta</th><th>Fecha</th><th>Cliente</th><th>Proceso</th><th className="rama-num">Honorarios</th><th>Estado</th><th></th></tr></thead>
              <tbody>{visibles.map(p => (
                <tr key={p.numero} className={(p.estado === 'respondida' ? 'rama-importante' : '') + (p.estado === 'reemplazada' ? ' rama-atendido' : '')}>
                  <td><strong>{p.etiqueta || etiquetaPropuesta(p.fecha)}</strong><br /><span className="rama-res-suave">{p.numero}</span></td><td className="rama-fecha">{dmaP(p.fecha)}</td><td>{p.entidad || p.cliente}</td>
                  <td>{procesoDe(p)}</td><td className="rama-num">{salarios(p)}</td><td>{estadoDe(p)}</td>
                  <td className="rama-acc">{acciones(p)}</td>
                </tr>))}</tbody></table></div>
          ))}
        </div>
      )}
    </section>
  );
}

// «Solicitudes de propuesta recibidas» (2026-11-27): busca en el correo de Gerencia los correos que piden una propuesta de honorarios; «Usar esta solicitud» llena el formulario con lo que dice el correo y,
// al crear el correo, la propuesta se deja como RESPUESTA en ese mismo hilo (borrador, nunca se envía sola).
// Mejora 2026-12-01: las que ya tienen propuesta (por el hilo del correo) o se descartaron no vuelven a salir; se pueden ver con «Ver las ya atendidas».
function SolicitudesRecibidas({ liveMode, notify, onUsar, seleccionada, propuestas, config, canWrite }){
  const [abierta, setAbierta] = useState(false);
  const [lista, setLista] = useState(null);
  const [cargando, setCargando] = useState(false);
  const [usando, setUsando] = useState('');
  const [error, setError] = useState('');
  const [descartadas, setDescartadas] = useState({});   // id del correo -> { por, fecha }: las que se marcaron «No aplica» (se guardan en SharePoint para todo el equipo)
  const [verAtendidas, setVerAtendidas] = useState(false);
  useEffect(() => {
    if(!liveMode || !config) return undefined;
    let vivo = true;
    leerArchivoPropMeta(config, 'solicitudes-descartadas.json').catch(() => null).then(d => { if(vivo && d && typeof d === 'object' && !Array.isArray(d)) setDescartadas(d); });
    return () => { vivo = false; };
  }, [liveMode, config]);
  async function marcarDescartada(m, descartar){
    const sig = { ...descartadas };
    if(descartar) sig[m.id] = { por: (getAccount() && getAccount().name) || '', fecha: new Date().toISOString() }; else delete sig[m.id];
    setDescartadas(sig);
    try{ if(liveMode && config) await guardarArchivoPropMeta(config, 'solicitudes-descartadas.json', sig); }
    catch(err){ notify?.('Se marcó en esta sesión, pero no se pudo guardar para el equipo: ' + mensajeError(err), 'info'); }
  }
  async function buscar(){
    if(!liveMode){ notify?.('En el modo demo no hay buzón de Gerencia.', 'info'); return; }
    setCargando(true); setError('');
    try{
      const d = new Date(); d.setDate(d.getDate() - 45);
      const desde = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
      const todos = await leerCorreosBandeja(CORREO_GERENCIA_ACCESO || 'gerencia@lexaraabogados.com', desde);
      setLista(todos.filter(m => esSolicitudDePropuesta(m.asunto, m.resumen, m.remitente)));
    }catch(err){ console.error(err); setError(mensajeError(err)); }
    finally{ setCargando(false); }
  }
  useEffect(() => { if(abierta && lista === null) buscar(); }, [abierta]);   // eslint-disable-line react-hooks/exhaustive-deps
  async function usar(m){
    setUsando(m.id);
    try{
      const texto = await leerCuerpoCorreo(CORREO_GERENCIA_ACCESO || 'gerencia@lexaraabogados.com', m.id, 15000);
      const datos = extraerDatosSolicitud({ asunto: m.asunto, texto: texto || m.resumen, remitente: m.remitente, remitenteNombre: m.remitenteNombre, cc: [] });
      onUsar(datos, m);
    }catch(err){ notify?.('No se pudo leer el correo: ' + mensajeError(err), 'error'); }
    finally{ setUsando(''); }
  }
  const dma = f => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(f || ''); return m ? m[3] + '-' + m[2] + '-' + m[1] : ''; };
  const estadoDe = m => (descartadas[m.id] ? 'descartada' : (solicitudRespondida(m, propuestas) ? 'respondida' : ''));
  const pendientes = (lista || []).filter(m => !estadoDe(m));
  const atendidas = (lista || []).filter(m => estadoDe(m));
  const visibles = verAtendidas ? lista || [] : pendientes;
  return (
    <section className="rama-seccion" style={{ margin: '0 0 16px' }}>
      <button type="button" className="cob-cab" onClick={() => setAbierta(v => !v)} aria-expanded={abierta}>
        <strong>Solicitudes de propuesta recibidas</strong>{lista && <span className={'badge ' + (pendientes.length ? 'badge-naranja' : 'badge-verde')}>{pendientes.length}</span>}
        <span className="cob-mas">{abierta ? 'ocultar' : 'ver'}</span>
      </button>
      {abierta && (
        <div style={{ marginTop: 8 }}>
          <p className="rama-res-suave" style={{ margin: '0 0 8px' }}>Correos de los últimos 45 días en Gerencia donde un cliente pide una propuesta de honorarios. «Usar esta solicitud» llena el formulario con lo que dice el correo (quién la pide, su cargo, el proceso y las partes); revise los datos antes de crear el correo. Las que ya tienen propuesta o marcó como «No aplica» no vuelven a salir.</p>
          <div className="venc-filtros">
            <button type="button" className="btn-secondary rama-btn" onClick={buscar} disabled={cargando}>{cargando ? 'Buscando…' : 'Buscar de nuevo'}</button>
            {atendidas.length > 0 && <label className="venc-check"><input type="checkbox" checked={verAtendidas} onChange={e => setVerAtendidas(e.target.checked)} /> Ver las ya atendidas ({atendidas.length})</label>}
          </div>
          {error && <div className="rama-error" role="alert"><strong>No se pudo leer el correo.</strong> {error}</div>}
          {lista && visibles.length === 0 && <div className="empty-state empty-state-compact">{atendidas.length ? 'No hay solicitudes pendientes: todas ya tienen propuesta o están marcadas como «No aplica».' : 'No encontré solicitudes de propuesta en los últimos 45 días.'}</div>}
          {lista && visibles.length > 0 && (
            <div className="table-wrap"><table className="rama-tabla"><thead><tr><th>Recibido</th><th>De</th><th>Asunto</th><th></th></tr></thead>
              <tbody>{visibles.map(m => { const est = estadoDe(m); return (
                <tr key={m.id} className={(seleccionada && seleccionada.id === m.id ? 'rama-importante' : '') + (est ? ' rama-atendido' : '')}>
                  <td className="rama-fecha">{dma(m.fecha)}</td><td>{m.remitenteNombre || m.remitente}</td>
                  <td className="rama-nota"><strong>{m.asunto}</strong>{est && <> <span className="badge badge-gris">{est === 'respondida' ? 'Ya tiene propuesta' : 'No aplica'}</span></>}<br /><span className="rama-res-suave">{m.resumen.slice(0, 150)}{m.resumen.length > 150 ? '…' : ''}</span></td>
                  <td className="rama-acc">
                    {est !== 'respondida' && <button type="button" className="rama-btn rama-btn--crear" onClick={() => usar(m)} disabled={!!usando}>{usando === m.id ? 'Leyendo…' : (seleccionada && seleccionada.id === m.id ? 'Volver a usar' : 'Usar esta solicitud')}</button>}
                    {canWrite && est === '' && <button type="button" className="rama-btn" onClick={() => marcarDescartada(m, true)} title="No es una solicitud para nosotros o ya no hace falta: deja de salir en la lista (para todo el equipo)">No aplica</button>}
                    {canWrite && est === 'descartada' && <button type="button" className="rama-btn" onClick={() => marcarDescartada(m, false)}>Volver a mostrar</button>}
                    {m.enlace && <a className="btn-secondary rama-btn" href={m.enlace} target="_blank" rel="noopener noreferrer">Abrir correo</a>}
                  </td>
                </tr>); })}</tbody></table></div>
          )}
        </div>
      )}
    </section>
  );
}
function bytesDeBase64(b64){ const bin = atob(b64); const u = new Uint8Array(bin.length); for(let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return u; }
const LLAVE_BORRADOR = 'lexara.propuesta.borrador';
const mismosHonorarios = (a, b) => { const k = h => [h.etapa, String(h.salarios ?? '').replace(',', '.'), String(h.porcentaje ?? '').replace(',', '.')]; return JSON.stringify((a || []).map(k)) === JSON.stringify((b || []).map(k)); };
export default function PropuestaServiciosTab({ clientes, liveMode, notify, config, canWrite = true, onCrearProceso }){
  const [f, setF] = useState(inicial);
  const { lista: listaProp } = usePropuestas({ activo: liveMode, config, liveMode });
  const [versionDe, setVersionDe] = useState('');   // número de la propuesta que se está corrigiendo (al crear el correo nuevo, esa queda «Reemplazada»)
  const [parametros, setParametros] = useState(null);   // salario mínimo por año (el mismo de Etapas por cobrar)
  const [borrador, setBorrador] = useState(() => { try{ const j = JSON.parse(localStorage.getItem(LLAVE_BORRADOR) || 'null'); return j && j.f ? j : null; }catch(e){ return null; } });
  useEffect(() => { if(!liveMode || !config) return; leerArchivoCobros(config, 'parametros.json').then(p => setParametros(p)).catch(() => {}); }, [liveMode, config]);
  const [editado, setEditado] = useState({ asunto: null, presentacion: null, concepto: null, servicios: null });   // texto escrito a mano (null = el automático)
  const [ocupado, setOcupado] = useState('');
  const [solicitud, setSolicitud] = useState(null);   // correo de solicitud al que se va a responder: { id, conversacion, asunto, remitenteNombre, fecha }
  const poner = (campo, valor) => setF(prev => ({ ...prev, [campo]: valor }));
  // Borrador automático (2026-12-01): lo que se va escribiendo se guarda en este navegador; si se sale de la pestaña, al volver se puede restaurar. Se borra al crear el correo.
  const hayContenido = !!(f.entidad.trim() || f.demandante.trim() || f.demandado.trim() || f.numeroProceso.trim() || f.atteNombre.trim());
  useEffect(() => {
    if(!hayContenido) return undefined;
    const t = setTimeout(() => { try{ localStorage.setItem(LLAVE_BORRADOR, JSON.stringify({ f, editado, solicitud, versionDe, guardado: new Date().toISOString() })); }catch(e){ /* sin almacenamiento */ } }, 800);
    return () => clearTimeout(t);
  }, [f, editado, solicitud, versionDe, hayContenido]);
  function limpiarBorrador(){ try{ localStorage.removeItem(LLAVE_BORRADOR); }catch(e){ /* sin almacenamiento */ } setBorrador(null); }
  function restaurarBorrador(){
    if(!borrador) return;
    setF({ ...inicial(), ...borrador.f }); setEditado(borrador.editado || { asunto: null, presentacion: null, concepto: null, servicios: null }); setSolicitud(borrador.solicitud || null); setVersionDe(borrador.versionDe || '');
    setBorrador(null); notify?.('Borrador restaurado.', 'success');
  }
  function empezarDeNuevo(){
    if(hayContenido && !window.confirm('Se borra lo que hay en el formulario para empezar una propuesta en blanco. ¿Continuar?')) return;
    setF(inicial()); setEditado({ asunto: null, presentacion: null, concepto: null, servicios: null }); setSolicitud(null); setVersionDe(''); limpiarBorrador();
  }
  // «Usar como base» / «Corregir y reenviar» (desde Propuestas enviadas): abre el formulario con los datos de esa propuesta
  function usarBase(p, { corregir }){
    const base = inicial();
    const form = p.formulario
      ? { ...base, ...p.formulario, fecha: HOY() }
      : { ...base, clienteSel: p.cliente || '', entidad: p.entidad || '', entidadCorta: p.entidadCorta || base.entidadCorta, correoPara: p.correoPara || '', tipoProceso: p.tipoProceso || base.tipoProceso, numeroProceso: p.numeroProceso || '', demandante: p.demandante || '', demandado: p.demandado || '', despacho: p.despacho || '', rol: p.rol || base.rol, fecha: HOY(),
          honorarios: Array.isArray(p.honorarios) && p.honorarios.length ? p.honorarios.map(filaDeGuardada) : base.honorarios };
    setF(form);
    setEditado(p.textosEditados && typeof p.textosEditados === 'object' ? { asunto: null, presentacion: null, concepto: null, servicios: null, ...p.textosEditados } : { asunto: null, presentacion: null, concepto: null, servicios: null });
    setVersionDe(corregir ? p.numero : '');
    setSolicitud(corregir && p.solicitudId ? { id: p.solicitudId, conversacion: p.conversacion || '', asunto: p.solicitudAsunto || '', remitenteNombre: p.solicitante || '', fecha: '' } : null);
    notify?.(corregir ? 'Formulario abierto con la propuesta ' + p.numero + ' para corregirla: al crear el correo nuevo, esa queda como «Reemplazada».' : 'Formulario abierto con los datos de la propuesta ' + p.numero + '. Cambie lo que haga falta.', 'success');
    try{ window.scrollTo({ top: 0, behavior: 'smooth' }); }catch(e){ /* sin scroll */ }
  }

  const listaClientes = useMemo(() => (clientes || []).map(c => String(c.RazonSocial || c.Nombre || '').trim()).filter(Boolean).sort((a, b) => a.localeCompare(b, 'es')), [clientes]);
  const asuntoAuto = textoAsunto({ entidad: f.entidad, rol: f.rol, vinculada: f.vinculada, tipoProceso: f.tipoProceso, numeroProceso: f.numeroProceso, demandante: f.demandante, demandado: f.demandado, despacho: f.despacho });
  const presentacionAuto = textoPresentacion({ entidad: f.entidad, rolFrase: f.rol, vinculada: f.vinculada });
  const asunto = editado.asunto ?? asuntoAuto;
  const presentacion = editado.presentacion ?? presentacionAuto;
  const concepto = editado.concepto ?? conceptoPorDefecto(f.entidadCorta);
  const servicios = editado.servicios ?? serviciosPorDefecto(f.entidadCorta);
  const totalSalarios = f.honorarios.reduce((s, h) => s + (Number(String(h.salarios).replace(',', '.')) || 0), 0);

  // Lo que recibe el generador del PDF.
  const datos = { ...f, asunto, presentacion, concepto, servicios, saludo: SALUDOS[f.tratamiento], atteNombre: f.atteNombre ? (f.tratamiento === 'Señores' ? '' : f.tratamiento + ' ') + f.atteNombre : '' };

  // Aliansalud o el grupo Colmédica: quedan llenos los datos de siempre (Dra. Yessica Bernal, su cargo y su correo). Si luego se elige otro cliente, se borran solo si siguen siendo esos mismos (no se pisa lo escrito a mano).
  function elegirCliente(valor){
    if(!valor || valor === '__otro__'){ setF(prev => ({ ...prev, clienteSel: valor })); return; }
    const pre = contactoPredeterminado(valor);
    setF(prev => {
      const eraPredeterminado = prev.atteNombre === CONTACTO_GRUPO_COLMEDICA.atteNombre;
      const base = { ...prev, clienteSel: valor, entidad: valor.toUpperCase() };
      if(pre) return { ...base, tratamiento: pre.tratamiento, atteNombre: pre.atteNombre, atteCargo: pre.atteCargo, correoPara: pre.correo, entidadCorta: pre.corta };
      return eraPredeterminado ? { ...base, atteNombre: '', atteCargo: '', correoPara: '', entidadCorta: 'la entidad' } : base;
    });
  }
  function cambiarFila(i, cambios){ setF(prev => ({ ...prev, honorarios: prev.honorarios.map((h, j) => j === i ? { ...h, ...cambios } : h) })); }
  function elegirEtapa(i, etapa){ cambiarFila(i, { etapa, frase: FRASE_ETAPA[etapa] || '' }); }
  function cambiarServicio(i, cambios){ setEditado(prev => ({ ...prev, servicios: servicios.map((s, j) => j === i ? { ...s, ...cambios } : s) })); }

  function usarSolicitud(d, m){
    const cli = listaClientes.find(n => d.entidad && n.toLowerCase().includes(String(d.entidad).split(' ')[0].toLowerCase())) || '';
    setF(prev => ({
      ...prev, clienteSel: cli || prev.clienteSel, entidad: d.entidad || prev.entidad, entidadCorta: d.entidadCorta || prev.entidadCorta, tratamiento: d.tratamiento || prev.tratamiento,
      atteNombre: d.atteNombre || prev.atteNombre, atteCargo: d.atteCargo || prev.atteCargo, correoPara: d.correoPara || prev.correoPara,
      tipoProceso: d.tipoProceso || prev.tipoProceso, numeroProceso: d.numeroProceso || prev.numeroProceso, demandante: d.demandante || prev.demandante, demandado: d.demandado || prev.demandado, despacho: d.despacho || prev.despacho, rol: d.rol || prev.rol,
    }));
    setEditado(prev => ({ ...prev, asunto: null, presentacion: null }));
    setSolicitud({ id: m.id, conversacion: m.conversacion || '', asunto: m.asunto, remitenteNombre: m.remitenteNombre || m.remitente, fecha: m.fecha });
    notify?.('Formulario llenado con la solicitud de ' + (m.remitenteNombre || m.remitente) + '. Revise los datos antes de crear el correo.', 'success');
  }
  function validar(){
    if(!String(f.entidad).trim()){ notify?.('Escribe o elige la entidad a la que va dirigida la propuesta.', 'error'); return false; }
    if(!f.honorarios.some(h => esCuotaExito(h) ? porcentajeDe(h) > 0 : Number(String(h.salarios).replace(',', '.')) > 0)){ notify?.('Agrega al menos una etapa de honorarios con su número de salarios (o una cuota de éxito con su porcentaje).', 'error'); return false; }
    return true;
  }
  async function descargar(){
    if(!validar()) return;
    setOcupado('pdf');
    try{ const nombre = await generarPropuestaPDF(datos); notify?.('Propuesta descargada: ' + nombre, 'success'); }
    catch(err){ console.error(err); notify?.('No se pudo generar el PDF: ' + mensajeError(err), 'error'); }
    finally{ setOcupado(''); }
  }
  async function verPrevia(){
    if(!validar()) return;
    setOcupado('previa');
    try{ const url = await propuestaComoURL(datos); window.open(url, '_blank', 'noopener'); }
    catch(err){ console.error(err); notify?.('No se pudo generar la vista previa: ' + mensajeError(err), 'error'); }
    finally{ setOcupado(''); }
  }
  async function crearCorreo(){
    if(!validar()) return;
    if(!getAccount()){ notify?.('El borrador se crea en el Outlook de Gerencia al iniciar sesión con Microsoft; en el modo demo no hay buzón. Puedes descargar el PDF.', 'info'); return; }
    setOcupado('correo');
    try{
      const [adjunto, firma] = await Promise.all([propuestaComoAdjunto(datos), firmaComoImagenInline('gerencia').catch(() => null)]);
      const ent = String(f.entidad).trim();
      // Copia del PDF en «Administración Lexara → ADMINISTRACION → Propuestas» con su número (PS-AAAA-NNN); el adjunto del correo lleva el mismo nombre. Si no se puede guardar la copia, el borrador igual se crea.
      let copia = null, avisoCopia = '';
      if(liveMode){
        try{
          copia = await guardarCopiaPropuesta(config, {
            cliente: ent, fechaISO: f.fecha || HOY(), bytes: bytesDeBase64(adjunto.base64),
            datos: { formulario: f, textosEditados: editado, reemplaza: versionDe || '', cliente: f.clienteSel, entidad: ent, entidadCorta: f.entidadCorta, correoPara: f.correoPara, tipoProceso: f.tipoProceso, numeroProceso: f.numeroProceso, demandante: f.demandante, demandado: f.demandado, despacho: f.despacho, rol: f.rol, honorarios: f.honorarios, solicitudId: solicitud ? solicitud.id : '', conversacion: solicitud ? solicitud.conversacion : '', solicitudAsunto: solicitud ? solicitud.asunto : '', solicitante: solicitud ? solicitud.remitenteNombre : '' },
          });
          adjunto.nombre = copia.nombre;
          if(versionDe) actualizarPropuesta(config, versionDe, { estado: 'reemplazada', reemplazadaPor: copia.numero }).catch(e => console.error(e));
          recargarPropuestas(config).catch(() => {});
        }catch(err){ console.error(err); avisoCopia = ' (No se pudo guardar la copia en Propuestas: ' + mensajeError(err) + ')'; }
      }
      const asuntoCorreo = `Propuesta de servicios profesionales – ${ent}${f.numeroProceso ? ' – proceso ' + f.numeroProceso : ''}`;
      const proceso = f.numeroProceso ? ` en el proceso ${f.tipoProceso ? f.tipoProceso.toLowerCase() + ' ' : ''}No. ${f.numeroProceso}` : '';
      const esc = t => String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
      const htmlBody = `<html><body style="font-family:Calibri,Arial,sans-serif;font-size:14px;color:#1c2624;">` +
        `<p>${esc(saludoCorreo(f.tratamiento, f.atteNombre))}</p>` +
        `<p>Adjuntamos la propuesta de prestación de servicios profesionales para la representación judicial de ${esc(ent)}${esc(proceso)}.</p>` +
        `<p>Quedamos atentos a sus comentarios.</p><p>Cordial saludo,</p>` + (firma ? firmaHtml('gerencia', 'cid:' + firma.cid) : '') + `</body></html>`;
      if(solicitud){
        // Respuesta en el MISMO hilo de la solicitud (borrador en Gerencia; conserva asunto y destinatarios, que son quien pidió y quienes iban con copia).
        try{
          const htmlAntes = htmlBody.replace(/^[\s\S]*?<body[^>]*>/i, '').replace(/<\/body>[\s\S]*$/i, '');
          const rr = await crearRespuestaBorrador({ buzon: CORREO_GERENCIA_ACCESO, mensajeId: solicitud.id, htmlAntes, imagenes: firma ? [firma] : [], adjuntos: [adjunto], categorias: ['Propuesta de servicios (borrador)'] });
          if(copia && (rr.conversationId || solicitud.conversacion)) actualizarPropuesta(config, copia.numero, { conversacion: rr.conversationId || solicitud.conversacion }).catch(e => console.error(e));
          limpiarBorrador(); setVersionDe(''); notify?.('✓ Respuesta creada en los Borradores de ' + CORREO_GERENCIA_ACCESO + ' dentro del hilo «' + solicitud.asunto + '», con la propuesta adjunta. Revísela y envíela.' + (copia ? ' Copia guardada en ADMINISTRACION/Propuestas como «' + copia.nombre + '».' : '') + avisoCopia + (rr.imagenesFallidas && rr.imagenesFallidas.length ? ' (No se pudo poner la firma como imagen.)' : ''), 'success');
          return;
        }catch(err){ console.error(err); notify?.('No se pudo crear la respuesta en el hilo (' + mensajeError(err) + '). Se crea un correo nuevo con la propuesta.', 'info'); }
      }
      const r = await crearBorradorConImagenesInline({ to: f.correoPara.trim() ? [f.correoPara.trim()] : [], subject: asuntoCorreo, htmlBody, imagenes: firma ? [firma] : [], adjuntos: [adjunto], categorias: ['Propuesta de servicios (borrador)'], buzon: CORREO_GERENCIA_ACCESO, caerAlBuzonPropio: true });
      if(copia && r.conversationId) actualizarPropuesta(config, copia.numero, { conversacion: r.conversationId }).catch(e => console.error(e));
      limpiarBorrador(); setVersionDe('');
      notify?.(r.enBuzonPropio
        ? '⚠ No pude crear el borrador en ' + CORREO_GERENCIA_ACCESO + '. Quedó en TUS Borradores con la propuesta adjunta: revísalo y cambia el «De» a Gerencia si tienes permiso.'
        : '✓ Borrador creado en los Borradores de ' + CORREO_GERENCIA_ACCESO + ' con la propuesta en PDF adjunta' + (f.correoPara.trim() ? ', dirigido a ' + f.correoPara.trim() : ' (sin destinatario: agrégalo)') + '. Revísalo y envíalo.' + (copia ? ' Copia guardada en ADMINISTRACION/Propuestas como «' + copia.nombre + '».' : '') + avisoCopia, r.enBuzonPropio ? 'info' : 'success');
    }catch(err){ console.error(err); notify?.('No se pudo crear el borrador: ' + mensajeError(err), 'error'); }
    finally{ setOcupado(''); }
  }

  const Acciones = () => (
    <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', margin: '6px 0 14px' }}>
      <IconTextButton icon="view" variant="secondary" onClick={verPrevia} disabled={!!ocupado}>{ocupado === 'previa' ? 'Preparando…' : 'Vista previa'}</IconTextButton>
      <IconTextButton icon="pdf" variant="primary" onClick={descargar} disabled={!!ocupado}>{ocupado === 'pdf' ? 'Generando…' : 'Descargar PDF'}</IconTextButton>
      <IconTextButton icon="mail" variant="primary" onClick={crearCorreo} disabled={!!ocupado}>{ocupado === 'correo' ? 'Creando borrador…' : 'Crear correo con la propuesta'}</IconTextButton>
    </div>
  );

  return (
    <div className="field-section">
      {borrador && !hayContenido && (
        <div className="rama-hist-aviso" style={{ marginBottom: 12 }}><span><strong>Hay un borrador guardado</strong> del {String(borrador.guardado || '').slice(0, 10).split('-').reverse().join('-')}{borrador.f && borrador.f.entidad ? ' (' + borrador.f.entidad + ')' : ''}: lo que había escrito antes de salir.</span>
          <button type="button" className="rama-btn rama-btn--crear" onClick={restaurarBorrador}>Restaurar</button><button type="button" className="rama-btn" onClick={limpiarBorrador}>Descartar</button></div>
      )}
      {versionDe && <div className="rama-hist-aviso" style={{ marginBottom: 12 }}><span><strong>Está corrigiendo la propuesta {versionDe}.</strong> Al crear el correo, la propuesta nueva toma su lugar y {versionDe} queda como «Reemplazada».</span><button type="button" className="rama-btn" onClick={() => setVersionDe('')}>Dejar de corregir</button></div>}
      <SolicitudesRecibidas liveMode={liveMode} notify={notify} onUsar={usarSolicitud} seleccionada={solicitud} propuestas={listaProp} config={config} canWrite={canWrite} />
      {solicitud && <div className="rama-hist-aviso" style={{ marginBottom: 12 }}><span><strong>Esta propuesta responderá al correo «{solicitud.asunto}»</strong> de {solicitud.remitenteNombre}, en el mismo hilo (como borrador). <button type="button" className="rama-mas" onClick={() => setSolicitud(null)}>no responder a ese correo, crear uno nuevo</button></span></div>}
      <PropuestasEnviadas config={config} liveMode={liveMode} notify={notify} canWrite={canWrite} clientes={clientes} onCrearProceso={onCrearProceso} onUsarBase={usarBase} />
      <p className="rama-fuente">Arma la propuesta de servicios profesionales con el modelo de la última (Aliansalud 2026-00062): carta, portafolio, honorarios por etapas, condiciones, clientes, equipo de trabajo y firma de la representante legal. Como es una propuesta, no se necesitan datos de un proceso del portal: elige el cliente de la lista o escribe otra entidad, y llena el proceso y las partes que se conozcan. Todos los textos se pueden ajustar.</p>
      {Acciones()}

      {/* La propuesta se arma sobre el papel membretado de Lexara, como si se escribiera en el Word: tres hojas (carta y proceso · servicios y honorarios · clientes, equipo y cierre). Los campos son los mismos de siempre. */}
      <div className="prop-mesa">
      <div className="prop-marco"><div className="prop-rotulo">Hoja 1 de 3 · Carta y proceso</div><div className="prop-hoja" style={{ '--membrete': `url(${membrete})` }}>
      <h4 style={{ marginTop: 22 }}>1. A quién va dirigida</h4>
      <div style={GRID}>
        <Campo etiqueta="Fecha de la carta"><input type="date" value={f.fecha} onChange={e => poner('fecha', e.target.value)} /></Campo>
        <Campo etiqueta="Cliente del portal" ayuda="Elige uno de la lista o «Otra entidad» para escribirla.">
          <select value={f.clienteSel} onChange={e => elegirCliente(e.target.value)}>
            <option value="">Selecciona…</option>
            {listaClientes.map(c => <option key={c} value={c}>{c}</option>)}
            <option value="__otro__">Otra entidad (fuera del portal)</option>
          </select>
        </Campo>
        <Campo etiqueta="Entidad (como sale en la carta)"><input type="text" value={f.entidad} onChange={e => poner('entidad', e.target.value)} placeholder="Ej. ALIANSALUD EPS" /></Campo>
        <Campo etiqueta="Cómo la llamamos en el texto" ayuda="Ej. «la EPS», «la compañía», «la entidad».">
          <input type="text" value={f.entidadCorta} onChange={e => poner('entidadCorta', e.target.value)} />
        </Campo>
        <Campo etiqueta="Tratamiento">
          <select value={f.tratamiento} onChange={e => poner('tratamiento', e.target.value)}><option>Dra.</option><option>Dr.</option><option>Señores</option></select>
        </Campo>
        <Campo etiqueta="Atención de (nombre)"><input type="text" value={f.atteNombre} onChange={e => poner('atteNombre', e.target.value)} placeholder="Ej. Yessica Paola Bernal Saavedra" /></Campo>
        <Campo etiqueta="Cargo"><input type="text" value={f.atteCargo} onChange={e => poner('atteCargo', e.target.value)} placeholder="Ej. Abogada Senior de Asuntos Judiciales y Entes de Control" /></Campo>
        <Campo etiqueta="Correo de destino (opcional)" ayuda="Solo para el borrador de correo."><input type="email" value={f.correoPara} onChange={e => poner('correoPara', e.target.value)} /></Campo>
      </div>

      <h4 style={{ marginTop: 22 }}>2. El proceso (opcional)</h4>
      <div style={GRID}>
        <Campo etiqueta="Tipo de proceso"><input type="text" list="tipos-proceso-propuesta" value={f.tipoProceso} onChange={e => poner('tipoProceso', e.target.value)} /><datalist id="tipos-proceso-propuesta">{TIPOS_PROCESO.map(t => <option key={t} value={t} />)}</datalist></Campo>
        <Campo etiqueta="Número del proceso"><input type="text" value={f.numeroProceso} onChange={e => poner('numeroProceso', e.target.value)} placeholder="Ej. 110013105006-2026-00062-00" /></Campo>
        <Campo etiqueta="Demandante"><input type="text" value={f.demandante} onChange={e => poner('demandante', e.target.value)} /></Campo>
        <Campo etiqueta="Demandado"><input type="text" value={f.demandado} onChange={e => poner('demandado', e.target.value)} /></Campo>
        <Campo etiqueta="Despacho judicial"><input type="text" value={f.despacho} onChange={e => poner('despacho', e.target.value)} placeholder="Ej. Juzgado Sexto Laboral del Circuito de Bogotá" /></Campo>
        <Campo etiqueta="Parte que representaremos">
          <select value={f.rol} onChange={e => poner('rol', e.target.value)}>{ROLES.map(r => <option key={r}>{r}</option>)}</select>
          <label style={{ display: 'flex', gap: 6, alignItems: 'center', marginTop: 6, fontSize: 13 }}><input type="checkbox" checked={f.vinculada} onChange={e => poner('vinculada', e.target.checked)} /> En caso de ser vinculada al proceso</label>
        </Campo>
      </div>
      <Campo etiqueta="Asunto" ayuda={editado.asunto !== null ? undefined : 'Se arma solo con los datos de arriba; puedes cambiarlo.'}>
        <textarea rows={3} value={asunto} onChange={e => setEditado(prev => ({ ...prev, asunto: e.target.value }))} />
        {editado.asunto !== null && <button type="button" className="rama-mas" onClick={() => setEditado(prev => ({ ...prev, asunto: null }))}>Volver al asunto automático</button>}
      </Campo>
      <Campo etiqueta="Texto de presentación" ayuda={editado.presentacion !== null ? undefined : 'Se arma solo con la entidad y la parte; puedes cambiarlo (un párrafo por línea en blanco).'}>
        <textarea rows={9} value={presentacion} onChange={e => setEditado(prev => ({ ...prev, presentacion: e.target.value }))} />
        {editado.presentacion !== null && <button type="button" className="rama-mas" onClick={() => setEditado(prev => ({ ...prev, presentacion: null }))}>Volver al texto automático</button>}
      </Campo>

      </div></div>
      <div className="prop-marco"><div className="prop-rotulo">Hoja 2 de 3 · Servicios y honorarios</div><div className="prop-hoja" style={{ '--membrete': `url(${membrete})` }}>
      <h4 style={{ marginTop: 22 }}>3. Portafolio de servicios</h4>
      {servicios.map((s, i) => (
        <div key={i} className="rama-resumen-card" style={{ marginBottom: 10 }}>
          <Campo etiqueta={`Servicio ${i + 1} (título)`}><input type="text" value={s.titulo} onChange={e => cambiarServicio(i, { titulo: e.target.value })} /></Campo>
          <Campo etiqueta="Descripción"><textarea rows={6} value={s.texto} onChange={e => cambiarServicio(i, { texto: e.target.value })} /></Campo>
          {servicios.length > 1 && <button type="button" className="rama-mas" onClick={() => setEditado(prev => ({ ...prev, servicios: servicios.filter((_, j) => j !== i) }))}>Quitar este servicio</button>}
        </div>
      ))}
      <button type="button" className="btn-secondary rama-btn" onClick={() => setEditado(prev => ({ ...prev, servicios: [...servicios, { titulo: '', texto: '' }] }))}>+ Agregar otro servicio</button>

      <h4 style={{ marginTop: 22 }}>4. Honorarios por etapas</h4>
      <p className="rama-res-suave">Las etapas son las mismas de las órdenes de compra y las facturas. Cada una lleva un número de salarios mínimos mensuales legales vigentes (puede ser 1, 1,5, 2…). Si la propuesta lleva <strong>cuota de éxito</strong>, agréguela con el botón «+ Agregar cuota de éxito (%)»: lleva un porcentaje y su frase, que puede cambiar, y en la carta sale aparte, después de los salarios.</p>
      <Campo etiqueta="Concepto de los honorarios (frase «Por …, se pagará como honorarios…»)">
        <input type="text" value={concepto} onChange={e => setEditado(prev => ({ ...prev, concepto: e.target.value }))} />
      </Campo>
      <div className="table-wrap">
        <table className="rama-tabla">
          <thead><tr><th>Etapa</th><th>Cómo se escribe en la carta</th><th style={{ width: 110 }}>Salarios o %</th><th></th></tr></thead>
          <tbody>
            {f.honorarios.map((h, i) => (
              <tr key={i}>
                <td>
                  {esCuotaExito(h)
                    ? <select value={h.etapa} onChange={e => elegirEtapa(i, e.target.value)} title="Cuota de éxito: un porcentaje en vez de salarios">{ETAPAS_CUOTA_EXITO.map(e => <option key={e} value={e}>{etiquetaEtapa(e)}</option>)}</select>
                    : <select value={ETAPAS_POR_SALARIOS.includes(h.etapa) ? h.etapa : ''} onChange={e => elegirEtapa(i, e.target.value)}>
                        <option value="">Otra (escribir)</option>
                        {ETAPAS_POR_SALARIOS.map(e => <option key={e} value={e}>{etiquetaEtapa(e)}</option>)}
                      </select>}
                </td>
                <td><input type="text" value={h.frase} onChange={e => cambiarFila(i, { frase: e.target.value })} placeholder="Ej. con la entrega del poder" style={{ width: '100%' }} /></td>
                <td>{esCuotaExito(h)
                  ? <><input type="number" min="0" max="100" step="0.5" value={h.porcentaje ?? ''} onChange={e => cambiarFila(i, { porcentaje: e.target.value })} style={{ width: 70 }} aria-label="Porcentaje de la cuota de éxito" /> %</>
                  : <input type="number" min="0" step="0.5" value={h.salarios} onChange={e => cambiarFila(i, { salarios: e.target.value })} style={{ width: 90 }} />}</td>
                <td><button type="button" className="rama-mas" onClick={() => setF(prev => ({ ...prev, honorarios: prev.honorarios.filter((_, j) => j !== i) }))}>Quitar</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div style={{ display: 'flex', gap: 14, alignItems: 'center', flexWrap: 'wrap', margin: '8px 0' }}>
        <button type="button" className="btn-secondary rama-btn" onClick={() => setF(prev => ({ ...prev, honorarios: [...prev.honorarios, filaHonorarios('Contestacion', 1)] }))}>+ Agregar etapa</button>
        <button type="button" className="btn-secondary rama-btn" onClick={() => setF(prev => ({ ...prev, honorarios: [...prev.honorarios, filaCuotaExito('% Por Sentencia', 10)] }))} title="Agrega una etapa con un porcentaje (cuota de éxito) en vez de salarios mínimos">+ Agregar cuota de éxito (%)</button>
        <strong>Total: {totalSalarios > 0 ? textoSalarios(totalSalarios, true) : '—'}</strong>
      </div>
      {(() => {
        const eq = totalSalarios > 0 ? pesosDeSalarios(totalSalarios, f.fecha, parametros) : null;
        const sug = honorariosSugeridos(listaProp, [f.entidad, f.clienteSel]);
        return (
          <>
            {eq && <p className="rama-res-suave" style={{ margin: '0 0 8px' }}>≈ <strong>{pesos(eq.pesos)}</strong> con el salario mínimo de {eq.anio} ({pesos(eq.valor)}). Es solo una referencia para usted: la carta va en salarios mínimos.</p>}
            {sug && !mismosHonorarios(sug.honorarios, f.honorarios) && (
              <div className="rama-hist-aviso" style={{ marginBottom: 10 }}>
                <span>A <strong>{String(f.entidad || f.clienteSel).trim()}</strong> ya se le propuso en <strong>{sug.p.etiqueta || sug.p.numero}</strong>{sug.p.estado === 'aceptada' || sug.p.estado === 'proceso-creado' ? ' (aceptada)' : ''}: {sug.honorarios.map(h => etiquetaEtapa(h.etapa) + ' ' + valorHonorarioTexto(h)).join(' · ')}.</span>
                <button type="button" className="rama-btn" onClick={() => setF(prev => ({ ...prev, honorarios: sug.honorarios.map(filaDeGuardada) }))}>Usar estos honorarios</button>
              </div>
            )}
          </>
        );
      })()}
      <label style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 13.5, marginBottom: 10 }}>
        <input type="checkbox" checked={f.cambioCompetencia} onChange={e => poner('cambioCompetencia', e.target.checked)} />
        Incluir el cobro adicional si el proceso cambia de competencia o de jurisdicción:
        <input type="number" min="0" step="0.5" value={f.cambioCompetenciaSalarios} onChange={e => poner('cambioCompetenciaSalarios', e.target.value)} style={{ width: 70 }} /> salario(s)
      </label>
      <Campo etiqueta="Condiciones contractuales (una por línea)"><textarea rows={7} value={f.condiciones} onChange={e => poner('condiciones', e.target.value)} /></Campo>

      </div></div>
      <div className="prop-marco"><div className="prop-rotulo">Hoja 3 de 3 · Clientes, equipo y cierre</div><div className="prop-hoja" style={{ '--membrete': `url(${membrete})` }}>
      <h4 style={{ marginTop: 22 }}>5. Nuestros clientes</h4>
      <Campo etiqueta="Una entidad por línea"><textarea rows={7} value={f.clientes} onChange={e => poner('clientes', e.target.value)} /></Campo>

      <h4 style={{ marginTop: 22 }}>6. Nuestro equipo de trabajo</h4>
      <p className="rama-res-suave">Los perfiles de la casa son los de la página web de Lexara; los externos quedan como en la última propuesta. Marca quién va en esta carta.</p>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: 6, marginBottom: 12 }}>
        {EQUIPO_LEXARA.map(m => (
          <label key={m.id} style={{ display: 'flex', gap: 8, alignItems: 'flex-start', fontSize: 13.5 }}>
            <input type="checkbox" checked={!!f.equipo[m.id]} onChange={e => setF(prev => ({ ...prev, equipo: { ...prev.equipo, [m.id]: e.target.checked } }))} style={{ marginTop: 3 }} />
            <span><strong>{m.nombre}</strong> – {m.cargo}{m.externo ? <span className="rama-res-suave"> (externo)</span> : ''}</span>
          </label>
        ))}
      </div>

      <h4 style={{ marginTop: 22 }}>7. Cierre</h4>
      <Campo etiqueta="Texto de cierre (antes de «Cordial saludo» y la firma de la representante legal)"><textarea rows={4} value={f.cierre} onChange={e => poner('cierre', e.target.value)} /></Campo>

      </div></div>
      </div>

      <div className="prop-acciones-fijas">{Acciones()}{hayContenido && <button type="button" className="rama-btn" onClick={empezarDeNuevo} title="Borra el formulario para empezar una propuesta en blanco">Empezar de nuevo</button>}</div>
    </div>
  );
}

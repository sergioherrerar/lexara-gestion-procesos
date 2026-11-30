import { useEffect, useMemo, useRef, useState } from 'react';
import { leerCorreosBandeja, leerCuerpoCorreo, leerAdjuntosCorreo, crearBorradorReenvioCorreo, mensajeError, getAccount } from '../lib/graph';
import { ModalCrearDesdeRama, Ico } from './RamaJudicialTab';
import ProcesarCorreoModal from './ProcesarCorreoModal';
import AsignarCorreoModal from './AsignarCorreoModal';
import { CORREO_GERENCIA_ACCESO } from '../lib/solicitudAccesoExpediente';
import { audienciaRegistrada, TIPOS_CORREO } from '../lib/ramaResumen';
import { esDeDespacho, esReenviadoDeCliente, isoBogota, esAlertaDeSharePoint, clasificarMensajes, esAvisable, avisoDeFila, terminoDeCorreo, leerEstadosCorreos, marcarCorreo, leerAsignacionesCorreos, asignarCorreo, leerAvisosCorreos, guardarAvisosCorreos } from '../lib/correosDespachos';
import { generarExcelCorreos } from '../lib/correosDespachosExcel';

// «Correo de despachos» (2026-11-24, fase 1 de las novedades por correo): los despachos escriben al correo de la apoderada y una regla de Hotmail reenvía todo lo de
// @cendoj.ramajudicial.gov.co a Gerencia. Aquí se LEE esa bandeja (solo lectura: no marca como leído, no mueve ni borra), se identifica de qué proceso del portal habla
// cada correo y de qué clase es (auto, audiencia, traslado…). Todavía no crea nada en el portal: es para comprobar que la lectura y el cruce funcionan.
function hoyMenos(dias){ const d = new Date(); d.setDate(d.getDate() - dias); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; }
function fechaHora(iso){
  if(!iso) return '';
  try{ return new Date(iso).toLocaleString('es-CO', { timeZone: 'America/Bogota', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: true }); }catch(e){ return String(iso).slice(0, 16); }
}
function dma(iso){ const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso || ''); return m ? `${m[3]}-${m[2]}-${m[1]}` : ''; }
const COLOR_TIPO = { audiencia: 'naranja', desistimiento: 'naranja', sentencia: 'rojo', traslado: 'naranja', auto: 'verde', oficio: 'verde', notificacion: 'gris', acuse: 'gris', otro: 'gris' };

// Por qué el correo apunta a ese proceso del portal (para entender los casos en que apunta a más de uno).
function motivoCruce(p, c21s){
  const dig = v => String(v || '').split(/\s+/).map(s => s.replace(/\D/g, '')).filter(d => d.length >= 21).map(d => d.slice(0, 21));
  if(dig(p.NoCompleto).some(n => c21s.includes(n))) return 'por el No. completo';
  if(dig(p.HistoricoNumerosCompletos).some(n => c21s.includes(n))) return 'por el Histórico de números';
  return 'por el número corto';
}

// Ejemplo para el modo demo (no hay buzón): tres correos inventados con radicados de los procesos de ejemplo.
function ejemploDemo(){
  const ahora = new Date().toISOString();
  return [
    { id: 'demo-1', asunto: 'PROCESO: 05001233300020240030000 AUDIENCIA DESPACHO: Tribunal Administrativo de Ejemplo', remitente: 'secretaria@cendoj.ramajudicial.gov.co', remitenteNombre: 'Tribunal Administrativo de Ejemplo', fecha: ahora, resumen: 'Se fija audiencia inicial para el 15 de diciembre de 2026 a las 9:30 a. m. de manera virtual por Microsoft Teams.', tieneAdjuntos: true, leido: false, enlace: '' },
    { id: 'demo-2', asunto: '*NOTIFICACION* AUTO REQUIERE 11001310500820240010000', remitente: 'j08lctobta@cendoj.ramajudicial.gov.co', remitenteNombre: 'Juzgado 08 Laboral del Circuito', fecha: ahora, resumen: 'Se corre traslado por el término de 3 días hábiles.', tieneAdjuntos: true, leido: false, enlace: '' },
    { id: 'demo-4', asunto: 'AUTO ADMITE DEMANDA RAD 05001-31-05-099-2024-00555-00', remitente: 'j99lctomed@cendoj.ramajudicial.gov.co', remitenteNombre: 'Juzgado 99 Laboral del Circuito', fecha: ahora, resumen: 'Auto que admite la demanda; su número de proceso no está en el portal (sirve para probar «Asignar a un proceso»).', tieneAdjuntos: false, leido: false, enlace: '' },
    { id: 'demo-3', asunto: 'Acuse de recibo de radicación de memorial', remitente: 'notificaciones@samai.consejodeestado.gov.co', remitenteNombre: 'Notificaciones SAMAI', fecha: ahora, resumen: 'Acuse de recibo de radicación de memorial.', tieneAdjuntos: false, leido: true, enlace: '' },
  ];
}


const diasEntre = (aISO, bISO) => { const f = s => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s || ''); return m ? Date.UTC(+m[1], +m[2] - 1, +m[3]) : null; }; const x = f(aISO), y = f(bISO); return x == null || y == null ? null : Math.round((y - x) / 86400000); };
const CARPETAS = [['inbox', 'Bandeja de entrada'], ['junkemail', 'Correo no deseado'], ['archive', 'Archivo'], ['todas', 'Todas las carpetas']];
// Qué tan urgente es un correo (menor = primero): audiencia en 3 días o menos, sentencia, término o traslado, otra audiencia, lo importante y lo demás.
function rangoUrgencia(f, hoy){
  const a = f.cls.audiencia;
  if(a && !a.cancelada){ const d = diasEntre(hoy, a.fecha); if(d != null && d <= 3) return 0; }
  if(f.cls.tipo === 'sentencia') return 1;
  if(f.cls.terminoDias > 0 || f.cls.tipo === 'traslado') return 2;
  if(a) return 3;
  return f.cls.importante ? 4 : 5;
}
function vistaGuardada(){ try{ return localStorage.getItem('lexara.correos.vista') === 'tabla' ? 'tabla' : 'tarjetas'; }catch(e){ return 'tarjetas'; } }

export default function CorreosDespachosTab({ onAnotarHistorico, config, miNombre, procesos, liveMode, notify, canWrite, tiposAccion, colaboradores, audiencias, terminos, onCrearAudiencia, onCrearTermino, onCreateTipoTermino }){
  const [buzon, setBuzon] = useState(CORREO_GERENCIA_ACCESO || 'gerencia@lexaraabogados.com');
  const [desde, setDesde] = useState(hoyMenos(7));
  const [carpeta, setCarpeta] = useState('inbox');
  const [mensajes, setMensajes] = useState(null);
  const [cargando, setCargando] = useState(false);
  const [error, setError] = useState('');
  const [avisoLectura, setAvisoLectura] = useState('');
  const [filtro, setFiltro] = useState('despachos');
  const [vista, setVista] = useState(vistaGuardada);
  const [adjuntosDe, setAdjuntosDe] = useState({});   // id del correo -> nombres de sus adjuntos (el auto suele venir adjunto)
  const [cuerpos, setCuerpos] = useState({});   // id del correo -> texto completo (solo de los correos de despachos; la vista previa trae 255 caracteres)
  const [crear, setCrear] = useState(null);   // { tipo, proceso, act, inicial, origen:'correo' }: ventana de crear audiencia/término
  const puedeCrear = !!(canWrite && onCrearAudiencia && onCrearTermino);
  const [estados, setEstados] = useState({});           // id del correo -> { estado: 'atendido'|'descartado', por, cuando } (compartido con todo el equipo, en SharePoint)
  const [asignaciones, setAsignaciones] = useState({});  // id del correo -> { proceso, por, cuando }: correos asignados a mano a un proceso
  const [verAtendidos, setVerAtendidos] = useState(false);
  const [marcando, setMarcando] = useState(null);
  const [cuerposListos, setCuerposListos] = useState(false);
  const [procesar, setProcesar] = useState(null);   // { f, proceso }: ventana «Procesar correo»
  const [asignar, setAsignar] = useState(null);     // f: ventana «Asignar a un proceso»
  const [reenviando, setReenviando] = useState(null);
  const [generandoExcel, setGenerandoExcel] = useState(false);

  // auto = lectura al abrir la pestaña: va sin ventanitas (si falta el permiso de correo, queda el botón «Leer correo de Gerencia»).
  async function leer(auto = false){
    setCargando(true); setError(''); setAvisoLectura('');
    try{
      const lista = liveMode ? await leerCorreosBandeja(buzon, desde, 300, auto === true, carpeta) : ejemploDemo();
      setMensajes(lista);
      setCuerpos({}); setAdjuntosDe({}); setCuerposListos(false);
      if(liveMode && config){
        leerEstadosCorreos(config).then(setEstados).catch(() => {});
        leerAsignacionesCorreos(config).then(setAsignaciones).catch(() => {});
      }
      const avisos = [];
      if(liveMode && lista.length >= 300) avisos.push('Se leyeron 300 correos, que es el tope: puede haber más. Acorte el rango («Desde») para no dejar correos por fuera.');
      if(liveMode){
        // Texto completo solo de los que parecen de un despacho y no son acuses (máx. 40; de a 4 a la vez): ahí viene la fecha de la audiencia o los días del término.
        const todosCandidatos = lista.filter(m => !/^(respuesta automatica|automatic reply|delivered|entregado)/i.test(m.asunto) && (esDeDespacho(m) || esReenviadoDeCliente(m, m.asunto + ' ' + m.resumen)));
        const candidatos = todosCandidatos.slice(0, 40);
        if(todosCandidatos.length > 40) avisos.push('Solo se leyó el texto completo de los 40 correos de despachos más recientes (hay ' + todosCandidatos.length + '): en los demás la audiencia o el término no se detecta. Acorte el rango de fechas.');
        (async () => {
          for(let i = 0; i < candidatos.length; i += 4){
            const grupo = candidatos.slice(i, i + 4);
            const [textos, adjuntos] = await Promise.all([Promise.all(grupo.map(m => leerCuerpoCorreo(buzon, m.id))), Promise.all(grupo.map(m => m.tieneAdjuntos ? leerAdjuntosCorreo(buzon, m.id) : Promise.resolve([])))]);
            setCuerpos(prev => { const n = { ...prev }; grupo.forEach((m, k) => { if(textos[k]) n[m.id] = textos[k]; }); return n; });
            setAdjuntosDe(prev => { const n = { ...prev }; grupo.forEach((m, k) => { if(adjuntos[k] && adjuntos[k].length) n[m.id] = adjuntos[k]; }); return n; });
          }
          setCuerposListos(true);
        })();
      }
      setAvisoLectura(avisos.join(' '));
      const nAlertas = lista.filter(esAlertaDeSharePoint).length;
      if(auto !== true) notify?.(liveMode ? `Se leyeron ${lista.length - nAlertas} correos de ${buzon} (solo lectura)${nAlertas ? ' · se dejaron por fuera ' + nAlertas + ' avisos de SharePoint de nuestras propias Audiencias y Términos' : ''}.` : 'Modo demo: correos de ejemplo (no hay buzón real).', 'success');
    }catch(err){
      console.error(err);
      setError(mensajeError(err));
    }finally{ setCargando(false); }
  }

  const filas = useMemo(() => clasificarMensajes(mensajes, procesos, cuerpos, adjuntosDe, asignaciones), [mensajes, procesos, cuerpos, adjuntosDe, asignaciones]);

  // Al abrir la pestaña (con sesión real) lee el correo solo, y cuando termina de leer los textos completos renueva los avisos de la campana.
  useEffect(() => { if(liveMode) leer(true); }, []);   // eslint-disable-line react-hooks/exhaustive-deps
  const filasRef = useRef(filas); filasRef.current = filas;
  useEffect(() => {
    if(!liveMode || !config || !cuerposListos) return;
    const nuevos = filasRef.current.filter(esAvisable).map(avisoDeFila);
    leerAvisosCorreos(config).then(c => guardarAvisosCorreos(config, nuevos, c ? c.avisos : [])).catch(() => {});
  }, [cuerposListos]);   // eslint-disable-line react-hooks/exhaustive-deps
  function cambiarVista(v){ setVista(v); try{ localStorage.setItem('lexara.correos.vista', v); }catch(e){ /* sin almacenamiento */ } }
  async function marcar(f, estado){
    setMarcando(f.id);
    setEstados(prev => { const n = { ...prev }; if(estado) n[f.id] = { estado, por: miNombre || '', cuando: new Date().toISOString() }; else delete n[f.id]; return n; });
    try{ if(liveMode && config) await marcarCorreo(config, f.id, estado, miNombre); }
    catch(err){ notify?.('Se marcó en esta sesión, pero no se pudo guardar para el equipo: ' + mensajeError(err), 'info'); }
    finally{ setMarcando(null); }
  }
  // Asignar a mano un correo a un proceso (o quitar la asignación): queda guardado para todo el equipo.
  async function asignarAProceso(f, p){
    setAsignaciones(prev => { const n = { ...prev }; if(p) n[f.id] = { proceso: p.id, por: miNombre || '', cuando: new Date().toISOString() }; else delete n[f.id]; return n; });
    try{
      if(liveMode && config) await asignarCorreo(config, f.id, p ? p.id : null, miNombre);
      notify?.(p ? 'Correo asignado al proceso ' + (p.Radicado || p.NoCompleto) + '.' : 'Asignación quitada.', 'success');
    }catch(err){ notify?.('Se asignó en esta sesión, pero no se pudo guardar para el equipo: ' + mensajeError(err), 'info'); }
    setAsignar(null);
  }
  // Borrador de reenvío al cliente: queda en Borradores del buzón, SIN destinatario y sin enviar; la persona lo revisa y lo manda.
  async function reenviarAlCliente(f){
    if(!liveMode){ notify?.('En el modo demo no hay buzón: el reenvío solo se puede preparar con sesión real.', 'info'); return; }
    const p = f.procesos[0];
    setReenviando(f.id);
    try{
      await crearBorradorReenvioCorreo(buzon, f.id, 'Cordial saludo,\n\nReenviamos la notificación del despacho del proceso ' + (p ? (p.Radicado || p.NoCompleto) : '') + ' para su conocimiento.\n\nQuedamos atentos a cualquier inquietud.');
      notify?.('Borrador de reenvío creado en los Borradores de ' + buzon + ', sin destinatario y sin enviar. Ábralo, agregue el correo del cliente, revíselo y envíelo.', 'success');
    }catch(err){ notify?.('No se pudo crear el borrador: ' + mensajeError(err), 'error'); }
    finally{ setReenviando(null); }
  }
  async function descargarExcel(){
    setGenerandoExcel(true);
    try{
      const d = new Date();
      await generarExcelCorreos('Correos de despachos ' + d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'), { filas: filas.filter(f => f.despacho || f.procesos.length), estados, textoTermino: f => terminoDeCorreo(f).nota });
      notify?.('Excel de Correos de despachos generado: cada correo y el resumen por proceso.', 'success');
    }catch(err){ console.error(err); notify?.('No se pudo generar el Excel: ' + mensajeError(err), 'error'); }
    finally{ setGenerandoExcel(false); }
  }
  const activas = useMemo(() => (verAtendidos ? filas : filas.filter(f => !estados[f.id])), [filas, estados, verAtendidos]);
  const nMarcadas = filas.filter(f => estados[f.id]).length;

  function abrirCrear(tipo, f, proceso){
    const recibido = isoBogota(f.fecha);
    const act = { actuacion: f.asunto.replace(/\s+/g, ' ').trim(), fecha: recibido };
    let inicial;
    if(tipo === 'audiencias'){
      inicial = { fecha: f.cls.audiencia.fecha, hora: f.cls.audiencia.hora || '', observacion: ('Correo del despacho ' + dma(recibido) + ' · ' + act.actuacion + (f.cls.audiencia.modalidad ? ' — ' + f.cls.audiencia.modalidad : '')).slice(0, 250), textoSugerencia: f.cls.audiencia.tipo || act.actuacion };
    }else{
      // Término desde el envío del despacho con el horario hábil (ver terminoDeCorreo): si llegó tarde o en día no hábil, se toma como notificado el siguiente día hábil.
      const t = terminoDeCorreo(f);
      inicial = { fecha: t.fecha, diasHabiles: t.diasHabiles, observacion: ('Correo del despacho ' + dma(recibido) + ' · ' + act.actuacion + ' — término de ' + t.nota).slice(0, 250), textoSugerencia: act.actuacion };
    }
    setCrear({ tipo, proceso, act, inicial, origen: 'correo' });
  }

  const hoy = hoyMenos(0);
  const conteo = useMemo(() => ({
    todos: activas.length,
    despachos: activas.filter(f => f.despacho && !f.cls.ruido).length,
    conProceso: activas.filter(f => f.procesos.length).length,
    sinProceso: activas.filter(f => f.despacho && !f.cls.ruido && !f.procesos.length).length,
    importantes: activas.filter(f => f.cls.importante).length,
    acuses: activas.filter(f => f.cls.ruido).length,
    aud: activas.filter(f => f.despacho && !f.cls.ruido && f.cls.audiencia && !f.cls.audiencia.cancelada).length,
    ter: activas.filter(f => f.despacho && !f.cls.ruido && (f.cls.terminoDias > 0 || f.cls.tipo === 'traslado')).length,
    sen: activas.filter(f => f.despacho && !f.cls.ruido && f.cls.tipo === 'sentencia').length,
    des: activas.filter(f => f.despacho && !f.cls.ruido && f.cls.tipo === 'desistimiento').length,
  }), [activas]);
  const visibles = activas.filter(f => ({
    todos: true, despachos: f.despacho && !f.cls.ruido, conProceso: f.procesos.length > 0, sinProceso: f.despacho && !f.cls.ruido && !f.procesos.length, importantes: f.cls.importante, acuses: f.cls.ruido,
    aud: f.despacho && !f.cls.ruido && f.cls.audiencia && !f.cls.audiencia.cancelada, ter: f.despacho && !f.cls.ruido && (f.cls.terminoDias > 0 || f.cls.tipo === 'traslado'),
    sen: f.despacho && !f.cls.ruido && f.cls.tipo === 'sentencia', des: f.despacho && !f.cls.ruido && f.cls.tipo === 'desistimiento',
  }[filtro])).slice().sort((a, b) => rangoUrgencia(a, hoy) - rangoUrgencia(b, hoy) || String(b.fecha).localeCompare(String(a.fecha)));
  const FILTROS = [['despachos', 'Correos de despachos'], ['importantes', 'Importantes'], ['conProceso', 'Con proceso del portal'], ['sinProceso', 'Sin proceso'], ['acuses', 'Acuses y automáticos'], ['todos', 'Todos']];
  const FRANJA = [['aud', 'Audiencias', 'naranja'], ['ter', 'Traslados y términos', 'naranja'], ['sen', 'Sentencias', 'rojo'], ['des', 'Desistimientos', 'naranja'], ['sinProceso', 'Sin proceso', 'gris']];

  // ---- piezas que se repiten en la vista de tarjetas y en la de tabla
  const procesosDe = f => (f.procesos.length
    ? f.procesos.map(p => <div key={p.id}><strong>{p.Radicado || p.NoCompleto}</strong><br /><span className="rama-res-suave">{p.Cliente || ''}{f.asignado ? ' · asignado a mano' : (f.procesos.length > 1 ? ' · coincide ' + motivoCruce(p, f.rad.c21) : '')}</span></div>)
    : (f.despacho && !f.cls.ruido ? <span className="rama-res-alerta">No encontré el proceso{f.rad.c21.length ? ' (radicado ' + f.rad.c21[0] + '…)' : ' (sin radicado)'}</span> : '—'));
  const detectadoDe = f => (
    <>
      {f.cls.audiencia && <div>Audiencia{f.cls.audiencia.cancelada ? ' (cancelada)' : ''}: <strong>{dma(f.cls.audiencia.fecha)}{f.cls.audiencia.hora ? ' ' + f.cls.audiencia.hora : ''}</strong><br /><span className="rama-res-suave">{[f.cls.audiencia.tipo, f.cls.audiencia.modalidad].filter(Boolean).join(' · ')}</span></div>}
      {f.cls.terminoDias > 0 && (() => { const t = terminoDeCorreo(f); return <div>Término: <strong>{t.nota}</strong><br /><span className="rama-res-suave">según el texto; verifique en el auto</span></div>; })()}
    </>
  );
  const accionesDe = f => (
    <>
      {estados[f.id]
        ? <div className="rama-estado-correo"><span className="badge badge-gris">{estados[f.id].estado === 'descartado' ? 'Descartado' : 'Atendido'}{estados[f.id].por ? ' por ' + estados[f.id].por : ''}</span> <button type="button" className="rama-btn" onClick={() => marcar(f, null)} disabled={marcando === f.id} title="Vuelve a mostrarlo como pendiente">Reabrir</button></div>
        : (!f.cls.ruido && <div className="rama-estado-correo">
            {canWrite && f.procesos.length > 0 && <button type="button" className="rama-btn rama-btn--crear" onClick={() => setProcesar({ f, proceso: f.procesos[0] })} title="En un solo paso: anota el correo en el Histórico del proceso, guarda sus adjuntos en Digitales y lo marca como atendido">Procesar{f.procesos.length > 1 ? ' (' + (f.procesos[0].Radicado || '') + ')' : ''}</button>}
            <button type="button" className="rama-btn" onClick={() => marcar(f, 'atendido')} disabled={marcando === f.id} title="Ya se gestionó este correo: se oculta para todo el equipo y deja de avisar en la campana">Atendido</button>
            <button type="button" className="rama-btn" onClick={() => marcar(f, 'descartado')} disabled={marcando === f.id} title="No requiere nada (por ejemplo, no es de un proceso nuestro): se oculta para todo el equipo">Descartar</button>
          </div>)}
      {canWrite && !f.cls.ruido && f.despacho && !f.procesos.length && <button type="button" className="rama-btn" onClick={() => setAsignar(f)} title="Busca el proceso a mano cuando el radicado del correo no se reconoce">Asignar a un proceso</button>}
      {f.asignado && <button type="button" className="rama-btn" onClick={() => asignarAProceso(f, null)} title="Quita la asignación hecha a mano">Quitar asignación</button>}
      {puedeCrear && !f.cls.ruido && f.procesos.map(p => {
        const mias = (audiencias || []).filter(r => String(r.Proceso) === String(p.id));
        const etiqueta = f.procesos.length > 1 ? ' (' + (p.Radicado || p.NoCompleto) + ')' : '';
        return (
          <div key={p.id}>
            {f.cls.audiencia && !f.cls.audiencia.cancelada && (audienciaRegistrada(f.cls.audiencia, mias)
              ? <span className="rama-res-ok">Ya está en Audiencias del portal{etiqueta}</span>
              : <button type="button" className="rama-btn rama-btn--crear" onClick={() => abrirCrear('audiencias', f, p)} title="Abre el formulario de Audiencias con la fecha y hora de este correo; no guarda hasta «Agregar»"><Ico n="mas" />Crear audiencia{etiqueta}</button>)}
            {f.cls.terminoDias > 0 && <button type="button" className="rama-btn rama-btn--crear" onClick={() => abrirCrear('terminos', f, p)} title="Abre el formulario de Términos con la fecha en que se toma como notificado (horario hábil) y los días del texto; no guarda hasta «Agregar»"><Ico n="mas" />Crear término{etiqueta}</button>}
          </div>
        );
      })}
      {canWrite && !f.cls.ruido && f.procesos.length > 0 && <button type="button" className="rama-btn" onClick={() => reenviarAlCliente(f)} disabled={reenviando === f.id} title="Crea en los Borradores un reenvío de este correo con un saludo, SIN destinatario y sin enviarlo: usted lo revisa y lo manda">{reenviando === f.id ? 'Creando…' : 'Reenviar al cliente (borrador)'}</button>}
      {f.enlace && <a className="btn-secondary rama-btn" href={f.enlace} target="_blank" rel="noopener noreferrer">Abrir correo</a>}
    </>
  );
  const claseFila = f => (f.cls.ruido ? 'rama-tramite' : (f.cls.importante ? 'rama-importante' : '')) + (estados[f.id] ? ' rama-atendido' : '');

  return (
    <div className="field-section">
      <p className="rama-fuente">Aquí aparecen los correos que los juzgados y despachos envían a nuestro correo de notificaciones (Gerencia). El portal los lee, dice de qué proceso es cada uno y de qué se trata (auto, audiencia, traslado…). <strong>Solo lee: no borra, no mueve ni cambia nada del correo.</strong> Con «Procesar» anota el correo en el Histórico y guarda sus adjuntos; cuando trae una audiencia o un término, aparece el botón para abrir el formulario ya lleno; <strong>no se guarda ninguna audiencia ni término hasta que usted presione «Agregar»</strong>.</p>
      <div className="rama-fechas">
        <label>Buzón <input type="text" value={buzon} onChange={e => setBuzon(e.target.value)} style={{ minWidth: 260 }} /></label>
        <label>Carpeta <select value={carpeta} onChange={e => setCarpeta(e.target.value)}>{CARPETAS.map(([v, n]) => <option key={v} value={v}>{n}</option>)}</select></label>
        <label>Desde <input type="date" value={desde} onChange={e => setDesde(e.target.value)} /></label>
        <button type="button" className="btn-primary rama-btn" onClick={() => leer(false)} disabled={cargando}>{cargando ? 'Leyendo…' : (liveMode ? (mensajes ? 'Volver a leer' : 'Leer correo de Gerencia') : 'Ver ejemplo (modo demo)')}</button>
        {mensajes && <button type="button" className="btn-secondary rama-btn" onClick={descargarExcel} disabled={generandoExcel} title="Descarga un Excel con cada correo (clase, proceso, lo detectado y su estado) y el resumen por proceso">{generandoExcel ? 'Generando…' : 'Excel'}</button>}
      </div>
      {error && <div className="rama-error" role="alert"><strong>No se pudo leer el correo de Gerencia.</strong> {/403|404|Access is denied/i.test(error) ? 'La cuenta con la que inició sesión no tiene permiso de lectura sobre ese buzón: pídale al administrador de Microsoft 365 que se lo dé (buzón de Gerencia → permiso «Leer y administrar»), o inicie sesión con una cuenta que ya lo tenga.' : 'Intente de nuevo en un momento; si sigue igual, avise a Soporte.'}<br /><span className="rama-res-suave">Detalle técnico: {error}</span></div>}
      {avisoLectura && <div className="rama-hist-aviso" role="status"><span>{avisoLectura}</span></div>}
      {mensajes && (
        <>
          <div className="correo-franja" role="group" aria-label="Resumen de lo pendiente">
            {FRANJA.map(([id, nombre, color]) => (
              <button key={id} type="button" className={'correo-franja-item correo-franja-item--' + color + (filtro === id ? ' activo' : '') + (conteo[id] ? '' : ' vacio')} aria-pressed={filtro === id} onClick={() => setFiltro(filtro === id ? 'despachos' : id)} title={'Ver solo: ' + nombre}>
                <strong>{conteo[id]}</strong><span>{nombre}</span>
              </button>
            ))}
          </div>
          <div className="rama-chips" role="group" aria-label="Filtrar los correos">
            {FILTROS.map(([id, nombre]) => <button key={id} type="button" className={'rama-chip' + (filtro === id ? ' activo' : '')} aria-pressed={filtro === id} onClick={() => setFiltro(id)}>{nombre} <span>{conteo[id]}</span></button>)}
            <span className="correo-vista" role="group" aria-label="Forma de ver los correos">
              <button type="button" className={'rama-chip' + (vista === 'tarjetas' ? ' activo' : '')} aria-pressed={vista === 'tarjetas'} onClick={() => cambiarVista('tarjetas')}>Tarjetas</button>
              <button type="button" className={'rama-chip' + (vista === 'tabla' ? ' activo' : '')} aria-pressed={vista === 'tabla'} onClick={() => cambiarVista('tabla')}>Tabla</button>
            </span>
          </div>
          {nMarcadas > 0 && <label className="rama-ver-atendidos"><input type="checkbox" checked={verAtendidos} onChange={e => setVerAtendidos(e.target.checked)} /> Ver atendidos y descartados ({nMarcadas})</label>}
          {liveMode && mensajes.length === 0 && <div className="rama-hist-aviso"><span><strong>Todavía no hay correos para mostrar.</strong> Puede ser que aún no haya llegado ninguno desde que se activó el reenvío, o que el rango de fechas sea muy corto: pruebe con una fecha «Desde» más antigua. (Sesión: {getAccount()?.username || '—'}.) Si sabe que un despacho ya escribió y no aparece, avise a Soporte.</span></div>}
          {visibles.length === 0 ? <div className="empty-state empty-state-compact">No hay correos en esta vista.</div> : (vista === 'tarjetas' ? (
            <div className="correo-tarjetas">
              {visibles.map(f => (
                <article key={f.id} className={'correo-tarjeta ' + claseFila(f)}>
                  <div className="correo-tarjeta-cab">
                    <span className={'badge badge-' + (COLOR_TIPO[f.cls.tipo] || 'gris')}>{TIPOS_CORREO[f.cls.tipo]}</span>
                    {f.via === 'cliente' && <span className="badge badge-naranja">Reenviado por el cliente</span>}
                    <span className="rama-fecha">{fechaHora(f.fecha)}</span>
                  </div>
                  <h5 className="correo-tarjeta-asunto">{f.asunto}</h5>
                  <p className="rama-res-suave" style={{ margin: 0 }}>De: {f.remitenteNombre || f.remitente}{f.tieneAdjuntos ? ' 📎' : ''}</p>
                  {f.adjuntos.length > 0 && <p className="rama-res-suave" style={{ margin: 0 }}>📎 {f.adjuntos.slice(0, 4).join(' · ')}{f.adjuntos.length > 4 ? ' · +' + (f.adjuntos.length - 4) : ''}</p>}
                  <div className="correo-tarjeta-proceso">{procesosDe(f)}</div>
                  {(f.cls.audiencia || f.cls.terminoDias > 0) && <div className="correo-tarjeta-detectado">{detectadoDe(f)}</div>}
                  <p className="rama-res-suave correo-tarjeta-resumen">{f.resumen.slice(0, 200)}{f.resumen.length > 200 ? '…' : ''}</p>
                  <div className="correo-tarjeta-acciones">{accionesDe(f)}</div>
                </article>
              ))}
            </div>
          ) : (
            <div className="table-wrap">
              <table className="rama-tabla">
                <thead><tr><th>Recibido</th><th>De</th><th>Asunto</th><th>Proceso del portal</th><th>Clase</th><th>Detectado</th><th></th></tr></thead>
                <tbody>
                  {visibles.map(f => (
                    <tr key={f.id} className={claseFila(f)}>
                      <td className="rama-fecha">{fechaHora(f.fecha)}</td>
                      <td>{f.remitenteNombre || f.remitente}{f.tieneAdjuntos ? ' 📎' : ''}</td>
                      <td className="rama-nota"><strong>{f.asunto}</strong>{f.via === 'cliente' && <span className="badge badge-naranja" style={{ marginLeft: 8 }}>Reenviado por el cliente</span>}<br /><span className="rama-res-suave">{f.resumen.slice(0, 160)}{f.resumen.length > 160 ? '…' : ''}</span>{f.adjuntos.length > 0 && <><br /><span className="rama-res-suave">📎 {f.adjuntos.slice(0, 4).join(' · ')}{f.adjuntos.length > 4 ? ' · +' + (f.adjuntos.length - 4) : ''} (se abren con «Abrir correo»)</span></>}</td>
                      <td>{procesosDe(f)}</td>
                      <td><span className={'badge badge-' + (COLOR_TIPO[f.cls.tipo] || 'gris')}>{TIPOS_CORREO[f.cls.tipo]}</span></td>
                      <td>{detectadoDe(f)}</td>
                      <td className="rama-acc">{accionesDe(f)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ))}
          {liveMode && Object.keys(cuerpos).length === 0 && filas.some(f => f.despacho) && <p className="rama-res-suave">Leyendo el texto completo de los correos de despachos para encontrar la fecha de la audiencia…</p>}
          <p className="rama-res-nota">Las fechas de audiencia y los días de término que se muestran salen del texto del correo y son solo una guía: confírmelos siempre en el auto o el oficio antes de registrarlos. El término se cuenta desde que el despacho envió el correo, en horario hábil (lunes a viernes hasta las 5:00 p. m., sin festivos); si el texto no dice «hábiles» ni «calendario», se asumen hábiles.</p>
        </>
      )}
      {crear && <ModalCrearDesdeRama crear={crear} proceso={crear.proceso} tiposAccion={tiposAccion} colaboradores={colaboradores} notify={notify} onCrearAudiencia={onCrearAudiencia} onCrearTermino={onCrearTermino} onCreateTipoTermino={onCreateTipoTermino} onCerrar={() => setCrear(null)} />}
      {procesar && <ProcesarCorreoModal f={procesar.f} proceso={procesar.proceso} buzon={buzon} config={config} liveMode={liveMode} notify={notify} onAnotarHistorico={onAnotarHistorico} onMarcarAtendido={f => marcar(f, 'atendido')} puedeCrear={puedeCrear} audienciaYaRegistrada={!!(procesar.f.cls.audiencia && audienciaRegistrada(procesar.f.cls.audiencia, (audiencias || []).filter(r => String(r.Proceso) === String(procesar.proceso.id))))} onCrear={tipo => { const { f, proceso } = procesar; setProcesar(null); abrirCrear(tipo, f, proceso); }} onCerrar={() => setProcesar(null)} />}
      {asignar && <AsignarCorreoModal f={asignar} procesos={procesos} onAsignar={p => asignarAProceso(asignar, p)} onCerrar={() => setAsignar(null)} />}
    </div>
  );
}

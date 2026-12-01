import { useState, useRef, useEffect, useMemo } from 'react';
import IconButton from './IconButton';
import BalanzaRama from './BalanzaRama';
import MiniCalendarioAudienciasTerminos from './MiniCalendarioAudienciasTerminos';
import { useAlertasRedes } from '../hooks/useAlertasRedes';
import { useAlertasCobros } from '../hooks/useAlertasCobros';
import { useAlertasCorreos } from '../hooks/useAlertasCorreos';
import { useAlertasPropuestas } from '../hooks/usePropuestas';
import { useAlertasRDL } from '../hooks/useAlertasRDL';
import { useCumplidos, useCalendarioJudicial } from '../hooks/useVencimientosEstado';
import miniVerdeOscuro from '../assets/Mini verde oscuro.png';
import { pendientesDePersona } from '../lib/pendientesPersona';
import { nombreAbogadoCanonico, cuentaDelPortal } from '../lib/graph';
import { filasFijasDelMes } from '../lib/pendientesFijosMes';
import usePendientesFijos from '../hooks/usePendientesFijos';
import useCorreoTutelasDiario from '../hooks/useCorreoTutelasDiario';
import { filaCorreoTutelasDiario } from '../lib/tutelasSeguimiento';

// "informes"/"tutelas" faltaban acá desde que se agregaron esos módulos (el
// <h2> caía al fallback TITLES[view]||view y mostraba el string crudo en
// minúsculas) — corregido de paso al agregar "administracion".
const TITLES = {dashboard:"Dashboard", informes:"Informes", procesos:"Procesos judiciales", tutelas:"Tutelas", clientes:"Clientes", facturacion:"Factura Electrónica", ordenesCompra:"Órdenes de compra", vencimientos:"Vencimientos", administracion:"Administración", setup:"Configuración"};

// Estas vistas ya traen su propio encabezado grande (el <h1> con la línea dorada) con el MISMO texto: repetirlo en la barra superior era redundante
// (reporte del usuario 2026-10-29, «aquí dice igual»). Dashboard («Panorama general») y Configuración sí tienen un título distinto y lo conservan.
const VISTAS_CON_TITULO_PROPIO = new Set(['informes', 'procesos', 'tutelas', 'clientes', 'facturacion', 'ordenesCompra', 'vencimientos', 'administracion']);

// Botón del mini calendario en la cabecera del portal — pedido explícito del
// usuario 2026-09-15: "que viva en la cabecera del portal al lado donde dice
// Conectado a SharePoint" (con un dibujo señalando el espacio libre entre esa
// franja y el buscador). El calendario en sí (MiniCalendarioAudienciasTerminos)
// es demasiado alto para ir siempre visible en una barra angosta, así que
// vive en un desplegable — mismo patrón de clic-afuera-para-cerrar que ya usa
// ColumnHeaderMenu.jsx.
function BotonCalendarioTopbar({ audiencias, terminos, pendientes, procesos, tiposAccion, colaboradores, liveMode, onCrearEventoPersonalizado, onListarOtrosEventosDelMes, onCrearAudiencia, onCrearTermino, onCreateTipoTermino, onCrearPendiente, canWrite, notify }){
  const [abierto, setAbierto] = useState(false);
  const ref = useRef(null);

  useEffect(() => {
    if(!abierto) return;
    function onDocPointer(e){ if(ref.current && !ref.current.contains(e.target)) setAbierto(false); }
    function onKeyDown(e){ if(e.key === 'Escape') setAbierto(false); }
    document.addEventListener('mousedown', onDocPointer);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onDocPointer);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [abierto]);

  return (
    <div className="topbar-calendario-wrap" ref={ref}>
      <button type="button" className="topbar-calendario-btn" onClick={() => setAbierto(v => !v)} aria-label="Ver mini calendario de Audiencias/Términos">
        <img src={miniVerdeOscuro} alt="" />
        <span className="topbar-calendario-label">Calendario</span>
      </button>
      {abierto && (
        <div className="topbar-calendario-popover">
          <MiniCalendarioAudienciasTerminos
            audiencias={audiencias} terminos={terminos} pendientes={pendientes} procesos={procesos}
            tiposAccion={tiposAccion} colaboradores={colaboradores}
            liveMode={liveMode} onCrearEventoPersonalizado={onCrearEventoPersonalizado}
            onListarOtrosEventosDelMes={onListarOtrosEventosDelMes}
            onCrearAudiencia={onCrearAudiencia} onCrearTermino={onCrearTermino} onCreateTipoTermino={onCreateTipoTermino}
            onCrearPendiente={onCrearPendiente} canWrite={canWrite} notify={notify}
            onCerrar={() => setAbierto(false)}
          />
        </div>
      )}
    </div>
  );
}

// Campana de pendientes (2026-11-03, pedido del usuario: «una campana con los pendientes, audiencias y términos que tenga cada persona asignado, según el perfil que entre»): el número es
// lo que la persona que inició sesión tiene por atender; al hacer clic se despliega la lista. Va junto al buscador, mismo patrón de desplegable que el calendario.
const TIPOS_CAMPANA = {
  audiencias: { label: 'Audiencia', plural: 'Audiencias', cls: 'badge-tipo-audiencia' },
  terminos:   { label: 'Término',   plural: 'Términos',   cls: 'badge-tipo-termino' },
  pendientes: { label: 'Pendiente', plural: 'Pendientes', cls: 'badge-tipo-pendiente' },
  tutelas:    { label: 'Tutela',    plural: 'Tutelas',    cls: 'badge-tipo-termino' },
  fijos:      { label: 'Mensual',   plural: 'Mensuales',  cls: 'badge-tipo-pendiente' },
  redes:      { label: 'Redes',     plural: 'Redes',      cls: 'badge-tipo-audiencia' },
  rdl:        { label: 'RDL',       plural: 'RDL',        cls: 'badge-tipo-termino' },   // actuaciones importantes que RDL no reportó (ver useAlertasRDL.js)
  propuestas: { label: 'Propuesta', plural: 'Propuestas', cls: 'badge-tipo-pendiente' },   // propuestas aceptadas sin proceso y por confirmar (ver usePropuestas.js)
  correos:    { label: 'Correo',    plural: 'Correos',    cls: 'badge-tipo-audiencia' },   // audiencias, términos, sentencias… que llegaron al correo de despachos (ver useAlertasCorreos.js)
  diarios:    { label: 'Diario',    plural: 'Diarios',    cls: 'badge-tipo-pendiente' },   // el correo diario de tutelas notificadas y con vencimiento (ver useCorreoTutelasDiario.js)
  cobros:     { label: 'Cobro',     plural: 'Cobros',     cls: 'badge-tipo-termino' },   // etapas por cobrar y órdenes sin facturar (ver useAlertasCobros.js)   // avisos del informe de redes sociales (ver useAlertasRedes.js)   // pendientes fijos de cada mes de Soporte (ver pendientesFijosMes.js)
};
const CUENTA_SOPORTE = 'soporte@lexaraabogados.com';
function fechaCorta(iso){ const [y, m, d] = String(iso || '').split('-'); return y && m && d ? `${d}/${m}/${y}` : 'Sin fecha'; }

function CampanaPendientes({ nombre, esDemo, puedeVerEquipo, audiencias, terminos, pendientes, procesos, tutelas, onIrAVencimientos, onEditarPendiente, onCrearPendiente, canWrite, notify, config, formasPago, facturas, ordenesCompra, colaboradores }){
  const [abierto, setAbierto] = useState(false);
  const [verEquipo, setVerEquipo] = useState(false);   // Administrador y Jefe pueden ver lo de todo el equipo
  const ref = useRef(null);
  useEffect(() => {
    if(!abierto) return;
    function onDocPointer(e){ if(ref.current && !ref.current.contains(e.target)) setAbierto(false); }
    function onKeyDown(e){ if(e.key === 'Escape') setAbierto(false); }
    document.addEventListener('mousedown', onDocPointer);
    document.addEventListener('keydown', onKeyDown);
    return () => { document.removeEventListener('mousedown', onDocPointer); document.removeEventListener('keydown', onKeyDown); };
  }, [abierto]);
  // Pendientes fijos de cada mes: solo para el perfil de Soporte (y en modo demo, para poder verlos).
  const esSoporte = esDemo || cuentaDelPortal() === CUENTA_SOPORTE;
  const fijos = usePendientesFijos(esSoporte && !esDemo);
  // Correo diario de tutelas: lo ven Soporte, Ariana y Miguel; se quita cuando el correo ya salió de Tutelas@ o con «Hecho».
  const esAbogadoDeTutelas = !!nombre && /ariana|miguel/i.test(String(nombre));   // Ariana (su firma va en el correo) y Miguel, que también atiende tutelas
  const verCorreoTutelas = esSoporte || esAbogadoDeTutelas;
  const correoTutelas = useCorreoTutelasDiario({ activo: verCorreoTutelas && !esDemo, config });
  // Lo que ya se marcó «Cumplido» en Vencimientos no avisa; y el calendario judicial (vacancia) cambia los días hábiles que se cuentan
  const { cumplidos, marcar: marcarCumplido } = useCumplidos();
  const { version: calVer } = useCalendarioJudicial();
  const [marcandoCumplido, setMarcandoCumplido] = useState(null);
  async function marcarFilaCumplida(f){
    setMarcandoCumplido(f.clave);
    try{ await marcarCumplido(f.tipo, f.id, 'cumplido', nombre); notify?.('Marcado como cumplido para todo el equipo.', 'success'); }
    catch(err){ notify?.('Se marcó en esta sesión, pero no se pudo guardar para el equipo: ' + (err?.message || err), 'info'); }
    finally{ setMarcandoCumplido(null); }
  }
  const filasBase = useMemo(() => pendientesDePersona({ nombre: (verEquipo && puedeVerEquipo) || (esDemo && !nombre) ? '' : (nombre || '~sin-persona-reconocida~'), audiencias, terminos, pendientes, procesos, tutelas, cumplidos }), [nombre, verEquipo, audiencias, terminos, pendientes, procesos, tutelas, cumplidos, calVer]);
  // Avisos de redes sociales: los ven Soporte y el Administrador/Jefe (a ellos les toca aprobar los guiones en Bustral).
  const verRedes = esSoporte || !!puedeVerEquipo;
  const redes = useAlertasRedes({ activo: verRedes, config, liveMode: !esDemo, nombre });
  const filasRedes = redes.filas;
  const [atendiendo, setAtendiendo] = useState(null);
  async function atenderRedes(f){
    setAtendiendo(f.clave);
    try{ await redes.atender(f.clave); notify?.('Aviso marcado como atendido para todo el equipo durante 7 días. Si sigue igual después, vuelve a avisar.', 'success'); }
    catch(err){ notify?.('Se ocultó el aviso en esta sesión, pero no se pudo guardar para el equipo: ' + (err?.message || err), 'info'); }
    finally{ setAtendiendo(null); }
  }
  // Avisos de etapas por cobrar: «Validar etapa» le llega al abogado del proceso (o a todos, en «Todo el equipo»); «Orden sin facturar» a Soporte y al Administrador/Jefe.
  const cobros = useAlertasCobros({ activo: !esDemo || esSoporte, config, liveMode: !esDemo, nombre, formasPago, facturas, ordenesCompra, procesos });
  const claveNombre = s => nombreAbogadoCanonico(String(s || '').trim()).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ');
  const filasCobros = useMemo(() => cobros.filas.filter(f => {
    if(f.etiqueta === 'Orden sin facturar') return esSoporte || (!!puedeVerEquipo && verEquipo);
    return (!!puedeVerEquipo && verEquipo) || (!!nombre && claveNombre(f.responsable) === claveNombre(nombre));
  }), [cobros.filas, esSoporte, puedeVerEquipo, verEquipo, nombre]);
  // Avisos del correo de despachos: Soporte los ve todos; los demás, los de sus procesos (o todos en «Todo el equipo»).
  const correos = useAlertasCorreos({ activo: !esDemo, config, liveMode: !esDemo, nombre, puedeLeer: esSoporte && !esDemo, procesos, audiencias });
  const filasCorreos = useMemo(() => correos.filas.filter(f => esSoporte || (!!puedeVerEquipo && verEquipo) || (!!nombre && !!f.responsable && claveNombre(f.responsable) === claveNombre(nombre))), [correos.filas, esSoporte, puedeVerEquipo, verEquipo, nombre]);
  const [atendiendoCorreo, setAtendiendoCorreo] = useState(null);
  async function atenderCorreo(f){
    setAtendiendoCorreo(f.clave);
    try{ await correos.atender(f.id); notify?.('Correo marcado como atendido para todo el equipo.', 'success'); }
    catch(err){ notify?.('Se ocultó el aviso en esta sesión, pero no se pudo guardar para el equipo: ' + (err?.message || err), 'info'); }
    finally{ setAtendiendoCorreo(null); }
  }
  // Avisos de propuestas: «Crear proceso» para Soporte, Administrador/Jefe y quien tenga cargo de procesos (Daniel); «Confirmar aceptación» solo para Soporte y quienes ven al equipo (la confirma Gerencia).
  const esDeProcesos = !!nombre && (colaboradores || []).some(c => claveNombre(c.Nombre) === claveNombre(nombre) && /procesos/i.test(String(c.Cargo || '')));
  const propuestas = useAlertasPropuestas({ activo: !esDemo, config, liveMode: !esDemo, nombre, procesos, verConfirmar: esSoporte || !!puedeVerEquipo, puedeRevisar: esSoporte && !esDemo });
  const filasPropuestas = useMemo(() => propuestas.filas.filter(f => esSoporte || !!puedeVerEquipo || (esDeProcesos && f.etiqueta === 'Crear proceso')), [propuestas.filas, esSoporte, puedeVerEquipo, esDeProcesos]);
  // Avisos de Vigilancia RDL: Soporte y quienes ven al equipo. Soporte, además, hace la comparación diaria en segundo plano (sin ventanas).
  const rdl = useAlertasRDL({ activo: !esDemo && (esSoporte || !!puedeVerEquipo), config, liveMode: !esDemo, nombre, procesos, puedeComparar: esSoporte && !esDemo, urlRama: config && config.RAMA_JUDICIAL_URL });
  const [atendiendoRDL, setAtendiendoRDL] = useState(null);
  async function atenderRDL(f){
    setAtendiendoRDL(f.clave);
    try{ if(f.agregado) await rdl.atender(f.clave); else await rdl.reclamar(f); notify?.(f.agregado ? 'Aviso apagado 7 días para todo el equipo.' : 'Marcado como «Reclamado a RDL»: ya no avisa y queda en la pestaña Vigilancia RDL.', 'success'); }
    catch(err){ notify?.('Se ocultó el aviso en esta sesión, pero no se pudo guardar para el equipo: ' + (err?.message || err), 'info'); }
    finally{ setAtendiendoRDL(null); }
  }
  const [atendiendoPropuesta, setAtendiendoPropuesta] = useState(null);
  async function atenderPropuesta(f){
    setAtendiendoPropuesta(f.clave);
    try{ await propuestas.atender(f.clave); notify?.('Aviso marcado como atendido para todo el equipo durante 7 días. Si sigue igual después, vuelve a avisar.', 'success'); }
    catch(err){ notify?.('Se ocultó el aviso en esta sesión, pero no se pudo guardar para el equipo: ' + (err?.message || err), 'info'); }
    finally{ setAtendiendoPropuesta(null); }
  }
  const [atendiendoCobro, setAtendiendoCobro] = useState(null);
  async function atenderCobro(f){
    setAtendiendoCobro(f.clave);
    try{ await cobros.atender(f.clave); notify?.('Aviso marcado como atendido para todo el equipo durante 7 días. Si sigue igual después, vuelve a avisar.', 'success'); }
    catch(err){ notify?.('Se ocultó el aviso en esta sesión, pero no se pudo guardar para el equipo: ' + (err?.message || err), 'info'); }
    finally{ setAtendiendoCobro(null); }
  }
  const filas = useMemo(() => {
    const d = new Date();
    const hoy = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const diaria = verCorreoTutelas ? filaCorreoTutelasDiario({ hoy, tutelas, enviadoHoy: correoTutelas.enviadoHoy, hechas: fijos.hechas }) : null;
    const redes = [...(verRedes ? filasRedes : []), ...filasCobros, ...filasCorreos, ...filasPropuestas, ...rdl.filas, ...(diaria ? [diaria] : [])];
    if(!esSoporte) return [...redes, ...filasBase];
    return [...redes, ...filasFijasDelMes({ hoy, enviados: fijos.enviados, hechas: fijos.hechas }), ...filasBase];
  }, [esSoporte, verRedes, verCorreoTutelas, tutelas, correoTutelas.enviadoHoy, filasRedes, filasCobros, filasCorreos, filasPropuestas, rdl.filas, filasBase, fijos.enviados, fijos.hechas]);
  const urgentes = filas.filter(f => f.vencido || f.color === 'rojo').length;
  const conteo = tipo => filas.filter(f => f.tipo === tipo).length;
  // Resumen por colaborador (solo en «Todo el equipo»): quién tiene cuánto, y al hacer clic en una fila la lista se limita a esa persona.
  const [persona, setPersona] = useState(null);
  // Solo el perfil Administrador/Jefe puede ver lo de todo el equipo (botón «Todo el equipo»); en modo demo, sin persona, se ve todo. En vivo, sin persona reconocida (cargando) no se muestra nada de nadie.
  const verTodos = (verEquipo && !!puedeVerEquipo) || (esDemo && !nombre);
  const claveResp = r => nombreAbogadoCanonico(String(r || '').trim() || 'Sin asignar').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ');
  const grupos = useMemo(() => {
    if(!verTodos) return [];
    const m = new Map();
    filas.forEach(f => {
      const k = claveResp(f.responsable);
      if(!m.has(k)) m.set(k, { k, nombre: nombreAbogadoCanonico(String(f.responsable || '').trim()) || 'Sin asignar', audiencias: 0, terminos: 0, pendientes: 0, tutelas: 0, fijos: 0, diarios: 0, redes: 0, cobros: 0, correos: 0, propuestas: 0, rdl: 0, total: 0, urgentes: 0 });
      const g = m.get(k);
      g[f.tipo]++; g.total++;
      if(f.vencido || f.color === 'rojo') g.urgentes++;
    });
    return [...m.values()].sort((a, b) => b.total - a.total || a.nombre.localeCompare(b.nombre));
  }, [filas, verTodos]);
  const filasVisibles = verTodos && persona ? filas.filter(f => claveResp(f.responsable) === persona) : filas;
  // «Hecho» en un Pendiente (2026-11-20, pedido del usuario: «esto funciona como un pendiente… dar un aviso de que el pendiente está hecho»): pasa a Terminado en la lista Pendientes y,
  // si lo asignó otra persona (p. ej. Soporte → Gerencia con «Pagos por realizar»), a esa persona le queda un pendiente de aviso «Hecho por …». Los avisos no se contestan con otro aviso.
  const [marcando, setMarcando] = useState(null);
  async function marcarHecho(f){
    if(marcando || !f.id) return;
    setMarcando(f.clave);
    try{
      await onEditarPendiente?.(f.id, { Estado: 'Terminado' });
      const de = String(f.de || '').trim();
      const esAviso = /^hecho por /i.test(String(f.texto || ''));
      if(de && nombre && !esAviso && claveResp(de) !== claveResp(nombre)){
        const d = new Date();
        const hoy = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
        await onCrearPendiente?.({ Pendiente: 'Hecho por ' + nombre + ': ' + f.texto, PendienteDe: nombre, PendientePara: de, FechaPendiente: hoy, Estado: 'Vigente', Observacion: 'Aviso automático: ' + nombre + ' marcó como hecho el pendiente «' + f.texto + '». Márquelo como hecho cuando lo vea.' });
        notify?.('Marcado como hecho. Se le avisó a ' + de + '.', 'success');
      }else{
        notify?.('Marcado como hecho.', 'success');
      }
    }catch(err){ console.error(err); notify?.('No se pudo marcar como hecho: ' + (err?.message || err), 'error'); }
    finally{ setMarcando(null); }
  }
  return (
    <div className="topbar-campana-wrap" ref={ref}>
      <button type="button" className={"topbar-campana-btn" + (abierto ? " abierto" : "")} onClick={() => { if(!abierto && esSoporte) fijos.revisar(false); if(!abierto && verCorreoTutelas) correoTutelas.revisar(false); setAbierto(v => !v); }}
        aria-label={filas.length ? `Tienes ${filas.length} pendientes` : 'No tienes pendientes'} aria-expanded={abierto} title="Mis pendientes">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/></svg>
        {filas.length > 0 && <span className={"topbar-campana-badge" + (urgentes ? " urgente" : "")}>{filas.length > 99 ? '99+' : filas.length}</span>}
      </button>
      {abierto && (
        <div className="topbar-campana-popover" role="dialog" aria-label="Mis pendientes">
          <div className="campana-cab">
            <strong>{nombre && !verEquipo ? 'Mis pendientes' : 'Pendientes de todo el equipo'}</strong>
            <span>{nombre || 'Modo demo'}</span>
          </div>
          {puedeVerEquipo && nombre && (
            <div className="campana-modo">
              <button type="button" className={verEquipo ? '' : 'activo'} onClick={() => { setVerEquipo(false); setPersona(null); }}>Mis pendientes</button>
              <button type="button" className={verEquipo ? 'activo' : ''} onClick={() => setVerEquipo(true)}>Todo el equipo</button>
            </div>
          )}
          <div className="campana-resumen">
            {Object.entries(TIPOS_CAMPANA).map(([k, t]) => <span key={k} className={"badge " + t.cls}>{t.plural} {conteo(k)}</span>)}
          </div>
          {verTodos && grupos.length > 0 && (
            <div className="campana-equipo" aria-label="Resumen por colaborador">
              {grupos.map(g => (
                <button key={g.k} type="button" className={"campana-equipo-fila" + (persona === g.k ? " activo" : "")} onClick={() => setPersona(p => p === g.k ? null : g.k)} title={persona === g.k ? 'Quitar el filtro' : 'Ver solo lo de ' + g.nombre}>
                  <span className="campana-equipo-nombre">{g.nombre}</span>
                  <span className="campana-equipo-conteos">
                    {g.audiencias > 0 && <span className="badge badge-tipo-audiencia">A {g.audiencias}</span>}
                    {g.terminos > 0 && <span className="badge badge-tipo-termino">T {g.terminos}</span>}
                    {g.pendientes > 0 && <span className="badge badge-tipo-pendiente">P {g.pendientes}</span>}
                    {g.tutelas > 0 && <span className="badge badge-tipo-termino">Tut {g.tutelas}</span>}
                    {g.fijos > 0 && <span className="badge badge-tipo-pendiente">M {g.fijos}</span>}
                    {g.diarios > 0 && <span className="badge badge-tipo-pendiente">D {g.diarios}</span>}
                    {g.redes > 0 && <span className="badge badge-tipo-audiencia">R {g.redes}</span>}
                    {g.cobros > 0 && <span className="badge badge-tipo-termino">C {g.cobros}</span>}
                    {g.correos > 0 && <span className="badge badge-tipo-audiencia">Co {g.correos}</span>}
                    {g.propuestas > 0 && <span className="badge badge-tipo-pendiente">Pr {g.propuestas}</span>}
                    {g.rdl > 0 && <span className="badge badge-tipo-termino">RDL {g.rdl}</span>}
                  </span>
                  <span className={"campana-equipo-total" + (g.urgentes ? " urgente" : "")}>{g.total}</span>
                </button>
              ))}
            </div>
          )}
          <div className="campana-lista">
            {filasVisibles.length === 0 && <p className="campana-vacia">No tienes audiencias, términos ni pendientes por atender. ¡Todo al día!</p>}
            {filasVisibles.map(f => (
              <div key={f.clave} className="campana-item">
                <div className="campana-item-fila">
                  <span className={"badge " + TIPOS_CAMPANA[f.tipo].cls}>{TIPOS_CAMPANA[f.tipo].label}</span>
                  <span className={"badge badge-" + f.color}>{f.etiqueta}</span>
                </div>
                <div className="campana-item-texto">{f.texto || '—'}</div>
                {f.esFijo && f.donde && <div className="campana-item-meta">{f.donde}</div>}
                <div className="campana-item-meta">
                  {fechaCorta(f.fecha)}{f.hora ? ' · ' + f.hora : ''}{f.radicado ? ' · ' + f.radicado : ''}{f.cliente ? ' · ' + f.cliente : ''}{verEquipo && f.responsable ? ' · ' + f.responsable : ''}
                </div>
                {f.tipo === 'pendientes' && f.id && canWrite && onEditarPendiente && <button type="button" className="campana-hecho" onClick={() => marcarHecho(f)} disabled={!!marcando}>{marcando === f.clave ? 'Guardando…' : 'Hecho'}</button>}
                {f.sinCumplir && (f.tipo === 'audiencias' || f.tipo === 'terminos') && canWrite !== false && <button type="button" className="campana-hecho" onClick={() => marcarFilaCumplida(f)} disabled={marcandoCumplido === f.clave} title="Ya se cumplió: sale de las alertas para todo el equipo y queda como cumplido en Vencimientos">{marcandoCumplido === f.clave ? 'Guardando…' : 'Cumplido'}</button>}
                {f.tipo === 'rdl' && <button type="button" className="campana-hecho" onClick={() => atenderRDL(f)} disabled={atendiendoRDL === f.clave} title={f.agregado ? 'Lo apaga 7 días para todo el equipo' : 'Deja constancia de que ya se le reclamó a RDL; no vuelve a avisar'}>{atendiendoRDL === f.clave ? 'Guardando…' : (f.agregado ? 'Atendido' : 'Reclamado')}</button>}
                {f.tipo === 'propuestas' && <button type="button" className="campana-hecho" onClick={() => atenderPropuesta(f)} disabled={atendiendoPropuesta === f.clave} title="Lo apaga para todo el equipo durante 7 días; si el aviso sigue igual después, vuelve a salir">{atendiendoPropuesta === f.clave ? 'Guardando…' : 'Atendido'}</button>}
                {f.tipo === 'correos' && f.enlace && <a className="campana-hecho" href={f.enlace} target="_blank" rel="noopener noreferrer" title="Abre el correo en Outlook">Abrir correo</a>}
                {f.tipo === 'correos' && <button type="button" className="campana-hecho" onClick={() => atenderCorreo(f)} disabled={atendiendoCorreo === f.clave} title="Lo marca como atendido para todo el equipo y no vuelve a avisar">{atendiendoCorreo === f.clave ? 'Guardando…' : 'Atendido'}</button>}
                {f.tipo === 'cobros' && <button type="button" className="campana-hecho" onClick={() => atenderCobro(f)} disabled={atendiendoCobro === f.clave} title="Lo apaga para todo el equipo durante 7 días; si el aviso sigue igual después, vuelve a salir">{atendiendoCobro === f.clave ? 'Guardando…' : 'Atendido'}</button>}
                {f.tipo === 'redes' && <button type="button" className="campana-hecho" onClick={() => atenderRedes(f)} disabled={atendiendo === f.clave} title="Lo apaga para todo el equipo durante 7 días; si el aviso sigue igual después, vuelve a salir">{atendiendo === f.clave ? 'Guardando…' : 'Atendido'}</button>}
                {f.esFijo && <button type="button" className="campana-hecho" onClick={() => { const d = new Date(); fijos.marcarHecha(f.clave, `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`); }}>Hecho</button>}
              </div>
            ))}
          </div>
          {onIrAVencimientos && <button type="button" className="campana-pie" onClick={() => { setAbierto(false); onIrAVencimientos(); }}>Ver todo en Vencimientos</button>}
        </div>
      )}
    </div>
  );
}

export default function Topbar({ formasPago, facturas, ordenesCompra, config, onEditarPendiente, novedadesRama, revisandoRama, ramaDisponible, onAbrirProcesoRama, onRevisarRama, ultimaRevisionRama, totalRevisadosRama, todosEquipoRama, onCambiarTodosRama, nombreActual, puedeVerEquipo, tutelas, onIrAVencimientos, view, liveMode, searchQuery, onSearch, onOpenMobileNav, onRefresh, refreshing, cargandoInicial, audiencias, terminos, pendientes, procesos, tiposAccion, colaboradores, onCrearEventoPersonalizado, onListarOtrosEventosDelMes, onCrearAudiencia, onCrearTermino, onCreateTipoTermino, onCrearPendiente, canWrite, notify }){
  const cargando = refreshing || cargandoInicial;
  // Búsqueda con espera de 250ms: el texto del cuadro se actualiza al instante,
  // pero el filtrado de las tablas (miles de filas, y todo App se vuelve a
  // dibujar) solo corre cuando el usuario deja de teclear — antes corría en
  // CADA letra.
  const [textoBusqueda, setTextoBusqueda] = useState(searchQuery);
  const ultimoEnviado = useRef(searchQuery);
  useEffect(() => {
    // Cambio hecho desde afuera (ej. al cambiar de módulo se limpia la búsqueda).
    if(searchQuery !== ultimoEnviado.current){
      ultimoEnviado.current = searchQuery;
      setTextoBusqueda(searchQuery);
    }
  }, [searchQuery]);
  useEffect(() => {
    if(textoBusqueda === ultimoEnviado.current) return;
    const t = setTimeout(() => { ultimoEnviado.current = textoBusqueda; onSearch(textoBusqueda); }, 250);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [textoBusqueda]);
  return (
    <div className="topbar">
      <button className="mobile-nav-btn" aria-label="Abrir menú" onClick={onOpenMobileNav}>
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M4 6h16M4 12h16M4 18h16"/></svg>
      </button>
      <div>
        <div className="eyebrow" style={{display:'flex', alignItems:'center', gap:8}}>
          <span className={"status-pill " + (liveMode ? "status-live" : "status-demo")}>
            {liveMode ? "Conectado a SharePoint" : "Modo demo"}
          </span>
          {liveMode && (
            <IconButton
              icon="refresh"
              variant="refresh"
              label={cargandoInicial ? "Cargando datos de SharePoint…" : refreshing ? "Actualizando…" : "Actualizar datos desde SharePoint"}
              spinning={cargando}
              onClick={onRefresh}
            />
          )}
          {cargandoInicial && <span className="status-pill status-loading">Cargando datos…</span>}
        </div>
        {!VISTAS_CON_TITULO_PROPIO.has(view) && <h2>{TITLES[view] || view}</h2>}
      </div>
      <BotonCalendarioTopbar
        audiencias={audiencias} terminos={terminos} pendientes={pendientes} procesos={procesos}
        tiposAccion={tiposAccion} colaboradores={colaboradores}
        liveMode={liveMode} onCrearEventoPersonalizado={onCrearEventoPersonalizado}
        onListarOtrosEventosDelMes={onListarOtrosEventosDelMes}
        onCrearAudiencia={onCrearAudiencia} onCrearTermino={onCrearTermino} onCreateTipoTermino={onCreateTipoTermino}
        onCrearPendiente={onCrearPendiente} canWrite={canWrite} notify={notify}
      />
      <div className="topbar-derecha">
      <BalanzaRama disponible={ramaDisponible} novedades={novedadesRama} revisando={revisandoRama} onAbrir={onAbrirProcesoRama} onRevisar={onRevisarRama} ultima={ultimaRevisionRama} totalRevisados={totalRevisadosRama} todosEquipo={todosEquipoRama} onCambiarTodos={onCambiarTodosRama} />
      <CampanaPendientes colaboradores={colaboradores} config={config} formasPago={formasPago} facturas={facturas} ordenesCompra={ordenesCompra} nombre={nombreActual} esDemo={!liveMode} puedeVerEquipo={puedeVerEquipo} tutelas={tutelas} audiencias={audiencias} terminos={terminos} pendientes={pendientes} procesos={procesos} onIrAVencimientos={onIrAVencimientos} onEditarPendiente={onEditarPendiente} onCrearPendiente={onCrearPendiente} canWrite={canWrite} notify={notify} />
      <div className="search-bar">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="11" cy="11" r="7"/><path d="M21 21l-4.3-4.3"/></svg>
        <input
          type="text"
          placeholder={
            view === 'clientes' ? "Buscar por razón social, NIT, correo o dirección…" :
            view === 'facturacion' ? "Buscar por no. de factura, contrato o cliente…" :
            view === 'ordenesCompra' ? "Buscar por no. de orden, contrato o cliente…" :
            view === 'administracion' ? "Buscar por nombre, correo o cargo…" :
            "Buscar por numero corto, cliente o apoderado…"
          }
          value={textoBusqueda}
          onChange={e => setTextoBusqueda(e.target.value)}
        />
      </div>
      </div>
    </div>
  );
}

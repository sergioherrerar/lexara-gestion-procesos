import { createContext, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { leerInformesRDL, mensajeError, getAccount, crearBorradorConImagenesInline, firmaComoImagenInline, firmaHtml } from '../lib/graph';
import { construirCorreoRDL, seccionesDelCorreoRDL, CORREO_RDL } from '../lib/correoRDL';
import { refinarRevision } from '../lib/cruceRDL';
import { CORREO_GERENCIA_ACCESO } from '../lib/solicitudAccesoExpediente';
import { consultarRama, numerosDelProceso, radicadosDelProceso } from '../lib/ramaJudicial';
import { leerArchivoVigilancia, compararConProcesos, generarExcelRevisionProcesos } from '../lib/revisionProcesos';
import { parsearInformeRDL, compararCobertura, rangoDelMes, c21De } from '../lib/coberturaRDL';
import { generarExcelCobertura } from '../lib/coberturaRDLExcel';
import { hoyISO } from '../lib/ramaResumen';
import {
  ejecutarVigilancia, calcularVigilancia, calcularRevision, calificacionDeMes, soloPendientes, soloPendientesRevision, clavesDelCorreo, claveHallazgo, ESTADOS_RECLAMO, leerVigilancia, leerReclamos, marcarReclamos,
  leerHistorialRDL, leerExcelMensual, guardarExcelMensual, leerParametrosRDL, guardarParametrosRDL, guardarResultadoVigilancia, suscribirVigilancia,
} from '../lib/vigilanciaRDL';
import { leerFacturaRDLDelMes } from '../lib/facturaRDL';
import { IconTextButton } from './IconButton';

// «Cobertura RDL» (Informes → Herramientas, 2026-11-27): compara los informes diarios que manda RDL (vigilancia judicial, cobra por proceso cada mes) con lo que dice la Rama de cada proceso vigente.
// Reglas acordadas: periodo = el mes en curso; «no reportó» = pasaron 2 días hábiles desde la actuación; cuentan solo las actuaciones importantes. Solo lee (correo y Rama): no cambia nada.
const dma = f => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(f || ''); return m ? `${m[3]}-${m[2]}-${m[1]}` : '—'; };
const NOMBRE_MES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const c21sDe = p => radicadosDelProceso(p).map(c21De).filter(Boolean);
const principalC21 = p => c21De(numerosDelProceso(p).principal);

const CtxReclamos = createContext({ reclamos: {}, marcar: null, puedeMarcar: false });
const fechaHora = iso => { try{ return new Date(iso).toLocaleString('es-CO', { timeZone: 'America/Bogota', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: true }); }catch(e){ return String(iso || '').slice(0, 16); } };
const pesos = n => '$ ' + Math.round(n).toLocaleString('es-CO');

function Tabla({ titulo, ayuda, filas, columnas, vacio, abierta = false, claveDe }){
  const [ver, setVer] = useState(abierta);
  const { reclamos, marcar, puedeMarcar } = useContext(CtxReclamos);
  const nPend = claveDe ? filas.filter(f => !(reclamos[claveDe(f)] && reclamos[claveDe(f)].estado)).length : filas.length;
  // Con «claveDe» cada fila lleva su estado de reclamo a RDL (Pendiente, Reclamado, RDL respondió, Resuelto), guardado para todo el equipo.
  const cols = claveDe ? [...columnas, { t: 'Reclamo a RDL', v: f => {
    const k = claveDe(f), r = reclamos[k];
    return (
      <span className="rdl-reclamo">
        <select value={(r && r.estado) || ''} disabled={!puedeMarcar || !marcar} onChange={e => marcar(k, e.target.value)} aria-label="Estado del reclamo a RDL">
          {ESTADOS_RECLAMO.map(([v2, n]) => <option key={v2} value={v2}>{n}</option>)}
        </select>
        {r && r.fecha ? <small className="rama-res-suave"> {dma(String(r.fecha).slice(0, 10))}{r.por ? ' · ' + r.por : ''}</small> : null}
      </span>
    );
  } }] : columnas;
  return (
    <section className="rama-seccion cob-seccion">
      <button type="button" className="cob-cab" onClick={() => setVer(v => !v)} aria-expanded={ver}>
        <strong>{titulo}</strong> <span className={'badge ' + (nPend ? 'badge-naranja' : 'badge-verde')}>{claveDe && nPend !== filas.length ? nPend + ' pendientes de ' + filas.length : filas.length}</span>
        <span className="cob-mas">{ver ? 'ocultar' : 'ver'}</span>
      </button>
      {ayuda && <p className="rama-res-suave" style={{ margin: '2px 0 6px' }}>{ayuda}</p>}
      {ver && (filas.length === 0 ? <div className="empty-state empty-state-compact">{vacio}</div> : (
        <div className="table-wrap"><table className="rama-tabla"><thead><tr>{cols.map(c => <th key={c.t} className={c.der ? 'rama-num' : ''}>{c.t}</th>)}</tr></thead>
          <tbody>{filas.slice(0, 300).map((f, i) => <tr key={i}>{cols.map(c => <td key={c.t} data-label={c.t} className={c.der ? 'rama-num' : ''}>{c.v(f)}</td>)}</tr>)}</tbody></table>
          {filas.length > 300 && <p className="rama-res-suave">Se muestran las primeras 300; el Excel trae todas.</p>}
        </div>
      ))}
    </section>
  );
}

const enlaceDrive = u => u ? <a href={u} target="_blank" rel="noopener noreferrer">Abrir último auto (Drive de RDL)</a> : '—';

export default function CoberturaRDLTab({ procesos, config, notify, liveMode, onAbrirProceso, canWrite, miNombre }){
  const hoy = hoyISO();
  const [mes, setMes] = useState(hoy.slice(0, 7));
  const [buzon, setBuzon] = useState(CORREO_GERENCIA_ACCESO || 'gerencia@lexaraabogados.com');
  const [archivo, setArchivo] = useState(null);
  const [filasExcel, setFilasExcel] = useState(null);   // Excel mensual de RDL (se guarda en SharePoint y se recuerda)
  const [guardado, setGuardado] = useState(null);       // última comparación del mes (lo crudo; el resultado se recalcula con los procesos de hoy)
  const [cargandoGuardado, setCargandoGuardado] = useState(false);
  const [reclamos, setReclamos] = useState({});         // qué se le ha reclamado a RDL: { clave: { estado, por, fecha } }
  const [historial, setHistorial] = useState({});       // por mes: porcentaje a tiempo, omisiones, cobros de más…
  const [factura, setFactura] = useState(null);         // la «Factura RDL» del mes, leída de Soportes de gastos
  const [tarifaManual, setTarifaManual] = useState('');
  const [generandoRev, setGenerandoRev] = useState(false);
  const [incluir, setIncluir] = useState(null);   // casillas del correo a RDL: { id: bool } (se reinician cuando cambia lo pendiente)
  const [notaRDL, setNotaRDL] = useState('');
  const [adjuntarExcel, setAdjuntarExcel] = useState(true);
  const [creandoCorreo, setCreandoCorreo] = useState(false);
  const [fase, setFase] = useState('');
  const [progreso, setProgreso] = useState({ hecho: 0, total: 0 });
  const [error, setError] = useState('');
  const [aviso, setAviso] = useState('');
  const [generando, setGenerando] = useState(false);
  const cancelar = useRef(false);
  const mesRef = useRef(mes); mesRef.current = mes;
  const url = config?.RAMA_JUDICIAL_URL;
  const ocupado = !!fase;
  const vigentes = useMemo(() => (procesos || []).filter(p => String(p.EstadoVT || '').trim().toUpperCase() === 'VIGENTE'), [procesos]);

  // Lo que ya está guardado en SharePoint: Excel mensual, reclamos, historial y tarifa; y se entera cuando la comparación diaria guarda algo nuevo.
  useEffect(() => {
    if(!liveMode || !config) return undefined;
    let vivo = true;
    (async () => {
      const [x, r, h, p] = await Promise.all([leerExcelMensual(config), leerReclamos(config), leerHistorialRDL(config), leerParametrosRDL(config)]);
      if(!vivo) return;
      if(x && Array.isArray(x.filas)){ setFilasExcel(x.filas); setArchivo((x.nombre || 'Excel mensual') + (x.subido ? ' · subido el ' + dma(String(x.subido).slice(0, 10)) : '')); }
      setReclamos(r || {}); setHistorial(h || {}); if(p && p.tarifa) setTarifaManual(String(p.tarifa));
    })();
    const baja = suscribirVigilancia((doc, hist) => { if(!vivo) return; if(doc && doc.mes === mesRef.current) setGuardado(doc); if(hist) setHistorial(hist); });
    return () => { vivo = false; baja(); };
  }, [liveMode, config]);
  // La comparación guardada del mes elegido
  useEffect(() => {
    setGuardado(null);
    if(!liveMode || !config) return undefined;
    let vivo = true; setCargandoGuardado(true);
    leerVigilancia(config, mes).then(d => { if(vivo) setGuardado(d && d.informes ? d : null); }).finally(() => { if(vivo) setCargandoGuardado(false); });
    return () => { vivo = false; };
  }, [mes, liveMode, config]);
  // La factura de RDL de ese mes (carpeta de Soportes de gastos): trae cuántos procesos cobran y a qué tarifa
  useEffect(() => {
    setFactura(null);
    if(!liveMode || !config) return undefined;
    let vivo = true;
    leerFacturaRDLDelMes(config.GASTOS_SOPORTES_SHARE_URL, mes).then(f => { if(vivo) setFactura(f); }).catch(() => { if(vivo) setFactura({ estado: 'error' }); });
    return () => { vivo = false; };
  }, [mes, liveMode, config]);

  const resultado = useMemo(() => (guardado && (procesos || []).length ? calcularVigilancia(guardado, { procesos, filasExcel }) : null), [guardado, procesos, filasExcel]);
  const revision = useMemo(() => calcularRevision(filasExcel, procesos), [filasExcel, procesos]);
  const Rpend = useMemo(() => (resultado ? soloPendientes(resultado, reclamos, mes) : null), [resultado, reclamos, mes]);
  const revisionPend = useMemo(() => soloPendientesRevision(revision, reclamos, mes), [revision, reclamos, mes]);
  // Las casillas del correo a RDL parten de lo que sigue pendiente (lo ya reclamado no se vuelve a pedir)
  useEffect(() => {
    if(!Rpend){ setIncluir(null); return; }
    const nDif = ((revision && revision.diferencias) || []).length + ((resultado && resultado.diferencias) || []).length;
    const ini = {}; seccionesDelCorreoRDL(Rpend, revisionPend, nDif).forEach(s => { ini[s.id] = s.n > 0; }); setIncluir(ini);
  }, [Rpend, revisionPend]);   // eslint-disable-line react-hooks/exhaustive-deps

  async function marcarHallazgo(clave, estado){
    setReclamos(prev => { const n = { ...prev }; if(estado) n[clave] = { estado, por: miNombre || '', fecha: new Date().toISOString() }; else delete n[clave]; return n; });
    try{ if(liveMode && config) await marcarReclamos(config, [clave], estado, miNombre); }
    catch(err){ notify?.('Se marcó en esta sesión, pero no se pudo guardar para el equipo: ' + mensajeError(err), 'info'); }
  }

  async function subirExcel(e){
    const f = e.target.files?.[0]; if(!f) return;
    try{
      const filas = await leerArchivoVigilancia(f); setArchivo(f.name + ' · recién subido'); setFilasExcel(filas);
      if(liveMode && config) guardarExcelMensual(config, { nombre: f.name, subido: new Date().toISOString(), por: miNombre || '', filas }).catch(err => notify?.('Se leyó el Excel, pero no se pudo guardar para la próxima vez: ' + mensajeError(err), 'info'));
      const rev = calcularRevision(filas, procesos);   // al instante, sin correo ni Rama; con las reglas de Daniel (fuera del portal), ignorados y cruce por otros datos
      notify?.(`Excel de RDL leído: ${filas.length} procesos. Diferencias con el portal: ${rev ? rev.noEncontrados.length + rev.terminados.length + rev.faltantesEnArchivo.length : 0}${rev && rev.diferencias.length ? ' · ' + rev.diferencias.length + ' son el mismo proceso con otro radicado' : ''}. Queda guardado para los próximos meses.`, 'success');
    }
    catch(err){ notify?.('No se pudo leer el Excel: ' + mensajeError(err), 'error'); }
    e.target.value = '';
  }

  // soloFallos: reintenta únicamente los procesos que la Rama no devolvió la vez anterior
  async function comparar(soloFallos = false){
    setError(''); setAviso(''); cancelar.current = false;
    try{
      if(!liveMode) notify?.('Modo demo: no hay buzón real; se usan datos de ejemplo.', 'info');
      const doc = await ejecutarVigilancia({ procesos, buzon, url, mes, liveMode, previo: guardado, soloFallos, onFase: setFase, onProgreso: setProgreso, cancelar });
      setGuardado(doc);
      if(liveMode && config){
        try{ await guardarResultadoVigilancia(config, doc, { procesos, filasExcel }); }
        catch(err){ setAviso('La comparación quedó en pantalla, pero no se pudo guardar en SharePoint: ' + mensajeError(err)); }
      }
      const partes = [];
      if(doc.cancelado) partes.push('Se canceló la consulta a la Rama antes de terminar: el resultado solo cubre los procesos ya consultados (el resto quedó en «Reintentar»).');
      if(doc.fallos.length) partes.push(`${doc.fallos.length} procesos no se pudieron consultar en la Rama y quedan fuera de la comparación: use «Reintentar».`);
      if(partes.length) setAviso(a => (a ? a + ' ' : '') + partes.join(' '));
      const R0 = calcularVigilancia(doc, { procesos, filasExcel });
      notify?.(`Comparación lista: ${R0.resumen.noReportadas} actuaciones importantes sin reportar por RDL.`, R0.resumen.noReportadas ? 'info' : 'success');
    }catch(err){
      console.error(err); setError(mensajeError(err));
    }finally{ setFase(''); }
  }

  // Tarifa por proceso: la de la factura del mes; si no hay factura, la que se escriba (se recuerda)
  const fac = factura && factura.estado === 'ok' ? factura.factura : null;
  const tarifa = (fac && fac.precio) || Number(String(tarifaManual).replace(/\D/g, '')) || 0;
  async function guardarTarifa(){ if(liveMode && config) await guardarParametrosRDL(config, { tarifa: Number(String(tarifaManual).replace(/\D/g, '')) || 0 }).catch(() => {}); }

  async function descargarRevision(){
    if(!revision) return;
    setGenerandoRev(true);
    try{ await generarExcelRevisionProcesos(`Revisión de Procesos ${new Date().toISOString().slice(0, 10)}`, revision, filasExcel, procesos); }
    finally{ setGenerandoRev(false); }
  }
  // ¿RDL cobra este proceso? (está en su Excel mensual)
  const enExcel = useMemo(() => new Set((filasExcel || []).map(f => c21De(f.radicado)).filter(Boolean)), [filasExcel]);
  const cobra = p => !filasExcel ? '—' : (c21sDe(p).some(k => enExcel.has(k)) ? 'Sí' : 'No está en su Excel');
  const abrir = p => onAbrirProceso ? <button type="button" className="celda-enlace" onClick={() => onAbrirProceso(p.id)} title="Abrir este proceso"><strong>{p.Radicado}</strong></button> : <strong>{p.Radicado}</strong>;
  // En las listas del Excel mensual, si el proceso existe en el portal (terminados y vigentes sin incluir), su radicado es un enlace que lo abre.
  const procDeFila = f => (procesos || []).find(p => p.Radicado && (p.Radicado === f.lexara || p.Radicado === f.consecutivo)) || null;
  const celdaRad = f => { const p = onAbrirProceso ? procDeFila(f) : null; return p ? <button type="button" className="celda-enlace" onClick={() => onAbrirProceso(p.id)} title="Abrir este proceso">{f.radicado}</button> : f.radicado; };
  const colsRevAbrir = [{ t: 'Radicado', v: celdaRad }, { t: 'Consecutivo', v: f => f.consecutivo }, { t: 'Demandante', v: f => f.demandante }, { t: 'Demandado', v: f => f.demandado }, { t: 'Apoderado', v: f => f.apoderado }, { t: 'Portal Lexara', v: f => f.lexara }];
  // Lo que no es novedad (seguimiento fuera del portal de Daniel) y lo que es el mismo proceso con datos distintos: del Excel mensual y de los informes diarios juntos
  const diferenciasTodas = [...((revision && revision.diferencias) || []), ...((resultado && resultado.diferencias) || [])];
  const fueraTodas = [...((revision && revision.fueraDelPortal) || []), ...((resultado && resultado.fueraDelPortal) || [])];
  const ignoradosTotal = ((revision && revision.ignorados) || 0) + ((resultado && resultado.ignorados) || 0);
  const colsRev = [{ t: 'Radicado', v: f => f.radicado }, { t: 'Consecutivo', v: f => f.consecutivo }, { t: 'Demandante', v: f => f.demandante }, { t: 'Demandado', v: f => f.demandado }, { t: 'Apoderado', v: f => f.apoderado }, { t: 'Portal Lexara', v: f => f.lexara }];

  // Borrador de correo para RDL con lo bueno y lo que hay que mejorar (queda en los Borradores de Soporte con copia a Gerencia; nunca se envía solo).
  async function crearCorreoParaRDL(){
    if(!resultado || !incluir) return;
    if(!getAccount()){ notify?.('El borrador se crea en el Outlook de Soporte al iniciar sesión con Microsoft; en el modo demo no hay buzón.', 'info'); return; }
    setCreandoCorreo(true);
    try{
      const adjuntos = [];
      if(adjuntarExcel){ try{ adjuntos.push(await generarExcelCobertura(`Vigilancia RDL ${mes}`, resultado, resultado.rango, revision ? { revision } : null, { devolver: true })); }catch(e){ console.error(e); notify?.('No se pudo preparar el Excel para adjuntarlo: ' + mensajeError(e), 'info'); } }
      const omitidos = (resultado.resumen.noReportadas - Rpend.resumen.noReportadas) + (resultado.resumen.tardias - Rpend.resumen.tardias) + (resultado.resumen.sinNovedadRDL - Rpend.resumen.sinNovedadRDL) + (resultado.resumen.terminadosQueReporta - Rpend.resumen.terminadosQueReporta) + (resultado.resumen.enRdlNoPortal - Rpend.resumen.enRdlNoPortal);
      const notaFinal = [notaRDL.trim(), omitidos > 0 ? 'No repetimos ' + omitidos + ' ' + (omitidos === 1 ? 'punto que ya les habíamos reclamado' : 'puntos que ya les habíamos reclamado') + ' en comunicaciones anteriores; quedamos atentos a su respuesta sobre ' + (omitidos === 1 ? 'ese punto' : 'esos puntos') + '.' : ''].filter(Boolean).join('\n\n');
      const cuerpo = construirCorreoRDL({ r: Rpend, revision: revisionPend, mes, incluir, nota: notaFinal, hayExcelAdjunto: adjuntos.length > 0, diferencias: diferenciasTodas });
      const firma = await firmaComoImagenInline('soporte').catch(() => null);
      const html = cuerpo.html + (firma ? firmaHtml('soporte', 'cid:' + firma.cid) : '') + '</body></html>';
      const r = await crearBorradorConImagenesInline({ to: [CORREO_RDL], cc: [CORREO_GERENCIA_ACCESO], subject: cuerpo.asunto, htmlBody: html, imagenes: firma ? [firma] : [], adjuntos, categorias: ['Vigilancia RDL (borrador)'], buzon: 'soporte@lexaraabogados.com', caerAlBuzonPropio: true });
      notify?.(r.enBuzonPropio
        ? '⚠ Creé el correo para RDL en TUS Borradores (Microsoft no encontró el buzón de Soporte). Revíselo y envíelo.'
        : '✓ Borrador del correo para RDL creado en los Borradores de Soporte, para ' + CORREO_RDL + ' con copia a Gerencia' + (adjuntos.length ? ' y con el Excel adjunto' : '') + '. Revíselo y envíelo: no se envía solo.', r.enBuzonPropio ? 'info' : 'success');
      // Lo que va en el correo queda marcado «Reclamado a RDL» (se puede cambiar en cada tabla); así el próximo correo no lo repite
      const claves = clavesDelCorreo(Rpend, revisionPend, incluir, mes);
      if(claves.length){
        setReclamos(prev => { const n = { ...prev }; claves.forEach(k => { n[k] = { estado: 'reclamado', por: miNombre || '', fecha: new Date().toISOString() }; }); return n; });
        if(liveMode && config) await marcarReclamos(config, claves, 'reclamado', miNombre).catch(e => console.error(e));
        notify?.(claves.length + ' ' + (claves.length === 1 ? 'hallazgo quedó marcado' : 'hallazgos quedaron marcados') + ' como «Reclamado a RDL». Si no envía el borrador, puede devolverlos a «Pendiente» en cada tabla.', 'info');
      }
    }catch(err){ console.error(err); notify?.('No se pudo crear el correo para RDL: ' + mensajeError(err), 'error'); }
    finally{ setCreandoCorreo(false); }
  }

  async function descargar(){
    if(!resultado) return;
    setGenerando(true);
    try{ await generarExcelCobertura(`Vigilancia RDL ${mes}`, resultado, resultado.rango, revision ? { revision } : null); }
    finally{ setGenerando(false); }
  }

  const R = resultado;
  const [anioSel, mesSel] = mes.split('-').map(Number);
  return (
    <CtxReclamos.Provider value={{ reclamos, marcar: marcarHallazgo, puedeMarcar: canWrite !== false }}>
    <div className="panel">
      <div className="panel-head"><h3>Vigilancia RDL</h3></div>
      <p className="save-hint" style={{ margin: '0 0 12px' }}>
        RDL cobra por proceso cada mes y envía cada día el «Informe de novedades judiciales». Aquí se revisa en dos pasos, en la misma pantalla: <strong>1) El Excel mensual de RDL</strong> (lo que ellos dicen vigilar y cobrar) contra el portal: qué procesos no están en el portal, cuáles figuran terminados y siguen cobrando, y qué procesos vigentes no incluyeron. <strong>2) Los informes diarios + la Rama</strong>: qué actuaciones importantes no reportaron (pasados 2 días hábiles), cuáles reportaron tarde, a qué procesos cobran sin reportar nada y cuáles ya terminaron. <strong>Solo lee: no cambia nada del correo ni del portal.</strong>
      </p>
      <div className="rama-fechas" style={{ marginBottom: 10 }}>
        <label>Mes <input type="month" value={mes} onChange={e => setMes(e.target.value)} disabled={ocupado} /></label>
        <label>Buzón de los informes <input type="text" value={buzon} onChange={e => setBuzon(e.target.value)} style={{ minWidth: 250 }} disabled={ocupado} /></label>
        <label className="btn-secondary" style={{ cursor: ocupado ? 'default' : 'pointer' }}>{filasExcel ? 'Cambiar Excel mensual de RDL' : 'Subir Excel mensual de RDL (opcional)'}<input type="file" accept=".xlsx" onChange={subirExcel} disabled={ocupado} style={{ display: 'none' }} /></label>
        {archivo && <span className="save-hint">{archivo}</span>}
      </div>
      <div className="rama-fechas">
        <button type="button" className="btn-primary rama-btn" onClick={() => comparar(false)} disabled={ocupado}>{fase === 'correos' ? 'Leyendo los informes de RDL…' : fase === 'rama' ? `Consultando la Rama… ${progreso.hecho} de ${progreso.total}` : `${guardado ? 'Actualizar la comparación de' : 'Comparar'} ${NOMBRE_MES[(mesSel || 1) - 1]} ${anioSel || ''}`}</button>
        {fase === 'rama' && <button type="button" className="btn-secondary rama-btn" onClick={() => { cancelar.current = true; }}>Cancelar y ver lo que lleva</button>}
        <span className="save-hint">{vigentes.length} procesos vigentes en el portal · «no reportó» = 2 días hábiles · solo actuaciones importantes</span>
      </div>
      {fase === 'rama' && progreso.total > 0 && <div className="cob-barra" role="progressbar" aria-valuemin={0} aria-valuemax={progreso.total} aria-valuenow={progreso.hecho}><span style={{ width: Math.round(progreso.hecho / progreso.total * 100) + '%' }} /></div>}
      {cargandoGuardado && !R && <p className="rama-res-suave" style={{ marginTop: 10 }}>Buscando la última comparación guardada de este mes…</p>}
      {!R && !cargandoGuardado && !ocupado && !error && <p className="rama-res-suave" style={{ marginTop: 10 }}>{liveMode ? 'Todavía no hay una comparación guardada de este mes. Presione «Comparar» (tarda unos minutos); Soporte además la hace sola una vez al día.' : 'Presione «Comparar» para ver la pantalla con datos de ejemplo.'}</p>}
      {R && Rpend && (() => {
        const cal = calificacionDeMes(R);
        const S = Rpend.resumen;
        const reclamadas = R.resumen.noReportadas - S.noReportadas;
        const nTerm = R.resumen.terminadosQueReporta + (revision ? revision.terminados.length : 0);
        const hist = Object.entries(historial).sort(([a], [b]) => a.localeCompare(b)).slice(-6);
        return (
          <section className="rdl-resumen" aria-label="Resumen del mes">
            <p className="rama-res-suave" style={{ margin: '14px 0 8px' }}>
              Última comparación guardada: <strong>{fechaHora(guardado.actualizado)}</strong>
              {guardado.fallos && guardado.fallos.length > 0 && <> · <span className="rama-res-alerta">{guardado.fallos.length} procesos sin consultar en la Rama</span> <button type="button" className="rama-btn" onClick={() => comparar(true)} disabled={ocupado} title="Vuelve a consultar solo los procesos que fallaron, sin repetir todo">Reintentar los {guardado.fallos.length} que fallaron</button></>}
            </p>
            <div className="rdl-tarjetas">
              <div className={'rdl-tarjeta rdl-tarjeta--' + cal.color}><strong>{cal.pct == null ? '—' : cal.pct + '%'}</strong><span>reportado a tiempo</span><em>de {cal.total} actuaciones importantes</em></div>
              <div className={'rdl-tarjeta' + (S.noReportadas ? ' rdl-tarjeta--rojo' : ' rdl-tarjeta--verde')}><strong>{S.noReportadas}</strong><span>sin reportar (pendientes de reclamar)</span>{reclamadas > 0 && <em>{reclamadas} ya reclamadas</em>}</div>
              <div className={'rdl-tarjeta' + (R.resumen.tardias ? ' rdl-tarjeta--naranja' : '')}><strong>{R.resumen.tardias}</strong><span>reportadas tarde</span></div>
              <div className={'rdl-tarjeta' + (R.resumen.sinNovedadRDL ? ' rdl-tarjeta--naranja' : '')}><strong>{R.resumen.sinNovedadRDL}</strong><span>procesos con movimiento y sin ningún reporte</span></div>
              <div className={'rdl-tarjeta' + (nTerm ? ' rdl-tarjeta--naranja' : '')}><strong>{nTerm}</strong><span>procesos terminados que RDL sigue cobrando</span>{tarifa > 0 && nTerm > 0 && <em>≈ {pesos(nTerm * tarifa)} al mes sin IVA ({pesos(nTerm * tarifa * 1.19)} con IVA)</em>}</div>
            </div>
            <div className="rdl-cobro">
              {fac ? (
                <p style={{ margin: '0 0 4px' }}>
                  <strong>Factura {fac.numero}</strong>{fac.fecha ? ' del ' + dma(fac.fecha) : ''}: RDL cobró <strong>{fac.cantidad} procesos</strong> a {pesos(fac.precio)} cada uno = {pesos(fac.subtotalVigilancia)} + IVA{fac.total ? ' (total de la factura ' + pesos(fac.total) + (fac.otros.length ? ', con ' + fac.otros.map(o => o.cantidad + ' × ' + o.item.toLowerCase()).join(' y ') : '') + ')' : ''}.
                  {factura.url && <> <a href={factura.url} target="_blank" rel="noopener noreferrer">Abrir la factura</a></>}
                  {filasExcel && filasExcel.length > 0 && fac.cantidad !== filasExcel.length && <> <span className="badge badge-naranja" title="Compare la factura con su Excel mensual y con los procesos vigentes del portal">La factura cobra {fac.cantidad} y su Excel trae {filasExcel.length}</span></>}
                  {fac.cantidad > vigentes.length && <> <span className="badge badge-naranja" title="El portal tiene menos procesos vigentes que los que RDL cobra">En el portal hay {vigentes.length} vigentes</span></>}
                </p>
              ) : factura && factura.estado === 'sin-factura' ? (
                <p className="rama-res-suave" style={{ margin: '0 0 4px' }}>No encontré la «Factura RDL» de este mes en Soportes de gastos (puede que todavía no llegue, o que tenga otro nombre). Mientras tanto, escriba la tarifa:</p>
              ) : factura && factura.estado === 'no-legible' ? (
                <p className="rama-res-suave" style={{ margin: '0 0 4px' }}>Encontré «{factura.archivo}» pero no pude leerla. <a href={factura.url} target="_blank" rel="noopener noreferrer">Abrirla</a>. Escriba la tarifa a mano:</p>
              ) : !factura && liveMode ? <p className="rama-res-suave" style={{ margin: '0 0 4px' }}>Buscando la factura de RDL del mes…</p> : null}
              {!fac && (
                <label style={{ display: 'inline-flex', gap: 8, alignItems: 'center' }}>Tarifa por proceso al mes (sin IVA)
                  <input type="text" inputMode="numeric" value={tarifaManual} onChange={e => setTarifaManual(e.target.value)} onBlur={guardarTarifa} placeholder="4200" style={{ width: 110, textAlign: 'right' }} />
                </label>
              )}
            </div>
            {hist.length >= 2 && (
              <div className="rdl-hist" role="img" aria-label="Porcentaje reportado a tiempo por mes">
                {hist.map(([m, e]) => (
                  <div key={m} className="rdl-hist-col" title={NOMBRE_MES[+m.slice(5) - 1] + ': ' + (e.pct == null ? 'sin datos' : e.pct + '% a tiempo') + ' · ' + e.noReportadas + ' sin reportar · ' + e.tardias + ' tarde'}>
                    <span className={'rdl-hist-barra rdl-hist-barra--' + (e.pct == null ? 'gris' : e.pct >= 90 ? 'verde' : e.pct >= 70 ? 'naranja' : 'rojo')} style={{ height: (e.pct || 0) + '%' }} />
                    <em>{e.pct == null ? '—' : e.pct + '%'}</em><small>{NOMBRE_MES[+m.slice(5) - 1].slice(0, 3)}</small>
                  </div>
                ))}
              </div>
            )}
          </section>
        );
      })()}
      {error && <div className="rama-error" role="alert" style={{ marginTop: 10 }}><strong>No se pudo comparar.</strong> {error}</div>}
      {aviso && <div className="rama-hist-aviso" style={{ marginTop: 10 }}><span>{aviso}</span></div>}

      {revision && (
        <section className="cob-bloque">
          <h4 style={{ margin: '18px 0 6px' }}>1) Excel mensual de RDL contra el portal</h4>
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginBottom: 8 }}>
            <span className="badge badge-alerta">{revision.noEncontrados.length} no están en el portal</span>
            <span className="badge badge-naranja">{revision.terminados.length} terminados en el portal que RDL cobra</span>
            <span className="badge badge-gris">{revision.faltantesEnArchivo.length} vigentes del portal que RDL no incluyó</span>
          </div>
          <div style={{ marginBottom: 6 }}><IconTextButton icon="excel" variant="secondary" onClick={descargarRevision} disabled={generandoRev}>{generandoRev ? 'Generando…' : 'Descargar Excel de esta revisión'}</IconTextButton></div>
          <Tabla titulo="Procesos del Excel de RDL que NO están en el portal" claveDe={f => claveHallazgo.excelNoEncontrado(f, mes)} ayuda="RDL los vigila (y los cobra) y en el portal no existen: o falta crearlos aquí, o RDL tiene procesos que no son nuestros." filas={revision.noEncontrados} vacio="Todos los procesos del Excel están en el portal." columnas={colsRev} />
          <Tabla titulo="Terminados en el portal que RDL sigue reportando y cobrando" claveDe={f => claveHallazgo.excelTerminado(f, mes)} ayuda="Hay que pedirle a RDL que los saque de la vigilancia." filas={revision.terminados} vacio="RDL no tiene procesos terminados en su lista." columnas={colsRevAbrir} />
          <Tabla titulo="Vigentes del portal que RDL NO incluyó en su Excel" claveDe={f => claveHallazgo.excelFaltante(f, mes)} ayuda="Procesos activos que RDL no está vigilando: ahí no habrá informes diarios." filas={revision.faltantesEnArchivo} vacio="RDL incluyó todos los procesos vigentes del portal." columnas={colsRevAbrir} />
        </section>
      )}

      {R && <h4 style={{ margin: '22px 0 6px' }}>2) Informes diarios de RDL contra la Rama ({NOMBRE_MES[(mesSel || 1) - 1]} {anioSel})</h4>}
      {R && (
        <>
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', margin: '16px 0 10px' }}>
            <span className="badge badge-alerta">{R.resumen.noReportadas} importantes sin reportar</span>
            <span className="badge badge-naranja">{R.resumen.tardias} reportadas tarde</span>
            <span className="badge badge-naranja">{R.resumen.sinNovedadRDL} procesos sin ninguna novedad de RDL</span>
            <span className="badge badge-gris">{R.resumen.cobradosSinNovedad} del Excel sin novedad</span>
            <span className="badge badge-gris">{R.resumen.terminadosQueReporta} terminados que reporta</span>
            <span className="badge badge-gris">{R.resumen.enRdlNoPortal} reportados que no están en el portal</span>
            <span className="badge badge-verde">{R.resumen.reportadas} reportadas a tiempo</span>
          </div>
          <p className="rama-res-suave">{R.resumen.informesLeidos} informes de RDL leídos ({dma(R.rango.ini)} a {dma(R.rango.hasta)}) · {R.resumen.procesosReportadosPorRDL} procesos reportados por RDL · {R.resumen.procesosVigentesComparados} procesos vigentes comparados contra la Rama · {R.resumen.importantesEnRama} actuaciones importantes en la Rama · {R.resumen.enPlazo} dentro del plazo de 2 días hábiles (todavía no cuentan).</p>
          <div style={{ margin: '8px 0 14px' }}><IconTextButton icon="excel" variant="secondary" onClick={descargar} disabled={generando}>{generando ? 'Generando…' : 'Descargar Excel'}</IconTextButton></div>

          <Tabla titulo="Actuaciones importantes que RDL no reportó" claveDe={f => claveHallazgo.noReportada(f)} abierta ayuda="Están en la Rama, pasaron 2 días hábiles y RDL no las trajo en ningún informe del periodo. Es la evidencia para reclamar el seguimiento."
            filas={R.noReportadas} vacio="RDL reportó todas las actuaciones importantes."
            columnas={[{ t: 'Proceso', v: f => <>{abrir(f.proceso)}<br /><span className="rama-res-suave">{f.proceso.Demandante || ''}</span></> }, { t: 'Fecha', v: f => dma(f.fecha) }, { t: 'Actuación en la Rama', v: f => f.actuacion }, { t: 'Debió reportarla el', v: f => dma(f.limite) }, { t: '¿RDL lo cobra? (su Excel)', v: f => cobra(f.proceso) }, { t: 'Último auto (Drive de RDL)', v: f => enlaceDrive(f.drive) }]} />
          <Tabla titulo="Reportadas tarde" claveDe={f => claveHallazgo.tardia(f)} ayuda="RDL sí las reportó, pero pasados más de 2 días hábiles."
            filas={R.tardias} vacio="No hay actuaciones reportadas con retraso."
            columnas={[{ t: 'Proceso', v: f => abrir(f.proceso) }, { t: 'Actuación', v: f => f.actuacion }, { t: 'Fecha', v: f => dma(f.fecha) }, { t: 'La reportó el', v: f => dma(f.recibido) }, { t: 'Días hábiles de retraso', der: true, v: f => f.retraso }]} />
          <Tabla titulo="Procesos con novedades importantes y ninguna novedad de RDL" claveDe={f => claveHallazgo.sinNovedad(f, mes)} ayuda="En el mes la Rama muestra actuaciones importantes y RDL no trajo nada de ese proceso: probablemente no lo están vigilando."
            filas={R.sinNovedadRDL} vacio="Todos los procesos con novedades aparecen en los informes de RDL."
            columnas={[{ t: 'Proceso', v: f => <>{abrir(f.proceso)}<br /><span className="rama-res-suave">{f.proceso.Demandante || ''}</span></> }, { t: 'Actuaciones importantes en la Rama', der: true, v: f => f.importantes }]} />
          <Tabla titulo="Procesos del Excel mensual sin ninguna novedad de RDL" claveDe={f => claveHallazgo.cobradoSinNovedad(f, mes)} ayuda={filasExcel ? 'RDL los incluye en su Excel (los cobra) y no reportó nada de ellos en el mes. La columna dice si la Rama sí tuvo movimiento.' : 'Suba el Excel mensual de RDL para ver esta lista.'}
            filas={R.cobradosSinNovedad} vacio={filasExcel ? 'Todos los procesos del Excel tuvieron alguna novedad.' : 'Falta el Excel mensual de RDL.'}
            columnas={[{ t: 'Radicado', v: f => f.radicado }, { t: 'Consecutivo', v: f => f.consecutivo }, { t: 'Demandante', v: f => f.demandante }, { t: 'Movimiento en la Rama', der: true, v: f => f.movimientoRama == null ? 'no consultado' : f.movimientoRama }]} />
          <Tabla titulo="Terminados en el portal que RDL sigue reportando" claveDe={f => claveHallazgo.terminado(f, mes)} ayuda="Si los cobra, hay que pedirle que los saque de la vigilancia."
            filas={R.terminadosQueReporta} vacio="RDL no reportó procesos terminados."
            columnas={[{ t: 'Proceso', v: f => abrir(f.proceso) }, { t: 'Radicado', v: f => onAbrirProceso && f.proceso ? <button type="button" className="celda-enlace" onClick={() => onAbrirProceso(f.proceso.id)} title="Abrir este proceso">{f.radicado}</button> : f.radicado }, { t: 'Última novedad', v: f => dma(f.ultima) }, { t: 'Último auto (Drive de RDL)', v: f => enlaceDrive(f.drive) }]} />
          <Tabla titulo="RDL los reporta y no están en el portal" claveDe={f => claveHallazgo.noPortal(f, mes)} filas={R.enRdlNoPortal} vacio="Todos los procesos que RDL reportó están en el portal."
            columnas={[{ t: 'Radicado', v: f => f.radicado }, { t: 'Despacho', v: f => f.despacho }, { t: 'Demandante', v: f => f.demandante }, { t: 'Última novedad', v: f => dma(f.ultima) }, { t: 'Último auto (Drive de RDL)', v: f => enlaceDrive(f.drive) }]} />
          {(diferenciasTodas.length > 0 || fueraTodas.length > 0 || ignoradosTotal > 0) && (
            <section className="cob-bloque" style={{ marginTop: 22 }}>
              <h4 style={{ margin: '0 0 6px' }}>Lo que NO es novedad y los datos por corregir</h4>
              <Tabla titulo="Mismo proceso con datos distintos (para corregir)" ayuda="El portal cruzó estos procesos por el número corto y las partes: son el mismo proceso, pero el radicado no coincide. Hay que corregir el dato en el portal o pedirle a RDL que lo corrija (queda en el correo a RDL)."
                filas={diferenciasTodas} vacio="No hay procesos con datos distintos."
                columnas={[{ t: 'Origen', v: f => f.origen }, { t: 'Radicado de RDL', v: f => f.fila.radicado }, { t: 'Proceso en el portal', v: f => onAbrirProceso ? <button type="button" className="celda-enlace" onClick={() => onAbrirProceso(f.proceso.id)} title="Abrir este proceso"><strong>{f.proceso.Radicado}</strong><br /><span className="rama-res-suave">{f.proceso.Cliente || ''}</span></button> : <strong>{f.proceso.Radicado}</strong> }, { t: 'Radicado del portal', v: f => f.proceso.NoCompleto || '—' }, { t: 'Diferencia', v: f => f.diferencias.length ? f.diferencias.map(d => d.campo).join(', ') : 'Solo coincidieron por el número corto y las partes' }]} />
              <Tabla titulo="Seguimiento fuera del portal (apoderado Daniel): no son novedades" ayuda="RDL los vigila y Lexara les hace seguimiento, pero fuera del portal: se tienen en cuenta y no se marcan como «no están en el portal»."
                filas={fueraTodas} vacio="No hay procesos de seguimiento fuera del portal."
                columnas={[{ t: 'Origen', v: f => f.origen }, { t: 'Radicado', v: f => f.radicado }, { t: 'Demandante', v: f => f.demandante }, { t: 'Demandado', v: f => f.demandado }, { t: 'Apoderado', v: f => f.apoderado }]} />
              {ignoradosTotal > 0 && <p className="rama-res-suave" style={{ margin: '4px 0' }}>{ignoradosTotal} {ignoradosTotal === 1 ? 'proceso se dejó' : 'procesos se dejaron'} por fuera de las novedades (Supersociedades 76534 y 39696).</p>}
            </section>
          )}
          {incluir && (
            <section className="cob-bloque" style={{ marginTop: 22 }}>
              <h4 style={{ margin: '0 0 6px' }}>3) Informar a RDL</h4>
              <p className="rama-res-suave" style={{ margin: '0 0 8px' }}>Arma un <strong>borrador de correo para RDL</strong> con lo que va bien y lo que hay que mejorar. Marque lo que quiere incluir; queda en los Borradores de Soporte, con copia a Gerencia, para que lo revise: <strong>no se envía solo</strong>.</p>
              <div className="cob-checks">
                {seccionesDelCorreoRDL(Rpend, revisionPend, diferenciasTodas.length).map(s => (
                  <label key={s.id} className={'cob-check' + (s.n === 0 ? ' cob-check--vacio' : '')}>
                    <input type="checkbox" checked={!!incluir[s.id]} disabled={s.n === 0} onChange={e => setIncluir(prev => ({ ...prev, [s.id]: e.target.checked }))} />
                    <span><strong className={s.tipo === 'bueno' ? 'cob-bueno' : ''}>{s.tipo === 'bueno' ? '✓ ' : ''}{s.nombre}</strong> <span className="rama-res-suave">({s.id === 'bueno' ? 'reconocimiento' : s.n})</span></span>
                  </label>
                ))}
                <label className="cob-check"><input type="checkbox" checked={adjuntarExcel} onChange={e => setAdjuntarExcel(e.target.checked)} /><span>Adjuntar el Excel con el detalle completo</span></label>
              </div>
              <label style={{ display: 'block', marginTop: 8 }}>Nota adicional (opcional)<textarea rows={2} value={notaRDL} onChange={e => setNotaRDL(e.target.value)} placeholder="Algo más que quiera decirle a RDL" style={{ width: '100%' }} /></label>
              <div style={{ marginTop: 10 }}><button type="button" className="btn-primary rama-btn" onClick={crearCorreoParaRDL} disabled={creandoCorreo || !Object.values(incluir).some(Boolean)}>{creandoCorreo ? 'Creando borrador…' : 'Crear borrador de correo para RDL'}</button></div>
            </section>
          )}
        </>
      )}
    </div>
    </CtxReclamos.Provider>
  );
}

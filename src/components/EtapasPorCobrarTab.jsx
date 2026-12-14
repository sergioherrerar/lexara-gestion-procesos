import { useEffect, useMemo, useRef, useState } from 'react';
import ValidarEtapaModal from './ValidarEtapaModal';
import { stripHtml, mensajeError, parseMonto, fmtMonto, leerCorreosBandeja, listarValidacionesCobro, webUrlContratoDelProceso, webUrlDeArchivo, claveValidacionCobro, leerArchivoCobros, guardarArchivoCobros, ordenCompraNumero, fechaFromPartes, normalize, facturaNumero, facturaForOrdenCompra } from '../lib/graph';
import { resumenesDeLote } from '../lib/novedadesRama';
import { generarExcelEtapas, generarExcelValidacionCliente } from '../lib/etapasPorCobrarExcel';
import { esOrdenGrupoColmedica } from '../lib/correoSolicitudDocumento';
import { RUTAS_CARPETAS_ENTIDAD } from '../config';
import { facturaManualDeOrden } from '../lib/cruceFacturasOrdenes';
import { cubreEtapaDeContrato } from '../lib/etapasPorCobrar';
import { CORREO_GERENCIA_ACCESO } from '../lib/solicitudAccesoExpediente';
import { consultarRama, numerosDelProceso } from '../lib/ramaJudicial';
import { urlsSamai } from '../lib/samai';
import { useOrdenesEstado } from '../hooks/useOrdenesEstado';
import { ordenesVigentes } from '../lib/ordenesCompraGestion';
import { procesosDeCorreo } from '../lib/ramaResumen';
import { etiquetaEtapa } from '../lib/propuestaServicios';
import { pendientesObsoletosDeCobro, hashTexto, smmlvDelAnio, etapasConOrdenSinFactura, etapasDeContratosMensuales, CONTRATOS_MENSUALES, etapasSinCobrar, reglaDeEtapa, detectarEnActuaciones, detectarEnHistorico, detectarPoderEnCorreos, borradorDeCobro } from '../lib/etapasPorCobrar';

// «Etapas por cobrar» (2026-11-27, pedido del usuario). En Informes se REVISA (qué etapas de las formas de pago ya pasaron y todavía no tienen factura ni orden de compra) y en Administración, además,
// se GENERA la orden de compra o la factura de esa etapa (abre el borrador ya lleno; no se guarda hasta «Guardar cambios»). Se revisan todos los procesos que tienen etapas sin cobrar. Es una pista con su evidencia:
// nunca marca «cumplida» ni factura sola.
const dma = f => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(f || ''); return m ? m[3] + '-' + m[2] + '-' + m[1] : ''; };
const CLAVE_SMMLV = 'lexara-smmlv';
// Accesos rápidos a la pieza del proceso (2026-12-01, pedido del usuario): la carpeta del proceso en SharePoint y, si es de lo contencioso administrativo, el expediente digital en SAMAI.
const estadoVTTexto = p => String((p && p.EstadoVT) || '').replace(/<[^>]*>/g, '').trim();
const procesoTerminado = p => /termin/i.test(estadoVTTexto(p));
// Estado del proceso en el portal (Estado V/T): VIGENTE, TERMINADO o EN REVISION. Solo se muestra; se cambia en la ficha del proceso.
function EstadoProceso({ proceso }){
  if(!proceso) return null;
  const t = estadoVTTexto(proceso);
  const clase = /termin/i.test(t) ? 'badge-gris' : /revis/i.test(t) ? 'badge-naranja' : t ? 'badge-verde' : 'badge-gris';
  const nombre = t ? t.charAt(0).toUpperCase() + t.slice(1).toLowerCase() : 'Sin estado';
  return <div style={{ marginTop: 4 }}><span className={'badge ' + clase} title="Estado V/T del proceso en el portal. Se cambia en la ficha del proceso.">Estado: {nombre}</span></div>;
}
function EnlacesProceso({ proceso }){
  if(!proceso) return null;
  const lc = proceso.LinkCarpeta;
  const carpeta = lc ? (typeof lc === 'object' ? (lc.Url || '') : String(lc)) : '';
  const samai = urlsSamai(numerosDelProceso(proceso).principal, proceso.Despacho);
  if(!carpeta && !samai) return <div className="rama-res-suave" style={{ marginTop: 4, fontSize: 12 }}>Sin carpeta vinculada</div>;
  return (
    <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginTop: 4, fontSize: 12.5 }}>
      {carpeta ? <a className="celda-enlace" href={carpeta} target="_blank" rel="noopener noreferrer" title="Abrir la carpeta de este proceso en SharePoint">Carpeta</a> : <span className="rama-res-suave" title="Este proceso no tiene el link a la carpeta: ábralo para vincularla">Sin carpeta</span>}
      {samai && <a className="celda-enlace" href={samai.expediente} target="_blank" rel="noopener noreferrer" title="Abrir el expediente digital de este proceso en SAMAI (pide la sesión de SAMAI)">Expediente SAMAI</a>}
    </div>
  );
}

export default function EtapasPorCobrarTab({ modo = 'informes', procesos, formasPago, facturas, ordenesCompra: ordenesTodas, clientes, config, liveMode, notify, canWrite, onAbrirBorradorOrdenCompra, onAbrirBorradorFactura, onAbrirProceso, onAbrirFormaPago, miNombre, pendientes: pendientesDelPortal, onCrearPendiente, onQuitarPendienteAuto }){
  const admin = modo === 'administracion' || (!!onAbrirBorradorOrdenCompra && !!onAbrirBorradorFactura);   // en Informes solo si el usuario tiene el módulo Administración (App.jsx pasa las funciones)
  // Las órdenes de compra ANULADAS no cuentan (ni como cobradas ni como «con orden, sin factura»); de las vigentes se muestra cuándo se pidió el correo de solicitud.
  const { estado: estadoOrdenes } = useOrdenesEstado();
  const ordenesCompra = useMemo(() => ordenesVigentes(ordenesTodas, estadoOrdenes), [ordenesTodas, estadoOrdenes]);
  const [resultados, setResultados] = useState(null);   // clave -> { estado: 'pasada'|'sin-evidencia'|'manual', evidencia }
  const [fase, setFase] = useState('');
  const [progreso, setProgreso] = useState({ hecho: 0, total: 0 });
  const [error, setError] = useState('');
  const [filtro, setFiltro] = useState('pasadas');
  const [smmlv, setSmmlv] = useState(() => { try{ return localStorage.getItem(CLAVE_SMMLV) || ''; }catch(e){ return ''; } });
  const cancelar = useRef(false);
  // Revisión recordada (2026-12-01): lo último que se revisó queda guardado en SharePoint para todo el equipo; al abrir la pestaña se ve al instante y, si tiene más de 24 horas o hay etapas nuevas, se
  // revisa sola, y solo se vuelve a consultar la Rama de los procesos con actuaciones nuevas o con otro Histórico.
  const [cache, setCache] = useState(undefined);   // undefined: cargando; null: no hay; { generado, procesos }
  const [parametros, setParametros] = useState({});   // { smmlv: { 2026: 1750905 } } compartido
  const [estadisticas, setEstadisticas] = useState(null);   // { consultados, reutilizados } de la última revisión de esta sesión
  const autoHecha = useRef(false);
  const [validaciones, setValidaciones] = useState({});   // clave contrato+etapa -> certificación del abogado
  const [validando, setValidando] = useState(null);   // fila que se está validando
  // Observaciones por etapa (2026-12-09, pedido del usuario): hay procesos cuyo Histórico menciona una etapa que en realidad NO ha pasado. Con una observación + «dejar pendiente», la etapa queda EN ESPERA (no sale como «ya pasó»
  // ni en la campana) hasta que alguien la quite porque efectivamente pasó. Se guarda para todo el equipo por contrato + etapa (observaciones-etapas.json).
  const [observaciones, setObservaciones] = useState({});   // claveValidacion -> { texto, enEspera, por, fecha }
  const [editandoObs, setEditandoObs] = useState(null);   // { clave, texto, enEspera }
  const [guardandoObs, setGuardandoObs] = useState(false);
  useEffect(() => {
    if(!liveMode) return undefined;
    let vivo = true;
    const cargar = async intento => {
      try{
        const v = await listarValidacionesCobro(config);
        if(!vivo) return;
        setValidaciones(prev => ({ ...v, ...prev }));   // lo certificado en esta pantalla no se pierde si la lectura vino incompleta
        if(v.__fallidas > 0){
          if(intento < 2) setTimeout(() => { if(vivo) cargar(intento + 1); }, 2500);
          else notify?.('No se pudieron leer ' + v.__fallidas + ' validaciones guardadas de las etapas (se ven como «sin validar»). Recargue la página; si sigue igual, avise a soporte.', 'error');
        }
      }catch(e){
        console.error(e);
        if(!vivo) return;
        if(intento < 2) setTimeout(() => { if(vivo) cargar(intento + 1); }, 2500);
        else notify?.('No se pudieron cargar las validaciones de las etapas (' + mensajeError(e) + '). Se ven como «sin validar»: recargue la página.', 'error');
      }
    };
    cargar(0);
    return () => { vivo = false; };
  }, [liveMode]);   // eslint-disable-line react-hooks/exhaustive-deps
  const url = config?.RAMA_JUDICIAL_URL;

  const pendientes = useMemo(() => etapasSinCobrar({ formasPago, facturas, ordenesCompra, procesos, parseMonto }), [formasPago, facturas, ordenesCompra, procesos]);
  const conProceso = pendientes.filter(x => x.proceso);
  // Etapas con valor 0 en la forma de pago: no se cuentan como por cobrar, pero se listan para que se pueda revisar si falta el valor.
  const sinValor = useMemo(() => etapasSinCobrar({ formasPago, facturas, ordenesCompra, procesos, parseMonto, sinValor: true }), [formasPago, facturas, ordenesCompra, procesos]);
  // Etapas con orden de compra y todavía sin factura (plata autorizada que falta facturar) y selector de vista.
  const sinFacturar = useMemo(() => etapasConOrdenSinFactura({ formasPago, facturas, ordenesCompra, procesos, parseMonto, facturasManuales: estadoOrdenes.facturasManuales }), [formasPago, facturas, ordenesCompra, procesos, estadoOrdenes]);
  const [vistaCobro, setVistaCobro] = useState('porCobrar');   // 'porCobrar' | 'sinFacturar'
  const salariosDe = lista => lista.reduce((s, x) => s + (x.salarios > 0 && x.salarios <= 500 ? x.salarios : 0), 0);
  const fmtSalarios = n => n.toLocaleString('es-CO', { maximumFractionDigits: 1 });
  const [generandoExcel, setGenerandoExcel] = useState(false);
  async function descargarExcel(){
    setGenerandoExcel(true);
    try{
      // etapas con el pendiente «Solicitar orden de compra…» ya creado (orden pedida)
      const pedidas = new Set(pendientes.filter(x => x.proceso && (pendientesDelPortal || []).some(q => q.Pendiente === 'Solicitar orden de compra del proceso ' + (x.proceso.Radicado || '') + ' por la etapa ' + etiquetaEtapa(x.etapa))).map(x => x.clave));
      const d = new Date();
      await generarExcelEtapas('Etapas por cobrar ' + d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'), {
        pendientes, resultados: resultadosEf, observaciones, validaciones, sinFacturar, etiquetaEtapa, claveValidacion: claveValidacionCobro, numeroOrden: ordenCompraNumero,
        fechaOrden: x => fechaFromPartes(x.orden.Dia, x.orden.Mes, x.orden.Anio), pedidas,
      });
      notify?.('Excel de Etapas por cobrar generado: resumen por cliente, etapas por cobrar y órdenes sin facturar.', 'success');
    }catch(err){ console.error(err); notify?.('No se pudo generar el Excel: ' + mensajeError(err), 'error'); }
    finally{ setGenerandoExcel(false); }
  }
  // Excel para el Grupo Colmédica (2026-12-14): dos grupos de etapas de contrato por cobrar de sus entidades — (1) las que ya tienen la PIEZA asociada (validadas con «Validar la etapa»: listas para solicitar la
  // orden de compra) y (2) las que el equipo dejó «en espera» (parecen por cobrar pero no han ocurrido) para que el cliente las valide.
  const claveObs = x => claveValidacionCobro(x.fp.Contrato, x.etapa);
  const esColmedica = x => !!x.proceso && esOrdenGrupoColmedica({ RazonSocial: x.proceso.Cliente, Entidad: x.proceso.Entidad }, null);
  const enEsperaColmedica = pendientes.filter(x => { const o = observaciones[claveObs(x)]; return esColmedica(x) && o && o.enEspera && !o.noAplica; });
  const conPiezaColmedica = pendientes.filter(x => { const o = observaciones[claveObs(x)]; return esColmedica(x) && !(o && (o.enEspera || o.noAplica)) && !!(validaciones[claveObs(x)] || {}).pieza; });
  async function descargarExcelColmedica(){
    if(!pendientes.some(esColmedica)){ notify?.('No hay etapas del Grupo Colmédica con pieza asociada ni en espera.', 'info'); return; }
    try{
      const d = new Date();
      // Las validaciones se vuelven a leer de SharePoint justo antes de armar el Excel (lo que está en pantalla puede no haber terminado de cargar) y se unen con lo ya cargado.
      let vals = validaciones;
      if(liveMode){ try{ vals = { ...(await listarValidacionesCobro(config)), ...validaciones }; }catch(e){ console.error(e); } }
      const conPiezaAct = pendientes.filter(x => { const o = observaciones[claveObs(x)]; return esColmedica(x) && !(o && (o.enEspera || o.noAplica)) && !!(vals[claveObs(x)] || {}).pieza; });
      const ordenar = lista => lista.slice().sort((a, b) => String(a.proceso.Entidad || a.proceso.Cliente || '').localeCompare(String(b.proceso.Entidad || b.proceso.Cliente || ''), 'es') || String(a.proceso.Radicado || '').localeCompare(String(b.proceso.Radicado || ''), 'es', { numeric: true }));
      const base = x => ({ entidad: x.proceso.Entidad || x.proceso.Cliente || '', cliente: x.proceso.Cliente || '', radicado: x.proceso.Radicado || '', completo: x.proceso.NoCompleto || '', despacho: x.proceso.Despacho || '', estadoProceso: estadoVTTexto(x.proceso) || '', etapa: etiquetaEtapa(x.etapa), contrato: x.fp.Contrato || '' });
      const dmaTxt = f => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(f || ''); return m ? m[3] + '/' + m[2] + '/' + m[1] : ''; };
      const conPieza = ordenar(conPiezaAct).map(x => { const v = vals[claveObs(x)] || {}; const dt = v.detectado || null;
        return { ...base(x), pieza: v.pieza && v.pieza.nombre ? v.pieza.nombre : '', certificadaPor: v.certificadoPor || '', fechaCertificacion: dmaTxt(v.fecha), detectado: dt ? [dt.origen, dt.fecha ? dmaTxt(dt.fecha) : '', dt.texto].filter(Boolean).join(' · ') : '' }; });
      const enEspera = ordenar(enEsperaColmedica).map(x => ({ ...base(x), observacion: String((observaciones[claveObs(x)] || {}).texto || '').trim() }));
      // Hoja 3: todas las etapas de cada contrato (de los procesos del Grupo Colmédica que tienen algo por cobrar), en orden, con la factura de las ya cobradas y la siguiente por cobrar.
      const mismoC = (a, b) => !!normalize(a) && normalize(a) === normalize(b);
      const fpVistas = new Set(), contratos = [];
      pendientes.filter(x => esColmedica(x) && !(observaciones[claveObs(x)] || {}).noAplica).forEach(x => { if(!fpVistas.has(x.fp.id)){ fpVistas.add(x.fp.id); contratos.push(x); } });
      const etapasContrato = [];
      ordenar(contratos).forEach(x0 => {
        const fp = x0.fp; let hayFilas = false; const filasFp = [];
        [1, 2, 3, 4, 5, 6].forEach(n => {
          const etapa = String(fp['Pago' + n] || '').trim(); if(!etapa) return;
          const esPct = /^\s*%/.test(etapa);
          const ords = esPct ? [] : (ordenesCompra || []).filter(o => mismoC(o.Contrato, fp.Contrato) && cubreEtapaDeContrato(o, etapa, fp, parseMonto)).sort((a, b) => (Number(b.id) || 0) - (Number(a.id) || 0));
          const directas = esPct ? [] : (facturas || []).filter(f => mismoC(f.Contrato, fp.Contrato) && String(f.EstadoFactura || '').toLowerCase() !== 'anulada' && cubreEtapaDeContrato(f, etapa, fp, parseMonto));
          const porEtapa = (facturas || []).filter(f => mismoC(f.Contrato, fp.Contrato) && f.EtapaContrato && normalize(f.EtapaContrato) === normalize(etapa) && String(f.EstadoFactura || '').toLowerCase() !== 'anulada');
          const deOrdenes = ords.map(o => facturaManualDeOrden(o, facturas || []) || facturaForOrdenCompra(facturas || [], o)).filter(Boolean);
          const fac = [...directas, ...porEtapa, ...deOrdenes].sort((a, b) => Number(facturaNumero(b)) - Number(facturaNumero(a)))[0] || null;
          const guardada = String(fp['FacturaPago' + n] || '').trim();
          const pend = pendientes.find(p => p.fp.id === fp.id && p.n === n);
          const ob = pend ? (observaciones[claveObs(pend)] || {}) : {};
          const v = pend ? vals[claveObs(pend)] : null;
          let estado;
          if(fac || guardada) estado = 'Cobrada';
          else if(ords.length) estado = 'Con orden de compra - falta factura';
          else if(!pend) estado = 'Sin valor - no se cobra';   // etapa con valor 0 en la forma de pago
          else if(ob.noAplica) estado = 'No aplica';
          else if(ob.enEspera) estado = 'Por cobrar - en espera';
          else if(v && v.pieza) estado = 'Por cobrar - con pieza asociada';
          else estado = 'Por cobrar - sin validar';
          if(estado.startsWith('Por cobrar')) hayFilas = true;
          const fechaF = fac ? (fechaFromPartes(fac.Dia, fac.Mes, fac.Anio) || fac.Fecha || '') : '';
          filasFp.push({ entidad: x0.proceso.Entidad || x0.proceso.Cliente || '', cliente: x0.proceso.Cliente || '', radicado: x0.proceso.Radicado || '', completo: x0.proceso.NoCompleto || '', contrato: fp.Contrato || '', n, etapa: etiquetaEtapa(etapa), estado,
            factura: fac ? facturaNumero(fac) : guardada, fechaFactura: dmaTxt(fechaF), orden: ords[0] ? ordenCompraNumero(ords[0]) : '', pieza: v && v.pieza && v.pieza.nombre ? v.pieza.nombre : '', piezaUrl: v && v.pieza && v.pieza.webUrl ? v.pieza.webUrl : '',
            linkContrato: x0.proceso.LinkContrato ? (typeof x0.proceso.LinkContrato === 'object' ? (x0.proceso.LinkContrato.Url || '') : String(x0.proceso.LinkContrato)) : '', siguiente: false,
            piezaRef: v && v.pieza && v.pieza.id && v.pieza.driveId ? { driveId: v.pieza.driveId, id: v.pieza.id } : null, _proceso: x0.proceso });
        });
        const sig = filasFp.find(f => f.estado.startsWith('Por cobrar')); if(sig) sig.siguiente = true;
        if(hayFilas) etapasContrato.push(...filasFp);
      });
      // Enlaces que faltan: la pieza validada que se guardó sin su enlace y el contrato cuando el proceso no tiene «Link contrato» (se busca el documento en la carpeta del proceso; no se crea ningún enlace compartido nuevo).
      if(liveMode){
        const porProceso = new Map();
        for(const f of etapasContrato){
          if(!f.piezaUrl && f.piezaRef){ f.piezaUrl = await webUrlDeArchivo(f.piezaRef.driveId, f.piezaRef.id); }
          if(!f.linkContrato){
            const k = f.contrato + '|' + f.radicado;
            if(!porProceso.has(k)) porProceso.set(k, await webUrlContratoDelProceso(config, RUTAS_CARPETAS_ENTIDAD, f._proceso));
            f.linkContrato = porProceso.get(k);
          }
        }
      }
      await generarExcelValidacionCliente('Etapas por validar Grupo Colmedica ' + d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'), { conPieza, enEspera, etapasContrato });
      notify?.('Excel para el Grupo Colmédica generado: ' + conPieza.length + ' con pieza asociada, ' + enEspera.length + ' en espera y el cobro de ' + new Set(etapasContrato.map(e => e.contrato)).size + ' contratos.', 'success');
    }catch(err){ console.error(err); notify?.('No se pudo generar el Excel para Colmédica: ' + mensajeError(err), 'error'); }
  }
  const selectorVista = (
    <div className="rama-chips" role="group" aria-label="Qué etapas ver" style={{ margin: '4px 0 12px' }}>
      <button type="button" className={'rama-chip' + (vistaCobro === 'porCobrar' ? ' activo' : '')} aria-pressed={vistaCobro === 'porCobrar'} onClick={() => setVistaCobro('porCobrar')} title="Etapas que ya pasaron (o pueden haber pasado) y todavía no tienen ni orden de compra ni factura">Por cobrar <span>{pendientes.length}</span></button>
      <button type="button" className={'rama-chip' + (vistaCobro === 'sinFacturar' ? ' activo' : '')} aria-pressed={vistaCobro === 'sinFacturar'} onClick={() => setVistaCobro('sinFacturar')} title="Ya tienen orden de compra pero todavía no se ha hecho la factura: es plata autorizada que falta facturar">Con orden de compra, falta facturar <span>{sinFacturar.length}</span></button>
      <button type="button" className="rama-chip" onClick={descargarExcel} disabled={generandoExcel} title="Descarga un Excel con el resumen por cliente (salarios mínimos pendientes), las etapas por cobrar con su evidencia y validación, y las que tienen orden y falta facturar" style={{ marginLeft: 'auto' }}>{generandoExcel ? 'Generando…' : 'Excel'}</button>
      <button type="button" className="rama-chip" onClick={descargarExcelColmedica} title="Descarga un Excel para enviar al Grupo Colmédica (una hoja resumen con una fila por proceso, ✓ en las etapas por cobrar, la factura de las cobradas y los enlaces a la pieza y al contrato, más las hojas de detalle): las etapas que ya tienen la pieza asociada (listas para solicitar la orden de compra) y las que el equipo dejó «en espera» (parecen por cobrar pero no han ocurrido), con una columna para que ellos confirmen o corrijan">Excel Colmédica <span>{conPiezaColmedica.length + enEsperaColmedica.length}</span></button>
    </div>
  );
  const deMensuales = useMemo(() => etapasDeContratosMensuales(formasPago), [formasPago]);

  // Resultado de cada etapa a partir de lo recordado (sin consultar nada). Las que no tienen proceso o no se detectan solas se calculan directo.
  function desdeCache(c){
    const r = {};
    pendientes.forEach(x => {
      if(!x.proceso){ r[x.clave] = { estado: 'sin-proceso' }; return; }
      if(!reglaDeEtapa(x.etapa)){ r[x.clave] = { estado: 'manual' }; return; }
      const e = c && c.procesos && c.procesos[String(x.proceso.id)] && c.procesos[String(x.proceso.id)].etapas[x.clave];
      if(e && e.etapa === x.etapa) r[x.clave] = e.res;
    });
    return r;
  }
  async function revisar({ forzar = false, auto = false } = {}){
    if(fase) return;
    setError(''); cancelar.current = false;
    try{
      const resultado = {};
      // procesos distintos con etapas sin cobrar
      const porProceso = new Map();
      pendientes.forEach(x => { if(x.proceso){ if(!porProceso.has(x.proceso.id)) porProceso.set(x.proceso.id, { proceso: x.proceso, etapas: [] }); porProceso.get(x.proceso.id).etapas.push(x); } });
      const objetivos = [...porProceso.values()];
      const radDe = p => { const r = numerosDelProceso(p).principal; return r && r.length === 23 ? r : ''; };
      // 1) La fecha de la última actuación de cada proceso (consulta liviana, por lotes): solo se vuelve a leer a fondo lo que cambió.
      const ultimas = {};
      if(liveMode && url){
        setFase('rama'); setProgreso({ hecho: 0, total: objetivos.length });
        const rads = [...new Set(objetivos.map(o => radDe(o.proceso)).filter(Boolean))];
        for(let i = 0; i < rads.length; i += 15){ try{ Object.assign(ultimas, await resumenesDeLote(url, rads.slice(i, i + 15))); }catch(e){ /* se lee proceso por proceso */ } }
      }
      const previo = (cache && cache.procesos) || {};
      const huellaDe = o => hashTexto(stripHtml(String(o.proceso.Historico || '')));
      const ultDe = o => { const u = ultimas[radDe(o.proceso)]; return u && u.ok && u.fechaUltimaActuacion ? String(u.fechaUltimaActuacion).slice(0, 10) : null; };
      const reutilizar = new Set();
      if(!forzar) objetivos.forEach(o => {
        const e = previo[String(o.proceso.id)]; const ult = ultDe(o);
        if(!e || ult === null || e.ult !== ult || e.hh !== huellaDe(o)) return;
        // las etapas de «entrega de poder» sin evidencia se vuelven a mirar siempre (el correo puede haber llegado)
        if(o.etapas.every(x => { const g = e.etapas[x.clave]; return g && g.etapa === x.etapa && !(reglaDeEtapa(x.etapa)?.tipo === 'poder' && g.res && g.res.estado === 'sin-evidencia'); })) reutilizar.add(String(o.proceso.id));
      });
      const aConsultar = objetivos.filter(o => !reutilizar.has(String(o.proceso.id)));
      // 2) correos del poder (solo si alguna etapa pendiente de consultar es «Entrega de poder»)
      let correos = [];
      if(liveMode && aConsultar.some(o => o.etapas.some(x => reglaDeEtapa(x.etapa)?.tipo === 'poder'))){
        setFase('correos');
        try{ const d = new Date(); d.setDate(d.getDate() - 400); correos = await leerCorreosBandeja(CORREO_GERENCIA_ACCESO || 'gerencia@lexaraabogados.com', d.toISOString().slice(0, 10)); }
        catch(e){ console.error(e); if(!auto) setError('No se pudo leer el correo de Gerencia para detectar los poderes: ' + mensajeError(e)); }
      }
      // 3) lo reutilizado se copia; lo demás se consulta (3 a la vez)
      const nuevoCache = {};
      objetivos.filter(o => reutilizar.has(String(o.proceso.id))).forEach(o => { const e = previo[String(o.proceso.id)]; nuevoCache[String(o.proceso.id)] = e; o.etapas.forEach(x => { resultado[x.clave] = e.etapas[x.clave].res; }); });
      setFase('rama'); setProgreso({ hecho: reutilizar.size, total: objetivos.length });
      let indice = 0, hechos = reutilizar.size;
      await Promise.all(Array.from({ length: 3 }, async () => {
        while(indice < aConsultar.length && !cancelar.current){
          const o = aConsultar[indice++];
          let actuaciones = [], ultLeida = ultDe(o);
          if(liveMode && url){
            try{ const rad = radDe(o.proceso); if(rad){ const d = await consultarRama(url, rad, { paginas: 3, forzar: true }); const p0 = d.procesos && d.procesos[0]; actuaciones = (p0 && p0.actuaciones) || []; if(ultLeida === null && p0 && p0.fechaUltimaActuacion) ultLeida = String(p0.fechaUltimaActuacion).slice(0, 10); } }
            catch(e){ /* sin Rama para este proceso: se mira el Histórico */ }
          }
          const historico = stripHtml(String(o.proceso.Historico || ''));
          const guardar = {};
          o.etapas.forEach(x => {
            const regla = reglaDeEtapa(x.etapa);
            let res;
            if(!regla) res = { estado: 'manual' };
            else{
              let ev = null;
              if(regla.tipo === 'poder') ev = detectarPoderEnCorreos(correos, o.proceso, procesosDeCorreo);
              else ev = detectarEnActuaciones(regla, actuaciones) || detectarEnHistorico(regla, historico);
              res = ev ? { estado: 'pasada', evidencia: ev, nombre: regla.nombre } : { estado: 'sin-evidencia', nombre: regla.nombre };
            }
            resultado[x.clave] = res; guardar[x.clave] = { etapa: x.etapa, res };
          });
          nuevoCache[String(o.proceso.id)] = { ult: ultLeida || '', hh: huellaDe(o), etapas: guardar };
          hechos++; setProgreso({ hecho: hechos, total: objetivos.length });
        }
      }));
      pendientes.filter(x => !x.proceso).forEach(x => { resultado[x.clave] = { estado: 'sin-proceso' }; });
      setResultados(resultado);
      setEstadisticas({ consultados: Math.min(indice, aConsultar.length), reutilizados: reutilizar.size });
      if(liveMode && url && !cancelar.current){
        const c = { generado: new Date().toISOString(), procesos: nuevoCache };
        setCache(c);
        guardarArchivoCobros(config, 'revision-etapas.json', c).catch(e => console.warn('No se pudo guardar la revisión de etapas:', e));
      }
      const n = Object.values(resultado).filter(r => r.estado === 'pasada').length;
      if(!auto) setFiltro(n ? 'pasadas' : 'todas');
      notify?.((auto ? 'Etapas por cobrar revisadas automáticamente' : 'Revisión lista') + ': ' + n + ' etapas ya pasaron y no tienen factura ni orden de compra' + (reutilizar.size ? ' (' + reutilizar.size + ' procesos sin cambios, no se consultaron de nuevo).' : '.'), n ? 'info' : 'success');
    }catch(err){ console.error(err); setError(mensajeError(err)); }
    finally{ setFase(''); }
  }

  // Al abrir: se carga lo recordado y los parámetros compartidos; se muestra al instante y se revisa sola si hace falta.
  useEffect(() => {
    if(!liveMode){ setCache(null); return undefined; }
    let vivo = true;
    Promise.all([leerArchivoCobros(config, 'revision-etapas.json').catch(() => null), leerArchivoCobros(config, 'parametros.json').catch(() => null), leerArchivoCobros(config, 'observaciones-etapas.json').catch(() => null)])
      .then(([c, p, o]) => { if(!vivo) return; setCache(c && c.procesos ? c : null); setParametros(p && typeof p === 'object' ? p : {}); setObservaciones(o && typeof o === 'object' && !Array.isArray(o) ? o : {}); });
    return () => { vivo = false; };
  }, [liveMode]);   // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if(cache === undefined || autoHecha.current || !pendientes.length) return;
    autoHecha.current = true;
    if(cache) setResultados(desdeCache(cache));
    const viejo = !cache || (Date.now() - new Date(cache.generado).getTime()) > 24 * 3600 * 1000;
    const faltan = !!cache && pendientes.some(x => x.proceso && reglaDeEtapa(x.etapa) && !(cache.procesos[String(x.proceso.id)] && cache.procesos[String(x.proceso.id)].etapas[x.clave]));
    if(liveMode && url && (viejo || faltan)) revisar({ auto: true });
  }, [cache, pendientes.length]);   // eslint-disable-line react-hooks/exhaustive-deps

  function generar(x, tipo){
    const sm = smmlvEfectivo;
    const datos = borradorDeCobro(x, { smmlv: sm, clientes, etiquetaEtapa, fmtMonto });
    if(tipo === 'orden') onAbrirBorradorOrdenCompra?.(datos); else onAbrirBorradorFactura?.(datos);
    notify?.('Se abrió el borrador de ' + (tipo === 'orden' ? 'la orden de compra' : 'la factura') + ' de la etapa «' + etiquetaEtapa(x.etapa) + '». Revíselo y presione «Guardar cambios»: hasta ahí no se crea nada.' + (sm ? '' : ' Falta el valor: escriba el salario mínimo arriba para que lo calcule, o digítelo en el borrador.'), 'info');
  }
  function guardarSmmlv(v){ setSmmlv(v); try{ localStorage.setItem(CLAVE_SMMLV, v); }catch(e){} }
  // Salario mínimo del año: lo guardado para todo el equipo (parametros.json) o, si nadie lo ha guardado, el predeterminado del año. Al salir del campo se guarda para todos.
  const anioActual = new Date().getFullYear();
  const smmlvBase = smmlvDelAnio(parametros, anioActual);
  const smmlvEfectivo = Number(String(smmlv).replace(/\D/g, '')) || smmlvBase.valor || 0;
  async function persistirSmmlv(){
    const n = Number(String(smmlv).replace(/\D/g, '')) || 0;
    if(!n || n === smmlvBase.valor && smmlvBase.origen === 'guardado') return;
    const nuevo = { ...parametros, smmlv: { ...(parametros.smmlv || {}), [anioActual]: n } };
    setParametros(nuevo);
    if(liveMode){
      try{ await guardarArchivoCobros(config, 'parametros.json', nuevo); notify?.('Salario mínimo de ' + anioActual + ' guardado para todo el equipo: $' + fmtMonto(n) + '.', 'success'); }
      catch(e){ notify?.('No se pudo guardar el salario mínimo para el equipo: ' + mensajeError(e), 'error'); }
    }
  }

  async function guardarObservacion(x, { texto, modo }){
    const enEspera = modo === 'espera', noAplica = modo === 'noaplica';
    const k = claveValidacionCobro(x.fp.Contrato, x.etapa);
    const limpio = String(texto || '').trim();
    const aplicar = base => { const n = { ...base }; if(!limpio && !enEspera && !noAplica) delete n[k]; else n[k] = { texto: limpio, enEspera, noAplica, por: miNombre || '', fecha: new Date().toISOString().slice(0, 10) }; return n; };
    setGuardandoObs(true);
    try{
      let siguiente;
      if(liveMode){
        // se vuelve a leer el archivo para no pisar lo que otra persona guardó mientras tanto
        const actual = await leerArchivoCobros(config, 'observaciones-etapas.json').catch(() => null);
        siguiente = aplicar(actual && typeof actual === 'object' && !Array.isArray(actual) ? actual : observaciones);
        await guardarArchivoCobros(config, 'observaciones-etapas.json', siguiente);
      }else siguiente = aplicar(observaciones);
      setObservaciones(siguiente); setEditandoObs(null);
      notify?.(!limpio && !enEspera && !noAplica ? 'Observación quitada: la etapa vuelve a evaluarse con el Histórico y la Rama.' : (noAplica ? 'Etapa «' + etiquetaEtapa(x.etapa) + '» marcada «No aplica»: ya no se cuenta como por cobrar.' : enEspera ? 'Etapa «' + etiquetaEtapa(x.etapa) + '» en espera: no saldrá como «ya pasó» hasta que quites la observación.' : 'Observación guardada.'), 'success');
    }catch(err){ console.error(err); notify?.('No se pudo guardar la observación: ' + mensajeError(err), 'error'); }
    finally{ setGuardandoObs(false); }
  }
  // Resultado efectivo: una etapa con observación «dejar pendiente» pasa a «en espera» aunque el Histórico o la Rama digan que ya pasó.
  const resultadosEf = useMemo(() => {
    if(!resultados) return resultados;
    const r = { ...resultados };
    pendientes.forEach(x => { const o = observaciones[claveValidacionCobro(x.fp.Contrato, x.etapa)]; if(o && o.noAplica) r[x.clave] = { ...(r[x.clave] || {}), estado: 'no-aplica', antes: (r[x.clave] || {}).estado }; else if(o && o.enEspera && r[x.clave]) r[x.clave] = { ...r[x.clave], estado: 'en-espera', antes: r[x.clave].estado }; });
    return r;
  }, [resultados, observaciones, pendientes]);

  // Limpieza automática (2026-12-14, pedido del usuario): si una etapa ya no está por cobrar (se cobró, tiene orden de compra, se marcó «No aplica» o se corrigió cómo estaba escrita en la forma de pago), el pendiente
  // «Solicitar orden de compra…» que había quedado en Vencimientos y en la campana se elimina solo. Las certificaciones (pieza) se conservan: la orden de compra las usa como anexo.
  const yaQuitados = useRef(new Set());
  useEffect(() => {
    if(!liveMode || !canWrite || !onQuitarPendienteAuto || cache === undefined) return;
    if(!(procesos || []).length || !(formasPago || []).length || !(pendientesDelPortal || []).length) return;   // datos a medias: no se decide nada
    const porCobrar = pendientes.filter(x => !(observaciones[claveValidacionCobro(x.fp.Contrato, x.etapa)] || {}).noAplica);
    const sobran = pendientesObsoletosDeCobro({ pendientesPortal: pendientesDelPortal, porCobrar, procesos, etiquetaEtapa }).filter(q => !yaQuitados.current.has(q.id));
    if(!sobran.length) return;
    sobran.forEach(q => yaQuitados.current.add(q.id));
    (async () => {
      let n = 0;
      for(const q of sobran){ try{ if(await onQuitarPendienteAuto(q.id)) n++; }catch(e){ console.error(e); } }
      if(n) notify?.(n === 1 ? 'Se quitó 1 pendiente de orden de compra de una etapa que ya no está por cobrar: «' + sobran[0].Pendiente + '».' : 'Se quitaron ' + n + ' pendientes de orden de compra de etapas que ya no están por cobrar (ya se cobraron, tienen orden de compra, no aplican o cambió la forma de pago).', 'info');
    })();
  }, [liveMode, canWrite, cache, pendientes, observaciones, pendientesDelPortal, procesos, formasPago]);   // eslint-disable-line react-hooks/exhaustive-deps

  const [ocultarTerminados, setOcultarTerminados] = useState(false);
  const esNoAplica = x => !!(observaciones[claveValidacionCobro(x.fp.Contrato, x.etapa)] || {}).noAplica;
  const activas = pendientes.filter(x => !esNoAplica(x) && !(ocultarTerminados && procesoTerminado(x.proceso)));   // las «No aplica» y (si se pidió) las de procesos terminados no se cuentan
  const filas = pendientes.filter(x => {
    const r = resultadosEf ? resultadosEf[x.clave] : null;
    if(filtro === 'noaplica') return r ? r.estado === 'no-aplica' : esNoAplica(x);
    if(esNoAplica(x) || (ocultarTerminados && procesoTerminado(x.proceso))) return false;
    if(filtro === 'todas') return true;
    if(!r) return false;
    if(filtro === 'pasadas') return r.estado === 'pasada';
    if(filtro === 'sin') return r.estado === 'sin-evidencia';
    if(filtro === 'espera') return r.estado === 'en-espera';
    if(filtro === 'manual') return r.estado === 'manual' || r.estado === 'sin-proceso';
    return true;
  });
  const cuenta = k => (resultadosEf ? pendientes.filter(x => { const r = resultadosEf[x.clave]; if(!r) return false; if(k === 'no-aplica') return r.estado === 'no-aplica'; if(esNoAplica(x) || (ocultarTerminados && procesoTerminado(x.proceso))) return false; return k === 'manual' ? (r.estado === 'manual' || r.estado === 'sin-proceso') : r.estado === k; }).length : 0);
  const CHIPS = [['pasadas', 'Ya pasaron (por cobrar)', 'pasada'], ['sin', 'Sin evidencia todavía', 'sin-evidencia'], ['espera', 'En espera (con nota)', 'en-espera'], ['manual', 'Para revisar a mano', 'manual'], ['noaplica', 'No aplica', 'no-aplica'], ['todas', 'Todas', null]];

  if(vistaCobro === 'sinFacturar'){
    const dias = f => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(f || ''); return m ? Math.floor((Date.now() - new Date(+m[1], +m[2] - 1, +m[3]).getTime()) / 86400000) : null; };
    const filas = sinFacturar.map(x => ({ x, fecha: fechaFromPartes(x.orden.Dia, x.orden.Mes, x.orden.Anio) })).map(o => ({ ...o, dias: dias(o.fecha) })).sort((a, b) => (b.dias == null ? -1 : b.dias) - (a.dias == null ? -1 : a.dias));
    const masVieja = filas.map(o => o.dias).filter(d => d != null).sort((a, b) => b - a)[0];
    return (
      <div className="panel">
        <div className="panel-head"><h3>Etapas por cobrar</h3></div>
        {selectorVista}
        <p className="save-hint" style={{ margin: '0 0 12px' }}>Etapas que <strong>ya tienen orden de compra</strong> pero <strong>todavía no tienen factura</strong>: es plata ya autorizada que falta facturar. Se cruzan la forma de pago, las órdenes de compra y las facturas por contrato y etapa.</p>
        <div className="cob-tarjetas" aria-label="Resumen de lo que falta facturar">
          <div className="cob-tarjeta"><strong>{fmtSalarios(salariosDe(sinFacturar))}</strong><span>salarios mínimos con orden de compra y sin factura</span><em>{sinFacturar.length} {sinFacturar.length === 1 ? 'etapa' : 'etapas'}</em></div>
          <div className={'cob-tarjeta' + (masVieja > 60 ? ' cob-tarjeta--rojo' : masVieja > 20 ? ' cob-tarjeta--amarillo' : '')}><strong>{masVieja == null ? '—' : masVieja + ' d'}</strong><span>la orden de compra más antigua sin facturar</span></div>
        </div>
        {filas.length === 0 ? <div className="empty-state empty-state-compact">Todas las etapas con orden de compra ya tienen factura.</div> : (
          <div className="table-wrap"><table className="rama-tabla"><thead><tr><th>Proceso</th><th>Contrato</th><th>Etapa</th><th className="rama-num">Salarios</th><th>Orden de compra</th><th></th></tr></thead>
            <tbody>{filas.map(({ x, fecha, dias: d }) => (
              <tr key={x.clave}>
                <td>{x.proceso ? <><button type="button" className="celda-enlace" onClick={() => onAbrirProceso?.(x.proceso.id)} title="Abrir este proceso"><strong>{x.proceso.Radicado}</strong><br /><span className="rama-res-suave">{x.proceso.Cliente || ''}</span></button><EnlacesProceso proceso={x.proceso} /></> : <span className="rama-res-suave">sin proceso con este contrato</span>}</td>
                <td className="rama-nota">{x.fp.Contrato || '(sin número de contrato)'}</td>
                <td><button type="button" className="celda-enlace" onClick={() => onAbrirFormaPago?.(x.fp.id)} title="Abrir la forma de pago de este contrato"><strong>{etiquetaEtapa(x.etapa)}</strong></button></td>
                <td className="rama-num">{x.salarios ? String(x.salarios).replace('.', ',') : (x.porcentaje ? String(x.porcentaje).replace('.', ',') + ' %' : '—')}</td>
                <td><strong>{ordenCompraNumero(x.orden)}</strong>{estadoOrdenes.solicitudes && estadoOrdenes.solicitudes[x.orden.id] ? <><br /><span className="rama-res-suave">Solicitada el {dma(estadoOrdenes.solicitudes[x.orden.id].fecha)}{estadoOrdenes.solicitudes[x.orden.id].por ? ' · ' + estadoOrdenes.solicitudes[x.orden.id].por : ''}</span></> : null}{fecha ? <><br /><span className="rama-res-suave">del {dma(fecha)}{d != null ? ' · hace ' + d + (d === 1 ? ' día' : ' días') : ''}</span></> : null}</td>
                <td className="rama-acc">{admin && canWrite && x.proceso && <button type="button" className="rama-btn rama-btn--crear" onClick={() => generar(x, 'factura')} title="Abre el borrador de la factura de esta etapa; no guarda nada hasta «Guardar cambios»">Crear factura</button>}</td>
              </tr>
            ))}</tbody></table></div>
        )}
      </div>
    );
  }

  return (
    <div className="panel">
      <div className="panel-head"><h3>Etapas por cobrar</h3></div>
      {selectorVista}
      <p className="save-hint" style={{ margin: '0 0 12px' }}>
        Revisa las <strong>formas de pago</strong>: toma cada etapa que todavía <strong>no tiene factura ni orden de compra</strong> y mira en el proceso (actuaciones de la Rama, Histórico y, para la entrega del poder, el correo del cliente) si esa etapa <strong>ya pasó</strong>.
        {admin ? ' Desde aquí se abre el borrador de la orden de compra o de la factura. ' : ' La orden de compra o la factura se generan en Administración → Etapas por cobrar. '}
        Es una pista con su evidencia: <strong>no marca «cumplida» ni factura sola</strong>.
      </p>
      {deMensuales > 0 && <p className="rama-res-suave" style={{ margin: '0 0 8px' }}>No se incluyen los procesos del contrato <strong>{CONTRATOS_MENSUALES.join(', ')}</strong> ({deMensuales} etapas): ese contrato se cobra <strong>mensualmente</strong> y sus etapas ya van incluidas en la mensualidad.</p>}
      <div className="rama-fechas" style={{ marginBottom: 10 }}>
        <button type="button" className="btn-primary rama-btn" onClick={() => revisar({})} disabled={!!fase || !pendientes.length}>
          {fase === 'correos' ? 'Leyendo los correos del poder…' : fase === 'rama' ? `Revisando los procesos… ${progreso.hecho} de ${progreso.total}` : 'Revisar etapas'}
        </button>
        {fase === 'rama' && <button type="button" className="btn-secondary rama-btn" onClick={() => { cancelar.current = true; }}>Cancelar y ver lo que lleva</button>}
        {!fase && cache && <button type="button" className="btn-secondary rama-btn" onClick={() => revisar({ forzar: true })} disabled={!pendientes.length} title="Vuelve a consultar la Rama de todos los procesos, aunque no hayan cambiado">Revisar todo de nuevo</button>}
        <span className="save-hint">{pendientes.length} etapas sin factura ni orden de compra en {new Set(conProceso.map(x => x.proceso.id)).size} procesos{pendientes.length > conProceso.length ? ` · ${pendientes.length - conProceso.length} sin proceso con ese contrato` : ''}</span>
        {admin && <label style={{ marginLeft: 'auto' }} title="Se guarda para todo el equipo; cambia cada año">Salario mínimo {anioActual} ($) <input type="text" inputMode="numeric" value={smmlv !== '' ? smmlv : (smmlvBase.valor ? String(smmlvBase.valor) : '')} onChange={e => guardarSmmlv(e.target.value)} onBlur={persistirSmmlv} placeholder="para calcular el valor" style={{ width: 150 }} />{smmlv === '' && smmlvBase.origen === 'predeterminado' && <small className="rama-res-suave"> valor de referencia</small>}</label>}
      </div>
      {fase === 'rama' && progreso.total > 0 && <div className="cob-barra" role="progressbar" aria-valuemin={0} aria-valuemax={progreso.total} aria-valuenow={progreso.hecho}><span style={{ width: Math.round(progreso.hecho / progreso.total * 100) + '%' }} /></div>}
      {error && <div className="rama-error" role="alert" style={{ marginTop: 10 }}><strong>Atención.</strong> {error}</div>}
      {sinValor.length > 0 && (
        <details className="rama-res-suave" style={{ margin: '0 0 10px' }}>
          <summary>{sinValor.length} {sinValor.length === 1 ? 'etapa con valor 0 no se cuenta' : 'etapas con valor 0 no se cuentan'} como por cobrar (ver cuáles)</summary>
          <ul style={{ margin: '6px 0 0 18px' }}>{sinValor.map(x => <li key={x.clave}>{x.proceso ? <button type="button" className="celda-enlace" onClick={() => onAbrirProceso?.(x.proceso.id)}>{x.proceso.Radicado}</button> : 'sin proceso'} · {x.fp.Contrato || '(sin contrato)'} · <button type="button" className="celda-enlace" onClick={() => onAbrirFormaPago?.(x.fp.id)} title="Abrir la forma de pago: si la etapa sí se cobra, escriba su valor">{etiquetaEtapa(x.etapa)}</button></li>)}</ul>
          <p style={{ margin: '4px 0 0' }}>Si alguna sí se cobra, abra su forma de pago y escriba el valor: vuelve a contarse sola.</p>
        </details>
      )}
      {!pendientes.length && <div className="empty-state" style={{ marginTop: 12 }}>Todas las etapas de las formas de pago ya tienen factura u orden de compra.</div>}
      {(cache || estadisticas) && !fase && (
        <p className="rama-res-suave" style={{ margin: '4px 0 8px' }}>
          {cache ? <>Última revisión: <strong>{new Date(cache.generado).toLocaleString('es-CO', { day: 'numeric', month: 'long', hour: 'numeric', minute: '2-digit' })}</strong>. </> : null}
          {estadisticas ? <>En esta revisión se consultó la Rama de {estadisticas.consultados} {estadisticas.consultados === 1 ? 'proceso' : 'procesos'} y {estadisticas.reutilizados} {estadisticas.reutilizados === 1 ? 'no había cambiado' : 'no habían cambiado'}. </> : null}
          Se revisa sola cuando tiene más de 24 horas.
        </p>
      )}
      {resultados && (() => {
        const dias = f => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(f || ''); return m ? Math.floor((Date.now() - new Date(+m[1], +m[2] - 1, +m[3]).getTime()) / 86400000) : null; };
        const pasadas = activas.filter(x => (resultadosEf[x.clave] || {}).estado === 'pasada');
        // Salarios mínimos pendientes (cantidades, NO pesos): los procesos largos se cobran en años distintos, así que convertir a pesos con el salario de hoy sería engañoso. Un número mayor de 500 es un dato mal escrito
        // (pesos en vez de salarios) y no se suma.
        const salarios = lista => lista.reduce((s, x) => s + (x.salarios > 0 && x.salarios <= 500 ? x.salarios : 0), 0);
        const fmtSal = n => n.toLocaleString('es-CO', { maximumFractionDigits: 1 });
        const antig = pasadas.map(x => dias(((resultadosEf[x.clave] || {}).evidencia || {}).fecha)).filter(d => d != null).sort((a, b) => b - a)[0];
        const sospechosas = pendientes.filter(x => x.salarios > 500).length;
        return (
          <div className="cob-tarjetas" aria-label="Resumen de las etapas por cobrar">
            <div className="cob-tarjeta"><strong>{fmtSal(salarios(pasadas))}</strong><span>salarios mínimos de etapas que ya pasaron y no están cobradas</span><em>{pasadas.length} {pasadas.length === 1 ? 'etapa' : 'etapas'}</em></div>
            <div className="cob-tarjeta"><strong>{fmtSal(salarios(activas))}</strong><span>salarios mínimos en total sin factura ni orden de compra</span><em>{activas.length} {activas.length === 1 ? 'etapa' : 'etapas'}</em></div>
            <div className={'cob-tarjeta' + (antig > 90 ? ' cob-tarjeta--rojo' : antig > 30 ? ' cob-tarjeta--amarillo' : '')}><strong>{antig == null ? '—' : antig + ' d'}</strong><span>la etapa por cobrar más antigua (desde que pasó)</span></div>
            {sospechosas > 0 && <p className="rama-res-suave" style={{ margin: 0 }}>{sospechosas} {sospechosas === 1 ? 'etapa tiene' : 'etapas tienen'} un valor de más de 500 «salarios» (parece pesos): no se sumó.</p>}
          </div>
        );
      })()}
      {resultados && (
        <>
          <div className="rama-chips" role="group" aria-label="Filtrar las etapas" style={{ margin: '12px 0 8px' }}>
            {CHIPS.map(([id, nombre, k]) => <button key={id} type="button" className={'rama-chip' + (filtro === id ? ' activo' : '')} aria-pressed={filtro === id} onClick={() => setFiltro(id)}>{nombre} <span>{k ? cuenta(k) : activas.length}</span></button>)}
            {pendientes.some(x => procesoTerminado(x.proceso)) && <label className="rama-res-suave" style={{ display: 'flex', gap: 6, alignItems: 'center', marginLeft: 8 }} title="Los procesos terminados pueden tener etapas por cobrar (p. ej. una sentencia que ya salió y no se ha facturado): por eso se muestran, a menos que marques esto"><input type="checkbox" checked={ocultarTerminados} onChange={e => setOcultarTerminados(e.target.checked)} /> Ocultar procesos terminados</label>}
          </div>
          {filas.length === 0 ? <div className="empty-state empty-state-compact">No hay etapas en esta vista.</div> : (
            <div className="table-wrap"><table className="rama-tabla"><thead><tr><th>Proceso</th><th>Contrato</th><th>Etapa</th><th className="rama-num">Salarios</th><th>Qué se encontró</th><th></th></tr></thead>
              <tbody>{filas.map(x => {
                const r = resultadosEf[x.clave] || {};
                const kObs = claveValidacionCobro(x.fp.Contrato, x.etapa);
                const obs = observaciones[kObs];
                const editando = editandoObs && editandoObs.clave === kObs ? editandoObs : null;
                const modoDe = o => (o ? (o.noAplica ? 'noaplica' : o.enEspera ? 'espera' : 'nota') : 'espera');
                return (
                  <tr key={x.clave} className={r.estado === 'pasada' ? 'rama-importante' : ''}>
                    <td>{x.proceso
                      ? <><button type="button" className="celda-enlace" onClick={() => onAbrirProceso?.(x.proceso.id)} title="Abrir este proceso"><strong>{x.proceso.Radicado}</strong><br /><span className="rama-res-suave">{x.proceso.Cliente || ''}</span></button><EnlacesProceso proceso={x.proceso} /><EstadoProceso proceso={x.proceso} /></>
                      : <span className="rama-res-suave">sin proceso con este contrato</span>}</td>
                    <td className="rama-nota">{(() => {
                      const link = x.proceso && x.proceso.LinkContrato ? (typeof x.proceso.LinkContrato === 'object' ? (x.proceso.LinkContrato.Url || '') : String(x.proceso.LinkContrato)) : '';
                      const nombre = x.fp.Contrato || '(sin número de contrato)';
                      if(link) return <a className="celda-enlace" href={link} target="_blank" rel="noopener noreferrer" title="Abrir el contrato (el documento)">{nombre}</a>;
                      if(x.proceso) return <button type="button" className="celda-enlace" onClick={() => onAbrirProceso?.(x.proceso.id)} title="Este proceso no tiene el documento del contrato vinculado: abra el proceso para buscarlo y vincularlo">{nombre}</button>;
                      return <span>{nombre}</span>;
                    })()}</td>
                    <td><button type="button" className="celda-enlace" onClick={() => onAbrirFormaPago?.(x.fp.id)} title="Abrir la forma de pago de este contrato (etapas, valores y facturas)"><strong>{etiquetaEtapa(x.etapa)}</strong></button>{x.cumplidaMarcada && <><br /><span className="badge badge-verde">ya marcada «cumplida»</span></>}</td>
                    <td className="rama-num">{x.salarios ? String(x.salarios).replace('.', ',') : (x.porcentaje ? String(x.porcentaje).replace('.', ',') + ' %' : '—')}</td>
                    <td>
                      {r.estado === 'no-aplica' && <><span className="badge badge-gris">No aplica</span> <span className="rama-res-suave">Esta etapa no se va a cobrar.</span></>}
                      {r.estado === 'en-espera' && <><span className="badge badge-naranja">En espera</span> <strong>{r.nombre || 'Dejada pendiente'}</strong><br /><span className="rama-res-suave">{r.antes === 'pasada' ? 'El Histórico o la Rama mencionan la etapa, pero se dejó pendiente hasta que efectivamente pase.' : 'Se dejó pendiente hasta que efectivamente pase.'}</span></>}
                      {r.estado === 'pasada' && <><span className="badge badge-verde">Ya pasó</span> <strong>{r.nombre}</strong><br /><span className="rama-res-suave">{r.evidencia.origen}{r.evidencia.fecha ? ' · ' + dma(r.evidencia.fecha) : ''}: «{r.evidencia.texto}»</span></>}
                      {r.estado === 'sin-evidencia' && <><span className="badge badge-gris">Sin evidencia todavía</span><br /><span className="rama-res-suave">Se busca: {r.nombre}</span></>}
                      {(r.estado === 'manual') && <><span className="badge badge-gris">A mano</span><br /><span className="rama-res-suave">Esta etapa no se puede detectar sola.</span></>}
                      {r.estado === 'sin-proceso' && <span className="badge badge-gris">Sin proceso</span>}
                      {(() => { const v = validaciones[claveValidacionCobro(x.fp.Contrato, x.etapa)]; return v ? <div style={{ marginTop: 6 }}><span className="badge badge-verde">Validada por {v.certificadoPor || 'el abogado'}</span><br /><span className="rama-res-suave">{String(v.fecha || '').split('-').reverse().join('-')} · {v.manual ? 'marcada a mano: ' + (v.motivo || '') : <>pieza: {v.pieza && v.pieza.webUrl ? <a href={v.pieza.webUrl} target="_blank" rel="noopener noreferrer">{v.pieza.nombre}</a> : (v.pieza && v.pieza.nombre)}</>}</span></div> : null; })()}
                      {obs && !editando && (obs.texto || obs.enEspera || obs.noAplica) && <div style={{ marginTop: 6, padding: '6px 8px', borderLeft: '3px solid #e0a030', background: '#fff8e8', borderRadius: 4, whiteSpace: 'pre-wrap' }}><strong>Observación:</strong> {obs.texto || <em>(sin texto)</em>}<br /><span className="rama-res-suave">{[obs.por, dma(obs.fecha)].filter(Boolean).join(' · ')}{obs.noAplica ? ' · no aplica' : obs.enEspera ? ' · en espera' : ''}</span></div>}
                      {editando && (
                        <div style={{ marginTop: 6 }}>
                          <textarea rows={3} style={{ width: '100%' }} value={editando.texto} onChange={e => setEditandoObs({ ...editando, texto: e.target.value })} placeholder="Por qué esta etapa todavía no ha pasado (aunque el Histórico la mencione)…" autoFocus />
                          {[['espera', 'Dejar pendiente hasta que efectivamente pase'], ['noaplica', 'No aplica (esta etapa no se va a cobrar)'], ['nota', 'Solo dejar la nota (la etapa sigue evaluándose sola)']].map(([v, t]) => <label key={v} style={{ display: 'flex', gap: 6, alignItems: 'center', margin: '3px 0' }}><input type="radio" name={'modo-' + kObs} checked={editando.modo === v} onChange={() => setEditandoObs({ ...editando, modo: v })} /> {t}</label>)}
                          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                            <button type="button" className="rama-btn rama-btn--crear" disabled={guardandoObs} onClick={() => guardarObservacion(x, editando)}>{guardandoObs ? 'Guardando…' : 'Guardar'}</button>
                            {obs && <button type="button" className="rama-btn" disabled={guardandoObs} onClick={() => guardarObservacion(x, { texto: '', modo: 'nota' })} title="Borra la observación: la etapa vuelve a evaluarse sola">Quitar observación</button>}
                            <button type="button" className="rama-btn" disabled={guardandoObs} onClick={() => setEditandoObs(null)}>Cancelar</button>
                          </div>
                        </div>
                      )}
                      {(() => {
                        if(!x.proceso) return null;
                        const texto = 'Solicitar orden de compra del proceso ' + (x.proceso.Radicado || '') + ' por la etapa ' + etiquetaEtapa(x.etapa);
                        const pe = (pendientesDelPortal || []).filter(q => q.Pendiente === texto).sort((a, b) => (a.Estado === 'Terminado' ? 1 : 0) - (b.Estado === 'Terminado' ? 1 : 0))[0];
                        return pe ? <div style={{ marginTop: 6 }}><span className={'badge ' + (pe.Estado === 'Terminado' ? 'badge-verde' : 'badge-naranja')}>{pe.Estado === 'Terminado' ? 'Orden pedida y atendida' : 'Orden pedida (pendiente vigente)'}</span></div> : null;
                      })()}
                    </td>
                    <td className="rama-acc">
                      {canWrite && !editando && <button type="button" className="rama-btn" onClick={() => setEditandoObs({ clave: kObs, texto: obs ? obs.texto : '', modo: modoDe(obs) })} title="Escribe una observación y elige el estado de la etapa: dejarla pendiente hasta que pase, «No aplica» o solo una nota; queda guardado para todo el equipo">{obs ? (obs.noAplica ? 'No aplica · editar' : obs.enEspera ? 'En espera · editar' : 'Editar observación') : 'Observación / estado'}</button>}
                      {canWrite && x.proceso && <button type="button" className="rama-btn rama-btn--hist" onClick={() => setValidando({ item: x, resultado: r })} title="Busque en la carpeta del proceso la pieza que demuestra la etapa, certifique que ya pasó y cree el pendiente de solicitar la orden de compra">{validaciones[claveValidacionCobro(x.fp.Contrato, x.etapa)] ? 'Volver a validar' : 'Validar la etapa'}</button>}
                      {admin && canWrite && x.proceso && r.estado !== 'en-espera' && r.estado !== 'no-aplica' && (r.estado === 'pasada' || r.estado === 'manual' || validaciones[claveValidacionCobro(x.fp.Contrato, x.etapa)]) && <>
                        <button type="button" className="rama-btn rama-btn--crear" onClick={() => generar(x, 'orden')} title="Abre el borrador de la orden de compra de esta etapa; no guarda nada hasta «Guardar cambios»">Orden de compra</button>
                        <button type="button" className="rama-btn rama-btn--crear" onClick={() => generar(x, 'factura')} title="Abre el borrador de la factura de esta etapa; no guarda nada hasta «Guardar cambios»">Factura</button>
                      </>}
                    </td>
                  </tr>
                );
              })}</tbody></table></div>
          )}
        </>
      )}
      {validando && <ValidarEtapaModal liveMode={liveMode} item={validando.item} resultado={validando.resultado} validacion={validaciones[claveValidacionCobro(validando.item.fp.Contrato, validando.item.etapa)]} config={config} miNombre={miNombre} pendientes={pendientesDelPortal} onCrearPendiente={onCrearPendiente} notify={notify} onGuardado={v => setValidaciones(prev => ({ ...prev, [claveValidacionCobro(v.contrato, v.etapa)]: v }))} onCerrar={() => setValidando(null)} />}
    </div>
  );
}

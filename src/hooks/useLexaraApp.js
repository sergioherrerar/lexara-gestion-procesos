import { useState, useCallback, useEffect, useRef } from 'react';
import { crearBorradorSolicitudDocumento } from '../lib/correoSolicitudDocumento';
import { INITIAL_CONFIG, SHAREPOINT_LISTS_CONFIG, DEMO_PROCESOS, DEMO_CLIENTES, DEMO_FACTURAS, DEMO_ORDENES_COMPRA, DEMO_COLABORADORES, DEMO_FORMAS_PAGO, DEMO_DESISTIMIENTOS, DEMO_TIPOS_ACCION, DEMO_TUTELAS, DEMO_TEMAS, DEMO_VALORES_ENTIDAD, DEMO_HORAS_EXTRAS, DEMO_VACACIONES_PERIODOS, DEMO_PROVEEDORES_GASTOS, DEMO_CUENTAS_COBRO_GASTOS, DEMO_PAGOS_POR_REALIZAR, DEMO_GASTOS, DEMO_TASAS_INTERES, DEMO_IPC, DEMO_AUDIENCIAS, DEMO_TERMINOS, DEMO_PENDIENTES, CALENDARIO_AUDIENCIAS_TERMINOS, RUTAS_CARPETAS_ENTIDAD } from '../config';
import * as Graph from '../lib/graph';
import { ordenarHistorico, estadoDesdeHistorico } from '../lib/historicoOrden';
import { pendientesMensualesFaltantes } from '../lib/pendientesMensualesDaniel';
import { registrarSolicitudOrden } from './useOrdenesEstado';
import { datosParaVigilancia, construirCorreoVigilancia, CORREO_PARA_RDL, CATEGORIA_VIGILANCIA_RDL } from '../lib/solicitudVigilanciaRDL';
import { canWrite as canWriteForColaborador, modulosPermitidosDe, MODULOS_DISPONIBLES } from '../lib/permissions';
import { agruparVacacionesPorColaborador } from '../lib/vacaciones';
import { construirCorreoSolicitudVacaciones, CORREO_GERENCIA, CORREO_SOPORTE } from '../lib/solicitudVacaciones';

// El mapeo de columnas que se confirma en Configuración vivía solo en memoria
// de React — al recargar la página o volver a iniciar sesión normal (sin
// pasar por Configuración) se perdía y todo volvía a los mapeos vacíos de
// config.js, aunque ya se hubiera mapeado antes. Se guarda en localStorage
// (por navegador/equipo) para que el mapeo confirmado quede aplicado en el
// siguiente inicio de sesión sin tener que repetir Configuración cada vez.
const LIST_MAPPINGS_KEY = 'lexara-list-mappings-v1';
function loadSavedMappings(){
  try{
    const raw = localStorage.getItem(LIST_MAPPINGS_KEY);
    return raw ? JSON.parse(raw) : {};
  }catch{ return {}; }
}

// La gran mayoría de las listas viven en el sitio principal (config.SP_SITE_PATH,
// resuelto una sola vez como defaultSiteId). Algunas listas (Tutelas/Tema/
// Valores Entidad) declaran `sitePathKey` en config.js apuntando a OTRO campo
// de INITIAL_CONFIG con la URL de su propio sitio — acá se resuelve (y se
// cachea en `cache`, para no pedirle a Graph el mismo siteId una vez por
// lista) cuál siteId real le toca a cada lista antes de conectarla.
// `useRootSite` (2026-08-31, Horas Extras) — para una lista que vive en el
// sitio RAÍZ del tenant ("Administracion Lexara" en la UI, sin ningún
// "/sites/algo" en su URL, mismo sitio del Excel de Vacaciones) en vez de un
// sitio con nombre propio — se resuelve distinto (Graph.fetchRootSiteId, sin
// el ":" + ruta que sitePathKey siempre agrega).
async function siteIdForList(config, list, defaultSiteId, cache){
  if(list.useRootSite){
    if(cache.__root) return cache.__root;
    const sid = await Graph.fetchRootSiteId(config);
    cache.__root = sid;
    return sid;
  }
  if(!list.sitePathKey) return defaultSiteId;
  const path = config[list.sitePathKey];
  if(!path){
    throw new Error(`Falta configurar la URL del sitio de SharePoint de "${list.label}" (campo ${list.sitePathKey} en config.js).`);
  }
  if(cache[path]) return cache[path];
  const sid = await Graph.fetchSiteId(config, path);
  cache[path] = sid;
  return sid;
}

// Carga TODAS las listas de golpe (Procesos, Facturación, Tutelas, etc.).
// Antes cada lista se esperaba una detrás de otra (await dentro de un for),
// aunque son llamadas a Graph totalmente independientes entre sí — con ~11
// listas (una de casi mil facturas incluida) eso hacía que iniciar sesión o
// actualizar se sintiera "colgado" más de un minuto. Ahora primero se
// resuelven (en secuencia, son solo 1-2 sitios distintos) los site id de las
// listas que viven en otro sitio de SharePoint, y luego TODAS las listas se
// conectan en paralelo — el tiempo total pasa a ser el de la lista más
// lenta, no la suma de las 11.
async function cargarTodasLasListas(config, lists, sid){
  const siteCache = {};
  for(const list of lists){
    await siteIdForList(config, list, sid, siteCache); // solo para dejar el cache tibio antes del paralelo
  }
  return Promise.all(lists.map(async list => {
    const listSiteId = await siteIdForList(config, list, sid, siteCache);
    let connected;
    try{
      connected = await Graph.connectList(listSiteId, list);
    }catch(err){
      // Bug real 2026-09-21: un 403 "Access denied" en UNA sola lista (de
      // ~20, en 2-3 sitios distintos) tumbaba TODA la carga con un mensaje
      // genérico que no decía cuál — el usuario veía "Access denied" sin
      // ninguna pista de qué lista/sitio de SharePoint le estaba negando el
      // acceso a esa cuenta en particular. Se re-lanza con el nombre de la
      // lista al frente para que el aviso en pantalla señale exactamente
      // dónde está el problema de permisos.
      err.message = `[${list.label}] ${err.message}`;
      throw err;
    }
    // Bug real corregido 2026-09-02: esta carga (la de cada inicio de
    // sesión normal) usaba `list.mapping` tal cual venía de config.js +
    // localStorage, SIN adivinar los campos que todavía no tuvieran
    // mapeo — a diferencia de la pantalla de Configuración, que sí llama
    // guessListMapping() al conectar. Un campo semántico agregado a
    // config.js sin mapeo fijo (ej. "Observacion" en Gastos, que faltaba
    // desde que se creó el módulo) se guardaba/leía en silencio como vacío
    // hasta que alguien entrara a Configuración a confirmarlo a mano.
    // guessListMapping() no toca nada ya mapeado (solo llena huecos), así
    // que es seguro llamarlo siempre acá también.
    const conMapeo = {...connected, mapping: Graph.guessListMapping(connected)};
    return {...conMapeo, items: Graph.transformListItems(conMapeo)};
  }));
}

// Bug real 2026-09-09: "Vincular links automáticamente" (y "Buscar y
// vincular carpeta") daban 400 en TODOS los procesos — "Field
// 'Link_x0020_Carpetas' is not recognized" — ese es el nombre INTERNO de la
// columna vieja tipo "Hipervínculo o imagen" (antes de que el usuario la
// recreara como texto plano, ver commit "Corrige numero invalido..."). El
// navegador de cada usuario tenía guardado en localStorage el mapeo VIEJO
// (de cuando se confirmó en Configuración antes de la recreación), y ese
// valor guardado SIEMPRE pisa el mapeo nuevo ya corregido en config.js (ver
// el spread de abajo) — así que el arreglo en config.js nunca llegaba a
// aplicarse en ningún navegador que ya hubiera mapeado antes. Estas 3
// columnas de Procesos judiciales ya NO deben tomarse nunca de localStorage
// — el valor correcto vive fijo en config.js desde que se recrearon.
// Términos: «Abogado» se había adivinado mal contra «AppEditor» (la columna de sistema «Aplicación modificada por», no un campo real) y sigue guardado en el
// navegador de quien lo mapeó entonces; esa columna no debe volver a usarse (2026-10-28, visto en el mapeo exportado por el usuario).
const CAMPOS_LINK_SIEMPRE_DESDE_CONFIG = { procesos: ['LinkCarpeta','LinkContrato','LinkCliente'], terminos: ['Abogado'] };
function mapeoSinCamposObsoletos(listKey, mapeoGuardado){
  const excluir = CAMPOS_LINK_SIEMPRE_DESDE_CONFIG[listKey];
  if(!excluir || !mapeoGuardado) return mapeoGuardado;
  const limpio = {...mapeoGuardado};
  excluir.forEach(k => delete limpio[k]);
  return limpio;
}

export function useLexaraApp(){
  const [config, setConfigState] = useState(INITIAL_CONFIG);
  const [lists, setLists] = useState(() => {
    const saved = loadSavedMappings();
    return SHAREPOINT_LISTS_CONFIG.map(l => ({...l, mapping:{...l.mapping, ...mapeoSinCamposObsoletos(l.key, saved[l.key])}}));
  });
  const [liveMode, setLiveMode] = useState(false);
  // Corregido 2026-08-19: desde que "ya inició sesión" dejó de esperar a que
  // terminen de cargar las listas (ver finishSignIn más abajo), hay una
  // ventana real donde `colaboradores` todavía está vacío — sin esta bandera,
  // el rol se calculaba como "correo no encontrado" (el caso MÁS
  // restringido: sin Facturación/Órdenes de compra/Configuración, todo en
  // solo lectura) durante esa ventana, en vez de simplemente "todavía no se
  // sabe". Mientras esto sea false, el rol se trata como sin restringir.
  const [colaboradoresListos, setColaboradoresListos] = useState(false);
  const [account, setAccount] = useState(null);
  const [appActive, setAppActive] = useState(false);
  const [view, setView] = useState('dashboard');
  const [testStatus, setTestStatus] = useState(null); // {msg, isError}
  const [siteId, setSiteId] = useState(null);
  const [procesos, setProcesos] = useState([]);
  const [clientes, setClientes] = useState([]);
  const [facturas, setFacturas] = useState([]);
  const [ordenesCompra, setOrdenesCompra] = useState([]);
  const [activeProcesoId, setActiveProcesoId] = useState(null);
  const [draftProceso, setDraftProceso] = useState(null);
  const [propuestaDelDraft, setPropuestaDelDraft] = useState(null);   // propuesta aceptada de la que viene el proceso nuevo (su PDF se copia a «0. Contrato» al guardar)
  // Aparte del rol (canWrite), cada apertura del panel de Proceso judicial
  // puede pedirse explícitamente "solo ver" (botón de ojo en la tabla) —
  // deja todo en modo consulta aunque el rol sí permita editar.
  const [procesoViewOnly, setProcesoViewOnly] = useState(false);
  // Lista de referencia (sin panel propio) — guía los selects dependientes
  // de Tipo de Acción/Tipo de Proceso/Despacho, ver graph.js.
  const [tiposAccion, setTiposAccion] = useState([]);
  const [activeClienteId, setActiveClienteId] = useState(null);
  // "Nuevo cliente" solo abre un borrador local — no toca SharePoint hasta que
  // se da "Crear cliente" (mismo criterio que draftFactura).
  const [draftCliente, setDraftCliente] = useState(null);
  const [activeFacturaId, setActiveFacturaId] = useState(null);
  const [draftFactura, setDraftFactura] = useState(null);
  // Correo de solicitud tras guardar un borrador de «Honorarios por Proceso» (2026-10-29): las banderas marcan que el borrador abierto viene de ahí;
  // `correoDocumento` = { tipo, documento } abre la ventana del correo cuando el documento ya quedó guardado.
  const [solicitaCorreoFactura, setSolicitaCorreoFactura] = useState(false);
  const [solicitaCorreoOrden, setSolicitaCorreoOrden] = useState(false);
  const [correoDocumento, setCorreoDocumento] = useState(null);
  // Correo de solicitud de factura / orden de compra creado de una vez (ícono de correo de las tablas y guardado de borradores de Honorarios por Proceso).
  const [generandoCorreoDoc, setGenerandoCorreoDoc] = useState(null);   // 'factura:12' | 'ordenCompra:7'
  // Sin `pdf`: pone en cola la generación del PDF (se arma sin mostrarse, ver App.jsx) y cuando está listo vuelve acá con él para adjuntarlo al borrador.
  async function crearCorreoSolicitudDocumento(tipo, documento, pdf){
    const etiqueta = tipo === 'factura' ? 'de la factura' : 'de la orden de compra';
    if(!liveMode){ notify('En modo demo no se crea el correo; necesita la sesión real de Microsoft 365.', 'info'); return; }
    if(!pdf){ setGenerandoCorreoDoc(tipo + ':' + documento.id); encolarCopiaSoporte(tipo, documento, { subir: false, correo: true }); return; }
    setGenerandoCorreoDoc(tipo + ':' + documento.id);
    try{
      // Orden de compra: se anexan la propuesta o contrato de la carpeta del proceso y la pieza judicial certificada de la etapa (ver «Etapas por cobrar»).
      let anexos = null;
      if(tipo !== 'factura'){
        try{ anexos = await Graph.armarAnexosDeCobro(config, RUTAS_CARPETAS_ENTIDAD, documento, procesos); }
        catch(e){ console.error(e); anexos = { adjuntos: [], enlaces: [], avisos: ['No se pudieron preparar los anexos: ' + Graph.mensajeError(e)] }; }
      }
      const r = await crearBorradorSolicitudDocumento({ tipo, documento, clientes, colaboradores, pdf, anexos });
      // Queda anotado que se pidió (quién y cuándo): se ve en la lista de órdenes y en Etapas por cobrar.
      if(documento && documento.id != null) registrarSolicitudOrden((tipo === 'factura' ? 'f:' : '') + documento.id, colaboradorActual?.Nombre || Graph.cuentaDelPortal()).catch(e => console.error('No se pudo anotar la solicitud de la orden:', e));
      if(anexos && anexos.avisos && anexos.avisos.length) notify('Ojo con los anexos de la orden de compra: ' + anexos.avisos.join(' '), 'info');
      if(anexos && anexos.enlaces && anexos.enlaces.length) notify('Estos anexos pesan más de 3 MB y van en el correo como ENLACE, no como adjunto: ' + anexos.enlaces.map(e => e.nombre).join(', ') + '. Si el destinatario los necesita adjuntos, agréguelos a mano al borrador.', 'info');
      const quien = r.para ? 'para ' + r.para + ' con copia a Gerencia' : 'sin destinatario (escríbelo tú) y con copia a Gerencia';
      notify(r.enBuzonPropio
        ? '⚠ Creé el correo ' + etiqueta + ' en TUS Borradores (Microsoft no encontró el buzón de ' + r.remitente + '), ' + quien + ': cambia el «De» a Soporte si tienes permiso.'
        : '✓ Correo ' + etiqueta + ' creado en los Borradores de ' + r.remitente + ', ' + quien + '.' + (r.imagenesFallidas?.length ? ' No se pudo adjuntar: ' + r.imagenesFallidas.join(', ') + '.' : ''), (r.enBuzonPropio || r.imagenesFallidas?.length) ? 'info' : 'success');
    }catch(err){ console.error(err); notify('No se pudo crear el correo ' + etiqueta + ': ' + Graph.mensajeError(err), 'error'); }
    finally{ setGenerandoCorreoDoc(null); }
  }
  const [autoPrintFacturaId, setAutoPrintFacturaId] = useState(null);
  // Cola de copias de PDF por guardar en «1 Soportes de gastos MD / Año / Mes» (se arma tras guardar una factura u orden de compra; ver App.jsx y subirCopiaPdfSoportes).
  const [colaCopiasSoporte, setColaCopiasSoporte] = useState([]);
  // Tarea de la cola: genera el PDF del documento y, según `subir`, lo guarda en Soportes de gastos y, según `correo`, lo adjunta al borrador del correo de solicitud.
  function encolarCopiaSoporte(tipo, documento, { subir = true, correo = false } = {}){ if(liveMode) setColaCopiasSoporte(prev => [...prev, { tipo, documento, subir, correo, clave: tipo + (documento.id ?? '') + '-' + Date.now() }]); }
  function terminarCopiaSoporte(){ setColaCopiasSoporte(prev => prev.slice(1)); setGenerandoCorreoDoc(null); }
  const [activeOrdenCompraId, setActiveOrdenCompraId] = useState(null);
  const [draftOrdenCompra, setDraftOrdenCompra] = useState(null);
  const [autoPrintOrdenCompraId, setAutoPrintOrdenCompraId] = useState(null);
  const [colaboradores, setColaboradores] = useState([]);
  const [activeColaboradorId, setActiveColaboradorId] = useState(null);
  const [draftColaborador, setDraftColaborador] = useState(null);
  const [formasPago, setFormasPago] = useState([]);
  const [activeFormaPagoId, setActiveFormaPagoId] = useState(null);
  const [draftFormaPago, setDraftFormaPago] = useState(null);
  const [desistimientos, setDesistimientos] = useState([]);
  const [activeDesistimientoId, setActiveDesistimientoId] = useState(null);
  const [draftDesistimiento, setDraftDesistimiento] = useState(null);
  // Módulo Tutelas (agregado 2026-08-16) — Tema y Valores Entidad son listas
  // de referencia sin panel propio (se editan en línea desde TutelaDrawer,
  // igual que Tipos de Acción para Procesos), por eso no tienen
  // active.../draft... propio, solo su propio arreglo + create/save simples.
  const [tutelas, setTutelas] = useState([]);
  const [activeTutelaId, setActiveTutelaId] = useState(null);
  const [draftTutela, setDraftTutela] = useState(null);
  const [temas, setTemas] = useState([]);
  const [valoresEntidad, setValoresEntidad] = useState([]);
  // Horas Extras (Administración, agregado 2026-08-31) — mismo criterio
  // "sin panel propio" que Tema/Valores Entidad, ver createHoraExtra/
  // aprobarHoraExtra más abajo. Ver [[project_horas_extras]].
  const [horasExtras, setHorasExtras] = useState([]);
  // Vacaciones (2026-08-31) — mismo criterio simple "sin panel propio" que
  // Horas Extras: una fila por período de vacaciones tomado, ver
  // crearPeriodoVacaciones/eliminarPeriodoVacaciones y lib/vacaciones.js.
  const [vacacionesPeriodos, setVacacionesPeriodos] = useState([]);
  // Gastos (2026-09-01) — mismo criterio simple "sin panel propio" de arriba,
  // 4 listas: Proveedores Gastos MD (persiste entre meses) + Cuentas de
  // Cobro/Pagos por Realizar/Gastos MD (del mes en curso). Ver lib/gastos.js
  // y [[project_gastos_modulo]].
  const [proveedoresGastos, setProveedoresGastos] = useState([]);
  const [cuentasCobroGastos, setCuentasCobroGastos] = useState([]);
  const [pagosPorRealizar, setPagosPorRealizar] = useState([]);
  const [gastos, setGastos] = useState([]);
  // Liquidación Intereses (Informes > Herramientas, 2026-09-09) — mismo
  // criterio "lista de referencia sin panel propio" que Tema/Valores
  // Entidad: se cargan completas y se cruzan en vivo desde
  // lib/liquidacionIntereses.js, nunca se editan desde acá.
  const [tasasInteres, setTasasInteres] = useState([]);
  const [ipcMensual, setIpcMensual] = useState([]);
  const [seguidoresRedes, setSeguidoresRedes] = useState([]);   // foto semanal de seguidores de las redes (lista «Seguidores Redes»)
  // Audiencias Términos (Informes > Procesos Judiciales, 2026-09-12) — mismo
  // criterio simple "sin panel propio" (crear/editar/eliminar vía crudGastos)
  // que Liquidación Intereses arriba; se asocian a Procesos por ID igual que
  // Desistimientos. Ver lib/audienciasTerminos.js.
  const [audiencias, setAudiencias] = useState([]);
  const [terminos, setTerminos] = useState([]);
  // Pendientes (2026-09-17, pedido explícito del usuario: "visualizar tareas
  // y asignarlas") — lista real "Pendientes" ya existente en SharePoint,
  // reusada como el "TO DO" del equipo en vez de Microsoft To Do (personal,
  // no se puede asignar a otra persona) o Planner (necesitaría un Microsoft
  // 365 Group aparte). Mismo criterio simple que Audiencias/Términos arriba:
  // sin panel propio, se puede vincular opcionalmente a un Proceso por ID, y
  // si tiene fecha también se agenda en el mismo calendario de Outlook.
  const [pendientes, setPendientes] = useState([]);
  // Cuando se abre/crea una factura, orden de compra, forma de pago o
  // desistimiento DESDE dentro de un proceso, se guarda aquí su id — al
  // cerrar ese panel se reabre el mismo proceso en vez de dejar solo la
  // lista de fondo (ver rememberReturnToProceso/reabrirProcesoSiCorresponde).
  const [returnToProcesoId, setReturnToProcesoId] = useState(null);
  const [currentFilter, setCurrentFilter] = useState('todos');
  const [searchQuery, setSearchQuery] = useState('');
  const [refreshing, setRefreshing] = useState(false);
  const [refreshingFacturas, setRefreshingFacturas] = useState(false);
  const [saving, setSaving] = useState(false);
  const [signingIn, setSigningIn] = useState(false);
  const [toast, setToast] = useState(null); // {msg, type}
  const [confirmState, setConfirmState] = useState(null); // {message, onConfirm}

  // Reemplaza alert() — un aviso flotante con el estilo de la app en vez del
  // cuadro nativo del navegador. Los de tipo 'error' se quedan hasta que se
  // cierren a mano con la X (2026-08-19: un aviso de error que desaparece
  // solo a los 5s es fácil de perder justo cuando más hace falta leerlo
  // completo para reportarlo — como el error real de carga de datos que
  // ahora puede salir después de iniciar sesión). Los demás (info/éxito)
  // se cierran solos a los 5s como antes.
  const notify = useCallback((msg, type = 'info') => {
    setToast({ msg, type });
  }, []);
  function closeToast(){ setToast(null); }
  useEffect(() => {
    if(!toast || toast.type === 'error') return;
    const t = setTimeout(() => setToast(null), 5000);
    return () => clearTimeout(t);
  }, [toast]);

  // Reemplaza confirm() — abre un modal propio; onConfirmed solo corre si el
  // usuario acepta explícitamente.
  function requestConfirm(message, onConfirmed, confirmLabel){
    setConfirmState({ message, onConfirmed, confirmLabel });
  }
  function cancelConfirm(){ setConfirmState(null); }
  function acceptConfirm(){
    const fn = confirmState?.onConfirmed;
    setConfirmState(null);
    if(fn) fn();
  }

  // Cada vez que el mapeo de alguna lista cambia (al conectar y adivinar
  // columnas, al ajustar un select a mano, o al aplicar mapeo), se guarda en
  // localStorage para que el próximo inicio de sesión ya lo tenga listo.
  useEffect(() => {
    try{
      const toSave = {};
      lists.forEach(l => { toSave[l.key] = l.mapping; });
      localStorage.setItem(LIST_MAPPINGS_KEY, JSON.stringify(toSave));
    }catch{ /* localStorage no disponible — no es crítico */ }
  }, [lists]);

  const listByKey = useCallback((key) => lists.find(l => l.key===key), [lists]);

  function enterDemo(silent){
    setLiveMode(false);
    setProcesos(JSON.parse(JSON.stringify(DEMO_PROCESOS)));
    setClientes(JSON.parse(JSON.stringify(DEMO_CLIENTES)));
    setFacturas(JSON.parse(JSON.stringify(DEMO_FACTURAS)));
    setOrdenesCompra(JSON.parse(JSON.stringify(DEMO_ORDENES_COMPRA)));
    setColaboradores(JSON.parse(JSON.stringify(DEMO_COLABORADORES)));
    setFormasPago(JSON.parse(JSON.stringify(DEMO_FORMAS_PAGO)));
    setDesistimientos(JSON.parse(JSON.stringify(DEMO_DESISTIMIENTOS)));
    setTiposAccion(JSON.parse(JSON.stringify(DEMO_TIPOS_ACCION)));
    setTutelas(JSON.parse(JSON.stringify(DEMO_TUTELAS)));
    setTemas(JSON.parse(JSON.stringify(DEMO_TEMAS)));
    setValoresEntidad(JSON.parse(JSON.stringify(DEMO_VALORES_ENTIDAD)));
    setHorasExtras(JSON.parse(JSON.stringify(DEMO_HORAS_EXTRAS)));
    setVacacionesPeriodos(JSON.parse(JSON.stringify(DEMO_VACACIONES_PERIODOS)));
    setProveedoresGastos(JSON.parse(JSON.stringify(DEMO_PROVEEDORES_GASTOS)));
    setCuentasCobroGastos(JSON.parse(JSON.stringify(DEMO_CUENTAS_COBRO_GASTOS)));
    setPagosPorRealizar(JSON.parse(JSON.stringify(DEMO_PAGOS_POR_REALIZAR)));
    setGastos(JSON.parse(JSON.stringify(DEMO_GASTOS)));
    setTasasInteres(JSON.parse(JSON.stringify(DEMO_TASAS_INTERES)));
    setIpcMensual(JSON.parse(JSON.stringify(DEMO_IPC)));
    setAudiencias(JSON.parse(JSON.stringify(DEMO_AUDIENCIAS)));
    setTerminos(JSON.parse(JSON.stringify(DEMO_TERMINOS)));
    setPendientes(JSON.parse(JSON.stringify(DEMO_PENDIENTES)));
    setAccount({ name:"Usuario Demo", username:"demo@lexara.com" });
    setAppActive(true);
    if(!silent) setView('dashboard');
  }

  function goSetup(){
    enterDemo(true);
    setView('setup');
  }

  async function testConnection(accOverride){
    setTestStatus({msg:"Conectando con SharePoint…", isError:false});
    try{
      let acc = accOverride;
      if(!acc){
        acc = await Graph.completeSignInFromRedirect(config);
        if(!acc){
          // No hay cuenta todavía: manda a Microsoft (navega la página
          // completa, ya no es un popup) — al volver, esta misma pantalla
          // de Configuración retoma la conexión.
          await Graph.beginSignIn(config);
          return;
        }
      }
      setAccount(acc);
      const sid = siteId || await Graph.fetchSiteId(config);
      setSiteId(sid);
      const siteCache = {};
      const updated = [];
      for(const list of lists){
        try{
          const listSiteId = await siteIdForList(config, list, sid, siteCache);
          const connected = await Graph.connectList(listSiteId, list);
          // Pre-carga las adivinanzas en el mapeo real (no solo visual), para
          // que "Aplicar mapeo" funcione aunque el usuario no toque un select.
          updated.push({...connected, mapping: Graph.guessListMapping(connected)});
        }catch(err){
          updated.push({...list, connectError: Graph.mensajeError(err)});
        }
      }
      setLists(updated);
      const ok = updated.filter(l => !l.connectError);
      setTestStatus({msg:`Conectado. ${ok.length} de ${updated.length} listas leídas correctamente.`, isError: ok.length < updated.length});
    }catch(err){
      console.error(err);
      setTestStatus({msg:"No se pudo conectar: " + Graph.mensajeError(err), isError:true});
    }
  }

  // Termina el inicio de sesión una vez que ya se tiene la cuenta de
  // Microsoft (venga de un redirect recién completado, o de una cuenta ya
  // en caché al recargar la página).
  //
  // Corregido 2026-08-19 — bug real: "al darle F5 se sale al login" en
  // cualquier módulo. `appActive` (lo único que decide si se muestra la
  // pantalla de login o la app) se ponía en true recién AL FINAL, después de
  // recargar sin fallar ~11 listas de SharePoint (2 sitios distintos) una
  // por una. Si CUALQUIERA de esas llamadas fallaba (una intermitencia de
  // red, un token que tardó, un límite de Graph) el catch de abajo lo
  // atrapaba en silencio y el usuario, que sí tenía una sesión válida,
  // quedaba viendo la pantalla de login sin ningún aviso claro de qué pasó.
  // Ahora "ya inició sesión" (appActive/liveMode) y "ya cargaron los datos"
  // son independientes: en cuanto se confirma la cuenta, se entra a la app
  // de una vez — la carga de listas corre aparte y, si falla, se avisa con
  // un error que no desaparece solo (para que si vuelve a pasar, el aviso
  // en pantalla diga exactamente cuál fue el error real) y el usuario puede
  // reintentar con el botón de Actualizar sin tener que iniciar sesión de nuevo.
  async function finishSignIn(acc){
    if(!Graph.allRequiredMapped(lists)){
      setAccount(acc);
      setAppActive(true);
      setView('setup');
      try{ await testConnection(acc); }
      catch(err){
        console.error(err);
        notify("No fue posible completar el inicio de sesión. Intenta de nuevo; si el problema continúa, avísale a soporte.", 'error');
      }
      return;
    }
    // Cuenta confirmada — entra a la app de inmediato, sin esperar a que
    // termine de cargar todas las listas.
    setAccount(acc);
    setLiveMode(true);
    setAppActive(true);
    try{
      const sid = await Graph.fetchSiteId(config);
      const updated = await cargarTodasLasListas(config, lists, sid);
      // DESACTIVADO TEMPORALMENTE (2026-08-08) a pedido del usuario: este
      // bloqueo por Correo en Colaborador Lexara estaba dejando afuera a
      // TODAS las cuentas, incluidas las 4 autorizadas. Con el cambio de
      // loginPopup a loginRedirect es posible que la causa real fuera el
      // popup atascado (nunca llegaba a este código) y no el mapeo — hay
      // que confirmar con el usuario antes de reactivar esto.
      const colaboradoresItems = updated.find(l => l.key==='colaboradores')?.items || [];
      // const emailIngreso = (acc.username || '').trim().toLowerCase();
      // const autorizado = colaboradoresItems.some(c => (c.Correo||'').trim().toLowerCase() === emailIngreso);
      // if(!autorizado){
      //   Graph.clearSession();
      //   notify(`La cuenta ${acc.username} no está autorizada para ingresar. Si necesitas acceso, escribe a Soporte@lexaraabogados.com solicitando el ingreso.`, 'error');
      //   return;
      // }
      setSiteId(sid);
      setLists(updated);
      setProcesos(updated.find(l => l.key==='procesos')?.items || []);
      setClientes(updated.find(l => l.key==='clientes')?.items || []);
      setFacturas(updated.find(l => l.key==='facturacion')?.items || []);
      setOrdenesCompra(updated.find(l => l.key==='ordenesCompra')?.items || []);
      setColaboradores(colaboradoresItems);
      setColaboradoresListos(true);
      setFormasPago(updated.find(l => l.key==='formasPago')?.items || []);
      setDesistimientos(updated.find(l => l.key==='desistimientos')?.items || []);
      setTiposAccion(updated.find(l => l.key==='tiposAccion')?.items || []);
      const tutelasCargadas = updated.find(l => l.key==='tutelas')?.items || [];
      setTutelas(tutelasCargadas);
      setTemas(updated.find(l => l.key==='temas')?.items || []);
      setValoresEntidad(updated.find(l => l.key==='valoresEntidad')?.items || []);
      setHorasExtras(updated.find(l => l.key==='horasExtras')?.items || []);
      setVacacionesPeriodos(updated.find(l => l.key==='vacacionesPeriodos')?.items || []);
      setProveedoresGastos(updated.find(l => l.key==='proveedoresGastos')?.items || []);
      setCuentasCobroGastos(updated.find(l => l.key==='cuentasCobroGastos')?.items || []);
      setPagosPorRealizar(updated.find(l => l.key==='pagosPorRealizar')?.items || []);
      setGastos(updated.find(l => l.key==='gastos')?.items || []);
      setTasasInteres(updated.find(l => l.key==='tasasInteres')?.items || []);
      setIpcMensual(updated.find(l => l.key==='ipc')?.items || []);
      setSeguidoresRedes(updated.find(l => l.key==='seguidoresRedes')?.items || []);
      setAudiencias(updated.find(l => l.key==='audiencias')?.items || []);
      setTerminos(updated.find(l => l.key==='terminos')?.items || []);
      setPendientes(updated.find(l => l.key==='pendientes')?.items || []);
    }catch(err){
      console.error(err);
      notify("Se inició sesión, pero no se pudieron cargar los datos de SharePoint: " + Graph.mensajeError(err) + " — prueba el botón de Actualizar.", 'error');
    }
  }

  // Antes esto esperaba un popup de Microsoft y seguía en la misma función.
  // Ahora loginRedirect navega la página completa a Microsoft — no hay nada
  // que esperar aquí, la página se recarga y el useEffect de abajo
  // (completeSignInFromRedirect) retoma y llama a finishSignIn().
  function signIn(){
    if(!config.CLIENT_ID || !config.TENANT_ID){
      notify("Primero configura Client ID y Tenant ID en la sección de Configuración.", 'error');
      goSetup();
      return;
    }
    setSigningIn(true);
    Promise.resolve(Graph.beginSignIn(config)).catch(err => {
      console.error(err);
      notify("No fue posible iniciar sesión. Intenta de nuevo; si el problema continúa, avísale a soporte.", 'error');
      setSigningIn(false);
    });
  }

  // Al arrancar la app: si la URL trae la respuesta de Microsoft (porque
  // venimos de signIn()), la procesa y termina el inicio de sesión. Si no
  // hay nada que procesar pero ya había una cuenta en la caché de esta
  // pestaña (recargaste la página estando conectado), también sigue de una
  // vez sin pedir que inicies sesión otra vez.
  useEffect(() => {
    if(!(config.CLIENT_ID && config.TENANT_ID)) return;
    let cancelado = false;
    setSigningIn(true);
    (async () => {
      try{
        const acc = await Graph.completeSignInFromRedirect(config);
        if(cancelado) return;
        if(acc) await finishSignIn(acc);
      }catch(err){
        console.error(err);
        if(!cancelado) notify("No fue posible completar el inicio de sesión. Intenta de nuevo; si el problema continúa, avísale a soporte.", 'error');
      }
      if(!cancelado) setSigningIn(false);
    })();
    return () => { cancelado = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Vuelve a leer SOLO Equipo MD y los períodos de Vacaciones (sin aviso, sin tocar las demás listas): se usa al abrir la pestaña Vacaciones para que una
  // persona nueva aparezca sin tener que pulsar «Actualizar datos».
  async function refreshEquipoYVacaciones(){
    if(!liveMode) return;
    try{
      const sid = siteId || await Graph.fetchSiteId(config);
      const subset = lists.filter(l => l.key === 'colaboradores' || l.key === 'vacacionesPeriodos');
      if(!subset.length) return;
      const updated = await cargarTodasLasListas(config, subset, sid);
      const col = updated.find(l => l.key === 'colaboradores');
      const vac = updated.find(l => l.key === 'vacacionesPeriodos');
      if(col) setColaboradores(col.items || []);
      if(vac) setVacacionesPeriodos(vac.items || []);
    }catch(err){ console.error('No se pudo actualizar Equipo MD y Vacaciones:', err); }
  }
  // «Actualizar» de Órdenes de compra y de Facturas (2026-11-11, pedido del usuario): vuelve a leer SOLO esas dos listas de SharePoint y con eso se recalcula la factura de cada orden;
  // no toca las demás listas ni lo que haya abierto.
  async function refreshFacturasYOrdenes(){
    if(!liveMode || refreshingFacturas) return;
    setRefreshingFacturas(true);
    try{
      const sid = siteId || await Graph.fetchSiteId(config);
      const subset = lists.filter(l => l.key === 'facturacion' || l.key === 'ordenesCompra');
      if(!subset.length) throw new Error('Todavía no están cargadas las listas de Facturación y Órdenes de compra.');
      const updated = await cargarTodasLasListas(config, subset, sid);
      const fac = updated.find(l => l.key === 'facturacion')?.items || [];
      const ord = updated.find(l => l.key === 'ordenesCompra')?.items || [];
      setFacturas(fac); setOrdenesCompra(ord);
      notify('Facturas y órdenes de compra actualizadas (' + fac.length + ' facturas, ' + ord.length + ' órdenes).', 'success');
    }catch(err){
      console.error(err);
      notify('No se pudieron actualizar las facturas y órdenes: ' + Graph.mensajeError(err), 'error');
    }
    setRefreshingFacturas(false);
  }
  async function refreshData(){
    if(!liveMode || refreshing) return;
    setRefreshing(true);
    try{
      const sid = siteId || await Graph.fetchSiteId(config);
      setSiteId(sid);
      const updated = await cargarTodasLasListas(config, lists, sid);
      setLists(updated);
      setProcesos(updated.find(l => l.key==='procesos')?.items || []);
      setClientes(updated.find(l => l.key==='clientes')?.items || []);
      setFacturas(updated.find(l => l.key==='facturacion')?.items || []);
      setOrdenesCompra(updated.find(l => l.key==='ordenesCompra')?.items || []);
      setColaboradores(updated.find(l => l.key==='colaboradores')?.items || []);
      setColaboradoresListos(true);
      setFormasPago(updated.find(l => l.key==='formasPago')?.items || []);
      setDesistimientos(updated.find(l => l.key==='desistimientos')?.items || []);
      setTiposAccion(updated.find(l => l.key==='tiposAccion')?.items || []);
      setTutelas(updated.find(l => l.key==='tutelas')?.items || []);
      setTemas(updated.find(l => l.key==='temas')?.items || []);
      setValoresEntidad(updated.find(l => l.key==='valoresEntidad')?.items || []);
      setHorasExtras(updated.find(l => l.key==='horasExtras')?.items || []);
      setVacacionesPeriodos(updated.find(l => l.key==='vacacionesPeriodos')?.items || []);
      setProveedoresGastos(updated.find(l => l.key==='proveedoresGastos')?.items || []);
      setCuentasCobroGastos(updated.find(l => l.key==='cuentasCobroGastos')?.items || []);
      setPagosPorRealizar(updated.find(l => l.key==='pagosPorRealizar')?.items || []);
      setGastos(updated.find(l => l.key==='gastos')?.items || []);
      setTasasInteres(updated.find(l => l.key==='tasasInteres')?.items || []);
      setIpcMensual(updated.find(l => l.key==='ipc')?.items || []);
      setSeguidoresRedes(updated.find(l => l.key==='seguidoresRedes')?.items || []);
      setAudiencias(updated.find(l => l.key==='audiencias')?.items || []);
      setTerminos(updated.find(l => l.key==='terminos')?.items || []);
      setPendientes(updated.find(l => l.key==='pendientes')?.items || []);
      notify("Datos actualizados", 'success');
    }catch(err){
      console.error(err);
      notify("No se pudo actualizar la información: " + Graph.mensajeError(err), 'error');
    }
    setRefreshing(false);
  }

  function updateListMapping(listKey, fieldKey, value){
    setLists(prev => prev.map(l => {
      if(l.key !== listKey) return l;
      const mapping = {...l.mapping};
      if(value) mapping[fieldKey] = value; else delete mapping[fieldKey];
      return {...l, mapping};
    }));
  }

  function applyAllMappings(){
    const missing = [];
    lists.forEach(list => {
      if(list.connectError) return;
      const faltan = list.semanticFields.filter(f => f.required && !list.mapping[f.key]);
      if(faltan.length) missing.push(`${list.label}: ${faltan.map(f=>f.label).join(", ")}`);
    });
    if(missing.length){
      notify("Mapea los campos obligatorios antes de continuar: " + missing.join(" · "), 'error');
      return;
    }
    const updated = lists.map(list => list.connectError ? list : {...list, items: Graph.transformListItems(list)});
    setLists(updated);
    setProcesos(updated.find(l => l.key==='procesos')?.items || []);
    setClientes(updated.find(l => l.key==='clientes')?.items || []);
    setFacturas(updated.find(l => l.key==='facturacion')?.items || []);
    setOrdenesCompra(updated.find(l => l.key==='ordenesCompra')?.items || []);
    setColaboradores(updated.find(l => l.key==='colaboradores')?.items || []);
    setFormasPago(updated.find(l => l.key==='formasPago')?.items || []);
    setDesistimientos(updated.find(l => l.key==='desistimientos')?.items || []);
    setTiposAccion(updated.find(l => l.key==='tiposAccion')?.items || []);
    setTutelas(updated.find(l => l.key==='tutelas')?.items || []);
    setTemas(updated.find(l => l.key==='temas')?.items || []);
    setValoresEntidad(updated.find(l => l.key==='valoresEntidad')?.items || []);
    setHorasExtras(updated.find(l => l.key==='horasExtras')?.items || []);
    setVacacionesPeriodos(updated.find(l => l.key==='vacacionesPeriodos')?.items || []);
    setProveedoresGastos(updated.find(l => l.key==='proveedoresGastos')?.items || []);
    setCuentasCobroGastos(updated.find(l => l.key==='cuentasCobroGastos')?.items || []);
    setPagosPorRealizar(updated.find(l => l.key==='pagosPorRealizar')?.items || []);
    setGastos(updated.find(l => l.key==='gastos')?.items || []);
    setAudiencias(updated.find(l => l.key==='audiencias')?.items || []);
    setTerminos(updated.find(l => l.key==='terminos')?.items || []);
    setPendientes(updated.find(l => l.key==='pendientes')?.items || []);
    setLiveMode(true);
  }

  function downloadAllMappings(){
    const payload = {CONFIG: config, LISTS: {}};
    lists.forEach(list => { payload.LISTS[list.key] = {listName: list.listName, mapping: list.mapping}; });
    const blob = new Blob([JSON.stringify(payload, null, 2)], {type:"application/json"});
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = "lexara-mapeo-sharepoint.json";
    a.click();
  }

  function saveConfig(patch){
    const next = {...config, ...patch};
    setConfigState(next);
    if(next.CLIENT_ID && next.TENANT_ID){
      Graph.initMsal(next);
      setTestStatus({msg:'Credenciales guardadas. Ahora pulsa "Conectar y leer columnas".', isError:false});
    } else {
      setTestStatus({msg:"Guarda al menos el Client ID y el Tenant ID.", isError:true});
    }
  }

  function clearConfig(){
    setConfigState(prev => ({...prev, CLIENT_ID:"", TENANT_ID:""}));
  }

  function signOut(){
    setLiveMode(false);
    Graph.clearSession();
    setAccount(null);
    setSiteId(null);
    setAppActive(false);
    setColaboradoresListos(false);
  }

  const activeProceso = draftProceso || procesos.find(p => p.id===activeProcesoId) || null;
  const activeCliente = draftCliente || clientes.find(c => c.id===activeClienteId) || null;
  const activeFactura = draftFactura || facturas.find(f => f.id===activeFacturaId) || null;
  const activeOrdenCompra = draftOrdenCompra || ordenesCompra.find(o => o.id===activeOrdenCompraId) || null;
  const activeColaborador = draftColaborador || colaboradores.find(c => c.id===activeColaboradorId) || null;
  const activeFormaPago = draftFormaPago || formasPago.find(f => f.id===activeFormaPagoId) || null;
  const activeDesistimiento = draftDesistimiento || desistimientos.find(d => d.id===activeDesistimientoId) || null;
  const activeTutela = draftTutela || tutelas.find(t => t.id===activeTutelaId) || null;

  // Colaborador (fila completa de Equipo MD) que hace match por Correo con
  // la cuenta de Microsoft 365 con la que se inició sesión — de ahí salen
  // tanto los módulos permitidos como el permiso de escritura, ver
  // src/lib/permissions.js. Modo demo: acceso completo, para poder mostrar
  // toda la app. Mientras `colaboradoresListos` sea false (la lista todavía
  // no terminó de cargar tras iniciar sesión — ver el bug de F5 corregido
  // 2026-08-19), se trata igual que demo: no hay manera de saber todavía si
  // el correo está o no en Equipo MD, así que no se le puede aplicar ningún
  // bloqueo sin haberlo confirmado primero.
  const colaboradorActual = (!liveMode || !colaboradoresListos) ? null : (() => {
    const email = (account?.username || '').trim().toLowerCase();
    return colaboradores.find(c => (c.Correo||'').trim().toLowerCase() === email) || null;
  })();
  const cargandoPermisos = !liveMode || !colaboradoresListos;
  // `role` ya no decide el acceso (ver permissions.js) — se conserva solo
  // para mostrarlo como dato informativo si hace falta en algún lado.
  const role = cargandoPermisos ? 'Administrador' : (colaboradorActual?.Rol || null);
  const modulosPermitidos = cargandoPermisos ? MODULOS_DISPONIBLES.map(m => m.key) : modulosPermitidosDe(colaboradorActual);
  const canWrite = cargandoPermisos ? true : canWriteForColaborador(colaboradorActual);

  function openProceso(id, opts){ setDraftProceso(null); setActiveProcesoId(id); setProcesoViewOnly(!!(opts && opts.viewOnly)); }
  function closeDrawer(){ setActiveProcesoId(null); setDraftProceso(null); setPropuestaDelDraft(null); setProcesoViewOnly(false); }
  // El panel de Proceso llama esto justo antes de cerrarse para ir a ver/crear
  // una factura, orden de compra, forma de pago o desistimiento relacionado —
  // guarda el id del proceso para poder volver a él (ver reabrirProcesoSiCorresponde).
  function rememberReturnToProceso(procesoId){ setReturnToProcesoId(procesoId); }
  function reabrirProcesoSiCorresponde(){
    if(returnToProcesoId){
      const id = returnToProcesoId;
      setReturnToProcesoId(null);
      openProceso(id);
    }
  }
  // "+ Nuevo proceso judicial" solo abre un borrador local — no toca
  // SharePoint hasta que el usuario le da "Guardar cambios" (mismo criterio
  // que "Nueva factura"/"Nueva orden de compra"/etc.).
  // `inicial` y `propuesta` son opcionales: al crear el proceso desde una propuesta aceptada llegan los datos de la propuesta y su PDF.
  function newProceso(inicial, propuesta){ setActiveProcesoId(null); setProcesoViewOnly(false); setPropuestaDelDraft(propuesta && propuesta.numero ? propuesta : null); setDraftProceso(inicial && typeof inicial === 'object' && !inicial.nativeEvent && !inicial.target ? inicial : {}); }
  // Los campos de Link se envían a Graph como {Url, Description} (así
  // espera Graph una columna de "Hipervínculo"), pero el resto de la app
  // (el propio formulario al reabrir el proceso, las listas relacionadas,
  // etc.) espera un texto plano — si ese objeto se queda tal cual en el
  // estado local, la próxima vez que se abre el proceso truena con
  // "...trim is not a function". Se aplana a solo la URL antes de
  // guardarlo en el estado de React; el objeto completo sigue yendo a
  // Graph sin tocar.
  function flattenLinkValues(updates){
    const out = {};
    Object.keys(updates).forEach(key => {
      const v = updates[key];
      out[key] = (v && typeof v === 'object' && 'Url' in v) ? v.Url : v;
    });
    return out;
  }

  // Solicitud de vigilancia a RDL (2026-12-01, pedido del usuario): al crear un proceso (desde una propuesta o desde Procesos judiciales) se le pide a RDL por correo que lo incluya en su vigilancia. Sale
  // AUTOMÁTICO desde el buzón con el que se entró al portal, con copia a Gerencia. Solo con sesión real y con el número completo (23 dígitos). Queda registrado por radicado
  // (ADMINISTRACION/RDL/solicitudes-vigilancia.json) para no pedir dos veces lo mismo; con «reenviar» (botón de la ficha, con confirmación) se vuelve a mandar. Si falla, el proceso ya quedó creado: solo se avisa.
  async function solicitarVigilanciaRDL(proceso, { auto = false, reenviar = false } = {}){
    const d = datosParaVigilancia(proceso);
    if(!liveMode){ if(!auto) notify('En el modo demo no se envían correos: la solicitud a RDL solo sale con sesión real.', 'info'); return { estado: 'demo' }; }
    if(!d.c23){
      notify(auto ? 'No se pidió la vigilancia a RDL: el proceso no tiene el número completo (23 dígitos). Cuando lo tenga, use «Pedir vigilancia a RDL» en la ficha del proceso.' : 'Este proceso no tiene el número completo (23 dígitos): llénelo y guarde antes de pedir la vigilancia a RDL.', 'info');
      return { estado: 'sin-numero' };
    }
    try{
      const reg = (await Graph.leerArchivoRDL(config, 'solicitudes-vigilancia.json').catch(() => null)) || {};
      const previa = reg[d.c23];
      if(previa && !reenviar){
        notify('Ya se le pidió a RDL la vigilancia de este proceso el ' + String(previa.fecha || '').slice(0, 10).split('-').reverse().join('-') + (previa.por ? ' (' + previa.por + ')' : '') + '; no se vuelve a pedir.', 'info');
        return { estado: 'ya-pedida', previa };
      }
      const cuenta = Graph.cuentaDelPortal();
      const nombre = colaboradorActual?.Nombre || '';
      const claveFirma = /soporte/.test(cuenta) ? 'soporte' : (/gerencia/.test(cuenta) ? 'gerencia' : null);
      const firma = claveFirma ? await Graph.firmaComoImagenInline(claveFirma).catch(() => null) : null;
      const { asunto, html } = construirCorreoVigilancia(proceso, { remitenteNombre: firma ? '' : nombre });
      const htmlBody = html + (firma ? Graph.firmaHtml(claveFirma, 'cid:' + firma.cid) : '') + '</body></html>';
      await Graph.enviarCorreoDirecto({ to: [CORREO_PARA_RDL], cc: [CORREO_GERENCIA], subject: asunto, htmlBody, categorias: [CATEGORIA_VIGILANCIA_RDL], imagenes: firma ? [firma] : [] });
      reg[d.c23] = { fecha: new Date().toISOString(), por: nombre || cuenta, radicado: d.corto, procesoId: proceso.id ?? null, veces: ((previa && previa.veces) || 0) + 1 };
      await Graph.guardarArchivoRDL(config, 'solicitudes-vigilancia.json', reg).catch(e => console.error(e));
      notify('Se envió a RDL (' + CORREO_PARA_RDL + ') la solicitud de vigilancia del proceso ' + (d.corto || d.c23) + ', con copia a Gerencia.', 'success');
      return { estado: 'enviada' };
    }catch(err){
      console.error('Solicitud de vigilancia a RDL:', err);
      notify('No se pudo enviar a RDL la solicitud de vigilancia: ' + Graph.mensajeError(err) + ' Puede pedirla después con el botón «Pedir vigilancia a RDL» de la ficha del proceso.', 'error');
      return { estado: 'error' };
    }
  }
  // Desde la ficha de un proceso: si ya se pidió, pide confirmación antes de mandarlo otra vez.
  async function pedirVigilanciaRDLDesdeFicha(proceso){
    const d = datosParaVigilancia(proceso);
    if(!liveMode || !d.c23) return solicitarVigilanciaRDL(proceso, { auto: false });
    const reg = (await Graph.leerArchivoRDL(config, 'solicitudes-vigilancia.json').catch(() => null)) || {};
    if(reg[d.c23]){
      requestConfirm('Ya se le pidió a RDL la vigilancia de este proceso el ' + String(reg[d.c23].fecha || '').slice(0, 10).split('-').reverse().join('-') + '. ¿Enviar la solicitud otra vez?', () => { solicitarVigilanciaRDL(proceso, { reenviar: true }); });
      return { estado: 'confirmando' };
    }
    return solicitarVigilanciaRDL(proceso, {});
  }

  // Al guardar un proceso NUEVO primero se abre una ventana con casillas (carpeta, vigilancia de RDL y, si viene de una propuesta, copiar el PDF, la forma de pago y el número de contrato); al confirmar,
  // se crea el proceso y solo lo marcado. `opciones` llega ya confirmado desde confirmarCreacionProceso.
  const [opcionesCreacion, setOpcionesCreacion] = useState(null);   // { updates }
  function cancelarCreacionProceso(){ setOpcionesCreacion(null); }
  function confirmarCreacionProceso(opciones){
    const u = opcionesCreacion && opcionesCreacion.updates;
    setOpcionesCreacion(null);
    if(u) return saveProceso(u, opciones);
  }
  async function estadoVigilanciaRDL(proceso){
    const d = datosParaVigilancia(proceso);
    if(!liveMode || !d.c23) return null;
    const reg = (await Graph.leerArchivoRDL(config, 'solicitudes-vigilancia.json').catch(() => null)) || {};
    return reg[d.c23] || null;
  }
  async function saveProceso(updates, opciones){
    if(!activeProceso) return;

    if(draftProceso){
      if(!opciones){ setOpcionesCreacion({ updates }); return; }   // primero se pregunta qué más hacer
      const op = { carpeta: true, rdl: true, copiarPropuesta: true, formaPago: true, contrato: true, ...opciones };
      const nuevo = flattenLinkValues(updates);
      if(liveMode){
        setSaving(true);
        const list = listByKey('procesos');
        try{
          const created = await Graph.crearItemConLookups(list.siteId || siteId, list, updates);
          nuevo.id = created.id; nuevo._graphId = created.id;
        }catch(err){ console.error(err); notify("No se pudo crear el proceso en SharePoint: " + Graph.mensajeError(err), 'error'); setSaving(false); return; }
        setSaving(false);
      } else {
        const maxId = procesos.reduce((max,p) => Math.max(max, Number(p.id)||0), 0);
        nuevo.id = maxId + 1;
      }
      setProcesos(prev => [...prev, nuevo]);
      setDraftProceso(null);
      setActiveProcesoId(null);
      notify("Creado con éxito en Lexara", 'success');
      // Número de contrato de un proceso que viene de una propuesta: número de la propuesta + «-» + ID del proceso nuevo (como se armaba antes: «Pro 24 Oct 2025-151»). El ID solo se conoce al crearlo, por eso se escribe
      // justo después. Si la persona ya escribió un número de contrato en el formulario, se respeta.
      if(propuestaDelDraft && op.contrato && !String(nuevo.NumeroContrato || '').trim()){
        const contratoAuto = (propuestaDelDraft.etiqueta || propuestaDelDraft.numero) + '-' + nuevo.id;
        try{
          if(liveMode){
            const listP = listByKey('procesos');
            const cuerpo = await Graph.graphFieldsFromUpdates(listP.siteId || siteId, listP, { NumeroContrato: contratoAuto });
            await Graph.graphFetch(`/sites/${siteId}/lists/${listP.listId}/items/${nuevo._graphId}/fields`, { method: 'PATCH', body: JSON.stringify(cuerpo) });
          }
          nuevo.NumeroContrato = contratoAuto;
          setProcesos(prev => prev.map(p => p.id === nuevo.id ? { ...p, NumeroContrato: contratoAuto } : p));
          notify(`Número de contrato del proceso: ${contratoAuto}.`, 'info');
        }catch(err){ console.error(err); notify('El proceso se creó, pero no se pudo escribir su número de contrato (' + contratoAuto + '): ' + Graph.mensajeError(err), 'error'); }
      }
      // Carpeta del proceso en SharePoint (entidad → número corto → subcarpetas), verificando antes que no exista. Si falla, el proceso ya quedó creado: solo se avisa.
      if(liveMode && op.carpeta){
        try{
          const c = await Graph.asegurarCarpetaDelProceso(config, RUTAS_CARPETAS_ENTIDAD, { ...updates, ...nuevo }, { propuesta: op.copiarPropuesta ? propuestaDelDraft : null });
          if(propuestaDelDraft){
            const aviso = c.copia ? (c.copia.estado === 'copiada' ? `La propuesta ${propuestaDelDraft.numero} se copió a «${c.copia.carpeta}» del proceso.` : c.copia.estado === 'sin-carpeta-contrato' ? `La carpeta del proceso ya existía y no tiene «0. Contrato»: la propuesta ${propuestaDelDraft.numero} no se copió.` : `No se pudo copiar la propuesta a «0. Contrato»: ${c.copia.mensaje}`) : '';
            if(aviso) notify(aviso, c.copia && c.copia.estado === 'copiada' ? 'success' : 'info');
            if(c.status === 'creada' || c.status === 'ya-existia') Graph.actualizarPropuesta(config, propuestaDelDraft.numero, { estado: 'proceso-creado', procesoRadicado: nuevo.Radicado || '', procesoCreado: new Date().toISOString().slice(0, 10) }).catch(e => console.error(e));
            setPropuestaDelDraft(null);
          }
          if(c.status === 'creada') notify(`Carpeta del proceso creada en SharePoint: ${c.ruta} (${c.subcarpetas.length} subcarpetas)${c.entidadCreada ? '. Ojo: también se creó la carpeta de la entidad porque no existía.' : ''}`, 'success');
          else if(c.status === 'ya-existia') notify(`La carpeta de este proceso ya existía («${c.nombre}»): no se creó ni se cambió nada.`, 'info');
          else if(c.status === 'ya-existia-varias') notify(`Ya hay varias carpetas que corresponden a este número (${(c.candidatas || []).join(', ')}): no se creó ninguna; elíjala a mano en «Link a la carpeta».`, 'info');
          else if(c.status === 'sin-entidad') notify('El proceso no tiene Entidad: no se creó la carpeta en SharePoint. Llene la Entidad y use «Buscar y vincular carpeta».', 'info');
          else if(c.status === 'sin-numero') notify('El número corto del proceso no tiene el formato AAAA-NNNNN: no se creó la carpeta en SharePoint.', 'info');
        }catch(err){ console.error(err); notify('El proceso se creó, pero no se pudo crear su carpeta en SharePoint: ' + Graph.mensajeError(err), 'error'); }
      }
      // Sin carpeta (se desmarcó): la propuesta igual queda como «proceso creado»
      if(liveMode && propuestaDelDraft && !op.carpeta){
        Graph.actualizarPropuesta(config, propuestaDelDraft.numero, { estado: 'proceso-creado', procesoRadicado: nuevo.Radicado || '', procesoCreado: new Date().toISOString().slice(0, 10) }).catch(e => console.error(e));
      }
      // Solicitud de vigilancia a RDL (correo automático, con copia a Gerencia), si se dejó marcada
      if(liveMode && op.rdl) await solicitarVigilanciaRDL({ ...updates, ...nuevo }, { auto: true });
      // Forma de pago con los honorarios de la propuesta (etapas y salarios): se crea con el mismo número de contrato del proceso. Si ya hay una forma de pago con ese contrato, no se toca.
      if(propuestaDelDraft && op.formaPago && Array.isArray(propuestaDelDraft.honorarios) && propuestaDelDraft.honorarios.length){
        try{
          const contrato = String(nuevo.NumeroContrato || propuestaDelDraft.numero || '').trim();
          const filas = propuestaDelDraft.honorarios.map(h => { const cuota = /^%/.test(String(h.etapa || '')); return { etapa: String(h.etapa || '').trim(), cuota, v: Number(String((cuota ? h.porcentaje : h.salarios) || '').replace(',', '.')) }; }).filter(h => h.etapa && h.v > 0);
          if(contrato && filas.length){
            if(formasPago.some(f => String(f.Contrato || '').trim().toLowerCase() === contrato.toLowerCase())){
              notify(`Ya existe una forma de pago con el contrato «${contrato}»: no se creó otra con los honorarios de la propuesta ${propuestaDelDraft.numero}.`, 'info');
            }else{
              const usadas = filas.slice(0, 6);
              const total = usadas.filter(h => !h.cuota).reduce((s, h) => s + h.v, 0);   // el total de «Honorarios» son salarios: la cuota de éxito (%) no se suma
              const fp = { Contrato: contrato, Honorarios: total };
              usadas.forEach((h, i) => { fp['Pago' + (i + 1)] = h.etapa; fp['ValorPago' + (i + 1)] = h.v; });
              const nuevaFP = { ...fp };
              if(liveMode){
                const listFP = listByKey('formasPago');
                const creada = await Graph.crearItemConLookups(listFP.siteId || siteId, listFP, fp);
                nuevaFP.id = creada.id; nuevaFP._graphId = creada.id;
              }else{
                nuevaFP.id = formasPago.reduce((max, f) => Math.max(max, Number(f.id) || 0), 0) + 1;
              }
              setFormasPago(prev => [...prev, nuevaFP]);
              notify(`Forma de pago creada con los honorarios de la propuesta ${propuestaDelDraft.numero}: ${usadas.length} pagos, ${total} salarios (contrato ${contrato}).` + (filas.length > 6 ? ' La propuesta tenía más de 6 etapas: solo caben 6 pagos, revise.' : ''), 'success');
            }
          }
        }catch(err){ console.error(err); notify('El proceso se creó, pero no se pudo crear su forma de pago: ' + Graph.mensajeError(err), 'error'); }
      }
      setPropuestaDelDraft(null);
      return;
    }

    setProcesos(prev => prev.map(p => p.id===activeProcesoId ? {...p, ...flattenLinkValues(updates)} : p));
    if(liveMode){
      setSaving(true);
      const list = listByKey('procesos');
      // Dentro del try: si resolver las columnas Lookup falla (red), "Guardando…"
      // no se queda pegado y el usuario ve el error.
      let graphBody = {};
      try{
        graphBody = await Graph.graphFieldsFromUpdates(list.siteId || siteId, list, updates);
        await Graph.graphFetch(`/sites/${siteId}/lists/${list.listId}/items/${activeProceso._graphId}/fields`, {
          method:"PATCH", body: JSON.stringify(graphBody)
        });
      }catch(err){
        // SharePoint casi nunca dice cuál campo exacto rechazó — se deja
        // en consola el cuerpo enviado completo para poder diagnosticar
        // (F12 → Consola) comparando qué campo tiene un valor inválido
        // para su columna real (p.ej. un Tipo de Proceso/Despacho que no
        // coincide con las opciones fijas de esa columna en SharePoint).
        console.error(err, 'Campos enviados:', graphBody);
        notify(`No se pudo guardar en SharePoint: ${Graph.mensajeError(err)}`, 'error');
        setSaving(false); return;
      }
      setSaving(false);
    }
    setActiveProcesoId(null);
    notify("Guardado con éxito en Lexara", 'success');
  }

  // "Edición rápida" de Estado/Fecha Estado desde la misma fila de la tabla
  // de Procesos (2026-10-01, pedido explícito del usuario: "un editar que
  // sea de rápido acceso... que no nos lleve a otra ventana") — SIN abrir
  // el drawer completo. Independiente de saveProceso/activeProceso (que
  // dependen de que el drawer esté abierto) para poder llamarse con
  // cualquier proceso de la lista, esté o no seleccionado. Sigue
  // alimentando "Histórico" con el Estado anterior, exactamente igual que
  // ProcesoDrawer.handleSave (pedido explícito del usuario: "no olvides que
  // la modificación de este campo debe seguir alimentando el campo
  // histórico") — para que el rastro quede igual sin importar por cuál de
  // los 2 caminos se edite.
  async function guardarEstadoRapidoProceso(procesoId, { Estado, FechaUltimoEstado }){
    const proceso = procesos.find(p => p.id === procesoId);
    if(!proceso) return;
    const updates = { Estado, FechaUltimoEstado };
    if(Graph.stripHtml(proceso.Estado || "") !== Graph.stripHtml(Estado || "")){
      // Al guardar se agregan al final del Histórico las actuaciones del Estado anterior que
      // aún no estén y las del nuevo (nunca se borra nada; ver htmlHistoricoNuevasLineas).
      const renglones = Graph.htmlHistoricoNuevasLineas(proceso.Historico, proceso.Estado, proceso.FechaUltimoEstado, Estado, FechaUltimoEstado);
      if(renglones) updates.Historico = (proceso.Historico || "") + renglones;
    }
    if(liveMode){
      setSaving(true);
      const list = listByKey('procesos');
      // Dentro del try: si resolver las columnas Lookup falla (red), "Guardando…"
      // no se queda pegado y el usuario ve el error.
      let graphBody = {};
      try{
        graphBody = await Graph.graphFieldsFromUpdates(list.siteId || siteId, list, updates);
        await Graph.graphFetch(`/sites/${siteId}/lists/${list.listId}/items/${proceso._graphId}/fields`, {
          method:"PATCH", body: JSON.stringify(graphBody)
        });
      }catch(err){
        console.error(err, 'Campos enviados:', graphBody);
        notify(`No se pudo guardar el Estado: ${Graph.mensajeError(err)}`, 'error');
        setSaving(false);
        throw err;
      }
      setSaving(false);
    }
    setProcesos(prev => prev.map(p => p.id === procesoId ? {...p, ...updates} : p));
    notify("Estado actualizado", 'success');
  }

  // Cambia el Estado V/T (VIGENTE / TERMINADO) de un proceso desde «Etapas por cobrar» (2026-12-09, pedido del usuario). No toca ningún otro campo.
  async function cambiarEstadoVTProceso(procesoId, nuevo){
    const proceso = procesos.find(p => p.id === procesoId);
    if(!proceso) return;
    const updates = { EstadoVT: nuevo };
    if(liveMode){
      setSaving(true);
      const list = listByKey('procesos');
      try{
        const graphBody = await Graph.graphFieldsFromUpdates(list.siteId || siteId, list, updates);
        await Graph.graphFetch(`/sites/${siteId}/lists/${list.listId}/items/${proceso._graphId || proceso.id}/fields`, { method:"PATCH", body: JSON.stringify(graphBody) });
      }catch(err){
        console.error(err);
        notify(`No se pudo cambiar el estado del proceso: ${Graph.mensajeError(err)}`, 'error');
        setSaving(false);
        throw err;
      }
      setSaving(false);
    }
    setProcesos(prev => prev.map(p => p.id === procesoId ? { ...p, ...updates } : p));
    notify(`Proceso ${proceso.Radicado || ''} marcado como ${nuevo}.`, 'success');
  }

  // «Procesar» un correo de despacho (2026-12-01): anota un renglón en el Histórico del proceso sin abrir la ficha. Lo deja en orden de fechas y recalcula Estado y Fecha último estado con las últimas
  // 4 actuaciones, igual que al guardar desde la ficha. Si el renglón ya estaba, no hace nada. → { yaEstaba }
  async function anotarHistoricoProceso(procesoId, renglonTexto){
    const proceso = procesos.find(p => p.id === procesoId);
    if(!proceso) throw new Error('No encontré el proceso en el portal.');
    const texto = String(renglonTexto || '').replace(/\s+/g, ' ').trim();
    if(!texto) throw new Error('El renglón del Histórico está vacío.');
    const escapar = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    if(Graph.stripHtml(proceso.Historico || '').replace(/\s+/g, ' ').includes(texto)) return { yaEstaba: true };
    const o = ordenarHistorico((proceso.Historico || '') + '<div>' + escapar(texto) + '</div>');
    const historico = o.html || ((proceso.Historico || '') + '<div>' + escapar(texto) + '</div>');
    const updates = { Historico: historico };
    const r = estadoDesdeHistorico(historico);
    if(r){ updates.Estado = r.estado; updates.FechaUltimoEstado = r.fecha; }
    if(liveMode){
      const list = listByKey('procesos');
      const graphBody = await Graph.graphFieldsFromUpdates(list.siteId || siteId, list, updates);
      await Graph.graphFetch(`/sites/${siteId}/lists/${list.listId}/items/${proceso._graphId}/fields`, { method: "PATCH", body: JSON.stringify(graphBody) });
    }
    setProcesos(prev => prev.map(p => p.id === procesoId ? { ...p, ...updates } : p));
    return { yaEstaba: false };
  }

  // Botón masivo "Llenar links de carpeta/cliente/contrato" — pedido
  // explícito del usuario 2026-09-07: "me puedes crear un boton para los
  // cree automatimente solo que tengan la coindidencia no dejarlos vaciios".
  // Mismo patrón que corregirEntidadFaltanteTutelas: recorre SOLO los
  // procesos a los que les falta al menos uno de los 3 campos, busca con la
  // misma lógica del botón individual del drawer (buscarCarpetaDelProceso /
  // buscarContratoDelProceso) y guarda en SharePoint únicamente cuando el
  // resultado es status:'ok' — un proceso "sin-ruta"/"sin-numero"/
  // "sin-coincidencia"/"ambiguo" se SALTA en silencio (se cuenta, no se
  // trata como error) para no dejar campos vacíos con basura ni interrumpir
  // el resto de la corrida.
  async function vincularLinksProcesosMasivo(){
    const pendientes = procesos.filter(p => !p.LinkCarpeta || !p.LinkCliente || !p.LinkContrato);
    if(!pendientes.length){ notify?.("Todos los procesos ya tienen sus 3 links llenos.", 'info'); return { actualizados:0, sinCoincidencia:0, fallidos:0 }; }
    setSaving(true);
    const list = listByKey('procesos');
    const siteIdReal = list.siteId || siteId;
    let actualizados = 0, sinCoincidencia = 0, fallidos = 0;
    const cambiosPorId = new Map();
    for(const p of pendientes){
      try{
        const updates = {};
        if(!p.LinkCarpeta || !p.LinkCliente){
          const r = await Graph.generarLinksCarpetaProceso(config, RUTAS_CARPETAS_ENTIDAD, p);
          if(r.status === 'ok'){
            if(!p.LinkCarpeta) updates.LinkCarpeta = r.linkCarpeta;
            if(!p.LinkCliente) updates.LinkCliente = r.linkCliente;
          }
        }
        if(!p.LinkContrato){
          const rc = await Graph.generarLinkContratoProceso(config, RUTAS_CARPETAS_ENTIDAD, p);
          if(rc.status === 'ok') updates.LinkContrato = rc.link;
        }
        if(!Object.keys(updates).length){ sinCoincidencia++; continue; }
        const graphBody = await Graph.graphFieldsFromUpdates(siteIdReal, list, updates);
        await Graph.graphFetch(`/sites/${siteIdReal}/lists/${list.listId}/items/${p._graphId || p.id}/fields`, {
          method:"PATCH", body: JSON.stringify(graphBody)
        });
        cambiosPorId.set(p.id, updates);
        actualizados++;
      }catch(err){ console.error('Vincular links falló para proceso', p.id, err); fallidos++; }
      if((actualizados+sinCoincidencia+fallidos) % 10 === 0) console.log(`[Lexara] Vinculando links: ${actualizados+sinCoincidencia+fallidos}/${pendientes.length}`);
    }
    setProcesos(prev => prev.map(p => cambiosPorId.has(p.id) ? { ...p, ...cambiosPorId.get(p.id) } : p));
    setSaving(false);
    notify?.(`${actualizados} proceso(s) actualizados con sus links${sinCoincidencia ? ` — ${sinCoincidencia} sin coincidencia clara (se dejaron igual)` : ""}${fallidos ? ` — ${fallidos} fallaron (revisa la consola)` : ""}.`, fallidos ? 'error' : 'success');
    return { actualizados, sinCoincidencia, fallidos };
  }

  // Botón «Actualizar todos los links» — pedido del usuario 2026-11-23 (reorganizó las carpetas: ahora una carpeta junta varios procesos, p. ej. «2008-00536  2017-00687  2018-00200», y
  // varios links quedaron rotos o dobles). A diferencia de vincularLinksProcesosMasivo (que solo llena los vacíos), este vuelve a buscar la carpeta de TODOS los procesos, también los
  // que ya tienen link, y reescribe Link Carpeta / Link Cliente / Link Contrato cuando el resultado cambia. Si no hay coincidencia clara (sin carpeta o carpetas empatadas) NO toca el link que ya
  // tenía; solo limpia los que estaban «URL, URL». createLink devuelve el mismo enlace si ya existía, así que repetir el botón no cambia nada que ya esté bien.
  async function actualizarLinksProcesosTodos(onProgreso){
    const lista = procesos.slice();
    if(!lista.length){ notify?.("No hay procesos para actualizar.", 'info'); return null; }
    setSaving(true);
    Graph.iniciarCacheCarpetas();
    const list = listByKey('procesos');
    const siteIdReal = list.siteId || siteId;
    const informe = { total: lista.length, actualizados: 0, sinCambio: 0, sinCoincidencia: [], ambiguos: [], sinDatos: [], fallidos: [] };
    const cambiosPorId = new Map();
    try{
      for(let i = 0; i < lista.length; i++){
        const p = lista[i];
        onProgreso?.(i + 1, lista.length);
        const nombre = p.Radicado || String(p.id);
        try{
          const updates = {};
          const enc = await Graph.generarLinksCarpetaProceso(config, RUTAS_CARPETAS_ENTIDAD, p);
          if(enc.status === 'ok'){
            if(enc.linkCarpeta !== p.LinkCarpeta) updates.LinkCarpeta = enc.linkCarpeta;
            if(enc.linkCliente !== p.LinkCliente) updates.LinkCliente = enc.linkCliente;
            const rc = await Graph.generarLinkContratoProceso(config, RUTAS_CARPETAS_ENTIDAD, p);
            if(rc.status === 'ok' && rc.link !== p.LinkContrato) updates.LinkContrato = rc.link;
          }
          else if(enc.status === 'ambiguo') informe.ambiguos.push(nombre + ' (' + (enc.candidatas || []).slice(0, 3).join(' / ') + ')');
          else if(enc.status === 'sin-coincidencia') informe.sinCoincidencia.push(nombre);
          else informe.sinDatos.push(nombre);
          (p._linkDoble || []).forEach(k => { if(updates[k] === undefined && p[k]) updates[k] = p[k]; });
          if(!Object.keys(updates).length){ informe.sinCambio++; continue; }
          const graphBody = await Graph.graphFieldsFromUpdates(siteIdReal, list, updates);
          await Graph.graphFetch(`/sites/${siteIdReal}/lists/${list.listId}/items/${p._graphId || p.id}/fields`, { method:"PATCH", body: JSON.stringify(graphBody) });
          cambiosPorId.set(p.id, updates);
          informe.actualizados++;
        }catch(err){ console.error('Actualizar links falló para el proceso', nombre, err); informe.fallidos.push(nombre); }
      }
    } finally {
      Graph.terminarCacheCarpetas();
      setProcesos(prev => prev.map(p => cambiosPorId.has(p.id) ? { ...p, ...cambiosPorId.get(p.id), _linkDoble: undefined } : p));
      setSaving(false);
    }
    const nombres = (arr) => arr.slice(0, 8).join(', ') + (arr.length > 8 ? `… (+${arr.length - 8})` : '');
    const partes = [`${informe.actualizados} proceso(s) con links actualizados, ${informe.sinCambio} ya estaban bien`];
    if(informe.sinCoincidencia.length) partes.push(`${informe.sinCoincidencia.length} sin carpeta encontrada (se dejaron igual): ${nombres(informe.sinCoincidencia)}`);
    if(informe.ambiguos.length) partes.push(`${informe.ambiguos.length} con varias carpetas posibles (se dejaron igual): ${nombres(informe.ambiguos)}`);
    if(informe.sinDatos.length) partes.push(`${informe.sinDatos.length} sin Entidad o sin número para buscar: ${nombres(informe.sinDatos)}`);
    if(informe.fallidos.length) partes.push(`${informe.fallidos.length} fallaron (puede repetir el botón): ${nombres(informe.fallidos)}`);
    console.log('[Lexara] Actualizar todos los links', informe);
    notify?.(partes.join(' — ') + '.', (informe.fallidos.length || informe.sinCoincidencia.length || informe.ambiguos.length) ? 'info' : 'success');
    return informe;
  }

  function openCliente(id){ setDraftCliente(null); setActiveClienteId(id); }
  function closeClienteDrawer(){ setDraftCliente(null); setActiveClienteId(null); }
  // Pedido explícito del usuario 2026-10-05: "no tengo cómo agregar un cliente
  // nuevo" — la pantalla Clientes no tenía botón de crear. Abre el panel en
  // blanco; el registro solo se crea en SharePoint al darle "Crear cliente".
  function newCliente(){ setActiveClienteId(null); setDraftCliente({}); }
  async function saveCliente(updates){
    if(!activeCliente) return;
    if(draftCliente){
      const razon = (updates.RazonSocial || '').trim();
      if(!razon){ notify('Escribe la razón social del cliente.', 'error'); return; }
      // El Cliente de Procesos/Facturas/Tutelas se busca por razón social
      // (columna de Búsqueda): dos clientes con el mismo nombre se confundirían.
      if(clientes.some(c => Graph.normalize(c.RazonSocial) === Graph.normalize(razon))){
        notify('Ya existe un cliente con esa razón social. Búscalo en la lista para editarlo.', 'error');
        return;
      }
      // Los campos vacíos no se envían (una columna de elección vacía hace que SharePoint rechace el registro).
      const campos = {};
      Object.entries(updates).forEach(([k, v]) => { const t = String(v ?? '').trim(); if(t) campos[k] = t; });
      const creado = await createCliente(campos);
      if(creado) setDraftCliente(null);
      return;
    }
    setClientes(prev => prev.map(c => c.id===activeClienteId ? {...c, ...updates} : c));
    if(liveMode){
      setSaving(true);
      const list = listByKey('clientes');
      let fields = {};
      try{
        fields = await Graph.graphFieldsFromUpdates(list.siteId || siteId, list, updates);
        await Graph.graphFetch(`/sites/${siteId}/lists/${list.listId}/items/${activeCliente._graphId || activeCliente.id}/fields`, {
          method:"PATCH", body: JSON.stringify(fields)
        });
      }catch(err){ console.error(err); notify("No se pudo guardar en SharePoint: " + Graph.mensajeError(err), 'error'); setSaving(false); return; }
      setSaving(false);
    }
    setActiveClienteId(null);
    notify("Guardado con éxito en Lexara", 'success');
  }
  // A diferencia de saveCliente, no depende del cliente "activo" en su propio
  // drawer — permite corregir un dato del cliente (p.ej. Ciudad) desde otra
  // pantalla, como el formulario de Facturación.
  async function updateCliente(clienteId, updates){
    const cliente = clientes.find(c => String(c.id)===String(clienteId));
    if(!cliente) return;
    setClientes(prev => prev.map(c => c.id===cliente.id ? {...c, ...updates} : c));
    if(liveMode){
      const list = listByKey('clientes');
      let fields = {};
      try{
        fields = await Graph.graphFieldsFromUpdates(list.siteId || siteId, list, updates);
        await Graph.graphFetch(`/sites/${siteId}/lists/${list.listId}/items/${cliente._graphId || cliente.id}/fields`, {
          method:"PATCH", body: JSON.stringify(fields)
        });
      }catch(err){ console.error(err); notify("No se pudo actualizar el cliente en SharePoint: " + Graph.mensajeError(err), 'error'); }
    }
  }
  // El borrado en sí solo corre si el usuario acepta el modal de confirmación
  // (requestConfirm) — nunca al primer clic, para no borrar por accidente.
  async function performDeleteCliente(id){
    const cliente = clientes.find(c => c.id===id);
    if(!cliente) return;
    if(liveMode){
      setSaving(true);
      const list = listByKey('clientes');
      try{
        await Graph.graphFetch(`/sites/${siteId}/lists/${list.listId}/items/${cliente._graphId || cliente.id}`, { method:"DELETE" });
      }catch(err){ console.error(err); notify("No se pudo eliminar en SharePoint: " + Graph.mensajeError(err), 'error'); setSaving(false); return; }
      setSaving(false);
    }
    setClientes(prev => prev.filter(c => c.id !== id));
    if(activeClienteId === id) setActiveClienteId(null);
  }
  function deleteCliente(id){
    const cliente = clientes.find(c => c.id===id);
    if(!cliente) return;
    requestConfirm(`¿Eliminar al cliente "${cliente.RazonSocial}"? Esta acción no se puede deshacer.`, () => performDeleteCliente(id));
  }
  async function createCliente(fields){
    const nuevo = { id: 'tmp-' + Math.random().toString(36).slice(2), Entidad:"", ...fields };
    if(liveMode){
      setSaving(true);
      const list = listByKey('clientes');
      const { id, ...nuevoSinId } = nuevo;
      try{
        const created = await Graph.crearItemConLookups(list.siteId || siteId, list, nuevoSinId);
        nuevo.id = created.id; nuevo._graphId = created.id;
      }catch(err){ console.error(err); notify("No se pudo crear el cliente en SharePoint: " + Graph.mensajeError(err), 'error'); setSaving(false); return null; }
      setSaving(false);
    }
    setClientes(prev => [...prev, nuevo]);
    notify("Creado con éxito en Lexara", 'success');
    return nuevo;
  }

  function openFactura(id){ setDraftFactura(null); setActiveFacturaId(id); }
  // Botón de PDF de la tabla: NUNCA se ve el formulario — FacturaDrawer solo
  // monta el nodo imprimible (fuera de pantalla) mientras autoPrint es true,
  // ver el "if(autoPrint)" en su JSX. Pedido explícito del usuario
  // 2026-09-15: "que solo exporte el pdf no se vea la ventana editar".
  function printFactura(id){ setDraftFactura(null); setActiveFacturaId(id); setAutoPrintFacturaId(id); }
  // Al terminar de generar el PDF se cierra TODO (no solo la marca de
  // autoPrint) — si se abrió desde dentro de un Proceso, closeFacturaDrawer
  // ya se encarga de reabrirlo (reabrirProcesoSiCorresponde).
  function clearAutoPrint(){ setAutoPrintFacturaId(null); closeFacturaDrawer(); }
  // "+ Nueva factura" solo abre un borrador local — no toca SharePoint hasta
  // que el usuario le da "Guardar cambios" (evita registros vacíos huérfanos).
  function newFactura(){ setActiveFacturaId(null); setDraftFactura({}); }
  // Genérico (2026-08-29, mismo criterio que abrirBorradorOrdenCompra): abre
  // un borrador de Factura con datos ya armados desde afuera — ver
  // "Honorarios por Proceso" en Administración. No toca SharePoint hasta
  // que se le dé "Guardar cambios" en el drawer.
  function abrirBorradorFactura(datosIniciales, { solicitarCorreo = false } = {}){
    setActiveFacturaId(null);
    setDraftFactura(datosIniciales);
    setSolicitaCorreoFactura(solicitarCorreo);
  }
  // Botón "+ Nueva factura" dentro del panel de un Proceso judicial: abre un
  // borrador con el Contrato (y Proceso) ya llenos desde ese proceso, para
  // no tener que volver a escribirlos.
  function newFacturaFromProceso(proceso){
    setActiveFacturaId(null);
    setDraftFactura({ Contrato: proceso.NumeroContrato || "", Proceso: proceso.Radicado || "" });
  }
  // Pedido explícito del usuario 2026-08-29 (mismo criterio que
  // duplicateTutela): abre un borrador nuevo con todos los datos ya
  // copiados de la factura elegida — salvo "Factura" (el número de factura
  // real, calculado como id+91 de SharePoint — ver [[project_facturacion_data_model]] —
  // no tiene sentido copiarlo, se recalcula solo con el id nuevo al
  // guardar). No toca SharePoint hasta "Guardar cambios".
  function duplicateFactura(id){
    const original = facturas.find(f => f.id===id);
    if(!original) return;
    // eslint-disable-next-line no-unused-vars
    const { id: _id, _graphId, Factura, ...resto } = original;
    setActiveFacturaId(null);
    setDraftFactura(resto);
  }
  // Botón "generar factura" de cada orden de compra: abre un borrador de
  // factura precargado con los mismos datos (cliente, contrato, proceso,
  // líneas de detalle) — solo el Día/Mes/Año cambia, al de hoy. Sigue sin
  // tocar SharePoint hasta que se le dé "Guardar cambios" (mismo criterio
  // que "Nueva factura").
  function createFacturaFromOrdenCompra(ordenCompraId){
    const oc = ordenesCompra.find(o => o.id === ordenCompraId);
    if(!oc) return;
    const hoy = new Date();
    const draft = {
      CodigoCliente: oc.CodigoCliente || "",
      Contrato: oc.Contrato || "",
      Proceso: oc.Proceso || "",
      EtapaContrato: oc.EtapaContrato || "",
      Observacion: oc.Observacion || "",
      Dia: String(hoy.getDate()),
      Mes: String(hoy.getMonth() + 1).padStart(2, '0'),
      Anio: String(hoy.getFullYear()),
    };
    [1,2,3,4,5,6].forEach(n => {
      draft[`Descripcion${n}`] = oc[`Descripcion${n}`] || "";
      draft[`Cantidad${n}`] = oc[`Cantidad${n}`] || "";
      draft[`ValorUnitario${n}`] = oc[`ValorUnitario${n}`] || "";
    });
    setActiveFacturaId(null);
    setDraftFactura(draft);
  }
  function closeFacturaDrawer(){ setActiveFacturaId(null); setDraftFactura(null); setSolicitaCorreoFactura(false); reabrirProcesoSiCorresponde(); }
  async function saveFactura(updates){
    if(!activeFactura) return;
    updates = Graph.aplicarReglaContrato(updates);   // contrato de Administración → Proceso «Administracion Proceso»

    if(draftFactura){
      const nuevo = {...updates};
      if(liveMode){
        setSaving(true);
        const list = listByKey('facturacion');
        try{
          const created = await Graph.crearItemConLookups(list.siteId || siteId, list, updates);
          nuevo.id = created.id; nuevo._graphId = created.id;
          const numero = String(Number(created.id) + 91);
          nuevo.Factura = numero;
          if(list.mapping.Factura){
            await Graph.graphFetch(`/sites/${siteId}/lists/${list.listId}/items/${created.id}/fields`, {
              method:"PATCH", body: JSON.stringify({ [list.mapping.Factura]: numero })
            });
          }
        }catch(err){ console.error(err); notify("No se pudo crear la factura en SharePoint: " + Graph.mensajeError(err), 'error'); setSaving(false); return; }
        setSaving(false);
      } else {
        const maxId = facturas.reduce((max,f) => Math.max(max, Number(f.id)||0), 0);
        nuevo.id = maxId + 1;
        nuevo.Factura = String(nuevo.id + 91);
      }
      setFacturas(prev => [...prev, nuevo]);
      encolarCopiaSoporte('factura', nuevo, { correo: solicitaCorreoFactura });
      setDraftFactura(null);
      setActiveFacturaId(null);
      if(solicitaCorreoFactura && !liveMode) setCorreoDocumento({ tipo: 'factura', documento: nuevo });
      setSolicitaCorreoFactura(false);
      reabrirProcesoSiCorresponde();
      notify("Creado con éxito en Lexara", 'success');
      return;
    }

    setFacturas(prev => prev.map(f => f.id===activeFacturaId ? {...f, ...updates} : f));
    if(liveMode){
      setSaving(true);
      const list = listByKey('facturacion');
      // Dentro del try: si resolver las columnas Lookup falla (red), "Guardando…"
      // no se queda pegado y el usuario ve el error.
      let graphBody = {};
      try{
        graphBody = await Graph.graphFieldsFromUpdates(list.siteId || siteId, list, updates);
        await Graph.graphFetch(`/sites/${siteId}/lists/${list.listId}/items/${activeFactura._graphId}/fields`, {
          method:"PATCH", body: JSON.stringify(graphBody)
        });
      }catch(err){ console.error(err); notify("No se pudo guardar en SharePoint: " + Graph.mensajeError(err), 'error'); setSaving(false); return; }
      setSaving(false);
    }
    encolarCopiaSoporte('factura', { ...activeFactura, ...updates });
    setActiveFacturaId(null);
    reabrirProcesoSiCorresponde();
    notify("Guardado con éxito en Lexara", 'success');
  }

  function openOrdenCompra(id){ setDraftOrdenCompra(null); setActiveOrdenCompraId(id); }
  // Botón de PDF de la tabla: NUNCA se ve el formulario — mismo criterio que
  // printFactura de arriba.
  function printOrdenCompra(id){ setDraftOrdenCompra(null); setActiveOrdenCompraId(id); setAutoPrintOrdenCompraId(id); }
  function clearAutoPrintOrdenCompra(){ setAutoPrintOrdenCompraId(null); closeOrdenCompraDrawer(); }
  // "+ Nueva orden de compra" solo abre un borrador local — no toca SharePoint
  // hasta que el usuario le da "Guardar cambios" (mismo criterio que Facturación).
  function newOrdenCompra(){ setActiveOrdenCompraId(null); setDraftOrdenCompra({}); }
  // Pedido explícito del usuario 2026-08-29 (mismo criterio que
  // duplicateTutela/duplicateFactura): abre un borrador nuevo con todos los
  // datos ya copiados de la orden de compra elegida. No toca SharePoint
  // hasta "Guardar cambios".
  function duplicateOrdenCompra(id){
    const original = ordenesCompra.find(o => o.id===id);
    if(!original) return;
    // eslint-disable-next-line no-unused-vars
    const { id: _id, _graphId, ...resto } = original;
    setActiveOrdenCompraId(null);
    setDraftOrdenCompra(resto);
  }
  // Botón "+ Nueva orden de compra" dentro del panel de un Proceso judicial —
  // mismo criterio que newFacturaFromProceso.
  function newOrdenCompraFromProceso(proceso){
    setActiveOrdenCompraId(null);
    setDraftOrdenCompra({ Contrato: proceso.NumeroContrato || "", Proceso: proceso.Radicado || "" });
  }
  // Genérico (2026-08-29): abre un borrador de Orden de compra con datos ya
  // armados desde afuera (ver "Órdenes Colmédica" en Administración,
  // src/components/OrdenesColmedicaTab.jsx) — mismo criterio de siempre:
  // no toca SharePoint hasta que se le dé "Guardar cambios" en el drawer.
  function abrirBorradorOrdenCompra(datosIniciales, { solicitarCorreo = false } = {}){
    setActiveOrdenCompraId(null);
    setDraftOrdenCompra(datosIniciales);
    setSolicitaCorreoOrden(solicitarCorreo);
  }
  function closeOrdenCompraDrawer(){ setActiveOrdenCompraId(null); setDraftOrdenCompra(null); setSolicitaCorreoOrden(false); reabrirProcesoSiCorresponde(); }
  async function saveOrdenCompra(updates){
    if(!activeOrdenCompra) return;
    updates = Graph.aplicarReglaContrato(updates);   // contrato de Administración → Proceso «Administracion Proceso»

    if(draftOrdenCompra){
      const nuevo = {...updates};
      if(liveMode){
        setSaving(true);
        const list = listByKey('ordenesCompra');
        try{
          const created = await Graph.crearItemConLookups(list.siteId || siteId, list, updates);
          nuevo.id = created.id; nuevo._graphId = created.id;
        }catch(err){ console.error(err); notify("No se pudo crear la orden de compra en SharePoint: " + Graph.mensajeError(err), 'error'); setSaving(false); return; }
        setSaving(false);
      } else {
        const maxId = ordenesCompra.reduce((max,o) => Math.max(max, Number(o.id)||0), 0);
        nuevo.id = maxId + 1;
      }
      setOrdenesCompra(prev => [...prev, nuevo]);
      encolarCopiaSoporte('ordenCompra', nuevo, { correo: solicitaCorreoOrden });
      setDraftOrdenCompra(null);
      setActiveOrdenCompraId(null);
      if(solicitaCorreoOrden && !liveMode) setCorreoDocumento({ tipo: 'ordenCompra', documento: nuevo });
      setSolicitaCorreoOrden(false);
      reabrirProcesoSiCorresponde();
      notify("Creado con éxito en Lexara", 'success');
      return;
    }

    setOrdenesCompra(prev => prev.map(o => o.id===activeOrdenCompraId ? {...o, ...updates} : o));
    if(liveMode){
      setSaving(true);
      const list = listByKey('ordenesCompra');
      // Dentro del try: si resolver las columnas Lookup falla (red), "Guardando…"
      // no se queda pegado y el usuario ve el error.
      let graphBody = {};
      try{
        graphBody = await Graph.graphFieldsFromUpdates(list.siteId || siteId, list, updates);
        await Graph.graphFetch(`/sites/${siteId}/lists/${list.listId}/items/${activeOrdenCompra._graphId}/fields`, {
          method:"PATCH", body: JSON.stringify(graphBody)
        });
      }catch(err){ console.error(err); notify("No se pudo guardar en SharePoint: " + Graph.mensajeError(err), 'error'); setSaving(false); return; }
      setSaving(false);
    }
    encolarCopiaSoporte('ordenCompra', { ...activeOrdenCompra, ...updates });
    setActiveOrdenCompraId(null);
    reabrirProcesoSiCorresponde();
    notify("Guardado con éxito en Lexara", 'success');
  }

  // «Generar órdenes de compra del mes» (Órdenes Colmédica, 2026-11-03): crea de una vez varias órdenes ya armadas (una por Cliente). Solo se llama tras la confirmación del usuario.
  // Devuelve [{ cliente, orden } | { cliente, error }] en el mismo orden; las que fallan no frenan a las demás.
  async function crearOrdenesCompraEnLote(items){
    const resultados = [];
    let maxId = ordenesCompra.reduce((max,o) => Math.max(max, Number(o.id)||0), 0);
    for(const { cliente, payload } of items){
      const nuevo = { ...payload };
      try{
        if(liveMode){
          const list = listByKey('ordenesCompra');
          const created = await Graph.crearItemConLookups(list.siteId || siteId, list, payload);
          nuevo.id = created.id; nuevo._graphId = created.id;
        }else{ maxId += 1; nuevo.id = maxId; }
        setOrdenesCompra(prev => [...prev, nuevo]);
        encolarCopiaSoporte('ordenCompra', nuevo);
        resultados.push({ cliente, orden: nuevo });
      }catch(err){ console.error(err); resultados.push({ cliente, error: Graph.mensajeError(err) }); }
    }
    return resultados;
  }

  // «Generador de facturas del mes» (Órdenes Colmédica, 2026-11-11): crea de una vez la factura de cada orden de compra del mes (mismos datos que «generar factura» de la orden). Solo tras la
  // confirmación del usuario. Devuelve [{ cliente, factura } | { cliente, error }]; las que fallan no frenan a las demás. Cada factura guarda su copia en PDF en la carpeta de soportes.
  async function crearFacturasDesdeOrdenes(items){
    const resultados = [];
    let maxId = facturas.reduce((max,f) => Math.max(max, Number(f.id)||0), 0);
    for(const { cliente, payload: original } of items){
      const payload = Graph.aplicarReglaContrato({ ...original });
      const nuevo = { ...payload };
      try{
        if(liveMode){
          const list = listByKey('facturacion');
          const created = await Graph.crearItemConLookups(list.siteId || siteId, list, payload);
          nuevo.id = created.id; nuevo._graphId = created.id;
          const numero = String(Number(created.id) + 91);
          nuevo.Factura = numero;
          if(list.mapping.Factura){
            await Graph.graphFetch(`/sites/${siteId}/lists/${list.listId}/items/${created.id}/fields`, { method:"PATCH", body: JSON.stringify({ [list.mapping.Factura]: numero }) });
          }
        }else{ maxId += 1; nuevo.id = maxId; nuevo.Factura = String(maxId + 91); }
        setFacturas(prev => [...prev, nuevo]);
        encolarCopiaSoporte('factura', nuevo);
        resultados.push({ cliente, factura: nuevo });
      }catch(err){ console.error(err); resultados.push({ cliente, error: Graph.mensajeError(err) }); }
    }
    return resultados;
  }

  function openColaborador(id){ setDraftColaborador(null); setActiveColaboradorId(id); }
  // "+ Nuevo colaborador" solo abre un borrador local — no toca SharePoint
  // hasta que el usuario le da "Guardar cambios" (mismo criterio que en
  // Facturación/Órdenes de compra).
  function newColaborador(){ setActiveColaboradorId(null); setDraftColaborador({}); }
  function closeColaboradorDrawer(){ setActiveColaboradorId(null); setDraftColaborador(null); }
  async function saveColaborador(updates){
    if(!activeColaborador) return;

    if(draftColaborador){
      const nuevo = {...updates};
      if(liveMode){
        setSaving(true);
        const list = listByKey('colaboradores');
        try{
          const created = await Graph.crearItemConLookups(list.siteId || siteId, list, updates);
          nuevo.id = created.id; nuevo._graphId = created.id;
        }catch(err){ console.error(err); notify("No se pudo crear el colaborador en SharePoint: " + Graph.mensajeError(err), 'error'); setSaving(false); return; }
        setSaving(false);
      } else {
        const maxId = colaboradores.reduce((max,c) => Math.max(max, Number(c.id)||0), 0);
        nuevo.id = maxId + 1;
      }
      setColaboradores(prev => [...prev, nuevo]);
      setDraftColaborador(null);
      setActiveColaboradorId(null);
      notify("Creado con éxito en Lexara", 'success');
      return;
    }

    setColaboradores(prev => prev.map(c => c.id===activeColaboradorId ? {...c, ...updates} : c));
    if(liveMode){
      setSaving(true);
      const list = listByKey('colaboradores');
      let fields = {};
      try{
        fields = await Graph.graphFieldsFromUpdates(list.siteId || siteId, list, updates);
        await Graph.graphFetch(`/sites/${siteId}/lists/${list.listId}/items/${activeColaborador._graphId}/fields`, {
          method:"PATCH", body: JSON.stringify(fields)
        });
      }catch(err){ console.error(err); notify("No se pudo guardar en SharePoint: " + Graph.mensajeError(err), 'error'); setSaving(false); return; }
      setSaving(false);
    }
    setActiveColaboradorId(null);
    notify("Guardado con éxito en Lexara", 'success');
  }
  async function performDeleteColaborador(id){
    const colaborador = colaboradores.find(c => c.id===id);
    if(!colaborador) return;
    if(liveMode){
      setSaving(true);
      const list = listByKey('colaboradores');
      try{
        await Graph.graphFetch(`/sites/${siteId}/lists/${list.listId}/items/${colaborador._graphId || colaborador.id}`, { method:"DELETE" });
      }catch(err){ console.error(err); notify("No se pudo eliminar en SharePoint: " + Graph.mensajeError(err), 'error'); setSaving(false); return; }
      setSaving(false);
    }
    setColaboradores(prev => prev.filter(c => c.id !== id));
    if(activeColaboradorId === id) setActiveColaboradorId(null);
  }
  function deleteColaborador(id){
    const colaborador = colaboradores.find(c => c.id===id);
    if(!colaborador) return;
    requestConfirm(`¿Eliminar al colaborador "${colaborador.Nombre}"? Esta acción no se puede deshacer.`, () => performDeleteColaborador(id));
  }

  function openFormaPago(id){ setDraftFormaPago(null); setActiveFormaPagoId(id); }
  function closeFormaPagoDrawer(){ setActiveFormaPagoId(null); setDraftFormaPago(null); reabrirProcesoSiCorresponde(); }
  // Desde el número de factura de un pago: cierra la forma de pago (sin volver al proceso todavía) y abre esa factura; al cerrar la factura se vuelve al proceso si venía de allí.
  function abrirFacturaDesdeFormaPago(id){ setActiveFormaPagoId(null); setDraftFormaPago(null); openFactura(id); }
  function abrirOrdenDesdeFormaPago(id){ setActiveFormaPagoId(null); setDraftFormaPago(null); openOrdenCompra(id); }
  // Botón "+ Nueva forma de pago" del panel de un Proceso judicial: abre un
  // borrador con el Contrato ya lleno — sigue sin tocar SharePoint hasta
  // "Guardar cambios" (mismo criterio que Facturas/Órdenes de compra).
  function newFormaPagoFromProceso(proceso){
    setActiveFormaPagoId(null);
    setDraftFormaPago({ Contrato: proceso.NumeroContrato || "" });
  }
  async function saveFormaPago(updates){
    if(!activeFormaPago) return;

    if(draftFormaPago){
      const nuevo = {...updates};
      if(liveMode){
        setSaving(true);
        const list = listByKey('formasPago');
        try{
          const created = await Graph.crearItemConLookups(list.siteId || siteId, list, updates);
          nuevo.id = created.id; nuevo._graphId = created.id;
        }catch(err){ console.error(err); notify("No se pudo crear la forma de pago en SharePoint: " + Graph.mensajeError(err), 'error'); setSaving(false); return; }
        setSaving(false);
      } else {
        const maxId = formasPago.reduce((max,f) => Math.max(max, Number(f.id)||0), 0);
        nuevo.id = maxId + 1;
      }
      setFormasPago(prev => [...prev, nuevo]);
      setDraftFormaPago(null);
      setActiveFormaPagoId(null);
      reabrirProcesoSiCorresponde();
      notify("Creado con éxito en Lexara", 'success');
      return;
    }

    setFormasPago(prev => prev.map(f => f.id===activeFormaPagoId ? {...f, ...updates} : f));
    if(liveMode){
      setSaving(true);
      const list = listByKey('formasPago');
      // Dentro del try: si resolver las columnas Lookup falla (red), "Guardando…"
      // no se queda pegado y el usuario ve el error.
      let graphBody = {};
      try{
        graphBody = await Graph.graphFieldsFromUpdates(list.siteId || siteId, list, updates);
        await Graph.graphFetch(`/sites/${siteId}/lists/${list.listId}/items/${activeFormaPago._graphId}/fields`, {
          method:"PATCH", body: JSON.stringify(graphBody)
        });
      }catch(err){ console.error(err); notify("No se pudo guardar en SharePoint: " + Graph.mensajeError(err), 'error'); setSaving(false); return; }
      setSaving(false);
    }
    setActiveFormaPagoId(null);
    reabrirProcesoSiCorresponde();
    notify("Guardado con éxito en Lexara", 'success');
  }
  async function performDeleteFormaPago(id){
    const formaPago = formasPago.find(f => f.id===id);
    if(!formaPago) return;
    if(liveMode){
      setSaving(true);
      const list = listByKey('formasPago');
      try{
        await Graph.graphFetch(`/sites/${siteId}/lists/${list.listId}/items/${formaPago._graphId || formaPago.id}`, { method:"DELETE" });
      }catch(err){ console.error(err); notify("No se pudo eliminar en SharePoint: " + Graph.mensajeError(err), 'error'); setSaving(false); return; }
      setSaving(false);
    }
    setFormasPago(prev => prev.filter(f => f.id !== id));
    if(activeFormaPagoId === id) setActiveFormaPagoId(null);
  }
  function deleteFormaPago(id){
    requestConfirm("¿Eliminar esta forma de pago? Esta acción no se puede deshacer.", () => performDeleteFormaPago(id));
  }

  function openDesistimiento(id){ setDraftDesistimiento(null); setActiveDesistimientoId(id); }
  function closeDesistimientoDrawer(){ setActiveDesistimientoId(null); setDraftDesistimiento(null); reabrirProcesoSiCorresponde(); }
  // Botón "+ Nuevo desistimiento" del panel de un Proceso judicial: abre un
  // borrador con el Proceso (ID real) y Numero corto ya llenos — se asocia
  // por ID, no por texto, a diferencia de Facturas/Órdenes/Formas de pago.
  function newDesistimientoFromProceso(proceso){
    setActiveDesistimientoId(null);
    setDraftDesistimiento({ Proceso: proceso.id, NumeroCorto: proceso.Radicado || "" });
  }
  async function saveDesistimiento(updates){
    if(!activeDesistimiento) return;

    if(draftDesistimiento){
      const nuevo = {...updates};
      if(liveMode){
        setSaving(true);
        const list = listByKey('desistimientos');
        try{
          const created = await Graph.crearItemConLookups(list.siteId || siteId, list, updates);
          nuevo.id = created.id; nuevo._graphId = created.id;
        }catch(err){ console.error(err); notify("No se pudo crear el desistimiento en SharePoint: " + Graph.mensajeError(err), 'error'); setSaving(false); return; }
        setSaving(false);
      } else {
        const maxId = desistimientos.reduce((max,d) => Math.max(max, Number(d.id)||0), 0);
        nuevo.id = maxId + 1;
      }
      setDesistimientos(prev => [...prev, nuevo]);
      setDraftDesistimiento(null);
      setActiveDesistimientoId(null);
      reabrirProcesoSiCorresponde();
      notify("Creado con éxito en Lexara", 'success');
      return;
    }

    setDesistimientos(prev => prev.map(d => d.id===activeDesistimientoId ? {...d, ...updates} : d));
    if(liveMode){
      setSaving(true);
      const list = listByKey('desistimientos');
      // Dentro del try: si resolver las columnas Lookup falla (red), "Guardando…"
      // no se queda pegado y el usuario ve el error.
      let graphBody = {};
      try{
        graphBody = await Graph.graphFieldsFromUpdates(list.siteId || siteId, list, updates);
        await Graph.graphFetch(`/sites/${siteId}/lists/${list.listId}/items/${activeDesistimiento._graphId}/fields`, {
          method:"PATCH", body: JSON.stringify(graphBody)
        });
      }catch(err){ console.error(err); notify("No se pudo guardar en SharePoint: " + Graph.mensajeError(err), 'error'); setSaving(false); return; }
      setSaving(false);
    }
    setActiveDesistimientoId(null);
    reabrirProcesoSiCorresponde();
    notify("Guardado con éxito en Lexara", 'success');
  }
  async function performDeleteDesistimiento(id){
    const desistimiento = desistimientos.find(d => d.id===id);
    if(!desistimiento) return;
    if(liveMode){
      setSaving(true);
      const list = listByKey('desistimientos');
      try{
        await Graph.graphFetch(`/sites/${siteId}/lists/${list.listId}/items/${desistimiento._graphId || desistimiento.id}`, { method:"DELETE" });
      }catch(err){ console.error(err); notify("No se pudo eliminar en SharePoint: " + Graph.mensajeError(err), 'error'); setSaving(false); return; }
      setSaving(false);
    }
    setDesistimientos(prev => prev.filter(d => d.id !== id));
    if(activeDesistimientoId === id) setActiveDesistimientoId(null);
  }
  function deleteDesistimiento(id){
    requestConfirm("¿Eliminar este desistimiento? Esta acción no se puede deshacer.", () => performDeleteDesistimiento(id));
  }

  function openTutela(id){ setDraftTutela(null); setActiveTutelaId(id); }
  // "+ Nueva tutela" solo abre un borrador local — no toca SharePoint hasta
  // que el usuario le da "Guardar cambios" (mismo criterio que el resto de módulos).
  // `camposIniciales` (2026-09-23, "API Claude" Tarea 1 — pedido explícito
  // del usuario: leer un correo de Tutelas@ y abrir "Nueva tutela" ya
  // prellenada con lo que Claude extrajo, para revisar y confirmar antes de
  // guardar) — mismo "nuevo borrador local" de siempre, solo que arranca con
  // esos campos en vez de vacío. Nunca toca SharePoint hasta que se guarde.
  function newTutela(camposIniciales){ setActiveTutelaId(null); setDraftTutela(camposIniciales || {}); }
  // Pedido explícito del usuario 2026-08-29: varios casos reales de Tutelas
  // comparten TODOS los datos (mismo Proceso/Tema/Juzgado/fechas) y solo
  // cambian de Cliente/Entidad — en vez de repetir el formulario completo a
  // mano, "Duplicar" abre un borrador nuevo (igual que "+ Nueva tutela")
  // pre-llenado con los mismos datos de la tutela elegida, listo para solo
  // cambiar el Cliente y guardar. No toca SharePoint hasta que se le dé
  // "Guardar cambios" — mismo criterio de siempre para un registro nuevo.
  function duplicateTutela(id){
    const original = tutelas.find(t => t.id===id);
    if(!original) return;
    // eslint-disable-next-line no-unused-vars
    const { id: _id, _graphId, ...resto } = original;
    setActiveTutelaId(null);
    setDraftTutela(resto);
  }
  function closeTutelaDrawer(){ setActiveTutelaId(null); setDraftTutela(null); }
  // "Entrenar IA" (2026-09-23, pedido explícito del usuario) — agrega una
  // corrección al campo "Corrección IA" de una tutela YA GUARDADA (no un
  // borrador), sin necesidad de abrir el formulario completo. La columna en
  // SharePoint tiene "Anexar cambios al texto existente" activado, así que
  // solo se manda el texto NUEVO (SharePoint arma el historial con fecha y
  // autor solo) — después de guardar, se vuelve a leer ese campo puntual
  // para traer el historial real ya actualizado (no se puede adivinar del
  // lado del portal cómo queda formateado). Estas correcciones alimentan a
  // "Leer correo (IA)" como ejemplos reales de referencia (ver
  // LeerCorreoTutelaModal.jsx).
  // Devuelve `{ ok: true }` o `{ ok: false, error: "motivo en español" }` en
  // vez de tragarse el error (2026-10-06, caso real: el usuario le daba a
  // "Agregar corrección" y no pasaba nada visible — los avisos salen abajo a
  // la derecha y el panel no mostraba el resultado). Así el panel de
  // "Enséñame" muestra ahí mismo si se guardó o por qué no, y solo borra lo
  // escrito cuando de verdad se guardó. `setSaving` se libera siempre.
  async function agregarCorreccionIA(tutelaId, texto){
    const tutela = tutelas.find(t => t.id === tutelaId);
    if(!tutela) return { ok: false, error: 'No encontré esa tutela en la lista cargada — ciérrala y vuelve a abrirla.' };
    if(!texto?.trim()) return { ok: false, error: 'Escribe la corrección primero.' };
    if(!liveMode){
      const anterior = tutela.CorreccionIA || '';
      const nuevo = anterior + `<p><strong>${account?.name || 'Usuario'}</strong> — ${new Date().toLocaleString('es-CO')}<br/>${texto}</p>`;
      setTutelas(prev => prev.map(t => t.id===tutelaId ? {...t, CorreccionIA: nuevo} : t));
      notify("Corrección agregada", 'success');
      return { ok: true };
    }
    setSaving(true);
    try{
      const list = listByKey('tutelas');
      const columnaReal = list?.mapping?.CorreccionIA;
      if(!columnaReal){
        const error = 'Falta mapear la columna "Corrección IA" de Tutelas en Configuración antes de poder guardar correcciones.';
        notify(error, 'error');
        return { ok: false, error };
      }
      if(!tutela._graphId){
        const error = 'Esta tutela todavía no tiene su registro de SharePoint cargado — recarga la lista (botón de actualizar) y vuelve a intentarlo.';
        notify(error, 'error');
        return { ok: false, error };
      }
      const graphBody = await Graph.graphFieldsFromUpdates(list.siteId || siteId, list, { CorreccionIA: texto });
      await Graph.graphFetch(`/sites/${list.siteId || siteId}/lists/${list.listId}/items/${tutela._graphId}/fields`, {
        method:"PATCH", body: JSON.stringify(graphBody)
      });
      // Releer el historial armado por SharePoint es solo para mostrarlo: si
      // ESTO falla, la corrección ya quedó guardada — no se reporta como error.
      try{
        const releido = await Graph.graphFetch(`/sites/${list.siteId || siteId}/lists/${list.listId}/items/${tutela._graphId}/fields?$select=${columnaReal}`);
        const valorFresco = Graph.coerceFieldValue(releido?.[columnaReal] ?? '');
        setTutelas(prev => prev.map(t => t.id===tutelaId ? {...t, CorreccionIA: valorFresco} : t));
      }catch(errLectura){
        console.error('La corrección se guardó, pero no se pudo releer el historial:', errLectura);
        setTutelas(prev => prev.map(t => t.id===tutelaId ? {...t, CorreccionIA: (t.CorreccionIA || '') + `<p>${String(texto).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;')}</p>`} : t));
      }
      notify("Corrección agregada", 'success');
      return { ok: true };
    }catch(err){
      console.error(err);
      const error = "No se pudo guardar la corrección: " + Graph.mensajeError(err);
      notify(error, 'error');
      return { ok: false, error };
    }finally{
      setSaving(false);
    }
  }
  // Lo que el abogado completa y guarda en el portal también se refleja en "Lectura LexIA.txt" (carpeta de
  // la tutela en OneDrive) para que Pregúntame y el Plan B vean los datos finales. En segundo plano y sin
  // avisos: si falla, solo queda en la consola (no debe estorbar el guardado de la tutela).
  function reflejarTutelaEnLecturaLexIA(tutela){
    if(!liveMode || !config?.TUTELAS_ONEDRIVE_CARPETA_URL) return;
    Graph.actualizarLecturaLexIAConTutela(config.TUTELAS_ONEDRIVE_CARPETA_URL, tutela)
      .catch(err => console.error('No se pudo actualizar la Lectura LexIA con lo guardado en el portal:', err));
  }
  async function saveTutela(updates){
    if(!activeTutela) return;

    if(draftTutela){
      const nuevo = {...updates};
      if(liveMode){
        setSaving(true);
        const list = listByKey('tutelas');
        try{
          const created = await Graph.crearItemConLookups(list.siteId || siteId, list, updates);
          nuevo.id = created.id; nuevo._graphId = created.id;
        }catch(err){ console.error(err); notify("No se pudo crear la tutela en SharePoint: " + Graph.mensajeError(err), 'error'); setSaving(false); return; }
        setSaving(false);
      } else {
        const maxId = tutelas.reduce((max,t) => Math.max(max, Number(t.id)||0), 0);
        nuevo.id = maxId + 1;
      }
      setTutelas(prev => [...prev, nuevo]);
      setDraftTutela(null);
      setActiveTutelaId(null);
      notify("Creado con éxito en Lexara", 'success');
      reflejarTutelaEnLecturaLexIA(nuevo);
      return;
    }

    setTutelas(prev => prev.map(t => t.id===activeTutelaId ? {...t, ...updates} : t));
    if(liveMode){
      setSaving(true);
      const list = listByKey('tutelas');
      // Dentro del try: si resolver las columnas Lookup falla (red), "Guardando…"
      // no se queda pegado y el usuario ve el error.
      let graphBody = {};
      try{
        graphBody = await Graph.graphFieldsFromUpdates(list.siteId || siteId, list, updates);
        await Graph.graphFetch(`/sites/${list.siteId || siteId}/lists/${list.listId}/items/${activeTutela._graphId}/fields`, {
          method:"PATCH", body: JSON.stringify(graphBody)
        });
      }catch(err){ console.error(err); notify("No se pudo guardar en SharePoint: " + Graph.mensajeError(err), 'error'); setSaving(false); return; }
      setSaving(false);
    }
    setActiveTutelaId(null);
    notify("Guardado con éxito en Lexara", 'success');
    reflejarTutelaEnLecturaLexIA({ ...activeTutela, ...updates });
  }
  // Tutelas → «Revisar enviadas» (2026-11-03): marca como contestadas (Contestada = SI + Fecha contestación) las tutelas cuyo correo de contestación ya salió de Tutelas@.
  // items: [{ id, fecha }]. Devuelve cuántas quedaron guardadas; las que fallan no frenan a las demás.
  // Si SharePoint responde 409 («eTag mismatch»: otra persona o un flujo tocó la misma fila justo antes, p. ej. dos personas con Tutelas abierto revisando a la vez) se reintenta la
  // escritura; las que no se logran no frenan a las demás y la revisión automática (`silencioso`) no muestra avisos: se reintentará en la próxima.
  async function marcarTutelasContestadas(items, silencioso){
    const fechas = new Map();
    let fallos = 0, ultimoError = null;
    const list = liveMode ? listByKey('tutelas') : null;
    for(const it of items || []){
      const t = tutelas.find(x => x.id === it.id);
      if(!t) continue;
      try{
        if(liveMode){
          const siteIdReal = list.siteId || siteId;
          const body = await Graph.graphFieldsFromUpdates(siteIdReal, list, { Contestada: 'SI', FechaContestacion: it.fecha });
          if(!Object.keys(body || {}).length) throw new Error('La lista Tutelas no tiene reconocidas las columnas «Contestada» / «Fecha contestación»; confírmalas en Configuración.');
          for(let intento = 1; ; intento++){
            try{ await Graph.graphFetch(`/sites/${siteIdReal}/lists/${list.listId}/items/${t._graphId || t.id}/fields`, { method:'PATCH', body: JSON.stringify(body) }); break; }
            catch(e){ if(intento >= 4 || !/^Graph (409|412|423|429|503)/.test(String(e?.message || ''))) throw e; await new Promise(r => setTimeout(r, 700 * intento)); }
          }
        }
        fechas.set(it.id, it.fecha);
      }catch(err){ console.error('No se pudo marcar la tutela como contestada', it.id, err); fallos++; ultimoError = err; }
    }
    if(fallos && !silencioso) notify?.('No se pudo guardar «Contestada» en ' + fallos + ' tutela(s) de SharePoint: ' + Graph.mensajeError(ultimoError), 'error');
    if(fechas.size) setTutelas(prev => prev.map(t => fechas.has(t.id) ? { ...t, Contestada: 'SI', FechaContestacion: fechas.get(t.id) } : t));
    return fechas.size;
  }
  // Corrección masiva puntual 2026-08-28, pedida explícitamente por el
  // usuario: 285 de 322 tutelas (las de agosto) quedaron con "Entidad"
  // vacía en SharePoint — consecuencia directa del bug de la columna Lookup
  // (ver graphFieldsFromUpdates) que hasta hoy impedía guardar cualquier
  // valor real ahí. El usuario confirmó por chat: "el campo entidad debe
  // quedar Grupo Colmedica si las puedes colocar tos por favor de una vez".
  // Resuelve el LookupId UNA sola vez (todas van al mismo valor) y lo
  // reutiliza en cada PATCH, en vez de repetir la búsqueda 285 veces.
  //
  // AJUSTE el mismo día (1): en datos reales, "Entidad" casi nunca estaba
  // TEXTUALMENTE vacía — tenía un valor que no coincide con ninguna Entidad
  // real de "Valores Entidad" (por eso el filtro `!t.Entidad` de la primera
  // versión no encontraba nada que corregir, aunque el Valor Abogado seguía
  // saliendo en 0).
  // AJUSTE (2): tras correr esa versión quedaron ~700 tutelas en "Colmedica"
  // (sin "GRUPO ") sin tocar, porque ese SÍ es un valor real distinto en la
  // lista de origen del Lookup (no calificaba como "inválido"). El usuario
  // confirmó explícitamente que quiere TODAS las tutelas en "GRUPO
  // COLMEDICA" sin excepción — el criterio ya no es "inválida", es
  // simplemente "no es exactamente GRUPO COLMEDICA".
  async function corregirEntidadFaltanteTutelas(){
    const ENTIDAD_UNIFICADA = "GRUPO COLMEDICA";
    const pendientes = tutelas.filter(t => t.Entidad !== ENTIDAD_UNIFICADA);
    if(!pendientes.length){ notify?.("Todas las tutelas ya tienen Entidad en GRUPO COLMEDICA.", 'info'); return { ok:0, fallidas:0 }; }
    setSaving(true);
    const list = listByKey('tutelas');
    const siteIdReal = list.siteId || siteId;
    let graphBody;
    try{
      graphBody = await Graph.graphFieldsFromUpdates(siteIdReal, list, { Entidad: "GRUPO COLMEDICA" });
    }catch(err){
      console.error(err); notify?.("No se pudo resolver la Entidad: " + Graph.mensajeError(err), 'error'); setSaving(false); return { ok:0, fallidas: pendientes.length };
    }
    let ok = 0, fallidas = 0;
    const idsOk = new Set();
    for(const t of pendientes){
      try{
        await Graph.graphFetch(`/sites/${siteIdReal}/lists/${list.listId}/items/${t._graphId || t.id}/fields`, {
          method:"PATCH", body: JSON.stringify(graphBody)
        });
        ok++; idsOk.add(t.id);
      }catch(err){ console.error('Entidad fix falló para tutela', t.id, err); fallidas++; }
      // Con ~700 registros esto puede tardar varios minutos — deja avance en
      // consola para poder confirmar que sigue corriendo (no se ve nada en
      // pantalla mientras tanto, el botón solo dice "Corrigiendo…").
      if((ok+fallidas) % 25 === 0) console.log(`[Lexara] Corrigiendo Entidad: ${ok+fallidas}/${pendientes.length}`);
    }
    setTutelas(prev => prev.map(t => idsOk.has(t.id) ? {...t, Entidad: "GRUPO COLMEDICA"} : t));
    setSaving(false);
    notify?.(`Entidad actualizada en ${ok} tutela(s)${fallidas ? ` — ${fallidas} fallaron (revisa la consola)` : ""}.`, fallidas ? 'error' : 'success');
    return { ok, fallidas };
  }
  async function performDeleteTutela(id){
    const tutela = tutelas.find(t => t.id===id);
    if(!tutela) return;
    if(liveMode){
      setSaving(true);
      const list = listByKey('tutelas');
      try{
        await Graph.graphFetch(`/sites/${list.siteId || siteId}/lists/${list.listId}/items/${tutela._graphId || tutela.id}`, { method:"DELETE" });
      }catch(err){ console.error(err); notify("No se pudo eliminar en SharePoint: " + Graph.mensajeError(err), 'error'); setSaving(false); return; }
      setSaving(false);
    }
    setTutelas(prev => prev.filter(t => t.id !== id));
    if(activeTutelaId === id) setActiveTutelaId(null);
  }
  function deleteTutela(id){
    requestConfirm("¿Eliminar esta tutela? Esta acción no se puede deshacer.", () => performDeleteTutela(id));
  }

  // Tema y Valores Entidad son listas de referencia sin panel propio — se
  // editan en línea desde los botones "Tema"/"Valor entidad" del formulario
  // de Tutela (ver TutelaDrawer.jsx), por eso solo tienen un crear/guardar
  // simple (sin draft/active), igual de directo que createCliente.
  async function createTema(fields){
    const nuevo = { id: 'tmp-' + Math.random().toString(36).slice(2), ...fields };
    if(liveMode){
      setSaving(true);
      const list = listByKey('temas');
      const { id, ...nuevoSinId } = nuevo;
      try{
        const created = await Graph.crearItemConLookups(list.siteId || siteId, list, nuevoSinId);
        nuevo.id = created.id; nuevo._graphId = created.id;
      }catch(err){ console.error(err); notify("No se pudo crear el tema en SharePoint: " + Graph.mensajeError(err), 'error'); setSaving(false); return null; }
      setSaving(false);
    }
    setTemas(prev => [...prev, nuevo]);
    notify("Creado con éxito en Lexara", 'success');
    return nuevo;
  }
  async function saveTema(id, updates){
    const tema = temas.find(t => t.id===id);
    if(!tema) return;
    setTemas(prev => prev.map(t => t.id===id ? {...t, ...updates} : t));
    if(liveMode){
      setSaving(true);
      const list = listByKey('temas');
      let fields = {};
      try{
        fields = await Graph.graphFieldsFromUpdates(list.siteId || siteId, list, updates);
        await Graph.graphFetch(`/sites/${list.siteId || siteId}/lists/${list.listId}/items/${tema._graphId || tema.id}/fields`, {
          method:"PATCH", body: JSON.stringify(fields)
        });
      }catch(err){ console.error(err); notify("No se pudo guardar el tema en SharePoint: " + Graph.mensajeError(err), 'error'); setSaving(false); return; }
      setSaving(false);
    }
    notify("Guardado con éxito en Lexara", 'success');
  }
  // "Agregar un tipo de término personalizado" (2026-09-22, pedido explícito
  // del usuario desde Vencimientos > Términos: "que este nuevo dato se llene
  // a la lista SharePoint Tipos de Acción... y luego quede actualizado en
  // las listas desplegables"). Mismo patrón simple que createTema/
  // createValorEntidad — "tiposAccion" es una lista de referencia sin panel
  // propio (ver nota grande en config.js), así que un tipo de término nuevo
  // es solo una fila más ahí: NombreIdTipoProceso (el Tipo de Acción del
  // proceso actual, para que el nuevo tipo aparezca en su misma cascada),
  // Descripcion (el nombre que escribe el usuario) y TipoAlerta="Termino".
  async function createTipoTermino({ tipoAccion, descripcion, dias }){
    const nuevo = { id: 'tmp-' + Math.random().toString(36).slice(2), NombreIdTipoProceso: tipoAccion, Descripcion: descripcion, TipoAlerta: 'Termino', Dias: dias };
    if(liveMode){
      setSaving(true);
      const list = listByKey('tiposAccion');
      const { id, ...nuevoSinId } = nuevo;
      try{
        const created = await Graph.crearItemConLookups(list.siteId || siteId, list, nuevoSinId);
        nuevo.id = created.id; nuevo._graphId = created.id;
      }catch(err){ console.error(err); notify("No se pudo crear el tipo de término en SharePoint: " + Graph.mensajeError(err), 'error'); setSaving(false); return null; }
      setSaving(false);
    }
    setTiposAccion(prev => [...prev, nuevo]);
    notify("Tipo de término creado con éxito en Lexara", 'success');
    return nuevo;
  }
  async function createValorEntidad(fields){
    const nuevo = { id: 'tmp-' + Math.random().toString(36).slice(2), ...fields };
    if(liveMode){
      setSaving(true);
      const list = listByKey('valoresEntidad');
      const { id, ...nuevoSinId } = nuevo;
      try{
        const created = await Graph.crearItemConLookups(list.siteId || siteId, list, nuevoSinId);
        nuevo.id = created.id; nuevo._graphId = created.id;
      }catch(err){ console.error(err); notify("No se pudo crear el valor de entidad en SharePoint: " + Graph.mensajeError(err), 'error'); setSaving(false); return null; }
      setSaving(false);
    }
    setValoresEntidad(prev => [...prev, nuevo]);
    notify("Creado con éxito en Lexara", 'success');
    return nuevo;
  }
  async function saveValorEntidad(id, updates){
    const valor = valoresEntidad.find(v => v.id===id);
    if(!valor) return;
    setValoresEntidad(prev => prev.map(v => v.id===id ? {...v, ...updates} : v));
    if(liveMode){
      setSaving(true);
      const list = listByKey('valoresEntidad');
      let fields = {};
      try{
        fields = await Graph.graphFieldsFromUpdates(list.siteId || siteId, list, updates);
        await Graph.graphFetch(`/sites/${list.siteId || siteId}/lists/${list.listId}/items/${valor._graphId || valor.id}/fields`, {
          method:"PATCH", body: JSON.stringify(fields)
        });
      }catch(err){ console.error(err); notify("No se pudo guardar el valor de entidad en SharePoint: " + Graph.mensajeError(err), 'error'); setSaving(false); return; }
      setSaving(false);
    }
    notify("Guardado con éxito en Lexara", 'success');
  }

  // Horas Extras (Administración) — mismo criterio "sin panel propio" que
  // Tema/Valores Entidad. `fields` ya viene con las 4 categorías calculadas
  // (ver clasificarHorasExtra en lib/horasExtras.js) — acá solo se crea el
  // registro, siempre con Aprobado:false al principio (lo aprueba
  // Administrador/jefe aparte, ver aprobarHoraExtra).
  async function createHoraExtra(fields){
    const nuevo = { id: 'tmp-' + Math.random().toString(36).slice(2), Aprobado: false, ...fields };
    if(liveMode){
      setSaving(true);
      const list = listByKey('horasExtras');
      const { id, ...nuevoSinId } = nuevo;
      try{
        const created = await Graph.crearItemConLookups(list.siteId || siteId, list, nuevoSinId);
        nuevo.id = created.id; nuevo._graphId = created.id;
      }catch(err){ console.error(err); notify("No se pudo crear la hora extra en SharePoint: " + Graph.mensajeError(err), 'error'); setSaving(false); return null; }
      setSaving(false);
    }
    setHorasExtras(prev => [...prev, nuevo]);
    notify("Creado con éxito en Lexara", 'success');
    return nuevo;
  }
  // Chulo de aprobación — separado de un "saveHoraExtra" genérico porque es
  // la ÚNICA edición que tiene esta lista (los demás campos no se editan
  // después de creados, si algo quedó mal se borra y se vuelve a registrar).
  async function aprobarHoraExtra(id, aprobado){
    const hora = horasExtras.find(h => h.id===id);
    if(!hora) return;
    setHorasExtras(prev => prev.map(h => h.id===id ? {...h, Aprobado: aprobado} : h));
    if(liveMode){
      setSaving(true);
      const list = listByKey('horasExtras');
      let fields = {};
      try{
        fields = await Graph.graphFieldsFromUpdates(list.siteId || siteId, list, { Aprobado: aprobado });
        await Graph.graphFetch(`/sites/${list.siteId || siteId}/lists/${list.listId}/items/${hora._graphId || hora.id}/fields`, {
          method:"PATCH", body: JSON.stringify(fields)
        });
      }catch(err){ console.error(err); notify("No se pudo guardar la aprobación en SharePoint: " + Graph.mensajeError(err), 'error'); setSaving(false); return; }
      setSaving(false);
    }
    notify("Guardado con éxito en Lexara", 'success');
  }
  // Editar una hora extra ya registrada (Informes, "botón de editar por si
  // algo quedó mal") — pedido explícito del usuario 2026-08-31, MISMO día que
  // se agregó el registro ahí. Bloqueado en el código (no solo ocultando el
  // botón en la UI) si ya está Aprobada — "después de aprobados no se pueden
  // modificar" — así ni una llamada directa a esta función podría saltarse la
  // regla.
  async function editarHoraExtra(id, updates){
    const hora = horasExtras.find(h => h.id===id);
    if(!hora) return;
    if(hora.Aprobado){ notify("Esta hora extra ya fue aprobada, no se puede modificar.", 'error'); return; }
    setHorasExtras(prev => prev.map(h => h.id===id ? {...h, ...updates} : h));
    if(liveMode){
      setSaving(true);
      const list = listByKey('horasExtras');
      let fields = {};
      try{
        fields = await Graph.graphFieldsFromUpdates(list.siteId || siteId, list, updates);
        await Graph.graphFetch(`/sites/${list.siteId || siteId}/lists/${list.listId}/items/${hora._graphId || hora.id}/fields`, {
          method:"PATCH", body: JSON.stringify(fields)
        });
      }catch(err){ console.error(err); notify("No se pudo guardar los cambios en SharePoint: " + Graph.mensajeError(err), 'error'); setSaving(false); return; }
      setSaving(false);
    }
    notify("Guardado con éxito en Lexara", 'success');
  }
  // Eliminar una hora extra (Informes, "botón eliminar de la misma forma
  // editar si ya está aprobado no se pueda eliminar") — pedido explícito del
  // usuario 2026-08-31, mismo bloqueo que editarHoraExtra (ya aprobada =
  // bloqueada, reforzado en el código, no solo ocultando el botón).
  async function performEliminarHoraExtra(id){
    const hora = horasExtras.find(h => h.id===id);
    if(!hora) return;
    if(hora.Aprobado){ notify("Esta hora extra ya fue aprobada, no se puede eliminar.", 'error'); return; }
    if(liveMode){
      setSaving(true);
      const list = listByKey('horasExtras');
      try{
        await Graph.graphFetch(`/sites/${list.siteId || siteId}/lists/${list.listId}/items/${hora._graphId || hora.id}`, { method:"DELETE" });
      }catch(err){ console.error(err); notify("No se pudo eliminar en SharePoint: " + Graph.mensajeError(err), 'error'); setSaving(false); return; }
      setSaving(false);
    }
    setHorasExtras(prev => prev.filter(h => h.id !== id));
  }
  function eliminarHoraExtra(id){
    const hora = horasExtras.find(h => h.id===id);
    if(hora?.Aprobado){ notify("Esta hora extra ya fue aprobada, no se puede eliminar.", 'error'); return; }
    requestConfirm("¿Eliminar esta hora extra? Esta acción no se puede deshacer.", () => performEliminarHoraExtra(id));
  }

  // Vacaciones — reemplaza el Excel real (2026-08-31). Una fila por período
  // tomado, mismo patrón simple "sin panel propio" que createTema. Ver
  // lib/vacaciones.js (los totales se calculan ahí, no acá).
  // Valor de «Aprobación» según el tipo REAL de la columna en SharePoint: Sí/No (como «Aprobado» de Horas Extras) → true/false; texto o elección → «Aprobada»/«Pendiente».
  function valorAprobacionVacaciones(aprobada){
    const list = listByKey('vacacionesPeriodos');
    const col = (list?.columns || []).find(c => c.name === list?.mapping?.Aprobacion);
    return (col && !col.boolean) ? (aprobada ? 'Aprobada' : 'Pendiente') : !!aprobada;
  }
  // Lo que se agrega directo en Administración (botón «Agregar período») queda aprobado: quien lo agrega es quien aprueba. Las solicitudes de Informes entran con
  // Aprobación pendiente (ver solicitarVacaciones). `createdDateTime` distingue las solicitudes nuevas del historial (ver estadoPeriodo en lib/vacaciones.js).
  async function crearPeriodoVacaciones(fields, { silencioso = false } = {}){
    const nuevo = { id: 'tmp-' + Math.random().toString(36).slice(2), createdDateTime: new Date().toISOString(), Aprobacion: valorAprobacionVacaciones(true), ...fields };
    if(liveMode){
      setSaving(true);
      const list = listByKey('vacacionesPeriodos');
      const { id, ...nuevoSinId } = nuevo;
      try{
        const created = await Graph.crearItemConLookups(list.siteId || siteId, list, nuevoSinId);
        nuevo.id = created.id; nuevo._graphId = created.id;
      }catch(err){ console.error(err); notify("No se pudo crear el período de vacaciones en SharePoint: " + Graph.mensajeError(err), 'error'); setSaving(false); return null; }
      setSaving(false);
    }
    setVacacionesPeriodos(prev => [...prev, nuevo]);
    if(!silencioso) notify("Creado con éxito en Lexara", 'success');
    return nuevo;
  }
  // Casilla «Aprobación» (Administración → Vacaciones), igual que aprobarHoraExtra.
  async function aprobarPeriodoVacaciones(id, aprobada){
    const periodo = vacacionesPeriodos.find(p => p.id===id);
    if(!periodo) return;
    const valor = valorAprobacionVacaciones(aprobada);
    setVacacionesPeriodos(prev => prev.map(p => p.id===id ? {...p, Aprobacion: valor} : p));
    if(liveMode){
      setSaving(true);
      const list = listByKey('vacacionesPeriodos');
      try{
        const fields = await Graph.graphFieldsFromUpdates(list.siteId || siteId, list, { Aprobacion: valor });
        if(!Object.keys(fields).length) throw new Error('La lista Vacaciones no tiene mapeada la columna «Aprobación» — confírmala en Configuración.');
        await Graph.graphFetch(`/sites/${list.siteId || siteId}/lists/${list.listId}/items/${periodo._graphId || periodo.id}/fields`, {
          method:"PATCH", body: JSON.stringify(fields)
        });
      }catch(err){
        console.error(err); notify("No se pudo guardar la aprobación en SharePoint: " + Graph.mensajeError(err), 'error'); setSaving(false);
        setVacacionesPeriodos(prev => prev.map(p => p.id===id ? {...p, Aprobacion: periodo.Aprobacion} : p));
        return;
      }
      setSaving(false);
    }
    notify(aprobada ? "Solicitud de vacaciones aprobada" : "Aprobación retirada", 'success');
  }
  // Correo de la solicitud: DESDE quien la crea (su sesión), Para Gerencia, con copia a Soporte. Si falla, la solicitud ya quedó guardada y se puede reenviar desde Informes.
  async function enviarCorreoSolicitudVacaciones(periodo, diasPendientesAntes){
    if(!liveMode){ notify("Modo demo: la solicitud quedó registrada, pero el correo a Gerencia solo se envía con la sesión real.", 'info'); return false; }
    try{
      const persona = colaboradores.find(c => (c.Nombre||"").trim() === (periodo.Colaborador||"").trim());
      const resumen = diasPendientesAntes !== undefined
        ? { diasPendientes: diasPendientesAntes }
        : agruparVacacionesPorColaborador(colaboradores, vacacionesPeriodos.filter(p => p.id !== periodo.id)).find(f => (f.nombre||"").trim() === (periodo.Colaborador||"").trim());
      const urlPortal = window.location.origin + (import.meta.env.BASE_URL || '/');
      const { asunto, html } = construirCorreoSolicitudVacaciones({ periodo, cargo: persona?.Cargo, resumen, urlPortal });
      await Graph.enviarCorreoDirecto({ to: [CORREO_GERENCIA], cc: [CORREO_SOPORTE], subject: asunto, htmlBody: html });
      notify("✓ Solicitud enviada por correo a Gerencia (" + CORREO_GERENCIA + ") con copia a Soporte, desde tu cuenta.", 'success');
      return true;
    }catch(err){
      console.error(err);
      notify("La solicitud quedó registrada, pero NO se pudo enviar el correo a Gerencia: " + Graph.mensajeError(err) + " Puedes reenviarlo desde la lista de solicitudes.", 'error');
      return false;
    }
  }
  // Solicitud desde Informes → «Solicitud de vacaciones»: guarda el período con Aprobación pendiente y envía el correo.
  async function solicitarVacaciones(datos){
    const filas = agruparVacacionesPorColaborador(colaboradores, vacacionesPeriodos);
    const antes = filas.find(f => (f.nombre||"").trim() === (datos.Colaborador||"").trim())?.diasPendientes;
    const creado = await crearPeriodoVacaciones({ ...datos, Aprobacion: valorAprobacionVacaciones(false) }, { silencioso: true });
    if(!creado) return null;
    await enviarCorreoSolicitudVacaciones(creado, antes);
    return creado;
  }
  // Editar un período ya guardado — pedido explícito del usuario 2026-09-01,
  // mismo patrón que editarHoraExtra (sin bloqueo de "aprobado": acá no
  // existe ese concepto, cualquier período se puede corregir).
  async function editarPeriodoVacaciones(id, updates){
    const periodo = vacacionesPeriodos.find(p => p.id===id);
    if(!periodo) return;
    setVacacionesPeriodos(prev => prev.map(p => p.id===id ? {...p, ...updates} : p));
    if(liveMode){
      setSaving(true);
      const list = listByKey('vacacionesPeriodos');
      let fields = {};
      try{
        fields = await Graph.graphFieldsFromUpdates(list.siteId || siteId, list, updates);
        await Graph.graphFetch(`/sites/${list.siteId || siteId}/lists/${list.listId}/items/${periodo._graphId || periodo.id}/fields`, {
          method:"PATCH", body: JSON.stringify(fields)
        });
      }catch(err){ console.error(err); notify("No se pudo guardar los cambios en SharePoint: " + Graph.mensajeError(err), 'error'); setSaving(false); return; }
      setSaving(false);
    }
    notify("Guardado con éxito en Lexara", 'success');
  }
  async function performEliminarPeriodoVacaciones(id){
    const periodo = vacacionesPeriodos.find(p => p.id===id);
    if(!periodo) return;
    if(liveMode){
      setSaving(true);
      const list = listByKey('vacacionesPeriodos');
      try{
        await Graph.graphFetch(`/sites/${list.siteId || siteId}/lists/${list.listId}/items/${periodo._graphId || periodo.id}`, { method:"DELETE" });
      }catch(err){ console.error(err); notify("No se pudo eliminar en SharePoint: " + Graph.mensajeError(err), 'error'); setSaving(false); return; }
      setSaving(false);
    }
    setVacacionesPeriodos(prev => prev.filter(p => p.id !== id));
  }
  function eliminarPeriodoVacaciones(id){
    requestConfirm("¿Eliminar este período de vacaciones? Esta acción no se puede deshacer.", () => performEliminarPeriodoVacaciones(id));
  }

  // Gastos (2026-09-01) — 4 listas, mismo patrón simple "sin panel propio"
  // que Vacaciones (create/editar/eliminar) de arriba. Las 4 son
  // estructuralmente idénticas (mismo tipo de lista, mismo tipo de campos),
  // así que se arma un solo helper genérico por operación en vez de repetir
  // 12 funciones casi iguales — expuesto igual como funciones con nombre
  // propio por lista, para que los componentes las usen igual que
  // crearPeriodoVacaciones/etc. Ver lib/gastos.js y [[project_gastos_modulo]].
  // `hooks` opcional (agregado 2026-09-13 para Audiencias/Términos): efectos
  // secundarios que corren DESPUÉS de que la operación ya se guardó bien (en
  // SharePoint si liveMode, y siempre en el estado local) — hoy se usa para
  // sincronizar el evento de calendario, ver crudAudiencias/crudTerminos más
  // abajo. Nunca bloquean ni revierten la operación principal si fallan (solo
  // se registran en consola) — sincronizar el calendario es un plus, no debe
  // impedir guardar el registro en sí.
  function crudGastos(listKey, itemsState, setItemsState, hooks={}){
    async function crear(fields, opciones){
      const nuevo = { id: 'tmp-' + Math.random().toString(36).slice(2), ...fields };
      if(liveMode){
        setSaving(true);
        const list = listByKey(listKey);
        const { id, ...nuevoSinId } = nuevo;
        try{
          const created = await Graph.crearItemConLookups(list.siteId || siteId, list, nuevoSinId);
          nuevo.id = created.id; nuevo._graphId = created.id;
        }catch(err){ console.error(err); notify(`No se pudo crear el registro en SharePoint: ` + Graph.mensajeError(err), 'error'); setSaving(false); return null; }
        setSaving(false);
      }
      setItemsState(prev => [...prev, nuevo]);
      if(!(opciones && opciones.silencioso)) notify("Creado con éxito en Lexara", 'success');
      // Bug real reportado por el usuario 2026-09-15: el evento de calendario
      // no se creaba y no había NINGÚN aviso — el error quedaba solo en la
      // consola del navegador. Ahora también avisa en el portal (advertencia,
      // no error — el registro en sí ya se guardó bien).
      if(hooks.afterCrear){ Promise.resolve(hooks.afterCrear(nuevo)).catch(err => { console.error(err); notify("Se guardó, pero no se pudo sincronizar el calendario: " + Graph.mensajeError(err), 'error'); }); }
      return nuevo;
    }
    async function editar(id, updates){
      const item = itemsState.find(i => i.id===id);
      if(!item) return;
      // Los campos de Hipervínculo (Soporte Factura/Pago) llegan acá como
      // {Url, Description} — esa es la forma que SharePoint necesita para
      // guardarlos, pero el resto de la app (IconButton, SoporteField) espera
      // el link ya aplanado a texto plano, igual que al cargar la lista por
      // primera vez (transformListItems -> coerceFieldValue). Sin este
      // aplanado, el estado local optimista se queda con el objeto crudo y
      // "(e || '').trim()" (IconButton) truena en el siguiente render — bug
      // real reportado por el usuario 2026-09-01 justo al asociar un soporte.
      const updatesAplanados = {};
      Object.keys(updates).forEach(k => { updatesAplanados[k] = Graph.coerceFieldValue(updates[k]); });
      setItemsState(prev => prev.map(i => i.id===id ? {...i, ...updatesAplanados} : i));
      if(liveMode){
        setSaving(true);
        const list = listByKey(listKey);
        const fields = await Graph.graphFieldsFromUpdates(list.siteId || siteId, list, updates);
        const urlDestino = `/sites/${list.siteId || siteId}/lists/${list.listId}/items/${item._graphId || item.id}/fields`;
        try{
          await Graph.graphFetch(urlDestino, { method:"PATCH", body: JSON.stringify(fields) });
        }catch(err){
          console.error(err); notify("No se pudo guardar los cambios en SharePoint: " + Graph.mensajeError(err), 'error'); setSaving(false); return;
        }
        setSaving(false);
      }
      notify("Guardado con éxito en Lexara", 'success');
      if(hooks.afterEditar){ Promise.resolve(hooks.afterEditar(id, {...item, ...updatesAplanados}, updates)).catch(err => { console.error(err); notify("Se guardó, pero no se pudo sincronizar el calendario: " + Graph.mensajeError(err), 'error'); }); }
    }
    async function performEliminar(id){
      const item = itemsState.find(i => i.id===id);
      if(!item) return;
      if(liveMode){
        setSaving(true);
        const list = listByKey(listKey);
        try{
          await Graph.graphFetch(`/sites/${list.siteId || siteId}/lists/${list.listId}/items/${item._graphId || item.id}`, { method:"DELETE" });
        }catch(err){ console.error(err); notify("No se pudo eliminar en SharePoint: " + Graph.mensajeError(err), 'error'); setSaving(false); return; }
        setSaving(false);
      }
      setItemsState(prev => prev.filter(i => i.id !== id));
      if(hooks.afterEliminar){ Promise.resolve(hooks.afterEliminar(id, item)).catch(err => { console.error(err); notify("Se eliminó, pero no se pudo quitar del calendario: " + Graph.mensajeError(err), 'error'); }); }
    }
    function eliminar(id){
      requestConfirm("¿Eliminar este registro? Esta acción no se puede deshacer.", () => performEliminar(id));
    }
    return { crear, editar, eliminar };
  }
  const crudProveedoresGastos = crudGastos('proveedoresGastos', proveedoresGastos, setProveedoresGastos);
  const crudCuentasCobroGastos = crudGastos('cuentasCobroGastos', cuentasCobroGastos, setCuentasCobroGastos);
  const crudPagosPorRealizar = crudGastos('pagosPorRealizar', pagosPorRealizar, setPagosPorRealizar);
  const crudGastosMD = crudGastos('gastos', gastos, setGastos);
  const crearProveedorGastos = crudProveedoresGastos.crear;
  const editarProveedorGastos = crudProveedoresGastos.editar;
  const eliminarProveedorGastos = crudProveedoresGastos.eliminar;
  const crearCuentaCobroGastos = crudCuentasCobroGastos.crear;
  const editarCuentaCobroGastos = crudCuentasCobroGastos.editar;
  const eliminarCuentaCobroGastos = crudCuentasCobroGastos.eliminar;
  const crearPagoPorRealizar = crudPagosPorRealizar.crear;
  const editarPagoPorRealizar = crudPagosPorRealizar.editar;
  const eliminarPagoPorRealizar = crudPagosPorRealizar.eliminar;
  const crearGasto = crudGastosMD.crear;
  const editarGasto = crudGastosMD.editar;
  const eliminarGasto = crudGastosMD.eliminar;

  // Liquidación Intereses (2026-09-09) — pedido explícito del usuario:
  // pestañas para agregar/modificar/eliminar las filas de las tablas
  // TasasInteres/IPC directo desde la app (antes solo se podían editar
  // entrando a SharePoint). Reusa crudGastos de arriba — es el mismo patrón
  // simple "sin panel propio" (crear/editar/eliminar con confirmación).
  const crudTasasInteresList = crudGastos('tasasInteres', tasasInteres, setTasasInteres);
  const crudIPC = crudGastos('ipc', ipcMensual, setIpcMensual);
  const crudSeguidoresRedes = crudGastos('seguidoresRedes', seguidoresRedes, setSeguidoresRedes);
  const crearSeguidoresRedes = crudSeguidoresRedes.crear;
  const editarSeguidoresRedes = crudSeguidoresRedes.editar;
  const crearTasaInteres = crudTasasInteresList.crear;
  const editarTasaInteres = crudTasasInteresList.editar;
  const eliminarTasaInteres = crudTasasInteresList.eliminar;
  const crearIPC = crudIPC.crear;
  const editarIPC = crudIPC.editar;
  const eliminarIPC = crudIPC.eliminar;

  // Audiencias Términos (Informes > Procesos Judiciales, 2026-09-12) — reusa
  // crudGastos de arriba, igual que Tasas de Interés/IPC. Además (2026-09-13,
  // pedido explícito del usuario: "que se modifica la fecha en la app se
  // modifique en el calendario") cada crear/editar/eliminar sincroniza el
  // evento correspondiente en el calendario de Outlook configurado en
  // config.CALENDARIO_AUDIENCIAS_TERMINOS — mientras esa configuración siga
  // en null (falta confirmar qué ES exactamente el calendario "MD ABOGADOS
  // SAS"), sincronizarEventoCalendario/eliminarEventoCalendario (graph.js) no
  // hacen nada, así que esto no rompe nada mientras tanto. Solo corre en modo
  // en vivo (en demo no hay ninguna cuenta de Microsoft real detrás).
  function asuntoEventoCalendario(tipo, item){
    // String(...) en la comparación (2026-09-15): en datos reales de
    // SharePoint, item.Proceso puede llegar como número mientras que p.id
    // siempre es texto (id de Graph) — con "===" a secas la búsqueda fallaba
    // en silencio y el radicado quedaba vacío. Mismo patrón ya usado en
    // audienciasForProceso/terminosForProceso (graph.js).
    const proceso = procesos.find(p => String(p.id) === String(item.Proceso));
    // Cliente, no Entidad (2026-09-15, corregido por el usuario justo
    // después del primer intento con Entidad — el formato pedido es
    // "Término — {Cliente} — {Número Corto} — {Descripción}").
    const cliente = proceso?.Cliente || "";
    const radicado = proceso?.Radicado || "";
    const etiqueta = tipo === 'audiencia' ? 'Audiencia' : 'Término';
    return [etiqueta, cliente, radicado, item.Descripcion].filter(Boolean).join(" — ");
  }
  // Pendientes (2026-09-17) — mismo criterio que audiencias/términos arriba,
  // pero el vínculo a un Proceso es OPCIONAL (puede ser una tarea suelta, no
  // todo pendiente tiene por qué estar ligado a un proceso judicial).
  function asuntoEventoPendiente(item){
    const proceso = item.ProcesoMD ? procesos.find(p => String(p.id) === String(item.ProcesoMD)) : null;
    const radicado = proceso?.Radicado || "";
    return ["Pendiente", item.PendientePara, item.Pendiente, radicado].filter(Boolean).join(" — ");
  }
  // BUG REAL encontrado y corregido 2026-09-15 (reportado por el usuario: "no
  // creó el evento"): `config` (el estado de la app, inicializado desde
  // INITIAL_CONFIG) nunca tuvo `CALENDARIO_AUDIENCIAS_TERMINOS` — es un
  // export APARTE de config.js (mismo patrón que DOCUMENTOS_CORPORATIVOS_RUTA,
  // que sí se pasa siempre por separado a quien lo necesita). Como
  // sincronizarEventoCalendario/eliminarEventoCalendario (graph.js) leen
  // `config.CALENDARIO_AUDIENCIAS_TERMINOS`, siempre venía `undefined` y la
  // sincronización se salía en silencio sin hacer nada — nunca se llegó ni
  // siquiera a intentar. Se arma un config "completo" acá mismo, una sola vez,
  // para los 6 llamados de abajo.
  const configConCalendario = { ...config, CALENDARIO_AUDIENCIAS_TERMINOS };
  const crudAudiencias = crudGastos('audiencias', audiencias, setAudiencias, {
    afterCrear: (item) => !liveMode ? null : Graph.sincronizarEventoCalendario(configConCalendario, { tipo:'audiencia', id:item.id, asunto: asuntoEventoCalendario('audiencia', item), fechaISO: item.FechaAudiencia, horaHHMM: item.HoraAudiencia }),
    afterEditar: (id, item) => !liveMode ? null : Graph.sincronizarEventoCalendario(configConCalendario, { tipo:'audiencia', id, asunto: asuntoEventoCalendario('audiencia', item), fechaISO: item.FechaAudiencia, horaHHMM: item.HoraAudiencia }),
    afterEliminar: (id) => !liveMode ? null : Graph.eliminarEventoCalendario(configConCalendario, { tipo:'audiencia', id }),
  });
  const crudTerminos = crudGastos('terminos', terminos, setTerminos, {
    afterCrear: (item) => !liveMode ? null : Graph.sincronizarEventoCalendario(configConCalendario, { tipo:'termino', id:item.id, asunto: asuntoEventoCalendario('termino', item), fechaISO: item.VencimientoTermino }),
    afterEditar: (id, item) => !liveMode ? null : Graph.sincronizarEventoCalendario(configConCalendario, { tipo:'termino', id, asunto: asuntoEventoCalendario('termino', item), fechaISO: item.VencimientoTermino }),
    afterEliminar: (id) => !liveMode ? null : Graph.eliminarEventoCalendario(configConCalendario, { tipo:'termino', id }),
  });
  const crearAudiencia = crudAudiencias.crear;
  const editarAudiencia = crudAudiencias.editar;
  const eliminarAudiencia = crudAudiencias.eliminar;
  const crearTermino = crudTerminos.crear;
  const editarTermino = crudTerminos.editar;
  const eliminarTermino = crudTerminos.eliminar;
  const crudPendientes = crudGastos('pendientes', pendientes, setPendientes, {
    afterCrear: (item) => !liveMode ? null : Graph.sincronizarEventoCalendario(configConCalendario, { tipo:'pendiente', id:item.id, asunto: asuntoEventoPendiente(item), fechaISO: item.FechaPendiente }),
    afterEditar: (id, item) => !liveMode ? null : Graph.sincronizarEventoCalendario(configConCalendario, { tipo:'pendiente', id, asunto: asuntoEventoPendiente(item), fechaISO: item.FechaPendiente }),
    afterEliminar: (id) => !liveMode ? null : Graph.eliminarEventoCalendario(configConCalendario, { tipo:'pendiente', id }),
  });
  const crearPendiente = crudPendientes.crear;
  // «Pagos por realizar» (2026-11-20, pedido del usuario): al enviar el correo de Soporte a Gerencia se crea un Pendiente real (lista Pendientes) para la gerente — Mónica Paola Quintero —,
  // asignado por quien lo envía; aparece en su campana con el botón «Hecho» y, al marcarlo, a quien lo envió le queda el aviso. No duplica si ese día ya tiene uno vigente.
  async function asignarPagosAGerencia(diaISO){
    const n = t => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
    const gerente = (colaboradores || []).find(c => /monica/.test(n(c.Nombre)) && /quintero/.test(n(c.Nombre)));
    const para = gerente?.Nombre || 'Mónica Paola Quintero Jiménez';
    const de = colaboradorActual?.Nombre || 'Soporte';
    const [a, m, d] = String(diaISO || '').slice(0, 10).split('-');
    const texto = 'Hacer los pagos del ' + d + '/' + m + '/' + a + ' (correo «Pagos por realizar» de Soporte)';
    if((pendientes || []).some(p => p.Estado !== 'Terminado' && p.Pendiente === texto)) return null;
    return crearPendiente({ Pendiente: texto, PendienteDe: de, PendientePara: para, FechaPendiente: String(diaISO).slice(0, 10), Estado: 'Vigente', Observacion: 'Creado al enviar el correo «Pagos por realizar» a Gerencia.' });
  }
  // Pendientes mensuales de Daniel (2026-12-01): desde 10 días antes de su vencimiento (el último día del mes; en diciembre, antes de la vacancia) se crean los informes de procesos judiciales de SOS, Grupo Colmédica, Colpatria y Famisanar (ver pendientesMensualesDaniel.js).
  // Un candado en SharePoint (ADMINISTRACION/Vencimientos/pendientes-mensuales.json) evita que dos personas que abren el portal al tiempo los creen repetidos. Una vez por sesión y solo con sesión real y permiso de escritura.
  const intentoPendientesMensuales = useRef(false);
  async function generarPendientesMensuales(){
    if(!liveMode || !canWrite || !config || intentoPendientesMensuales.current) return;
    if(!(pendientes || []).length || !(colaboradores || []).length) return;   // todavía cargando: sin la lista no se sabe si ya existen
    const d = new Date();
    const hoy = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
    const faltantes = pendientesMensualesFaltantes({ hoy, pendientes, colaboradores });
    intentoPendientesMensuales.current = true;
    if(!faltantes.length) return;
    const mes = hoy.slice(0, 7);
    try{
      const claim = (await Graph.leerArchivoVenc(config, 'pendientes-mensuales.json').catch(() => null)) || {};
      const c = claim[mes];
      if(c && (c.estado === 'listo' || (c.estado === 'creando' && Date.now() - new Date(c.fecha).getTime() < 10 * 60000))) return;   // ya se crearon (o los está creando otra persona)
      const por = colaboradorActual?.Nombre || '';
      await Graph.guardarArchivoVenc(config, 'pendientes-mensuales.json', { ...claim, [mes]: { estado: 'creando', por, fecha: new Date().toISOString() } });
      let creados = 0;
      for(const f of faltantes){
        const r = await crearPendiente({ Pendiente: f.texto, PendienteDe: f.de, PendientePara: f.para, FechaPendiente: f.fecha, Estado: 'Vigente', Observacion: 'Pendiente mensual: se crea solo, 10 días antes de su vencimiento.' }, { silencioso: true });
        if(r) creados++;
      }
      await Graph.guardarArchivoVenc(config, 'pendientes-mensuales.json', { ...claim, [mes]: { estado: creados === faltantes.length ? 'listo' : 'parcial', por, fecha: new Date().toISOString(), creados } });
      if(creados) notify(creados + (creados === 1 ? ' pendiente mensual creado' : ' pendientes mensuales creados') + ' para ' + faltantes[0].para + ' (informes de procesos judiciales de SOS, Colmédica, Colpatria y Famisanar).', 'info');
    }catch(err){ console.error('Pendientes mensuales de Daniel:', err); }
  }
  const editarPendiente = crudPendientes.editar;
  const eliminarPendiente = crudPendientes.eliminar;

  // "Programar un evento diferente a las audiencias y términos" desde el
  // mini calendario de la cabecera (2026-09-15, pedido explícito del
  // usuario: "le doy clic al día y programo mi nuevo evento / lo mismo
  // nombre del evento fecha hora"). Va directo al mismo calendario
  // compartido de Outlook (sin pasar por ninguna lista de SharePoint — no
  // existe ninguna para esto), así que es de una sola vía: queda en Outlook,
  // pero el mini calendario no lo vuelve a mostrar como punto (no hay de
  // dónde volver a leerlo sin abrir otra vez Microsoft Graph). tipo:'personalizado'
  // con un id nuevo cada vez (Date.now()) para que nunca choque con el de un
  // evento ya existente.
  async function crearEventoCalendarioPersonalizado({ nombre, fechaISO, horaHHMM, horaFinHHMM }){
    if(!liveMode) throw new Error("Programar un evento nuevo solo funciona conectado a SharePoint (modo en vivo), no en modo demo.");
    return Graph.sincronizarEventoCalendario({ ...config, CALENDARIO_AUDIENCIAS_TERMINOS }, { tipo:'personalizado', id: Date.now(), asunto: nombre, fechaISO, horaHHMM, horaFinHHMM });
  }
  // "Otros" en el mini calendario (2026-09-22, pedido explícito del usuario:
  // "en la descripción del día colocar el evento otros también colocar el
  // color en cabecera") — antes los eventos de "+ Otro evento" nunca se
  // volvían a leer (ver nota grande de crearEventoCalendarioPersonalizado
  // arriba). El mini calendario llama esto cada vez que se abre o se cambia
  // de mes; en demo (o sin calendario configurado) devuelve vacío sin tronar.
  async function listarOtrosEventosDelMes(anio, mes){
    if(!liveMode) return [];
    try{ return await Graph.listarEventosPersonalizadosDelMes({ ...config, CALENDARIO_AUDIENCIAS_TERMINOS }, anio, mes); }
    catch(err){ console.error(err); return []; }
  }

  return {
    config, saveConfig, clearConfig,
    lists, listByKey, updateListMapping,
    liveMode, account, appActive, view, setView, role, canWrite, modulosPermitidos, colaboradorActual,
    testStatus, testConnection, applyAllMappings, downloadAllMappings,
    refreshData, refreshing, refreshEquipoYVacaciones, refreshFacturasYOrdenes, refreshingFacturas,
    signIn, enterDemo, goSetup, signOut,
    saving, signingIn,
    toast, closeToast, confirmState, acceptConfirm, cancelConfirm, notify, requestConfirm,
    procesos, clientes, facturas, ordenesCompra, colaboradores, formasPago, desistimientos, tiposAccion,
    tutelas, temas, valoresEntidad, horasExtras, vacacionesPeriodos,
    proveedoresGastos, cuentasCobroGastos, pagosPorRealizar, gastos,
    tasasInteres, ipcMensual, seguidoresRedes, crearSeguidoresRedes, editarSeguidoresRedes,
    audiencias, terminos, pendientes,
    crearAudiencia, editarAudiencia, eliminarAudiencia,
    crearTermino, editarTermino, eliminarTermino,
    crearPendiente, editarPendiente, eliminarPendiente, asignarPagosAGerencia, generarPendientesMensuales,
    crearEventoCalendarioPersonalizado, listarOtrosEventosDelMes,
    currentFilter, setFilter: setCurrentFilter, searchQuery, setSearchQuery: setSearchQuery,
    onSearch: setSearchQuery,
    solicitarVigilanciaRDL: pedirVigilanciaRDLDesdeFicha, opcionesCreacion, confirmarCreacionProceso, cancelarCreacionProceso, estadoVigilanciaRDL, propuestaDelDraft, anotarHistoricoProceso, activeProceso, openProceso, newProceso, closeDrawer, saveProceso, procesoViewOnly, rememberReturnToProceso, vincularLinksProcesosMasivo, actualizarLinksProcesosTodos, guardarEstadoRapidoProceso, cambiarEstadoVTProceso,
    activeCliente, openCliente, closeClienteDrawer, saveCliente, deleteCliente, createCliente, updateCliente, newCliente,
    correoDocumento, cerrarCorreoDocumento: () => setCorreoDocumento(null),
    activeFactura, openFactura, newFactura, duplicateFactura, abrirBorradorFactura, closeFacturaDrawer, saveFactura,
    crearCorreoSolicitudDocumento, generandoCorreoDoc,
    printFactura, autoPrintFacturaId, clearAutoPrint, copiaSoporteActual: colaCopiasSoporte[0] || null, terminarCopiaSoporte, createFacturaFromOrdenCompra, newFacturaFromProceso,
    abrirFacturaDesdeFormaPago, abrirOrdenDesdeFormaPago, activeOrdenCompra, openOrdenCompra, newOrdenCompra, duplicateOrdenCompra, newOrdenCompraFromProceso, abrirBorradorOrdenCompra, crearOrdenesCompraEnLote, crearFacturasDesdeOrdenes, closeOrdenCompraDrawer, saveOrdenCompra,
    printOrdenCompra, autoPrintOrdenCompraId, clearAutoPrintOrdenCompra,
    activeColaborador, openColaborador, newColaborador, closeColaboradorDrawer, saveColaborador, deleteColaborador,
    activeFormaPago, openFormaPago, newFormaPagoFromProceso, closeFormaPagoDrawer, saveFormaPago, deleteFormaPago,
    activeDesistimiento, openDesistimiento, newDesistimientoFromProceso, closeDesistimientoDrawer, saveDesistimiento, deleteDesistimiento,
    activeTutela, openTutela, newTutela, duplicateTutela, closeTutelaDrawer, saveTutela, deleteTutela, marcarTutelasContestadas, corregirEntidadFaltanteTutelas, agregarCorreccionIA,
    createTema, saveTema, createTipoTermino, createValorEntidad, saveValorEntidad,
    createHoraExtra, aprobarHoraExtra, editarHoraExtra, eliminarHoraExtra,
    crearPeriodoVacaciones, editarPeriodoVacaciones, eliminarPeriodoVacaciones, aprobarPeriodoVacaciones, solicitarVacaciones, enviarCorreoSolicitudVacaciones,
    crearProveedorGastos, editarProveedorGastos, eliminarProveedorGastos,
    crearCuentaCobroGastos, editarCuentaCobroGastos, eliminarCuentaCobroGastos,
    crearPagoPorRealizar, editarPagoPorRealizar, eliminarPagoPorRealizar,
    crearGasto, editarGasto, eliminarGasto,
    crearTasaInteres, editarTasaInteres, eliminarTasaInteres,
    crearIPC, editarIPC, eliminarIPC,
  };
}

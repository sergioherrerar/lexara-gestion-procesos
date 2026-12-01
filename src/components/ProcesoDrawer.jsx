import { facturaDeOrden } from '../lib/cruceFacturasOrdenes';
import { useState, useEffect, useRef } from 'react';
import NavegadorProcesos from './NavegadorProcesos';
import {
  stripHtml, estadoComoTexto, estadoBadgeClass, findClienteByNombre,
  facturasForProceso, ordenesCompraForProceso, formasPagoForProceso, desistimientosForProceso, audienciasForProceso, terminosForProceso, facturaNumero, ordenCompraNumero,
  computeFacturaTotals, computeOrdenCompraTotals, estadoFacturaBadgeClass,
  facturaForOrdenCompra, fmtMonto, fmtDate, fechaFromPartes, parseMonto,
  tiposAccionDistinct, tiposProcesoParaAccion, despachosParaAccion, abrirFacturaSiigo,
  generarLinksCarpetaProceso, generarLinkContratoProceso,
  rutaEntidadDeProceso, resolverDriveIdPrincipal, listarContenidoRuta, listarHijos,
  crearLinkCompartidoSoporte, crearLinkEdicionOrganizacion, mensajeError, abogadosDisponibles,
  htmlHistoricoNuevasLineas, normalize, numeroCortoDeRadicadoLargo,
} from '../lib/graph';
import IconButton, { IconTextButton } from './IconButton';
import { FieldCard, RichTextEditor } from './FormFields';
import { useEscapeToClose } from '../hooks/useEscapeToClose';
import { ICON_SVG, RUTAS_CARPETAS_ENTIDAD } from '../config';
import { DEPARTAMENTOS_COLOMBIA, municipiosDe } from '../lib/colombiaGeo';
import { AudienciasTerminosDelProceso } from './AudienciasTerminosTab';
import RamaJudicialTab from './RamaJudicialTab';
import { abrirEnRamaJudicial, numerosDelProceso } from '../lib/ramaJudicial';
import { urlsSamai, abrirEnSamai } from '../lib/samai';
import { ordenarHistorico, estadoDesdeHistorico } from '../lib/historicoOrden';

const TABS = [
  {key:'datos', label:'Datos generales'},
  {key:'trazabilidad', label:'Trazabilidad'},
  {key:'facturas', label:'Facturas'},
  {key:'ordenes', label:'Órdenes de compra'},
  {key:'formaspago', label:'Formas de pago'},
  {key:'desistimientos', label:'Desistimientos'},
  // Agregada 2026-09-13, pedido explícito del usuario: "dentro de procesos
  // judiciales en cada proceso debe quedar las audiencias y los términos,
  // por eso las relaciones" — misma relación por ID que Desistimientos.
  {key:'audienciasTerminos', label:'Audiencias/Términos'},
  // Agregada 2026-11-13, pedido del usuario: leer las actuaciones del proceso en la Rama Judicial y pasarlas al Histórico por renglones.
  {key:'rama', label:'Rama Judicial'},
];

function fechaOrdenable(row){
  return fechaFromPartes(row.Dia, row.Mes, row.Anio) || row.Fecha || "";
}

// Lista compacta de facturas/órdenes de compra relacionadas con el proceso
// abierto — reutilizada por las pestañas "Facturas" y "Órdenes de compra".
function RelatedList({ emptyMsg, rows, columns, onOpen, onPrint, onBuscarSiigo, buscandoSiigoId }){
  if(!rows.length){
    return (
      <div className="empty-state empty-state-compact">
        <div className="mark" dangerouslySetInnerHTML={{__html: ICON_SVG}} />
        {emptyMsg}
      </div>
    );
  }
  return (
    <div className="table-wrap">
      <table>
        <thead>
          <tr>{columns.map(c => <th key={c.key}>{c.label}</th>)}<th>Acciones</th></tr>
        </thead>
        <tbody>
          {rows.map(row => (
            <tr
              key={row.id}
              onClick={() => onOpen(row.id)}
              role="button" tabIndex={0}
              onKeyDown={e => { if(e.target === e.currentTarget && (e.key==='Enter' || e.key===' ')){ e.preventDefault(); onOpen(row.id); } }}
            >
              {columns.map(c => <td key={c.key}>{c.render(row)}</td>)}
              <td style={{whiteSpace:'nowrap'}}>
                <div className="row-actions">
                  <IconButton icon="edit" variant="edit" label="Ver / editar" onClick={e => { e.stopPropagation(); onOpen(row.id); }} />
                  {onPrint && <IconButton icon="pdf" variant="pdf" label="Guardar en PDF" onClick={e => { e.stopPropagation(); onPrint(row.id); }} />}
                  {onBuscarSiigo && <IconButton icon="open" variant="open" label="Buscar y abrir factura electrónica (Siigo)" spinning={buscandoSiigoId===row.id} onClick={e => { e.stopPropagation(); onBuscarSiigo(row); }} />}
                </div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

// Fechas del proceso, agrupadas todas juntas en su propia pestaña
// "Trazabilidad fechas" — ya no se mezclan con el resto de campos.
// "Fecha último estado" es la excepción: NO va acá — pedido explícito del
// usuario 2026-09-01, va junto al campo "Estado" (ver FIELD_SECTIONS más
// abajo) para que quien actualice el texto de Estado actualice esa fecha en
// el mismo momento, sin tener que cambiar de pestaña — de esa fecha depende
// el color del semáforo (ver estadoBadgeClass en graph.js).
const DATE_FIELDS = ["FechaAdmision","FechaContestacion","FechaInstancia"];

// Pestaña "Datos generales" — organizada igual que el formulario Access
// original (agrupado por Identificación / Partes / Representación / Despacho /
// Estado / Valores / Enlaces), con los campos que aún no tenían un lugar en
// la app (se mapean desde Configuración cuando el usuario confirme la
// columna real de SharePoint; mientras tanto quedan en blanco).
const FIELD_SECTIONS = [
  {title:"Identificación del proceso", fields:[
    // Numero5Digitos, RadicadoActual, NaturalezaProceso y Subclasificacion
    // no se muestran acá — cada uno es la MISMA columna real de SharePoint
    // que otro campo ya visible (Radicado/NoCompleto/TipoAccion/TipoProceso,
    // ver mapping en config.js) — mostrarlos aparte repetía el mismo valor
    // dos veces. Siguen existiendo como campos para los informes que ya los
    // usan (informeSOS.js).
    // «Número corto» (columna real numero_corto, campo Radicado) ya se muestra al editar y se llena solo desde el No. completo (2026-10-15, pedido del usuario).
    ["NoCompleto","text"],["Radicado","text"],["NumeroContrato","text"],["HistoricoNumerosCompletos","textarea"],
  ]},
  {title:"Partes", fields:[
    // DemandanteIdentificacion no se muestra acá — es la misma columna real
    // que Cliente (ver mapping en config.js); sigue existiendo para el
    // informe SOS.
    // Primero Entidad y luego Cliente, en la misma fila (pedido del usuario 2026-10-15; el Cliente depende de la Entidad).
    ["Entidad","text"],["Cliente","text"],["Demandante","text"],["Demandado","text"],["ParteActuamos","select"],
  ]},
  {title:"Representación", fields:[
    ["Apoderado","select"],["CCApoderada","text"],["AbogadoEncargado","select"],
  ]},
  {title:"Estado del proceso", fields:[
    // Tipo de Acción / Tipo de Proceso / Despacho van seguidos, en ese
    // orden — son los 3 selects dependientes guiados por la lista
    // "tipos de Accion" (ver tiposAccionDistinct/tiposProcesoParaAccion/
    // despachosParaAccion en graph.js).
    ["TipoAccion","text"],["TipoProceso","text"],["EtapaProcesal","text"],
    ["Despacho","text"],["NumeroDespacho","text"],
    // "Fecha último estado" va justo al lado de "Estado" (pedido explícito
    // del usuario 2026-09-01) — así queda a la vista en el mismo momento en
    // que se actualiza el texto, y el semáforo de color de la lista (que
    // depende de esta fecha) no se desactualiza. Antes vivía en la pestaña
    // aparte "Trazabilidad fechas", lejos de "Estado".
    ["Estado","richtext"],["FechaUltimoEstado","date"],["EstadoVT","select"],
  ]},
  {title:"Detalles del despacho", fields:[
    ["LinkDespacho","link"],["CorreoDespacho","text"],["Instancia","select"],["Departamento","text"],["Municipio","text"],
  ]},
  {title:"Valores", fields:[
    // "Valor cartera actual" no se muestra acá — en SharePoint es la misma
    // columna real que "Valor actual demanda" (ver ValorCarteraActual en
    // config.js, mapeo confirmado), mostrar los dos duplicaba el mismo
    // valor dos veces. Sigue existiendo como campo para el informe SOS
    // (informeSOS.js), solo se quitó de este formulario.
    ["ValorRadicacion","money"],["ValorReforma","money"],["ValorActualDemanda","money"],
    ["MedidaCautelar","select"],["MontoMedidaCautelar","money"],
  ]},
  {title:"Enlaces y observaciones", fields:[
    // EnlaceProceso no se muestra acá — es la misma columna real que
    // LinkCliente (ver mapping en config.js); sigue existiendo para los
    // informes SOS/Lexara.
    ["LinkContrato","link"],["LinkCliente","link"],["LinkCarpeta","link"],["Observaciones","richtext"],
  ]},
];
// "Historico" es la bitácora narrativa del proceso (distinta de "Histórico
// números completos", que solo guarda numeraciones anteriores) — va junto a
// las fechas porque es, en la práctica, la traza cronológica del proceso.
// Igual que Observaciones, es una columna de SharePoint con texto
// enriquecido (permite negrita/subrayado/resaltado).
const TRAZABILIDAD_SECTION = {title:"Fechas del proceso", fields: [
  ...DATE_FIELDS.map(k => [k,"date"]),
  ["FechaReformaDemanda","date"],
  ["FechaTerminacion","date"],
  // Agregado 2026-09-17, pedido explícito del usuario ("coloca este campo en
  // trazabilidad"). Se probó como campo de fecha (el mapeo auto-detectado
  // apuntaba a una columna real llamada "Fecha Radicación del Proceso"),
  // pero el usuario mostró un proceso real donde esa misma columna trae
  // "2009-01102" — NO una fecha, un código corto (mismo formato de
  // RadicadoActual). O sea, en SharePoint es en realidad texto libre con
  // datos mezclados, no una fecha confiable — se deja como "text" a propósito
  // para no arriesgar que un <input type="date"> (que rechaza cualquier
  // valor que no sea AAAA-MM-DD) borre ese dato la próxima vez que alguien
  // guarde el proceso.
  ["RadicacionProceso","text"],
  ["Admitida","select"],
  ["PruebaPericial","select"],
  // GlosaDemandada no se muestra acá — es la misma columna real que
  // OrigenTipoGlosa (ver mapping en config.js); sigue existiendo para el
  // informe SOS.
  ["OrigenTipoGlosa","text"],
  ["CalificacionContingencia","select"],
  ["PorcentajeCalificacion","text"],
  ["Historico","richtext"],
]};
// Opciones fijas de los selects de esta pestaña — vienen del formulario
// Access original, confirmadas por el usuario.
const SELECT_OPTIONS = {
  // Pedido explícito del usuario 2026-10-07: tres opciones (SI / NO / En Proceso), escritas así;
  // antes eran "Sí"/"No" y el dato real "SI" aparecía repetido como una opción más. "En Proceso" debe existir
  // también como opción de esas columnas en SharePoint.
  Admitida: ["SI","NO","En Proceso"],
  PruebaPericial: ["SI","NO","En Proceso"],
  MedidaCautelar: ["Sí","No"],
  CalificacionContingencia: ["POSIBLE","PROBABLE","REMOTO"],
  ParteActuamos: ["Con el Demandante","Con el Demandado"],
  EstadoVT: ["VIGENTE","TERMINADO","EN REVISION"],
  Instancia: ["Única Instancia","Primera instancia","Segunda Instancia"],
};
// Se usa para inicializar el formulario — incluye tanto las secciones de
// Datos generales como la de Trazabilidad de fechas.
const ALL_SECTIONS = [...FIELD_SECTIONS, TRAZABILIDAD_SECTION];
const LABELS = {
  Cliente:"Cliente", Entidad:"Entidad", Apoderado:"Apoderado", Despacho:"Despacho / juzgado", NumeroDespacho:"No. de despacho",
  Instancia:"Instancia", TipoProceso:"Tipo de proceso", TipoAccion:"Tipo de Acción", NumeroContrato:"No. de contrato",
  EtapaProcesal:"Etapa procesal", Estado:"Estado",
  FechaAdmision:"Fecha de admisión", FechaContestacion:"Fecha de contestación",
  CalificacionContingencia:"Calificación de contingencia", EstadoVT:"Estado V/T", LinkCarpeta:"Link a la carpeta",
  Observaciones:"Observaciones",
  NoCompleto:"No. completo", Radicado:"Número corto", HistoricoNumerosCompletos:"Histórico números completos",
  Demandante:"Demandante", Demandado:"Demandado", ParteActuamos:"Parte en que actuamos",
  CCApoderada:"CC Apoderada", AbogadoEncargado:"Abogado encargado",
  LinkDespacho:"Link despacho", CorreoDespacho:"Correo despacho",
  ValorRadicacion:"Valor radicación", ValorReforma:"Valor reforma", ValorActualDemanda:"Valor actual demanda",
  LinkContrato:"Link contrato", LinkCliente:"Link cliente",
  FechaInstancia:"Fecha instancia", FechaUltimoEstado:"Fecha último estado",
  Historico:"Histórico",
  Admitida:"Admitida", PruebaPericial:"Prueba Pericial", OrigenTipoGlosa:"Origen/Tipo Glosa",
  // Agregados 2026-08-14 para el módulo "Informes" (formato Entidad SOS).
  NaturalezaProceso:"Naturaleza del proceso", Subclasificacion:"Subclasificación", Numero5Digitos:"Número 5 dígitos",
  FechaReformaDemanda:"Fecha reforma de demanda", ValorCarteraActual:"Valor cartera actual",
  EnlaceProceso:"Enlace proceso", GlosaDemandada:"Glosa demandada",
  Departamento:"Departamento", Municipio:"Municipio",
  DemandanteIdentificacion:"No. de identificación demandante",
  MedidaCautelar:"Medida cautelar", MontoMedidaCautelar:"Monto medida cautelar",
  PorcentajeCalificacion:"Porcentaje de la calificación",
  // Agregados 2026-08-16 para el módulo "Informes" (formato Entidad Famisanar).
  RadicadoActual:"Radicado actual", FechaTerminacion:"Fecha terminación",
  // Agregado 2026-09-17 para el informe SOS — columna de texto libre (no
  // confiablemente una fecha, ver nota en TRAZABILIDAD_SECTION arriba).
  RadicacionProceso:"Radicación del proceso",
};

// Campo genérico (texto/select/money/textarea/richtext), compartido entre
// la pestaña "Datos generales" y "Trazabilidad fechas" — evita repetir el
// mismo switch de tipos dos veces. Los casos especiales por campo (Cliente,
// Tipo de Acción/Proceso/Despacho dependientes, "link" con botón de abrir)
// se resuelven aparte, antes de caer aquí.
// Bug real reportado por el usuario 2026-09-01 ("NO está tomando la fecha
// del estado"): un <input type="date"> SOLO acepta el valor exacto
// "AAAA-MM-DD" — si SharePoint devuelve la fecha con hora incluida (p.ej.
// "2026-08-31T05:00:00Z", como llegan los campos de tipo Fecha reales por
// Graph), el input la rechaza en silencio y se ve vacío, aunque el dato SÍ
// esté guardado. Se recorta a los primeros 10 caracteres para todos los
// campos "date" — tanto al cargar el formulario como al comparar si
// cambiaron, para no reenviar de vuelta un campo que el usuario no tocó.
function soloFechaISO(v){
  return String(v||"").slice(0,10);
}

// Estado con tipo de letra y tamaño (2026-12-01): se edita como texto con formato, pero se GUARDA como texto plano (renglones separados por salto de línea, como siempre) mientras no tenga formato;
// solo si alguien le aplicó otro tipo de letra o tamaño (<span style="…">) se guarda el HTML.
const tieneFormato = v => /<[^>]+style=/i.test(String(v || ""));
const escHtml = s => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
function estadoAHtml(v){
  const s = String(v || "");
  if(/<[a-z!/]/i.test(s)) return s;
  return s.replace(/\r\n?/g, "\n").split("\n").map(l => "<div>" + (l ? escHtml(l) : "<br>") + "</div>").join("");
}
function estadoParaGuardar(v){ return tieneFormato(v) ? String(v) : estadoComoTexto(v); }

function renderGenericField(key, type, form, setField, canWrite){
  // RadicacionProceso: columna real de SharePoint con datos mezclados (a
  // veces fecha, a veces un código corto como "2009-01102" — ver nota en
  // TRAZABILIDAD_SECTION). Pedido explícito del usuario: que se vea y se
  // edite igual que sus "compañeras" de fecha (calendario nativo), pero solo
  // cuando el valor guardado de verdad es una fecha (AAAA-MM-DD...) — si es
  // uno de esos códigos cortos, un <input type="date"> lo dejaría en blanco
  // y arriesgaría borrarlo, así que ese caso se muestra como texto plano.
  if(key === 'RadicacionProceso'){
    const raw = form[key];
    const pareceFecha = !raw || /^\d{4}-\d{2}-\d{2}/.test(raw);
    if(pareceFecha) return <input type="date" value={soloFechaISO(raw)} onChange={e => setField(key, e.target.value)} readOnly={!canWrite} />;
    return <input type="text" value={raw} onChange={e => setField(key, e.target.value)} readOnly={!canWrite} />;
  }
  if(type==='richtext') return <RichTextEditor value={key==='Estado' ? estadoAHtml(form[key]) : form[key]} onChange={v => setField(key, v)} readOnly={!canWrite} alFinal={key==='Historico'} />;
  if(type==='textarea') return <textarea value={form[key]} onChange={e => setField(key, e.target.value)} readOnly={!canWrite} />;
  if(type==='money') return <input type="text" className="input-money" value={form[key]} onChange={e => setField(key, e.target.value)} onBlur={e => setField(key, fmtMonto(parseMonto(e.target.value)))} readOnly={!canWrite} />;
  if(type==='select'){
    const options = SELECT_OPTIONS[key] || [];
    // Si el dato ya guardado no coincide exactamente con ninguna opción fija
    // (mayúsculas distintas, o un valor real que la lista todavía no
    // contempla), se agrega igual como opción — mismo criterio que
    // Cliente/Entidad/Apoderado, para no esconder un dato ya guardado.
    // Si solo cambia la forma de escribirlo ("Sí" / "SI" / "si"), se muestra la opción que corresponde en
    // vez de repetirlo como una opción más; el dato guardado no se toca hasta que se elija otra.
    const crudo = form[key] ?? "";
    const coincide = crudo ? options.find(o => normalize(o) === normalize(String(crudo))) : null;
    const conValorActual = crudo && !coincide ? [crudo, ...options] : options;
    return (
      <select value={coincide || crudo} onChange={e => setField(key, e.target.value)} disabled={!canWrite}>
        <option value="">— seleccionar —</option>
        {conValorActual.map(o => <option value={o} key={o}>{o}</option>)}
      </select>
    );
  }
  return <input type={type==='link' ? 'text' : type} value={form[key]} onChange={e => setField(key, e.target.value)} readOnly={!canWrite} />;
}
const EMPTY_NEW_CLIENTE = {RazonSocial:"", Nit:"", Direccion:"", Telefono:"", Correo:""};

export default function ProcesoDrawer({ onPedirVigilanciaRDL, procesosLista, onNavegarProceso, requestConfirm, pestanaInicial, onRamaVista, revisiones, onMarcarRevisado, novedadesIds, onCrearPendiente, pendientes, miNombre, proceso, clientes, colaboradores, facturas, ordenesCompra, formasPago, desistimientos, audiencias, terminos, tiposAccion, liveMode, onClose, onSave, onNavigateAway, onCreateCliente, onOpenFactura, onPrintFactura, onCreateFactura, onOpenOrdenCompra, onPrintOrdenCompra, onCreateOrdenCompra, onOpenFormaPago, onCreateFormaPago, onOpenDesistimiento, onCreateDesistimiento, onCrearAudiencia, onEditarAudiencia, onEliminarAudiencia, onCrearTermino, onEditarTermino, onEliminarTermino, onCreateTipoTermino, saving, canWrite = true, config, notify }){
  const [form, setForm] = useState(null);
  const formInicial = useRef('');   // el formulario tal como se abrió: para avisar si hay cambios sin guardar al pasar a otro proceso
  const conservarPestana = useRef(false);   // al navegar entre procesos se queda en la misma pestaña (p. ej. Rama Judicial)
  const [showNewCliente, setShowNewCliente] = useState(false);
  const [newCliente, setNewCliente] = useState(EMPTY_NEW_CLIENTE);
  const [nuevoClienteError, setNuevoClienteError] = useState("");
  const [activeTab, setActiveTab] = useState('datos');
  const [buscandoSiigo, setBuscandoSiigo] = useState(null);
  const [buscandoCarpeta, setBuscandoCarpeta] = useState(false);
  const [buscandoContrato, setBuscandoContrato] = useState(false);
  // Explorador manual — pedido explícito del usuario 2026-09-08: "ayúdame a
  // los que no se puedan hacerlo manual... que abra la entidad, lea las
  // carpetas y ahí sí el link ya sea archivo o carpeta" — para cuando
  // "Buscar y vincular carpeta"/"Buscar contrato" no encuentran nada (o
  // encuentran ambiguo), se puede entrar a mano a la carpeta de la Entidad
  // del proceso y elegir cuál es. Mismo patrón de niveles en cascada que
  // CrearLinkCompartirTab.jsx (Informes), pero arrancando ya adentro de la
  // carpeta de la Entidad en vez de tener que elegir sitio/biblioteca.
  const [explorando, setExplorando] = useState(false); // true = panel abierto
  const [cargandoExplorador, setCargandoExplorador] = useState(false);
  const [driveIdExplorador, setDriveIdExplorador] = useState('');
  const [nivelesExplorador, setNivelesExplorador] = useState([]); // [{items, seleccionadoId}]
  const [generandoManual, setGenerandoManual] = useState(''); // '' | 'carpeta' | 'contrato'

  // Mensaje de error común a "Buscar y vincular carpeta" y "Buscar
  // contrato" — ambos devuelven el mismo vocabulario de estados (ver
  // buscarCarpetaDelProceso en graph.js).
  function mensajeEstadoBusqueda(r, entidad){
    if(r.status === 'sin-ruta') return 'Este proceso no tiene "Entidad" — no hay ni siquiera un nombre de carpeta que probar.';
    if(r.status === 'sin-numero') return 'Este proceso no tiene ningún número de radicado (No. completo / Histórico) del que sacar el número corto.';
    if(r.status === 'sin-coincidencia'){
      // Diagnóstico completo (ruta probada + números buscados + carpetas que
      // SÍ hay ahí) — pedido implícito del usuario tras varias rondas de "no
      // encontró la carpeta y sí existe": en vez de un mensaje genérico, esto
      // se puede copiar/pegar directo para revisar sin adivinar.
      const buscados = (r.buscados||[]).join(', ') || '(ninguno)';
      const encontradas = (r.encontradas||[]).length ? r.encontradas.join(' · ') : '(esa carpeta de Entidad está vacía o no existe)';
      return `No se encontró ninguna carpeta en "${r.ruta}" que coincida. Se buscó: ${buscados}. Carpetas que hay ahí: ${encontradas}`;
    }
    if(r.status === 'ambiguo') return `Hay ${r.candidatas.length} carpetas empatadas, no quedó claro cuál es: ${r.candidatas.join(' · ')}`;
    return null;
  }

  async function handleBuscarSiigo(f){
    setBuscandoSiigo(f.id);
    try{ await abrirFacturaSiigo(f, config.SIIGO_SHARE_URL); }
    catch(err){ console.error(err); notify(mensajeError(err), 'error'); }
    setBuscandoSiigo(null);
  }

  // "Buscar y vincular carpeta del proceso" — pedido explícito del usuario
  // 2026-09-07: busca la carpeta real en SharePoint por Entidad + números
  // cortos del Histórico, y si encuentra UNA sola coincidencia clara, llena
  // Link Carpetas (edición) y Link Cliente (lectura) en el formulario — no
  // se guarda solo, sigue habiendo que darle "Guardar cambios" después.
  // Si no hay coincidencia clara, solo avisa (nunca adivina).
  async function handleBuscarCarpeta(){
    setBuscandoCarpeta(true);
    try{
      const r = await generarLinksCarpetaProceso(config, RUTAS_CARPETAS_ENTIDAD, form);
      if(r.status === 'ok'){
        setForm(f => ({ ...f, LinkCarpeta: r.linkCarpeta, LinkCliente: r.linkCliente }));
        notify(`Carpeta encontrada: "${r.nombreCarpeta}". Revisa los enlaces y da "Guardar cambios" para dejarlos.`, 'success');
      } else {
        notify(mensajeEstadoBusqueda(r, form.Entidad), 'error');
      }
    }catch(err){ console.error(err); notify("No se pudo buscar la carpeta: " + mensajeError(err), 'error'); }
    setBuscandoCarpeta(false);
  }

  // "Buscar contrato" — pedido explícito del usuario 2026-09-07: busca
  // DENTRO de la misma carpeta del proceso (la que ya encuentra "Buscar y
  // vincular carpeta") un archivo o carpeta llamada "Contrato"/"Propuesta",
  // y si no hay, por el número de Contrato del proceso. Solo lectura.
  async function handleBuscarContrato(){
    setBuscandoContrato(true);
    try{
      const r = await generarLinkContratoProceso(config, RUTAS_CARPETAS_ENTIDAD, form);
      if(r.status === 'ok'){
        setForm(f => ({ ...f, LinkContrato: r.link }));
        notify(`Contrato encontrado: "${r.nombre}". Revisa el enlace y da "Guardar cambios" para dejarlo.`, 'success');
      } else {
        notify(mensajeEstadoBusqueda(r, form.Entidad) || 'No se encontró ningún "Contrato"/"Propuesta" en la carpeta del proceso.', 'error');
      }
    }catch(err){ console.error(err); notify("No se pudo buscar el contrato: " + mensajeError(err), 'error'); }
    setBuscandoContrato(false);
  }

  // Explorador manual — arranca ya adentro de la carpeta de la Entidad del
  // proceso (misma ruta que usa la búsqueda automática, ver
  // rutaEntidadDeProceso en graph.js) y deja entrar a cualquier subcarpeta
  // en cascada, para cuando la búsqueda automática no encontró nada claro.
  async function handleAbrirExplorador(){
    const ruta = rutaEntidadDeProceso(RUTAS_CARPETAS_ENTIDAD, form);
    if(!ruta){ notify('Este proceso no tiene "Entidad" — no hay carpeta que explorar.', 'error'); return; }
    setExplorando(true);
    setNivelesExplorador([]);
    setCargandoExplorador(true);
    try{
      const driveId = await resolverDriveIdPrincipal(config);
      setDriveIdExplorador(driveId);
      const items = await listarContenidoRuta(driveId, ruta);
      setNivelesExplorador([{ items, seleccionadoId: '' }]);
      if(!items.length) notify(`La carpeta "${ruta}" está vacía o todavía no existe.`, 'error');
    }catch(err){ console.error(err); notify("No se pudo abrir la carpeta de la Entidad: " + mensajeError(err), 'error'); }
    setCargandoExplorador(false);
  }
  function handleCerrarExplorador(){ setExplorando(false); setNivelesExplorador([]); }
  async function handleElegirEnExplorador(indiceNivel, itemId){
    const nivelActual = nivelesExplorador[indiceNivel];
    const item = nivelActual.items.find(it => it.id === itemId);
    const nuevosNiveles = nivelesExplorador.slice(0, indiceNivel + 1);
    nuevosNiveles[indiceNivel] = { ...nivelActual, seleccionadoId: itemId };
    if(!item){ setNivelesExplorador(nuevosNiveles); return; }
    if(item.folder){
      setNivelesExplorador(nuevosNiveles);
      setCargandoExplorador(true);
      try{
        const hijos = await listarHijos(driveIdExplorador, item.id);
        setNivelesExplorador([...nuevosNiveles, { items: hijos, seleccionadoId: '' }]);
      }catch(err){ console.error(err); notify("No se pudo abrir esa carpeta: " + mensajeError(err), 'error'); }
      setCargandoExplorador(false);
    } else {
      setNivelesExplorador(nuevosNiveles);
    }
  }
  // El "objetivo" es lo último elegido, en cualquier nivel — mismo criterio
  // que CrearLinkCompartirTab.jsx.
  let objetivoExplorador = null;
  for(let i = nivelesExplorador.length - 1; i >= 0 && !objetivoExplorador; i--){
    const n = nivelesExplorador[i];
    if(n.seleccionadoId) objetivoExplorador = n.items.find(it => it.id === n.seleccionadoId);
  }
  // "Usar como Carpeta del proceso" — solo tiene sentido para una carpeta
  // (Link Carpeta necesita edición sobre una carpeta real, no un archivo
  // suelto) — llena Link Carpeta Y Link Cliente juntos, igual que la
  // búsqueda automática.
  async function handleUsarComoCarpeta(){
    if(!objetivoExplorador?.folder) return;
    setGenerandoManual('carpeta');
    try{
      const [linkCarpeta, linkCliente] = await Promise.all([
        crearLinkEdicionOrganizacion(driveIdExplorador, objetivoExplorador.id),
        crearLinkCompartidoSoporte(driveIdExplorador, objetivoExplorador.id),
      ]);
      setForm(f => ({ ...f, LinkCarpeta: linkCarpeta, LinkCliente: linkCliente }));
      notify(`"${objetivoExplorador.name}" vinculada como carpeta del proceso. Revisa los enlaces y da "Guardar cambios" para dejarlos.`, 'success');
      handleCerrarExplorador();
    }catch(err){ console.error(err); notify("No se pudo generar el enlace: " + mensajeError(err), 'error'); }
    setGenerandoManual('');
  }
  // "Usar como Contrato" — sirve tanto para un archivo (lo normal) como
  // para una carpeta completa, siempre de solo lectura.
  async function handleUsarComoContrato(){
    if(!objetivoExplorador) return;
    setGenerandoManual('contrato');
    try{
      const link = await crearLinkCompartidoSoporte(driveIdExplorador, objetivoExplorador.id);
      setForm(f => ({ ...f, LinkContrato: link }));
      notify(`"${objetivoExplorador.name}" vinculado como Link Contrato. Revisa el enlace y da "Guardar cambios" para dejarlo.`, 'success');
      handleCerrarExplorador();
    }catch(err){ console.error(err); notify("No se pudo generar el enlace: " + mensajeError(err), 'error'); }
    setGenerandoManual('');
  }

  useEffect(() => {
    if(proceso){
      const initial = {};
      ALL_SECTIONS.forEach(sec => sec.fields.forEach(([key,type]) => {
        const raw = proceso[key];
        // Defensa extra: si por lo que sea el valor llega como objeto
        // (p.ej. {Url,Description} de un campo de Link, sin pasar por el
        // aplanado de guardarProceso), se toma el texto en vez de tronar
        // más adelante con "...trim is not a function".
        const seguro = raw && typeof raw === 'object' ? (raw.Url || raw.LookupValue || raw.Title || "") : raw;
        initial[key] = key==='Estado' ? (tieneFormato(seguro) ? String(seguro) : estadoComoTexto(seguro))
          : type==='money' ? (seguro ? fmtMonto(parseMonto(seguro)) : "")
          : type==='date' ? soloFechaISO(seguro)
          : (seguro || "");
      }));
      setForm(initial);
      formInicial.current = JSON.stringify(initial);
      setShowNewCliente(false);
      setNewCliente(EMPTY_NEW_CLIENTE);
      setNuevoClienteError("");
      if(conservarPestana.current) conservarPestana.current = false; else setActiveTab(pestanaInicial || 'datos');
    } else {
      setForm(null);
    }
  }, [proceso]);

  // Pasar a otro proceso (botones de navegación): si hay cambios sin guardar, se pregunta antes.
  function irAProceso(destino){
    if(!destino || !onNavegarProceso) return;
    const hayCambios = !!form && formInicial.current && JSON.stringify(form) !== formInicial.current;
    const pasar = () => { conservarPestana.current = true; onNavegarProceso(destino.id); };
    if(hayCambios && canWrite){
      const msg = 'Este proceso tiene cambios sin guardar. Si pasa a otro proceso se pierden. ¿Pasar de todos modos?';
      if(requestConfirm) requestConfirm(msg, pasar); else if(window.confirm(msg)) pasar();
    } else pasar();
  }

  useEscapeToClose(!!proceso, onClose);

  if(!proceso || !form) return null;

  // Al cambiar el No. completo, el Número corto se recalcula solo: el año y los 5 dígitos siguientes (11001333380720260011700 → 2026-00117). Si el No. completo
  // no alcanza para sacarlo (está vacío o incompleto), el Número corto no se toca.
  function setField(key, value){
    setForm(prev => {
      const next = {...prev, [key]: value};
      if(key === 'NoCompleto'){
        const corto = numeroCortoDeRadicadoLargo(String(value || '').trim().split(/\s+/)[0]);
        if(corto) next.Radicado = corto;
      }
      return next;
    });
  }

  // Solo se envían los campos que realmente cambiaron respecto a lo que
  // había — antes se reenviaba el formulario completo (36 campos) aunque
  // solo se hubiera tocado uno, lo que hacía casi imposible saber cuál
  // campo rechazaba SharePoint con su 400 genérico. Además reduce el
  // riesgo: un campo que la app todavía no ha probado bien contra la
  // lista real no se toca si el usuario no lo modificó.
  // Los campos "money" se muestran formateados ($ colombiano) mientras se
  // editan, pero SharePoint espera un número plano — igual que en Facturas/
  // Órdenes de compra, se pasan por parseMonto justo antes de comparar y guardar.
  // Los campos "link" son columnas de "Hipervínculo o imagen" en SharePoint
  // — Graph las espera como {Url, Description}, no como texto plano, o el
  // guardado no toma el dato (aunque no siempre avisa con error).
  // Pedido explícito del usuario 2026-09-22, viendo un proceso real: cuando
  // se actualiza "Estado" (reemplazando el texto por el nuevo auto/actuación),
  // el valor ANTERIOR no debe perderse — se archiva solo, como una línea más
  // al final de "Histórico" (misma bitácora narrativa de arriba), antes de
  // que "Estado" se sobreescriba con el texto nuevo que se acaba de escribir.
  function handleSave(){
    const payload = {};
    ALL_SECTIONS.forEach(sec => sec.fields.forEach(([key,type]) => {
      const actual = type==='money' ? parseMonto(form[key]) : key==='Estado' ? estadoParaGuardar(form[key]) : (form[key] ?? "");
      const original = type==='money' ? parseMonto(proceso[key])
        : key==='Estado' ? estadoParaGuardar(proceso[key])
        : type==='date' ? soloFechaISO(proceso[key])
        : (proceso[key] ?? "");
      const cambio = type==='money' ? actual !== original : String(actual) !== String(original ?? "");
      // Los links son columnas de texto plano desde 2026-09-07: se guarda solo la URL. (Antes se mandaba {Url, Description} y quedaba «URL, URL» en SharePoint → el enlace daba 404.)
      if(cambio) payload[key] = actual;
    }));
    // Al guardar el Histórico (si cambió), el Estado y la Fecha último estado se ponen SOLOS con las 4 últimas actuaciones del Histórico (las de fecha más cercana a hoy) y la fecha de la más reciente
    // (pedido del usuario 2026-11-30). Si en esta misma edición se cambió a mano el Estado, se respeta lo escrito. Se hace antes del archivado de abajo, que conserva en el Histórico lo que tenía el Estado anterior.
    if(payload.Historico !== undefined){
      const ordenado = ordenarHistorico(payload.Historico);
      const r = estadoDesdeHistorico(ordenado.html || payload.Historico);
      if(r){
        if(payload.Estado === undefined && r.estado.trim() !== estadoComoTexto(proceso.Estado).trim()) payload.Estado = r.estado;
        if(payload.FechaUltimoEstado === undefined && r.fecha !== soloFechaISO(proceso.FechaUltimoEstado)) payload.FechaUltimoEstado = r.fecha;
      }
    }
    if(payload.Estado !== undefined){
      // Al guardar se AGREGAN al final del Histórico las actuaciones del Estado anterior que
      // aún no estén y las del Estado nuevo; nunca se borra nada del Histórico (ni si el
      // Estado se deja vacío). Ver htmlHistoricoNuevasLineas en graph.js.
      const historicoActual = payload.Historico !== undefined ? payload.Historico : (form.Historico || "");
      const renglones = htmlHistoricoNuevasLineas(historicoActual, proceso.Estado, proceso.FechaUltimoEstado, payload.Estado, form.FechaUltimoEstado ?? proceso.FechaUltimoEstado);
      if(renglones) payload.Historico = historicoActual + renglones;
    }
    // Si el Histórico cambió (lo escribieron a mano o se agregó algo), al guardar queda en orden de fechas: la más antigua arriba, la más nueva abajo.
    if(payload.Historico !== undefined){
      const o = ordenarHistorico(payload.Historico);
      if(o.cambio) payload.Historico = o.html;
    }
    onSave(payload);
  }

  // Botones del Histórico y del Estado (se aplican al formulario; se guardan con «Guardar cambios»).
  function ordenarHistoricoDelForm(){
    const o = ordenarHistorico(form.Historico || '');
    if(!o.html){ notify?.('El Histórico está vacío.', 'info'); return; }
    if(!o.cambio){ notify?.('El Histórico ya está en orden de fechas (la más antigua arriba, la más nueva abajo).', 'info'); return; }
    setField('Historico', o.html);
    notify?.('Histórico ordenado por fecha: la más antigua arriba y la más nueva abajo. Guarde para dejarlo así.', 'success');
  }
  function actualizarEstadoDesdeHistorico(){
    const r = estadoDesdeHistorico(form.Historico || '');
    if(!r){ notify?.('No encontré renglones con fecha en el Histórico para armar el Estado.', 'info'); return; }
    setForm(prev => ({ ...prev, Estado: r.estado, FechaUltimoEstado: r.fecha }));
    const [a, m, d] = r.fecha.split('-');
    notify?.(`Estado actualizado con las ${r.lineas} últimas actuaciones del Histórico y Fecha último estado = ${d}/${m}/${a}. Guarde para dejarlo así.`, 'success');
  }

  // Al cambiar el Tipo de Acción, si el Tipo de Proceso o el Despacho ya
  // elegidos dejan de ser válidos para la nueva categoría (según la lista
  // "tipos de Accion"), se limpian — evita combinaciones inconsistentes
  // (p.ej. un Despacho de "Civil" con Tipo de Acción "Laboral").
  // Al cambiar la Entidad, si el Cliente ya elegido es de otra entidad (según la lista Clientes), se limpia; si el cliente no está en esa lista, se deja.
  function setEntidad(value){
    setForm(prev => {
      const next = {...prev, Entidad: value};
      if(prev.Cliente && value){
        const c = findClienteByNombre(clientes, prev.Cliente);
        if(c && c.Entidad && claveEntidad(c.Entidad) !== claveEntidad(value)) next.Cliente = "";
      }
      return next;
    });
  }

  function setTipoAccion(value){
    setForm(prev => {
      const next = {...prev, TipoAccion: value};
      if(prev.TipoProceso && !tiposProcesoParaAccion(tiposAccion, value).includes(prev.TipoProceso)) next.TipoProceso = "";
      if(prev.Despacho && !despachosParaAccion(tiposAccion, value).includes(prev.Despacho)) next.Despacho = "";
      return next;
    });
  }

  // Departamento / Municipio — selects dependientes (lista oficial de
  // Colombia, ver colombiaGeo.js). Ojo: en SharePoint estos dos campos
  // mapean a la MISMA columna real "Ciudad" (confirmado en el mapeo real) —
  // esto ya pasaba antes con texto libre, no lo cambia este ajuste; al
  // guardar, el valor de Municipio es el que de verdad queda en SharePoint
  // (Departamento solo ayuda a acotar la lista de municipios en pantalla).
  function setDepartamento(value){
    setForm(prev => {
      const next = {...prev, Departamento: value};
      if(prev.Municipio && !municipiosDe(value).includes(prev.Municipio)) next.Municipio = "";
      return next;
    });
  }

  // Al elegir el Apoderado, se busca su Identificación en la lista de
  // Colaboradores (Equipo MD) y se rellena sola en "CC Apoderada" — solo si
  // ese campo está vacío o todavía tiene el CC del apoderado anterior, para
  // no pisar un dato distinto que se haya escrito a mano.
  function setApoderado(value){
    setForm(prev => {
      const next = {...prev, Apoderado: value};
      const anterior = (colaboradores||[]).find(c => c.Nombre === prev.Apoderado);
      const ccAnteriorAuto = anterior ? (anterior.Identificacion || "") : "";
      if(!prev.CCApoderada || prev.CCApoderada === ccAnteriorAuto){
        const nuevo = (colaboradores||[]).find(c => c.Nombre === value);
        next.CCApoderada = nuevo ? (nuevo.Identificacion || "") : "";
      }
      return next;
    });
  }

  async function handleCreateCliente(){
    if(!newCliente.RazonSocial.trim()){ setNuevoClienteError("El nombre (Razón social) es obligatorio."); return; }
    setNuevoClienteError("");
    const created = await onCreateCliente(newCliente);
    if(created){
      setField('Cliente', created.RazonSocial);
      setShowNewCliente(false);
      setNewCliente(EMPTY_NEW_CLIENTE);
    }
  }

  const clienteNombres = clientes.map(c => c.RazonSocial).filter(Boolean);
  if(form.Cliente && !clienteNombres.includes(form.Cliente)) clienteNombres.unshift(form.Cliente);
  const linkedCliente = findClienteByNombre(clientes, form.Cliente);

  // Tipo de Acción / Tipo de Proceso / Despacho — selects dependientes
  // guiados por la lista "tipos de Accion" (ver graph.js). Si el valor ya
  // guardado no está en la lista de opciones válidas (p.ej. antes de mapear
  // la lista, o un dato viejo), se agrega igual para no perderlo de vista.
  const tipoAccionOpciones = tiposAccionDistinct(tiposAccion);
  if(form.TipoAccion && !tipoAccionOpciones.includes(form.TipoAccion)) tipoAccionOpciones.unshift(form.TipoAccion);
  const tipoProcesoOpciones = tiposProcesoParaAccion(tiposAccion, form.TipoAccion);
  if(form.TipoProceso && !tipoProcesoOpciones.includes(form.TipoProceso)) tipoProcesoOpciones.unshift(form.TipoProceso);
  const despachoOpciones = despachosParaAccion(tiposAccion, form.TipoAccion);
  if(form.Despacho && !despachoOpciones.includes(form.Despacho)) despachoOpciones.unshift(form.Despacho);

  // Departamento / Municipio — mismo criterio (lista oficial de Colombia).
  const departamentoOpciones = [...DEPARTAMENTOS_COLOMBIA];
  if(form.Departamento && !departamentoOpciones.includes(form.Departamento)) departamentoOpciones.unshift(form.Departamento);
  const municipioOpciones = municipiosDe(form.Departamento);
  if(form.Municipio && !municipioOpciones.includes(form.Municipio)) municipioOpciones.unshift(form.Municipio);

  // Entidad: lista de valores reales que ya existen en la lista de Clientes
  // (no una lista fija). Apoderado/Abogado encargado: nombres de
  // colaboradores ACTIVOS con cargo de abogado (Equipo MD) — corregido
  // 2026-09-21, pedido explícito del usuario viendo el selector real
  // "Abogado encargado" listando también gente sin cargo de abogado ("aca
  // solo los cargos que contengan abogado y estén activos"); antes mostraba
  // TODOS los colaboradores sin filtrar. Mismo criterio ya usado en
  // Audiencias/Tutelas (ver abogadosDisponibles en lib/graph.js). En ambos
  // casos, si el valor ya guardado no está en esa lista, se agrega igual
  // para no perderlo de vista (mismo criterio que Cliente/Tipo de Acción
  // arriba).
  // Sin repetidos (2026-10-15): «GRUPO COLMEDICA» salía dos veces porque en la lista de Clientes unas filas traen un espacio de más (o de otra forma, con
  // mayúsculas o tildes distintas). Se juntan por su texto normalizado y se muestra la primera forma.
  const limpiarEntidad = v => String(v || '').split(/\s+/).filter(Boolean).join(' ');
  const claveEntidad = v => limpiarEntidad(v).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  const entidadPorClave = new Map();
  clientes.forEach(c => { const v = limpiarEntidad(c.Entidad); if(v && !entidadPorClave.has(claveEntidad(v))) entidadPorClave.set(claveEntidad(v), v); });
  const entidadOpciones = Array.from(entidadPorClave.values()).sort((a,b)=>a.localeCompare(b));
  if(form.Entidad && !entidadPorClave.has(claveEntidad(form.Entidad))) entidadOpciones.unshift(limpiarEntidad(form.Entidad));
  const entidadActual = form.Entidad ? (entidadPorClave.get(claveEntidad(form.Entidad)) || limpiarEntidad(form.Entidad)) : '';
  // Cliente depende de la Entidad (2026-10-15, pedido del usuario): con una Entidad elegida solo se ofrecen los clientes de esa entidad (lista Clientes).
  const clientesDeLaEntidad = form.Entidad
    ? Array.from(new Set(clientes.filter(c => c.RazonSocial && claveEntidad(c.Entidad) === claveEntidad(form.Entidad)).map(c => c.RazonSocial)))
    : null;
  const clienteOpciones = clientesDeLaEntidad ? clientesDeLaEntidad.slice() : clienteNombres.slice();
  if(form.Cliente && !clienteOpciones.includes(form.Cliente)) clienteOpciones.unshift(form.Cliente);
  const nombresAbogados = Array.from(new Set(abogadosDisponibles(colaboradores).map(c => c.Nombre).filter(Boolean))).sort((a,b)=>a.localeCompare(b));
  const apoderadoOpciones = [...nombresAbogados];
  if(form.Apoderado && !apoderadoOpciones.includes(form.Apoderado)) apoderadoOpciones.unshift(form.Apoderado);
  // Abogado encargado: misma lista de nombres que Apoderado, pero con su
  // propio arreglo (para no duplicar/perder el valor guardado de cada uno).
  const abogadoEncargadoOpciones = [...nombresAbogados];
  if(form.AbogadoEncargado && !abogadoEncargadoOpciones.includes(form.AbogadoEncargado)) abogadoEncargadoOpciones.unshift(form.AbogadoEncargado);

  const facturasRelacionadas = facturasForProceso(facturas, proceso)
    .sort((a,b) => Number(facturaNumero(b)) - Number(facturaNumero(a)) || 0);
  const ordenesRelacionadas = ordenesCompraForProceso(ordenesCompra, proceso)
    .sort((a,b) => Number(b.id) - Number(a.id)); // ordenCompraNumero ya no es un número puro (formato "OC-año-####")
  const formasPagoRelacionadas = formasPagoForProceso(formasPago, proceso);
  const desistimientosRelacionados = desistimientosForProceso(desistimientos, proceso);
  const audienciasRelacionadas = audienciasForProceso(audiencias, proceso);
  const terminosRelacionados = terminosForProceso(terminos, proceso);

  // Al abrir/imprimir una factura u orden de compra relacionada, se cierra
  // este panel primero — dos paneles superpuestos a la vez se ven mal — pero
  // se avisa antes (onNavigateAway) para que, al cerrar ese otro panel, se
  // vuelva a abrir este mismo proceso en vez de dejar solo la lista de fondo.
  function goToFactura(id){ onNavigateAway(proceso.id); onClose(); onOpenFactura(id); }
  function goToPrintFactura(id){ onNavigateAway(proceso.id); onClose(); onPrintFactura(id); }
  function goToOrdenCompra(id){ onNavigateAway(proceso.id); onClose(); onOpenOrdenCompra(id); }
  function goToPrintOrdenCompra(id){ onNavigateAway(proceso.id); onClose(); onPrintOrdenCompra(id); }
  function goToFormaPago(id){ onNavigateAway(proceso.id); onClose(); onOpenFormaPago(id); }
  function goToDesistimiento(id){ onNavigateAway(proceso.id); onClose(); onOpenDesistimiento(id); }
  // Botones "+ Nueva factura"/"+ Nueva orden de compra"/"+ Nueva forma de
  // pago"/"+ Nuevo desistimiento" de este panel: cierran el proceso y abren
  // un borrador con el Contrato/Proceso ya llenos — también vuelven a este
  // proceso al cerrar ese borrador.
  function goToNewFactura(){ onNavigateAway(proceso.id); onClose(); onCreateFactura(proceso); }
  function goToNewOrdenCompra(){ onNavigateAway(proceso.id); onClose(); onCreateOrdenCompra(proceso); }
  function goToNewFormaPago(){ onNavigateAway(proceso.id); onClose(); onCreateFormaPago(proceso); }
  function goToNewDesistimiento(){ onNavigateAway(proceso.id); onClose(); onCreateDesistimiento(proceso); }

  const FACTURA_COLUMNS = [
    {key:'numero', label:'No. factura', render: f => facturaNumero(f)},
    {key:'fecha', label:'Fecha', render: f => fmtDate(fechaOrdenable(f))},
    {key:'total', label:'Total', render: f => fmtMonto(computeFacturaTotals(f).total)},
    {key:'estado', label:'Estado', render: f => <span className={"badge " + estadoFacturaBadgeClass(f.EstadoFactura)}>{f.EstadoFactura || "—"}</span>},
  ];
  const ORDEN_COLUMNS = [
    {key:'numero', label:'No. orden', render: oc => ordenCompraNumero(oc)},
    {key:'fecha', label:'Fecha', render: oc => fmtDate(fechaOrdenable(oc))},
    {key:'total', label:'Total', render: oc => fmtMonto(computeOrdenCompraTotals(oc).total)},
    {key:'factura', label:'Factura', render: oc => { const f = facturaDeOrden(facturas, oc, ordenesCompra).factura; return f ? facturaNumero(f) : "—"; }},
  ];
  const FORMA_PAGO_COLUMNS = [
    {key:'honorarios', label:'Honorarios', render: fp => fmtMonto(parseMonto(fp.Honorarios))},
    {key:'cumplidos', label:'Pagos cumplidos', render: fp => {
      const n = [1,2,3,4,5,6].filter(i => {
        const v = fp[`EtapaProcesalCumplida${i}`];
        return v === true || v === 1 || (typeof v === 'string' && /^(s[ií]|true|1)$/i.test(v.trim()));
      }).length;
      return `${n} de 6`;
    }},
  ];
  const DESISTIMIENTO_COLUMNS = [
    {key:'valor', label:'Valor', render: d => fmtMonto(parseMonto(d.DesistimientoValor))},
    {key:'fecharadicacion', label:'Fecha radicación', render: d => fmtDate(d.FechaRadicacion)},
    {key:'aprobacion', label:'Aprobación', render: d => d.Aprobacion || "—"},
    {key:'fechaaprobacion', label:'Fecha aprobación', render: d => fmtDate(d.FechaAprobacion)},
    // Pedido explícito del usuario 2026-10-07: la columna Observaciones de la lista de Desistimientos
    // también se ve en esta pestaña (antes solo estaba dentro del formulario de cada desistimiento).
    {key:'observaciones', label:'Observaciones', render: d => stripHtml(d.Observaciones) || "—"},
  ];

  return (
    <>
      <div id="overlay" className="active" onClick={onClose}></div>
      <div id="drawer" className="active drawer-fullscreen">
        <div className="drawer-head">
          <button className="drawer-back" onClick={onClose}>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M15 18l-6-6 6-6"/></svg>
            Volver a procesos judiciales
          </button>
          <button className="drawer-close" onClick={onClose}>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M18 6L6 18M6 6l12 12"/></svg>
          </button>
          {proceso.id != null && procesosLista && <NavegadorProcesos actual={proceso} procesos={procesosLista} onIr={irAProceso} novedadesIds={novedadesIds} />}
          <div className="eyebrow">NUMERO_CORTO — {proceso.Radicado || "—"}</div>
          <h2>{proceso.Cliente || "Sin nombre"}</h2>
          <span className={"badge badge-truncate " + estadoBadgeClass(proceso.EstadoVT, proceso.FechaUltimoEstado, proceso.Estado)}>{stripHtml(proceso.Estado) || "—"}</span>
          <div className="drawer-head-acciones">
            <IconTextButton icon="open" variant="secondary" onClick={() => abrirEnRamaJudicial(proceso, notify)}>Consulta pública de la Rama</IconTextButton>
            {(() => { const u = urlsSamai(numerosDelProceso(proceso).principal, proceso.Despacho); return u ? <IconTextButton icon="open" variant="secondary" onClick={() => abrirEnSamai(u.proceso)}>Abrir en SAMAI</IconTextButton> : null; })()}
          </div>
        </div>
        <div className="drawer-tabs">
          {TABS.map(t => (
            <button
              key={t.key} type="button"
              className={"drawer-tab" + (activeTab===t.key ? " active" : "")}
              onClick={() => setActiveTab(t.key)}
            >
              {t.label}
              {t.key==='facturas' && facturasRelacionadas.length > 0 && <span className="drawer-tab-count">{facturasRelacionadas.length}</span>}
              {t.key==='ordenes' && ordenesRelacionadas.length > 0 && <span className="drawer-tab-count">{ordenesRelacionadas.length}</span>}
              {t.key==='formaspago' && formasPagoRelacionadas.length > 0 && <span className="drawer-tab-count">{formasPagoRelacionadas.length}</span>}
              {t.key==='desistimientos' && desistimientosRelacionados.length > 0 && <span className="drawer-tab-count">{desistimientosRelacionados.length}</span>}
              {t.key==='audienciasTerminos' && (audienciasRelacionadas.length + terminosRelacionados.length) > 0 && <span className="drawer-tab-count">{audienciasRelacionadas.length + terminosRelacionados.length}</span>}
            </button>
          ))}
        </div>
        <div className="drawer-body">
          {activeTab === 'facturas' && (
            <div className="field-section">
              {canWrite && (
                <div style={{display:'flex', justifyContent:'flex-end', marginBottom:12}}>
                  <IconTextButton icon="add" variant="primary" onClick={goToNewFactura}>Nueva factura</IconTextButton>
                </div>
              )}
              <RelatedList
                emptyMsg="No hay facturas con el mismo contrato de este proceso."
                rows={facturasRelacionadas}
                columns={FACTURA_COLUMNS}
                onOpen={goToFactura}
                onPrint={goToPrintFactura}
                onBuscarSiigo={config ? handleBuscarSiigo : undefined}
                buscandoSiigoId={buscandoSiigo}
              />
            </div>
          )}
          {activeTab === 'ordenes' && (
            <div className="field-section">
              {canWrite && (
                <div style={{display:'flex', justifyContent:'flex-end', marginBottom:12}}>
                  <IconTextButton icon="add" variant="primary" style={{background:'var(--verde-claro)'}} onClick={goToNewOrdenCompra}>Nueva orden de compra</IconTextButton>
                </div>
              )}
              <RelatedList
                emptyMsg="No hay órdenes de compra con el mismo contrato de este proceso."
                rows={ordenesRelacionadas}
                columns={ORDEN_COLUMNS}
                onOpen={goToOrdenCompra}
                onPrint={goToPrintOrdenCompra}
              />
            </div>
          )}
          {activeTab === 'formaspago' && (
            <div className="field-section">
              {canWrite && (
                <div style={{display:'flex', justifyContent:'flex-end', marginBottom:12}}>
                  <IconTextButton icon="add" variant="primary" onClick={goToNewFormaPago}>Nueva forma de pago</IconTextButton>
                </div>
              )}
              <RelatedList
                emptyMsg="No hay formas de pago con el mismo contrato de este proceso."
                rows={formasPagoRelacionadas}
                columns={FORMA_PAGO_COLUMNS}
                onOpen={goToFormaPago}
              />
            </div>
          )}
          {activeTab === 'desistimientos' && (
            <div className="field-section">
              {canWrite && (
                <div style={{display:'flex', justifyContent:'flex-end', marginBottom:12}}>
                  <IconTextButton icon="add" variant="primary" onClick={goToNewDesistimiento}>Nuevo desistimiento</IconTextButton>
                </div>
              )}
              <RelatedList
                emptyMsg="No hay desistimientos vinculados a este proceso."
                rows={desistimientosRelacionados}
                columns={DESISTIMIENTO_COLUMNS}
                onOpen={goToDesistimiento}
              />
            </div>
          )}
          {activeTab === 'audienciasTerminos' && (
            <div className="field-section">
              <AudienciasTerminosDelProceso
                proceso={proceso} procesos={[proceso]} tiposAccion={tiposAccion} colaboradores={colaboradores}
                audiencias={audienciasRelacionadas} terminos={terminosRelacionados} notify={notify}
                onCrearAudiencia={onCrearAudiencia} onEditarAudiencia={onEditarAudiencia} onEliminarAudiencia={onEliminarAudiencia}
                onCrearTermino={onCrearTermino} onEditarTermino={onEditarTermino} onEliminarTermino={onEliminarTermino}
                onCreateTipoTermino={onCreateTipoTermino}
              />
            </div>
          )}
          {activeTab === 'rama' && (
            <RamaJudicialTab
              proceso={proceso} historico={form.Historico || ''} estadoActual={form.Estado || ''} fechaEstado={form.FechaUltimoEstado} canWrite={canWrite} config={config} notify={notify} onRamaVista={onRamaVista}
              revisiones={revisiones} onMarcarRevisado={onMarcarRevisado} onCrearPendiente={onCrearPendiente} pendientes={pendientes} miNombre={miNombre}
              tiposAccion={tiposAccion} colaboradores={colaboradores} audiencias={audienciasRelacionadas} terminos={terminosRelacionados}
              onCrearAudiencia={onCrearAudiencia} onCrearTermino={onCrearTermino} onCreateTipoTermino={onCreateTipoTermino}
              onAgregarAlHistorico={html => setField('Historico', (form.Historico || '') + html)}
              onActualizar={({ historicoHtml, estado, fechaEstado }) => {
                setForm(prev => ({ ...prev, Historico: (prev.Historico || '') + (historicoHtml || ''), ...(estado !== null ? { Estado: estado } : {}), ...(fechaEstado ? { FechaUltimoEstado: fechaEstado } : {}) }));
              }}
            />
          )}
          {activeTab === 'datos' && FIELD_SECTIONS.map(sec => (
            <div className="field-section" key={sec.title}>
              <h4>{sec.title}</h4>
              <div className="field-card-grid">
                {sec.fields.map(([key,type]) => {
                  if(key==='Cliente'){
                    return (
                      <FieldCard label="Cliente" span2 key={key}>
                        <select value={form.Cliente} onChange={e => setField('Cliente', e.target.value)} disabled={!canWrite}>
                          <option value="">{clientesDeLaEntidad && !clientesDeLaEntidad.length ? '— esa entidad no tiene clientes en la lista —' : '— seleccionar cliente —'}</option>
                          {clienteOpciones.map(n => <option value={n} key={n}>{n}</option>)}
                        </select>
                        {clientesDeLaEntidad && <div className="field-info" style={{marginTop:6}}>Solo los clientes de la entidad «{entidadActual}» ({clientesDeLaEntidad.length}). Para ver todos, deja la Entidad vacía.</div>}
                        {canWrite && (
                          <IconTextButton icon="add" variant="primary" style={{marginTop:8, alignSelf:'flex-start'}} onClick={() => setShowNewCliente(v => !v)}>Nuevo cliente</IconTextButton>
                        )}
                        {form.Cliente && (
                          linkedCliente ? (
                            <div style={{marginTop:10, padding:'10px 12px', border:'1px solid var(--gris-linea)', borderRadius:8, fontSize:12.5, color:'var(--texto-suave)', lineHeight:1.7, background:'#fff'}}>
                              <strong style={{color:'var(--texto)'}}>Datos del cliente (lista Clientes)</strong><br/>
                              NIT: {linkedCliente.Nit || "—"} · Tel: {linkedCliente.Telefono || "—"}<br/>
                              {linkedCliente.Direccion || "—"}<br/>
                              {linkedCliente.Correo || "—"}
                            </div>
                          ) : (
                            <div style={{marginTop:10, padding:'10px 12px', border:'1px solid #f3d78e', background:'#fff7e8', borderRadius:8, fontSize:12.5, color:'#6b5115'}}>
                              Este nombre no coincide con ningún registro de la lista de Clientes — créalo con "+ Nuevo cliente" para vincularlo.
                            </div>
                          )
                        )}
                        {showNewCliente && (
                          <div style={{marginTop:10, padding:12, border:'1px solid var(--gris-linea)', borderRadius:8, background:'var(--gris-claro)'}}>
                            <div className="field-grid">
                              <div className="field"><label>Razón social *</label><input type="text" value={newCliente.RazonSocial} onChange={e => setNewCliente(v => ({...v, RazonSocial:e.target.value}))} /></div>
                              <div className="field"><label>NIT</label><input type="text" value={newCliente.Nit} onChange={e => setNewCliente(v => ({...v, Nit:e.target.value}))} /></div>
                              <div className="field"><label>Dirección</label><input type="text" value={newCliente.Direccion} onChange={e => setNewCliente(v => ({...v, Direccion:e.target.value}))} /></div>
                              <div className="field"><label>Teléfono</label><input type="text" value={newCliente.Telefono} onChange={e => setNewCliente(v => ({...v, Telefono:e.target.value}))} /></div>
                              <div className="field full" style={{gridColumn:'1/-1'}}><label>Correo</label><input type="text" value={newCliente.Correo} onChange={e => setNewCliente(v => ({...v, Correo:e.target.value}))} /></div>
                            </div>
                            {nuevoClienteError && <div className="field-warning" style={{marginBottom:10}}>{nuevoClienteError}</div>}
                            <div style={{marginTop:10, display:'flex', gap:8}}>
                              <IconTextButton icon="add" variant="primary" onClick={handleCreateCliente} disabled={saving}>{saving ? "Creando…" : "Crear cliente"}</IconTextButton>
                              <button type="button" className="btn-secondary" onClick={() => setShowNewCliente(false)} disabled={saving}>Cancelar</button>
                            </div>
                          </div>
                        )}
                      </FieldCard>
                    );
                  }
                  // Tipo de Acción / Tipo de Proceso / Despacho: selects dependientes
                  // guiados por la lista "tipos de Accion" — elegir el Tipo de Acción
                  // filtra las opciones de los otros dos (ver graph.js).
                  if(key==='TipoAccion'){
                    return (
                      <FieldCard label={LABELS[key]} key={key}>
                        <select value={form.TipoAccion} onChange={e => setTipoAccion(e.target.value)} disabled={!canWrite}>
                          <option value="">— seleccionar —</option>
                          {tipoAccionOpciones.map(n => <option value={n} key={n}>{n}</option>)}
                        </select>
                      </FieldCard>
                    );
                  }
                  if(key==='TipoProceso'){
                    return (
                      <FieldCard label={LABELS[key]} key={key}>
                        <select value={form.TipoProceso} onChange={e => setField('TipoProceso', e.target.value)} disabled={!canWrite || !form.TipoAccion}>
                          <option value="">{form.TipoAccion ? "— seleccionar —" : "— elige primero el Tipo de Acción —"}</option>
                          {tipoProcesoOpciones.map(n => <option value={n} key={n}>{n}</option>)}
                        </select>
                      </FieldCard>
                    );
                  }
                  if(key==='Despacho'){
                    return (
                      <FieldCard label={LABELS[key]} key={key}>
                        <select value={form.Despacho} onChange={e => setField('Despacho', e.target.value)} disabled={!canWrite || !form.TipoAccion}>
                          <option value="">{form.TipoAccion ? "— seleccionar —" : "— elige primero el Tipo de Acción —"}</option>
                          {despachoOpciones.map(n => <option value={n} key={n}>{n}</option>)}
                        </select>
                      </FieldCard>
                    );
                  }
                  if(key==='Departamento'){
                    return (
                      <FieldCard label={LABELS[key]} key={key}>
                        <select value={form.Departamento} onChange={e => setDepartamento(e.target.value)} disabled={!canWrite}>
                          <option value="">— seleccionar —</option>
                          {departamentoOpciones.map(n => <option value={n} key={n}>{n}</option>)}
                        </select>
                      </FieldCard>
                    );
                  }
                  if(key==='Municipio'){
                    return (
                      <FieldCard label={LABELS[key]} key={key}>
                        <select value={form.Municipio} onChange={e => setField('Municipio', e.target.value)} disabled={!canWrite || !form.Departamento}>
                          <option value="">{form.Departamento ? "— seleccionar —" : "— elige primero el Departamento —"}</option>
                          {municipioOpciones.map(n => <option value={n} key={n}>{n}</option>)}
                        </select>
                      </FieldCard>
                    );
                  }
                  // Campos "link" (Link Contrato/Lexara/Cliente/Carpeta/Despacho): antes
                  // eran solo texto — al tocarlos no pasaba nada. Ahora, si hay un valor,
                  // aparece un botón para abrirlo en una pestaña nueva.
                  if(type==='link'){
                    const url = (form[key]||"").trim();
                    return (
                      <FieldCard label={LABELS[key]} key={key}>
                        <div style={{display:'flex', alignItems:'center', gap:6}}>
                          <input type="text" value={form[key]} onChange={e => setField(key, e.target.value)} readOnly={!canWrite} style={{flex:1, minWidth:0}} />
                          {/* "Buscar y vincular carpeta" llena Link Carpetas Y Link
                              Cliente de una sola vez (misma carpeta, distinto permiso
                              — edición vs. solo lectura) — pedido explícito del
                              usuario 2026-09-07, por eso el botón vive junto a
                              Link Carpeta y no se repite en Link Cliente. */}
                          {key==='LinkCarpeta' && canWrite && (
                            <IconButton icon="search" variant="open" label="Buscar y vincular carpeta (llena también Link Cliente)" spinning={buscandoCarpeta} onClick={e => { e.stopPropagation(); handleBuscarCarpeta(); }} />
                          )}
                          {key==='LinkContrato' && canWrite && (
                            <IconButton icon="search" variant="open" label="Buscar contrato/propuesta en la carpeta del proceso" spinning={buscandoContrato} onClick={e => { e.stopPropagation(); handleBuscarContrato(); }} />
                          )}
                          {url && <IconButton icon="open" variant="open" label="Abrir enlace" href={url} onClick={e => e.stopPropagation()} />}
                        </div>
                      </FieldCard>
                    );
                  }
                  // Entidad: opciones reales tomadas de la lista de Clientes.
                  if(key==='Entidad'){
                    return (
                      <FieldCard label={LABELS[key]} key={key}>
                        <select value={entidadActual} onChange={e => setEntidad(e.target.value)} disabled={!canWrite}>
                          <option value="">— seleccionar —</option>
                          {entidadOpciones.map(n => <option value={n} key={n}>{n}</option>)}
                        </select>
                      </FieldCard>
                    );
                  }
                  // Apoderado: nombres reales tomados de Colaborador Lexara (Equipo MD).
                  // Al elegirlo, autocompleta CC Apoderada (ver setApoderado).
                  if(key==='Apoderado'){
                    return (
                      <FieldCard label={LABELS[key]} key={key}>
                        <select value={form.Apoderado} onChange={e => setApoderado(e.target.value)} disabled={!canWrite}>
                          <option value="">— seleccionar —</option>
                          {apoderadoOpciones.map(n => <option value={n} key={n}>{n}</option>)}
                        </select>
                      </FieldCard>
                    );
                  }
                  // Abogado encargado: mismos nombres reales de Colaborador Lexara
                  // (Equipo MD) que Apoderado — no autocompleta nada más.
                  if(key==='AbogadoEncargado'){
                    return (
                      <FieldCard label={LABELS[key]} key={key}>
                        <select value={form.AbogadoEncargado} onChange={e => setField('AbogadoEncargado', e.target.value)} disabled={!canWrite}>
                          <option value="">— seleccionar —</option>
                          {abogadoEncargadoOpciones.map(n => <option value={n} key={n}>{n}</option>)}
                        </select>
                      </FieldCard>
                    );
                  }
                  return (
                    <FieldCard label={LABELS[key]} full={type==='textarea' || type==='richtext'} key={key}>
                      {renderGenericField(key, type, form, setField, canWrite)}
                      {canWrite && key==='Estado' && (
                        <div className="hist-acciones">
                          <button type="button" className="rama-btn" onClick={actualizarEstadoDesdeHistorico} title="Pone en Estado las 4 últimas actuaciones del Histórico (las de fecha más cercana a hoy) y en Fecha último estado la más reciente">Actualizar Estado y fecha desde el Histórico</button>
                        </div>
                      )}
                    </FieldCard>
                  );
                })}
              </div>
              {sec.title === "Enlaces y observaciones" && canWrite && (
                <div style={{marginTop:14}}>
                  {!explorando ? (
                    <IconTextButton icon="search" variant="secondary" onClick={handleAbrirExplorador}>
                      Buscar manualmente en la carpeta de la Entidad
                    </IconTextButton>
                  ) : (
                    <div style={{border:'1px solid var(--gris-linea)', borderRadius:10, padding:14, background:'#fff'}}>
                      <div style={{display:'flex', alignItems:'center', justifyContent:'space-between', marginBottom:10}}>
                        <strong style={{fontSize:13}}>Explorar carpeta de la Entidad "{form.Entidad || "—"}"</strong>
                        <button type="button" className="clear-filters-link" onClick={handleCerrarExplorador}>Cerrar</button>
                      </div>
                      <p style={{margin:'0 0 12px', color:'var(--texto-suave)', fontSize:12.5}}>
                        Entra a la carpeta correcta y elige el archivo o carpeta — no hace falta que coincida ningún número, la eliges vos.
                      </p>
                      {nivelesExplorador.map((nivel, i) => {
                        const previo = i > 0 ? nivelesExplorador[i-1].items.find(it => it.id === nivelesExplorador[i-1].seleccionadoId) : null;
                        return (
                          <div className="field" style={{marginBottom:10}} key={i}>
                            <label>{previo ? `Dentro de "${previo.name}"` : 'Carpetas y archivos'}</label>
                            <select value={nivel.seleccionadoId} onChange={e => handleElegirEnExplorador(i, e.target.value)}>
                              <option value="">— Selecciona —</option>
                              {nivel.items.map(it => (
                                <option key={it.id} value={it.id}>{it.folder ? '📁 ' : '📄 '}{it.name}</option>
                              ))}
                            </select>
                          </div>
                        );
                      })}
                      {cargandoExplorador && <p className="save-hint">Cargando…</p>}
                      {objetivoExplorador && (
                        <div style={{display:'flex', gap:10, flexWrap:'wrap', marginTop:6}}>
                          {objetivoExplorador.folder && (
                            <IconTextButton icon="open" variant="primary" onClick={handleUsarComoCarpeta} disabled={!!generandoManual}>
                              {generandoManual==='carpeta' ? "Vinculando…" : `Usar "${objetivoExplorador.name}" como Carpeta del proceso`}
                            </IconTextButton>
                          )}
                          <IconTextButton icon="open" variant="secondary" onClick={handleUsarComoContrato} disabled={!!generandoManual}>
                            {generandoManual==='contrato' ? "Vinculando…" : `Usar "${objetivoExplorador.name}" como Contrato`}
                          </IconTextButton>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>
          ))}
          {activeTab === 'trazabilidad' && (
            <div className="field-section">
              <h4>{TRAZABILIDAD_SECTION.title}</h4>
              <div className="field-card-grid">
                {TRAZABILIDAD_SECTION.fields.map(([key,type]) => (
                  <FieldCard label={LABELS[key]} full={type==='richtext'} key={key}>
                    {renderGenericField(key, type, form, setField, canWrite)}
                    {canWrite && key==='Historico' && (
                      <div className="hist-acciones">
                        <button type="button" className="rama-btn" onClick={ordenarHistoricoDelForm} title="Deja el Histórico en orden de fechas: la más antigua arriba y la más nueva abajo">Ordenar por fecha</button>
                        <button type="button" className="rama-btn" onClick={actualizarEstadoDesdeHistorico} title="Pone en Estado las 4 últimas actuaciones del Histórico y en Fecha último estado la más reciente">Actualizar Estado y fecha desde el Histórico</button>
                        <span className="rama-res-suave">Al guardar el Histórico queda en orden de fechas y el Estado se pone solo con las 4 últimas actuaciones.</span>
                      </div>
                    )}
                  </FieldCard>
                ))}
              </div>
            </div>
          )}
        </div>
        <div className="drawer-foot">
          {canWrite ? (
            <>
              <button className="btn-primary" onClick={handleSave} disabled={saving}>
                {saving && <span className="btn-spinner" />}{saving ? "Guardando…" : "Guardar cambios"}
              </button>
              <button className="btn-secondary" onClick={onClose} disabled={saving}>Cancelar</button>
              {onPedirVigilanciaRDL && proceso && proceso.id != null && !saving && <button type="button" className="btn-secondary" onClick={() => onPedirVigilanciaRDL(proceso)} title="Envía a RDL, desde su correo y con copia a Gerencia, la solicitud de incluir este proceso en su vigilancia judicial (usa los datos ya guardados del proceso)">Pedir vigilancia a RDL</button>}
              <span className="save-hint">{liveMode ? "Los cambios se guardan en SharePoint." : "Modo demo — los cambios no se guardan."}</span>
            </>
          ) : (
            <>
              <button className="btn-secondary" onClick={onClose}>Cerrar</button>
              <span className="save-hint">Solo puedes consultar esta información.</span>
            </>
          )}
        </div>
      </div>
    </>
  );
}

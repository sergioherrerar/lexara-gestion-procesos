import { useState } from 'react';
import { ICON_SVG } from '../config';
import { stripHtml, fmtFechaDMA, estadoComoTexto, estadoBadgeClass, ultimoWordEnCarpeta, mensajeError } from '../lib/graph';
import { abrirSIUGJ, abrirConsultaPublicaRama } from '../lib/ramaJudicial';
import logoSiugj from '../assets/Logo SIUGJ.svg';
import logoSamai from '../assets/Logo SAMAI.png';   // logo oficial de SAMAI (samai.consejodeestado.gov.co/Imagenes/oficial/samailogo_BH71.png)
import { abrirConsultaSamai } from '../lib/samai';
import escudoColombia from '../assets/Escudo Colombia.png';   // escudo de Colombia (Wikimedia Commons, dominio público)
import IconButton, { IconTextButton } from './IconButton';
import ColumnHeaderMenu from './ColumnHeaderMenu';
import { useColumnFilters } from '../hooks/useColumnFilters';
import { useColumnSort } from '../hooks/useColumnSort';
import { generarFichaProcesoPDF } from '../lib/informeProceso';
import { generarImpulsoProcesalWord, enviarBorradorImpulsoProcesalGraph, abrirCorreoImpulsoProcesal } from '../lib/formatoImpulsoProcesal';
import { ResumenAudienciasTerminos } from './AudienciasTerminosTab';
import { prepararConsulta, procesoCoincide } from '../lib/busquedaProcesos';
import TableScrollWrap from './TableScrollWrap';

// La Entidad se compara sin mayúsculas, tildes ni espacios de más: «Particulares» y «PARTICULARES» son la misma (2026-12-01).
const claveEntidad = e => String(e || '').trim().normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ');
function matchesFilter(p, currentFilter){
  if(currentFilter==='todos') return true;
  return claveEntidad(stripHtml(p.Entidad) || "Sin entidad") === claveEntidad(currentFilter);
}
function isTerminado(p){
  return (stripHtml(p.EstadoVT) || "").toLowerCase().includes('termin');
}
function soloFechaISO(v){ return String(v || "").slice(0, 10); }

const COLUMNS = [
  // ID interno del proceso en SharePoint — pedido explícito del usuario
  // 2026-08-27 ("incluye el campo de procesos judiciales 'ID' al lado del
  // proceso judicial"), útil para verificar a mano la relación por ID que
  // ya usan Desistimientos con este mismo proceso (ver [[project_desistimientos_data_model]]).
  {key:'id', label:'ID', value: p => String(p.id||"")},
  {key:'radicado', label:'Numero_Corto', value: p => p.Radicado || ""},
  {key:'cliente', label:'Cliente', value: p => p.Cliente || ""},
  {key:'despacho', label:'Despacho', value: p => `${p.Despacho||""} ${p.NumeroDespacho||""}`.trim()},
  {key:'estado', label:'Estado', value: p => stripHtml(p.Estado) || ""},
  // Columna agregada 2026-10-01, pedido explícito del usuario — ya existía
  // el dato (decide el color del badge de Estado, ver estadoBadgeClass) pero
  // nunca se mostraba como fecha visible. Útil también como entrada directa
  // para la edición rápida de Estado (ver más abajo).
  {key:'fechaEstado', label:'Fecha Estado', value: p => soloFechaISO(p.FechaUltimoEstado)},
  {key:'observaciones', label:'Observación', value: p => stripHtml(p.Observaciones) || ""},
  {key:'carpeta', label:'Carpeta', filterable:false},
  {key:'acciones', label:'Acciones', filterable:false},
];

export default function ProcesosView({ procesos, currentFilter, setFilter, searchQuery, onOpenProceso, onCreateProceso, canWrite = true, liveMode, notify, config, requestConfirm, vincularLinksProcesosMasivo, actualizarLinksProcesosTodos, audiencias, terminos, guardarEstadoRapidoProceso }){
  const [showTerminados, setShowTerminados] = useState(false);
  // "Edición rápida" de Estado/Fecha Estado (2026-10-01, pedido explícito
  // del usuario: "un editar que sea de rápido acceso... que no nos lleve a
  // otra ventana") — edita SOLO estos 2 campos sin abrir el drawer completo
  // del proceso, directo en la misma fila de la tabla.
  const [editandoEstadoId, setEditandoEstadoId] = useState(null);
  const [formEstado, setFormEstado] = useState({ Estado:'', FechaUltimoEstado:'' });
  const [guardandoEstado, setGuardandoEstado] = useState(false);
  function iniciarEdicionEstado(p){
    setEditandoEstadoId(p.id);
    setFormEstado({ Estado: estadoComoTexto(p.Estado) || '', FechaUltimoEstado: soloFechaISO(p.FechaUltimoEstado) });
  }
  async function handleGuardarEstadoRapido(id){
    setGuardandoEstado(true);
    try{
      await guardarEstadoRapidoProceso?.(id, formEstado);
      setEditandoEstadoId(null);
    }catch(err){ console.error(err); /* el aviso de error ya lo muestra guardarEstadoRapidoProceso — no se repite */ }
    finally{ setGuardandoEstado(false); }
  }
  const [generandoPDF, setGenerandoPDF] = useState(null); // id del proceso mientras genera su ficha en PDF
  const [generandoWord, setGenerandoWord] = useState(null); // id del proceso mientras genera el Impulso Procesal en Word
  const [generandoCorreo, setGenerandoCorreo] = useState(null); // id del proceso mientras crea el borrador de correo
  const [buscandoWord, setBuscandoWord] = useState(null); // id del proceso mientras busca el último Word de su carpeta
  // Botón masivo "Vincular links de carpeta/cliente/contrato" — mismo
  // estilo que "Unificar Entidad a GRUPO COLMEDICA" en Informes (banner
  // .field-warning + botón a la derecha), pedido explícito del usuario
  // 2026-09-07 ("me puedes crear un boton para los cree automatimente solo
  // que tengan la coindidencia no dejarlos vaciios" / "puede ser aca / en
  // la parte derecha"). Ver vincularLinksProcesosMasivo en useLexaraApp.js.
  const [vinculandoLinks, setVinculandoLinks] = useState(false);
  const procesosSinLinks = procesos.filter(p => !p.LinkCarpeta || !p.LinkCliente || !p.LinkContrato).length;
  async function handleVincularLinksMasivo(){
    setVinculandoLinks(true);
    try{ await vincularLinksProcesosMasivo?.(); }
    finally{ setVinculandoLinks(false); }
  }
  // «Actualizar todos los links» (2026-11-23): vuelve a buscar la carpeta de TODOS los procesos (también los que ya tienen link) tras renombrar/unir carpetas. Ver actualizarLinksProcesosTodos.
  const [progresoLinks, setProgresoLinks] = useState(null);   // {n, total} mientras corre
  async function handleActualizarTodosLinks(){
    setProgresoLinks({ n: 0, total: procesos.length });
    try{ await actualizarLinksProcesosTodos?.((n, total) => setProgresoLinks({ n, total })); }
    finally{ setProgresoLinks(null); }
  }
  const { filters, setFilter: setColFilter, clearFilters, rowMatches, hasActiveFilters } = useColumnFilters();
  const { sort, setSortKey, sortRows } = useColumnSort();

  async function handleGenerarFicha(proceso){
    setGenerandoPDF(proceso.id);
    try{ await generarFichaProcesoPDF(proceso); }
    catch(err){ console.error(err); notify?.("No se pudo generar la ficha en PDF: " + mensajeError(err), 'error'); }
    finally { setGenerandoPDF(null); }
  }
  async function handleGenerarImpulsoWord(proceso){
    setGenerandoWord(proceso.id);
    try{ await generarImpulsoProcesalWord(proceso); }
    catch(err){ console.error(err); notify?.("No se pudo generar el Impulso Procesal en Word: " + mensajeError(err), 'error'); }
    finally { setGenerandoWord(null); }
  }
  // Mismo criterio que el correo de Tutelas (ver InformesView.jsx): primero
  // intenta el borrador DIRECTO en Outlook por Microsoft Graph (nunca en modo
  // demo, ahí no hay cuenta real) y si falla por cualquier motivo cae de
  // vuelta a un mailto: con el mismo texto en plano.
  async function handleAbrirCorreoImpulso(proceso){
    if(generandoCorreo) return;
    setGenerandoCorreo(proceso.id);
    try{
      if(liveMode){
        try{
          const mensaje = await enviarBorradorImpulsoProcesalGraph(proceso, config?.GERENCIA_BUZON_CORREO);
          if(mensaje?.carpetaBorradores) window.open(mensaje.carpetaBorradores, '_blank');
          const carpetaInfo = (mensaje?.carpetaReal ? ` (quedó guardado en la carpeta "${mensaje.carpetaReal}")` : '') + (mensaje?.firmaOk === false ? ' No se pudo adjuntar la imagen de la firma: agrégala tú en el borrador.' : '');
          notify?.(mensaje?.enBuzonPropio
            ? `Tu cuenta no tiene acceso al buzón de Gerencia, así que el borrador del Impulso Procesal se creó en TU buzón${carpetaInfo}. Pídele al administrador acceso total al buzón de Gerencia para que se cree allá. Complete los Antecedentes/Solicitud antes de enviarlo.`
            : `Se creó el borrador del Impulso Procesal en los Borradores de Gerencia${carpetaInfo} — complete los Antecedentes/Solicitud antes de enviarlo.`, 'info');
          return;
        }catch(err){ console.error('No se pudo crear el borrador por Graph, se usa mailto:', err); }
      }
      abrirCorreoImpulsoProcesal(proceso);
    }catch(err){ console.error(err); notify?.("No se pudo abrir el correo del Impulso Procesal: " + mensajeError(err), 'error'); }
    finally { setGenerandoCorreo(null); }
  }
  // "Buscar último Word" — pedido explícito del usuario 2026-09-10: busca
  // en la carpeta de "Link Carpeta" (ya vinculada) el archivo Word
  // modificado/creado más reciente y lo abre directo — sin tener que entrar
  // a la carpeta a buscarlo a mano.
  async function handleBuscarUltimoWord(proceso){
    if(!proceso.LinkCarpeta){ notify?.("Este proceso todavía no tiene Link a la carpeta.", 'error'); return; }
    setBuscandoWord(proceso.id);
    try{
      const doc = await ultimoWordEnCarpeta(proceso.LinkCarpeta);
      if(doc) window.open(doc.webUrl, '_blank');
      else notify?.("No se encontró ningún archivo Word en esa carpeta.", 'error');
    }catch(err){ console.error(err); notify?.("No se pudo buscar el último Word: " + mensajeError(err), 'error'); }
    finally { setBuscandoWord(null); }
  }
  // Un solo chip por Entidad aunque esté escrita de varias formas: se muestra la variante en mayúsculas (o la más usada).
  const variantesEntidad = new Map();
  procesos.forEach(p => { const n = stripHtml(p.Entidad) || "Sin entidad"; const k = claveEntidad(n); if(!variantesEntidad.has(k)) variantesEntidad.set(k, new Map()); const m = variantesEntidad.get(k); m.set(n, (m.get(n) || 0) + 1); });
  const entidades = [...variantesEntidad.values()].map(m => { const v = [...m.entries()]; return (v.find(([n]) => n === n.toUpperCase()) || v.sort((a, b) => b[1] - a[1])[0])[0]; }).sort((a,b)=>a.localeCompare(b));
  const filterChips = [{key:'todos', label:'Todos'}, ...entidades.map(e => ({key:e, label:e}))];
  const totalTerminados = procesos.filter(isTerminado).length;

  // Búsqueda (2026-10-15, pedido del usuario): además de Radicado/Cliente/Apoderado ahora también mira «Histórico números completos» y «No. completo». Si lo
  // escrito es un número, se compara también sin guiones ni espacios (11001310501220260011700 encuentra 11001-31-05-012-2026-00117-00).
  // 2026-12-07: la búsqueda mira TODOS los números (corto, largo, histórico y los cortos que salen de ellos), el No. de contrato, Cliente, Apoderado y Despacho
  // (ver lib/busquedaProcesos.js) y, mientras hay texto en el buscador, se busca en todos los procesos: sin importar el chip de Entidad ni si están vigentes o terminados
  // (antes un contrato de otra Entidad o de un proceso terminado daba «No se encontraron procesos» sin explicar por qué).
  const consulta = prepararConsulta(searchQuery);
  const rows = procesos.filter(p => (consulta
      ? procesoCoincide(p, consulta)
      : (matchesFilter(p, currentFilter) && (showTerminados ? isTerminado(p) : !isTerminado(p)))) && rowMatches(p, COLUMNS))
    .sort((a,b) => (a.Radicado||"").localeCompare(b.Radicado||""));
  const sortedRows = sortRows(rows, COLUMNS);

  return (
    <div className="view">
      <div className="view-header">
        <div>
          <h1>Procesos judiciales</h1>
          <p>{rows.length} de {procesos.length} procesos{consulta && <> · buscando «{consulta.q}» en todos los procesos (vigentes y terminados, de cualquier Entidad)</>}{hasActiveFilters && <> · <button type="button" className="clear-filters-link" onClick={clearFilters}>Limpiar filtros de columna</button></>}</p>
        </div>
        <div className="view-header-acciones">
          {/* Tres accesos, del mismo tamaño: SIUGJ (radicar documentos, inicia sesión), SAMAI (lo contencioso administrativo, 2026-11-17) y la consulta pública de procesos de la Rama (2026-11-13). */}
          <button type="button" className="boton-rama boton-rama-siugj" onClick={abrirSIUGJ} title="SIUGJ — radicar documentos y consultas (inicie sesión)" aria-label="Abrir SIUGJ de la Rama Judicial">
            <img src={logoSiugj} alt="SIUGJ" draggable={false} />
          </button>
          <button type="button" className="boton-rama boton-rama-samai" onClick={abrirConsultaSamai} title="SAMAI — consulta de procesos de lo contencioso administrativo (juzgados y tribunales administrativos, Consejo de Estado)" aria-label="Abrir la consulta de procesos de SAMAI">
            <img src={logoSamai} alt="SAMAI" draggable={false} />
          </button>
          <button type="button" className="boton-rama boton-rama-consulta" onClick={abrirConsultaPublicaRama} title="Consulta de procesos de la Rama Judicial (pública, por número de radicación)" aria-label="Abrir la consulta de procesos de la Rama Judicial">
            <img className="boton-rama-escudo" src={escudoColombia} alt="" draggable={false} />
            <span className="boton-rama-texto"><strong>Rama Judicial</strong><small>Consulta pública</small></span>
          </button>
          {canWrite && <IconTextButton icon="add" variant="primary" onClick={onCreateProceso}>Nuevo proceso judicial</IconTextButton>}
        </div>
      </div>
      <div className="toolbar">
        {filterChips.map(f => (
          <div
            key={f.key}
            className={"filter-chip" + (currentFilter===f.key ? " active" : "")}
            onClick={() => setFilter(f.key)}
            role="button" tabIndex={0}
            onKeyDown={e => { if(e.key==='Enter' || e.key===' '){ e.preventDefault(); setFilter(f.key); } }}
          >{f.label}</div>
        ))}
        <div style={{marginLeft:'auto', display:'flex', gap:8, alignItems:'center'}}>
          {/* Reducido a un botón chico sin el mensaje largo (pedido explícito
              del usuario 2026-09-22, viendo el aviso grande en vivo: "esto
              solo dejelo un boton pequeño sin el mensaje... junto a Ver
              terminados") — el conteo y la explicación completa quedan en el
              tooltip y en el diálogo de confirmación, no siempre visibles. */}
          {canWrite && (
            <button
              type="button"
              className="filter-chip filter-chip-vincular"
              disabled={vinculandoLinks || !!progresoLinks}
              title="Vuelve a buscar la carpeta de TODOS los procesos (también los que ya tienen link) y actualiza Link Carpeta, Link Cliente y Link Contrato si cambiaron. Úselo después de renombrar o unir carpetas."
              onClick={() => requestConfirm(
                `¿Buscar de nuevo la carpeta de los ${procesos.length} procesos y actualizar sus links (Carpeta/Cliente/Contrato), también los que ya tienen? Si una carpeta no se encuentra o hay varias posibles, ese proceso se deja igual. Tarda unos minutos; no cierre la página. Actualiza SharePoint de una vez.`,
                handleActualizarTodosLinks
              )}
            >
              {progresoLinks ? `Actualizando ${progresoLinks.n}/${progresoLinks.total}…` : "Actualizar todos los links"}
            </button>
          )}
          {canWrite && procesosSinLinks > 0 && (
            <button
              type="button"
              className="filter-chip filter-chip-vincular"
              disabled={vinculandoLinks}
              title={`${procesosSinLinks} proceso(s) todavía no tienen alguno de sus links (Carpeta/Cliente/Contrato) llenos.`}
              onClick={() => requestConfirm(
                `¿Buscar y llenar automáticamente los links (Carpeta/Cliente/Contrato) de los ${procesosSinLinks} proceso(s) que aún no los tienen? Solo se llenan los que tengan una coincidencia clara — los demás se dejan igual. Esto actualiza SharePoint de una vez.`,
                handleVincularLinksMasivo
              )}
            >
              {vinculandoLinks ? "Vinculando…" : `Vincular links (${procesosSinLinks})`}
            </button>
          )}
          <div
            className={"filter-chip filter-chip-terminados" + (showTerminados ? " active" : "")}
            onClick={() => setShowTerminados(v => !v)}
            role="button" tabIndex={0}
            onKeyDown={e => { if(e.key==='Enter' || e.key===' '){ e.preventDefault(); setShowTerminados(v => !v); } }}
          >
            {showTerminados ? "← Ver vigentes" : `Ver terminados (${totalTerminados})`}
          </div>
        </div>
      </div>
      <ResumenAudienciasTerminos audiencias={audiencias} terminos={terminos} procesos={procesos} />
      {/* Encabezado fijo y barra de desplazamiento también arriba, igual que Tutelas (2026-12-07, pedido del usuario). */}
      <TableScrollWrap>
        <table>
          <thead>
            <tr>
              {COLUMNS.map(c => (
                <ColumnHeaderMenu key={c.key} column={c} sort={sort} onSort={setSortKey} filterValue={filters[c.key]} onFilterChange={setColFilter} rows={procesos} />
              ))}
            </tr>
          </thead>
          <tbody>
            {sortedRows.length ? sortedRows.map(p => (
              <tr
                key={p.id}
                onClick={() => onOpenProceso(p.id, {viewOnly: !canWrite})}
                role="button" tabIndex={0}
                // Solo abre con teclado cuando el foco está en la fila misma (e.target === e.currentTarget): si está
                // dentro de un cuadro de texto, botón o fecha (p. ej. el editor rápido de Estado), Espacio/Enter es de ESE control.
                onKeyDown={e => { if(e.target === e.currentTarget && (e.key==='Enter' || e.key===' ')){ e.preventDefault(); onOpenProceso(p.id, {viewOnly: !canWrite}); } }}
              >
                <td style={{textAlign:'right'}}>{p.id}</td>
                <td className="radicado">{p.Radicado || "—"}</td>
                <td className="cliente">{p.Cliente || "—"}</td>
                <td>{p.Despacho || "—"}{p.NumeroDespacho ? ` · ${p.NumeroDespacho}` : ""}</td>
                {editandoEstadoId === p.id ? (
                  <>
                    <td onClick={e => e.stopPropagation()}>
                      <textarea rows={2} style={{width:'100%', minWidth:160, font:'inherit'}} value={formEstado.Estado} onChange={e => setFormEstado(f => ({...f, Estado: e.target.value}))} />
                    </td>
                    <td onClick={e => e.stopPropagation()}>
                      <div style={{display:'flex', flexDirection:'column', gap:6}}>
                        <input type="date" value={formEstado.FechaUltimoEstado} onChange={e => setFormEstado(f => ({...f, FechaUltimoEstado: e.target.value}))} />
                        <div style={{display:'flex', gap:6}}>
                          <IconButton icon="checklist" variant="edit" label="Guardar Estado" spinning={guardandoEstado} onClick={() => handleGuardarEstadoRapido(p.id)} />
                          <button type="button" className="btn-secondary" disabled={guardandoEstado} onClick={() => setEditandoEstadoId(null)}>Cancelar</button>
                        </div>
                      </div>
                    </td>
                  </>
                ) : (
                  <>
                    <td>
                      <div style={{display:'flex', alignItems:'center', gap:6}}>
                        <span className={"badge badge-truncate " + estadoBadgeClass(p.EstadoVT, p.FechaUltimoEstado, p.Estado)}>{stripHtml(p.Estado) || "—"}</span>
                        {canWrite && <IconButton icon="edit" variant="edit" label="Editar Estado y Fecha Estado" onClick={e => { e.stopPropagation(); iniciarEdicionEstado(p); }} />}
                      </div>
                    </td>
                    <td>{fmtFechaDMA(p.FechaUltimoEstado) || "—"}</td>
                  </>
                )}
                <td><span className="obs-truncate">{stripHtml(p.Observaciones) || "—"}</span></td>
                <td>{p.LinkCarpeta ? <IconButton icon="open" variant="open" label="Abrir carpeta" href={p.LinkCarpeta} onClick={e => e.stopPropagation()} /> : "—"}</td>
                <td style={{whiteSpace:'nowrap'}}>
                  {/* En 2 filas de 3 (grid, no flex) — pedido explícito del
                      usuario 2026-09-10 al sumar el 6to ícono ("Buscar
                      último Word"), ya no cabían cómodos en una sola fila. */}
                  <div className="row-actions" style={{display:'grid', gridTemplateColumns:'repeat(3, auto)', gap:6}}>
                    <IconButton icon="view" variant="view" label="Ver proceso (solo consulta)" onClick={e => { e.stopPropagation(); onOpenProceso(p.id, {viewOnly:true}); }} />
                    {canWrite && <IconButton icon="edit" variant="edit" label="Editar proceso" onClick={e => { e.stopPropagation(); onOpenProceso(p.id, {viewOnly:false}); }} />}
                    <IconButton icon="pdf" variant="pdf" label="Descargar ficha en PDF" spinning={generandoPDF===p.id} onClick={e => { e.stopPropagation(); handleGenerarFicha(p); }} />
                    <IconButton icon="word" variant="word" label="Descargar Impulso Procesal en Word" spinning={generandoWord===p.id} onClick={e => { e.stopPropagation(); handleGenerarImpulsoWord(p); }} />
                    <IconButton icon="mail" variant="mail" label="Crear borrador de correo — Impulso Procesal al Despacho" spinning={generandoCorreo===p.id} onClick={e => { e.stopPropagation(); handleAbrirCorreoImpulso(p); }} />
                    <IconButton icon="search" variant="word" label="Buscar y abrir el último Word de la carpeta del proceso" spinning={buscandoWord===p.id} onClick={e => { e.stopPropagation(); handleBuscarUltimoWord(p); }} />
                  </div>
                </td>
              </tr>
            )) : (
              <tr><td colSpan={9}><div className="empty-state"><div className="mark" dangerouslySetInnerHTML={{__html: ICON_SVG}} />No se encontraron procesos con ese criterio.</div></td></tr>
            )}
          </tbody>
        </table>
      </TableScrollWrap>
    </div>
  );
}

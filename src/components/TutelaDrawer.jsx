import { useState, useEffect } from 'react';
import { FieldCard, RichTextEditor } from './FormFields';
import { IconTextButton } from './IconButton';
import { temasParaPrestacion, abogadosDisponibles, nombreAbogadoCanonico, urlCarpetaDeTutela, mensajeError } from '../lib/graph';
import { avisosDeGuardado, soloDigitos, hoyISO } from '../lib/tutelasSeguimiento';
import { calcularVencimientoDias } from '../lib/vencimientoTutela';
import { abrirEnRamaJudicial } from '../lib/ramaJudicial';
import { DEPARTAMENTOS_COLOMBIA, municipiosDe } from '../lib/colombiaGeo';
import { useEscapeToClose } from '../hooks/useEscapeToClose';
import { SI_NO, TIPO_VINCULACION_OPCIONES, PRESTACION_OPCIONES, TIPO_RESPUESTA_OPCIONES, ENTIDAD_DEFECTO, ENTIDAD_OPCIONES_TUTELAS, CLIENTE_OPCIONES_TUTELAS } from '../lib/borradorTutela';

// Campos que todavía no se sabe si son un select fijo en SharePoint (el
// formulario Access original los mostraba como desplegable, pero no
// conocemos las opciones reales) — quedan como texto libre por ahora. Solo
// los que ya tienen un criterio claro se dejan como select. Ver
// [[project_tutelas_modulo]] — a confirmar con el usuario antes de fijar
// opciones para Departamento/Ciudad.
// Las listas fijas (Sí/No, Tipo Vinculación, Prestación, Tipo Respuesta,
// Entidad y Cliente) viven en lib/borradorTutela.js — compartidas con el
// limpiador del borrador de LexIA para que ambos usen las mismas opciones.
// CORREGIDO 2026-09-21 (pedido explícito del usuario, tras el bug real de
// Cargo: "recuerda también incluir en todas las listas del portal... todos
// donde esté colaborador o abogado responsable") — antes era una lista fija
// de 3 nombres a mano, así que un abogado nuevo (ej. Miguel Torres) nunca
// aparecía acá aunque ya estuviera en Equipo MD. Ahora se arma en vivo con
// abogadosDisponibles (lib/graph.js) — mismo criterio ya usado y probado en
// Audiencias — así que cualquiera que se agregue a Equipo MD con un cargo
// de abogado aparece acá solo, sin tocar código.
// Nombre exacto histórico del valor por defecto — se mantiene como
// respaldo por si "Ariana" todavía no está en la lista dinámica de arriba
// (ej. en modo demo, donde el Cargo no está confirmado contra SharePoint).
const ABOGADO_RESPUESTA_DEFECTO = "Ariana Andrea Martín Mendoza";   // nombre completo (la otra forma, «Ariana Martin Mendoza», ya no sale en la lista)

const FIELDS = ["NoTutela", "MedidaCautelar",
  "Departamento", "Ciudad", "Proceso", "FechaNotificacion", "FechaVencimiento", "Prestacion", "TipoRespuesta",
  "AgenciaOficiosa", "Usuario", "NoIdentificacion", "Juzgado", "Correo", "Solicita"];

function emptyForm(tutela){
  const esNuevo = tutela.id == null;
  const initial = { Cliente: tutela.Cliente || "", Entidad: tutela.Entidad || (esNuevo ? ENTIDAD_DEFECTO : ""), TipoVinculacionEntidad: tutela.TipoVinculacionEntidad || "", Tema: tutela.Tema || "" };
  FIELDS.forEach(k => { initial[k] = tutela[k] || ""; });
  // "Fecha Notificación"/"Fecha Vencimiento" son columnas de Fecha y hora en
  // SharePoint (no Solo fecha) — Graph las devuelve con hora y "Z"
  // (ej. "2026-08-27T07:00:00Z"), que un <input type="date"> no reconoce y
  // muestra en blanco (confirmado por el usuario 2026-08-28, viendo el aviso
  // en la consola del navegador). Se recorta a los primeros 10 caracteres
  // ("yyyy-MM-dd") solo para MOSTRAR el campo; al guardar se sigue mandando
  // ese mismo formato corto, que SharePoint acepta igual para una columna de
  // Fecha y hora (queda con hora 00:00).
  initial.FechaNotificacion = (initial.FechaNotificacion || "").slice(0, 10);
  initial.FechaVencimiento = (initial.FechaVencimiento || "").slice(0, 10);
  // "Abogado Respuesta" arranca en Ariana Martin Mendoza para una tutela
  // nueva (pedido explícito del usuario) — una ya existente respeta lo que
  // tenga guardado, aunque venga vacío.
  initial.AbogadoRespuesta = nombreAbogadoCanonico(tutela.AbogadoRespuesta) || (esNuevo ? ABOGADO_RESPUESTA_DEFECTO : "");
  return initial;
}

export default function TutelaDrawer({
  tutela, temas, colaboradores, liveMode, onClose, onSave, onDelete,
  onCreateTema, onSaveTema, saving, canWrite = true,
  tutelas = [], procesos = [], config, notify, onAbrirProceso, onMarcarContestada,
}){
  const [form, setForm] = useState(null);
  const [showEditarTema, setShowEditarTema] = useState(false);
  const [nombreTema, setNombreTema] = useState("");
  // Avisos al guardar (no bloquean): la primera vez que se presiona «Guardar cambios» con avisos se muestran; si se vuelve a presionar con los mismos avisos, se guarda.
  const [avisosVistos, setAvisosVistos] = useState(null);   // { lista, clave } | null
  // Calculadora de vencimiento y «marcar como contestada» a mano
  const [calcAbierta, setCalcAbierta] = useState(false);
  const [calcDias, setCalcDias] = useState("");
  const [calcCalendario, setCalcCalendario] = useState(false);
  const [calcHora, setCalcHora] = useState("");
  const [fechaContest, setFechaContest] = useState(() => hoyISO());
  const [ocupado, setOcupado] = useState("");   // 'carpeta' | 'contestada'

  useEffect(() => {
    setForm(tutela ? emptyForm(tutela) : null);
    setShowEditarTema(false);
    setAvisosVistos(null); setCalcAbierta(false); setCalcDias(""); setCalcCalendario(false); setCalcHora(""); setFechaContest(hoyISO());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tutela]);

  useEscapeToClose(!!tutela, onClose);

  if(!tutela || !form) return null;

  function setField(key, value){ setForm(prev => ({...prev, [key]: value})); }

  const esNuevo = tutela.id == null;
  // "Tema" es un select dependiente de "Prestación" (corregido 2026-08-18 —
  // antes dependía de Tipo Vinculación Entidad): queda filtrado a los Temas
  // cuya Prestación Tema coincida con la Prestación elegida acá — mismo
  // criterio de selects dependientes que Tipo de Acción/Tipo de Proceso en
  // Procesos judiciales (ver temasParaPrestacion en graph.js).
  // Departamento / Ciudad — mismo criterio (lista oficial de Colombia).
  function setDepartamento(value){
    setForm(prev => {
      const next = {...prev, Departamento: value};
      if(prev.Ciudad && !municipiosDe(value).includes(prev.Ciudad)) next.Ciudad = "";
      return next;
    });
  }
  function setPrestacion(value){
    setForm(prev => {
      const next = {...prev, Prestacion: value};
      const validos = temasParaPrestacion(temas, value);
      if(prev.Tema && !validos.includes(prev.Tema)) next.Tema = "";
      return next;
    });
  }
  const temaActual = (temas||[]).find(t => t.Nombre === form.Tema && (t.PrestacionTema||"") === (form.Prestacion||"")) || null;

  function abrirEditarTema(){
    setNombreTema(temaActual?.Nombre || "");
    setShowEditarTema(v => !v);
  }
  async function handleGuardarTema(){
    if(!nombreTema.trim() || !form.Prestacion) return;
    if(temaActual){ await onSaveTema(temaActual.id, {Nombre: nombreTema.trim()}); }
    else { await onCreateTema({Nombre: nombreTema.trim(), PrestacionTema: form.Prestacion}); }
    setField('Tema', nombreTema.trim());
    setShowEditarTema(false);
  }

  function handleSave(){
    const lista = avisosDeGuardado(form, tutelas, tutela.id);
    const clave = lista.join('|');
    if(lista.length && (!avisosVistos || avisosVistos.clave !== clave)){ setAvisosVistos({ lista, clave }); return; }
    setAvisosVistos(null);
    onSave(form);
  }

  // Calculadora de vencimiento: días que dio el juez + notificación (+ hora en que el juzgado la envió) → fecha en días hábiles.
  const calc = calcAbierta ? calcularVencimientoDias(form.FechaNotificacion, calcDias, { calendario: calcCalendario, hhmm: calcHora }) : null;

  // Accesos rápidos
  const radicadoTutela = soloDigitos(form.Proceso).length === 23 ? soloDigitos(form.Proceso) : "";
  const procesoRelacionado = (() => {
    const num = String(form.Proceso || "").trim();
    if(!num) return null;
    const d = soloDigitos(num);
    return (procesos || []).find(p => (d.length === 23 && soloDigitos(p.NoCompleto).includes(d)) || (!!p.Radicado && String(p.Radicado).trim() === num)) || null;
  })();
  async function abrirCarpetaTutela(){
    if(!liveMode){ notify?.("En modo demo no se abre la carpeta: necesita la sesión real.", 'info'); return; }
    setOcupado('carpeta');
    try{
      const url = await urlCarpetaDeTutela(config?.TUTELAS_ONEDRIVE_CARPETA_URL, form.NoTutela);
      if(url) window.open(url, '_blank', 'noopener,noreferrer');
      else notify?.("Esta tutela todavía no tiene carpeta («" + form.NoTutela + " Tutela»): se crea cuando se lee el correo con LexIA.", 'info');
    }catch(err){ console.error(err); notify?.("No se pudo abrir la carpeta de la tutela: " + mensajeError(err), 'error'); }
    finally{ setOcupado(""); }
  }
  async function marcarContestada(){
    if(!onMarcarContestada || !tutela.id) return;
    setOcupado('contestada');
    try{
      const n = await onMarcarContestada([{ id: tutela.id, fecha: fechaContest || hoyISO() }], false);
      if(n) notify?.("Marcada como contestada el " + String(fechaContest || hoyISO()).split('-').reverse().join('-') + ".", 'success');
    }catch(err){ console.error(err); notify?.("No se pudo marcar como contestada: " + mensajeError(err), 'error'); }
    finally{ setOcupado(""); }
  }
  const yaContestada = String(tutela.Contestada || "").trim().toUpperCase() === 'SI';

  const clienteNombres = [...CLIENTE_OPCIONES_TUTELAS];
  if(form.Cliente && !clienteNombres.includes(form.Cliente)) clienteNombres.unshift(form.Cliente);
  const entidadOpciones = [...ENTIDAD_OPCIONES_TUTELAS];
  if(form.Entidad && !entidadOpciones.includes(form.Entidad)) entidadOpciones.unshift(form.Entidad);
  const tipoVinculacionOpciones = [...TIPO_VINCULACION_OPCIONES];
  if(form.TipoVinculacionEntidad && !tipoVinculacionOpciones.includes(form.TipoVinculacionEntidad)) tipoVinculacionOpciones.unshift(form.TipoVinculacionEntidad);
  const prestacionOpciones = [...PRESTACION_OPCIONES];
  if(form.Prestacion && !prestacionOpciones.includes(form.Prestacion)) prestacionOpciones.unshift(form.Prestacion);
  const tipoRespuestaOpciones = [...TIPO_RESPUESTA_OPCIONES];
  if(form.TipoRespuesta && !tipoRespuestaOpciones.includes(form.TipoRespuesta)) tipoRespuestaOpciones.unshift(form.TipoRespuesta);
  const abogadoRespuestaOpciones = abogadosDisponibles(colaboradores).map(c => c.Nombre);
  if(form.AbogadoRespuesta && !abogadoRespuestaOpciones.includes(form.AbogadoRespuesta)) abogadoRespuestaOpciones.unshift(form.AbogadoRespuesta);
  const temaOpciones = temasParaPrestacion(temas, form.Prestacion);
  if(form.Tema && !temaOpciones.includes(form.Tema)) temaOpciones.unshift(form.Tema);
  const departamentoOpciones = [...DEPARTAMENTOS_COLOMBIA];
  if(form.Departamento && !departamentoOpciones.includes(form.Departamento)) departamentoOpciones.unshift(form.Departamento);
  const ciudadOpciones = municipiosDe(form.Departamento);
  if(form.Ciudad && !ciudadOpciones.includes(form.Ciudad)) ciudadOpciones.unshift(form.Ciudad);

  return (
    <>
      <div id="tutela-overlay" className="active" onClick={onClose}></div>
      <div id="tutela-drawer" className="drawer-fullscreen active">
        <div className="drawer-head">
          <button className="drawer-back" onClick={onClose}>‹ Volver a Tutelas</button>
          <button className="drawer-close" onClick={onClose}>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M18 6L6 18M6 6l12 12"/></svg>
          </button>
          <div className="eyebrow">TUTELA</div>
          <h2>{esNuevo ? "Nueva tutela" : (form.NoTutela || "Sin número")}</h2>
        </div>
        <div className="drawer-body">
          <div className="field-section">
            <h4>Identificación</h4>
            <div className="field-card-grid">
              <FieldCard label="No. Tutela">
                <input type="text" value={form.NoTutela} onChange={e => setField('NoTutela', e.target.value)} readOnly={!canWrite} />
              </FieldCard>
              <FieldCard label="Entidad">
                <select value={form.Entidad} onChange={e => setField('Entidad', e.target.value)} disabled={!canWrite}>
                  <option value="">— seleccionar —</option>
                  {entidadOpciones.map(n => <option value={n} key={n}>{n}</option>)}
                </select>
              </FieldCard>
              <FieldCard label="Cliente" full>
                <select value={form.Cliente} onChange={e => setField('Cliente', e.target.value)} disabled={!canWrite}>
                  <option value="">— seleccionar cliente —</option>
                  {clienteNombres.map(n => <option value={n} key={n}>{n}</option>)}
                </select>
              </FieldCard>
              <FieldCard label="Tipo Vinculación Entidad">
                <select value={form.TipoVinculacionEntidad} onChange={e => setField('TipoVinculacionEntidad', e.target.value)} disabled={!canWrite}>
                  <option value="">— seleccionar —</option>
                  {tipoVinculacionOpciones.map(n => <option value={n} key={n}>{n}</option>)}
                </select>
              </FieldCard>
              <FieldCard label="Prestación">
                <select value={form.Prestacion} onChange={e => setPrestacion(e.target.value)} disabled={!canWrite}>
                  <option value="">— seleccionar —</option>
                  {prestacionOpciones.map(o => <option value={o} key={o}>{o}</option>)}
                </select>
              </FieldCard>
            </div>
          </div>

          <div className="field-section">
            <h4>Trámite</h4>
            <div className="field-card-grid">
              <FieldCard label="Departamento">
                <select value={form.Departamento} onChange={e => setDepartamento(e.target.value)} disabled={!canWrite}>
                  <option value="">— seleccionar —</option>
                  {departamentoOpciones.map(n => <option value={n} key={n}>{n}</option>)}
                </select>
              </FieldCard>
              <FieldCard label="Ciudad">
                <select value={form.Ciudad} onChange={e => setField('Ciudad', e.target.value)} disabled={!canWrite || !form.Departamento}>
                  <option value="">{form.Departamento ? "— seleccionar —" : "— elige primero el Departamento —"}</option>
                  {ciudadOpciones.map(n => <option value={n} key={n}>{n}</option>)}
                </select>
              </FieldCard>
              <FieldCard label="Juzgado">
                <input type="text" value={form.Juzgado} onChange={e => setField('Juzgado', e.target.value)} readOnly={!canWrite} />
              </FieldCard>
              <FieldCard label="Proceso">
                <input type="text" value={form.Proceso} onChange={e => setField('Proceso', e.target.value)} readOnly={!canWrite} />
              </FieldCard>
              <FieldCard label="Fecha Notificación">
                <input type="date" value={form.FechaNotificacion} onChange={e => setField('FechaNotificacion', e.target.value)} readOnly={!canWrite} />
              </FieldCard>
              <FieldCard label="Fecha Vencimiento">
                <input type="date" value={form.FechaVencimiento} onChange={e => setField('FechaVencimiento', e.target.value)} readOnly={!canWrite} />
              </FieldCard>
              {canWrite && (
                <FieldCard label="Calcular vencimiento" full>
                  <button type="button" className="clear-filters-link" onClick={() => setCalcAbierta(v => !v)} aria-expanded={calcAbierta}>{calcAbierta ? 'Ocultar la calculadora' : 'Calcular con los días que dio el juez'}</button>
                  {calcAbierta && (
                    <div style={{marginTop:10, padding:12, border:'1px solid var(--gris-linea)', borderRadius:8, background:'var(--gris-claro)', display:'grid', gap:10}}>
                      <div style={{display:'flex', gap:12, flexWrap:'wrap', alignItems:'flex-end'}}>
                        <label className="field" style={{margin:0}}>Días del término
                          <input type="number" min="1" max="60" value={calcDias} onChange={e => setCalcDias(e.target.value)} style={{width:110}} />
                        </label>
                        <label className="field" style={{margin:0}} title="Si el juzgado remitió la notificación después de las 5:00 p. m. o en un día no hábil, se entiende surtida el día hábil siguiente">Hora en que el juzgado la envió (opcional)
                          <input type="time" value={calcHora} onChange={e => setCalcHora(e.target.value)} />
                        </label>
                        <label style={{display:'inline-flex', gap:6, alignItems:'center'}}><input type="checkbox" checked={calcCalendario} onChange={e => setCalcCalendario(e.target.checked)} /> Días calendario (el juez lo dijo expresamente)</label>
                      </div>
                      <div className="rama-res-suave">{calc && calc.explicacion}</div>
                      <div><button type="button" className="btn-secondary" disabled={!calc || !calc.fecha} onClick={() => { setField('FechaVencimiento', calc.fecha); setCalcAbierta(false); }}>Usar {calc && calc.fecha ? calc.fecha.split('-').reverse().join('-') : 'esta fecha'} como vencimiento</button></div>
                    </div>
                  )}
                </FieldCard>
              )}
              <FieldCard label="Tipo Respuesta">
                <select value={form.TipoRespuesta} onChange={e => setField('TipoRespuesta', e.target.value)} disabled={!canWrite}>
                  <option value="">— seleccionar —</option>
                  {tipoRespuestaOpciones.map(o => <option value={o} key={o}>{o}</option>)}
                </select>
              </FieldCard>
              <FieldCard label="Abogado Respuesta">
                <select value={form.AbogadoRespuesta} onChange={e => setField('AbogadoRespuesta', e.target.value)} disabled={!canWrite}>
                  <option value="">— seleccionar —</option>
                  {abogadoRespuestaOpciones.map(o => <option value={o} key={o}>{o}</option>)}
                </select>
              </FieldCard>
              <FieldCard label="Tema" full>
                <div style={{display:'flex', gap:8, alignItems:'flex-start'}}>
                  <select value={form.Tema} onChange={e => setField('Tema', e.target.value)} disabled={!canWrite || !form.Prestacion} style={{flex:1}}>
                    <option value="">{form.Prestacion ? "— seleccionar —" : "— elige primero la Prestación —"}</option>
                    {temaOpciones.map(n => <option value={n} key={n}>{n}</option>)}
                  </select>
                  {canWrite && <IconTextButton icon="edit" variant="secondary" onClick={abrirEditarTema} disabled={!form.Prestacion}>Tema</IconTextButton>}
                </div>
                {showEditarTema && (
                  <div style={{marginTop:10, padding:12, border:'1px solid var(--gris-linea)', borderRadius:8, background:'var(--gris-claro)'}}>
                    {!form.Prestacion ? (
                      <div className="field-warning">Elige primero una Prestación.</div>
                    ) : (
                      <>
                        <div className="field"><label>{temaActual ? `Editar "${temaActual.Nombre}"` : `Nuevo tema para "${form.Prestacion}"`}</label><input type="text" value={nombreTema} onChange={e => setNombreTema(e.target.value)} /></div>
                        <div style={{marginTop:10, display:'flex', gap:8}}>
                          <IconTextButton icon="add" variant="primary" onClick={handleGuardarTema} disabled={saving}>{saving ? "Guardando…" : (temaActual ? "Guardar" : "Crear tema")}</IconTextButton>
                          <button type="button" className="btn-secondary" onClick={() => setShowEditarTema(false)} disabled={saving}>Cancelar</button>
                        </div>
                      </>
                    )}
                  </div>
                )}
              </FieldCard>
              <FieldCard label="Medida Cautelar">
                <select value={form.MedidaCautelar} onChange={e => setField('MedidaCautelar', e.target.value)} disabled={!canWrite}>
                  <option value="">— seleccionar —</option>
                  {SI_NO.map(o => <option value={o} key={o}>{o}</option>)}
                </select>
              </FieldCard>
              <FieldCard label="Agencia oficiosa">
                <select value={form.AgenciaOficiosa} onChange={e => setField('AgenciaOficiosa', e.target.value)} disabled={!canWrite}>
                  <option value="">— seleccionar —</option>
                  {SI_NO.map(o => <option value={o} key={o}>{o}</option>)}
                </select>
              </FieldCard>
            </div>
          </div>

          {!esNuevo && (
            <div className="field-section">
              <h4>Accesos rápidos</h4>
              <div style={{display:'flex', gap:10, flexWrap:'wrap', alignItems:'center'}}>
                <button type="button" className="btn-secondary" onClick={abrirCarpetaTutela} disabled={ocupado === 'carpeta' || !form.NoTutela} title="Abre la carpeta de esta tutela en OneDrive (el correo, la tutela, los anexos y la lectura de LexIA)">{ocupado === 'carpeta' ? 'Buscando…' : 'Carpeta de la tutela'}</button>
                <button type="button" className="btn-secondary" onClick={() => { onClose(); onAbrirProceso?.(procesoRelacionado.id); }} disabled={!procesoRelacionado || !onAbrirProceso} title={procesoRelacionado ? 'Abre el proceso ' + (procesoRelacionado.Radicado || '') + ' en Procesos judiciales' : 'El campo «Proceso» no coincide con ningún proceso de Procesos judiciales'}>Abrir el proceso{procesoRelacionado && procesoRelacionado.Radicado ? ' ' + procesoRelacionado.Radicado : ''}</button>
                <button type="button" className="btn-secondary" onClick={() => abrirEnRamaJudicial({ NoCompleto: radicadoTutela }, notify)} disabled={!radicadoTutela} title={radicadoTutela ? 'Abre la consulta de procesos de la Rama Judicial y copia el radicado' : 'Escriba el número de 23 dígitos en «Proceso» para consultarlo en la Rama'}>Consultar en la Rama</button>
              </div>
              {canWrite && (
                <div style={{marginTop:12, display:'flex', gap:10, flexWrap:'wrap', alignItems:'center'}}>
                  {yaContestada
                    ? <span className="badge badge-verde">Contestada{tutela.FechaContestacion ? ' el ' + String(tutela.FechaContestacion).slice(0, 10).split('-').reverse().join('-') : ''}</span>
                    : <>
                        <label style={{display:'inline-flex', gap:6, alignItems:'center'}}>Contestada el <input type="date" value={fechaContest} onChange={e => setFechaContest(e.target.value)} /></label>
                        <button type="button" className="btn-secondary" onClick={marcarContestada} disabled={ocupado === 'contestada' || !onMarcarContestada} title="Para cuando la contestación salió por otro número o buzón y el portal no la reconoció: queda guardada como contestada, con esa fecha">{ocupado === 'contestada' ? 'Guardando…' : 'Marcar como contestada'}</button>
                      </>}
                </div>
              )}
            </div>
          )}

          <div className="field-section">
            <h4>Enlaces y contacto</h4>
            <div className="field-card-grid">
              <FieldCard label="Usuario">
                <input type="text" value={form.Usuario} onChange={e => setField('Usuario', e.target.value)} readOnly={!canWrite} />
              </FieldCard>
              <FieldCard label="No. Identificación">
                <input type="text" value={form.NoIdentificacion} onChange={e => setField('NoIdentificacion', e.target.value)} readOnly={!canWrite} />
              </FieldCard>
              <FieldCard label="Correo">
                <input type="text" value={form.Correo} onChange={e => setField('Correo', e.target.value)} readOnly={!canWrite} />
              </FieldCard>
            </div>
          </div>

          <div className="field-section">
            <h4>Solicita</h4>
            <div className="field-card-grid">
              <FieldCard label="Solicita" full>
                <RichTextEditor value={form.Solicita} onChange={v => setField('Solicita', v)} readOnly={!canWrite} />
              </FieldCard>
            </div>
          </div>
        </div>
        <div className="drawer-foot" style={{flexWrap:"wrap"}}>
          {canWrite && avisosVistos && (
            <div className="field-warning" role="alert" style={{flexBasis:'100%', margin:'0 0 8px'}}>
              <strong>Revise antes de guardar:</strong>
              <ul style={{margin:'4px 0 6px 18px', padding:0}}>{avisosVistos.lista.map(a => <li key={a}>{a}</li>)}</ul>
              <span>Si está bien así, presione «Guardar cambios» otra vez; si no, corrija el dato.</span>
            </div>
          )}
          {canWrite ? (
            <>
              <button className="btn-primary" onClick={handleSave} disabled={saving}>
                {saving && <span className="btn-spinner" />}{saving ? "Guardando…" : "Guardar cambios"}
              </button>
              {!esNuevo && onDelete && (
                <button type="button" className="btn-secondary" onClick={() => onDelete(tutela.id)} disabled={saving}>Eliminar</button>
              )}
              <button className="btn-secondary" onClick={onClose} disabled={saving}>Cancelar</button>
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

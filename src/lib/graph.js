import { seleccionarAdjuntosParaLexIA } from './adjuntosLexIA';
import firmaArianaUrl from '../assets/Firma Ariana.jpg';
import firmaSoporteUrl from '../assets/Firma Soporte Sergio.jpg';
import firmaGerenciaUrl from '../assets/Firma Gerencia Monica.png';

// Estado de MSAL vive fuera de React (no es UI, solo la sesión del SDK).
let msalInstance = null;
let account = null;

export function getAccount(){ return account; }

export function initMsal(config){
  if(msalInstance) return msalInstance;
  if(!window.msal || !config.CLIENT_ID || !config.TENANT_ID) return null;
  msalInstance = new window.msal.PublicClientApplication({
    auth:{
      clientId: config.CLIENT_ID,
      authority: `https://login.microsoftonline.com/${config.TENANT_ID}`,
      redirectUri: window.location.href.split('#')[0].split('?')[0],
    },
    cache:{ cacheLocation:"sessionStorage" }
  });
  return msalInstance;
}

// Antes se usaba loginPopup — se cambió a loginRedirect (navega la página
// completa a Microsoft y de vuelta) porque el popup se quedaba pegado en
// una pestaña en blanco mostrando el código de autenticación en la URL sin
// cerrarse solo (falla conocida de MSAL con popups cuando el navegador
// bloquea el acceso a window.opener, o cuando el navegador/una extensión
// abre el popup como pestaña normal en vez de ventana emergente).
// loginRedirect evita ese problema de raíz al no depender de un popup.

// Inicia sesión: navega la página completa a Microsoft. No hay nada que
// esperar aquí — la página se recarga y completeSignInFromRedirect() más
// abajo procesa el resultado en el siguiente arranque de la app.
export function beginSignIn(config){
  if(!config.CLIENT_ID || !config.TENANT_ID){
    throw new Error("Falta configurar Client ID y Tenant ID.");
  }
  if(!msalInstance) initMsal(config);
  if(!msalInstance){
    throw new Error("No se pudo cargar la librería de inicio de sesión de Microsoft (MSAL). Verifica tu conexión a internet, y recarga la página.");
  }
  // "select_account" para que, si Microsoft ya tiene varias cuentas en el
  // navegador, siempre se pueda elegir con cuál entrar en vez de reusar la
  // última en silencio.
  return msalInstance.loginRedirect({ scopes:["User.Read","Sites.ReadWrite.All"], prompt:"select_account" });
}

// Se llama una sola vez al arrancar la app. Si la URL trae la respuesta de
// Microsoft (porque venimos de un beginSignIn()), la procesa y devuelve la
// cuenta. Si no hay nada que procesar, revisa si ya hay una cuenta en la
// caché de esta pestaña (por ejemplo, al recargar la página estando ya
// conectado) para no pedir inicio de sesión de nuevo sin necesidad.
export async function completeSignInFromRedirect(config){
  if(!msalInstance) initMsal(config);
  if(!msalInstance) return null;
  const result = await msalInstance.handleRedirectPromise();
  if(result && result.account){
    account = result.account;
    msalInstance.setActiveAccount(account);
    return account;
  }
  const cuentas = msalInstance.getAllAccounts();
  if(cuentas && cuentas.length){
    account = cuentas[0];
    msalInstance.setActiveAccount(account);
  }
  return account;
}

export function clearSession(){
  account = null;
}

async function getGraphToken(){
  const res = await msalInstance.acquireTokenSilent({ scopes:["Sites.ReadWrite.All"], account });
  return res.accessToken;
}

// Token para crear/leer correo (Mail.ReadWrite) — a propósito NUNCA se pide
// junto con Sites.ReadWrite.All en beginSignIn()/getGraphToken(): agregar un
// permiso nuevo ahí rompería el inicio de sesión de TODO el mundo hasta que
// el permiso quede aprobado en Azure AD (Entra) por un administrador. En vez
// de eso, este permiso se pide de forma aislada, solo la primera vez que se
// usa alguna función de correo (ver crearBorradorCorreo) — si ya está
// aprobado en Azure AD pero el usuario nunca lo consintió en esta cuenta,
// acquireTokenSilent falla y se reintenta una sola vez con un popup chiquito
// (NO loginRedirect — no hace falta navegar toda la página solo para un
// permiso adicional). Si el permiso ni siquiera existe todavía en el
// registro de la app, esto sigue fallando y quien llama debe caer de vuelta
// al método anterior (mailto + copiar tabla al portapapeles).
// Buzón COMPARTIDO (Tutelas@): para quien no es el dueño, Microsoft puede exigir el permiso «Mail.ReadWrite.Shared» además de «Mail.ReadWrite» (si no, responde 403 «Access is denied»
// aunque la persona tenga acceso total al buzón en Exchange: caso de Gerencia@, 2026-10-21). Por eso no se pide siempre (a quien ya funciona no se le cambia nada): solo cuando una
// lectura del buzón responde 403 se activa este permiso (se recuerda en este navegador) y se reintenta; la primera vez Microsoft muestra una ventanita para aceptarlo.
const CLAVE_MAIL_COMPARTIDO = 'lexara-mail-compartido';
let mailCompartido = false;
try{ mailCompartido = localStorage.getItem(CLAVE_MAIL_COMPARTIDO) === '1'; }catch(e){ /* sin almacenamiento */ }
function usarPermisoCorreoCompartido(){
  mailCompartido = true;
  try{ localStorage.setItem(CLAVE_MAIL_COMPARTIDO, '1'); }catch(e){ /* sin almacenamiento */ }
}
async function getMailToken(silencioso){
  const scopes = mailCompartido ? ["Mail.ReadWrite", "Mail.ReadWrite.Shared"] : ["Mail.ReadWrite"];
  try{
    const res = await msalInstance.acquireTokenSilent({ scopes, account });
    return res.accessToken;
  }catch(err){
    if(silencioso) throw err;   // revisión automática: sin ventanita; si falta el permiso, queda el botón manual
    const res = await msalInstance.acquireTokenPopup({ scopes });
    return res.accessToken;
  }
}

// Token para crear/mover/borrar eventos de calendario (Calendars.ReadWrite) —
// agregado 2026-09-13 para "Audiencias Términos" (Informes > Procesos
// Judiciales): mismo criterio aislado que getMailToken de arriba, nunca junto
// a Sites.ReadWrite.All en beginSignIn()/getGraphToken().
async function getCalendarToken(){
  const scopes = ["Calendars.ReadWrite"];
  try{
    const res = await msalInstance.acquireTokenSilent({ scopes, account });
    return res.accessToken;
  }catch(err){
    const res = await msalInstance.acquireTokenPopup({ scopes });
    return res.accessToken;
  }
}

async function graphFetchCalendar(path, opts){
  const token = await getCalendarToken();
  const res = await fetch(path.startsWith('http') ? path : `https://graph.microsoft.com/v1.0${path}`, {
    ...opts,
    headers:{ Authorization:`Bearer ${token}`, "Content-Type":"application/json", ...(opts&&opts.headers||{}) }
  });
  if(!res.ok){
    const body = await res.text();
    throw new Error(`Graph ${res.status}: ${body.substring(0,300)}`);
  }
  return res.status===204 ? null : res.json();
}

// Cada evento creado desde acá se marca con un texto escondido al final de
// sus notas (ej: "LEXARA-MARCA:audiencia:14") — así se puede encontrar el
// evento ya creado la próxima vez (para moverlo o borrarlo) sin depender de
// guardar su ID en ningún lado.
//
// ANTES (2026-09-13 a 2026-09-15) esto se hacía con una "propiedad extendida"
// de Microsoft Graph (singleValueExtendedProperties) — la forma que
// Microsoft documenta para este caso. Se abandonó tras 2 intentos fallidos en
// producción: el usuario confirmó con la consola real del navegador que esa
// propiedad JAMÁS quedaba guardada en su cuenta/calendario — ni mandándola
// junto con el resto de campos del evento, ni con un PATCH aparte dedicado
// solo a ella (probablemente una restricción del permiso/calendario
// compartido que tiene esa cuenta, no algo que se pueda arreglar desde acá).
// Las notas del evento SÍ se guardan y se leen bien (confirmado: el asunto y
// la fecha de cada evento sí llegan correctos), así que ahí es donde ahora
// vive la marca.
function marcaTextoOculto(marca){ return `LEXARA-MARCA:${marca}`; }
function extraerMarcaDeNotas(contenido){
  const m = /LEXARA-MARCA:([a-zA-Z0-9_-]+:[a-zA-Z0-9_-]+)/.exec(String(contenido || ""));
  return m ? m[1] : null;
}

// A dónde se crean los eventos — depende de qué es exactamente el calendario
// "MD ABOGADOS SAS": el usuario decidió 2026-09-13 crear uno NUEVO, adicional
// (no el calendario principal) dentro del propio buzón de
// Soporte@lexaraabogados.com (la misma cuenta que usa la app), y compartirlo
// desde ahí con el resto de cuentas del equipo — 'secundario' es ese caso:
// se busca por NOMBRE (no hace falta ningún ID técnico que copiar de
// Outlook) entre los calendarios de "/me" (quien inició sesión), con caché
// para no repetir la búsqueda en cada evento. 'personal'/'buzon'/'grupo`
// quedan disponibles por si el enfoque cambia más adelante. Mientras
// config.CALENDARIO_AUDIENCIAS_TERMINOS siga en null,
// sincronizarEventoCalendario/eliminarEventoCalendario no hacen nada (no
// truena, solo no sincroniza).
const calendarioSecundarioCache = new Map();
async function pathCalendario(config){
  const cal = config.CALENDARIO_AUDIENCIAS_TERMINOS;
  if(!cal || !cal.tipo) return null;
  if(cal.tipo === 'personal') return '/me/calendar';
  if(cal.tipo === 'buzon' && cal.correo) return `/users/${encodeURIComponent(cal.correo)}/calendar`;
  if(cal.tipo === 'grupo' && cal.id) return `/groups/${cal.id}/calendar`;
  if(cal.tipo === 'secundario' && cal.nombreCalendario){
    const clave = cal.nombreCalendario.trim().toLowerCase();
    if(calendarioSecundarioCache.has(clave)) return `/me/calendars/${calendarioSecundarioCache.get(clave)}`;
    const res = await graphFetchCalendar(`/me/calendars?$select=id,name,owner`);
    const todos = res?.value || [];
    const coincidencias = todos.filter(c => (c.name||'').trim().toLowerCase() === clave);
    // Diagnóstico (2026-09-15) — el usuario reportó que la búsqueda de
    // eventos revisa 0 eventos aunque hay varios visibles en Outlook; esto
    // deja ver en la consola (F12) exactamente qué calendario(s) tiene la
    // cuenta que inició sesión y cuál se está usando, para descartar que
    // haya 2 calendarios con el mismo nombre (uno vacío) o que la cuenta
    // conectada no sea la esperada.
    console.info(`[Lexara][calendario] Cuenta conectada: "${account?.username || '(desconocida)'}" — tiene ${todos.length} calendario(s): ${todos.map(c => `"${c.name}"`).join(', ')}. Coincidencia(s) con "${cal.nombreCalendario}": ${coincidencias.length} → ${coincidencias.map(c => c.id).join(', ') || '(ninguna)'}.`);
    const encontrado = coincidencias[0];
    if(!encontrado) throw new Error(`No se encontró ningún calendario llamado "${cal.nombreCalendario}" en la cuenta que inició sesión.`);
    calendarioSecundarioCache.set(clave, encontrado.id);
    return `/me/calendars/${encontrado.id}`;
  }
  return null;
}

async function buscarEventoAudienciaTermino(config, marca){
  const base = await pathCalendario(config);
  if(!base) return null;
  let url = `${base}/events?$select=id,subject,body&$top=250`;
  let totalEventos = 0;
  for(let pagina = 0; pagina < 20 && url; pagina++){
    const res = await graphFetchCalendar(url);
    const eventos = res?.value || [];
    totalEventos += eventos.length;
    const encontrado = eventos.find(ev => extraerMarcaDeNotas(ev.body?.content) === marca);
    if(encontrado){
      console.info(`[Lexara][calendario] Buscando "${marca}": encontrado en el evento "${encontrado.subject}" (revisados ${totalEventos} eventos).`);
      return encontrado;
    }
    url = res?.["@odata.nextLink"] || null;
  }
  console.info(`[Lexara][calendario] Buscando "${marca}": NO encontrado — se revisaron ${totalEventos} evento(s).`);
  return null;
}

// Trae los eventos "personalizados" (creados desde "+ Otro evento" en el
// mini calendario) del mes indicado — pedido explícito del usuario
// 2026-09-22: "en la descripción del día colocar el evento otros también
// colocar el color en cabecera del calendario Otros". Antes esos eventos
// eran de una sola vía (se creaban en Outlook y la app nunca los volvía a
// leer) — usa calendarView (en vez de paginar /events como
// buscarEventoAudienciaTermino) porque ya filtra por rango de fechas del
// lado de Graph, más liviano para consultarlo cada vez que se abre el
// calendario o se cambia de mes. Un día de margen a cada lado del mes por
// si la zona horaria corre algún evento límite al día siguiente/anterior.
export async function listarEventosPersonalizadosDelMes(config, anio, mes){
  const base = await pathCalendario(config);
  if(!base) return [];
  const zonaHoraria = "SA Pacific Standard Time";
  const inicio = new Date(anio, mes, 1); inicio.setDate(inicio.getDate()-1);
  const fin = new Date(anio, mes+1, 1); fin.setDate(fin.getDate()+1);
  const fmt = d => `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}T00:00:00`;
  let url = `${base}/calendarView?startDateTime=${fmt(inicio)}&endDateTime=${fmt(fin)}&$select=subject,start,isAllDay,body&$top=250`;
  const resultado = [];
  for(let pagina = 0; pagina < 10 && url; pagina++){
    const res = await graphFetchCalendar(url, { headers: { Prefer: `outlook.timezone="${zonaHoraria}"` } });
    const eventos = res?.value || [];
    eventos.forEach(ev => {
      const marca = extraerMarcaDeNotas(ev.body?.content);
      if(marca && marca.startsWith('personalizado:')){
        // `hora` (2026-09-22, pedido explícito del usuario: "por favor le
        // incluyes la hora") — solo si el evento tiene hora puntual (no es
        // de día completo); de un "2026-09-25T09:00:00" se saca "09:00".
        const hora = !ev.isAllDay ? String(ev.start?.dateTime||'').slice(11,16) : null;
        resultado.push({ id: marca, fecha: String(ev.start?.dateTime||'').slice(0,10), asunto: ev.subject || '', hora });
      }
    });
    url = res?.["@odata.nextLink"] || null;
  }
  return resultado;
}

// Lo mismo que listarEventosPersonalizadosDelMes pero para un rango de fechas cualquiera (AAAA-MM-DD a AAAA-MM-DD): se usa para buscar en el calendario los días marcados como «Día de la Rama Judicial».
export async function listarEventosPersonalizadosRango(config, desdeISO, hastaISO){
  const base = await pathCalendario(config);
  if(!base) return [];
  const zonaHoraria = "SA Pacific Standard Time";
  let url = `${base}/calendarView?startDateTime=${desdeISO}T00:00:00&endDateTime=${hastaISO}T00:00:00&$select=subject,start,isAllDay,body&$top=250`;
  const resultado = [];
  for(let pagina = 0; pagina < 20 && url; pagina++){
    const res = await graphFetchCalendar(url, { headers: { Prefer: `outlook.timezone="${zonaHoraria}"` } });
    (res?.value || []).forEach(ev => {
      const marca = extraerMarcaDeNotas(ev.body?.content);
      if(marca && marca.startsWith('personalizado:')) resultado.push({ id: marca, fecha: String(ev.start?.dateTime||'').slice(0,10), asunto: ev.subject || '', hora: !ev.isAllDay ? String(ev.start?.dateTime||'').slice(11,16) : null });
    });
    url = res?.["@odata.nextLink"] || null;
  }
  return resultado;
}

function sumarDiasISO(fechaISO, dias){
  const [y,m,d] = String(fechaISO).slice(0,10).split('-').map(Number);
  const date = new Date(y, m-1, d + dias);
  return `${date.getFullYear()}-${String(date.getMonth()+1).padStart(2,'0')}-${String(date.getDate()).padStart(2,'0')}`;
}

// Crea el evento de calendario de una Audiencia o Término, o lo actualiza en
// el mismo lugar si ya existía (nunca lo duplica) — pedido explícito del
// usuario 2026-09-13: "que se modifica la fecha en la app se modifique en el
// calendario". Una Audiencia trae hora puntual (evento de 1 hora); un
// Término es un vencimiento, se agenda como evento de día completo.
// `horaFinHHMM` (2026-09-22, pedido explícito del usuario: "cuando sea otro
// tipo de evento colocar hora de finalización") — solo aplica al evento
// "personalizado" con hora puntual (Audiencia/Término nunca la mandan: la
// Audiencia siempre es de 1 hora fija, y el Término es de día completo).
// Sin hora de finalización, se mantiene el comportamiento de siempre
// (+1 hora desde el inicio, mismo día).
export async function sincronizarEventoCalendario(config, { tipo, id, asunto, fechaISO, horaHHMM, horaFinHHMM, notas }){
  if(!config.CALENDARIO_AUDIENCIAS_TERMINOS || !fechaISO) return null; // calendario todavía no configurado, o sin fecha — no hace nada
  const base = await pathCalendario(config);
  if(!base) return null;
  const marca = `${tipo}:${id}`;
  const zonaHoraria = "SA Pacific Standard Time"; // Bogotá, nombre de zona horaria de Windows que usa Graph
  let body;
  if(horaHHMM){
    const [h,m] = horaHHMM.split(':').map(Number);
    const finHora = String(((h||0)+1) % 24).padStart(2,'0');
    body = {
      subject: asunto, isAllDay:false,
      start:{ dateTime:`${fechaISO}T${horaHHMM}:00`, timeZone: zonaHoraria },
      end: horaFinHHMM
        ? { dateTime:`${fechaISO}T${horaFinHHMM}:00`, timeZone: zonaHoraria }
        : { dateTime:`${fechaISO}T${finHora}:${String(m||0).padStart(2,'0')}:00`, timeZone: zonaHoraria },
    };
  } else {
    body = {
      subject: asunto, isAllDay:true,
      start:{ dateTime:`${fechaISO}T00:00:00`, timeZone: zonaHoraria },
      end:{ dateTime:`${sumarDiasISO(fechaISO,1)}T00:00:00`, timeZone: zonaHoraria },
    };
  }
  // La marca queda escondida al final de las notas del evento (ver comentario
  // grande arriba de marcaTextoOculto) — si el usuario ya había escrito algo
  // en "notas", se conserva antes de la marca.
  body.body = { contentType:"Text", content: (notas ? notas + "\n\n" : "") + marcaTextoOculto(marca) };

  const existente = await buscarEventoAudienciaTermino(config, marca);
  const resultado = existente
    ? await graphFetchCalendar(`${base}/events/${existente.id}`, { method:"PATCH", body: JSON.stringify(body) })
    : await graphFetchCalendar(`${base}/events`, { method:"POST", body: JSON.stringify(body) });
  console.info(`[Lexara][calendario] ${existente ? 'Actualizado' : 'Creado'} el evento de "${marca}" (id ${resultado?.id || existente?.id}).`);
  return resultado;
}

export async function eliminarEventoCalendario(config, { tipo, id }){
  if(!config.CALENDARIO_AUDIENCIAS_TERMINOS) return null;
  const base = await pathCalendario(config);
  if(!base) return null;
  const existente = await buscarEventoAudienciaTermino(config, `${tipo}:${id}`);
  if(!existente) return null;
  return graphFetchCalendar(`${base}/events/${existente.id}`, { method:"DELETE" });
}

// Crea un borrador de correo DIRECTO en el buzón de Outlook del usuario que
// inició sesión (vía Microsoft Graph, POST /me/messages) — con el cuerpo en
// HTML real (tablas con color) y el PDF ya adjunto, sin que el usuario tenga
// que pegar ni adjuntar nada a mano. Requiere el permiso delegado
// "Mail.ReadWrite" aprobado en Azure AD (Entra) — si no está aprobado
// todavía, esto lanza y quien llama debe caer de vuelta al método anterior
// (mailto + copiar tabla al portapapeles), ver informeTutelas.js.
// Devuelve el mensaje creado por Graph — su campo `webLink` abre ese
// borrador exacto en Outlook en la Web, ya con todo listo para revisar y
// darle Enviar (mismo criterio que `.Display` en la macro de Access
// original, que mostraba el borrador en vez de enviarlo directo).
// `buzon` (2026-10-21, pedido del usuario): el correo en cuyo buzón se crea el borrador (p. ej. Tutelas@lexaraabogados.com para todo lo de Tutelas); sin él, el del usuario que inició sesión.
export async function crearBorradorCorreo({ to, cc, subject, htmlBody, adjuntoNombre, adjuntoBase64, categorias, buzon }){
  const token = await getMailToken();
  // Si el buzón pedido es el de quien entró, se usa /me (el camino normal de su propio buzón) en vez de /users/{correo}.
  const esPropio = !buzon || String(buzon).trim().toLowerCase() === cuentaDelPortal();
  const raizBuzon = esPropio ? 'https://graph.microsoft.com/v1.0/me' : `https://graph.microsoft.com/v1.0/users/${encodeURIComponent(buzon)}`;
  const body = {
    subject,
    ...(categorias && categorias.length ? { categories: categorias } : {}),
    body: { contentType: "HTML", content: htmlBody },
    // `to` puede ser un solo correo o una lista (la solicitud de pruebas va a varias áreas).
    toRecipients: (Array.isArray(to) ? to : [to]).filter(Boolean).map(correo => ({ emailAddress: { address: correo } })),
    ccRecipients: (cc||[]).map(correo => ({ emailAddress: { address: correo } })),
    attachments: adjuntoBase64 ? [{
      "@odata.type": "#microsoft.graph.fileAttachment",
      name: adjuntoNombre,
      contentType: "application/pdf",
      contentBytes: adjuntoBase64,
    }] : [],
  };
  // POST directo a la carpeta "drafts" (nombre bien-conocido de Graph,
  // resuelve solo al ID real de esa carpeta en esta cuenta) en vez del
  // endpoint genérico /me/messages — que por documentación de Microsoft
  // debería crear el borrador en Drafts igual, pero en la práctica el
  // usuario confirmó en vivo (2026-08-25) que el borrador ni siquiera
  // aparecía en Borradores después de un F5 — así que se apunta explícito a
  // esa carpeta, sin dejarlo a un comportamiento por defecto que en esta
  // cuenta no se estaba cumpliendo.
  const res = await fetch(`${raizBuzon}/mailFolders/drafts/messages`, {
    method: "POST",
    headers: { Authorization:`Bearer ${token}`, "Content-Type":"application/json" },
    body: JSON.stringify(body),
  });
  if(!res.ok){
    const errBody = await res.text();
    throw new Error(`Graph ${res.status}: ${errBody.substring(0,300)}`);
  }
  const mensaje = await res.json();

  // El "webLink" de un mensaje recién creado por Graph seguía mostrando "es
  // posible que este mensaje se haya movido o eliminado" en Outlook — ni
  // esperando un tiempo fijo (primer intento, 2026-08-24) ni confirmando con
  // un GET repetido que el mensaje ya se puede leer por Graph (segundo
  // intento, 2026-08-25 — el GET SÍ confirmaba que el mensaje existe, pero
  // Outlook igual no podía abrir ESE enlace puntual) resolvió el problema.
  // Tercer intento (abrir la carpeta completa en vez del mensaje puntual)
  // TAMPOCO bastó — el usuario confirmó que ni con F5 aparecía ahí. Se arma
  // igual la URL de la carpeta (para cuando sí funcione) tomando el dominio
  // real del propio `webLink`, y ADEMÁS se busca en qué carpeta quedó
  // REALMENTE el mensaje (`parentFolderId` → nombre real de la carpeta) para
  // poder confirmarlo con datos reales en vez de seguir adivinando.
  let carpetaBorradores = null;
  try{ carpetaBorradores = new URL(mensaje.webLink).origin + (buzon ? '/mail/' + encodeURIComponent(buzon) + '/drafts' : '/mail/drafts'); }catch(err){ /* si el webLink viene raro, se ignora */ }
  let carpetaReal = null;
  try{
    const detalle = await fetch(`${raizBuzon}/messages/${mensaje.id}?$select=parentFolderId`, {
      headers: { Authorization:`Bearer ${token}` },
    });
    if(detalle.ok){
      const { parentFolderId } = await detalle.json();
      const folderRes = await fetch(`${raizBuzon}/mailFolders/${parentFolderId}?$select=displayName`, {
        headers: { Authorization:`Bearer ${token}` },
      });
      if(folderRes.ok) carpetaReal = (await folderRes.json()).displayName;
    }
  }catch(err){ /* diagnóstico best-effort — no debe romper la creación del borrador */ }
  return { ...mensaje, carpetaBorradores, carpetaReal };
}

// ---------------------------------------------------------------------------
// Envío AUTOMÁTICO y diferido de correos (2026-10-29, felicitaciones de cumpleaños a las 7:00 a. m. desde Soporte@). Exchange guarda el mensaje en la Bandeja de
// salida y lo entrega a la hora indicada en la propiedad «PidTagDeferredSendTime» (SystemTime 0x3FEF), aunque el portal ya esté cerrado.
// Pide un permiso APARTE, Mail.Send (delegado), que hay que agregar y aprobar en Azure (Entra): nunca se junta con Mail.ReadWrite.
// ---------------------------------------------------------------------------
async function getMailSendToken(){
  const scopes = ["Mail.Send"];
  try{
    const res = await msalInstance.acquireTokenSilent({ scopes, account });
    return res.accessToken;
  }catch(err){
    const res = await msalInstance.acquireTokenPopup({ scopes });
    return res.accessToken;
  }
}
export function cuentaDelPortal(){ return String(account?.username || '').toLowerCase(); }

// Envía YA un correo desde la cuenta con la que se entró (p. ej. la solicitud de vacaciones, 2026-10-29). `to`/`cc` son arreglos de correos; sin duplicados.
// Queda copia en Enviados. Mismo permiso Mail.Send que las felicitaciones.
// `desde` (opcional): buzón desde el que sale el correo cuando NO es el de quien entró (p. ej. las novedades de nómina siempre salen de Soporte@, 2026-10-29). Para eso Microsoft
// pide el permiso «Mail.Send.Shared» (se agrega y aprueba en Azure) y que quien envía tenga «Enviar como» sobre ese buzón en Exchange.
async function getMailSendSharedToken(){
  const scopes = ["Mail.Send", "Mail.Send.Shared"];
  try{
    const res = await msalInstance.acquireTokenSilent({ scopes, account });
    return res.accessToken;
  }catch(err){
    const res = await msalInstance.acquireTokenPopup({ scopes });
    return res.accessToken;
  }
}
// `imagenes` (opcional): imágenes en línea [{ nombre, cid, base64, contentType }] (p. ej. la firma), referenciadas en el cuerpo con cid:.
// `adjuntos` (opcional): archivos adjuntos normales [{ nombre, contentType, base64 }] (p. ej. el Excel y el HTML de gastos).
export async function enviarCorreoDirecto({ to, cc, subject, htmlBody, categorias, desde, imagenes, adjuntos }){
  const ajeno = !!desde && String(desde).trim().toLowerCase() !== cuentaDelPortal();
  const token = ajeno ? await getMailSendSharedToken() : await getMailSendToken();
  const raiz = ajeno ? `https://graph.microsoft.com/v1.0/users/${encodeURIComponent(String(desde).trim())}` : 'https://graph.microsoft.com/v1.0/me';
  const aDirecciones = lista => (lista || []).map(a => String(a || '').trim()).filter(Boolean);
  const para = [...new Set(aDirecciones(to).map(a => a.toLowerCase()))];
  const copia = [...new Set(aDirecciones(cc).map(a => a.toLowerCase()))].filter(a => !para.includes(a));
  // Con adjuntos pesados (p. ej. los PDF de las órdenes de compra) el envío directo supera el límite de ~4 MB de una sola petición: se crea el mensaje, se adjunta cada archivo
  // por separado y se envía (mismo camino de programarCorreoDiferido).
  const pesoBase64 = [...(imagenes || []), ...(adjuntos || [])].reduce((s, a) => s + String(a.base64 || '').length, 0);
  if(pesoBase64 > 2500000){
    let tokenBorrador = await getMailToken();
    let cabeceras = { Authorization: `Bearer ${tokenBorrador}`, 'Content-Type': 'application/json' };
    const crear = () => fetch(`${raiz}/messages`, {
      method: 'POST', headers: cabeceras,
      body: JSON.stringify({
        subject, body: { contentType: 'HTML', content: htmlBody },
        ...(categorias && categorias.length ? { categories: categorias } : {}),
        toRecipients: para.map(address => ({ emailAddress: { address } })),
        ccRecipients: copia.map(address => ({ emailAddress: { address } })),
      }),
    });
    let creado = await crear();
    // Buzón de otra persona: puede exigir Mail.ReadWrite.Shared; se activa y se reintenta una vez.
    if(creado.status === 403 && ajeno && !mailCompartido){
      usarPermisoCorreoCompartido();
      tokenBorrador = await getMailToken();
      cabeceras = { Authorization: `Bearer ${tokenBorrador}`, 'Content-Type': 'application/json' };
      creado = await crear();
    }
    if(!creado.ok){
      const cuerpo = await creado.text();
      if(creado.status === 404 && desde) throw new Error(`Microsoft no encuentra el buzón de ${desde} (404: «${cuerpo.substring(0, 160)}»). Suele pasar cuando esa cuenta nunca ha abierto Outlook: entra una vez a https://outlook.office.com con ${desde} para que Exchange cree sus carpetas, o revisa que tenga licencia de Exchange Online.`);
      throw new Error(`Graph ${creado.status}: ${cuerpo.substring(0, 300)}`);
    }
    const mensaje = await creado.json();
    const limpiar = async () => { try{ await fetch(`${raiz}/messages/${mensaje.id}`, { method: 'DELETE', headers: { Authorization: `Bearer ${tokenBorrador}` } }); }catch(e){ /* sin importancia */ } };
    try{
      const todos = [
        ...(imagenes || []).map(im => ({ nombre: im.nombre, tipo: im.contentType || 'image/jpeg', base64: im.base64, inline: true, cid: im.cid })),
        ...(adjuntos || []).map(a => ({ nombre: a.nombre, tipo: a.contentType || 'application/octet-stream', base64: a.base64 })),
      ];
      for(const a of todos){
        const r = await fetch(`${raiz}/messages/${mensaje.id}/attachments`, {
          method: 'POST', headers: cabeceras,
          body: JSON.stringify({ '@odata.type': '#microsoft.graph.fileAttachment', name: a.nombre, contentType: a.tipo, contentBytes: a.base64, ...(a.inline ? { isInline: true, contentId: a.cid } : {}) }),
        });
        if(!r.ok) throw new Error(`No se pudo adjuntar «${a.nombre}» (Graph ${r.status}: ${(await r.text()).substring(0, 160)})`);
      }
      const env = await fetch(`${raiz}/messages/${mensaje.id}/send`, { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Length': '0' } });
      if(!env.ok){
        const cuerpo = await env.text();
        if(env.status === 403 && ajeno) throw new Error(`No se pudo enviar desde ${desde}: falta el permiso Mail.Send.Shared en Azure (Entra) o tu usuario no tiene «Enviar como» sobre ese buzón en Exchange.`);
        if(env.status === 403) throw new Error('Falta el permiso Mail.Send en Azure (Entra) para enviar correos desde el portal.');
        throw new Error(`Graph ${env.status}: ${cuerpo.substring(0, 300)}`);
      }
    }catch(err){ await limpiar(); throw err; }
    invalidarCacheCarpetasCorreo();
    return;
  }
  const res = await fetch(`${raiz}/sendMail`, {
    method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      message: {
        subject, body: { contentType: 'HTML', content: htmlBody },
        ...(categorias && categorias.length ? { categories: categorias } : {}),
        toRecipients: para.map(address => ({ emailAddress: { address } })),
        ccRecipients: copia.map(address => ({ emailAddress: { address } })),
        ...((imagenes && imagenes.length) || (adjuntos && adjuntos.length) ? { attachments: [
          ...(imagenes || []).map(im => ({ '@odata.type': '#microsoft.graph.fileAttachment', name: im.nombre, contentType: im.contentType || 'image/jpeg', contentBytes: im.base64, isInline: true, contentId: im.cid })),
          ...(adjuntos || []).map(a => ({ '@odata.type': '#microsoft.graph.fileAttachment', name: a.nombre, contentType: a.contentType || 'application/octet-stream', contentBytes: a.base64 })),
        ] } : {}),
      },
      saveToSentItems: true,
    }),
  });
  if(!res.ok){
    const cuerpo = await res.text();
    if(res.status === 403 && ajeno) throw new Error(`No se pudo enviar desde ${desde}: falta el permiso Mail.Send.Shared en Azure (Entra) o tu usuario no tiene «Enviar como» sobre ese buzón en Exchange.`);
    if(res.status === 404 && desde) throw new Error(`Microsoft no encuentra el buzón de ${desde} (404: «${cuerpo.substring(0, 160)}»). Suele pasar cuando esa cuenta nunca ha abierto Outlook: entra una vez a https://outlook.office.com con ${desde} para que Exchange cree sus carpetas, o revisa que tenga licencia de Exchange Online.`);
    if(res.status === 403) throw new Error('Falta el permiso Mail.Send en Azure (Entra) para enviar correos desde el portal.');
    throw new Error(`Graph ${res.status}: ${cuerpo.substring(0, 300)}`);
  }
  invalidarCacheCarpetasCorreo();
}

// Correos ya ENVIADOS con una categoría (p. ej. «Novedades de nómina»), del más reciente al más antiguo: [{ asunto, fecha, para }]. Sirve para avisar que algo ya se mandó.
// `buzon` (opcional): el buzón cuyos Enviados se revisan, si no es el de quien entró.
export async function listarEnviadosPorCategoria(categoria, buzon){
  const ajeno = !!buzon && String(buzon).trim().toLowerCase() !== cuentaDelPortal();
  const raiz = ajeno ? `https://graph.microsoft.com/v1.0/users/${encodeURIComponent(String(buzon).trim())}` : 'https://graph.microsoft.com/v1.0/me';
  const filtro = encodeURIComponent(`categories/any(c:c eq '${String(categoria).replace(/'/g, "''")}')`);
  const pedir = async () => fetch(`${raiz}/mailFolders/sentitems/messages?$filter=${filtro}&$select=subject,toRecipients,sentDateTime&$top=50`, { headers: { Authorization: `Bearer ${await getMailToken()}` } });
  let res = await pedir();
  // Buzón de otra persona: puede exigir Mail.ReadWrite.Shared (ver usarPermisoCorreoCompartido); se activa y se reintenta una vez.
  if(res.status === 403 && ajeno && !mailCompartido){ usarPermisoCorreoCompartido(); res = await pedir(); }
  if(!res.ok){
    const cuerpo = await res.text();
    // Un buzón que todavía nunca envió nada puede no tener creada la carpeta «Elementos enviados» («Default folder SentItems not found», 404): entonces no se ha enviado nada desde ahí.
    if(carpetaPorDefectoInexistente(res.status, cuerpo)) return [];
    throw new Error(`Graph ${res.status} al revisar Enviados: ${cuerpo.substring(0, 200)}`);
  }
  const datos = await res.json();
  return (datos.value || [])
    .map(m => ({ asunto: m.subject || '', fecha: m.sentDateTime || '', para: (m.toRecipients || []).map(r => r.emailAddress?.address || '').filter(Boolean) }))
    .sort((a, b) => String(b.fecha).localeCompare(String(a.fecha)));
}
// Correos ENVIADOS con adjuntos desde `desdeISO` (yyyy-mm-dd), del más reciente al más antiguo: [{ asunto, fecha, para, vista, adjuntos:[nombres] }]. Para reconocer qué contestaciones de
// tutelas ya se mandaron (ver contestacionesEnviadas.js). `silencioso`: sin ventanas de permiso (revisión automática al abrir Tutelas).
export async function listarEnviadosConAdjuntos(buzon, desdeISO, silencioso){
  const ajeno = !!buzon && String(buzon).trim().toLowerCase() !== cuentaDelPortal();
  const raiz = ajeno ? `https://graph.microsoft.com/v1.0/users/${encodeURIComponent(String(buzon).trim())}` : 'https://graph.microsoft.com/v1.0/me';
  const filtro = encodeURIComponent(`sentDateTime ge ${desdeISO}T00:00:00Z and hasAttachments eq true`);
  const select = 'subject,toRecipients,sentDateTime,bodyPreview';
  // Variantes de la consulta, de la más completa a la más simple: con los nombres de los adjuntos y ordenada, o solo filtrada (si Microsoft responde 400 a la primera).
  const variantes = [
    `${raiz}/mailFolders/sentitems/messages?$filter=${filtro}&$orderby=sentDateTime desc&$select=${select}&$expand=attachments($select=name)&$top=50`,
    `${raiz}/mailFolders/sentitems/messages?$filter=${filtro}&$select=${select}&$top=50`,
  ];
  let variante = 0;
  let url = variantes[0];
  const mensajes = [];
  for(let pagina = 0; url && pagina < 30; pagina++){
    const pedir = async () => fetch(url, { headers: { Authorization: `Bearer ${await getMailToken(silencioso)}` } });
    let res = await pedir();
    if(res.status === 403 && ajeno && !mailCompartido && !silencioso){ usarPermisoCorreoCompartido(); res = await pedir(); }
    if(res.status === 400 && pagina === 0 && variante < variantes.length - 1){ variante++; url = variantes[variante]; res = await pedir(); }
    if(!res.ok){
      const cuerpo = await res.text();
      if(carpetaPorDefectoInexistente(res.status, cuerpo)) return [];
      throw new Error(`Graph ${res.status} al revisar Enviados: ${cuerpo.substring(0, 200)}`);
    }
    const datos = await res.json();
    (datos.value || []).forEach(m => mensajes.push({ asunto: m.subject || '', fecha: m.sentDateTime || '', para: (m.toRecipients || []).map(r => r.emailAddress?.address || '').filter(Boolean), vista: m.bodyPreview || '', adjuntos: m.attachments ? m.attachments.map(a => a.name || '') : ['(adjunto)'] }));
    url = datos['@odata.nextLink'] || null;
  }
  return mensajes;
}
function carpetaPorDefectoInexistente(status, cuerpo){
  return status === 404 && /default folder .* not found/i.test(String(cuerpo || ''));
}

const CATEGORIA_FELICITACION = 'Felicitación de cumpleaños';
const PROP_ENVIO_DIFERIDO = 'SystemTime 0x3FEF';

// Crea el mensaje con la hora de entrega, le adjunta las imágenes en línea y lo envía: queda en la Bandeja de salida hasta `enviarEnIso` (UTC).
export async function programarCorreoDiferido({ to, cc, subject, htmlBody, imagenes, enviarEnIso, categoria = CATEGORIA_FELICITACION }){
  const token = await getMailToken();
  const raiz = 'https://graph.microsoft.com/v1.0/me';
  const cabeceras = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };
  const res = await fetch(`${raiz}/messages`, {
    method: 'POST', headers: cabeceras,
    body: JSON.stringify({
      subject, categories: [categoria], body: { contentType: 'HTML', content: htmlBody },
      toRecipients: [{ emailAddress: { address: to } }],
      ccRecipients: (cc || []).map(address => ({ emailAddress: { address } })),
      singleValueExtendedProperties: [{ id: PROP_ENVIO_DIFERIDO, value: enviarEnIso }],
    }),
  });
  if(!res.ok) throw new Error(`Graph ${res.status}: ${(await res.text()).substring(0, 300)}`);
  const mensaje = await res.json();
  const limpiar = async () => { try{ await fetch(`${raiz}/messages/${mensaje.id}`, { method: 'DELETE', headers: { Authorization: `Bearer ${token}` } }); }catch(e){ /* sin importancia */ } };
  try{
    for(const im of (imagenes || [])){
      const r = await fetch(`${raiz}/messages/${mensaje.id}/attachments`, {
        method: 'POST', headers: cabeceras,
        body: JSON.stringify({ '@odata.type': '#microsoft.graph.fileAttachment', name: im.nombre, contentType: im.contentType || 'image/jpeg', contentBytes: im.base64, isInline: true, contentId: im.cid }),
      });
      if(!r.ok) throw new Error(`No se pudo adjuntar «${im.nombre}» (Graph ${r.status})`);
    }
    const tokenEnvio = await getMailSendToken();
    const env = await fetch(`${raiz}/messages/${mensaje.id}/send`, { method: 'POST', headers: { Authorization: `Bearer ${tokenEnvio}`, 'Content-Length': '0' } });
    if(!env.ok){
      const cuerpo = await env.text();
      if(env.status === 403) throw new Error('Falta el permiso Mail.Send en Azure (Entra): agrégalo con aprobación del administrador y vuelve a intentarlo.');
      throw new Error(`Graph ${env.status}: ${cuerpo.substring(0, 300)}`);
    }
  }catch(err){ await limpiar(); throw err; }
  invalidarCacheCarpetasCorreo();
  return { id: mensaje.id, enviarEnIso };
}

// Felicitaciones ya programadas (Bandeja de salida) o enviadas (Enviados) con la categoría de cumpleaños: [{ para, hora, enviada }]. `hora` es la entrega prevista
// (UTC, ISO) en la Bandeja de salida y la fecha de envío en Enviados.
export async function listarFelicitacionesProgramadas(){
  const token = await getMailToken();
  const salida = [];
  const filtro = encodeURIComponent(`categories/any(c:c eq '${CATEGORIA_FELICITACION}')`);
  const expandir = encodeURIComponent(`singleValueExtendedProperties($filter=id eq '${PROP_ENVIO_DIFERIDO}')`);
  for(const carpeta of ['outbox', 'sentitems']){
    const res = await fetch(`https://graph.microsoft.com/v1.0/me/mailFolders/${carpeta}/messages?$filter=${filtro}&$select=subject,toRecipients,sentDateTime&$expand=${expandir}&$top=100`, { headers: { Authorization: `Bearer ${token}` } });
    if(!res.ok){
      const cuerpo = await res.text();
      if(carpetaPorDefectoInexistente(res.status, cuerpo)) continue;   // la carpeta aún no existe en ese buzón: no hay nada ahí
      throw new Error(`Graph ${res.status} al revisar ${carpeta === 'outbox' ? 'la Bandeja de salida' : 'Enviados'}: ${cuerpo.substring(0, 200)}`);
    }
    const datos = await res.json();
    (datos.value || []).forEach(m => {
      const diferida = (m.singleValueExtendedProperties || []).find(p => p.id === PROP_ENVIO_DIFERIDO);
      const para = String(m.toRecipients?.[0]?.emailAddress?.address || '').toLowerCase();
      salida.push({ para, hora: (diferida && diferida.value) || m.sentDateTime || '', enviada: carpeta === 'sentitems', asunto: m.subject || '' });
    });
  }
  return salida;
}

// Borrador con imágenes en línea (cid:) — p. ej. la felicitación de cumpleaños (2026-10-29): se crea el borrador y luego se adjunta cada imagen como
// adjunto en línea con su contentId. `imagenes` = [{ nombre, cid, base64, contentType? }]. NUNCA envía: solo deja el borrador. Devuelve el mensaje creado
// y `imagenesFallidas` (nombres de las que no se pudieron adjuntar).
// `adjuntos` (opcional, 2026-10-29): además de las imágenes en línea, archivos adjuntos normales [{ nombre, contentType, base64 }]; los que fallen salen en `imagenesFallidas`.
// `caerAlBuzonPropio` (2026-10-29): si el buzón pedido no responde (404/403: carpetas sin crear, sin acceso…), el borrador se crea en el buzón de quien entró y se devuelve
// `enBuzonPropio: true` (con `motivoBuzon`) para avisarlo — nunca se queda sin crear.
export async function crearBorradorConImagenesInline({ to, cc, subject, htmlBody, imagenes, adjuntos, categorias, buzon, caerAlBuzonPropio = false }){
  let buzonUsado = buzon, enBuzonPropio = false, motivoBuzon = '';
  let mensaje;
  try{ mensaje = await crearBorradorCorreo({ to, cc, subject, htmlBody, categorias, buzon }); }
  catch(err){
    if(!(caerAlBuzonPropio && buzon && /Graph (404|403)|not found in the store|access is denied|ErrorAccessDenied/i.test(String((err && err.message) || err)))) throw err;
    motivoBuzon = String((err && err.message) || err);
    mensaje = await crearBorradorCorreo({ to, cc, subject, htmlBody, categorias });
    buzonUsado = undefined; enBuzonPropio = true;
  }
  const token = await getMailToken();
  const esPropio = !buzonUsado || String(buzonUsado).trim().toLowerCase() === cuentaDelPortal();
  const raiz = esPropio ? 'https://graph.microsoft.com/v1.0/me' : `https://graph.microsoft.com/v1.0/users/${encodeURIComponent(buzonUsado)}`;
  const imagenesFallidas = [];
  const todos = [...(imagenes || []), ...(adjuntos || []).map(a => ({ ...a, normal: true }))];
  for(const im of todos){
    try{
      const res = await fetch(`${raiz}/messages/${mensaje.id}/attachments`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(im.normal
          ? { '@odata.type': '#microsoft.graph.fileAttachment', name: im.nombre, contentType: im.contentType || 'application/octet-stream', contentBytes: im.base64 }
          : { '@odata.type': '#microsoft.graph.fileAttachment', name: im.nombre, contentType: im.contentType || 'image/jpeg', contentBytes: im.base64, isInline: true, contentId: im.cid }),
      });
      if(!res.ok) throw new Error('Graph ' + res.status + ': ' + (await res.text()).substring(0, 160));
    }catch(err){ console.error('No se pudo adjuntar la imagen «' + im.nombre + '» al borrador:', err); imagenesFallidas.push(im.nombre); }
  }
  invalidarCacheCarpetasCorreo();
  return { ...mensaje, imagenesFallidas, ...(enBuzonPropio ? { enBuzonPropio, motivoBuzon } : {}) };
}

// ---------------------------------------------------------------------------
// Solicitud de pruebas (paso 2 de "API Claude", 2026-10-07, pedido explícito
// del usuario): por cada tutela leída por LexIA se arma un BORRADOR de correo
// a las áreas de la entidad pidiéndoles las pruebas, usando el documento
// "FORMATO SOLICITUD DE PRUEBAS" del despacho. Ese Word vive en SharePoint
// (sitio TutelasMDABOGADOS → Documentos) y se lee de allá CADA VEZ (con una
// caché corta), así que cualquier cambio que se le haga al documento se
// refleja en el portal sin tocar código. El robot (solicitud-pruebas.php)
// recibe su texto y devuelve el correo armado; acá se crea el borrador.
// ---------------------------------------------------------------------------
let cacheFormatoPruebas = null; // { texto, nombre, modificado, momento }
const VIGENCIA_CACHE_FORMATO_MS = 5 * 60 * 1000;

// Texto plano de un .docx conservando el orden: cada párrafo es una línea (los
// de lista llevan "- " al inicio) y cada fila de tabla es una línea con las
// celdas separadas por " | " (la agenda de correos del formato es una tabla).
export async function docxATexto(arrayBuffer){
  const { default: JSZip } = await import('jszip');
  const zip = await JSZip.loadAsync(arrayBuffer);
  const archivo = zip.file('word/document.xml');
  if(!archivo) throw new Error('El archivo no parece un documento de Word (.docx).');
  const xml = new DOMParser().parseFromString(await archivo.async('string'), 'application/xml');
  const cuerpo = xml.getElementsByTagName('w:body')[0];
  if(!cuerpo) throw new Error('No se pudo leer el contenido del documento de Word.');
  const textoDeParrafo = (p) => {
    let t = '';
    const recorrer = (nodo) => {
      for(const hijo of Array.from(nodo.childNodes)){
        const nombre = hijo.nodeName;
        if(nombre === 'w:t') t += hijo.textContent;
        else if(nombre === 'w:tab') t += ' ';
        else if(nombre === 'w:br') t += ' ';
        else if(hijo.childNodes && hijo.childNodes.length) recorrer(hijo);
      }
    };
    recorrer(p);
    t = t.replace(/\s+/g, ' ').trim();
    if(t && p.getElementsByTagName('w:numPr').length) t = '- ' + t;
    return t;
  };
  const lineas = [];
  const procesarBloque = (nodo) => {
    for(const hijo of Array.from(nodo.childNodes)){
      if(hijo.nodeName === 'w:p'){
        const t = textoDeParrafo(hijo);
        if(t) lineas.push(t);
      } else if(hijo.nodeName === 'w:tbl'){
        for(const fila of Array.from(hijo.childNodes).filter(n => n.nodeName === 'w:tr')){
          const celdas = Array.from(fila.childNodes).filter(n => n.nodeName === 'w:tc').map(c =>
            Array.from(c.childNodes).filter(n => n.nodeName === 'w:p').map(textoDeParrafo).filter(Boolean).join(' / '));
          const linea = celdas.filter(Boolean).join(' | ');
          if(linea) lineas.push(linea);
        }
      } else if(hijo.nodeName === 'w:sdt' || hijo.nodeName === 'w:sdtContent'){
        procesarBloque(hijo);
      }
    }
  };
  procesarBloque(cuerpo);
  return lineas.join(String.fromCharCode(10));
}

// Lee el documento del formato desde SharePoint (sitio TutelasMDABOGADOS,
// biblioteca "Documentos"). Lo busca por nombre, así no importa en qué
// subcarpeta esté. Devuelve { texto, nombre, modificado }.
const NOMBRE_COPIA_FORMATO_PRUEBAS = 'FORMATO SOLICITUD DE PRUEBAS (texto para LexIA).txt';
export async function leerFormatoSolicitudPruebas(config, { forzar = false } = {}){
  if(!forzar && cacheFormatoPruebas && Date.now() - cacheFormatoPruebas.momento < VIGENCIA_CACHE_FORMATO_MS) return cacheFormatoPruebas;
  const nombreBuscado = (config?.SOLICITUD_PRUEBAS_FORMATO_NOMBRE || 'FORMATO SOLICITUD DE PRUEBAS.docx').trim();
  // Se busca por el comienzo común del nombre ("FORMATO SOLICITU") para encontrarlo aunque el
  // archivo se llame "... - copia" o tenga otra variante, y se elige el mejor candidato abajo.
  const base = 'FORMATO SOLICITU';
  const siteId = await fetchSiteId(config, config?.SP_SITE_PATH_TUTELAS || '/sites/TutelasMDABOGADOS');
  const q = encodeURIComponent(base.replace(/'/g, "''"));
  const res = await graphFetch(`/sites/${siteId}/drive/root/search(q='${q}')?$select=id,name,lastModifiedDateTime,file&$top=25`);
  const archivos = (res.value || []).filter(i => i.file && /\.docx$/i.test(i.name || ''));
  // Orden de preferencia: el nombre configurado, luego el nombre estándar sin "- copia", luego
  // cualquier otro que empiece igual; a igualdad, el modificado más recientemente.
  const puntaje = (i) => {
    const n = (i.name || '').trim().toLowerCase();
    if(n === nombreBuscado.toLowerCase()) return 3;
    if(n === 'formato solicitud de pruebas.docx' || n === 'formato solicitu de pruebas.docx') return 2;
    return n.startsWith('formato solicitu') ? 1 : 0;
  };
  const item = archivos
    .filter(i => puntaje(i) > 0)
    .sort((a, b) => puntaje(b) - puntaje(a) || String(b.lastModifiedDateTime || '').localeCompare(String(a.lastModifiedDateTime || '')))[0];
  if(!item) throw new Error(`No encontré "${nombreBuscado}" en Documentos del sitio de Tutelas en SharePoint.`);
  const token = await getGraphToken();
  const descarga = await fetch(`https://graph.microsoft.com/v1.0/sites/${siteId}/drive/items/${item.id}/content`, { headers: { Authorization: `Bearer ${token}` } });
  if(!descarga.ok) throw new Error(`No se pudo descargar el formato de solicitud de pruebas (Graph ${descarga.status}).`);
  const texto = await docxATexto(await descarga.arrayBuffer());
  if(texto.length < 200) throw new Error('El formato de solicitud de pruebas se leyó casi vacío — revisa el documento en SharePoint.');
  cacheFormatoPruebas = { texto, nombre: item.name, modificado: item.lastModifiedDateTime || '', momento: Date.now() };
  // Copia en texto para el artefacto Plan B (2026-10-14): el buscador del conector no encuentra el .docx, pero sí un .txt por su contenido. Se deja junto a la
  // lista de modelos (raíz de Documentos) y se renueva cada vez que se lee el formato. Si falla, no importa.
  graphFetch(`/sites/${siteId}/drive/root:/${encodeURIComponent(NOMBRE_COPIA_FORMATO_PRUEBAS)}:/content`, {
    method: 'PUT', headers: { 'Content-Type': 'text/plain; charset=utf-8' },
    body: 'FORMATO SOLICITUD DE PRUEBAS (copia en texto para el artefacto Plan B; la genera el portal, no la edites)\n\n' + texto,
  }).catch(err => console.error('No se pudo dejar la copia en texto del formato de solicitud de pruebas:', err));
  return cacheFormatoPruebas;
}

function escaparHtml(s){
  return String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}
// Cuerpo en texto plano del robot → HTML del correo: una línea por párrafo, las
// viñetas ("- ") como lista, y los títulos de área (terminan en ":") en negrita.
export function cuerpoSolicitudAHtml(cuerpo){
  const lineas = String(cuerpo || '').split(/\r?\n/);
  const salida = [];
  let enLista = false;
  const cerrarLista = () => { if(enLista){ salida.push('</ul>'); enLista = false; } };
  for(const cruda of lineas){
    const linea = cruda.trim();
    if(!linea){ cerrarLista(); continue; }
    const viñeta = /^[-•*]\s+/.exec(linea);
    if(viñeta){
      if(!enLista){ salida.push('<ul style="margin:0 0 6px 0;padding-left:20px;">'); enLista = true; }
      salida.push(`<li style="margin:0 0 2px;line-height:1.4;">${escaparHtml(linea.slice(viñeta[0].length))}</li>`);
      continue;
    }
    cerrarLista();
    const texto = escaparHtml(linea);
    if(/^(URGENTE|MEDIDA PROVISIONAL)/i.test(linea)){
      // Alertas: caja roja suave
      salida.push(`<div style="background:#fdecea;border-left:4px solid #a3281c;padding:6px 10px;margin:8px 0;font-weight:bold;color:#7a1d14;">${texto}</div>`);
    } else if(/^Tutela que VENCE/i.test(linea)){
      // Vencimiento: caja naranja suave
      salida.push(`<div style="background:#fff4e5;border-left:4px solid #ef7d00;padding:6px 10px;margin:8px 0;font-weight:bold;color:#1c2624;">${texto}</div>`);
    } else if(/^PRETENSI[OÓ]N:/i.test(linea)){
      // Pretensión: caja verde suave
      salida.push(`<div style="background:#e6efed;border-left:4px solid #004941;padding:6px 10px;margin:8px 0;font-weight:bold;color:#004941;">${texto}</div>`);
    } else if(/:$/.test(linea) && linea.length < 90){
      // Título de área
      salida.push(`<p style="margin:12px 0 4px;color:#004941;font-weight:bold;border-bottom:1px solid #cfd9d6;padding-bottom:2px;">${texto}</p>`);
    } else {
      salida.push(`<p style="margin:0 0 6px;line-height:1.45;">${texto}</p>`);
    }
  }
  cerrarLista();
  return `<div style="font-family:Aptos,Calibri,Arial,sans-serif;font-size:13.5px;color:#1c2624;max-width:760px;">${salida.join('')}</div>`;
}

// Tabla de datos de la tutela. Iba ANTES del formato (pedido 2026-10-07); desde 2026-10-13 (pedido del usuario)
// va DEBAJO de la solicitud de pruebas y su franja de título dice «SOLICITUD DE PRUEBAS · DATOS DE LA TUTELA».
// Compacta, en 4 columnas (rótulo | valor | rótulo | valor), rótulos en verde Lexara
// con letra blanca y una franja de título. Sin la fila «Tema» (retirada 2026-10-19, pedido del usuario).
export function tablaDatosTutelaHtml(campos, pretensiones, camposTodos){
  const c = { ...(campos || {}) };
  // Varios clientes en la misma tutela: un solo correo, con cada cliente y su tipo de vinculación en la tabla.
  if(Array.isArray(camposTodos) && camposTodos.length > 1){
    const corto = (cli) => nombreCortoClienteSolicitud(cli) || String(cli || '');
    c.Cliente = camposTodos.map(x => `${x.Cliente || ''}`).filter(Boolean).join(' · ');
    c.TipoVinculacionEntidad = camposTodos.map(x => `${corto(x.Cliente)}: ${x.TipoVinculacionEntidad || '—'}`).join(' · ');
  }
  const e = (v) => escaparHtml(v || '');
  const rot = 'background:#004941;color:#ffffff;font-weight:bold;font-size:12px;padding:4px 9px;border:1px solid #004941;text-align:left;white-space:nowrap;';
  const val = 'padding:4px 9px;border:1px solid #cfd9d6;color:#1c2624;font-size:13px;';
  const par = (r1, v1, r2, v2) => `<tr><td style="${rot}">${r1}</td><td style="${val}">${e(v1)}</td><td style="${rot}">${r2}</td><td style="${val}">${e(v2)}</td></tr>`;
  const ancha = (r1, contenidoHtml) => `<tr><td style="${rot}">${r1}</td><td colspan="3" style="${val}">${contenidoHtml}</td></tr>`;
  const franja = '<tr><td colspan="4" style="background:#e6efed;color:#004941;font-weight:bold;font-size:12px;letter-spacing:.8px;padding:5px 9px;border:1px solid #cfd9d6;border-top:3px solid #ef7d00;">SOLICITUD DE PRUEBAS · DATOS DE LA TUTELA</td></tr>';
  const filas = [
    franja,
    par('No. Tutela', c.NoTutela, 'Tipo Respuesta', c.TipoRespuesta),
    // La fila se rotula «Entidad» pero su valor es el CLIENTE (no el grupo): pedido del usuario 2026-10-19. Con varios clientes, cada dato va en su propia fila ancha.
    ...(Array.isArray(camposTodos) && camposTodos.length > 1
      ? [ancha('Entidad', e(c.Cliente)), ancha('Tipo Vinculación Entidad', e(c.TipoVinculacionEntidad))]
      : [par('Entidad', c.Cliente, 'Tipo Vinculación Entidad', c.TipoVinculacionEntidad)]),
    par('Medida Cautelar', c.MedidaCautelar, 'Agencia Oficiosa', c.AgenciaOficiosa),
    par('Usuario', c.Usuario, 'No. Identificación', c.NoIdentificacion),
  ].join('');
  return `<table style="border-collapse:collapse;font-family:Aptos,Calibri,Arial,sans-serif;width:100%;max-width:760px;margin:16px 0 12px;">${filas}</table>`;
}

// Firma de Ariana (imagen de la firma institucional de Lexara). Va como imagen EN LÍNEA adjunta
// al borrador (cid) en vez de una imagen incrustada en base64, porque Outlook de escritorio no
// muestra las imágenes en base64 dentro del cuerpo.
const FIRMA_CID = 'firma-ariana-lexara';
export const FIRMA_HTML = `<p style="margin:14px 0 0;"><img src="cid:${FIRMA_CID}" width="520" alt="Ariana Andrea Martin Mendoza — Abogada — Lexara Abogados" style="display:block;border:0;width:520px;max-width:100%;height:auto;"></p>`;

// Firmas institucionales por buzón (2026-10-29, pedido del usuario): cada correo lleva «Cordial saludo,» y la firma del buzón desde el que sale — Tutelas (Ariana),
// Soporte (Sergio, Soporte Técnico) y Gerencia (Mónica, Gerente). Son las imágenes reales que entregó el usuario.
const FIRMAS = {
  ariana: { cid: FIRMA_CID, url: firmaArianaUrl, nombre: 'Firma Ariana.jpg', tipo: 'image/jpeg', alt: 'Ariana Andrea Martin Mendoza — Abogada — Lexara Abogados' },
  soporte: { cid: 'firma-soporte-lexara', url: firmaSoporteUrl, nombre: 'Firma Soporte.jpg', tipo: 'image/jpeg', alt: 'Sergio Alexander Herrera Ramírez — Soporte Técnico — Lexara Abogados' },
  gerencia: { cid: 'firma-gerencia-lexara', url: firmaGerenciaUrl, nombre: 'Firma Gerencia.png', tipo: 'image/png', alt: 'Mónica Paola Quintero Jiménez — Gerente — Lexara Abogados' },
};
// <img> de la firma (por cid, o por otra fuente, p. ej. data: para la vista previa).
export function firmaHtml(clave, src, ancho = 480){
  const f = FIRMAS[clave];
  return `<p style="margin:14px 0 0;"><img src="${src || 'cid:' + f.cid}" width="${ancho}" alt="${f.alt}" style="display:block;border:0;width:${ancho}px;max-width:100%;height:auto;"></p>`;
}
// La imagen de la firma no cambia: se baja y se convierte UNA vez por sesión (antes se repetía en cada borrador).
const firmaBase64PorClave = new Map();
async function firmaBase64(clave){
  if(!firmaBase64PorClave.has(clave)){
    const resp = await fetch(FIRMAS[clave].url);
    if(!resp.ok) throw new Error('no se pudo leer la imagen de la firma');
    firmaBase64PorClave.set(clave, arrayBufferABase64(await resp.arrayBuffer()));
  }
  return firmaBase64PorClave.get(clave);
}
// { nombre, cid, base64, contentType } listo para adjuntar en línea (ver `imagenes` de enviarCorreoDirecto / crearBorradorConImagenesInline) y src data: para la vista previa.
export async function firmaComoImagenInline(clave){
  const f = FIRMAS[clave];
  const base64 = await firmaBase64(clave);
  return { nombre: f.nombre, cid: f.cid, base64, contentType: f.tipo, srcVistaPrevia: `data:${f.tipo};base64,${base64}` };
}
async function adjuntarFirmaInline(raiz, mensajeId, token, clave = 'ariana'){
  try{
    const f = FIRMAS[clave];
    const contentBytes = await firmaBase64(clave);
    const res = await fetch(`${raiz}/messages/${mensajeId}/attachments`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        '@odata.type': '#microsoft.graph.fileAttachment',
        name: f.nombre,
        contentType: f.tipo,
        contentBytes,
        isInline: true,
        contentId: f.cid,
      }),
    });
    if(!res.ok) throw new Error(`Graph ${res.status}`);
    return true;
  }catch(err){
    console.error('No se pudo adjuntar la firma al borrador:', err);
    return false;
  }
}
// Adjunta la firma de `clave` a un borrador ya creado en el buzón `buzon` (o en el de quien entró, si no se indica). Devuelve true/false.
export async function adjuntarFirmaABorrador({ mensajeId, buzon, clave }){
  const raiz = buzon ? `https://graph.microsoft.com/v1.0/users/${encodeURIComponent(buzon)}` : 'https://graph.microsoft.com/v1.0/me';
  return adjuntarFirmaInline(raiz, mensajeId, await getMailToken(), clave);
}


// Últimos mensajes de una carpeta del buzón de Tutelas, del más reciente al más antiguo. La búsqueda por asunto se hace en el
// portal (no con $filter contains, que en Graph falla según la carpeta). Lanza si Graph responde con error.
// Las mismas consultas de carpeta (Borradores, Enviados, Bandeja) se repetían varias veces en un mismo flujo (revisar duplicados, seguimiento, áreas que respondieron…). Se
// reutilizan unos segundos (y las que están en vuelo se comparten); al crear o cambiar un borrador se limpia (invalidarCacheCarpetasCorreo).
const cacheCarpetas = new Map();
const VIGENCIA_CARPETAS_MS = 15000;
export function invalidarCacheCarpetasCorreo(){ cacheCarpetas.clear(); }
async function ultimosMensajesDeCarpeta(correoBuzon, carpeta, campoOrden, top = 150, filtro = ''){
  const clave = [correoBuzon, carpeta, campoOrden, top, filtro].join('|');
  const previo = cacheCarpetas.get(clave);
  if(previo && Date.now() - previo.t < VIGENCIA_CARPETAS_MS) return previo.p;
  const p = ultimosMensajesDeCarpetaSinCache(correoBuzon, carpeta, campoOrden, top, filtro);
  cacheCarpetas.set(clave, { t: Date.now(), p });
  p.catch(() => { if(cacheCarpetas.get(clave)?.p === p) cacheCarpetas.delete(clave); });   // un fallo no se recuerda
  return p;
}
async function ultimosMensajesDeCarpetaSinCache(correoBuzon, carpeta, campoOrden, top = 150, filtro = ''){
  const token = await getMailToken();
  const params = new URLSearchParams({
    $select: 'id,subject,from,toRecipients,ccRecipients,createdDateTime,sentDateTime,receivedDateTime,conversationId,webLink,hasAttachments,categories,bodyPreview',
    $top: String(top),
    $orderby: campoOrden + ' desc',
  });
  if(filtro) params.set('$filter', filtro);
  const res = await fetch(`https://graph.microsoft.com/v1.0/users/${encodeURIComponent(correoBuzon)}/mailFolders/${carpeta}/messages?${params.toString()}`, { headers: { Authorization: `Bearer ${token}` } });
  if(!res.ok){
    const cuerpo = await res.text();
    console.error('Graph', res.status, 'al leer', carpeta, cuerpo.substring(0, 200));
    throw new Error(`Graph ${res.status} al leer ${carpeta}`);
  }
  return (await res.json()).value || [];
}
// Etiqueta (categoría de Outlook) que lleva el borrador de la solicitud de pruebas: así se reconoce sin tocar el asunto original.
const PREFIJO_ETIQUETA_SOLICITUD = 'LexIA Solicitud de pruebas';
// La marca depende de lo que se envía: «LexIA Solicitud de pruebas 28272 · COLMÉDICA» o, si lleva un escrito, «LexIA Solicitud de aplazamiento 28272 · …»
// (así el portal no confunde un borrador de aplazamiento con la solicitud de pruebas de esa tutela).
function etiquetaSolicitud(noTutela, clientesCortos, etiquetaEnvio){
  const base = etiquetaEnvio ? 'LexIA ' + (/aplazamiento/i.test(etiquetaEnvio) ? 'Solicitud de aplazamiento' : etiquetaEnvio) : PREFIJO_ETIQUETA_SOLICITUD;
  return base + ' ' + noTutela + ((clientesCortos || []).length ? ' · ' + clientesCortos.join(' + ') : '');
}
// `m` es el mensaje de Graph (con subject y categories). Los borradores creados antes de este cambio se reconocen por el asunto.
function esSolicitudPruebasDeTutela(m, noTutela){
  const etiqueta = normalize(PREFIJO_ETIQUETA_SOLICITUD + ' ' + noTutela);
  if((m.categories || []).some(c => { const x = normalize(c); return x === etiqueta || x.startsWith(etiqueta + ' '); })) return true;
  const a = normalize(m.subject || '');
  return a.includes('solicitud de pruebas') && a.includes('no. ' + normalize(String(noTutela)));
}

// Nombre corto del cliente tal como el robot lo pone al final del asunto de la solicitud.
export function nombreCortoClienteSolicitud(cliente){
  const c = normalize(cliente || '');
  if(c.includes('aliansalud')) return 'ALIANSALUD';
  if(c.includes('colm')) return 'COLMÉDICA';
  if(c.includes('unidad')) return 'UMD';
  return '';
}

// ¿Ya existe una solicitud de pruebas de esta tutela (y de este cliente) en Borradores o en
// Enviados del buzón de Tutelas? Se busca por el asunto estándar ("TUTELA No. N - SOLICITUD DE
// PRUEBAS ... - CLIENTE") para no crear el mismo borrador una y otra vez. Devuelve la más
// reciente { enviado, fecha, enlace, asunto } o null. Si la consulta falla, devuelve null (no
// bloquea la creación).
export async function buscarSolicitudPruebasExistente(correoBuzon, noTutela, cliente){
  if(!correoBuzon || !noTutela) return null;
  const corto = nombreCortoClienteSolicitud(cliente);
  const encontrados = [];
  for(const [carpeta, orden] of [['drafts', 'createdDateTime'], ['sentitems', 'sentDateTime']]){
    try{
      (await ultimosMensajesDeCarpeta(correoBuzon, carpeta, orden)).forEach(m => {
        if(!esSolicitudPruebasDeTutela(m, noTutela)) return;
        if(corto && !(normalize(m.subject || '').includes(normalize(corto)) || (m.categories || []).some(c => normalize(c).includes(normalize(corto))))) return;
        encontrados.push({ enviado: carpeta === 'sentitems', fecha: m.sentDateTime || m.createdDateTime || '', enlace: m.webLink || '', asunto: m.subject || '' });
      });
    }catch(err){ console.error('No se pudo revisar si ya existe la solicitud de pruebas (' + carpeta + '):', err); }
  }
  encontrados.sort((a, b) => String(b.fecha).localeCompare(String(a.fecha)));
  return encontrados[0] || null;
}

// TODAS las solicitudes de pruebas de esta tutela (de cualquier entidad) que ya están en Borradores o Enviados del buzón de Tutelas — 2026-10-21, tutela 28299:
// una tutela iniciada contra Aliansalud, con las pruebas ya pedidas y la contestación enviada, a la que luego el juez vincula a UMD no debe volver a pedirle
// lo mismo a Aliansalud. Devuelve [{ cliente, enviado, fecha, asunto }] (cliente = ALIANSALUD / COLMÉDICA / UMD o ''). Si la consulta falla, devuelve [].
export async function buscarSolicitudesPreviasDeTutela(correoBuzon, noTutela){
  if(!correoBuzon || !noTutela) return [];
  const salida = [];
  for(const [carpeta, orden] of [['drafts', 'createdDateTime'], ['sentitems', 'sentDateTime']]){
    try{
      (await ultimosMensajesDeCarpeta(correoBuzon, carpeta, orden)).forEach(m => {
        if(!esSolicitudPruebasDeTutela(m, noTutela)) return;
        const texto = normalize([m.subject || '', ...(m.categories || [])].join(' '));
        const cliente = texto.includes('aliansalud') ? 'ALIANSALUD' : (texto.includes('colmedica') ? 'COLMÉDICA' : (texto.includes('umd') ? 'UMD' : ''));
        salida.push({ cliente, enviado: carpeta === 'sentitems', fecha: String(m.sentDateTime || m.createdDateTime || '').slice(0, 10), asunto: m.subject || '' });
      });
    }catch(err){ console.error('No se pudieron revisar las solicitudes previas de la tutela (' + carpeta + '):', err); }
  }
  return salida;
}

// Copia a quien envió la notificación de la tutela (2026-10-23, pedido de la abogada: «tampoco selecciona a Gabriela, que es quien envió la tutela»). La respuesta por defecto
// ya viene dirigida a esa persona; si es del área jurídica de una entidad (no el juzgado ni un correo de Lexara), se deja con copia junto con Dania.
function copiaConNotificador(cc, para, destinatariosPorDefecto, correoBuzon, soloRemitente){
  const lista = (cc || []).filter(c => String(c).toLowerCase() !== String(correoBuzon || '').toLowerCase());
  if(soloRemitente) return lista;
  const yaEsta = new Set([...(para || []), ...lista].map(c => String(c).toLowerCase()));
  (destinatariosPorDefecto || []).forEach(x => {
    const dir = String(x.emailAddress?.address || '').trim();
    const bajo = dir.toLowerCase();
    if(!dir || yaEsta.has(bajo) || bajo === String(correoBuzon || '').toLowerCase()) return;
    if(['@aliansalud.com.co', '@colmedica.com', '@umd.com.co'].some(dom => bajo.endsWith(dom))){ lista.push(dir); yaEsta.add(bajo); }
  });
  return lista;
}

// Crea el borrador como REENVÍO del correo original (el de los remitentes filtrados) para no
// perder la traza: el borrador queda en la carpeta Borradores del buzón de Tutelas, con el
// correo original y sus adjuntos abajo y nuestro contenido arriba.
async function reenviarComoBorrador(correoBuzon, mensajeId, { para, cc, categoria, htmlAntes, soloRemitente = false }){
  const token = await getMailToken();
  const base = `https://graph.microsoft.com/v1.0/users/${encodeURIComponent(correoBuzon)}/messages/${mensajeId}`;
  const cabeceras = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };
  // Pedido del usuario 2026-10-13: el borrador es una RESPUESTA al correo de notificación (conserva el hilo y el asunto «RE: …»); los destinatarios
  // se reemplazan por las áreas (para) y la copia (cc), así la respuesta nunca queda dirigida al juzgado por defecto.
  const r1 = await fetch(base + '/createReply', { method: 'POST', headers: cabeceras, body: '{}' });
  if(!r1.ok) throw new Error(`Graph ${r1.status}: ${(await r1.text()).substring(0, 200)}`);
  const borrador = await r1.json();
  const original = borrador.body?.content || '';
  const abreBody = /<body[^>]*>/i.exec(original);
  const contenido = abreBody
    ? original.slice(0, abreBody.index + abreBody[0].length) + htmlAntes + '<br>' + original.slice(abreBody.index + abreBody[0].length)
    : htmlAntes + '<br>' + original;
  const r2 = await fetch(`https://graph.microsoft.com/v1.0/users/${encodeURIComponent(correoBuzon)}/messages/${borrador.id}`, {
    method: 'PATCH',
    headers: cabeceras,
    body: JSON.stringify({
      // Sin `subject`: el borrador conserva el asunto del correo original (pedido del usuario 2026-10-13, para tener la traza).
      categories: categoria ? [categoria] : [],
      // soloRemitente (APLAZAMIENTO, regla del usuario 2026-10-20): se responde SOLO a quien mandó el correo de notificación (María Gabriela o Dania) — los destinatarios que trae la
      // respuesta por defecto — con copia a Dania; si lo mandó Dania, solo a ella (sin copia). Nunca a las áreas.
      toRecipients: soloRemitente ? (borrador.toRecipients || []) : (para || []).map(c => ({ emailAddress: { address: c } })),
      ccRecipients: (soloRemitente && (borrador.toRecipients || []).some(x => /^daniacp@/i.test(String(x.emailAddress?.address || '')))
        ? []
        : copiaConNotificador(cc, para, borrador.toRecipients, correoBuzon, soloRemitente).map(c => ({ emailAddress: { address: c } }))),
      body: { contentType: 'HTML', content: contenido },
    }),
  });
  if(!r2.ok) throw new Error(`Graph ${r2.status}: ${(await r2.text()).substring(0, 200)}`);
  const mensajeFinal = await r2.json();
  const firmaOk = await adjuntarFirmaInline(`https://graph.microsoft.com/v1.0/users/${encodeURIComponent(correoBuzon)}`, borrador.id, token);
  return { ...mensajeFinal, firmaOk };
}

// Arma el correo con el robot y lo deja como BORRADOR en Outlook (nunca lo envía).
// `registro` es el registro de LexIA (campos + Analisis) y `campos` el mismo ya normalizado
// (valores oficiales) para la tabla. Si se da `mensajeIdReenviar`, el borrador es un reenvío de
// ese correo (conserva la traza); si no se puede reenviar, queda como borrador nuevo y se avisa.
// Devuelve { para, cc, asunto, notas, formato, reenviado, borrador }.
export async function crearSolicitudPruebasBorrador({ config, robotSolicitudUrl, registro, registros, campos, camposTodos, asuntoCorreo, noTutela, fechaVencimiento, correoBuzon, mensajeIdReenviar, clientesSenalados, correosRecibidos, adjuntos, etiquetaEnvio, forzarPruebas, solicitudesPrevias, destinatariosNotificacion }){
  if(!robotSolicitudUrl) throw new Error('Falta la dirección del robot de solicitud de pruebas (ROBOT_SOLICITUD_PRUEBAS_URL).');
  const formato = await leerFormatoSolicitudPruebas(config);
  // Se reintenta solo (hasta 2 veces más) si la conexión se corta, el servidor responde con un error pasajero o la respuesta de LexIA no se pudo leer.
  const cuerpoPruebas = JSON.stringify({ formato: formato.texto, registro, registros: registros && registros.length ? registros : [registro], asuntoCorreo, noTutela, fechaVencimiento, clientesSenalados: clientesSenalados || [], correosRecibidos: correosRecibidos || [], forzarPruebas: !!forzarPruebas, solicitudesPrevias: solicitudesPrevias || [], destinatariosNotificacion: destinatariosNotificacion || [] });
  let res, data = null, falloPasajero = null;
  for(let intento = 0; intento <= 2; intento++){
    if(intento > 0) await new Promise(r => setTimeout(r, 2500 * intento));
    try{ res = await fetch(robotSolicitudUrl, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: cuerpoPruebas }); }
    catch(err){ falloPasajero = 'No hubo respuesta del robot de solicitud de pruebas (la conexión se cortó o no llegó): ' + (err.message || err); continue; }
    try{ data = await res.json(); }catch{ data = null; }
    if(res.ok && data && !data.error) break;
    const msj = (data && data.error) || ('El robot de solicitud de pruebas no respondió bien (' + res.status + '). ¿Ya subiste solicitud-pruebas.php a cPanel?');
    falloPasajero = msj;
    const pasajero = [429, 502, 503, 504, 524, 529].includes(res.status) && (!data || /no se pudo leer|cortada|sobrecarg|overload|conectar con la API|timeout/i.test(msj));
    if(!pasajero) break;
  }
  if(!res || !res.ok || !data || data.error) throw new Error((data && data.error) || falloPasajero || 'El robot de solicitud de pruebas falló.');
  // 2026-10-21 (tutela 28325): si la pretensión no es contra la entidad del cliente (p. ej. va contra un juzgado), LexIA no arma la solicitud.
  if(data.sinPruebas) return { sinPruebas: true, motivo: data.motivo || '', notas: data.notas || '' };
  const asunto = data.asunto || `TUTELA No. ${noTutela || ''} - SOLICITUD DE PRUEBAS`;
  // 2026-10-13: el asunto no se toca (conserva el del correo original).
  const cortos = [...new Set((registros && registros.length ? registros : [registro]).map(x => nombreCortoClienteSolicitud(x && x.Cliente)).filter(Boolean))];
  const categoria = etiquetaSolicitud(noTutela, cortos, etiquetaEnvio);
  // Copia: el área jurídica (Dania) de cada cliente de la tutela, con las direcciones de la agenda del formato (se unen a las que traiga el robot).
  const DANIA_POR_CLIENTE = { 'ALIANSALUD': 'daniacp@aliansalud.com.co', 'COLMÉDICA': 'daniacp@colmedica.com', 'UMD': 'daniacp@umd.com.co' };
  const ccFinal = [...new Set([...(data.cc || []), ...cortos.map(c => DANIA_POR_CLIENTE[c]).filter(Boolean)].map(c => String(c)))];
  // Solo Dania (la copia del APLAZAMIENTO): una por cada dominio de los clientes de la tutela.
  const ccDania = [...new Set(cortos.map(c => DANIA_POR_CLIENTE[c]).filter(Boolean))];
  // Orden (pedido del usuario 2026-10-13): el modelo de la solicitud con todas sus viñetas, LUEGO la tabla de datos de la tutela, y al final la
  // despedida («Agradezco su gestión. Cordial saludo,») con la firma. Si el cuerpo no trae la despedida, la tabla va justo antes de la firma.
  const tablaHtml = tablaDatosTutelaHtml(campos || {}, data.pretensiones, camposTodos);
  // Saludo según la hora (pedido del usuario 2026-10-13): el formato dice «Cordial saludo, remito para su respectivo análisis de auditoría.»;
  // en el correo va «Buenos días/Buenas tardes/Buenas noches, remito…». Después de «remito» va lo que se envía cuando es un escrito
  // («remito Aplazamiento para su respectivo análisis de auditoría.», «remito Impugnación…»); en la solicitud de pruebas queda igual.
  // Solo se cambia el saludo de arriba; la despedida «Cordial saludo,» no se toca.
  const hora = new Date().getHours();
  const saludoHora = hora < 12 ? 'Buenos días' : (hora < 19 ? 'Buenas tardes' : 'Buenas noches');
  const clientesTexto = cortos.length > 1 ? cortos.slice(0, -1).join(', ') + ' y ' + cortos[cortos.length - 1] : (cortos[0] || '');
  const textoCuerpo = etiquetaEnvio
    // Escrito enviado: «Buenas tardes, remito Aplazamiento por COLMÉDICA y ALIANSALUD.» (reemplaza toda la frase del formato)
    ? String(data.cuerpo || '').replace(/^([ \t]*)Cordial saludo[ \t]*,[ \t]*remito[^\n]*$/im, (_m, sangria) => sangria + saludoHora + ', remito ' + etiquetaEnvio + (clientesTexto ? ' por ' + clientesTexto : '') + '.')
    // Solicitud de pruebas: solo cambia el saludo («Buenas tardes, remito para su respectivo análisis de auditoría.»)
    : String(data.cuerpo || '').replace(/^([ \t]*)Cordial saludo[ \t]*,[ \t]*(remito)/im, (_m, sangria, remito) => sangria + saludoHora + ', ' + remito);
  const posDespedida = textoCuerpo.search(/^\s*Agradezco su gesti[oó]n/im);
  const htmlAntes = posDespedida > 0
    ? cuerpoSolicitudAHtml(textoCuerpo.slice(0, posDespedida)) + tablaHtml + cuerpoSolicitudAHtml(textoCuerpo.slice(posDespedida)) + FIRMA_HTML
    : cuerpoSolicitudAHtml(textoCuerpo) + tablaHtml + FIRMA_HTML;
  let borrador, reenviado = false, notas = data.notas || '';
  if(correoBuzon && mensajeIdReenviar){
    try{
      borrador = await reenviarComoBorrador(correoBuzon, mensajeIdReenviar, { para: data.para, cc: etiquetaEnvio ? ccDania : ccFinal, categoria, htmlAntes, soloRemitente: !!etiquetaEnvio });
      reenviado = true;
    }catch(err){
      console.error('No se pudo reenviar el correo original, se crea un borrador nuevo:', err);
      notas = 'No se pudo reenviar el correo original (' + (err.message || err) + '): el borrador se creó nuevo, sin la traza — reenvíalo tú desde el correo original si la necesitas. ' + notas;
    }
  }
  if(!borrador){
    borrador = await crearBorradorCorreo({ buzon: correoBuzon || undefined, to: etiquetaEnvio ? [] : (data.para || []), cc: etiquetaEnvio ? ccDania : ccFinal, subject: asunto, htmlBody: htmlAntes, categorias: [categoria] });
    if(borrador?.id) borrador.firmaOk = await adjuntarFirmaInline(correoBuzon ? `https://graph.microsoft.com/v1.0/users/${encodeURIComponent(correoBuzon)}` : 'https://graph.microsoft.com/v1.0/me', borrador.id, await getMailToken());
  }
  invalidarCacheCarpetasCorreo();   // el borrador nuevo debe verse en la próxima revisión de duplicados
  if(borrador && borrador.firmaOk === false) notas = 'No se pudo adjuntar la imagen de la firma: agrégala tú en el borrador. ' + notas;
  // Archivos que se adjuntan al borrador (p. ej. el aplazamiento diligenciado): [{ nombre, bytes }]
  let adjuntosListos = [];
  if(adjuntos){
    try{ adjuntosListos = await adjuntos; }
    catch(err){ notas = 'No se pudo preparar el aplazamiento para adjuntarlo (' + (err.message || err) + '): el borrador se creó sin adjuntos. ' + notas; }
  }
  if(adjuntosListos && adjuntosListos.length && borrador?.id){
    const raizCorreo = (reenviado || correoBuzon) ? `https://graph.microsoft.com/v1.0/users/${encodeURIComponent(correoBuzon)}` : 'https://graph.microsoft.com/v1.0/me';
    const tokenCorreo = await getMailToken();
    await Promise.all(adjuntosListos.map(async a => {
      try{
        const res = await fetch(`${raizCorreo}/messages/${borrador.id}/attachments`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${tokenCorreo}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            '@odata.type': '#microsoft.graph.fileAttachment', name: a.nombre,
            contentType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
            contentBytes: arrayBufferABase64(a.bytes instanceof Uint8Array ? a.bytes.buffer.slice(a.bytes.byteOffset, a.bytes.byteOffset + a.bytes.byteLength) : a.bytes),
          }),
        });
        if(!res.ok) throw new Error('Graph ' + res.status + ': ' + (await res.text()).substring(0, 160));
      }catch(err){
        notas = 'No se pudo adjuntar «' + a.nombre + '» al borrador (' + (err.message || err) + '): quedó guardado en la carpeta de la tutela, adjúntalo tú. ' + notas;
      }
    }));
  }
  // Lo que se muestra: para el aplazamiento, los destinatarios reales del borrador (quien mandó la notificación) y la copia a Dania.
  const paraReal = etiquetaEnvio && borrador && Array.isArray(borrador.toRecipients) && borrador.toRecipients.length ? borrador.toRecipients.map(x => x.emailAddress?.address).filter(Boolean) : (etiquetaEnvio ? [] : (data.para || []));
  const ccReal = etiquetaEnvio && paraReal.some(c => /^daniacp@/i.test(c)) ? [] : (etiquetaEnvio ? ccDania : ccFinal);
  return { para: paraReal, cc: ccReal, asunto: (reenviado && borrador && borrador.subject) || asunto, notas, formato: formato.nombre, reenviado, borrador };
}

// "API Claude" Tarea 1 (2026-09-23, pedido explícito del usuario, ya con
// aprobación interna — ver [[project_api_claude_tutelas]]) — leer correos del
// buzón de Tutelas para mandarlos al robot. Usa el mismo getMailToken()
// (Mail.ReadWrite, ya aprobado) de arriba — funciona sobre OTRO buzón
// (/users/{correo}/messages en vez de /me/messages) siempre que la cuenta
// que inició sesión tenga acceso delegado ("Acceso completo") a ese buzón,
// dado desde admin.microsoft.com — la app en sí no necesita ningún permiso
// nuevo en Azure AD para esto.
//
// `remitentesPermitidos`: lista fija de correos (TUTELAS_REMITENTES_PERMITIDOS
// en config.js). Bug real reportado por el usuario 2026-09-23: filtrar por
// "from/emailAddress/address" en la consulta a Graph/Exchange da
// "Error 400: The restriction or sort order is too complex" — pasa incluso
// SIN ningún $orderby, así que el problema es el filtro por remitente en sí
// (una propiedad anidada), no la combinación con el orden. Por eso el
// filtro por remitente se hace ACÁ, del lado del portal, después de traer
// los correos — a Graph solo se le pide (opcionalmente) el rango de fechas,
// que sí es una propiedad simple y no da este error.
// `desde`/`hasta` (pedido explícito del usuario: "que pueda colocarle leer
// los correos del día tal a día tal") — fechas ISO ("aaaa-mm-dd"),
// opcionales. Sin ninguna de las dos, se acota igual a los últimos 90 días
// (el buzón real tiene miles de correos — sin este límite, `top` traería
// puros correos recientes de OTROS remitentes y nunca llegaría a los de
// Tutelas, que pueden no ser los más nuevos del buzón entero).
export async function leerCorreosTutelas(correoBuzon, remitentesPermitidos, top = 200, desde, hasta){
  const token = await getMailToken();
  const partesFiltro = [];
  const desdeEfectivo = desde || (() => {
    const d = new Date(); d.setDate(d.getDate() - 90);
    return d.toISOString().slice(0,10);
  })();
  partesFiltro.push(`receivedDateTime ge ${desdeEfectivo}T00:00:00Z`);
  if(hasta) partesFiltro.push(`receivedDateTime le ${hasta}T23:59:59Z`);
  // $orderby (2026-09-23, bug real: "los primeros de la lista son de
  // junio" — sin pedirle el orden a Graph, dentro del rango de 90 días
  // devolvía 200 correos cualquiera, no los más recientes, y luego se
  // ordenaban entre ellos pero seguían siendo los más viejos del rango).
  // Ahora SÍ se puede pedir — el error de "restriction or sort order too
  // complex" de antes era por combinar el orden con el filtro de remitente
  // (ya no va en esta consulta), no por ordenar junto con el filtro de
  // fecha (misma propiedad simple, sí es soportado).
  const params = new URLSearchParams({
    $select: 'id,subject,from,receivedDateTime,hasAttachments,bodyPreview,conversationId,toRecipients,ccRecipients',
    $top: String(top),
    $filter: partesFiltro.join(' and '),
    $orderby: 'receivedDateTime desc',
  });
  const url = `https://graph.microsoft.com/v1.0/users/${encodeURIComponent(correoBuzon)}/messages?${params.toString()}`;
  const res = await fetch(url, { headers: { Authorization:`Bearer ${token}` } });
  if(!res.ok){
    const body = await res.text();
    // 403 en el buzón compartido: se activa el permiso «.Shared» y se reintenta UNA vez (ver getMailToken).
    if(res.status === 403 && !mailCompartido){
      usarPermisoCorreoCompartido();
      return leerCorreosTutelas(correoBuzon, remitentesPermitidos, top, desde, hasta);
    }
    throw new Error(`Graph ${res.status}: ${body.substring(0,300)}`);
  }
  const data = await res.json();
  const remitentesLower = (remitentesPermitidos||[]).filter(Boolean).map(c => c.trim().toLowerCase());
  return (data.value || [])
    .filter(m => !remitentesLower.length || remitentesLower.includes((m.from?.emailAddress?.address||'').trim().toLowerCase()))
    // 2026-09-25, pedido explícito del usuario: el correo automático que el
    // MISMO portal genera ("Notificación de Tutelas del... y Vencimiento de
    // las respuestas del...", que Dania solo responde confirmando si está o
    // no de acuerdo) no es una tutela nueva — se omite de esta lista, no
    // sirve para extraer nada.
    .filter(m => !/notificaci[oó]n de tutelas del.*vencimiento de las respuestas del/i.test(m.subject || ''))
    .sort((a,b) => String(b.receivedDateTime||"").localeCompare(String(a.receivedDateTime||"")))
    .map(m => ({
      id: m.id,
      asunto: m.subject || '(sin asunto)',
      remitente: m.from?.emailAddress?.address || '',
      remitenteNombre: m.from?.emailAddress?.name || '',
      fecha: m.receivedDateTime,
      conversacionId: m.conversationId || '',
      tieneAdjuntos: !!m.hasAttachments,
      resumen: m.bodyPreview || '',
      // Para y copia del correo: el área jurídica del cliente pone ahí el área que responde (ver regla 24 de solicitud-pruebas.php).
      para: (m.toRecipients || []).map(r => r.emailAddress?.address || '').filter(Boolean),
      cc: (m.ccRecipients || []).map(r => r.emailAddress?.address || '').filter(Boolean),
    }));
}

// Bandeja de entrada de un buzón compartido (Gerencia@, donde llegan por reenvío los correos de los despachos, 2026-11-24): SOLO LEE (no marca como leído, no mueve ni borra).
// Del más reciente al más antiguo desde `desdeISO` (yyyy-mm-dd): [{ id, asunto, remitente, remitenteNombre, fecha, resumen, tieneAdjuntos, leido, enlace }]. 403 en el buzón compartido: activa el permiso «.Shared» y reintenta una vez.
export async function leerCorreosBandeja(correoBuzon, desdeISO, maxCorreos = 300, silencioso = false, carpeta = 'inbox'){
  const params = new URLSearchParams({
    $select: 'id,subject,from,sender,receivedDateTime,hasAttachments,bodyPreview,isRead,webLink,conversationId',
    $top: '100',
    $filter: `receivedDateTime ge ${desdeISO}T00:00:00Z`,
    $orderby: 'receivedDateTime desc',
  });
  // carpeta: 'inbox' (Bandeja de entrada), 'junkemail' (Correo no deseado), 'archive' (Archivo) o 'todas' (todas las carpetas del buzón)
  const rutaCarpeta = carpeta === 'todas' ? '' : '/mailFolders/' + encodeURIComponent(carpeta || 'inbox');
  let url = `https://graph.microsoft.com/v1.0/users/${encodeURIComponent(String(correoBuzon).trim())}${rutaCarpeta}/messages?${params.toString()}`;
  const salida = [];
  for(let pagina = 0; url && pagina < 10 && salida.length < maxCorreos; pagina++){
    const pedir = async () => fetch(url, { headers: { Authorization: `Bearer ${await getMailToken(silencioso)}` } });
    let res = await pedir();
    // Buzón de OTRA persona (Gerencia desde la sesión de Soporte): sin el permiso «.Shared» Microsoft responde 403 o, a veces, 404 «Default folder Inbox not found». En los dos casos se pide el permiso y se reintenta (antes el 404 se tomaba como bandeja vacía: «no se ve ningún correo», 2026-11-27).
    if(!mailCompartido && (res.status === 403 || (res.status === 404 && carpetaPorDefectoInexistente(res.status, await res.clone().text())))){ usarPermisoCorreoCompartido(); res = await pedir(); }
    if(!res.ok){
      const cuerpo = await res.text();
      if(carpetaPorDefectoInexistente(res.status, cuerpo)){
        // Solo es «bandeja vacía» si el buzón es el de la propia sesión (Microsoft crea la bandeja con el primer correo que llega); en el de otra persona significa que no hay acceso.
        const mio = String((account && account.username) || '').toLowerCase() === String(correoBuzon).trim().toLowerCase();
        if(mio) return salida;
        throw new Error(`Graph 404 al leer la bandeja de ${correoBuzon}: la sesión actual (${(account && account.username) || 'sin sesión'}) no tiene acceso a ese buzón. Pida a quien administra Gerencia que le dé permiso de lectura sobre el buzón.`);
      }
      throw new Error(`Graph ${res.status} al leer la bandeja: ${cuerpo.substring(0, 240)}`);
    }
    const datos = await res.json();
    (datos.value || []).forEach(m => salida.push({
      id: m.id, asunto: m.subject || '(sin asunto)', remitente: m.from?.emailAddress?.address || m.sender?.emailAddress?.address || '', remitenteNombre: m.from?.emailAddress?.name || m.sender?.emailAddress?.name || '',
      fecha: m.receivedDateTime || '', resumen: m.bodyPreview || '', tieneAdjuntos: !!m.hasAttachments, leido: !!m.isRead, enlace: m.webLink || '', conversacion: m.conversationId || '',
    }));
    url = datos['@odata.nextLink'] || null;
  }
  return salida;
}

// Solicitudes de factura electrónica y de orden de compra que salieron del correo de Soporte (2026-12-01, pedido del usuario: «mirar el correo de Soporte las solicitudes»). SOLO LEE.
// → { enviados: [{ id, asunto, fecha, para: [correos], conversacion }], respuestas: [{ asunto, fecha, de, nombre, resumen, conversacion, enlace }] }. Las respuestas son los correos de la Bandeja de entrada de Soporte que
// pertenecen a la misma conversación de un correo enviado (lo que contestaron Beatriz, Gerencia o el cliente).
export async function leerSolicitudesDeSoporte(desdeISO, prefijoAsunto, buzon = 'soporte@lexaraabogados.com', silencioso = true){
  const raiz = `https://graph.microsoft.com/v1.0/users/${encodeURIComponent(String(buzon).trim())}`;
  const params = new URLSearchParams({ $select: 'id,subject,toRecipients,sentDateTime,conversationId', $top: '100', $filter: `sentDateTime ge ${desdeISO}T00:00:00Z`, $orderby: 'sentDateTime desc' });
  let url = `${raiz}/mailFolders/sentitems/messages?${params.toString()}`;
  const enviados = [];
  for(let pagina = 0; url && pagina < 8; pagina++){
    const pedir = async () => fetch(url, { headers: { Authorization: `Bearer ${await getMailToken(silencioso)}` } });
    let res = await pedir();
    if(!mailCompartido && (res.status === 403 || (res.status === 404 && carpetaPorDefectoInexistente(res.status, await res.clone().text())))){ usarPermisoCorreoCompartido(); res = await pedir(); }
    if(!res.ok){
      const cuerpo = await res.text();
      if(carpetaPorDefectoInexistente(res.status, cuerpo)) return { enviados: [], respuestas: [] };
      throw new Error(`Graph ${res.status} al leer los enviados de ${buzon}: ${cuerpo.substring(0, 200)}`);
    }
    const datos = await res.json();
    (datos.value || []).forEach(m => { if(prefijoAsunto.test(m.subject || '')) enviados.push({ id: m.id, asunto: m.subject || '', fecha: m.sentDateTime || '', para: (m.toRecipients || []).map(r => r.emailAddress?.address || '').filter(Boolean), conversacion: m.conversationId || '' }); });
    url = datos['@odata.nextLink'] || null;
  }
  const conversaciones = new Set(enviados.map(e => e.conversacion).filter(Boolean));
  let respuestas = [];
  if(conversaciones.size){
    const bandeja = await leerCorreosBandeja(buzon, desdeISO, 500, silencioso, 'inbox').catch(() => []);
    respuestas = bandeja.filter(m => conversaciones.has(m.conversacion)).map(m => ({ asunto: m.asunto, fecha: m.fecha, de: m.remitente, nombre: m.remitenteNombre, resumen: m.resumen, conversacion: m.conversacion, enlace: m.enlace }));
  }
  return { enviados, respuestas };
}

// Informes diarios de RDL Servicios Jurídicos («Informe de novedades judiciales») de un buzón desde `desdeISO` (yyyy-mm-dd): [{ id, recibido (yyyy-mm-dd, hora de Bogotá), asunto, html }]. SOLO LEE.
// Se usa en «Cobertura RDL» (Informes → Herramientas) para comparar lo que RDL reportó con lo que dice la Rama.
export async function leerInformesRDL(correoBuzon, desdeISO, remitente = 'informacion@rdinlaw.com', silencioso = false){
  const params = new URLSearchParams({
    $select: 'id,subject,receivedDateTime,body',
    $top: '15',
    $filter: `receivedDateTime ge ${desdeISO}T00:00:00Z and from/emailAddress/address eq '${remitente}'`,
    $orderby: 'receivedDateTime desc',
  });
  let url = `https://graph.microsoft.com/v1.0/users/${encodeURIComponent(String(correoBuzon).trim())}/mailFolders/inbox/messages?${params.toString()}`;
  const salida = [];
  for(let pagina = 0; url && pagina < 6; pagina++){
    const pedir = async () => fetch(url, { headers: { Authorization: `Bearer ${await getMailToken(silencioso)}` } });
    let res = await pedir();
    if(!mailCompartido && (res.status === 403 || (res.status === 404 && carpetaPorDefectoInexistente(res.status, await res.clone().text())))){ usarPermisoCorreoCompartido(); res = await pedir(); }
    if(!res.ok){
      const cuerpo = await res.text();
      if(carpetaPorDefectoInexistente(res.status, cuerpo)) throw new Error(`Graph 404 al leer la bandeja de ${correoBuzon}: la sesión actual (${(account && account.username) || 'sin sesión'}) no tiene acceso a ese buzón. Pida a quien administra el buzón que le dé permiso de lectura.`);
      throw new Error(`Graph ${res.status} al leer los informes de RDL: ${cuerpo.substring(0, 240)}`);
    }
    const datos = await res.json();
    (datos.value || []).forEach(m => {
      let recibido = String(m.receivedDateTime || '').slice(0, 10);
      try{ recibido = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Bogota', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(m.receivedDateTime)); }catch(e){ /* queda la fecha UTC */ }
      salida.push({ id: m.id, recibido, asunto: m.subject || '', html: (m.body && m.body.content) || '' });
    });
    url = datos['@odata.nextLink'] || null;
  }
  return salida;
}

// Respuesta a un correo como BORRADOR (nunca la envía): conserva el hilo y el asunto «RE: …», con nuestro texto arriba, los adjuntos y la firma en línea. Responde a todos (quien pidió y quienes iban con copia).
// Se usa para contestar una «solicitud de propuesta» con la propuesta en PDF (2026-11-27).
export async function crearRespuestaBorrador({ buzon, mensajeId, htmlAntes, imagenes, adjuntos, categorias, responderATodos = true }){
  const token = await getMailToken();
  const esPropio = !buzon || String(buzon).trim().toLowerCase() === cuentaDelPortal();
  const raiz = esPropio ? 'https://graph.microsoft.com/v1.0/me' : `https://graph.microsoft.com/v1.0/users/${encodeURIComponent(buzon)}`;
  const cab = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };
  const crear = async () => fetch(`${raiz}/messages/${encodeURIComponent(mensajeId)}/${responderATodos ? 'createReplyAll' : 'createReply'}`, { method: 'POST', headers: cab, body: '{}' });
  let r1 = await crear();
  if(r1.status === 403 && !mailCompartido){ usarPermisoCorreoCompartido(); cab.Authorization = `Bearer ${await getMailToken()}`; r1 = await crear(); }
  if(!r1.ok) throw new Error(`Graph ${r1.status} al crear la respuesta: ${(await r1.text()).substring(0, 200)}`);
  const borrador = await r1.json();
  const original = (borrador.body && borrador.body.content) || '';
  const abre = /<body[^>]*>/i.exec(original);
  const contenido = abre ? original.slice(0, abre.index + abre[0].length) + htmlAntes + '<br>' + original.slice(abre.index + abre[0].length) : htmlAntes + '<br>' + original;
  const r2 = await fetch(`${raiz}/messages/${borrador.id}`, { method: 'PATCH', headers: cab, body: JSON.stringify({ categories: categorias || [], body: { contentType: 'HTML', content: contenido } }) });
  if(!r2.ok) throw new Error(`Graph ${r2.status} al preparar la respuesta: ${(await r2.text()).substring(0, 200)}`);
  const fallidas = [];
  for(const im of [...(imagenes || []), ...(adjuntos || []).map(a => ({ ...a, normal: true }))]){
    try{
      const res = await fetch(`${raiz}/messages/${borrador.id}/attachments`, { method: 'POST', headers: cab, body: JSON.stringify(im.normal
        ? { '@odata.type': '#microsoft.graph.fileAttachment', name: im.nombre, contentType: im.contentType || 'application/octet-stream', contentBytes: im.base64 }
        : { '@odata.type': '#microsoft.graph.fileAttachment', name: im.nombre, contentType: im.contentType || 'image/jpeg', contentBytes: im.base64, isInline: true, contentId: im.cid }) });
      if(!res.ok) throw new Error('Graph ' + res.status + ': ' + (await res.text()).substring(0, 160));
    }catch(err){ console.error('No se pudo adjuntar «' + im.nombre + '» a la respuesta:', err); fallidas.push(im.nombre); }
  }
  invalidarCacheCarpetasCorreo();
  return { ...(await r2.json()), imagenesFallidas: fallidas };
}

// Nombres de los adjuntos «de verdad» (no las imágenes de la firma) de UN correo del buzón (solo lectura). [] si no se pudo leer.
// Borrador de REENVÍO de un correo (2026-12-01): Graph crea en Borradores el reenvío con el texto y los adjuntos originales y el comentario; NO lo envía: la persona lo revisa, le pone el destinatario y lo manda ella.
export async function crearBorradorReenvioCorreo(correoBuzon, idMensaje, comentario){
  const url = `https://graph.microsoft.com/v1.0/users/${encodeURIComponent(String(correoBuzon).trim())}/messages/${encodeURIComponent(idMensaje)}/createForward`;
  const res = await fetch(url, { method: 'POST', headers: { Authorization: `Bearer ${await getMailToken()}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ comment: comentario || '', toRecipients: [] }) });
  if(!res.ok) throw new Error(`Graph ${res.status} al crear el borrador de reenvío: ${(await res.text()).substring(0, 200)}`);
  const j = await res.json();
  return { id: j.id, enlace: j.webLink || '' };
}
export async function leerAdjuntosCorreo(correoBuzon, idMensaje){
  try{
    const url = `https://graph.microsoft.com/v1.0/users/${encodeURIComponent(String(correoBuzon).trim())}/messages/${encodeURIComponent(idMensaje)}/attachments?$select=name,isInline&$top=30`;
    const res = await fetch(url, { headers: { Authorization: `Bearer ${await getMailToken()}` } });
    if(!res.ok) return [];
    const j = await res.json();
    return (j.value || []).filter(a => !a.isInline && a.name && !/^image\d*\.(png|jpe?g|gif)$/i.test(a.name)).map(a => a.name);
  }catch(e){ return []; }
}

// Adjuntos de un correo para guardarlos como archivos (2026-11-30): lista los que NO son imágenes en línea y baja cada uno con su contenido. Solo lectura del buzón.
export async function leerAdjuntosParaGuardar(correoBuzon, idMensaje){
  const base = `https://graph.microsoft.com/v1.0/users/${encodeURIComponent(String(correoBuzon).trim())}/messages/${encodeURIComponent(idMensaje)}/attachments`;
  const pedir = async url => fetch(url, { headers: { Authorization: `Bearer ${await getMailToken()}` } });
  const res = await pedir(`${base}?$select=id,name,contentType,size,isInline&$top=30`);
  if(!res.ok) throw new Error(`Graph ${res.status} al leer los adjuntos del correo: ${(await res.text()).substring(0, 160)}`);
  const j = await res.json();
  const lista = (j.value || []).filter(a => !a.isInline && a.name && !/^image\d*\.(png|jpe?g|gif)$/i.test(a.name) && (!a['@odata.type'] || /fileAttachment/i.test(a['@odata.type'])));
  const salida = [];
  for(const a of lista){
    const r = await pedir(`${base}/${encodeURIComponent(a.id)}/$value`);
    if(!r.ok) throw new Error(`Graph ${r.status} al bajar el adjunto «${a.name}»`);
    salida.push(new File([await r.blob()], a.name, { type: a.contentType || 'application/octet-stream' }));
  }
  return salida;
}

// Texto completo de UN correo del buzón (solo lectura), recortado: la vista previa de Graph trae apenas 255 caracteres y la fecha de una audiencia (p. ej. «Cuándo: …» de la invitación de Teams)
// suele estar más abajo. Devuelve '' si no se pudo leer.
export async function leerCuerpoCorreo(correoBuzon, idMensaje, maxCaracteres = 6000){
  try{
    const url = `https://graph.microsoft.com/v1.0/users/${encodeURIComponent(String(correoBuzon).trim())}/messages/${encodeURIComponent(idMensaje)}?$select=body`;
    const res = await fetch(url, { headers: { Authorization: `Bearer ${await getMailToken()}`, Prefer: 'outlook.body-content-type="text"' } });
    if(!res.ok) return '';
    const j = await res.json();
    return String((j.body && j.body.content) || '').replace(/\r/g, '').replace(/[ \t]+/g, ' ').slice(0, maxCaracteres);
  }catch(e){ return ''; }
}

// Fecha de notificación de una tutela (2026-10-07, pedido explícito del usuario:
// "la fecha de notificación la tomamos cuando se envíe el primer correo por parte
// de los correos que ya tienes filtrados"): el instante en que llegó el PRIMER
// correo de esa conversación enviado por un remitente permitido — no el de un
// reenvío posterior ni una fecha escrita dentro de los documentos. Devuelve el
// receivedDateTime (ISO, UTC) más antiguo o "" si no se pudo averiguar (quien
// llama debe usar entonces el correo que eligió el usuario).
export async function primerCorreoDeConversacion(correoBuzon, conversacionId, remitentesPermitidos){
  if(!conversacionId) return null;
  const token = await getMailToken();
  const params = new URLSearchParams({
    $select: 'id,from,receivedDateTime,toRecipients,ccRecipients',
    $top: '100',
    $filter: `conversationId eq '${String(conversacionId).replace(/'/g, "''")}'`,
  });
  const res = await fetch(`https://graph.microsoft.com/v1.0/users/${encodeURIComponent(correoBuzon)}/messages?${params.toString()}`, { headers: { Authorization:`Bearer ${token}` } });
  if(!res.ok) throw new Error(`Graph ${res.status}`);
  const data = await res.json();
  const permitidos = (remitentesPermitidos||[]).filter(Boolean).map(c => c.trim().toLowerCase());
  const candidatos = (data.value || [])
    .filter(m => m.receivedDateTime && (!permitidos.length || permitidos.includes((m.from?.emailAddress?.address||'').trim().toLowerCase())))
    .sort((a, b) => String(a.receivedDateTime).localeCompare(String(b.receivedDateTime)));
  const primero = candidatos[0];
  return primero ? { id: primero.id, fecha: primero.receivedDateTime, para: (primero.toRecipients || []).map(r => r.emailAddress?.address || '').filter(Boolean), cc: (primero.ccRecipients || []).map(r => r.emailAddress?.address || '').filter(Boolean) } : null;
}

// Precarga de LexIA (2026-09-25, pedido explícito del usuario) — casi todos
// los asuntos dicen "TUTELA [No.] NNNNN" en algún punto (a veces con
// prefijos como "RV:"/"VINCULA ALIANSALUD EPS"/"FALLO" antes). No hace
// falta IA para esto, es puro texto: se busca la PRIMERA vez que aparece la
// palabra "TUTELA" seguida (con o sin "No.") de un número de 4 a 6 dígitos.
export function numeroTutelaDeAsunto(asunto){
  const m = String(asunto || '').match(/TUTELA\s*(?:No\.?\s*)?(\d{4,6})/i);
  if(m) return Number(m[1]);
  // Asuntos como «TUTELA AVILA LOPEZ JORGE DAVID CC 79723901 … NIT 900.711.448-1 T° 28331» (2026-10-21, tutela 28331): el número va después de «T°», «Nº»
  // o «No.» y no pegado a la palabra TUTELA. Se toma el primer número de 4 a 6 dígitos que sigue a uno de esos marcadores.
  const texto = String(asunto || '');
  const bajo = texto.toLowerCase();
  const marcadores = ['t°', 'tº', 't.°', 'n°', 'nº', 'no.', 'no °', 'n.°'];
  for(const marcador of marcadores){
    let desde = 0, i;
    while((i = bajo.indexOf(marcador, desde)) >= 0){
      desde = i + marcador.length;
      if(i > 0 && /[a-záéíóúñ]/.test(bajo[i - 1])) continue;   // dentro de otra palabra (p. ej. «mano.» o «JUAN»)
      const resto = texto.slice(desde).trimStart();
      let digitos = '';
      for(const ch of resto){ if(ch >= '0' && ch <= '9') digitos += ch; else break; }
      const sig = resto.charAt(digitos.length), sig2 = resto.charAt(digitos.length + 1);
      const esMiles = (sig === '.' || sig === ',') && sig2 >= '0' && sig2 <= '9';   // «28.331» o «900.711»: un número con separador de miles, no un número corto de tutela
      if(digitos.length >= 4 && digitos.length <= 6 && !esMiles) return Number(digitos);
    }
  }
  return null;
}

// Cuerpo completo (texto plano, sin HTML) + adjuntos en base64 de UN correo
// puntual ya elegido por el usuario — se piden juntos porque ambos hacen
// falta para mandárselos al robot de una vez.
// Cuerpo del correo (HTML) como texto legible CONSERVANDO párrafos, saltos de
// línea y filas de tablas (2026-10-05, pedido del usuario: "no olvidar que hay
// que capturar el cuerpo del correo"). Antes se usaba stripHtml(), que junta
// todo en un solo renglón (y deja pegado el CSS de los <style> que Outlook mete
// en el correo) — la "impresión" del correo (Correo original.pdf) salía como un
// bloque ilegible y a LexIA le llegaba sin estructura. DOMParser no ejecuta
// scripts ni carga imágenes (es seguro con HTML de terceros).
function textoDeDocumento(doc){
  doc.querySelectorAll('style, script, head, title, meta, link, noscript').forEach(n => n.remove());
  doc.querySelectorAll('br').forEach(b => b.replaceWith('\n'));
  doc.querySelectorAll('td, th').forEach(c => c.append(' | '));
  doc.querySelectorAll('p, div, tr, li, h1, h2, h3, h4, h5, h6, table, blockquote, pre, hr').forEach(b => b.append('\n'));
  return (doc.body?.textContent || '')
    .split(String.fromCharCode(160)).join(' ')
    .split('\n')
    .map(l => l.replace(/[ \t]+/g, ' ').trim().replace(/(?:\s*\|)+$/, '').trim())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}
export function cuerpoCorreoComoTexto(html){
  if(!html) return '';
  return textoDeDocumento(new DOMParser().parseFromString(String(html), 'text/html'));
}

// El cuerpo del correo en su orden real, como bloques de texto y de IMAGEN (2026-10-05, pedido del usuario:
// "el correo original también incluye pantallazos, imágenes dentro del cuerpo"). Las imágenes pegadas en el
// cuerpo llegan como adjuntos "en línea" (isInline) referenciados con cid: — antes se descartaban todas junto
// con los logos de las firmas, y la impresión del correo salía sin sus capturas.
export function bloquesDelCuerpo(html, imagenes){
  if(!html) return [];
  const lista = imagenes || [];
  const porCid = new Map(lista.filter(i => i.contentId).map(i => [String(i.contentId).replace(/^<|>$/g, '').toLowerCase(), i]));
  const doc = new DOMParser().parseFromString(String(html), 'text/html');
  const usadas = new Set();
  doc.querySelectorAll('img').forEach(img => {
    const src = img.getAttribute('src') || '';
    const imagen = /^cid:/i.test(src) ? porCid.get(src.slice(4).replace(/^<|>$/g, '').toLowerCase()) : null;
    if(imagen && !usadas.has(imagen)){
      usadas.add(imagen);
      img.replaceWith('\n@@IMG' + lista.indexOf(imagen) + '@@\n');
    } else {
      img.remove();
    }
  });
  const texto = textoDeDocumento(doc);
  const bloques = [];
  texto.split(/@@IMG(\d+)@@/).forEach((trozo, i) => {
    if(i % 2 === 0){
      const t = trozo.trim();
      if(t) bloques.push({ tipo: 'texto', texto: t });
    } else if(lista[Number(trozo)]){
      bloques.push({ tipo: 'imagen', imagen: lista[Number(trozo)] });
    }
  });
  // Imágenes en línea que el HTML no referencia con cid: van al final, para no perderlas.
  lista.forEach(i => { if(!usadas.has(i)) bloques.push({ tipo: 'imagen', imagen: i }); });
  return bloques;
}

// Imagen lista para el PDF (JPEG reescalado) + sus medidas reales; null si no se puede leer.
async function imagenParaPdf(base64, tipo){
  try{
    const img = new Image();
    img.src = 'data:' + (tipo || 'image/png') + ';base64,' + base64;
    await img.decode();
    const escala = Math.min(1, 1400 / img.naturalWidth);
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(img.naturalWidth * escala));
    c.height = Math.max(1, Math.round(img.naturalHeight * escala));
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, c.width, c.height);
    ctx.drawImage(img, 0, 0, c.width, c.height);
    return { dataUrl: c.toDataURL('image/jpeg', 0.88), w: img.naturalWidth, h: img.naturalHeight };
  }catch(err){
    console.error('No se pudo leer una imagen del cuerpo del correo:', err);
    return null;
  }
}
const EXT_POR_TIPO = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/jpg': 'jpg', 'image/gif': 'gif', 'image/webp': 'webp' };
// Solo las capturas de verdad (no íconos ni logos de firma): al menos 250×120 px, máximo 10.
async function imagenesGrandesDelCuerpo(imagenes){
  const salida = [];
  for(const i of (imagenes || [])){
    if(salida.length >= 10) break;
    const info = await imagenParaPdf(i.base64, i.tipo);
    if(info && info.w >= 250 && info.h >= 120) salida.push({ ...i, ...info });
  }
  return salida;
}

export async function leerCorreoCompleto(correoBuzon, mensajeId){
  const token = await getMailToken();
  const headers = { Authorization:`Bearer ${token}` };
  const base = `https://graph.microsoft.com/v1.0/users/${encodeURIComponent(correoBuzon)}/messages/${mensajeId}`;

  const resMsg = await fetch(`${base}?$select=subject,body,from,receivedDateTime`, { headers });
  if(!resMsg.ok){
    const body = await resMsg.text();
    throw new Error(`Graph ${resMsg.status}: ${body.substring(0,300)}`);
  }
  const msg = await resMsg.json();
  // El cuerpo llega como HTML (contentType casi siempre "html") — se le
  // quitan las etiquetas para mandarle a Claude texto plano legible, mismo
  // criterio que stripHtml() ya usado en el resto de la app para "Estado"/
  // "Observaciones" de Procesos.
  const cuerpoTexto = msg.body?.contentType === 'text'
    ? String(msg.body?.content || '').replace(/\r\n/g, '\n').trim()
    : cuerpoCorreoComoTexto(msg.body?.content || '');

  // Sin $select (2026-09-23, bug real: "Could not find a property named
  // 'contentBytes' on type 'microsoft.graph.attachment'") — /attachments
  // devuelve el tipo genérico "attachment" (puede ser de archivo, de otro
  // correo incrustado, o de referencia), y ese tipo base NO tiene
  // "contentBytes" (solo el tipo derivado "fileAttachment" sí) — Graph no
  // deja pedir con $select una propiedad que no existe en el tipo base de
  // la colección. Sin $select, cada adjunto de archivo sí trae
  // contentBytes por defecto.
  const resAdj = await fetch(`${base}/attachments`, { headers });
  if(!resAdj.ok){
    const body = await resAdj.text();
    throw new Error(`Graph ${resAdj.status}: ${body.substring(0,300)}`);
  }
  const dataAdj = await resAdj.json();
  // Solo adjuntos "de archivo" normales (fileAttachment) — se descartan
  // adjuntos de tipo evento/contacto incrustados, que no traen contentBytes.
  // 2026-09-23, pedido explícito del usuario ("que la extracción sea más
  // rápida sin perder nada") — dos filtros que SOLO quitan ruido, nunca
  // contenido real de la tutela:
  // 1) isInline: true son las imágenes de la firma de correo (logos,
  //    íconos de redes) que Outlook incrusta en el cuerpo HTML — Graph las
  //    expone igual como "adjuntos", pero nunca son el documento de la
  //    tutela. Se descartan (más rápido de mandar y ya no cuentan para el
  //    límite de 40).
  // 2) Adjuntos con el MISMO contenido exacto (mismo base64) — muy común en
  //    correos "RV:"/reenviados, donde el mismo PDF queda pegado en cada
  //    ronda de reenvío. Se manda una sola copia (el contenido es idéntico,
  //    no se pierde nada).
  const vistos = new Set();
  const adjuntos = (dataAdj.value || [])
    .filter(a => a.contentBytes && !a.isInline)
    .filter(a => {
      if(vistos.has(a.contentBytes)) return false;
      vistos.add(a.contentBytes);
      return true;
    })
    .map(a => ({ nombre: a.name, tipo: a.contentType || 'application/octet-stream', base64: a.contentBytes, tamano: a.size }));

  // Capturas pegadas en el cuerpo (adjuntos en línea de tipo imagen): sin los íconos muy chicos.
  const vistosInline = new Set();
  const imagenesCuerpo = (dataAdj.value || [])
    .filter(a => a.contentBytes && a.isInline && /^image\//i.test(a.contentType || '') && (a.size || 0) >= 8000)
    .filter(a => { if(vistosInline.has(a.contentBytes)) return false; vistosInline.add(a.contentBytes); return true; })
    .map(a => ({ contentId: a.contentId || '', nombre: a.name, tipo: a.contentType, base64: a.contentBytes, tamano: a.size }));
  const bloques = msg.body?.contentType === 'text'
    ? (cuerpoTexto ? [{ tipo: 'texto', texto: cuerpoTexto }] : [])
    : bloquesDelCuerpo(msg.body?.content || '', imagenesCuerpo);

  return {
    asunto: msg.subject || '(sin asunto)',
    remitente: msg.from?.emailAddress?.address || '',
    fecha: msg.receivedDateTime,
    cuerpo: cuerpoTexto,
    adjuntos,
    imagenesCuerpo,
    bloques,
  };
}

// Precarga de LexIA (2026-09-25, pedido explícito del usuario: "que apenas
// ingresen al portal cargue la lectura" del correo de la SIGUIENTE tutela
// que todavía no esté en la lista) — misma llamada al robot que hacía
// LeerCorreoTutelaModal.handleExtraer, sacada a una función propia para que
// tanto el botón "Extraer con LexIA" como la precarga automática usen
// EXACTAMENTE la misma lógica (correcciones incluidas), sin duplicar código.
// Lanza si el robot no está configurado o responde con error.
// Traduce los errores técnicos del robot/API a un mensaje que el usuario
// entienda y sepa qué hacer (2026-10-06, revisión pedida por el usuario).
function mensajeErrorLexIA(msg){
  const m = String(msg || '');
  if(/prompt is too long/i.test(m)){
    return 'Los adjuntos de este correo son demasiado largos para que LexIA los lea. Los adjuntos quedan guardados en la carpeta de la tutela en OneDrive; llena los datos a mano.';
  }
  if(/credit balance|purchase credits|billing|insufficient (funds|credit)/i.test(m)){
    return 'Se acabó el saldo de la API de Claude. Recárgalo en console.anthropic.com, o mientras tanto usa la página "LexIA Plan B" (los adjuntos ya quedaron guardados en la carpeta de la tutela en OneDrive).';
  }
  if(/overloaded|rate.?limit|\b(429|529)\b/i.test(m)){
    return 'LexIA está saturada en este momento. Espera un minuto y vuelve a intentarlo.';
  }
  if(/no lleg[oó] un JSON v[aá]lido|payload too large|request entity too large|\b413\b/i.test(m)){
    return 'Los adjuntos de este correo pesan demasiado para enviarlos a LexIA. Los adjuntos quedan guardados en la carpeta de la tutela en OneDrive; llena los datos a mano.';
  }
  if(/image.*(5 ?MB|exceeds)|could not process (image|pdf)|invalid base64|unsupported (image|media)/i.test(m)){
    return 'LexIA no pudo leer uno de los adjuntos (formato dañado o no soportado). Los adjuntos quedan guardados en la carpeta de la tutela en OneDrive; llena los datos a mano.';
  }
  if(/timed? ?out|timeout|\b(502|504)\b|gateway/i.test(m)){
    return 'LexIA tardó demasiado en responder (el correo trae mucho para leer). Vuelve a intentarlo; si se repite, llena los datos a mano (los adjuntos quedan guardados en la carpeta de la tutela en OneDrive).';
  }
  return m;
}

export async function extraerTutelaConLexIA(correoBuzon, mensajeId, tutelas, robotUrl, onedriveCarpetaUrl, fechaCorreoISO, temas){
  if(!robotUrl) throw new Error('Falta terminar de instalar LexIA (ROBOT_CLAUDE_URL en config.js).');
  const completo = await leerCorreoCompleto(correoBuzon, mensajeId);
  // Guarda los adjuntos originales en OneDrive para el "plan B" (ver nota de
  // guardarAdjuntosOriginalesEnOneDrive). Se ARRANCA ya, antes de llamar a
  // Claude (así quedan guardados aunque esa llamada falle por falta de
  // saldo), pero SIN esperarlo: antes se esperaba, y en un correo con
  // adjuntos pesados dejaba al usuario mirando "Extrayendo…" minutos antes
  // de que Claude siquiera empezara. Nunca debe romper la extracción normal.
  // Usa la versión que SE SALTA el trabajo si la carpeta ya se dejó lista
  // con el botón "Extraer adjuntos" (2026-09-30).
  const numeroTutela = numeroTutelaDeAsunto(completo.asunto);
  // La promesa se devuelve (guardadoAdjuntos) para que el modal pueda esperar
  // a que termine y avisar al usuario con un resumen de lo que quedó en la
  // carpeta — nunca rechaza (resuelve con { error } si falla).
  let guardadoAdjuntos = Promise.resolve(null);
  if(onedriveCarpetaUrl && numeroTutela){
    guardadoAdjuntos = asegurarAdjuntosOriginalesEnOneDrive(onedriveCarpetaUrl, numeroTutela, completo)
      .catch(err => {
        console.error('No se pudieron guardar los adjuntos originales en OneDrive (plan B):', err);
        return { error: err };
      });
  }
  // Temas oficiales por Prestación (los reales de SharePoint): LexIA debe elegir uno tal cual para que el desplegable quede seleccionado.
  const temasOficiales = {};
  (temas || []).forEach(t => {
    const pr = String(t.PrestacionTema || '').trim(), nombre = String(t.Nombre || '').trim();
    if(!pr || !nombre) return;
    (temasOficiales[pr] = temasOficiales[pr] || []);
    if(!temasOficiales[pr].includes(nombre)) temasOficiales[pr].push(nombre);
  });
  const correcciones = (tutelas || [])
    .filter(t => t.CorreccionIA)
    .sort((a,b) => (Number(b.NoTutela)||0) - (Number(a.NoTutela)||0))
    .slice(0, 150)
    .map(t => ({ noTutela: t.NoTutela, temaActual: t.Tema, correccion: stripHtml(t.CorreccionIA) }));
  // Solo se mandan los adjuntos que caben en los topes y que la API acepta
  // (ver adjuntosLexIA.js) — un anexo larguísimo pasaba el límite de
  // 1.000.000 de tokens (error real 2026-10-06), y una imagen en formato no
  // soportado/pesada o un PDF dañado hacía que la API rechazara TODO. Los
  // omitidos se devuelven para avisarle al usuario.
  // Las capturas pegadas en el cuerpo del correo también se le dan a LexIA (pueden traer datos de la tutela).
  const capturas = (await imagenesGrandesDelCuerpo(completo.imagenesCuerpo)).map((i, n) => ({
    nombre: 'Imagen en el cuerpo del correo ' + (n + 1) + '.' + (EXT_POR_TIPO[String(i.tipo).toLowerCase()] || 'png'),
    tipo: i.tipo, base64: i.base64,
  }));
  const { seleccionados, omitidos } = await seleccionarAdjuntosParaLexIA([...completo.adjuntos, ...capturas]);
  // El cuerpo de un "RV:" con toda la cadena de reenvíos puede ser enorme.
  const cuerpoParaIA = completo.cuerpo.length > 60000 ? completo.cuerpo.slice(0, 60000) + '…' : completo.cuerpo;

  let pendientes = seleccionados;
  let data = null;
  for(let intento = 0; intento < 3; intento++){
    let res;
    try{
      res = await fetch(robotUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          asunto: completo.asunto,
          cuerpo: cuerpoParaIA,
          // Día en que llegó el correo — el robot se lo da a Claude como
          // referencia para la fecha de notificación.
          fechaCorreo: fechaCorreoISO || '',
          adjuntos: pendientes.map(a => ({ nombre: a.nombre, tipo: a.tipo, base64: a.base64 })),
          correcciones,
          temasOficiales,
        }),
      });
    }catch{
      // fetch solo lanza si no hubo respuesta (sin internet, el servidor cortó
      // la conexión por tiempo/tamaño, o el robot no está accesible).
      throw new Error('No se pudo comunicar con LexIA (el servidor no respondió). Revisa tu conexión; si el correo trae adjuntos pesados, llena los datos a mano (los adjuntos se guardan en la carpeta de la tutela en OneDrive).');
    }
    let crudo = '';
    try{ crudo = await res.text(); }catch{ crudo = ''; }
    try{ data = JSON.parse(crudo); }catch{ data = null; }
    if(res.ok && data && !data.error) break;
    // Un «500» sin JSON no lo escribió el robot: lo devolvió el hosting (el proceso se cortó por tiempo o memoria, o un error de PHP sin capturar).
    const sinJson = !data && res.status >= 500;
    const msg = (data && data.error) || (sinJson
      ? `El servidor de LexIA se cortó sin dar explicación (código ${res.status}); suele pasar cuando el correo trae adjuntos pesados o la lectura tarda demasiado. Vuelve a intentarlo; si se repite, llena los datos a mano (los adjuntos quedan guardados en la carpeta de la tutela en OneDrive) y avisa para revisar el registro del robot (diagnostico.log).`
      : `LexIA respondió con error (código ${res.status}).`);
    // Un PDF protegido con contraseña que el robot no pudo abrir tumba toda
    // la solicitud — se reintenta sin ESE archivo (y se avisa que se omitió).
    const protegido = /El adjunto "(.+?)" viene protegido/.exec(msg);
    if(protegido && intento < 2){
      const antes = pendientes.length;
      pendientes = pendientes.filter(a => a.nombre !== protegido[1]);
      if(pendientes.length < antes){
        omitidos.push({ nombre: protegido[1], motivo: 'protegido con contraseña que no se pudo abrir' });
        data = null;
        continue;
      }
    }
    throw new Error(mensajeErrorLexIA(msg));
  }
  const registros = Array.isArray(data.registros) ? data.registros : [data.campos || {}];
  return { asunto: completo.asunto, cuerpo: completo.cuerpo, registros: registros.map(r => ({ ...r, _creado: false })), documentos: Array.isArray(data.documentos) ? data.documentos : [], omitidos, guardadoAdjuntos };
}

// ============================================================
// Guardar la lectura de LexIA en OneDrive (2026-09-29, pedido explícito
// del usuario: "que si se cierra el navegador no se pierda lo que leyó la
// IA" + "si se vuelve a consultar esa tutela, que diga que ya fue
// analizada y pregunte qué se necesita de ella"). Por cada tutela queda
// una subcarpeta "Tutela N" (dentro de TUTELAS_ONEDRIVE_CARPETA_URL, ver
// config.js) con un .txt: el correo completo + los datos que extrajo
// Claude, en texto legible, MÁS un bloque JSON delimitado al final que el
// portal usa para releer esos mismos datos sin llamar de nuevo a la IA.
// Reusa `codificarUrlCompartida`/`graphFetch` (Sites.ReadWrite.All, ya
// aprobado en Azure AD) — mismo patrón ya probado en producción por
// `resolverCarpetaSiigo`/`subirDocumentoCorporativo` más abajo en este
// archivo: un enlace de "compartir" de OneDrive resuelve igual que uno de
// SharePoint, no hace falta ningún permiso nuevo de Files.ReadWrite.All.
// ============================================================

// Cache por sesión (mismo criterio que carpetaSiigo) — no vuelve a
// resolver el enlace compartido en cada extracción.
let carpetaLexIAOneDrive = null;
async function resolverCarpetaLexIAOneDrive(urlCarpeta){
  if(carpetaLexIAOneDrive) return carpetaLexIAOneDrive;
  const id = codificarUrlCompartida(urlCarpeta);
  const item = await graphFetch(`/shares/${id}/driveItem?$select=id,parentReference`);
  carpetaLexIAOneDrive = { driveId: item.parentReference.driveId, folderId: item.id };
  return carpetaLexIAOneDrive;
}

// Dirección de la carpeta de UNA tutela («28516 Tutela», o «Tutela 28516» en las dos más antiguas) dentro de la carpeta de tutelas de OneDrive, o null si todavía no existe (se crea al leer la tutela con LexIA).
export async function urlCarpetaDeTutela(urlCarpeta, numeroTutela){
  const n = String(numeroTutela ?? '').trim();
  if(!urlCarpeta || !n) return null;
  const base = await resolverCarpetaLexIAOneDrive(urlCarpeta);
  for(const nombre of [`${n} Tutela`, `Tutela ${n}`]){
    try{
      const it = await graphFetch(`/drives/${base.driveId}/items/${base.folderId}:/${encodeURIComponent(nombre)}?$select=id,webUrl,folder`);
      if(it && it.webUrl) return it.webUrl;
    }catch(e){ if(!/Graph 404|404/.test(String((e && e.message) || e))) throw e; }
  }
  return null;
}

// Nombre fijo (no lleva fecha) — así una re-extracción de la misma tutela
// ACTUALIZA el mismo archivo en vez de ir acumulando copias.
// Orden "N Tutela" (2026-09-29, pedido explícito del usuario viendo la
// carpeta real en OneDrive: "primero coloca el número después tutelas") —
// antes era "Tutela N". `rutaLexIAVieja` se mantiene para las carpetas que
// ya se habían creado con el nombre anterior (27918/28195), tanto para
// LEER esas 2 como para que `listarTutelasAnalizadasEnOneDrive` las siga
// reconociendo — no hace falta renombrarlas a mano, ambos formatos
// conviven mientras existan.
function rutaLexIA(numeroTutela){
  return `${numeroTutela} Tutela/Lectura LexIA.txt`;
}
function rutaLexIAVieja(numeroTutela){
  return `Tutela ${numeroTutela}/Lectura LexIA.txt`;
}

const MARCADOR_JSON_INICIO = '<<<DATOS_JSON — no borrar, el portal lo usa para releer esta tutela sin llamar de nuevo a la IA>>>';
const MARCADOR_JSON_FIN = '<<<FIN_DATOS_JSON>>>';

// ---------------------------------------------------------------------------
// "Lectura LexIA.txt" — archivo de conocimiento de UNA tutela (2026-10-09, pedido del usuario: que tenga
// ordenados y completos todos los datos para poder contestar la tutela, y que el artefacto y Pregúntame
// lean todo de ahí). Se organiza en 5 secciones:
//   1. DATOS DEL PORTAL     — lo que el abogado guardó en el formulario de Tutelas
//   2. DATOS DEL CORREO     — asunto, remitente, fecha y cuerpo del correo recibido
//   3. DATOS DE LA TUTELA   — la lectura de LexIA (campos del formulario + Análisis)
//   4. DATOS DE LOS ANEXOS  — qué es cada documento adjunto y qué trae de importante
//   5. SOLICITUD DE PRUEBAS Y RESPUESTAS DE LAS ÁREAS
// Todo el contenido vive también como JSON al final (el "estado"); el texto se regenera de ese estado cada
// vez que algo cambia (extracción, guardado en el portal, respuestas de las áreas), así nunca se pisan.
// ---------------------------------------------------------------------------
function textoPlanoLectura(valor){
  if(valor == null) return '';
  if(typeof valor === 'object') return JSON.stringify(valor);
  return String(valor);
}
function construirTextoDesdeEstado(e){
  const L = [];
  const seccion = (n, titulo) => { L.push(''); L.push(`################ ${n}. ${titulo} ################`); L.push(''); };
  L.push(`TUTELA No. ${e.numero}`);
  L.push(`Analizado por LexIA el ${e.analizado || new Date().toLocaleString('es-CO')}`);
  if(e.actualizado) L.push(`Última actualización del archivo: ${e.actualizado}`);
  (e.actuaciones || []).forEach(a => L.push('Actuación registrada: ' + a.tipo + (a.detalle ? ' (' + a.detalle + ')' : '') + (a.cliente ? ' · ' + a.cliente : '') + ' — hecha por ' + (a.por === 'artefacto' ? 'el artefacto (Plan B)' : 'el portal') + ' el ' + a.fecha + (a.archivo ? ' · ' + a.archivo : '') + '.'));
  L.push('Este archivo reúne lo necesario para contestar la tutela: 1) datos del portal, 2) datos del correo, 3) datos de la tutela (lectura de LexIA), 4) datos de los anexos, 5) solicitud de pruebas y respuestas de las áreas y 6) todos los correos que mencionan la tutela.');

  seccion(1, 'DATOS DEL PORTAL');
  if(e.portal && e.portal.campos){
    L.push(`Guardados en el portal el ${e.portal.guardado || ''}`);
    Object.entries(e.portal.campos).forEach(([clave, valor]) => { if(textoPlanoLectura(valor) !== '') L.push(`${clave}: ${textoPlanoLectura(valor)}`); });
  } else {
    L.push('Todavía no se ha guardado esta tutela en el portal (cuando se guarde, sus datos aparecerán aquí).');
  }

  seccion(2, 'DATOS DEL CORREO');
  L.push(`Asunto: ${e.asunto || ''}`);
  if(e.correo?.de) L.push(`De: ${e.correo.de}`);
  if(e.correo?.recibido) L.push(`Recibido: ${e.correo.recibido}`);
  L.push('');
  L.push(e.cuerpo || '(sin cuerpo)');

  seccion(3, 'DATOS DE LA TUTELA (lectura de LexIA)');
  const registros = e.registros || [];
  L.push(`${registros.length} registro${registros.length === 1 ? '' : 's'} (uno por cada cliente señalado en la tutela).`);
  registros.forEach((r, i) => {
    L.push('');
    L.push(`--- Registro ${i + 1}${r.Cliente ? ' — ' + r.Cliente : ''} ---`);
    Object.entries(r).forEach(([clave, valor]) => {
      if(clave === '_creado' || clave === '_solicitud' || clave === 'Analisis') return;
      L.push(`${clave}: ${textoPlanoLectura(valor)}`);
    });
    if(r.Analisis && typeof r.Analisis === 'object' && Object.keys(r.Analisis).length){
      L.push('ANÁLISIS DE LEXIA:');
      Object.entries(r.Analisis).forEach(([clave, valor]) => { if(textoPlanoLectura(valor) !== '') L.push(`  ${clave}: ${textoPlanoLectura(valor)}`); });
    }
  });

  seccion(4, 'DATOS DE LOS ANEXOS');
  const documentos = e.documentos || [];
  if(documentos.length){
    documentos.forEach((d, i) => {
      L.push(`${i + 1}. ${d.nombre || '(sin nombre)'}${d.tipo ? ' — ' + d.tipo : ''}`);
      if(d.resumen) L.push(`   ${d.resumen}`);
    });
  } else {
    L.push('(LexIA no dejó resumen de los anexos en esta lectura.)');
  }
  if(e.omitidos && e.omitidos.length){
    L.push('');
    L.push('Archivos que LexIA NO leyó: ' + e.omitidos.map(o => `${o.nombre}${o.motivo ? ' (' + o.motivo + ')' : ''}`).join('; '));
  }

  seccion(5, 'SOLICITUD DE PRUEBAS Y RESPUESTAS DE LAS ÁREAS');
  const solicitudes = e.solicitudes || [];
  if(solicitudes.length){
    solicitudes.forEach(sol => {
      L.push(`Solicitud: ${sol.asunto || ''} — ${sol.enviado ? 'ENVIADA' : 'en borrador (sin enviar)'}${sol.fecha ? ' el ' + sol.fecha : ''}`);
      (sol.areas || []).forEach(a => {
        L.push(`  - ${a.entidad} · ${a.area}: ${a.respondio ? 'RESPONDIÓ' + (a.fechaRespuesta ? ' el ' + a.fechaRespuesta : '') : 'sin respuesta todavía'}`);
      });
    });
  } else {
    L.push('Todavía no hay una solicitud de pruebas registrada para esta tutela.');
  }
  const respuestas = e.respuestasAreas || [];
  respuestas.forEach(rp => {
    L.push('');
    L.push(`--- Respuesta de ${rp.entidad} · ${rp.area} — ${rp.fecha || ''} ---`);
    L.push(`De: ${rp.de || ''}`);
    if(rp.asunto) L.push(`Asunto: ${rp.asunto}`);
    if(rp.adjuntos && rp.adjuntos.length) L.push(`Adjuntos (guardados en la carpeta "Respuestas de áreas"): ${rp.adjuntos.join('; ')}`);
    L.push('');
    L.push(rp.cuerpo || '(sin texto)');
  });

  seccion(6, 'TODOS LOS CORREOS DE LA TUTELA (de cualquier remitente)');
  const correosTutela = (e.correosTutela || []).filter(c => !esCorreoGeneradoPorElPortal(c.asunto));
  if(correosTutela.length){
    L.push(`${correosTutela.length} correo${correosTutela.length === 1 ? '' : 's'} que mencionan esta tutela, del más antiguo al más reciente. Sirven para saber qué pruebas o respuestas ya llegaron antes de pedirlas de nuevo.`);
    correosTutela.forEach((c, i) => {
      L.push('');
      L.push(`--- Correo ${i + 1} — ${c.fecha || ''} — ${c.clase || ''} ---`);
      L.push(`De: ${c.de || ''}`);
      L.push(`Asunto: ${c.asunto || ''}`);
      if(c.adjuntos && c.adjuntos.length) L.push(`Adjuntos${c.archivo ? ' (guardados en la carpeta "Correos de la tutela")' : ''}: ${c.adjuntos.join('; ')}`);
      L.push('');
      L.push(c.resumen || '(sin texto)');
    });
  } else {
    L.push('Todavía no se han leído todos los correos de esta tutela (botón «Leer todos los correos de esta tutela» en el portal).');
  }

  L.push('');
  L.push(MARCADOR_JSON_INICIO);
  L.push(JSON.stringify({
    asunto: e.asunto || '', cuerpo: e.cuerpo || '', registros: (registros || []).map(r => { const { _creado, _solicitud, ...limpio } = r; return limpio; }),
    documentos, omitidos: e.omitidos || [], correo: e.correo || {}, analizado: e.analizado || '', portal: e.portal || null,
    solicitudes, respuestasAreas: respuestas, correosTutela: e.correosTutela || [], carpetaTutelaUri: e.carpetaTutelaUri || '', correosVerificado: e.correosVerificado || '', actuaciones: e.actuaciones || [],
  }));
  L.push(MARCADOR_JSON_FIN);
  return L.join('\n');
}

// Lee el estado de un archivo ya existente (nuevo formato o el anterior, que solo traía asunto/cuerpo/registros).
function leerEstadoDeTexto(texto, numero){
  const ini = texto.indexOf(MARCADOR_JSON_INICIO), fin = texto.indexOf(MARCADOR_JSON_FIN);
  if(ini === -1 || fin === -1) return null;
  let datos;
  try{ datos = JSON.parse(texto.slice(ini + MARCADOR_JSON_INICIO.length, fin).trim()); }catch{ return null; }
  const unaLinea = (re) => { const m = re.exec(texto); return m ? m[1].trim() : ''; };
  const correo = datos.correo && (datos.correo.de || datos.correo.recibido) ? datos.correo : {
    de: unaLinea(/^De: (.*)$/m),
    recibido: unaLinea(/^Recibido: (.*)$/m),
  };
  return {
    numero: String(numero),
    analizado: datos.analizado || unaLinea(/^Analizado por LexIA(?: \(Plan B\))? el (.*)$/m),
    asunto: datos.asunto || '',
    cuerpo: datos.cuerpo || '',
    correo,
    registros: Array.isArray(datos.registros) ? datos.registros : [],
    documentos: Array.isArray(datos.documentos) ? datos.documentos : [],
    omitidos: Array.isArray(datos.omitidos) ? datos.omitidos : [],
    portal: datos.portal || null,
    solicitudes: Array.isArray(datos.solicitudes) ? datos.solicitudes : [],
    respuestasAreas: Array.isArray(datos.respuestasAreas) ? datos.respuestasAreas : [],
    correosTutela: Array.isArray(datos.correosTutela) ? datos.correosTutela : [],
    carpetaTutelaUri: datos.carpetaTutelaUri || '',
    correosVerificado: datos.correosVerificado || '',
    actuaciones: Array.isArray(datos.actuaciones) ? datos.actuaciones : [],
  };
}
// { estado, ruta } del archivo de esta tutela (nombre nuevo o viejo), o null si no existe.
async function leerEstadoLectura(driveId, folderId, numero){
  for(const ruta of [rutaLexIA(numero), rutaLexIAVieja(numero)]){
    const texto = await leerArchivoOneDrive(driveId, folderId, ruta);
    if(texto){
      const estado = leerEstadoDeTexto(texto, numero);
      if(estado) return { estado, ruta };
    }
  }
  return null;
}
async function escribirEstadoLectura(driveId, folderId, ruta, estado){
  cacheCasoEscrito.clear();
  estado.actualizado = new Date().toLocaleString('es-CO');
  // Enlace directo a la carpeta de esta tutela (por su identificador): el artefacto lo usa para encontrar «Correos de la tutela».
  try{
    const carpetaTutela = ruta.replace(/\/[^\/]*$/, '');
    const it = await graphFetch(`/drives/${driveId}/items/${folderId}:/${encodeURIComponent(carpetaTutela).replace(/%2F/g, '/')}?$select=id`);
    if(it?.id) estado.carpetaTutelaUri = `file:///${driveId}/${it.id}`;
  }catch(err){ /* sin enlace: el artefacto la busca por su nombre */ }
  const texto = construirTextoDesdeEstado(estado);
  const subir = (rutaArchivo) => graphFetch(`/drives/${driveId}/items/${folderId}:/${encodeURIComponent(rutaArchivo).replace(/%2F/g, '/')}:/content`, {
    method: 'PUT',
    headers: { 'Content-Type': 'text/plain; charset=utf-8' },
    body: texto,
  });
  await subir(ruta);
  // Copia dentro de "Adjuntos originales" (2026-10-09): el artefacto Plan B encuentra esa subcarpeta con el buscador de SharePoint
  // aunque la carpeta de la tutela (recién creada) todavía no esté indexada, y así puede leer todo desde "Lectura LexIA.txt".
  // Es solo una copia de consulta: la que manda es la de la carpeta de la tutela. Si falla, no importa.
  try{ await subir(ruta.replace(/\/Lectura LexIA\.txt$/, '/Adjuntos originales/Lectura LexIA.txt')); }
  catch(err){ console.error('No se pudo dejar la copia de la lectura en Adjuntos originales:', err); }
}

// Se llama justo después de un "Extraer con LexIA" exitoso — sube (o reemplaza) el archivo de esta tutela. Si
// ya existía, conserva lo que ya tenía del portal, la solicitud de pruebas y las respuestas de las áreas.
// Lanza si falla (quien llama decide si avisa o solo lo registra, sin romper el flujo de extracción).
export async function guardarLecturaLexIAEnOneDrive(urlCarpeta, numeroTutela, mensaje, asunto, cuerpo, registros, documentos = [], omitidos = []){
  const { driveId, folderId } = await resolverCarpetaLexIAOneDrive(urlCarpeta);
  const previo = await leerEstadoLectura(driveId, folderId, numeroTutela).catch(() => null);
  const estado = {
    ...(previo ? { portal: previo.estado.portal, solicitudes: previo.estado.solicitudes, respuestasAreas: previo.estado.respuestasAreas, correosTutela: previo.estado.correosTutela, correosVerificado: previo.estado.correosVerificado, actuaciones: previo.estado.actuaciones } : {}),
    numero: String(numeroTutela),
    analizado: new Date().toLocaleString('es-CO'),
    asunto, cuerpo,
    correo: {
      de: mensaje?.remitenteNombre || mensaje?.remitente ? `${mensaje.remitenteNombre || ''} <${mensaje.remitente || ''}>` : (previo?.estado.correo?.de || ''),
      recibido: mensaje?.fecha ? new Date(mensaje.fecha).toLocaleString('es-CO') : (previo?.estado.correo?.recibido || ''),
    },
    registros, documentos, omitidos: (omitidos || []).map(o => ({ nombre: o.nombre, motivo: o.motivo })),
  };
  await escribirEstadoLectura(driveId, folderId, rutaLexIA(numeroTutela), estado);
}

// Pedido del usuario 2026-10-09: lo que luego se guarda en el portal (juzgado, proceso, fechas, tema...) también
// debe quedar en este archivo (sección 1) y en el registro de ese cliente, para que Pregúntame y el artefacto
// vean los datos finales y no los del primer intento de LexIA. Se llama (en segundo plano) cada vez que se
// guarda una tutela. Solo actualiza un archivo que YA exista. Devuelve true si lo actualizó.
const CAMPOS_TUTELA_EN_LECTURA = ['NoTutela', 'Entidad', 'Cliente', 'TipoVinculacionEntidad', 'Prestacion', 'Departamento', 'Ciudad', 'Juzgado', 'Proceso', 'FechaNotificacion', 'FechaVencimiento', 'TipoRespuesta', 'MedidaCautelar', 'AgenciaOficiosa', 'Usuario', 'NoIdentificacion', 'Correo', 'Tema'];
function valorTutelaParaLectura(campo, valor){
  if(valor == null) return '';
  if(typeof valor === 'object') valor = valor.Value ?? valor.value ?? valor.LookupValue ?? valor.name ?? '';
  if(campo === 'MedidaCautelar' || campo === 'AgenciaOficiosa'){
    if(valor === true || /^s[ií]$/i.test(String(valor).trim())) return 'Sí';
    if(valor === false || /^no$/i.test(String(valor).trim())) return 'No';
    return '';
  }
  if(campo === 'FechaNotificacion' || campo === 'FechaVencimiento') return String(valor).slice(0, 10);
  return stripHtml(String(valor)).trim();
}
export async function actualizarLecturaLexIAConTutela(urlCarpeta, tutela){
  const numero = String(tutela?.NoTutela ?? '').trim();
  if(!urlCarpeta || !numero) return false;
  const { driveId, folderId } = await resolverCarpetaLexIAOneDrive(urlCarpeta);
  const leido = await leerEstadoLectura(driveId, folderId, numero);
  if(!leido) return false;
  const { estado, ruta } = leido;
  const clienteGuardado = normalize(valorTutelaParaLectura('Cliente', tutela.Cliente));
  let indice = estado.registros.findIndex(r => normalize(r.Cliente || '') === clienteGuardado);
  if(indice === -1 && estado.registros.length === 1 && !clienteGuardado) indice = 0;
  if(indice === -1){ estado.registros.push({}); indice = estado.registros.length - 1; }
  const registro = estado.registros[indice];
  const campos = {};
  CAMPOS_TUTELA_EN_LECTURA.forEach(campo => {
    const v = valorTutelaParaLectura(campo, tutela[campo]);
    if(v !== ''){ registro[campo] = v; campos[campo] = v; } // lo vacío del portal no borra lo que LexIA ya había leído
  });
  const solicita = stripHtml(String(tutela.Solicita ?? '')).trim();
  if(solicita){ registro.Solicita = solicita; campos.Solicita = solicita; }
  const abogado = valorTutelaParaLectura('AbogadoRespuesta', tutela.AbogadoRespuesta);
  if(abogado) campos.AbogadoRespuesta = abogado;
  // Sección 1: una entrada por cliente guardado (una tutela con 2 clientes tiene 2 filas en el portal).
  const previoPortal = estado.portal && estado.portal.porCliente ? estado.portal.porCliente : {};
  previoPortal[clienteGuardado || 'sin cliente'] = campos;
  const guardado = new Date().toLocaleString('es-CO');
  const todos = Object.values(previoPortal);
  estado.portal = { guardado, porCliente: previoPortal, campos: todos.length === 1 ? todos[0] : undefined };
  if(todos.length > 1){
    // Con varios clientes se muestra cada uno con el cliente como prefijo.
    estado.portal.campos = {};
    Object.entries(previoPortal).forEach(([cli, c]) => Object.entries(c).forEach(([k, v]) => { estado.portal.campos[`${k} [${(c.Cliente || cli).slice(0, 18)}]`] = v; }));
  }
  await escribirEstadoLectura(driveId, folderId, ruta, estado);
  return true;
}


function base64ABytes(base64){
  const binario = atob(base64);
  const bytes = new Uint8Array(binario.length);
  for(let i=0; i<binario.length; i++) bytes[i] = binario.charCodeAt(i);
  return bytes;
}

function arrayBufferABase64(buffer){
  let binario = '';
  const bytes = new Uint8Array(buffer);
  const TAMANO_BLOQUE = 0x8000;
  for(let i=0; i<bytes.length; i+=TAMANO_BLOQUE){
    binario += String.fromCharCode.apply(null, bytes.subarray(i, i+TAMANO_BLOQUE));
  }
  return btoa(binario);
}

// "Impresión" del correo (2026-09-30, pedido explícito del usuario: "hacer
// una impresión del mismo correo para leer todo su contenido") — un PDF
// simple y legible con el asunto/remitente/fecha/cuerpo completos, para que
// el correo se pueda abrir y leer igual que cualquier adjunto real, sin
// depender del portal. Import dinámico de jsPDF (igual que el resto de
// lib/informes*.js) para no engordar el bundle principal con una librería
// que casi nadie carga en cada visita.
export async function construirPdfCorreoBase64(numeroTutela, correo, titulo){
  const { default: jsPDF } = await import('jspdf');
  const doc = new jsPDF({ unit:'mm', format:'a4' });
  const margen = 18;
  const anchoUtil = doc.internal.pageSize.getWidth() - margen*2;
  const altoMaximo = doc.internal.pageSize.getHeight() - margen;
  let y = margen;
  doc.setFont('helvetica','bold'); doc.setFontSize(13);
  doc.text(`TUTELA No. ${numeroTutela || '—'} — ${titulo || 'Correo original'}`, margen, y); y += 8;
  doc.setFont('helvetica','normal'); doc.setFontSize(10);
  doc.text(`Asunto: ${correo.asunto || ''}`, margen, y); y += 6;
  if(correo.remitente){ doc.text(`De: ${correo.remitente}`, margen, y); y += 6; }
  if(correo.fecha){ doc.text(`Recibido: ${new Date(correo.fecha).toLocaleString('es-CO')}`, margen, y); y += 6; }
  y += 4;
  // La fuente estándar de jsPDF solo dibuja los caracteres de Windows-1252
  // (tildes, ñ, comillas curvas, guion largo, viñeta…); emojis y símbolos
  // raros salían como basura — se reemplazan por un espacio.
  const limpiar = t => t.replace(/[^\n -~\u00A0-\u00FF\u2013\u2014\u2018\u2019\u201C\u201D\u2022\u2026\u20AC\u2122]/g, ' ');
  const bloques = (correo.bloques && correo.bloques.length) ? correo.bloques : [{ tipo: 'texto', texto: correo.cuerpo || '(sin cuerpo)' }];
  for(const bloque of bloques){
    if(bloque.tipo === 'texto'){
      for(const linea of doc.splitTextToSize(limpiar(bloque.texto), anchoUtil)){
        if(y > altoMaximo){ doc.addPage(); y = margen; }
        doc.text(linea, margen, y);
        y += 5;
      }
      y += 2;
    } else {
      const info = await imagenParaPdf(bloque.imagen.base64, bloque.imagen.tipo);
      if(!info || info.w < 250 || info.h < 120) continue; // íconos/logos de firma
      // Tamaño natural (96 dpi) sin pasar del ancho útil ni del alto de la hoja.
      const maxAlto = altoMaximo - margen;
      let dw = Math.min(anchoUtil, info.w * 25.4 / 96);
      let dh = dw * info.h / info.w;
      if(dh > maxAlto){ dh = maxAlto; dw = dh * info.w / info.h; }
      if(y + dh > altoMaximo){ doc.addPage(); y = margen; }
      doc.addImage(info.dataUrl, 'JPEG', margen, y, dw, dh);
      y += dh + 4;
    }
  }
  return arrayBufferABase64(doc.output('arraybuffer'));
}

// "Plan B" para cuando se acabe el saldo de la API de Claude (2026-09-29,
// pedido explícito del usuario) — guarda los adjuntos ORIGINALES (el PDF/
// imagen tal cual llegó, no solo el resumen de texto que ya guarda
// guardarLecturaLexIAEnOneDrive) en una subcarpeta "Adjuntos originales"
// dentro de la carpeta de esta tutela. Sirven para que, si el robot de
// cPanel no puede llamar a Claude (sin saldo), se puedan volver a leer
// desde otra vía (una página aparte que use tu cuenta de Claude, no el
// saldo de la API) sin tener que ir a buscarlos al correo de nuevo.
// `correo` es el objeto completo que devuelve leerCorreoCompleto (asunto,
// remitente, fecha, cuerpo, adjuntos). SIEMPRE sobreescribe lo que ya
// hubiera — quien llama decide si vale la pena saltarse esto cuando la
// carpeta ya existe (ver asegurarAdjuntosOriginalesEnOneDrive más abajo).
export async function guardarAdjuntosOriginalesEnOneDrive(urlCarpeta, numeroTutela, correo){
  const { driveId, folderId } = await resolverCarpetaLexIAOneDrive(urlCarpeta);
  const rutaCorreo = `${numeroTutela} Tutela/Adjuntos originales/Correo original.pdf`;
  const pdfBase64 = await construirPdfCorreoBase64(numeroTutela, correo);
  await graphFetch(`/drives/${driveId}/items/${folderId}:/${encodeURIComponent(rutaCorreo).replace(/%2F/g,'/')}:/content`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/pdf' },
    body: base64ABytes(pdfBase64),
  });
  // Nombres repetidos ("Documento.pdf" dos veces, o varias "image001.png"):
  // antes el segundo PISABA al primero y se perdía un adjunto sin avisar —
  // ahora el repetido se guarda como "Documento (2).pdf".
  const nombresUsados = new Set(['correo original.pdf']);
  for(const adj of (correo.adjuntos || [])){
    if(!adj.base64) continue;
    const base = (adj.nombre || 'adjunto').replace(/[\\/:*?"<>|]/g, '_');
    const punto = base.lastIndexOf('.');
    const raiz = punto > 0 ? base.slice(0, punto) : base;
    const ext = punto > 0 ? base.slice(punto) : '';
    let nombre = base;
    for(let n = 2; nombresUsados.has(nombre.toLowerCase()); n++) nombre = `${raiz} (${n})${ext}`;
    nombresUsados.add(nombre.toLowerCase());
    const ruta = `${numeroTutela} Tutela/Adjuntos originales/${nombre}`;
    await graphFetch(`/drives/${driveId}/items/${folderId}:/${encodeURIComponent(ruta).replace(/%2F/g,'/')}:/content`, {
      method: 'PUT',
      headers: { 'Content-Type': adj.tipo || 'application/octet-stream' },
      body: base64ABytes(adj.base64),
    });
  }
}

// "Correo original.pdf" solo cuenta como "ya está" si se guardó con la versión que incluye las capturas
// del cuerpo del correo (2026-10-05). Los guardados antes de esa fecha se vuelven a imprimir la próxima
// vez que se dé "Extraer con LexIA" (ya no existe un botón aparte para eso).
const CORREO_IMPRESO_CON_IMAGENES_DESDE = '2026-10-06T00:30:00Z';
async function correoImpresoAlDia(driveId, folderId, ruta){
  try{
    const item = await graphFetch(`/drives/${driveId}/items/${folderId}:/${encodeURIComponent(ruta).replace(/%2F/g,'/')}?$select=id,lastModifiedDateTime`);
    return !item.lastModifiedDateTime || item.lastModifiedDateTime >= CORREO_IMPRESO_CON_IMAGENES_DESDE;
  }catch{
    return false;
  }
}
async function existeArchivoOneDrive(driveId, folderId, ruta){
  try{
    await graphFetch(`/drives/${driveId}/items/${folderId}:/${encodeURIComponent(ruta).replace(/%2F/g,'/')}?$select=id`);
    return true;
  }catch{
    return false;
  }
}

// "El botón Extraer con LexIA, si ya está creada la carpeta, solo coloque
// ahí su archivo de texto" (2026-09-30, pedido explícito del usuario) —
// evita repetir el trabajo de guardarAdjuntosOriginalesEnOneDrive (subir de
// nuevo el PDF del correo + todos los adjuntos) cuando esta tutela ya se
// dejó lista de antemano con el botón "Extraer adjuntos". Usada por
// extraerTutelaConLexIA; el botón "Extraer adjuntos" en cambio llama
// directo a guardarAdjuntosOriginalesEnOneDrive (SIEMPRE quiere (re)hacerlo).
export async function asegurarAdjuntosOriginalesEnOneDrive(urlCarpeta, numeroTutela, correo){
  const { driveId, folderId } = await resolverCarpetaLexIAOneDrive(urlCarpeta);
  const rutaCorreo = `${numeroTutela} Tutela/Adjuntos originales/Correo original.pdf`;
  if(await correoImpresoAlDia(driveId, folderId, rutaCorreo)) return { yaEstaban: true, cantidad: 0 };
  await guardarAdjuntosOriginalesEnOneDrive(urlCarpeta, numeroTutela, correo);
  return { yaEstaban: false, cantidad: (correo.adjuntos || []).filter(a => a.base64).length };
}

// Para cuando la tutela YA estaba analizada (el botón "Extraer con LexIA" no
// vuelve a llamar a Claude): igual deja en la carpeta el correo y los
// adjuntos si todavía no estaban — lee el correo solo si hace falta.
export async function asegurarCarpetaTutelaDesdeMensaje(correoBuzon, mensajeId, urlCarpeta, numeroTutela){
  const { driveId, folderId } = await resolverCarpetaLexIAOneDrive(urlCarpeta);
  if(await correoImpresoAlDia(driveId, folderId, `${numeroTutela} Tutela/Adjuntos originales/Correo original.pdf`)) return { yaEstaban: true, cantidad: 0 };
  const completo = await leerCorreoCompleto(correoBuzon, mensajeId);
  return asegurarAdjuntosOriginalesEnOneDrive(urlCarpeta, numeroTutela, completo);
}

// Antes de llamar a Claude, revisa si esta tutela YA tiene una lectura
// guardada de una vez anterior — si la hay, se reusa tal cual (sin gastar
// Claude de nuevo) y se le avisa al usuario que ya estaba analizada.
// Devuelve null si no existe (404) o si algo falla — en ambos casos quien
// llama debe seguir con la extracción normal, no romper el flujo. No usa
// graphFetch para este GET puntual porque esa función siempre intenta
// parsear la respuesta como JSON — acá la respuesta es el .txt crudo.
async function leerArchivoOneDrive(driveId, folderId, ruta){
  const token = await getGraphToken();
  const res = await fetch(
    `https://graph.microsoft.com/v1.0/drives/${driveId}/items/${folderId}:/${encodeURIComponent(ruta).replace(/%2F/g,'/')}:/content`,
    { headers:{ Authorization:`Bearer ${token}` } }
  );
  return res.ok ? res.text() : null;
}

export async function buscarLecturaLexIAGuardada(urlCarpeta, numeroTutela){
  if(!numeroTutela) return null;
  try{
    const { driveId, folderId } = await resolverCarpetaLexIAOneDrive(urlCarpeta);
    // Prueba primero el nombre nuevo ("N Tutela") y, si no existe, el
    // viejo ("Tutela N") — ver nota en rutaLexIA/rutaLexIAVieja arriba.
    const texto = (await leerArchivoOneDrive(driveId, folderId, rutaLexIA(numeroTutela)))
      || (await leerArchivoOneDrive(driveId, folderId, rutaLexIAVieja(numeroTutela)));
    if(!texto) return null; // no existe todavía (ni nuevo ni viejo) — sigue con la extracción normal
    const inicio = texto.indexOf(MARCADOR_JSON_INICIO);
    const fin = texto.indexOf(MARCADOR_JSON_FIN);
    if(inicio === -1 || fin === -1) return null;
    const json = texto.slice(inicio + MARCADOR_JSON_INICIO.length, fin).trim();
    const datos = JSON.parse(json);
    return { asunto: datos.asunto, cuerpo: datos.cuerpo, registros: (datos.registros||[]).map(r => ({ ...r, _creado:false })) };
  }catch(err){
    console.error('No se pudo revisar si esta tutela ya estaba analizada en OneDrive:', err);
    return null;
  }
}

// "Si ya creó la carpeta, colócale Ya leído" (2026-09-29, pedido explícito
// del usuario viendo en vivo que la carpeta "Tutela 27918" ya existía en
// OneDrive, pero la lista de correos no lo mostraba porque esa tutela
// nunca se había precargado ni extraído EN ESTA SESIÓN) — lista las
// subcarpetas "Tutela N" de una sola vez (no un GET por cada correo de la
// lista, que sería carísimo) para poder marcar la insignia "Ya leído por
// LexIA" en cualquier correo cuya tutela YA tenga un análisis guardado de
// una sesión anterior, no solo el precargado/extraído de esta sesión.
export async function listarTutelasAnalizadasEnOneDrive(urlCarpeta){
  const { driveId, folderId } = await resolverCarpetaLexIAOneDrive(urlCarpeta);
  const numeros = new Set();
  let url = `/drives/${driveId}/items/${folderId}/children?$select=name,folder&$top=200`;
  while(url){
    const res = await graphFetch(url);
    (res.value || []).forEach(item => {
      if(!item.folder) return;
      const nombre = (item.name||'').trim();
      // Reconoce los 2 formatos de nombre ("N Tutela", el nuevo, y
      // "Tutela N", el viejo — ver rutaLexIA/rutaLexIAVieja arriba).
      const m = /^(\d+)\s+Tutela$/i.exec(nombre) || /^Tutela\s+(\d+)$/i.exec(nombre);
      if(m) numeros.add(m[1]);
    });
    url = res['@odata.nextLink'] || null;
  }
  return numeros;
}

// "Pregúntame" busca la respuesta en la carpeta de la tutela (2026-10-05,
// pedido explícito del usuario: "que LexIA vaya a la carpeta de OneDrive de
// ese caso a buscar la respuesta") — baja los documentos de
// "N Tutela/Adjuntos originales" (el PDF de la tutela, el auto, los anexos y
// el correo impreso) para dárselos a Claude junto con la pregunta. Solo PDF e
// imágenes, y nada que pese más de 25 MB. Se recuerda por sesión (varias
// preguntas seguidas sobre la misma tutela no vuelven a bajar los archivos).
// Devuelve [] si la carpeta no existe o no tiene documentos.
const cacheDocumentosTutela = new Map();
export async function leerDocumentosTutelaOneDrive(urlCarpeta, numeroTutela){
  if(!urlCarpeta || !numeroTutela) return [];
  const clave = String(numeroTutela);
  if(!cacheDocumentosTutela.has(clave)){
    // No se recuerda un resultado vacío ni un error: la carpeta puede crearse
    // (con "Extraer con LexIA" / "Extraer adjuntos") justo después.
    cacheDocumentosTutela.set(clave, descargarDocumentosTutela(urlCarpeta, clave).then(docs => {
      if(!docs.length) cacheDocumentosTutela.delete(clave);
      return docs;
    }, err => {
      cacheDocumentosTutela.delete(clave);
      throw err;
    }));
  }
  return cacheDocumentosTutela.get(clave);
}
async function descargarDocumentosTutela(urlCarpeta, numeroTutela){
  const { driveId, folderId } = await resolverCarpetaLexIAOneDrive(urlCarpeta);
  // Mismos 2 nombres de carpeta que la lectura de texto ("N Tutela" y el viejo "Tutela N").
  let archivos = [];
  let carpeta = '';
  for(const base of [`${numeroTutela} Tutela`, `Tutela ${numeroTutela}`]){
    try{
      const ruta = `${base}/Adjuntos originales`;
      const res = await graphFetch(`/drives/${driveId}/items/${folderId}:/${encodeURIComponent(ruta).replace(/%2F/g,'/')}:/children?$select=name,size,file&$top=200`);
      archivos = (res.value || []).filter(i => i.file);
      carpeta = ruta;
      break;
    }catch{ /* esa variante de nombre no existe — prueba la otra */ }
  }
  if(!carpeta) return [];
  const permitido = /\.(pdf|jpe?g|png|gif|webp)$/i;
  const token = await getGraphToken();
  const bajados = await Promise.all(archivos
    .filter(a => permitido.test(a.name || '') && (a.size || 0) <= 25 * 1024 * 1024)
    .map(async a => {
      const res = await fetch(
        `https://graph.microsoft.com/v1.0/drives/${driveId}/items/${folderId}:/${encodeURIComponent(`${carpeta}/${a.name}`).replace(/%2F/g,'/')}:/content`,
        { headers:{ Authorization:`Bearer ${token}` } }
      );
      if(!res.ok) return null;
      return { nombre: a.name, tipo: a.file?.mimeType || '', base64: arrayBufferABase64(await res.arrayBuffer()) };
    }));
  return bajados.filter(Boolean);
}

// Traduce errores técnicos (de MSAL o de la respuesta cruda de Graph, casi
// siempre en inglés) a un mensaje en español entendible — pedido explícito
// del usuario 2026-09-10 ("trata de que todos los errores sean español").
// Un error ya escrito a mano en español (el 99% de los que lanza esta misma
// app) pasa tal cual, sin tocarlo — esto solo intercepta los casos técnicos
// conocidos que se cuelan de MSAL/Graph directamente al usuario.
export function mensajeError(err){
  const msg = String(err?.message || err || '').trim();
  if(!msg) return "Ocurrió un error inesperado.";
  // Una pestaña abierta desde antes de una publicación pide archivos del portal que ya no existen («Failed to fetch dynamically imported module …/jspdf.es.min-XXXX.js»).
  if(/Failed to fetch dynamically imported module|Importing a module script failed|error loading dynamically imported module/i.test(msg)){
    return "La página quedó desactualizada (se publicó una versión nueva del portal). Recárgala con Ctrl + F5 y vuelve a intentarlo.";
  }
  // MSAL: no hay sesión real de Microsoft — pasa seguido en modo demo, o si
  // la sesión expiró/nunca se inició. Siempre llega como "no_account_error:
  // ..." en inglés.
  if(err?.errorCode === 'no_account_error' || /no_account_error/i.test(msg)){
    return "No hay una sesión de Microsoft activa — inicia sesión de nuevo con tu cuenta de Microsoft 365.";
  }
  if(err?.errorCode === 'interaction_required' || /interaction_required/i.test(msg)){
    return "Microsoft necesita que vuelvas a iniciar sesión — la sesión actual ya no alcanza para esta acción.";
  }
  if(err?.errorCode === 'consent_required' || /consent_required/i.test(msg)){
    return "Falta aprobar un permiso nuevo en Azure AD para poder hacer esto — avísale al administrador.";
  }
  // Bug real 2026-09-11: este chequeo atrapaba TAMBIÉN el error del navegador
  // al no poder cargar un chunk de JS ("Failed to fetch dynamically imported
  // module..." — pasa cuando se publica una versión nueva y la pestaña ya
  // abierta sigue apuntando a un archivo viejo que ya no existe) — y decía
  // "no hay conexión a internet" aunque sí hubiera. Se revisa este caso
  // ANTES (es más específico) para dar el mensaje correcto.
  if(/Failed to fetch dynamically imported module|error loading dynamically imported module|importing a module script failed/i.test(msg)){
    return "La aplicación se actualizó hace poco y esta pestaña se quedó con una versión vieja — recarga la página completa (Ctrl+F5) e intenta de nuevo.";
  }
  if(/Failed to fetch|NetworkError|network error/i.test(msg)){
    return "No hay conexión a internet — revisa tu red e intenta de nuevo.";
  }
  // graphFetch (ver abajo) arma el error como "Graph 400: {"error":{...}}" —
  // se saca solo el mensaje real, sin el JSON crudo (a veces recortado, si
  // la respuesta era larga, así que el parseo puede fallar — ahí se cae al
  // mensaje genérico de abajo en vez de reventar). cargarTodasLasListas le
  // antepone "[Nombre de la lista] " cuando el error viene de conectar una
  // lista puntual — se conserva ese prefijo para señalar dónde está el problema.
  const listadoMatch = msg.match(/^(\[[^\]]+\] )(Graph (\d+): [\s\S]*)$/);
  const prefijoLista = listadoMatch ? listadoMatch[1] : '';
  const msgSinPrefijo = listadoMatch ? listadoMatch[2] : msg;
  const graphMatch = msgSinPrefijo.match(/^Graph (\d+): (\{[\s\S]*)$/);
  if(graphMatch){
    // crearItemConLookups le agrega al final « — Revisa: …» (columnas sospechosas) o « — Campos enviados: …»: se separa para que el JSON se pueda leer y se muestre TODO.
    let jsonTxt = graphMatch[2], sufijo = '';
    const cortes = [' — Revisa: ', ' — Campos enviados: '].map(s => jsonTxt.indexOf(s)).filter(n => n > 0);
    if(cortes.length){ const corte = Math.min(...cortes); sufijo = ' · ' + jsonTxt.slice(corte + 3); jsonTxt = jsonTxt.slice(0, corte); }
    try{
      const detalle = JSON.parse(jsonTxt)?.error?.message;
      if(detalle) return `${prefijoLista}Error de SharePoint (${graphMatch[1]}): ${detalle}${sufijo}`;
    }catch{ /* JSON incompleto/recortado — se cae al genérico */ }
    return `${prefijoLista}Error de SharePoint (código ${graphMatch[1]}).${sufijo}`;
  }
  return msg;
}

export async function graphFetch(path, opts){
  const token = await getGraphToken();
  const res = await fetch(path.startsWith('http') ? path : `https://graph.microsoft.com/v1.0${path}`, {
    ...opts,
    headers:{ Authorization:`Bearer ${token}`, "Content-Type":"application/json", ...(opts&&opts.headers||{}) }
  });
  if(!res.ok){
    const body = await res.text();
    throw new Error(`Graph ${res.status}: ${body.substring(0,300)}`);
  }
  return res.status===204 ? null : res.json();
}

// sitePath opcional: para el sitio principal se puede omitir (usa
// config.SP_SITE_PATH). Algunas listas (Tutelas/Tema/Valores Entidad) viven
// en OTRO sitio del mismo tenant — ver sitePathKey en config.js y
// siteIdForList en useLexaraApp.js.
export async function fetchSiteId(config, sitePath){
  const path = sitePath || config.SP_SITE_PATH;
  const site = await graphFetch(`/sites/${config.SP_HOST}:${path}`);
  return site.id;
}

// El sitio RAÍZ del tenant (https://mydabogados.sharepoint.com a secas, sin
// ningún "/sites/algo" detrás) se resuelve distinto — sin los dos puntos
// finales de fetchSiteId(), que siempre agregan un path.
// Exportada (2026-08-31) — "Horas Extras" vive en el sitio raíz
// ("Administracion Lexara" en la UI de SharePoint) — se conecta con el flujo
// normal de Graph.connectList, solo hacía falta exportar esto para que
// siteIdForList (useLexaraApp.js) la pueda usar. (Vacaciones vivió un tiempo
// en un Excel de este mismo sitio raíz — 2026-08-31: se reemplazó por la
// lista real "Vacaciones" en NuevosProcesosMD, ver [[project_horas_extras]]
// / [[project_administracion_modulo]] — ya no se usa esta función para eso.)
export async function fetchRootSiteId(config){
  const site = await graphFetch(`/sites/${config.SP_HOST}`);
  return site.id;
}

// Optimización 2026-10-05: antes partía el texto en un arreglo de caracteres y
// lo filtraba uno por uno en CADA llamada (se llama miles de veces por
// pantalla: cruces Factura↔Proceso, filtros, ordenamientos). Ahora usa una
// sola expresión regular (mismo resultado: descarta las marcas diacríticas
// combinantes U+0300–U+036F) y recuerda lo ya calculado.
const RE_MARCAS_DIACRITICAS = /[̀-ͯ]/g;
const cacheNormalize = new Map();
export function normalize(str){
  const s = str || "";
  const guardado = cacheNormalize.get(s);
  if(guardado !== undefined) return guardado;
  const r = String(s).toLowerCase().normalize("NFD").replace(RE_MARCAS_DIACRITICAS, "");
  if(cacheNormalize.size > 20000) cacheNormalize.clear();
  cacheNormalize.set(s, r);
  return r;
}

// Colaboradores activos cuyo Cargo contiene "abogado" — criterio compartido
// por todos los selectores de "abogado responsable/encargado" del portal
// (Audiencias, Abogado Respuesta de Tutelas, Apoderado/Abogado encargado de
// Procesos). Antes vivía duplicado en cada componente por separado (y en
// Procesos ni siquiera se aplicaba — mostraba TODOS los colaboradores, sin
// filtrar por cargo); pedido explícito del usuario 2026-09-21: "aca solo los
// cargos que contengan abogado y estén activos", viendo el selector de
// "Abogado encargado" listando también a gente sin cargo de abogado.
// Un mismo abogado puede estar escrito de dos maneras en Equipo MD (2026-10-20, pedido del usuario: «hay dos Ariana»). Se deja el nombre COMPLETO y se quita el otro de las listas.
export const ALIAS_ABOGADOS = { 'ariana martin mendoza': 'Ariana Andrea Martín Mendoza' };
const claveAbogado = n => String(n || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\s+/g, ' ').trim();
/** El nombre completo de un abogado si lo que llega es un alias conocido; si no, el mismo nombre. */
export function nombreAbogadoCanonico(nombre){
  const n = String(nombre || '').trim();
  return ALIAS_ABOGADOS[claveAbogado(n)] || n;
}
export function abogadosDisponibles(colaboradores){
  return (colaboradores||[]).filter(c => c.Activo !== false && /abogad/i.test(c.Cargo || "") && !ALIAS_ABOGADOS[claveAbogado(c.Nombre)]);
}

// Conecta una lista: descubre su listId, columnas y elementos reales.
// Devuelve un objeto NUEVO (no muta `list`), para respetar la inmutabilidad de React.
export async function connectList(siteId, list){
  const listsRes = await graphFetch(`/sites/${siteId}/lists?$select=id,name,displayName`);
  const allLists = listsRes.value || [];
  const found = allLists.find(l => normalize(l.displayName) === normalize(list.listName) || normalize(l.name) === normalize(list.listName));
  if(!found){
    const disponibles = allLists.map(l => l.displayName).join(", ") || "(ninguna)";
    throw new Error(`No se encontró una lista llamada "${list.listName}" en el sitio. Listas disponibles: ${disponibles}`);
  }
  const listId = found.id;
  // La API de Graph pagina /columns cuando hay muchas (como en listas con decenas
  // de campos); sin seguir @odata.nextLink, las columnas de páginas siguientes
  // desaparecían del desplegable de mapeo sin ningún aviso.
  let rawColumns = [];
  let colsUrl = `/sites/${siteId}/lists/${listId}/columns`;
  while(colsUrl){
    const colsRes = await graphFetch(colsUrl);
    rawColumns = rawColumns.concat(colsRes.value||[]);
    colsUrl = colsRes["@odata.nextLink"] || null;
  }
  // No excluimos columnas de solo lectura: los campos calculados (fórmulas de
  // SharePoint, como Fecha o los TotalN) suelen venir marcados readOnly, pero
  // igual hay que poder leerlos y mapearlos.
  const columns = rawColumns.filter(c => !c.hidden && c.name!=="ContentType");
  // Igual que /columns, /items pagina de a 200 — sin seguir @odata.nextLink,
  // listas con más de 200 registros (como "base facturas", con casi mil)
  // se veían truncadas a la primera página sin ningún aviso.
  let rawItems = [];
  let itemsUrl = `/sites/${siteId}/lists/${listId}/items?expand=fields&$top=200`;
  let itemsTruncated = false;
  const MAX_PAGINAS = 50; // tope de seguridad (~10.000 elementos) contra listas descontroladas
  for(let pagina = 0; itemsUrl && pagina < MAX_PAGINAS; pagina++){
    const itemsRes = await graphFetch(itemsUrl);
    rawItems = rawItems.concat(itemsRes.value||[]);
    itemsUrl = itemsRes["@odata.nextLink"] || null;
    if(itemsUrl && pagina === MAX_PAGINAS-1) itemsTruncated = true;
  }
  // $expand=fields SIN $select trae en blanco las columnas de tipo Búsqueda
  // (Lookup) y Persona/Grupo — Graph solo resuelve su valor real si se pide
  // explícitamente por nombre (limitación documentada de Graph para listas de
  // SharePoint). Caso real: "Cliente" en Tutelas es una columna de Búsqueda y
  // siempre se veía vacía en la app aunque tuviera dato real en SharePoint
  // (2026-08-17). En vez de arriesgar el resto de columnas (pedir $select de
  // TODAS puede fallar contra columnas de sistema que no son campos de
  // verdad), se hace una segunda pasada SOLO por las columnas de Búsqueda/
  // Persona que existan en esta lista, y se combina con lo ya leído — las
  // listas que no tienen ninguna columna de ese tipo (la mayoría) no hacen
  // esta segunda pasada y no cambian en nada.
  const columnasBusquedaPersona = columns.filter(c => c.lookup || c.personOrGroup).map(c => c.name);
  if(columnasBusquedaPersona.length){
    const selectStr = columnasBusquedaPersona.join(',');
    let lookupItems = [];
    let lookupUrl = `/sites/${siteId}/lists/${listId}/items?$expand=fields($select=${selectStr})&$top=200`;
    for(let pagina = 0; lookupUrl && pagina < MAX_PAGINAS; pagina++){
      const lookupRes = await graphFetch(lookupUrl);
      lookupItems = lookupItems.concat(lookupRes.value||[]);
      lookupUrl = lookupRes["@odata.nextLink"] || null;
    }
    const valoresPorId = {};
    lookupItems.forEach(it => { valoresPorId[it.id] = it.fields || {}; });
    rawItems.forEach(it => {
      const extra = valoresPorId[it.id];
      if(extra) Object.assign(it.fields, extra);
    });
  }
  // Se guarda el siteId real usado para conectar esta lista — la mayoría
  // comparte el sitio principal, pero Tutelas/Tema/Valores Entidad viven en
  // otro sitio (ver sitePathKey en config.js); guardarlo en el propio objeto
  // de la lista es lo que le permite a cada Guardar/Eliminar de esas listas
  // apuntar al sitio correcto sin tener que repetir esa lógica en cada sitio.
  return { ...list, listId, siteId, columns, rawItems, itemsTruncated, connectError: null };
}

export function guessListMapping(list){
  const guessed = {...list.mapping};
  list.semanticFields.forEach(f => {
    if(guessed[f.key]) return;
    const exact = (list.columns||[]).find(c => f.hint.some(h => normalize(c.displayName||c.name) === normalize(h)));
    const match = exact || (list.columns||[]).find(c => f.hint.some(h => normalize(c.displayName||c.name).includes(normalize(h))));
    if(match) guessed[f.key] = match.name;
  });
  return guessed;
}

// Busca en la lista de origen de una columna de Búsqueda (Lookup) un
// elemento cuyo valor (columna `lookup.columnName`, normalmente "Title")
// coincida con el texto elegido en el desplegable de la app; si no existe
// todavía, lo crea. Devuelve el id numérico real que Graph exige para
// escribir en ese campo (`<Columna>LookupId`). Ver nota grande en
// graphFieldsFromUpdates — bug real 2026-08-28, "Entidad" en Tutelas.
async function resolverOCrearLookupId(siteId, lookupInfo, valor){
  const columnaDestino = lookupInfo.columnName || "Title";
  const listaDestinoId = lookupInfo.listId;
  // Recorre TODAS las páginas (antes solo miraba los primeros 500): si el
  // valor existía más allá del elemento 500 no lo encontraba y CREABA un
  // duplicado nuevo en la lista de origen (2026-10-05, revisión del guardado).
  const objetivo = normalize(valor).trim();
  let url = `/sites/${siteId}/lists/${listaDestinoId}/items?$expand=fields($select=${columnaDestino})&$top=500`;
  while(url){
    const itemsRes = await graphFetch(url);
    const existente = (itemsRes.value||[]).find(it => normalize(it.fields?.[columnaDestino]||"").trim() === objetivo);
    if(existente) return Number(existente.id);
    url = itemsRes['@odata.nextLink'] || null;
  }
  const creado = await graphFetch(`/sites/${siteId}/lists/${listaDestinoId}/items`, {
    method:"POST", body: JSON.stringify({ fields: { [columnaDestino]: valor } })
  });
  return Number(creado.id);
}

// Separa las claves semánticas de `updates` en dos grupos, ya traducidas a
// nombres reales de columna: `fields` (todo lo normal, listo para mandar tal
// cual) y `lookupFields` (columnas de Búsqueda ya resueltas a
// `<Columna>LookupId: <id>`). Un valor vacío ("") se OMITE en vez de
// mandarse tal cual — bug real reportado 2026-08-28: crear una Tutela nueva
// dejando "Fecha Notificación"/"Fecha Vencimiento" en blanco mandaba
// `fecha_x0020_Notificacion: ""`, y SharePoint rechaza una columna de Fecha
// (o Número) con "" con un 400 genérico. Al omitir el campo, SharePoint
// simplemente lo deja vacío, igual que si nunca se hubiera tocado. Afecta a
// CUALQUIER módulo, no solo Tutelas.
//
// Columnas de Búsqueda (Lookup) real: la app las escribía como texto plano
// (ej. "Cliente": "ALIANSALUD..."), pero Graph nunca acepta texto plano ahí,
// solo `{<Columna>LookupId: <id>}` — de ahí el 400 genérico. Por cada
// columna que `list.columns` marque como `.lookup`, se busca (o crea) el
// elemento real en la lista de origen del Lookup y se arma su LookupId.
// "1.234,56" -> 1234.56 (formato colombiano); un texto sin coma y con un solo punto ("1.5") se toma como decimal normal.
function numeroDeTextoColombiano(v){
  const t = String(v == null ? '' : v).trim();
  if(!t) return NaN;
  const colombiano = t.indexOf(',') >= 0 || t.split('.').length > 2;
  return Number(colombiano ? t.split('.').join('').replace(',', '.') : t);
}
async function separarCamposYLookups(siteId, list, updates){
  const fields = {};
  const lookupsPendientes = [];
  Object.keys(updates).forEach(key => {
    if(!list.mapping[key]) return;
    if(updates[key] === "") return;
    const internalName = list.mapping[key];
    const col = (list.columns||[]).find(c => c.name === internalName);
    if(col && col.lookup && col.lookup.listId){
      lookupsPendientes.push({ internalName, lookup: col.lookup, valor: updates[key] });
    } else if(col && col.boolean){
      // Bug real 2026-08-29, confirmado con datos reales: columnas de tipo
      // Sí/No (booleano) en SharePoint — la app las maneja como un <select>
      // de texto ("Sí"/"No"), pero Graph nunca acepta texto ahí, solo un
      // booleano real (true/false). Mandar el texto tal cual provocaba un
      // 500 "General exception while processing" al CREAR un registro (un
      // error interno, no de validación como el 400 de un Choice) — mucho
      // más difícil de ubicar porque no nombra el campo ni el motivo.
      fields[internalName] = (updates[key] === "Sí" || updates[key] === true);
    } else if(col && col.text && typeof updates[key] !== 'string' && typeof updates[key] !== 'object'){
      // Columna de texto: Graph quiere texto; un número crudo (p. ej. Honorarios 3) puede dar el 500 genérico "General exception while processing".
      fields[internalName] = String(updates[key]);
    } else if(col && (col.number || col.currency) && typeof updates[key] === 'string'){
      // Columna numérica: el texto con coma decimal o separadores se pasa a número real.
      const n = numeroDeTextoColombiano(updates[key]);
      fields[internalName] = Number.isFinite(n) ? n : updates[key];
    } else if(updates[key] && typeof updates[key] === 'object' && !Array.isArray(updates[key]) && 'Url' in updates[key]){
      // Nota histórica 2026-09-01/02: se intentó guardar Soporte
      // Factura/Pago (Gastos) en una columna real de "Hipervínculo o
      // imagen" mandando este objeto {Url, Description} (formato en el que
      // Graph SÍ lo devuelve al leer), y luego un string "URL, Descripción"
      // — ambos formatos fallan con el mismo 400 "Invalid request" genérico
      // en el 100% de los intentos. Conclusión confirmada: Microsoft Graph
      // no permite escribir columnas de Hipervínculo por
      // .../items/{id}/fields, sin importar el formato — no es un problema
      // de formato de nuestro lado. La solución real fue dejar de usar ese
      // tipo de columna (Soporte Factura/Pago ahora son "Una sola línea de
      // texto" en SharePoint, ver GastosTab.jsx). Esta rama queda solo por
      // si algún otro campo (ej. el tipo 'link' de ProcesoDrawer) todavía
      // arma este mismo objeto — se manda como string por si acaso, aunque
      // no está probado que Graph lo acepte tampoco.
      const url = updates[key].Url || "";
      fields[internalName] = url ? `${url}, ${String(updates[key].Description || "").replace(/,/g, ' ')}` : "";
    } else {
      // Choice con texto libre (allowTextEntry) a veces trae espacios de
      // sobra en los valores que arman los <select> de la app (ej. "GRUPO
      // COLMEDICA " en vez de "GRUPO COLMEDICA") — se recorta por las
      // dudas, nunca hace daño a un campo de texto plano.
      fields[internalName] = typeof updates[key] === 'string' ? updates[key].trim() : updates[key];
    }
  });
  const lookupFields = {};
  for(const { internalName, lookup, valor } of lookupsPendientes){
    const id = await resolverOCrearLookupId(siteId, lookup, valor);
    lookupFields[`${internalName}LookupId`] = id;
  }
  return { fields, lookupFields };
}

// Traduce claves semánticas a nombres reales de columna para un PATCH — un
// solo objeto combinado (fields + lookupFields), tal como se usaba antes.
// Para EDITAR un registro que ya existe esto funciona bien en un solo
// PATCH. Ver `crearItemConLookups` para el caso de CREAR uno nuevo, que
// necesita los campos Lookup en un paso aparte.
export async function graphFieldsFromUpdates(siteId, list, updates){
  const { fields, lookupFields } = await separarCamposYLookups(siteId, list, updates);
  return { ...fields, ...lookupFields };
}

// Crea un registro nuevo evitando un bug real de Graph (reportado
// 2026-08-29, confirmado con datos reales): mandar un campo de Búsqueda ya
// resuelto (`ClienteLookupId: 3`) JUNTO con el resto de campos en el mismo
// POST de creación hace que SharePoint responda 500 "General exception
// while processing" — un error interno, no de validación (ya no es el 400
// de antes). La solución real es crear el registro en dos pasos: primero
// SIN los campos de Búsqueda, y apenas se crea, un PATCH aparte solo con
// esos campos sobre el registro ya creado. Devuelve el item creado (con su
// id definitivo). Reemplaza el patrón anterior de "graphFieldsFromUpdates +
// POST directo" en todos los `crear...` — mismo criterio de "un solo lugar
// compartido" que el resto de este archivo.
// Campos de `updates` cuyo valor no coincide con el tipo de su columna en SharePoint (Sí/No, número, texto, opciones). Sirve para el mensaje cuando Graph
// responde el 500 genérico «General exception while processing», que no dice cuál columna falló.
export function camposSospechosos(list, updates){
  const salida = [];
  Object.keys(updates || {}).forEach(key => {
    const nombre = list.mapping && list.mapping[key];
    if(!nombre || updates[key] === "") return;
    const col = (list.columns || []).find(c => c.name === nombre);
    if(!col) { salida.push(nombre + ' (la columna no existe en la lista)'); return; }
    const v = updates[key];
    if(col.boolean && typeof v !== 'boolean' && v !== 'Sí' && v !== 'No') salida.push(nombre + ' es Sí/No y se envió «' + v + '»');
    else if((col.number || col.currency) && typeof v !== 'number' && !Number.isFinite(numeroDeTextoColombiano(v))) salida.push(nombre + ' es numérica y se envió «' + v + '»');
    else if(col.choice && Array.isArray(col.choice.choices) && !col.choice.allowTextEntry && typeof v === 'string' && v.trim() && !col.choice.choices.includes(v.trim())) salida.push(nombre + ' solo admite ' + col.choice.choices.slice(0, 6).join(' / ') + ' y se envió «' + v + '»');
    else if(col.dateTime && typeof v === 'string' && v && !/^[0-9]{4}-[0-9]{2}-[0-9]{2}/.test(v)) salida.push(nombre + ' es fecha y se envió «' + v + '»');
    else if(col.text && !col.text.allowMultipleLines && typeof v === 'string' && v.length > (col.text.maxLength || 255)) salida.push(nombre + ' admite máximo ' + (col.text.maxLength || 255) + ' caracteres y se enviaron ' + v.length);
  });
  return salida;
}
export async function crearItemConLookups(siteId, list, updates){
  const { fields, lookupFields } = await separarCamposYLookups(siteId, list, updates);
  let creado;
  try{
    creado = await graphFetch(`/sites/${siteId}/lists/${list.listId}/items`, {
      method:"POST", body: JSON.stringify({ fields })
    });
  }catch(err){
    const sospechosos = camposSospechosos(list, updates);
    console.error('Falló la creación en «' + list.listName + '». Campos enviados:', fields, 'Sospechosos:', sospechosos);
    err.message = (err.message || String(err)) + (sospechosos.length ? ' — Revisa: ' + sospechosos.join('; ') : ' — Campos enviados: ' + Object.keys(fields).join(', '));
    throw err;
  }
  if(Object.keys(lookupFields).length){
    await graphFetch(`/sites/${siteId}/lists/${list.listId}/items/${creado.id}/fields`, {
      method:"PATCH", body: JSON.stringify(lookupFields)
    });
  }
  return creado;
}

// Casi todo el resto de la app da por hecho que un campo es texto/número
// plano (le hace .toLowerCase(), .trim(), .localeCompare(), etc.). Pero una
// columna real de SharePoint puede ser de Persona, Búsqueda (Lookup) o
// Selección múltiple, y Graph la devuelve como un objeto o un arreglo, no
// como texto — eso rompe esas llamadas y tumba toda la página en blanco (sin
// límite de error, React desmonta todo el árbol si algo lanza durante el
// render). Esta función normaliza cualquier forma rara a texto plano antes
// de que llegue al resto del código.
export function coerceFieldValue(raw){
  if(raw == null) return "";
  const t = typeof raw;
  if(t === 'string' || t === 'number' || t === 'boolean') return raw;
  if(Array.isArray(raw)) return raw.map(coerceFieldValue).filter(Boolean).join(", ");
  // Una columna real de "Hipervínculo o imagen" en SharePoint llega desde
  // Graph como {Url, Description}, no como texto — por eso los campos de
  // Link se veían vacíos aunque sí tuvieran enlace en SharePoint. Url
  // primero (es lo que de verdad hace falta para abrir el enlace).
  if(t === 'object') return raw.Url || raw.LookupValue || raw.Title || raw.DisplayName || raw.Label || raw.Email || "";
  return String(raw);
}

// Bug real 2026-11-23 (404 al abrir «Carpeta»): el formulario del proceso guardaba los links como «URL, URL» (la URL y su descripción iguales) aunque las columnas ya son de texto
// plano. Al abrirlo, el navegador recibía las dos direcciones pegadas. Aquí se deja solo la primera, así se ven bien aunque SharePoint todavía tenga el valor doble.
const RE_LINK_DOBLE = /^(https?:\/\/\S+?),\s*https?:\/\//i;
export function limpiarLinkDoble(v){
  if(typeof v !== 'string') return v;
  const m = RE_LINK_DOBLE.exec(v.trim());
  return m ? m[1] : v;
}

export function transformListItems(list){
  return (list.rawItems||[]).map(it => {
    // createdDateTime es metadato propio del ítem de SharePoint (cuándo se
    // creó el registro), no un campo de negocio — viene siempre en la
    // respuesta de Graph junto a "fields", nunca hay que mapearlo.
    const obj = { id: it.id, _graphId: it.id, createdDateTime: it.createdDateTime };
    list.semanticFields.forEach(f => {
      if(!list.mapping[f.key]) return;
      const valor = coerceFieldValue(it.fields[list.mapping[f.key]] ?? "");
      const limpio = limpiarLinkDoble(valor);
      if(limpio !== valor) obj._linkDoble = (obj._linkDoble || []).concat(f.key);   // para que «Actualizar todos los links» también lo corrija en SharePoint
      obj[f.key] = limpio;
    });
    return obj;
  });
}

export function allRequiredMapped(lists){
  return lists.every(list => list.semanticFields.filter(f => f.required).every(f => list.mapping[f.key]));
}

/* ---------------- Helpers de formato (sin dependencia de Graph) ---------------- */
const MESES_CORTOS = ["ene","feb","mar","abr","may","jun","jul","ago","sep","oct","nov","dic"];
// Fecha en formato dd/mm/aaaa (pedido explícito del usuario 2026-10-05 para "Fecha Estado" de Procesos).
// Solo para MOSTRAR: el valor de la columna sigue siendo ISO para que el orden y los filtros funcionen.
export function fmtFechaDMA(valor){
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(valor || ""));
  return m ? `${m[3]}/${m[2]}/${m[1]}` : "";
}
// Admitida y Prueba Pericial (2026-10-07): las dos listas son SI / NO / En Proceso, pero los datos viejos
// traen "Sí", "SI", "si"… Para contar y graficar se unifican en una sola categoría ("Sin dato" si está vacío).
export function categoriaSiNoEnProceso(valor){
  const t = stripHtml(valor || "").trim();
  if(!t) return "Sin dato";
  const n = normalize(t);
  if(n === "si") return "SI";
  if(n === "no") return "NO";
  if(n === "en proceso") return "En Proceso";
  return t;
}
// Un color fijo por categoría (en las gráficas el color ya no depende del orden).
export const COLORES_SI_NO = { "SI": "#004941", "NO": "#ef7d00", "En Proceso": "#52bbb5", "Sin dato": "#b8c0bd" };
export function fmtDate(dateStr){
  if(!dateStr) return "—";
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(dateStr);
  if(!m) return dateStr;
  return `${m[3]} ${MESES_CORTOS[Number(m[2])-1]}. ${m[1]}`;
}
// Trunca una fecha-hora ISO ("2026-01-05T14:06:51Z") a solo su fecha
// ("2026-01-05") — agregado 2026-09-17 para el checklist de valores exactos
// de ColumnHeaderMenu.jsx (bug real reportado por el usuario con captura:
// "Fecha de Creación", un campo datetime, mostraba una fila por cada
// instante exacto en vez de agrupar por día, y en formato ISO crudo con la
// "T"/"Z"). Una fecha simple ("2026-01-05") o cualquier otro texto quedan
// igual — solo actúa sobre timestamps con hora.
export function clavePorDia(valor){
  const s = String(valor ?? '').trim();
  const m = /^(\d{4}-\d{2}-\d{2})T/.exec(s);
  return m ? m[1] : s;
}
// Color del badge de Estado del proceso — antes se adivinaba por palabras
// clave dentro del propio texto de "Estado" (fallaba: p.ej. "vencimiento de
// términos" se confundía con "Terminado"). Criterio confirmado por el
// usuario, ahora basado en dos campos aparte:
// - "Estado V/T" = Terminado → siempre gris, sin importar la fecha. GRIS ES
//   EXCLUSIVO DE TERMINADOS — no debe salir por ningún otro motivo (ver
//   corrección 2026-08-20 más abajo).
// - Si no está terminado, según qué tan vieja es "Fecha último estado"
//   comparada con el momento real de hoy (al iniciar sesión o hacer F5,
//   siempre se recalcula con la fecha/hora actual, nunca una guardada):
//   menos de 6 meses → verde, entre 6 meses y 1 año → naranja, más de 1
//   año → rojo.
function mesesDesde(fechaStr){
  if(!fechaStr) return null;
  const fecha = new Date(fechaStr);
  if(isNaN(fecha.getTime())) return null;
  const hoy = new Date();
  let meses = (hoy.getFullYear() - fecha.getFullYear()) * 12 + (hoy.getMonth() - fecha.getMonth());
  if(hoy.getDate() < fecha.getDate()) meses -= 1;
  return meses;
}
// Busca la fecha MÁS RECIENTE que aparezca escrita dentro del texto de
// "Estado" (formato DD-MM-AAAA, tal como quedan las entradas de la
// bitácora, p.ej. "12-03-2026 Auto admite...") — se usa como respaldo
// cuando la columna "Fecha último estado" viene vacía en SharePoint, para
// no perder la fecha real que sí está escrita ahí adentro.
function fechaMasRecienteEnTexto(html){
  const texto = stripHtml(html);
  const matches = [...texto.matchAll(/(\d{2})-(\d{2})-(\d{4})/g)];
  if(!matches.length) return null;
  const [, d, m, y] = matches[matches.length - 1];
  return `${y}-${m}-${d}`;
}
// CORREGIDO 2026-08-20 — bug real señalado por el usuario con una captura
// (Entidad "GTM", 4/4 procesos activos, semáforo mostraba "3 rojo, 1 gris"
// — ese 1 gris NO era un proceso terminado): antes, si no había fecha
// válida, la función devolvía 'badge-gris' igual que un proceso terminado,
// mezclando "no sé la fecha" con "está cerrado". Corregido: gris queda
// EXCLUSIVO para EstadoVT=Terminado. Si no hay fecha en "Fecha último
// estado", se busca una fecha dentro del texto de "Estado" (parámetro
// nuevo, opcional); si tampoco hay nada ahí, se trata como el caso que más
// atención necesita (rojo) — nunca gris.
// "Activo" = EstadoVT NO contiene "Termin..." (mismo criterio que ya usaba
// InformesView.jsx para armar la carta en PDF, y que estadoBadgeClass usa
// para "gris" — antes vivía repetido en varios lugares como
// `!(p.EstadoVT||"").toLowerCase().includes('termin')`). Centralizado
// 2026-08-31, pedido explícito del usuario: "todos los informes solo deben
// aparecer procesos activos" — los Excel por Entidad y Word/HTML del
// dashboard estaban filtrando por Entidad pero NO por EstadoVT, a diferencia
// del PDF, que sí lo hacía desde antes.
export function esProcesoActivo(p){
  return !((p.EstadoVT||"").toLowerCase().includes('termin'));
}
export function estadoBadgeClass(estadoVT, fechaUltimoEstado, estadoTexto){
  const vt = (estadoVT||"").toLowerCase();
  if(vt.includes('termin')) return 'badge-gris';
  let meses = mesesDesde(fechaUltimoEstado);
  if(meses == null && estadoTexto) meses = mesesDesde(fechaMasRecienteEnTexto(estadoTexto));
  if(meses == null) return 'badge-rojo';
  if(meses < 6) return 'badge-verde';
  if(meses < 12) return 'badge-naranja';
  return 'badge-rojo';
}
// Mismo sistema de etiquetas .badge que Procesos (antes Facturación tenía su
// propio .estado-badge, con otro radio/colores — quedaban dos componentes
// para lo mismo). Pagada/Radicada/Anulada son las únicas 3 opciones reales.
export function estadoFacturaBadgeClass(estado){
  const e = (estado||"").toLowerCase();
  if(e.includes('pagada')) return 'badge-verde';
  if(e.includes('radicada')) return 'badge-amarillo';
  if(e.includes('anulada')) return 'badge-naranja';
  return 'badge-gris';
}
// Recuerda lo ya convertido: las tablas la llaman por cada fila en cada
// render/filtro/orden y crear un nodo del DOM por llamada era lo más caro.
const cacheStripHtml = new Map();
export function stripHtml(html){
  if(!html) return "";
  const guardado = cacheStripHtml.get(html);
  if(guardado !== undefined) return guardado;
  const tmp = document.createElement('div');
  tmp.innerHTML = html;
  const r = (tmp.textContent || tmp.innerText || "").replace(/\s+/g," ").trim();
  if(cacheStripHtml.size > 5000) cacheStripHtml.clear();
  cacheStripHtml.set(html, r);
  return r;
}

// Renglones de "Histórico" a partir del Estado que se va a reemplazar
// (2026-10-04, pedido explícito del usuario: "mira cómo agrega la
// información a histórico: toma la fecha, le da un enter para que la
// siguiente fila coloque el dato nuevo, siempre inicia con la fecha").
// "Estado" suele traer varias actuaciones seguidas en un mismo texto
// ("15-09-2025 Auto… 15-12-2025 Se allega…"), mientras que "Histórico"
// lleva UNA actuación por renglón, cada una empezando por su fecha. Se parte
// el texto en cada fecha dd-mm-aaaa que abre una actuación nueva (va seguida
// de mayúscula y NO viene después de "el/del/para/…", para no partir una
// frase tipo "audiencia para el 25-02-2027 Se…") y, si el texto no empieza
// por una fecha, se le pone la de "Fecha último estado". Devuelve HTML
// (un <div> por renglón), listo para sumar al final del Histórico.
export function htmlHistoricoDesdeEstado(estadoAnterior, fechaUltimoEstado){
  const texto = stripHtml(estadoAnterior || "");
  if(!texto) return "";
  const CONECTORES = /^(el|del|al|de|para|desde|hasta|fecha|día|dia|y|a|con|corte)$/i;
  const reFecha = /(\d{1,2}-\d{1,2}-\d{4})\s+(?=[A-ZÁÉÍÓÚÑ])/g;
  const cortes = [];
  let m;
  while((m = reFecha.exec(texto))){
    const palabraPrevia = (texto.slice(0, m.index).trim().split(" ").pop() || "").replace(/[.,;:]+$/, "");
    if(m.index === 0 || !CONECTORES.test(palabraPrevia)) cortes.push(m.index);
  }
  if(!cortes.length || cortes[0] > 0) cortes.unshift(0);
  const iso = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(fechaUltimoEstado || ""));
  const prefijo = iso ? `${iso[3]}-${iso[2]}-${iso[1]}` : "";
  return cortes.map((inicio, i) => {
    let renglon = texto.slice(inicio, i + 1 < cortes.length ? cortes[i + 1] : texto.length).trim();
    if(i === 0 && prefijo && !/^\d{1,2}-\d{1,2}-\d{4}\b/.test(renglon)) renglon = `${prefijo} ${renglon}`;
    return `<div>${renglon.replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;")}</div>`;
  }).join("");
}
// Histórico "al momento de guardar" (2026-10-05, pedido explícito del usuario:
// "debe ser al instante, al momento de guardar; cuando se borre el Estado no
// se debe borrar del Histórico, solo añadir nuevas líneas"). Antes, al cambiar
// el Estado solo se archivaba el texto ANTERIOR (lo nuevo no aparecía hasta el
// siguiente cambio). Ahora, al guardar, se agregan al FINAL del Histórico las
// actuaciones (un renglón por fecha) del Estado anterior que todavía no estén
// ahí y las del Estado NUEVO, sin repetir las que ya existen y SIN borrar ni
// tocar nada de lo que ya tiene el Histórico — si el Estado se deja vacío, el
// Histórico queda igual. Respeta los saltos de línea que se escriban en Estado
// y parte también una fecha que quedó pegada al texto anterior ("3:00PM05-10-2026").
// Texto del Estado CONSERVANDO sus saltos de línea (stripHtml los junta en un solo renglón y las
// actuaciones quedaban pegadas: "…garantía. 05-10-2026 prueba…").
export function estadoComoTexto(estado){
  const crudo = String(estado || "");
  // También si trae solo entidades (SharePoint guarda los dos puntos como «&#58;»: «3&#58;00PM»): sin decodificarlas, el Estado se copiaba al Histórico con el «&#58;» a la vista (2026-12-01).
  return /<[a-z!/]/i.test(crudo) || /&(#\d+|#x[0-9a-f]+|amp|lt|gt|quot|nbsp);/i.test(crudo) ? cuerpoCorreoComoTexto(crudo) : crudo.replace(/\r\n?/g, "\n");
}
// Si `nuevo` es `anterior` + algo más al final (lo más común: se escribe una actuación debajo de
// las que ya había), devuelve solo ese "algo más"; si no, null. Ignora diferencias de espacios/saltos.
function restoSiEmpiezaIgual(nuevo, anterior){
  const n = String(nuevo || ""), a = String(anterior || "");
  let i = 0, j = 0;
  while(j < a.length){
    if(/\s/.test(a[j])){ j++; continue; }
    while(i < n.length && /\s/.test(n[i])) i++;
    if(i >= n.length || n[i] !== a[j]) return null;
    i++; j++;
  }
  return n.slice(i).trim();
}
function renglonesDeEstado(estado, fechaUltimoEstado){
  const crudo = String(estado || "");
  if(!crudo.trim()) return [];
  const texto = estadoComoTexto(crudo);
  const segmentos = texto.split(/\n+/).map(s => s.replace(/[ \t]+/g, " ").trim()).filter(Boolean);
  const CONECTORES = /^(el|del|al|de|para|desde|hasta|fecha|día|dia|y|a|con|corte)$/i;
  const reFecha = /(?<![\d/-])(\d{1,2}-\d{1,2}-\d{4})(?=\s+[A-Za-zÁÉÍÓÚÑáéíóúñ])/g;
  const iso = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(fechaUltimoEstado || ""));
  const prefijo = iso ? `${iso[3]}-${iso[2]}-${iso[1]}` : "";
  const renglones = [];
  segmentos.forEach(seg => {
    const cortes = [0];
    let m;
    reFecha.lastIndex = 0;
    while((m = reFecha.exec(seg))){
      if(m.index === 0) continue;
      const previo = seg.slice(0, m.index);
      const pegada = /[A-Za-zÁÉÍÓÚÑáéíóúñ]$/.test(previo);
      const abreConMayuscula = /^\d{1,2}-\d{1,2}-\d{4}\s+[A-ZÁÉÍÓÚÑ]/.test(seg.slice(m.index));
      const palabraPrevia = (previo.trim().split(" ").pop() || "").replace(/[.,;:]+$/, "");
      if(pegada || (abreConMayuscula && !CONECTORES.test(palabraPrevia))) cortes.push(m.index);
    }
    cortes.forEach((inicio, i) => {
      let renglon = seg.slice(inicio, i + 1 < cortes.length ? cortes[i + 1] : seg.length).trim();
      if(!renglon) return;
      if(!renglones.length && prefijo && !/^\d{1,2}-\d{1,2}-\d{4}\b/.test(renglon)) renglon = `${prefijo} ${renglon}`;
      renglones.push(renglon);
    });
  });
  return renglones;
}
export function htmlHistoricoNuevasLineas(historicoActual, estadoAnterior, fechaAnterior, estadoNuevo, fechaNueva){
  const clave = t => normalize(t).replace(/\s+/g, " ").trim();
  const existente = clave(stripHtml(historicoActual || ""));
  const vistos = new Set();
  const nuevas = [];
  // Si el Estado nuevo es el anterior + texto agregado al final, solo el texto agregado cuenta como
  // nuevo (así una actuación nueva escrita en minúscula o pegada no se junta con la anterior).
  const resto = restoSiEmpiezaIgual(estadoComoTexto(estadoNuevo), estadoComoTexto(estadoAnterior));
  const delNuevo = resto !== null ? renglonesDeEstado(resto, fechaNueva) : renglonesDeEstado(estadoNuevo, fechaNueva);
  [...renglonesDeEstado(estadoAnterior, fechaAnterior), ...delNuevo].forEach(r => {
    const k = clave(r);
    if(!k || vistos.has(k) || existente.includes(k)) return;
    vistos.add(k);
    nuevas.push(r);
  });
  return nuevas.map(r => `<div>${r.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")}</div>`).join("");
}
export function groupCount(list, keyFn){
  const map = new Map();
  list.forEach(item => {
    const k = stripHtml(keyFn(item)) || "Sin dato";
    map.set(k, (map.get(k)||0)+1);
  });
  return Array.from(map.entries()).map(([label,value]) => ({label,value})).sort((a,b)=>b.value-a.value);
}

/* ---------------- Relación Procesos.Cliente <-> Clientes.RazonSocial ---------------- */
// Cruce por nombre: el campo "Cliente" de un proceso guarda el mismo texto
// que "Razón social" en la lista de Clientes. Estas dos funciones son el
// punto único de esa relación — si más adelante se agrega un vínculo real
// por ID de SharePoint, solo hay que cambiar la implementación aquí.
export function findClienteByNombre(clientes, nombre){
  if(!nombre) return null;
  const target = normalize(nombre);
  return clientes.find(c => normalize(c.RazonSocial) === target) || null;
}
export function procesosForCliente(procesos, cliente){
  if(!cliente) return [];
  const target = normalize(cliente.RazonSocial);
  return procesos.filter(p => normalize(p.Cliente) === target);
}

/* ---------------- Relación Facturas.CodigoCliente <-> Clientes.id, Facturas.Contrato <-> Procesos.NumeroContrato ---------------- */
export function clienteForFactura(clientes, factura){
  if(!factura || !factura.CodigoCliente) return null;
  const target = String(factura.CodigoCliente).trim();
  return clientes.find(c => String(c.id) === target) || null;
}
// Índice Contrato → primer Proceso con ese contrato, calculado una sola vez por
// lista (antes cada fila de Facturas/Órdenes recorría los ~700 procesos
// normalizando cada uno: ~700×N comparaciones por pantalla). Se invalida solo
// cuando cambia la lista (React siempre entrega un arreglo nuevo al editar).
const indicesProcesoPorContrato = new WeakMap();
function procesoPorContrato(procesos, contrato){
  let idx = indicesProcesoPorContrato.get(procesos);
  if(!idx || idx.largo !== procesos.length){
    const mapa = new Map();
    for(const p of procesos){
      const k = normalize(p.NumeroContrato);
      if(!mapa.has(k)) mapa.set(k, p);
    }
    idx = { largo: procesos.length, mapa };
    indicesProcesoPorContrato.set(procesos, idx);
  }
  return idx.mapa.get(normalize(contrato)) || null;
}
export function procesoForFactura(procesos, factura){
  if(!factura || !factura.Contrato) return null;
  return procesoPorContrato(procesos, factura.Contrato);
}
// Inversa de procesoForFactura/procesoForOrdenCompra — para mostrar, dentro
// del panel de un proceso, todas las facturas/órdenes de compra que
// comparten su mismo Contrato (pestañas "Facturas"/"Órdenes de compra").
export function facturasForProceso(facturas, proceso){
  if(!proceso || !proceso.NumeroContrato) return [];
  const target = normalize(proceso.NumeroContrato);
  return (facturas||[]).filter(f => f.Contrato && normalize(f.Contrato) === target);
}
export function ordenesCompraForProceso(ordenesCompra, proceso){
  if(!proceso || !proceso.NumeroContrato) return [];
  const target = normalize(proceso.NumeroContrato);
  return (ordenesCompra||[]).filter(o => o.Contrato && normalize(o.Contrato) === target);
}
export function formasPagoForProceso(formasPago, proceso){
  if(!proceso || !proceso.NumeroContrato) return [];
  const target = normalize(proceso.NumeroContrato);
  return (formasPago||[]).filter(fp => fp.Contrato && normalize(fp.Contrato) === target);
}
// A diferencia de facturas/órdenes/formas de pago (que se asocian por
// Contrato, un texto), Desistimientos se asocia por ID real del proceso —
// el campo "Proceso" guarda el id del elemento en Procesos Judiciales.
export function desistimientosForProceso(desistimientos, proceso){
  if(!proceso || proceso.id == null) return [];
  return (desistimientos||[]).filter(d => d.Proceso != null && String(d.Proceso) === String(proceso.id));
}
// Inversa de desistimientosForProceso — dado un desistimiento, encontrar su
// proceso (para informes que necesitan datos del proceso, como No. Completo
// o Despacho, junto a los propios del desistimiento).
export function procesoForDesistimiento(procesos, desistimiento){
  if(!desistimiento || desistimiento.Proceso == null) return null;
  return (procesos||[]).find(p => String(p.id) === String(desistimiento.Proceso)) || null;
}
// Audiencias/Términos (2026-09-13) — misma relación por ID que Desistimientos
// (campo "Proceso" guarda el id del elemento en Procesos Judiciales), pedido
// explícito del usuario para que cada Proceso muestre sus propias
// audiencias/términos, no solo la vista general de Informes.
export function audienciasForProceso(audiencias, proceso){
  if(!proceso || proceso.id == null) return [];
  return (audiencias||[]).filter(a => a.Proceso != null && String(a.Proceso) === String(proceso.id));
}
export function terminosForProceso(terminos, proceso){
  if(!proceso || proceso.id == null) return [];
  return (terminos||[]).filter(t => t.Proceso != null && String(t.Proceso) === String(proceso.id));
}
// La lista "tipos de Accion" guía qué Tipo de Proceso y qué Despacho son
// válidos para cada Tipo de Acción (Administrativo/Civil/Laboral) en
// Procesos Judiciales — son selects dependientes: elegir el Tipo de Acción
// filtra las opciones de los otros dos.
export function tiposAccionDistinct(tiposAccion){
  return Array.from(new Set((tiposAccion||[]).map(t => t.NombreIdTipoProceso).filter(Boolean))).sort((a,b)=>a.localeCompare(b));
}
// Tipos de proceso habituales por Tipo de Acción (2026-10-15, pedido del usuario: «faltan opciones» en Tipo de proceso). La lista de SharePoint
// «tipos de Accion» solo traía los que tenían la columna «tipo Proceso» llena (p. ej. Administrativo solo mostraba «Reparación directa»). Estos se SUMAN a
// los de la lista: lo que se agregue en SharePoint sigue apareciendo, y un valor de SharePoint con el mismo nombre no se duplica. Para agregar uno más, basta
// una línea aquí o una fila en la lista.
const TIPOS_PROCESO_BASE = {
  administrativo: ['Nulidad y restablecimiento del derecho', 'Reparación directa', 'Controversias contractuales', 'Nulidad simple', 'Ejecutivo', 'Repetición',
    'Protección de los derechos e intereses colectivos (acción popular)', 'Reparación de los perjuicios causados a un grupo (acción de grupo)',
    'Cumplimiento de normas con fuerza material de ley', 'Nulidad electoral', 'Nulidad por inconstitucionalidad', 'Control inmediato de legalidad'],
  civil: ['Verbal', 'Verbal sumario', 'Ejecutivo singular', 'Ejecutivo con garantía real', 'Declarativo de responsabilidad civil contractual',
    'Declarativo de responsabilidad civil extracontractual', 'Monitorio', 'Restitución de inmueble arrendado', 'Pertenencia', 'Divisorio', 'Sucesión',
    'Liquidación de sociedad conyugal', 'Insolvencia de persona natural no comerciante', 'Jurisdicción voluntaria'],
  laboral: ['Ordinario laboral', 'Monitorio', 'Ordinario laboral de primera instancia', 'Ordinario laboral de única instancia', 'Ejecutivo laboral', 'Fuero sindical', 'Reintegro laboral',
    'Pensiones y seguridad social', 'Pago de aportes a seguridad social', 'Calificación de pérdida de capacidad laboral', 'Prestaciones sociales y salarios',
    'Acoso laboral', 'Recurso de homologación'],
};
export function tiposProcesoParaAccion(tiposAccion, tipoAccion){
  if(!tipoAccion) return [];
  const target = normalize(tipoAccion);
  const set = new Set();
  (tiposAccion||[]).forEach(t => { if(t.TipoProceso && normalize(t.NombreIdTipoProceso||"")===target) set.add(t.TipoProceso); });
  const yaEsta = new Set(Array.from(set).map(x => normalize(x)));
  (TIPOS_PROCESO_BASE[target] || []).forEach(n => { if(!yaEsta.has(normalize(n))){ set.add(n); yaEsta.add(normalize(n)); } });
  return Array.from(set).sort((a,b)=>a.localeCompare(b));
}
export function despachosParaAccion(tiposAccion, tipoAccion){
  if(!tipoAccion) return [];
  const target = normalize(tipoAccion);
  const set = new Set();
  (tiposAccion||[]).forEach(t => { if(t.Despacho && normalize(t.NombreIdTipoProceso||"")===target) set.add(t.Despacho); });
  return Array.from(set).sort((a,b)=>a.localeCompare(b));
}
// Audiencias Términos (2026-09-12): dropdown en cascada pedido por el
// usuario — primero se filtra "tipos de Accion" por el Tipo de Acción del
// proceso elegido (NombreIdTipoProceso), y dentro de eso por TipoAlerta
// ("Audiencia" o "Termino" según el modo), y el resultado son las filas
// completas (no solo el texto) porque Términos necesita también leer "Dias"
// de la fila elegida para autocompletar Días hábiles.
export function opcionesTiposAccionParaAlerta(tiposAccion, tipoAccion, tipoAlerta){
  if(!tipoAccion || !tipoAlerta) return [];
  const targetAccion = normalize(tipoAccion);
  const targetAlerta = normalize(tipoAlerta);
  return (tiposAccion||[])
    .filter(t => normalize(t.NombreIdTipoProceso||"")===targetAccion && normalize(t.TipoAlerta||"")===targetAlerta && t.Descripcion)
    .sort((a,b) => String(a.Descripcion).localeCompare(String(b.Descripcion)));
}
// Tutelas: "Tema" es un select dependiente de "Prestación" (corregido
// 2026-08-18 — antes dependía de Tipo Vinculación Entidad, que en realidad
// es una lista fija propia sin depender de nada, ver TutelaDrawer.jsx):
// queda filtrado a los Temas cuya Prestación Tema coincida con la
// Prestación elegida. Mismo criterio de selects dependientes que Tipo de
// Acción/Tipo de Proceso en Procesos judiciales. Ver [[project_tutelas_modulo]].
export function temasParaPrestacion(temas, prestacion){
  if(!prestacion) return [];
  const target = normalize(prestacion);
  const set = new Set();
  (temas||[]).forEach(t => { if(t.Nombre && normalize(t.PrestacionTema||"")===target) set.add(t.Nombre); });
  return Array.from(set).sort((a,b)=>a.localeCompare(b));
}
// Los 6 pagos fijos de una "Forma de pago", cada uno con su etapa procesal
// cumplida, valor y factura asociada — igual criterio que facturaLineItems.
export function formaPagoLineas(formaPago){
  return Array.from({length:6}, (_,i) => i+1).map(n => ({
    n,
    EtapaProcesalCumplida: formaPago[`EtapaProcesalCumplida${n}`] || "",
    Pago: formaPago[`Pago${n}`] || "",
    ValorPago: formaPago[`ValorPago${n}`] || "",
    FacturaPago: formaPago[`FacturaPago${n}`] || "",
  }));
}
export function facturaNumero(factura){
  return factura.Factura || (factura.id!=null ? String(Number(factura.id) + 91) : "");
}
// Facturación tiene dos numeraciones históricas conviviendo: solo dígitos
// (p.ej. "300", "805", de la numeración actual) y con letra, heredadas de
// la migración de Access (p.ej. "1a", "193a"). El usuario pidió dejar la
// numeración solo-dígitos arriba (de mayor a menor, la más reciente
// primero) y las que tienen letra abajo (también de mayor a menor) —
// antes se ordenaba con Number(), que da NaN para "1a" y desordena la lista.
export function compareFacturaNumero(a, b){
  const na = facturaNumero(a), nb = facturaNumero(b);
  const aEsNumero = /^\d+$/.test(na);
  const bEsNumero = /^\d+$/.test(nb);
  if(aEsNumero && !bEsNumero) return -1;
  if(!aEsNumero && bEsNumero) return 1;
  if(aEsNumero && bEsNumero) return Number(nb) - Number(na);
  // Ambas con letra: compara primero por el número al inicio (p.ej. 193 en
  // "193a"), de mayor a menor, y si empatan por el texto completo.
  const numA = parseInt(na, 10) || 0;
  const numB = parseInt(nb, 10) || 0;
  if(numB !== numA) return numB - numA;
  return nb.localeCompare(na);
}

// --- Facturas electrónicas de Siigo (carpeta compartida por link) ---
// Pedido explícito del usuario 2026-08-19: cada factura tiene su PDF
// generado por Siigo en una carpeta de SharePoint/OneDrive compartida por
// link (no es una de las listas ya conectadas — se resuelve aparte).
//
// Se probaron 2 esquemas de nombre, del más al menos preferido:
// 1) Simple: el número de factura tal cual + ".pdf" (p.ej. "804.pdf") — el
//    usuario puede renombrar los PDF así para que la búsqueda sea directa.
// 2) Siigo original: "F003" + 8 ceros + número (4 dígitos, ceros a la
//    izquierda) + "0000" + ".pdf" — p.ej. factura 804 →
//    "F0030000000008040000.pdf". Se deja como respaldo por si algún archivo
//    viejo no se alcanza a renombrar al esquema simple.
export function siigoNombresPosibles(factura){
  const numero = facturaNumero(factura);
  // La numeración con letra (heredada de Access, p.ej. "193a") no sigue
  // ninguno de estos patrones — no hay forma de calcular su nombre de archivo.
  if(!/^\d+$/.test(numero)) return [];
  return [
    `${numero}.pdf`,
    `F003${"0".repeat(8)}${numero.padStart(4,'0')}0000.pdf`,
  ];
}

// Codifica una URL de "compartir" de SharePoint/OneDrive al formato que
// espera /shares/{id} de Graph — ver
// https://learn.microsoft.com/graph/api/shares-get
export function codificarUrlCompartida(url){
  const base64 = btoa(url).replace(/=+$/, "").replace(/\//g, "_").replace(/\+/g, "-");
  return "u!" + base64;
}

// La carpeta de Siigo se resuelve UNA sola vez por sesión (driveId + id de
// la carpeta) — se reusa en cada botón "Abrir factura electrónica" sin
// volver a pedirle a Graph que resuelva el link compartido cada vez. Se
// guarda también el nombre real de la carpeta, para poder decir en el error
// "no encontrado" EN QUÉ carpeta buscó (si algún día el link resuelve al
// lugar equivocado, esto lo delata enseguida en vez de un "no encontrado"
// genérico que se puede confundir con "esta factura en particular no existe").
let carpetaSiigo = null;
async function resolverCarpetaSiigo(shareUrl){
  if(carpetaSiigo) return carpetaSiigo;
  const id = codificarUrlCompartida(shareUrl);
  const item = await graphFetch(`/shares/${id}/driveItem?$select=id,name,parentReference`);
  carpetaSiigo = { driveId: item.parentReference.driveId, folderId: item.id, nombre: item.name };
  // Conteo real de archivos que SharePoint tiene registrado para esta
  // carpeta (sin necesidad de listarlos todos) — sirve para saber si el
  // listado por páginas se está quedando corto (carpeta con más archivos
  // de los que realmente se están revisando) frente a lo que se ve en el
  // navegador.
  try{
    const folderInfo = await graphFetch(`/drives/${carpetaSiigo.driveId}/items/${carpetaSiigo.folderId}?$select=folder`);
    carpetaSiigo.totalArchivos = folderInfo?.folder?.childCount ?? null;
  }catch(err){ carpetaSiigo.totalArchivos = null; }
  return carpetaSiigo;
}

// Busca el PDF de la factura electrónica en la carpeta de Siigo y lo abre en
// una pestaña nueva. Lanza un error (con mensaje para mostrar al usuario) si
// la numeración no aplica o si Graph no encuentra el archivo.
export async function abrirFacturaSiigo(factura, shareUrl){
  const numero = facturaNumero(factura);
  const nombresPosibles = siigoNombresPosibles(factura);
  if(!nombresPosibles.length){
    throw new Error(`No se puede calcular el nombre del archivo para la factura "${numero}" (numeración antigua con letra).`);
  }
  const carpeta = await resolverCarpetaSiigo(shareUrl);

  // Primero las rutas exactas (rápido, un pedido a Graph por candidato) —
  // alcanza en la mayoría de los casos. Se prueban en orden: nombre simple
  // (p.ej. "804.pdf") primero, luego el esquema largo de Siigo.
  let item = null;
  for(const nombre of nombresPosibles){
    try{
      item = await graphFetch(`/drives/${carpeta.driveId}/items/${carpeta.folderId}:/${encodeURIComponent(nombre)}?$select=webUrl`);
      if(item) break;
    }catch(err){ /* sigue con el siguiente candidato */ }
  }

  // Si no la encontró por ninguna ruta exacta, revisa archivo por archivo
  // sin distinguir mayúsculas/minúsculas (algunos PDF reales tienen la
  // extensión en mayúsculas, ".PDF") contra cualquiera de los nombres
  // posibles.
  let totalRevisados = 0;
  const nombresVistos = []; // todos los nombres reales que ve Graph — para diagnosticar si no encuentra nada.
  if(!item){
    const objetivos = nombresPosibles.map(n => n.toLowerCase());
    let url = `/drives/${carpeta.driveId}/items/${carpeta.folderId}/children?$select=name,webUrl&$top=200`;
    while(url){
      const res = await graphFetch(url);
      const pagina = res.value || [];
      totalRevisados += pagina.length;
      pagina.forEach(f => nombresVistos.push(f.name));
      const match = pagina.find(f => objetivos.includes((f.name||"").toLowerCase()));
      if(match){ item = match; break; }
      url = res["@odata.nextLink"] || null;
    }
  }

  if(!item){
    const conteo = carpeta.totalArchivos != null ? ` SharePoint dice que esa carpeta tiene ${carpeta.totalArchivos} archivos en total.` : "";
    // Busca nombres "parecidos" que contengan el mismo número de factura
    // (con o sin los ceros a la izquierda) — si aparece alguno, es señal de
    // que el esquema de nombre real es distinto al que estoy probando
    // (en vez de que la factura simplemente no tenga archivo electrónico).
    const parecidos = nombresVistos.filter(n => n.includes(numero) || n.includes(numero.padStart(4,'0')));
    const ejemplo = parecidos.length
      ? ` Nombres parecidos que sí encontró (con el número "${numero}"): ${parecidos.join(", ")}.`
      : (nombresVistos.length ? ` Primeros nombres vistos ahí: ${nombresVistos.slice(0,5).join(", ")}.` : "");
    throw new Error(`No se encontró la factura "${numero}" (se buscó como ${nombresPosibles.map(n=>`"${n}"`).join(" o ")}) en la carpeta "${carpeta.nombre}" de Siigo (se revisaron ${totalRevisados} archivos ahí).${conteo}${ejemplo}`);
  }
  window.open(item.webUrl, '_blank', 'noopener');
}
// Carpeta de soportes de Gastos (GASTOS_SOPORTES_SHARE_URL) — a diferencia de
// Siigo, acá los PDF NO siguen ningún esquema de nombre (los sube la persona
// a mano, cualquier nombre) — así que la app no adivina cuál es el correcto,
// solo lista los archivos de la subcarpeta Año/Mes que le corresponde a la
// Fecha del gasto (misma estructura de carpetas que ya usa el usuario:
// "1 Soportes de gastos MD/{Año}/{Mes en español}") y el usuario elige con
// un clic — ver [[project_gastos_modulo]].
const MESES_CARPETA_GASTOS = ["Enero","Febrero","Marzo","Abril","Mayo","Junio","Julio","Agosto","Septiembre","Octubre","Noviembre","Diciembre"];

let carpetaGastosSoportes = null;
async function resolverCarpetaGastosSoportes(shareUrl){
  if(carpetaGastosSoportes) return carpetaGastosSoportes;
  const id = codificarUrlCompartida(shareUrl);
  const item = await graphFetch(`/shares/${id}/driveItem?$select=id,name,parentReference`);
  carpetaGastosSoportes = { driveId: item.parentReference.driveId, folderId: item.id, nombre: item.name };
  return carpetaGastosSoportes;
}

// Devuelve los archivos (nombre + link para abrir) de la subcarpeta del mes
// que le corresponde a `fechaISO` ("AAAA-MM-DD..."). Si esa subcarpeta
// todavía no existe (mes sin nada archivado todavía, o la fecha del gasto
// aún no tiene carpeta creada), devuelve una lista vacía — no es un caso de
// error, es normal para gastos sin ningún soporte físico (ver
// [[project_gastos_modulo]], cuentas de cobro que se manejan aparte en Siigo).
export async function listarSoportesGastosDelMes(shareUrl, fechaISO){
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(fechaISO||"");
  if(!m) return [];
  const anio = m[1];
  const mes = MESES_CARPETA_GASTOS[Number(m[2])-1];
  if(!mes) return [];
  const carpeta = await resolverCarpetaGastosSoportes(shareUrl);
  const ruta = `${anio}/${mes}`;
  const archivos = [];
  try{
    let url = `/drives/${carpeta.driveId}/items/${carpeta.folderId}:/${encodeURIComponent(ruta)}:/children?$select=id,name,webUrl,file&$top=200`;
    while(url){
      const res = await graphFetch(url);
      const pagina = (res.value || []).filter(f => f.file); // solo archivos, no subcarpetas
      // driveId/itemId (no solo el webUrl) — hacen falta para pedir un
      // enlace corto de compartir cuando el usuario elija uno, ver
      // crearLinkCompartidoSoporte más abajo.
      archivos.push(...pagina.map(f => ({ nombre: f.name, url: f.webUrl, driveId: carpeta.driveId, itemId: f.id })));
      url = res["@odata.nextLink"] || null;
    }
  }catch(err){
    // 404 = esa subcarpeta de Año/Mes todavía no existe — no es un error real.
    if(!/^Graph 404/.test(err.message||"")) throw err;
  }
  return archivos.sort((a,b) => a.nombre.localeCompare(b.nombre));
}

// Copia del PDF de cada factura / orden de compra en «ADMINISTRACION / 1 Soportes de gastos MD / {Año} / {Mes}» (2026-11-03, pedido del usuario: «cualquier factura o orden de
// compra que se genere por cualquier medio del portal debe guardar una copia del PDF»). El mes es el de la fecha del documento; si la carpeta del año o del mes no existe, se crea.
// Con el mismo nombre se reemplaza (es la copia del mismo documento, actualizada).
async function asegurarSubcarpeta(driveId, carpetaPadreId, nombre){
  const buscar = () => graphFetch('/drives/' + driveId + '/items/' + carpetaPadreId + ':/' + encodeURIComponent(nombre) + '?$select=id,folder');
  try{ return (await buscar()).id; }
  catch(err){ if(!/^Graph 404/.test(err.message || '')) throw err; }
  try{
    const nueva = await graphFetch('/drives/' + driveId + '/items/' + carpetaPadreId + '/children', { method: 'POST', body: JSON.stringify({ name: nombre, folder: {}, '@microsoft.graph.conflictBehavior': 'fail' }) });
    return nueva.id;
  }catch(err){
    if(/^Graph 409/.test(err.message || '')) return (await buscar()).id;   // la creó otra copia al mismo tiempo
    throw err;
  }
}
/** 'AAAA-MM-DD' de un factura/orden de compra (por sus campos Día/Mes/Año; si faltan, su Fecha; si no, hoy). */
export function fechaISODeDocumento(doc){
  const y = Number(parseMonto(doc?.Anio)), m = Number(parseMonto(doc?.Mes)), d = Number(parseMonto(doc?.Dia));
  if(y > 2000 && m >= 1 && m <= 12 && d >= 1 && d <= 31) return y + '-' + String(m).padStart(2, '0') + '-' + String(d).padStart(2, '0');
  const f = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(doc?.Fecha || ''));
  if(f) return f[0];
  const h = new Date();
  return h.getFullYear() + '-' + String(h.getMonth() + 1).padStart(2, '0') + '-' + String(h.getDate()).padStart(2, '0');
}
// «Copia de la propuesta de servicios» (2026-11-27, pedido del usuario): al crear el correo con la propuesta se guarda una copia del PDF en el sitio «Administración Lexara» → Documentos → ADMINISTRACION →
// Propuestas, con una numeración que da el portal: PS-AAAA-NNN (consecutivo por año). El número se RESERVA creando primero un archivito de datos en «Propuestas/_datos» con ese nombre (si dos personas piden el mismo
// número a la vez, SharePoint rechaza el segundo y se toma el siguiente). Los datos del formulario quedan ahí para crear el proceso cuando la propuesta se acepte (el PDF se copiará entonces a la carpeta «0. Contrato» del proceso).
export const RUTA_PROPUESTAS = 'ADMINISTRACION/Propuestas';
// Cómo se llama una propuesta a la vista (el formato de siempre, «Pro 24 Oct 2025»): «Pro» + día + mes abreviado + año de la propuesta. El número interno PS-AAAA-NNN solo distingue una de otra.
// Cuando se acepta y se crea el proceso, el contrato queda «Pro 24 Oct 2025-<ID del proceso>».
const MESES_ETIQUETA = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];
export function etiquetaPropuesta(fechaISO){
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(fechaISO || ''));
  if(!m) return 'Pro';
  return 'Pro ' + m[3] + ' ' + MESES_ETIQUETA[Number(m[2]) - 1] + ' ' + m[1];   // día con dos cifras: «Pro 05 Ene 2026» (pedido del usuario)
}
async function subirContenido(driveId, padreId, nombre, cuerpo, tipo, conflicto){
  const token = await getGraphToken();
  return fetch('https://graph.microsoft.com/v1.0/drives/' + driveId + '/items/' + padreId + ':/' + encodeURIComponent(nombre) + ':/content?@microsoft.graph.conflictBehavior=' + conflicto, {
    method: 'PUT', headers: { Authorization: 'Bearer ' + token, 'Content-Type': tipo }, body: cuerpo,
  });
}
export async function guardarCopiaPropuesta(config, { cliente, fechaISO, bytes, datos }){
  const driveId = await resolverDriveIdRaiz(config);
  let carpetaId = (await graphFetch('/drives/' + driveId + '/root?$select=id')).id;
  for(const seg of RUTA_PROPUESTAS.split('/')) carpetaId = (await asegurarCarpetaConInfo(driveId, carpetaId, seg)).id;
  const datosId = (await asegurarCarpetaConInfo(driveId, carpetaId, '_datos')).id;
  const anio = String(fechaISO || '').slice(0, 4) || String(new Date().getFullYear());
  // el mayor número de este año, leyendo los archivos de datos
  let max = 0; let url = '/drives/' + driveId + '/items/' + datosId + '/children?$select=name&$top=200';
  while(url){
    const res = await graphFetch(url);
    (res.value || []).forEach(it => { const m = new RegExp('^PS-' + anio + '-(\\d+)').exec(it.name || ''); if(m) max = Math.max(max, Number(m[1])); });
    url = res['@odata.nextLink'] || null;
  }
  for(let intento = 1; intento <= 6; intento++){
    const numero = 'PS-' + anio + '-' + String(max + intento).padStart(3, '0');
    const etiqueta = etiquetaPropuesta(fechaISO);
    const meta = { numero, etiqueta, fecha: fechaISO, creadoEn: new Date().toISOString(), creadaPor: (account && account.username) || '', estado: 'creada', ...datos };
    const reserva = await subirContenido(driveId, datosId, numero + '.json', JSON.stringify(meta, null, 2), 'application/json', 'fail');
    if(reserva.status === 409) continue;   // ya la tomó otra persona: se prueba el siguiente
    if(!reserva.ok) throw new Error('Graph ' + reserva.status + ' al reservar el número de la propuesta: ' + (await reserva.text()).substring(0, 200));
    // Nombre del archivo: «Pro 27 Nov 2026 - ENTIDAD.pdf» (el formato de siempre); si ese mismo día ya hay una propuesta de esa entidad, «… (2).pdf»
    let nombre = '', pdf = null;
    for(let n = 1; n <= 9; n++){
      nombre = nombreArchivoSeguro(etiqueta + ' - ' + String(cliente || 'Propuesta').slice(0, 60) + (n > 1 ? ' (' + n + ')' : '')) + '.pdf';
      pdf = await subirContenido(driveId, carpetaId, nombre, bytes, 'application/pdf', 'fail');
      if(pdf.status !== 409) break;
    }
    if(!pdf.ok) throw new Error('Graph ' + pdf.status + ' al guardar la copia del PDF: ' + (await pdf.text()).substring(0, 200));
    const item = await pdf.json();
    // el archivo de datos queda con los datos del PDF guardado (para listarlo y copiarlo al proceso cuando se acepte)
    try{ await subirContenido(driveId, datosId, numero + '.json', JSON.stringify({ ...meta, pdf: nombre, pdfItemId: item.id, pdfWebUrl: item.webUrl || '', pdfDriveId: driveId }, null, 2), 'application/json', 'replace'); }catch(e){ /* la copia ya está; solo faltaría el enlace en la lista */ }
    return { numero, etiqueta, nombre, webUrl: item.webUrl || '', itemId: item.id, driveId };
  }
  throw new Error('No se pudo reservar un número de propuesta (varios intentos seguidos chocaron con otras propuestas).');
}
// ---------------------------------------------------------------------------------------------------------------------------------------------------
// «Etapas por cobrar» — validación del abogado (2026-11-28, pedido del usuario): antes de pedir la orden de compra, el abogado busca la PIEZA que demuestra la etapa (en la carpeta del proceso), certifica que
// la etapa ya pasó y queda un pendiente de «solicitar orden de compra». La certificación se guarda en «Administración Lexara → ADMINISTRACION → Cobros» (un archivito por contrato y etapa) y de ahí el correo de
// la orden de compra toma la pieza y el contrato/propuesta como anexos. Solo se leen/escriben esos archivitos; nunca se toca el contenido de la carpeta del proceso.
export const RUTA_COBROS = 'ADMINISTRACION/Cobros';
const claveCobro = (contrato, etapa) => normalize(String(contrato || '') + ' ' + String(etapa || '')).replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 110);
/** Los archivos que hay en la carpeta del proceso y un nivel de subcarpetas (0. Contrato, 1. Escritos, 2. Poder…): { carpeta: {nombre, driveId, itemId, webUrl}, archivos: [{sub, nombre, id, driveId, size, webUrl}] } o { status } si no hay carpeta. */
export async function listarArchivosDelProceso(config, rutasEntidad, proceso){
  const enc = await buscarCarpetaDelProceso(config, rutasEntidad, proceso);
  if(enc.status !== 'ok') return { status: enc.status, candidatas: enc.candidatas || [] };
  const driveId = enc.driveId;
  const hijos = await listarHijos(driveId, enc.itemId);
  const archivos = [];
  const pedir = async (carpetaId, sub, lista) => { const items = lista || await listarHijos(driveId, carpetaId); items.filter(h => h.file).forEach(h => archivos.push({ sub, nombre: h.name, id: h.id, driveId, size: h.size || 0, webUrl: h.webUrl || '' })); return items; };
  await pedir(enc.itemId, '', hijos);
  for(const sub of hijos.filter(h => h.folder).slice(0, 12)){
    try{ const items = await graphFetch('/drives/' + driveId + '/items/' + sub.id + '/children?$select=id,name,file,folder,size,webUrl&$top=100'); await pedir(sub.id, sub.name, items.value || []); }catch(e){ /* una subcarpeta sin acceso no frena a las demás */ }
  }
  return { status: 'ok', carpeta: { nombre: enc.nombre, driveId, itemId: enc.itemId }, archivos };
}
async function carpetaCobros(config, crear){
  const driveId = await resolverDriveIdRaiz(config);
  if(!crear) return { driveId, id: '' };
  let padre = (await graphFetch('/drives/' + driveId + '/root?$select=id')).id;
  for(const seg of RUTA_COBROS.split('/')) padre = (await asegurarCarpetaConInfo(driveId, padre, seg)).id;
  return { driveId, id: padre };
}
/** Guarda (o reemplaza) la validación de una etapa: { contrato, etapa, proceso, procesoId, pieza: { nombre, id, driveId, webUrl, sub }, certificadoPor, fecha, … }. */
export async function guardarValidacionCobro(config, v){
  const { driveId, id } = await carpetaCobros(config, true);
  const res = await subirContenido(driveId, id, 'COB-' + claveCobro(v.contrato, v.etapa) + '.json', JSON.stringify({ ...v, certificadoEn: new Date().toISOString() }, null, 2), 'application/json', 'replace');
  if(!res.ok) throw new Error('Graph ' + res.status + ' al guardar la validación: ' + (await res.text()).substring(0, 200));
  return true;
}
/** La validación de una etapa o null. */
export async function leerValidacionCobro(config, contrato, etapa){
  try{
    const driveId = await resolverDriveIdRaiz(config);
    const token = await getGraphToken();
    const ruta = RUTA_COBROS + '/COB-' + claveCobro(contrato, etapa) + '.json';
    const r = await fetch('https://graph.microsoft.com/v1.0/drives/' + driveId + '/root:/' + encodeURIComponent(ruta).replace(/%2F/g, '/') + ':/content', { headers: { Authorization: 'Bearer ' + token } });
    return r.ok ? await r.json() : null;
  }catch(e){ return null; }
}
/** Todas las validaciones guardadas: { 'clave contrato+etapa': validación }. */
export async function listarValidacionesCobro(config){
  // 2026-12-14: antes, un archivo que fallaba al descargarse (URL vencida, límite de peticiones al abrir el portal) se descartaba EN SILENCIO y la etapa aparecía «sin validar» aunque estuviera certificada.
  // Ahora cada archivo se lee con el token (no con la URL prefirmada) y se reintenta; los que no se pudieron leer se cuentan en salida.__fallidas para que la pantalla avise y reintente.
  const salida = {};
  let fallidas = 0;
  const pausa = ms => new Promise(r => setTimeout(r, ms));
  try{
    const driveId = await resolverDriveIdRaiz(config);
    let url = '/drives/' + driveId + '/root:/' + encodeURIComponent(RUTA_COBROS).replace(/%2F/g, '/') + ':/children?$select=id,name&$top=200';
    const archivos = [];
    while(url){
      let res = null;
      for(let intento = 0; intento < 3 && !res; intento++){ try{ res = await graphFetch(url); }catch(e){ if(/^Graph 404/.test(e.message || '') || intento === 2) throw e; await pausa(800 * (intento + 1)); } }
      (res.value || []).forEach(it => { if(/^COB-.+\.json$/i.test(it.name || '')) archivos.push(it); }); url = res['@odata.nextLink'] || null;
    }
    const leer = async it => {
      for(let intento = 0; intento < 3; intento++){
        try{
          const token = await getGraphToken();
          const r = await fetch('https://graph.microsoft.com/v1.0/drives/' + driveId + '/items/' + it.id + '/content', { headers: { Authorization: 'Bearer ' + token } });
          if(r.ok) return await r.json();
          if(r.status === 404) return null;
        }catch(e){ /* se reintenta */ }
        await pausa(600 * (intento + 1));
      }
      fallidas++;
      return null;
    };
    for(let i = 0; i < archivos.length; i += 4){
      const g = await Promise.all(archivos.slice(i, i + 4).map(leer));
      g.forEach(v => { if(v && v.contrato) salida[claveCobro(v.contrato, v.etapa)] = v; });
    }
  }catch(err){ if(!/^Graph 404/.test(err.message || '')) throw err; }
  Object.defineProperty(salida, '__fallidas', { value: fallidas, enumerable: false });
  return salida;
}
// Revisiones de procesos (2026-11-30): quién y cuándo revisó cada proceso, compartido por todo el equipo. Un archivo por proceso en «ADMINISTRACION/Revisiones» del sitio raíz (REV-<id>.json, se reemplaza
// en cada revisión); la fecha y la persona salen de los propios metadatos del archivo, así que una sola lectura de la carpeta trae todas.
export const RUTA_REVISIONES = 'ADMINISTRACION/Revisiones';
/** { [id del proceso]: { fecha: 'AAAA-MM-DDThh:mm…', por: 'Nombre' } } */
export async function listarRevisionesProcesos(config){
  const salida = {};
  try{
    const driveId = await resolverDriveIdRaiz(config);
    let url = '/drives/' + driveId + '/root:/' + encodeURIComponent(RUTA_REVISIONES).replace(/%2F/g, '/') + ':/children?$select=id,name,lastModifiedDateTime,lastModifiedBy&$top=999';
    while(url){
      const res = await graphFetch(url);
      (res.value || []).forEach(it => { const m = /^REV-(\d+)\.json$/i.exec(it.name || ''); if(m) salida[m[1]] = { fecha: it.lastModifiedDateTime || '', por: (it.lastModifiedBy && it.lastModifiedBy.user && it.lastModifiedBy.user.displayName) || '' }; });
      url = res['@odata.nextLink'] || null;
    }
  }catch(err){ if(!/^Graph 404/.test(err.message || '')) throw err; }
  return salida;
}
/** Deja constancia de que el proceso se revisó hoy. → { fecha, por } */
export async function marcarProcesoRevisado(config, { procesoId, radicado, por }){
  const driveId = await resolverDriveIdRaiz(config);
  let padre = (await graphFetch('/drives/' + driveId + '/root?$select=id')).id;
  for(const seg of RUTA_REVISIONES.split('/')) padre = (await asegurarCarpetaConInfo(driveId, padre, seg)).id;
  const fecha = new Date().toISOString();
  const res = await subirContenido(driveId, padre, 'REV-' + String(procesoId).replace(/\D/g, '') + '.json', JSON.stringify({ procesoId, radicado, por, fecha }, null, 2), 'application/json', 'replace');
  if(!res.ok) throw new Error('Graph ' + res.status + ' al guardar la revisión: ' + (await res.text()).substring(0, 160));
  return { fecha, por };
}
// Lectura en vivo de las redes (2026-12-01): lo último que se leyó de YouTube, Spotify e Instagram queda guardado en SharePoint (sitio raíz, ADMINISTRACION/Redes/redes-vivo.json) para que todo el equipo
// lo vea al abrir el informe sin volver a leerlo ni publicar nada en el código. Se reemplaza en cada lectura.
export const RUTA_REDES = 'ADMINISTRACION/Redes';
export async function leerArchivoRedes(config, nombre){
  try{
    const driveId = await resolverDriveIdRaiz(config);
    const token = await getGraphToken();
    const res = await fetch('https://graph.microsoft.com/v1.0/drives/' + driveId + '/root:/' + encodeURIComponent(RUTA_REDES).replace(/%2F/g, '/') + '/' + encodeURIComponent(nombre) + ':/content', { headers: { Authorization: 'Bearer ' + token } });
    if(res.status === 404) return null;
    if(!res.ok) throw new Error('Graph ' + res.status + ' al leer «' + nombre + '»');
    return await res.json();
  }catch(err){ if(/^Graph 404/.test(err.message || '')) return null; throw err; }
}
export async function guardarArchivoRedes(config, nombre, objeto){
  const driveId = await resolverDriveIdRaiz(config);
  let padre = (await graphFetch('/drives/' + driveId + '/root?$select=id')).id;
  for(const seg of RUTA_REDES.split('/')) padre = (await asegurarCarpetaConInfo(driveId, padre, seg)).id;
  const res = await subirContenido(driveId, padre, nombre, JSON.stringify(objeto), 'application/json', 'replace');
  if(!res.ok) throw new Error('Graph ' + res.status + ' al guardar «' + nombre + '»: ' + (await res.text()).substring(0, 160));
}
// Estados y avisos de «Correo de despachos» en ADMINISTRACION/Correos (2026-12-01): estados.json (correos atendidos/descartados) y avisos.json (lo que muestra la campana).
// Vencimientos (2026-12-01): audiencias y términos cumplidos (cumplidos.json) y calendario judicial editable (calendario-judicial.json) en ADMINISTRACION/Vencimientos.
export const RUTA_VENCIMIENTOS = 'ADMINISTRACION/Vencimientos';
export async function leerArchivoVenc(config, nombre){
  try{
    const driveId = await resolverDriveIdRaiz(config);
    const token = await getGraphToken();
    const res = await fetch('https://graph.microsoft.com/v1.0/drives/' + driveId + '/root:/' + encodeURIComponent(RUTA_VENCIMIENTOS).replace(/%2F/g, '/') + '/' + encodeURIComponent(nombre) + ':/content', { headers: { Authorization: 'Bearer ' + token } });
    if(res.status === 404) return null;
    if(!res.ok) throw new Error('Graph ' + res.status + ' al leer «' + nombre + '»');
    return await res.json();
  }catch(err){ if(/^Graph 404/.test(err.message || '')) return null; throw err; }
}
export async function guardarArchivoVenc(config, nombre, objeto){
  const driveId = await resolverDriveIdRaiz(config);
  let padre = (await graphFetch('/drives/' + driveId + '/root?$select=id')).id;
  for(const seg of RUTA_VENCIMIENTOS.split('/')) padre = (await asegurarCarpetaConInfo(driveId, padre, seg)).id;
  const res = await subirContenido(driveId, padre, nombre, JSON.stringify(objeto), 'application/json', 'replace');
  if(!res.ok) throw new Error('Graph ' + res.status + ' al guardar «' + nombre + '»: ' + (await res.text()).substring(0, 160));
}
// Vigilancia RDL (2026-12-01): resultado de cada mes, Excel mensual recordado, reclamos, historial y parámetros, en ADMINISTRACION/RDL.
export const RUTA_RDL = 'ADMINISTRACION/RDL';
export async function leerArchivoRDL(config, nombre){
  try{
    const driveId = await resolverDriveIdRaiz(config);
    const token = await getGraphToken();
    const res = await fetch('https://graph.microsoft.com/v1.0/drives/' + driveId + '/root:/' + encodeURIComponent(RUTA_RDL).replace(/%2F/g, '/') + '/' + encodeURIComponent(nombre) + ':/content', { headers: { Authorization: 'Bearer ' + token } });
    if(res.status === 404) return null;
    if(!res.ok) throw new Error('Graph ' + res.status + ' al leer «' + nombre + '»');
    return await res.json();
  }catch(err){ if(/^Graph 404/.test(err.message || '')) return null; throw err; }
}
export async function guardarArchivoRDL(config, nombre, objeto){
  const driveId = await resolverDriveIdRaiz(config);
  let padre = (await graphFetch('/drives/' + driveId + '/root?$select=id')).id;
  for(const seg of RUTA_RDL.split('/')) padre = (await asegurarCarpetaConInfo(driveId, padre, seg)).id;
  const res = await subirContenido(driveId, padre, nombre, JSON.stringify(objeto), 'application/json', 'replace');
  if(!res.ok) throw new Error('Graph ' + res.status + ' al guardar «' + nombre + '»: ' + (await res.text()).substring(0, 160));
}
export const RUTA_CORREOS = 'ADMINISTRACION/Correos';
export async function leerArchivoCorreos(config, nombre){
  try{
    const driveId = await resolverDriveIdRaiz(config);
    const token = await getGraphToken();
    const res = await fetch('https://graph.microsoft.com/v1.0/drives/' + driveId + '/root:/' + encodeURIComponent(RUTA_CORREOS).replace(/%2F/g, '/') + '/' + encodeURIComponent(nombre) + ':/content', { headers: { Authorization: 'Bearer ' + token } });
    if(res.status === 404) return null;
    if(!res.ok) throw new Error('Graph ' + res.status + ' al leer «' + nombre + '»');
    return await res.json();
  }catch(err){ if(/^Graph 404/.test(err.message || '')) return null; throw err; }
}
export async function guardarArchivoCorreos(config, nombre, objeto){
  const driveId = await resolverDriveIdRaiz(config);
  let padre = (await graphFetch('/drives/' + driveId + '/root?$select=id')).id;
  for(const seg of RUTA_CORREOS.split('/')) padre = (await asegurarCarpetaConInfo(driveId, padre, seg)).id;
  const res = await subirContenido(driveId, padre, nombre, JSON.stringify(objeto), 'application/json', 'replace');
  if(!res.ok) throw new Error('Graph ' + res.status + ' al guardar «' + nombre + '»: ' + (await res.text()).substring(0, 160));
}
export const leerRedesVivo = config => leerArchivoRedes(config, 'redes-vivo.json');
export const guardarRedesVivo = (config, vivo) => guardarArchivoRedes(config, 'redes-vivo.json', vivo);
// Archivos sueltos de «Etapas por cobrar» en ADMINISTRACION/Cobros (2026-12-01): la última revisión (revision-etapas.json) y los parámetros compartidos (parametros.json: salario mínimo por año).
export async function leerArchivoCobros(config, nombre){
  try{
    const driveId = await resolverDriveIdRaiz(config);
    const token = await getGraphToken();
    const res = await fetch('https://graph.microsoft.com/v1.0/drives/' + driveId + '/root:/' + encodeURIComponent(RUTA_COBROS).replace(/%2F/g, '/') + '/' + encodeURIComponent(nombre) + ':/content', { headers: { Authorization: 'Bearer ' + token } });
    if(res.status === 404) return null;
    if(!res.ok) throw new Error('Graph ' + res.status + ' al leer «' + nombre + '»');
    return await res.json();
  }catch(err){ if(/^Graph 404/.test(err.message || '')) return null; throw err; }
}
export async function guardarArchivoCobros(config, nombre, objeto){
  const { driveId, id } = await carpetaCobros(config, true);
  const res = await subirContenido(driveId, id, nombre, JSON.stringify(objeto), 'application/json', 'replace');
  if(!res.ok) throw new Error('Graph ' + res.status + ' al guardar «' + nombre + '»: ' + (await res.text()).substring(0, 160));
}
export const claveValidacionCobro = claveCobro;
const MAX_ANEXO = 3 * 1024 * 1024;   // Graph acepta adjuntos de hasta ~3 MB en una sola petición; lo más grande va como enlace
async function anexoDeArchivo(a){
  if(a.size && a.size > MAX_ANEXO) return { enlace: { nombre: a.nombre, url: a.webUrl } };
  const token = await getGraphToken();
  const r = await fetch('https://graph.microsoft.com/v1.0/drives/' + a.driveId + '/items/' + a.id + '/content', { headers: { Authorization: 'Bearer ' + token } });
  if(!r.ok) throw new Error('Graph ' + r.status + ' al leer «' + a.nombre + '»');
  const bytes = new Uint8Array(await r.arrayBuffer());
  let bin = ''; for(let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  const tipo = /\.pdf$/i.test(a.nombre) ? 'application/pdf' : /\.docx?$/i.test(a.nombre) ? 'application/msword' : /\.(png|jpe?g)$/i.test(a.nombre) ? 'image/jpeg' : 'application/octet-stream';
  return { adjunto: { nombre: a.nombre, contentType: tipo, base64: btoa(bin), tamano: bytes.length } };
}
/**
 * Anexos del correo de la ORDEN DE COMPRA: (1) la propuesta o contrato guardado en «0. Contrato» de la carpeta del proceso y (2) la pieza judicial que el abogado certificó para esa etapa.
 * → { adjuntos: [...], enlaces: [{nombre, url}], avisos: [texto] }. Lo que pesa más de 3 MB va como enlace; lo que falta se avisa (no se inventa).
 */
export async function armarAnexosDeCobro(config, rutasEntidad, orden, procesos){
  const adjuntos = [], enlaces = [], avisos = [];
  const proceso = (procesos || []).find(p => normalize(p.NumeroContrato) && normalize(p.NumeroContrato) === normalize(orden.Contrato)) || (procesos || []).find(p => String(p.Radicado || '') === String(orden.Proceso || ''));
  if(!proceso){ avisos.push('No encontré el proceso de esta orden de compra: no se pudieron anexar el contrato ni la pieza judicial.'); return { adjuntos, enlaces, avisos }; }
  const anexar = async a => { try{ const x = await anexoDeArchivo(a); if(x.adjunto) adjuntos.push(x.adjunto); else enlaces.push(x.enlace); }catch(e){ avisos.push('No se pudo anexar «' + a.nombre + '»: ' + e.message); } };
  let lista = null;
  try{ lista = await listarArchivosDelProceso(config, rutasEntidad, proceso); }catch(e){ avisos.push('No se pudo leer la carpeta del proceso: ' + e.message); }
  if(lista && lista.status === 'ok'){
    const contratos = lista.archivos.filter(a => /^\s*0[\s.\-_]*contrato/i.test(a.sub || '')).slice(0, 3);
    if(contratos.length) for(const a of contratos) await anexar(a);
    else{
      // «0. Contrato» vacía (procesos anteriores, o la propuesta quedó en otro sitio): se busca la propuesta/contrato por otros caminos, del más seguro al menos.
      let hallados = [];
      const ya = new Set();
      const agregar = a => { const k = a.driveId + '/' + a.id; if(!ya.has(k)){ ya.add(k); hallados.push(a); } };
      const contratoTxt = normalize(orden.Contrato || '');
      // 1) el «Link contrato» del proceso (archivo, o carpeta con la propuesta adentro)
      const lc = proceso.LinkContrato; const urlLc = lc ? (typeof lc === 'object' ? (lc.Url || '') : String(lc)) : '';
      if(urlLc){
        try{
          const it = await graphFetch('/shares/' + codificarUrlCompartida(urlLc) + '/driveItem?$select=id,name,size,file,folder,webUrl,parentReference');
          const dId = it.parentReference && it.parentReference.driveId;
          if(it.file) agregar({ nombre: it.name, id: it.id, driveId: dId, size: it.size || 0, webUrl: it.webUrl || '' });
          else if(it.folder && dId) (await listarHijos(dId, it.id)).filter(h => h.file).slice(0, 3).forEach(h => agregar({ nombre: h.name, id: h.id, driveId: dId, size: h.size || 0, webUrl: h.webUrl || '' }));
        }catch(e){ /* el link no se pudo resolver: se sigue con los otros caminos */ }
      }
      // 2) en la carpeta del proceso (raíz o cualquier subcarpeta): archivos que se llamen propuesta/contrato, que empiecen por «Pro …», o que lleven el número del contrato
      if(!hallados.length){
        lista.archivos.filter(a => /propuesta|contrato|^pro[\s.\-_]/i.test(a.nombre) || (contratoTxt.length >= 6 && normalize(a.nombre).includes(contratoTxt))).slice(0, 3).forEach(agregar);
      }
      // 3) la carpeta central de propuestas (Propuesta de servicios): el PDF con el mismo nombre que el contrato («Pro 29 Julio 2021 - ENTIDAD.pdf»)
      if(!hallados.length && contratoTxt.length >= 6){
        try{
          const driveId = await resolverDriveIdRaiz(config);
          const res = await graphFetch('/drives/' + driveId + '/root:/' + encodeURIComponent(RUTA_PROPUESTAS).replace(/%2F/g, '/') + ':/children?$select=id,name,file,size,webUrl&$top=200');
          (res.value || []).filter(h => h.file && /\.pdf$/i.test(h.name) && normalize(h.name).startsWith(contratoTxt)).slice(0, 2).forEach(h => agregar({ nombre: h.name, id: h.id, driveId, size: h.size || 0, webUrl: h.webUrl || '' }));
        }catch(e){ /* sin carpeta central de propuestas */ }
      }
      if(hallados.length) for(const a of hallados) await anexar(a);
      else{
        const subs = [...new Set(lista.archivos.map(a => a.sub).filter(Boolean))];
        avisos.push('No encontré la propuesta ni el contrato «' + (orden.Contrato || '') + '»: «0. Contrato» está vacía' + (subs.length ? ' (la carpeta tiene: ' + subs.join(', ') + ')' : '') + ', el proceso no tiene el «Link contrato» y no hay un archivo con ese nombre. Cópiela a «0. Contrato» y vuelva a crear el correo.');
      }
    }
  }else if(lista){ avisos.push('No encontré la carpeta del proceso en SharePoint: no se anexaron el contrato ni la pieza judicial.'); }
  const val = await leerValidacionCobro(config, orden.Contrato, orden.EtapaContrato);
  if(val && val.pieza && val.pieza.id) await anexar({ nombre: val.pieza.nombre, id: val.pieza.id, driveId: val.pieza.driveId, size: val.pieza.size || 0, webUrl: val.pieza.webUrl || '' });
  else avisos.push('Esta etapa no tiene una pieza judicial certificada (Informes → Etapas por cobrar → Validar): no se anexó.');
  return { adjuntos, enlaces, avisos, validacion: val || null };
}

// Lista de propuestas (los archivos de datos de «Propuestas/_datos»), de la más reciente a la más antigua.
// Archivos sueltos de la carpeta de propuestas (2026-12-01): p. ej. solicitudes-descartadas.json (las solicitudes marcadas «No aplica»).
export async function leerArchivoPropMeta(config, nombre){
  try{
    const driveId = await resolverDriveIdRaiz(config);
    const token = await getGraphToken();
    const res = await fetch('https://graph.microsoft.com/v1.0/drives/' + driveId + '/root:/' + encodeURIComponent(RUTA_PROPUESTAS).replace(/%2F/g, '/') + '/' + encodeURIComponent(nombre) + ':/content', { headers: { Authorization: 'Bearer ' + token } });
    if(res.status === 404) return null;
    if(!res.ok) throw new Error('Graph ' + res.status + ' al leer «' + nombre + '»');
    return await res.json();
  }catch(err){ if(/^Graph 404/.test(err.message || '')) return null; throw err; }
}
export async function guardarArchivoPropMeta(config, nombre, objeto){
  const driveId = await resolverDriveIdRaiz(config);
  let padre = (await graphFetch('/drives/' + driveId + '/root?$select=id')).id;
  for(const seg of RUTA_PROPUESTAS.split('/')) padre = (await asegurarCarpetaConInfo(driveId, padre, seg)).id;
  const res = await subirContenido(driveId, padre, nombre, JSON.stringify(objeto), 'application/json', 'replace');
  if(!res.ok) throw new Error('Graph ' + res.status + ' al guardar «' + nombre + '»: ' + (await res.text()).substring(0, 160));
}
export async function listarPropuestas(config){
  const driveId = await resolverDriveIdRaiz(config);
  let url = '/drives/' + driveId + '/root:/' + encodeURIComponent(RUTA_PROPUESTAS + '/_datos').replace(/%2F/g, '/') + ':/children?$select=id,name,@microsoft.graph.downloadUrl&$top=200';
  const archivos = [];
  try{
    while(url){ const res = await graphFetch(url); (res.value || []).forEach(it => { if(/^PS-\d{4}-\d+\.json$/i.test(it.name || '')) archivos.push(it); }); url = res['@odata.nextLink'] || null; }
  }catch(err){ if(/^Graph 404/.test(err.message || '')) return []; throw err; }
  const salida = [];
  for(let i = 0; i < archivos.length; i += 6){
    const grupo = await Promise.all(archivos.slice(i, i + 6).map(async it => { try{ const r = await fetch(it['@microsoft.graph.downloadUrl']); return r.ok ? await r.json() : null; }catch(e){ return null; } }));
    grupo.forEach(x => { if(x && x.numero) salida.push(x); });
  }
  return salida.sort((a, b) => String(b.numero).localeCompare(String(a.numero)));
}
// Cambia datos de una propuesta (p. ej. estado: 'aceptada' | 'proceso-creado'): relee su archivo de datos, mezcla y lo guarda.
export async function actualizarPropuesta(config, numero, cambios){
  const driveId = await resolverDriveIdRaiz(config);
  const ruta = '/drives/' + driveId + '/root:/' + encodeURIComponent(RUTA_PROPUESTAS + '/_datos/' + numero + '.json').replace(/%2F/g, '/') + ':/content';
  const token = await getGraphToken();
  const lec = await fetch('https://graph.microsoft.com/v1.0' + ruta, { headers: { Authorization: 'Bearer ' + token } });
  if(!lec.ok) throw new Error('Graph ' + lec.status + ' al leer la propuesta ' + numero);
  const nuevo = { ...(await lec.json()), ...cambios };
  const esc = await fetch('https://graph.microsoft.com/v1.0' + ruta, { method: 'PUT', headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' }, body: JSON.stringify(nuevo, null, 2) });
  if(!esc.ok) throw new Error('Graph ' + esc.status + ' al guardar la propuesta ' + numero + ': ' + (await esc.text()).substring(0, 160));
  return nuevo;
}
// Copia el PDF de la propuesta a una carpeta (la «0. Contrato» del proceso). Descarga y vuelve a subir (las dos carpetas están en sitios distintos); si ya hay un archivo con ese nombre, no lo pisa.
async function copiarPropuestaACarpeta(propuesta, driveDestino, carpetaDestinoId){
  const token = await getGraphToken();
  const des = await fetch('https://graph.microsoft.com/v1.0/drives/' + (propuesta.pdfDriveId || propuesta.driveId) + '/items/' + propuesta.pdfItemId + '/content', { headers: { Authorization: 'Bearer ' + token } });
  if(!des.ok) throw new Error('Graph ' + des.status + ' al leer el PDF de la propuesta');
  const res = await subirContenido(driveDestino, carpetaDestinoId, propuesta.pdf, await des.arrayBuffer(), 'application/pdf', 'rename');
  if(!res.ok) throw new Error('Graph ' + res.status + ' al copiar la propuesta a «0. Contrato»: ' + (await res.text()).substring(0, 160));
  return ((await res.json()).webUrl) || '';
}
export async function subirCopiaPdfSoportes(shareUrl, fechaISO, nombreArchivo, bytes){
  if(!shareUrl) throw new Error('Falta la dirección de la carpeta «1 Soportes de gastos MD» (GASTOS_SOPORTES_SHARE_URL en la configuración).');
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(fechaISO || '');
  const mes = m ? MESES_CARPETA_GASTOS[Number(m[2]) - 1] : null;
  if(!mes) throw new Error('El documento no tiene una fecha válida para elegir la carpeta del mes.');
  const carpeta = await resolverCarpetaGastosSoportes(shareUrl);
  const idAnio = await asegurarSubcarpeta(carpeta.driveId, carpeta.folderId, m[1]);
  const idMes = await asegurarSubcarpeta(carpeta.driveId, idAnio, mes);
  const nombre = nombreArchivoSeguro(nombreArchivo).replace(/\.pdf$/i, '') + '.pdf';
  const token = await getGraphToken();
  const res = await fetch('https://graph.microsoft.com/v1.0/drives/' + carpeta.driveId + '/items/' + idMes + ':/' + encodeURIComponent(nombre) + ':/content?@microsoft.graph.conflictBehavior=replace', {
    method: 'PUT', headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/pdf' }, body: bytes,
  });
  if(!res.ok) throw new Error('Graph ' + res.status + ' al subir el PDF: ' + (await res.text()).substring(0, 200));
  const item = await res.json();
  return { nombre, ruta: m[1] + ' / ' + mes, webUrl: item.webUrl || '' };
}

// Cruce de archivos → Desistimientos (2026-11-09): los Excel de «NuevosProcesosMD - Documentos / Procesos / Sos / DESISTIMIENTOS SOS» se pueden traer directo de SharePoint.
export const RUTA_DESISTIMIENTOS_SOS = 'Procesos/Sos/DESISTIMIENTOS SOS';
export async function listarExcelDesistimientosSOS(config){
  const driveId = await resolverDriveIdPrincipal(config);
  const res = await graphFetch('/drives/' + driveId + '/root:/' + encodeURIComponent(RUTA_DESISTIMIENTOS_SOS).replace(/%2F/g, '/') + ':/children?$select=id,name,size,file,lastModifiedDateTime&$top=200');
  const archivos = (res.value || []).filter(f => f.file && /\.xlsx$/i.test(f.name) && !/^~\$/.test(f.name)).map(f => ({ id: f.id, nombre: f.name, tamano: f.size || 0, modificado: f.lastModifiedDateTime || '' }));
  return { driveId, archivos };
}
/** Descarga un archivo de la carpeta «1 Soportes de gastos MD» como adjunto de correo: { base64, tamano }. (2026-11-11: correo de facturas a Beatriz.) */
export async function descargarSoporteBase64(driveId, itemId){
  const token = await getGraphToken();
  const res = await fetch('https://graph.microsoft.com/v1.0/drives/' + driveId + '/items/' + itemId + '/content', { headers: { Authorization: 'Bearer ' + token } });
  if(!res.ok) throw new Error('Graph ' + res.status + ' al descargar el soporte');
  const buf = await res.arrayBuffer();
  return { base64: arrayBufferABase64(buf), tamano: buf.byteLength };
}
/** Descarga un archivo de SharePoint y lo devuelve como File (para leerlo igual que uno subido a mano). */
export async function descargarArchivoSharePoint(driveId, itemId, nombre){
  const token = await getGraphToken();
  const res = await fetch('https://graph.microsoft.com/v1.0/drives/' + driveId + '/items/' + itemId + '/content', { headers: { Authorization: 'Bearer ' + token } });
  if(!res.ok) throw new Error('Graph ' + res.status + ' al descargar «' + nombre + '»');
  return new File([await res.arrayBuffer()], nombre, { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
}

// Documentos corporativos MD (Diligenciamiento Formatos Empresas) — viven
// en una carpeta real dentro del sitio RAÍZ del tenant ("Administración
// Lexara" en la UI de SharePoint, mismo sitio que ya usan Horas
// Extras/Vacaciones) — el usuario dio la ruta real 2026-09-11:
// "ADMINISTRACION/Documentos Actuales MD ABOGADOS". A diferencia de
// Siigo/Gastos (carpeta compartida por link), acá se resuelve por RUTA
// dentro del sitio raíz — ver DOCUMENTOS_CORPORATIVOS_RUTA/_TIPOS en
// config.js.
let driveIdRaizCache = null;
async function resolverDriveIdRaiz(config){
  if(driveIdRaizCache) return driveIdRaizCache;
  const siteId = await fetchRootSiteId(config);
  const drive = await graphFetch(`/sites/${siteId}/drive?$select=id`);
  driveIdRaizCache = drive.id;
  return driveIdRaizCache;
}

// Por cada tipo definido en config.js, busca en la carpeta el archivo cuyo
// nombre contenga alguna de sus pistas (normalizado: sin tildes, minúsculas)
// — nunca adivina: si ninguno calza, ese tipo queda con `archivo: null`
// ("no encontrado"), nunca se inventa un archivo al azar.
export async function listarDocumentosCorporativos(config, rutaRelativa, tipos){
  const driveId = await resolverDriveIdRaiz(config);
  const archivos = [];
  let url = `/drives/${driveId}/root:/${encodeURIComponent(rutaRelativa)}:/children?$select=id,name,webUrl,lastModifiedDateTime,file,@microsoft.graph.downloadUrl&$top=200`;
  while(url){
    const res = await graphFetch(url);
    archivos.push(...(res.value || []).filter(f => f.file));
    url = res["@odata.nextLink"] || null;
  }
  return tipos.map(tipo => {
    const hints = (tipo.hints||[]).map(h => normalize(h));
    const archivo = archivos.find(a => hints.some(h => normalize(a.name).includes(h))) || null;
    return { ...tipo, archivo };
  });
}

// Sube (o reemplaza, si ya existe un archivo con ese mismo nombre) un
// documento corporativo — pedido explícito del usuario 2026-09-11 ("sería
// más fácil subir al portal el documento y que se actualice solo", en vez
// de tener que ir a SharePoint a mano cada vez que un documento vence).
// `nombreArchivo` es el nombre real con el que queda guardado: si el tipo
// YA tenía un archivo encontrado, se sube con ESE MISMO nombre (reemplazo
// limpio, sin duplicar); si no existía ninguno todavía, se arma un nombre
// nuevo a partir de la etiqueta del tipo + la extensión real del archivo.
export async function subirDocumentoCorporativo(config, rutaRelativa, nombreArchivo, file){
  const driveId = await resolverDriveIdRaiz(config);
  const rutaCompleta = `${rutaRelativa}/${nombreArchivo}`;
  const buffer = await file.arrayBuffer();
  return graphFetch(`/drives/${driveId}/root:/${encodeURIComponent(rutaCompleta)}:/content`, {
    method: "PUT",
    headers: { "Content-Type": file.type || "application/octet-stream" },
    body: buffer,
  });
}

// Foto de cada colaborador para su correo de felicitación (2026-10-29, pedido del usuario): viven en SharePoint, en Documentos del sitio principal →
// «Lexara Abogados/fotos corporativa/fotos con Edicion/Fotos correo», una imagen por persona con su nombre de pila ("Daniel.jpg", "sergio.jpg"...).
// Se busca la del nombre de pila del colaborador (sin tildes ni mayúsculas); si no hay, devuelve null y el correo sale sin foto, nunca con otra.
export const RUTA_FOTOS_CORREO = 'Lexara Abogados/fotos corporativa/fotos con Edicion/Fotos correo';
let cacheFotosCorreo = null;
export async function descargarFotoColaborador(config, nombreCompleto){
  const pila = normalize(String(nombreCompleto || '').trim().split(/\s+/)[0] || '');
  if(!pila) return null;
  if(!cacheFotosCorreo){
    const siteId = await fetchSiteId(config);
    const res = await graphFetch(`/sites/${siteId}/drive/root:/${encodeURIComponent(RUTA_FOTOS_CORREO).replace(/%2F/g, '/')}:/children?$select=id,name,file&$top=200`);
    cacheFotosCorreo = { siteId, archivos: (res.value || []).filter(f => f.file && /\.(jpe?g|png|webp)$/i.test(f.name || '')) };
  }
  const item = cacheFotosCorreo.archivos.find(f => normalize(f.name.replace(/\.[^.]+$/, '')) === pila);
  if(!item) return null;
  const token = await getGraphToken();
  const res = await fetch(`https://graph.microsoft.com/v1.0/sites/${cacheFotosCorreo.siteId}/drive/items/${item.id}/content`, { headers: { Authorization: `Bearer ${token}` } });
  if(!res.ok) throw new Error(`No se pudo descargar la foto de ${nombreCompleto} (Graph ${res.status}).`);
  return res.blob();
}

// Contenido binario real de uno de estos archivos (para armar el ZIP o
// leerlo con extraerTextoPDF). Bug real 2026-09-11: la URL de descarga que
// ya trae el driveItem listado (@microsoft.graph.downloadUrl) es de corta
// duración — funcionaba bien al leer la Cámara de Comercio apenas se
// cargaba la lista, pero fallaba ("No se pudo obtener el contenido...") al
// descargar el ZIP un rato después, porque para entonces esa URL ya había
// vencido. Ahora se vuelve a pedir una URL de descarga FRESCA justo antes
// de cada descarga, en vez de confiar en la que quedó guardada del listado.
export async function descargarContenidoArchivo(config, driveItem){
  const driveId = await resolverDriveIdRaiz(config);
  const item = await graphFetch(`/drives/${driveId}/items/${driveItem.id}?$select=@microsoft.graph.downloadUrl`);
  const url = item?.["@microsoft.graph.downloadUrl"];
  if(!url) throw new Error(`No se pudo obtener el contenido de "${driveItem?.name || 'archivo'}".`);
  const res = await fetch(url);
  if(!res.ok) throw new Error(`No se pudo descargar "${driveItem.name}" (código ${res.status}).`);
  return res.arrayBuffer();
}

// Bug real 2026-09-01: el "webUrl" nativo de un archivo (la ruta completa,
// con todas las carpetas anidadas) fácilmente pasa de 255 caracteres una vez
// con los espacios codificados como %20 — y el límite clásico de SharePoint
// para la URL de una columna de Hipervínculo es justo 255. SharePoint lo
// rechaza con un Graph 400 "Invalid request" genérico, sin nombrar el campo
// (a diferencia de un Choice inválido, que sí lo nombra) — por eso costó
// tanto encontrarlo. Se pide en cambio un enlace de COMPARTIR (siempre
// corto, sin importar qué tan anidada esté la carpeta real) justo antes de
// guardarlo en el Soporte Factura/Pago — mismo mecanismo que ya usan los
// links fijos de la app (SIIGO_SHARE_URL, GASTOS_SOPORTES_SHARE_URL), solo
// que este se genera al vuelo para el archivo puntual que se elige.
// scope:"anonymous" (no "organization") — pedido explícito del usuario
// 2026-09-02: estos enlaces (Soporte Factura/Pago y la carpeta del mes en
// el HTML exportado) están pensados para mandárselos a alguien FUERA de la
// organización (ej. la contadora externa), así que cualquiera que lo
// reciba lo debe poder abrir sin iniciar sesión con una cuenta de MD
// Abogados — "organization" exigía justo eso, y por fuera del despacho
// nadie tiene una cuenta con la que entrar. Si en el tenant de SharePoint
// está desactivado "Cualquiera" en los ajustes de uso compartido, Graph
// rechaza esta llamada — hay que activarlo ahí para que esto funcione.
export async function crearLinkCompartidoSoporte(driveId, itemId){
  const res = await graphFetch(`/drives/${driveId}/items/${itemId}/createLink`, {
    method: "POST",
    body: JSON.stringify({ type: "view", scope: "anonymous" }),
  });
  return res.link.webUrl;
}
// Enlace de EDICIÓN, solo para cuentas de la organización (nadie de afuera
// puede editar) — usado para "Link Carpeta" cuando se elige a mano una
// carpeta en el explorador manual (ver ProcesoDrawer.jsx), mismo criterio
// que ya usa generarLinksCarpetaProceso para la búsqueda automática.
// 2026-11-23: «Link a la carpeta» ahora guarda la DIRECCIÓN DIRECTA de la carpeta en SharePoint (su webUrl) en vez de un enlace de compartir «organización/edición». Reporte real del usuario:
// el enlace de compartir de la organización daba «No tienes permiso para acceder a este elemento» al abrirlo (mientras el de lectura para el cliente sí abría). La dirección directa la abre cualquier
// persona del equipo con acceso al sitio, sin depender de con qué cuenta tenga iniciada la sesión el navegador. Si por algún motivo supera los 250 caracteres (la columna es de texto de 255),
// se usa el enlace de compartir como antes. Ojo: la dirección directa depende del nombre de la carpeta; si la renombran hay que volver a pulsar «Actualizar todos los links».
export async function crearLinkEdicionOrganizacion(driveId, itemId){
  try{
    const item = await graphFetch(`/drives/${driveId}/items/${itemId}?$select=webUrl`);
    if(item && item.webUrl && item.webUrl.length <= 250) return item.webUrl;
  }catch(err){ console.warn('No se pudo leer la dirección directa de la carpeta; se usa un enlace de compartir:', err); }
  const res = await graphFetch(`/drives/${driveId}/items/${itemId}/createLink`, {
    method: "POST",
    body: JSON.stringify({ type: "edit", scope: "organization" }),
  });
  return res.link.webUrl;
}

// Los Soporte Factura/Pago que ya se habían asociado ANTES de este cambio
// quedaron guardados con un enlace de scope "organization" (exige cuenta de
// MD Abogados) — pedido explícito del usuario 2026-09-02: en vez de tener
// que volver a elegir cada archivo a mano ("Quitar" + "Elegir…" de nuevo),
// esto renueva el enlace SIN perder de vista cuál era el archivo real: el
// propio enlace viejo sirve para resolverlo (mismo truco de
// resolverCarpetaGastosSoportes/resolverCarpetaSiigo: /shares/{id}/driveItem
// devuelve a qué archivo apunta cualquier link de compartir, incluido uno
// ya creado antes), y sobre ESE archivo se pide un enlace nuevo, esta vez
// anonymous. Devuelve la URL nueva (o la misma si por algo ya era pública).
export async function renovarLinkSoporteAnonimo(urlActual){
  const id = codificarUrlCompartida(urlActual);
  const item = await graphFetch(`/shares/${id}/driveItem?$select=id,parentReference`);
  return crearLinkCompartidoSoporte(item.parentReference.driveId, item.id);
}

// Enlace de SOLO LECTURA a la carpeta COMPLETA de un mes (no a un archivo
// suelto) — pedido explícito del usuario 2026-09-02, para el botón "Ver
// carpeta de soportes" del HTML exportado de Gastos: un solo enlace a toda
// la subcarpeta Año/Mes ("1 Soportes de gastos MD/{Año}/{Mes}"), para que
// quien reciba el HTML pueda ver TODOS los soportes de ese mes de una vez,
// sin depender de que cada fila tenga su Soporte Factura/Pago ya asociado.
// Mismo `crearLinkCompartidoSoporte` de arriba (type:"view" = solo lectura)
// — createLink de Graph funciona igual sobre una carpeta que sobre un
// archivo. Si la subcarpeta de ese mes todavía no existe (mes sin nada
// archivado todavía), devuelve null en vez de lanzar error.
export async function crearLinkCarpetaMesGastos(shareUrl, anio, mesIndex0){
  const mes = MESES_CARPETA_GASTOS[mesIndex0];
  if(!mes) return null;
  const carpeta = await resolverCarpetaGastosSoportes(shareUrl);
  const ruta = `${anio}/${mes}`;
  try{
    const item = await graphFetch(`/drives/${carpeta.driveId}/items/${carpeta.folderId}:/${encodeURIComponent(ruta)}`);
    return await crearLinkCompartidoSoporte(carpeta.driveId, item.id);
  }catch(err){
    if(/^Graph 404/.test(err.message||"")) return null;
    throw err;
  }
}

// =========================================================================
// "Buscar y vincular carpeta del proceso" (Link Carpetas / Link Cliente) —
// pedido explícito del usuario 2026-09-07. Ver RUTAS_CARPETAS_ENTIDAD en
// config.js para las rutas reales y la profundidad de carpetas por Entidad.
// =========================================================================

// Del número de radicado LARGO (23 dígitos) saca el "número corto"
// (YYYY-NNNNN), tomando los dígitos en las posiciones 13-16 (año) y 17-21
// (consecutivo) — confirmado por el usuario con 5 ejemplos reales:
// 25000232600020110057601 -> 2011-00576, 11001220500020230017101 -> 2023-00171,
// 11001334106820240026200 -> 2024-00262, 11001310500220170029800 -> 2017-00298,
// 11001333502820170045500 -> 2017-00455.
export function numeroCortoDeRadicadoLargo(numeroLargo){
  const digitos = String(numeroLargo||'').replace(/\D/g, '');
  if(digitos.length < 21) return null;
  return `${digitos.slice(12,16)}-${digitos.slice(16,21)}`;
}

// Saca todos los "números cortos" del No. completo + Histórico números
// completos de un proceso (varios números largos separados por espacios,
// mismo formato ya usado en revisionProcesos.js/splitNumeros) — sin duplicados.
export function numerosCortosDelProceso(proceso){
  const numerosLargos = [
    ...String(proceso?.NoCompleto||'').split(/\s+/),
    ...String(proceso?.HistoricoNumerosCompletos||'').split(/\s+/),
  ].map(s => s.trim()).filter(Boolean);
  const cortos = numerosLargos.map(numeroCortoDeRadicadoLargo).filter(Boolean);
  return Array.from(new Set(cortos));
}

// driveId de la biblioteca de documentos por defecto del sitio principal
// ("NuevosProcesosMD - Documentos" en la UI de SharePoint) — cacheado, no
// cambia en la sesión.
let driveIdPrincipalCache = null;
export async function resolverDriveIdPrincipal(config){
  if(driveIdPrincipalCache) return driveIdPrincipalCache;
  const siteId = await fetchSiteId(config);
  const drive = await graphFetch(`/sites/${siteId}/drive?$select=id`);
  driveIdPrincipalCache = drive.id;
  return driveIdPrincipalCache;
}

// Lista las SUBCARPETAS (no archivos) de una carpeta, dada por su ruta
// relativa a la raíz de la biblioteca — devuelve [] si la ruta no existe
// todavía (ej. una Entidad sin ninguna carpeta creada, como "Umd" hoy).
// 2026-11-23: (1) sigue las páginas de Graph (antes solo leía las primeras 200 carpetas: una Entidad con más carpetas dejaba procesos «sin coincidencia»); (2) memoria temporal
// opcional para el botón «Actualizar todos los links», que busca la carpeta de ~170 procesos y no debe volver a listar la misma carpeta de Entidad cada vez.
let cacheSubcarpetas = null;
export function iniciarCacheCarpetas(){ cacheSubcarpetas = new Map(); }
export function terminarCacheCarpetas(){ cacheSubcarpetas = null; }
async function listarSubcarpetas(driveId, rutaRelativa){
  const clave = driveId + '|' + rutaRelativa;
  if(cacheSubcarpetas && cacheSubcarpetas.has(clave)) return cacheSubcarpetas.get(clave);
  const carpetas = [];
  try{
    let url = `/drives/${driveId}/root:/${encodeURIComponent(rutaRelativa)}:/children?$select=id,name,folder&$top=200`;
    while(url){
      const res = await graphFetch(url);
      (res.value||[]).forEach(it => { if(it.folder) carpetas.push(it); });
      url = res['@odata.nextLink'] || null;
    }
  }catch(err){
    if(!/^Graph 404/.test(err.message||"")) throw err;   // ruta que todavía no existe: se devuelve lo que haya (nada)
  }
  if(cacheSubcarpetas) cacheSubcarpetas.set(clave, carpetas);
  return carpetas;
}
// Igual que listarSubcarpetas pero trae TAMBIÉN archivos — usado por el
// explorador manual (ver "Buscar manualmente" en ProcesoDrawer.jsx): a
// diferencia de la búsqueda automática (que solo le interesan carpetas de
// proceso por número corto), acá la persona puede terminar eligiendo un
// archivo suelto (ej. el contrato) igual que en la carpeta de un proceso.
export async function listarContenidoRuta(driveId, rutaRelativa){
  try{
    const res = await graphFetch(`/drives/${driveId}/root:/${encodeURIComponent(rutaRelativa)}:/children?$select=id,name,file,folder&$top=200`);
    return res.value || [];
  }catch(err){
    if(/^Graph 404/.test(err.message||"")) return [];
    throw err;
  }
}

// "GRUPO COLMEDICA" es un solo valor de Entidad que en realidad cubre 3
// compañías/carpetas distintas (Aliansalud/Colmédica/Umd) — el campo
// Entidad NO alcanza para elegir cuál, hay que fijarse en el Cliente real
// del proceso. Bug real reportado 2026-09-10: proceso 2017-00455
// (Cliente "ALIANSALUD ENTIDAD PROMOTORA DE SALUD S.A.", Entidad "GRUPO
// COLMEDICA") nunca se encontraba porque siempre buscaba en la subcarpeta
// de Colmédica, sin importar cuál fuera el Cliente real. Por defecto (si
// el Cliente no menciona ninguna de las 3) sigue cayendo en Colmédica,
// igual que antes.
function rutaGrupoColmedicaPorCliente(rutasEntidad, proceso){
  const clienteNorm = normalize(proceso?.Cliente||'');
  if(clienteNorm.includes(normalize('Aliansalud'))) return rutasEntidad.ALIANSALUD?.ruta;
  if(clienteNorm.includes(normalize('Umd')) || clienteNorm.includes(normalize('Unidad Medica'))) return rutasEntidad.UMD?.ruta;
  return rutasEntidad['GRUPO COLMEDICA']?.ruta;
}

// Resuelve solo la RUTA de carpetas de la Entidad de un proceso (sin listar
// nada todavía) — misma regla que usa buscarCarpetaDelProceso: si la
// Entidad está en la tabla RUTAS_CARPETAS_ENTIDAD usa esa ruta fija (con el
// caso especial de Grupo Colmédica de arriba), si no prueba
// "Procesos/{Entidad}". Se separó en su propia función para reutilizarla
// también en el explorador manual (que no hace ninguna búsqueda por número
// corto, solo necesita saber POR DÓNDE empezar a mostrar carpetas).
// Devuelve null si el proceso no tiene Entidad.
export function rutaEntidadDeProceso(rutasEntidad, proceso){
  const entidadTexto = String(proceso?.Entidad||'').trim();
  if(!entidadTexto) return null;
  const entidadNorm = normalize(entidadTexto);
  if(entidadNorm === normalize('GRUPO COLMEDICA')) return rutaGrupoColmedicaPorCliente(rutasEntidad, proceso);
  const entradaRuta = Object.entries(rutasEntidad||{}).find(([k]) => normalize(k) === entidadNorm);
  return entradaRuta ? entradaRuta[1].ruta : `Procesos/${entidadTexto}`;
}

// Distintos guiones "parecidos" que pueden colarse en el Radicado o en el
// nombre de la carpeta (guion medio Unicode, guion largo, signo menos) en
// vez del guion normal del teclado — normaliza los dos lados de la
// comparación para no fallar por una diferencia invisible a simple vista.
function normalizarGuion(s){
  return String(s||'').replace(/[‐-―−]/g, '-');
}

// Cuenta cuántos de `numerosCortos` aparecen como token exacto en el nombre
// de una carpeta (el nombre trae uno o más números cortos separados por
// espacio, ej. "2011-00576 2017-00298 2020-00171").
function coincidenciasEnNombre(nombreCarpeta, numerosCortos){
  const tokens = normalizarGuion(nombreCarpeta).split(/\s+/).filter(Boolean);
  return numerosCortos.filter(n => tokens.includes(n)).length;
}

// El campo "Radicado" (Numero_Corto) del proceso YA viene escrito en
// SharePoint en formato corto "YYYY-NNNNN" — a diferencia de los números
// cortos que se DERIVAN del Histórico (que pueden traer radicados de casos
// relacionados pero distintos, ej. una tutela o un recurso, cuya carpeta NO
// es la de este proceso), este es el número corto propio y confiable del
// proceso. Se valida el formato antes de usarlo como criterio "fuerte" de
// coincidencia (si el campo no está en ese formato, se ignora).
function radicadoCortoPropio(proceso){
  const v = normalizarGuion(String(proceso?.Radicado||'').trim());
  return /^\d{4}-\d{2,6}$/.test(v) ? v : null;
}

// Busca la carpeta real del proceso (por Entidad + número(s) corto(s)),
// bajando 1 o 2 niveles según RUTAS_CARPETAS_ENTIDAD (2 niveles para Grupo
// Colmédica: Entidad -> Cliente -> carpetas de proceso).
// Si la Entidad no está en esa tabla, se prueba la ruta genérica
// "Procesos/{Entidad}" (profundidad 1) antes de rendirse — pedido explícito
// del usuario 2026-09-07 ("entidad es el campo de la lista proceso
// judiciales... así mismo estas organizadas las carpetas con el mismo
// nombre de la entidad"), confirmado con una captura real de la carpeta
// "Procesos" mostrando ~20 carpetas, una por cada Entidad real usada en
// Procesos Judiciales (Particulares, CAXDAC, Coomeva, Sion, ... además de
// las 8 ya confirmadas a mano). Algunas de esas carpetas son de clientes
// que NO tienen procesos judiciales (son asesoría u otro tipo de labor) —
// no importa, simplemente no habrá ninguna carpeta de proceso adentro que
// coincida por número corto, y esta función responde 'sin-coincidencia'
// igual que para cualquier otro proceso sin carpeta real.
// Caso real reportado 2026-09-07 (proceso 2015-00150, SOS): el Histórico
// traía DOS números completos — uno de este mismo proceso y otro de un caso
// relacionado distinto (2015-00396) — y la carpeta real solo tiene el
// número de ESTE proceso en su nombre. Exigir "mínimo 2 coincidencias"
// siempre que el Histórico trajera 2+ números (regla anterior) descartaba
// la carpeta correcta por no traer también el número del caso relacionado.
// Se prueba PRIMERO el Radicado propio del proceso (ver radicadoCortoPropio
// arriba) — si una sola carpeta lo trae en el nombre, esa es la respuesta.
// Solo si el Radicado no sirve (vacío/formato raro, o no aparece en ninguna
// carpeta) se cae al criterio por números del Histórico — 2026-09-08: ya NO
// exige mínimo 2 coincidencias (casos reales Famisanar 2019-00856 / SOS
// 2019-00559 seguían fallando con esa regla: la carpeta real solo trae UNO
// de los números del Histórico), basta con 1 sola coincidencia; si 2+
// carpetas distintas empatan en el máximo, se avisa 'ambiguo' en vez de
// adivinar. Devuelve:
//  - {status:'sin-ruta'}: el proceso no tiene Entidad (campo vacío) — no hay
//    ni siquiera un nombre de carpeta genérico que probar.
//  - {status:'sin-numero'}: el proceso no tiene ningún número corto que buscar
//    (Radicado/No. completo/Histórico vacíos, o ningún número de 21+ dígitos).
//  - {status:'sin-coincidencia', ruta, buscados, encontradas}: no se
//    encontró ninguna carpeta que coincida — trae la ruta probada, los
//    números buscados y los nombres de carpeta que SÍ hay ahí, para
//    diagnosticar sin adivinar (¿ruta equivocada? ¿Radicado mal escrito?
//    ¿la carpeta de verdad no existe?).
//  - {status:'ambiguo', candidatas:[...]}: 2 o más carpetas empatadas en el
//    máximo de coincidencias — no se puede elegir sola, hay que decidir a mano.
//  - {status:'ok', driveId, itemId, nombre}: única mejor coincidencia.
export async function buscarCarpetaDelProceso(config, rutasEntidad, proceso){
  const ruta = rutaEntidadDeProceso(rutasEntidad, proceso);
  if(!ruta) return { status:'sin-ruta' };
  const entidadNorm = normalize(String(proceso?.Entidad||'').trim());
  const entradaRuta = Object.entries(rutasEntidad||{}).find(([k]) => normalize(k) === entidadNorm);
  const profundidad = entradaRuta ? entradaRuta[1].profundidad : 1;

  const radicadoPropio = radicadoCortoPropio(proceso);
  const numerosCortos = numerosCortosDelProceso(proceso);
  if(!radicadoPropio && !numerosCortos.length) return { status:'sin-numero' };

  const driveId = await resolverDriveIdPrincipal(config);
  const nivel1 = await listarSubcarpetas(driveId, ruta);

  async function candidatasConCoincidencias(numeros){
    let candidatas = [];
    if(profundidad === 1){
      candidatas = nivel1.map(f => ({ ...f, coincidencias: coincidenciasEnNombre(f.name, numeros) }));
      // Cuando un proceso termina, su carpeta se mueve a «Procesos terminados» dentro de la carpeta de la entidad (p. ej. …/Grupo Colmedica/Aliansalud/Procesos terminados/2020-00044) (2026-12-09, pedido del usuario):
      // también se buscan ahí, para que el buscador de links y «Actualizar todos los links» encuentren esas carpetas y no dejen el link roto.
      for(const t of nivel1.filter(f => /^(procesos )?terminados?$/.test(normalize(f.name)))){
        const dentro = await listarSubcarpetas(driveId, `${ruta}/${t.name}`);
        dentro.forEach(f => candidatas.push({ ...f, coincidencias: coincidenciasEnNombre(f.name, numeros), enTerminados: true }));
      }
    } else {
      // profundidad 2: nivel1 son carpetas de Cliente, hay que bajar una vez más.
      for(const carpetaCliente of nivel1){
        const nivel2 = await listarSubcarpetas(driveId, `${ruta}/${carpetaCliente.name}`);
        nivel2.forEach(f => candidatas.push({ ...f, coincidencias: coincidenciasEnNombre(f.name, numeros) }));
      }
    }
    return candidatas;
  }

  if(radicadoPropio){
    const candidatasRadicado = await candidatasConCoincidencias([radicadoPropio]);
    const conCoincidenciaRadicado = candidatasRadicado.filter(f => f.coincidencias > 0);
    if(conCoincidenciaRadicado.length === 1){
      return { status:'ok', driveId, itemId: conCoincidenciaRadicado[0].id, nombre: conCoincidenciaRadicado[0].name };
    }
    if(conCoincidenciaRadicado.length > 1){
      return { status:'ambiguo', candidatas: conCoincidenciaRadicado.map(f => f.name) };
    }
  }

  if(!numerosCortos.length) return { status:'sin-numero' };
  // Caso real reportado 2026-09-08 (Famisanar 2019-00856, SOS 2019-00559):
  // el Radicado propio no encontró nada (por el motivo que sea — no se
  // pudo confirmar cuál sin ver el dato real en SharePoint) y la regla
  // vieja de "mínimo 2 coincidencias del Histórico" seguía descartando la
  // carpeta correcta, que solo trae UNO de los números del Histórico. Ya
  // no se exige mínimo 2 — una sola coincidencia basta para ser candidata;
  // si 2+ carpetas distintas empatan en el máximo, sigue devolviendo
  // 'ambiguo' en vez de adivinar cuál es.
  const candidatas = await candidatasConCoincidencias(numerosCortos);
  const conCoincidencia = candidatas.filter(f => f.coincidencias > 0);
  if(!conCoincidencia.length){
    // Diagnóstico para el mensaje de error — qué se buscó y qué SÍ hay en
    // esa carpeta de Entidad, para no tener que adivinar a ciegas si el
    // problema es la ruta, el formato del Radicado, o que la carpeta no existe.
    return {
      status:'sin-coincidencia', ruta,
      buscados: Array.from(new Set([radicadoPropio, ...numerosCortos].filter(Boolean))),
      encontradas: candidatas.map(f => f.name),
    };
  }
  const maxCoincidencias = Math.max(...conCoincidencia.map(f => f.coincidencias));
  const mejores = conCoincidencia.filter(f => f.coincidencias === maxCoincidencias);
  if(mejores.length > 1) return { status:'ambiguo', candidatas: mejores.map(f => f.name) };
  return { status:'ok', driveId, itemId: mejores[0].id, nombre: mejores[0].name };
}

// Genera los 2 enlaces a partir del resultado de buscarCarpetaDelProceso —
// pedido explícito del usuario 2026-09-07: "Link Carpeta solo entremos
// nosotros de la organización" (edición, scope organization — nadie de
// afuera puede editar la carpeta real de un cliente) / "Link lectura para
// compartir con el cliente" (solo lectura, scope anonymous — el cliente lo
// abre sin necesitar cuenta de MD Abogados).
export async function generarLinksCarpetaProceso(config, rutasEntidad, proceso){
  const encontrado = await buscarCarpetaDelProceso(config, rutasEntidad, proceso);
  if(encontrado.status !== 'ok') return encontrado;
  const [linkCarpeta, linkCliente] = await Promise.all([
    crearLinkEdicionOrganizacion(encontrado.driveId, encontrado.itemId),
    graphFetch(`/drives/${encontrado.driveId}/items/${encontrado.itemId}/createLink`, {
      method:"POST", body: JSON.stringify({ type:"view", scope:"anonymous" }),
    }).then(r => r.link.webUrl),
  ]);
  return { status:'ok', nombreCarpeta: encontrado.nombre, linkCarpeta, linkCliente };
}

// «Carpeta del proceso nuevo» (2026-11-27, pedido del usuario): al crear un proceso se crea en SharePoint (NuevosProcesosMD → Documentos → Procesos) la carpeta de la ENTIDAD (si falta), dentro la del
// NÚMERO CORTO del proceso y dentro la estructura estándar de subcarpetas. Antes de crear se VERIFICA si ya existe (misma búsqueda por número corto de «Buscar y vincular carpeta»): si existe, no se crea
// ni se toca nada. Nunca renombra, mueve ni borra. La lista de subcarpetas vive aquí, en un solo sitio (los nombres son los de la captura que mandó el usuario, incluido «4 .Digitales»).
export const SUBCARPETAS_PROCESO_NUEVO = ['0. Contrato', '1. Escritos', '2. Poder', '3. Pruebas', '4 .Digitales'];
async function carpetaPorNombre(driveId, padreId, nombre){
  try{ const r = await graphFetch('/drives/' + driveId + '/items/' + padreId + ':/' + encodeURIComponent(nombre) + '?$select=id,folder,webUrl'); return r && r.folder ? r : null; }
  catch(err){ if(/^Graph 404/.test(err.message || '')) return null; throw err; }
}
async function asegurarCarpetaConInfo(driveId, padreId, nombre){
  const hay = await carpetaPorNombre(driveId, padreId, nombre);
  if(hay) return { id: hay.id, webUrl: hay.webUrl || '', creada: false };
  try{
    const n = await graphFetch('/drives/' + driveId + '/items/' + padreId + '/children', { method: 'POST', body: JSON.stringify({ name: nombre, folder: {}, '@microsoft.graph.conflictBehavior': 'fail' }) });
    return { id: n.id, webUrl: n.webUrl || '', creada: true };
  }catch(err){
    if(/^Graph 409/.test(err.message || '')){ const r = await carpetaPorNombre(driveId, padreId, nombre); if(r) return { id: r.id, webUrl: r.webUrl || '', creada: false }; }   // la creó otra persona al mismo tiempo
    throw err;
  }
}
/**
 * Asegura la carpeta de un proceso. Devuelve { status, … }:
 *  'sin-entidad' | 'sin-numero'  → no se creó nada (falta el dato);
 *  'ya-existia' { nombre } / 'ya-existia-varias' { candidatas } → ya hay carpeta para ese número corto: no se tocó nada;
 *  'creada' { ruta, webUrl, entidadCreada, subcarpetas: [..creadas] }.
 */
export async function asegurarCarpetaDelProceso(config, rutasEntidad, proceso, opciones = {}){
  const ruta = rutaEntidadDeProceso(rutasEntidad, proceso);
  if(!ruta) return { status: 'sin-entidad' };
  const numero = radicadoCortoPropio(proceso);
  if(!numero) return { status: 'sin-numero' };
  const existente = await buscarCarpetaDelProceso(config, rutasEntidad, proceso);
  if(existente.status === 'ok'){
    // La carpeta ya estaba: no se toca nada, salvo copiar la propuesta a su «0. Contrato» si hay una y la carpeta lo tiene.
    let copia = null;
    if(opciones.propuesta){
      try{
        const hijos = await listarHijos(existente.driveId, existente.itemId);
        const contrato = hijos.find(h => h.folder && /^\s*0[\s.\-_]*contrato/i.test(h.name || ''));
        if(contrato){ await copiarPropuestaACarpeta(opciones.propuesta, existente.driveId, contrato.id); copia = { estado: 'copiada', carpeta: contrato.name }; }
        else copia = { estado: 'sin-carpeta-contrato' };
      }catch(err){ copia = { estado: 'error', mensaje: err.message }; }
    }
    return { status: 'ya-existia', nombre: existente.nombre, copia };
  }
  if(existente.status === 'ambiguo') return { status: 'ya-existia-varias', candidatas: existente.candidatas };
  const driveId = await resolverDriveIdPrincipal(config);
  let padre = (await graphFetch('/drives/' + driveId + '/root?$select=id')).id;
  let entidadCreada = false;
  for(const segmento of ruta.split('/').filter(Boolean)){
    const c = await asegurarCarpetaConInfo(driveId, padre, segmento);
    if(c.creada && segmento !== 'Procesos') entidadCreada = true;
    padre = c.id;
  }
  const carpeta = await asegurarCarpetaConInfo(driveId, padre, numero);
  const subcarpetas = []; let contratoId = '';
  for(const nombre of SUBCARPETAS_PROCESO_NUEVO){
    const s = await asegurarCarpetaConInfo(driveId, carpeta.id, nombre);
    if(s.creada) subcarpetas.push(nombre);
    if(!contratoId) contratoId = s.id;   // la primera es «0. Contrato»
  }
  if(cacheSubcarpetas) cacheSubcarpetas.clear();
  let copia = null;
  if(opciones.propuesta){
    try{ await copiarPropuestaACarpeta(opciones.propuesta, driveId, contratoId); copia = { estado: 'copiada', carpeta: SUBCARPETAS_PROCESO_NUEVO[0] }; }
    catch(err){ copia = { estado: 'error', mensaje: err.message }; }
  }
  return { status: 'creada', ruta: ruta + '/' + numero, webUrl: carpeta.webUrl, entidadCreada, subcarpetas, yaTeniaCarpeta: !carpeta.creada, copia };
}

// Guarda una pieza procesal (el auto, un memorial…) en la subcarpeta de DIGITALES de la carpeta del proceso en SharePoint (2026-11-30, pedido del usuario): se llama «AAAA-MM-DD Nombre de la pieza.ext»
// (la fecha primero, para que la carpeta quede en orden cronológico). Usa la carpeta que ya resuelve buscarCarpetaDelProceso; si el proceso no tiene la subcarpeta de Digitales (con cualquier variante de
// «4 .Digitales» / «4. Digitales»), la crea con el nombre estándar. NUNCA reemplaza un archivo: si ya existe uno con ese nombre, no lo toca y avisa.
// → { nombre, webUrl, carpeta, yaExistia }
export async function guardarPiezaEnDigitales(config, rutasEntidad, proceso, { fechaISO, nombrePieza, archivo }){
  if(!archivo) throw new Error('Falta el archivo.');
  const enc = await buscarCarpetaDelProceso(config, rutasEntidad, proceso);
  if(enc.status === 'sin-ruta') throw new Error('Este proceso no tiene una carpeta de Entidad configurada (Procesos / ' + (proceso && proceso.Entidad || '—') + ').');
  if(enc.status === 'sin-numero') throw new Error('El proceso no tiene número corto para ubicar su carpeta.');
  if(enc.status !== 'ok') throw new Error('No encontré la carpeta de este proceso en SharePoint (búsqueda por número corto). Vincule primero la carpeta en Datos generales.');
  const driveId = enc.driveId;
  const hijos = await listarHijos(driveId, enc.itemId);
  let digitales = hijos.find(h => h.folder && /^4\s*[.\-]?\s*digitales?$/i.test(String(h.name || '').trim()));
  if(!digitales){
    const nueva = await asegurarCarpetaConInfo(driveId, enc.itemId, SUBCARPETAS_PROCESO_NUEVO[SUBCARPETAS_PROCESO_NUEVO.length - 1]);
    digitales = { id: nueva.id, name: SUBCARPETAS_PROCESO_NUEVO[SUBCARPETAS_PROCESO_NUEVO.length - 1], webUrl: nueva.webUrl };
  }
  const m = /\.([A-Za-z0-9]{1,6})$/.exec(String(archivo.name || ''));
  const ext = m ? '.' + m[1].toLowerCase() : '';
  const f = /^\d{4}-\d{2}-\d{2}/.test(String(fechaISO || '')) ? String(fechaISO).slice(0, 10) : '';
  const base = nombreArchivoSeguroOneDrive([f, String(nombrePieza || '').replace(/\.[A-Za-z0-9]{1,6}$/, '')].filter(Boolean).join(' ')).slice(0, 150) || 'Pieza procesal';
  const nombre = base + ext;
  const existentes = await listarHijos(driveId, digitales.id);
  const igual = existentes.find(h => h.file && String(h.name).toLowerCase() === nombre.toLowerCase());
  if(igual) return { nombre, webUrl: igual.webUrl || '', carpeta: digitales.name, yaExistia: true };
  const res = await subirContenido(driveId, digitales.id, nombre, archivo, archivo.type || 'application/octet-stream', 'fail');
  if(res.status === 409) return { nombre, webUrl: '', carpeta: digitales.name, yaExistia: true };
  if(!res.ok) throw new Error('Graph ' + res.status + ' al guardar el archivo: ' + (await res.text()).substring(0, 200));
  const item = await res.json();
  return { nombre, webUrl: item.webUrl || '', carpeta: digitales.name, yaExistia: false };
}

// Lista TODOS los hijos (archivos y carpetas) de un ítem ya resuelto por id
// — a diferencia de listarSubcarpetas (que filtra solo carpetas y busca por
// ruta), esto busca por id y no descarta archivos, porque "Contrato" o
// "Propuesta" adentro de la carpeta del proceso puede ser cualquiera de los 2.
export async function listarHijos(driveId, itemId){
  const res = await graphFetch(`/drives/${driveId}/items/${itemId}/children?$select=id,name,file,folder,size,webUrl&$top=200`);
  return res.value || [];
}

// "Buscar último Word" en Procesos judiciales — pedido explícito del
// usuario 2026-09-10: busca DENTRO de la carpeta de "Link Carpeta" (mismo
// enlace ya guardado, resuelto de vuelta a su driveId/itemId real igual que
// resolverCarpetaSiigo/resolverCarpetaGastosSoportes) el archivo Word
// (.doc/.docx) modificado o creado MÁS RECIENTE, y devuelve su enlace para
// abrirlo directo.
// Corregido 2026-09-11 (bug real reportado): antes solo miraba el primer
// nivel de la carpeta del proceso, pero los Word reales suelen estar
// adentro de una subcarpeta (ej. ".../2025-01001/Escritos/...") — ahora
// entra recursivamente a TODAS las subcarpetas, sin importar cuán adentro
// estén, y compara la fecha de TODOS los Word encontrados en cualquier
// nivel. Tope de seguridad de 500 archivos/carpetas revisados, contra una
// carpeta de proceso descontrolada con miles de items.
// Nota sobre "modificado o creado": lastModifiedDateTime YA cubre los dos
// casos — un archivo recién creado nace con lastModifiedDateTime igual a
// su creación, y cualquier edición posterior lo actualiza; no hace falta
// comparar aparte contra createdDateTime.
const TOPE_ITEMS_BUSQUEDA_WORD = 500;
export async function ultimoWordEnCarpeta(linkCarpeta){
  const url = String(linkCarpeta||'').trim();
  if(!url) return null;
  const id = codificarUrlCompartida(url);
  const item = await graphFetch(`/shares/${id}/driveItem?$select=id,parentReference`);
  const driveId = item.parentReference.driveId;
  const wordDocs = [];
  let itemsRevisados = 0;
  async function recorrer(itemId){
    if(itemsRevisados >= TOPE_ITEMS_BUSQUEDA_WORD) return;
    const res = await graphFetch(`/drives/${driveId}/items/${itemId}/children?$select=id,name,file,folder,webUrl,lastModifiedDateTime&$top=200`);
    for(const it of res.value||[]){
      if(itemsRevisados >= TOPE_ITEMS_BUSQUEDA_WORD) return;
      itemsRevisados++;
      if(it.folder) await recorrer(it.id);
      else if(it.file && /\.docx?$/i.test(it.name||'')) wordDocs.push(it);
    }
  }
  await recorrer(item.id);
  if(!wordDocs.length) return null;
  wordDocs.sort((a,b) => new Date(b.lastModifiedDateTime) - new Date(a.lastModifiedDateTime));
  return wordDocs[0];
}

// =========================================================================
// "Crear link para compartir" (Informes) — explorador genérico de
// SharePoint. Ver SITIOS_EXPLORADOR en config.js.
// =========================================================================

// Resuelve el siteId de una entrada de SITIOS_EXPLORADOR (mismo criterio
// que siteIdForList en useLexaraApp.js, pero acá vive en graph.js porque
// no depende de ninguna lista configurada).
export async function resolverSiteIdExplorador(config, sitio){
  if(sitio.useRootSite) return fetchRootSiteId(config);
  if(sitio.sitePathKey) return fetchSiteId(config, config[sitio.sitePathKey]);
  return fetchSiteId(config, sitio.sitePath || undefined);
}

// Lista las bibliotecas de documentos (drives) de un sitio — normalmente
// una sola ("Documentos"), pero un sitio puede tener más de una.
export async function listarDrivesDeSitio(config, sitio){
  const siteId = await resolverSiteIdExplorador(config, sitio);
  const res = await graphFetch(`/sites/${siteId}/drives?$select=id,name`);
  return res.value || [];
}

// Hijos de la RAÍZ de una biblioteca (no hay itemId todavía en ese punto,
// a diferencia de listarHijos que ya resuelve un ítem puntual).
export async function listarHijosRaizDrive(driveId){
  const res = await graphFetch(`/drives/${driveId}/root/children?$select=id,name,file,folder&$top=200`);
  return res.value || [];
}

// Busca "Link de Contrato" DENTRO de la misma carpeta que ya resuelve
// buscarCarpetaDelProceso (por número corto) — pedido explícito del usuario
// 2026-09-07: la carpeta centralizada "CONTRATOS/{Entidad}" que se probó
// primero resultó no tener ningún dato en común con el proceso (ni número
// corto ni el campo Contrato), así que se descartó; en su lugar se busca un
// archivo o carpeta llamado "Contrato"/"Propuesta" adentro de la carpeta
// del proceso, y si no hay, por el número de Contrato del proceso.
export async function buscarContratoDelProceso(config, rutasEntidad, proceso){
  const carpeta = await buscarCarpetaDelProceso(config, rutasEntidad, proceso);
  if(carpeta.status !== 'ok') return carpeta;
  const hijos = await listarHijos(carpeta.driveId, carpeta.itemId);
  let candidatos = hijos.filter(h => /contrato|propuesta/i.test(h.name));
  if(!candidatos.length && proceso?.NumeroContrato){
    const num = normalize(proceso.NumeroContrato);
    candidatos = hijos.filter(h => normalize(h.name).includes(num));
  }
  if(!candidatos.length) return { status:'sin-coincidencia' };
  if(candidatos.length > 1) return { status:'ambiguo', candidatas: candidatos.map(h => h.name) };
  return { status:'ok', driveId: carpeta.driveId, itemId: candidatos[0].id, nombre: candidatos[0].name };
}

// Enlace de solo lectura para Link de Contrato — mismo criterio que Link
// Cliente (view/anonymous), pedido explícito del usuario ("Link contrato es
// de solo lectura").
/** Enlace (webUrl, el de SharePoint) del documento del contrato que está en la carpeta del proceso, SIN crear ningún enlace compartido nuevo; '' si no se encuentra. */
export async function webUrlContratoDelProceso(config, rutasEntidad, proceso){
  try{
    const e = await buscarContratoDelProceso(config, rutasEntidad, proceso);
    if(e.status !== 'ok') return '';
    const it = await graphFetch('/drives/' + e.driveId + '/items/' + e.itemId + '?$select=webUrl');
    return (it && it.webUrl) || '';
  }catch(err){ return ''; }
}
/** webUrl de un archivo de SharePoint por su driveId e id (para las piezas validadas que se guardaron sin el enlace); '' si no se pudo. */
export async function webUrlDeArchivo(driveId, id){
  try{ const it = await graphFetch('/drives/' + driveId + '/items/' + id + '?$select=webUrl'); return (it && it.webUrl) || ''; }catch(err){ return ''; }
}
export async function generarLinkContratoProceso(config, rutasEntidad, proceso){
  const encontrado = await buscarContratoDelProceso(config, rutasEntidad, proceso);
  if(encontrado.status !== 'ok') return encontrado;
  const res = await graphFetch(`/drives/${encontrado.driveId}/items/${encontrado.itemId}/createLink`, {
    method:"POST", body: JSON.stringify({ type:"view", scope:"anonymous" }),
  });
  return { status:'ok', nombre: encontrado.nombre, link: res.link.webUrl };
}

// Dia/Mes/Año son los campos que se digitan; Fecha se guarda concatenándolos
// y dándoles formato de fecha (no se digita directamente).
export function fechaFromPartes(dia, mes, anio){
  if(!dia || !mes || !anio) return "";
  return `${String(anio).padStart(4,'0')}-${String(mes).padStart(2,'0')}-${String(dia).padStart(2,'0')}`;
}
// SharePoint devuelve columnas numéricas (Cantidad, Valor unitario, Total, IVA...)
// unas veces como número (p.ej. 1471348.75) y otras como texto en formato
// colombiano (p.ej. "1.471.348,75"). Antes se trataba todo como texto colombiano,
// lo que le borraba el punto decimal a un número real y lo inflaba x100.
export function parseMonto(val){
  if(val==null || val==="") return 0;
  if(typeof val === "number") return val;
  const str = String(val).trim();
  if(str.includes(",")){
    // Formato colombiano: punto = miles, coma = decimal.
    const n = parseFloat(str.replace(/\./g,"").replace(",","."));
    return isNaN(n) ? 0 : n;
  }
  const partes = str.split(".");
  // Sin coma: si hay un solo punto y quedan 1-2 dígitos después (p.ej. "1471348.75"),
  // es un decimal normal — se respeta. Si hay varios puntos o el último grupo tiene
  // más de 2 dígitos (p.ej. "1.471.348"), son separadores de miles — se quitan.
  const esDecimalSimple = partes.length===2 && partes[1].length<=2;
  const limpio = esDecimalSimple ? str : str.replace(/\./g,"");
  const n = parseFloat(limpio);
  return isNaN(n) ? 0 : n;
}

// Cruce REAL de "Valores Entidad" — corregido 2026-08-29, confirmado por el
// usuario con una captura real de la lista: el valor de una tutela NO
// depende solo de su Entidad (como se asumía antes) — depende de
// **Entidad + Cliente + Tipo** (Tipo == Tipo Respuesta de la tutela). La
// lista real tiene una fila distinta por cada combinación de esas 3 cosas
// (ej. GRUPO COLMEDICA + "COLMEDICA MEDICINA PREPAGADA S.A." + "TUTELA" da
// un valor; la misma Entidad+Cliente pero Tipo "IMPUGNACION" da OTRO
// distinto). Buscar solo por Entidad (como hacía antes toda la app) daba
// el MISMO valor sin importar Cliente/Tipo — una diferencia real de casi
// $6.000.000 en un solo mes, confirmada comparando contra un Excel de
// referencia del usuario. Un solo lugar compartido — usado por
// informeTutelas.js, informeAbogadosTutelas.js, informeClientesTutelas.js
// y ordenesComprasColmedica.js.
//
// 2026-10-05, bug real reportado por el usuario (Excel de Órdenes Colmédica
// con una tutela CORRECION de Aliansalud en $0,00 aunque sí tenía valor): el
// cruce era una igualdad EXACTA letra por letra de los 3 campos, así que
// cualquier diferencia mínima entre la tutela y la fila de "Valores Entidad"
// (un espacio de más, mayúsculas, una tilde, "CORRECION" vs "CORRECCION")
// daba null y el valor quedaba en $0 sin avisar. Ahora se compara ignorando
// mayúsculas/tildes/espacios/puntuación, y el Tipo además tolera letras
// dobles ("CORRECION" == "CORRECCION"). Ver `valoresEntidadFaltantes` para
// avisar cuando de verdad no existe la fila.
function claveValorEntidad(s){
  return normalize(String(s ?? "")).replace(/[^a-z0-9]/g, "");
}
function claveTipoValorEntidad(s){
  return claveValorEntidad(s).replace(/(.)\1+/g, "$1");
}
const indicesValoresEntidad = new WeakMap();
function indiceValoresEntidad(valoresEntidad){
  let indice = indicesValoresEntidad.get(valoresEntidad);
  if(!indice || indice.size > valoresEntidad.length){
    indice = new Map();
    valoresEntidad.forEach(v => {
      const k = `${claveValorEntidad(v.Entidad)}|${claveValorEntidad(v.Cliente)}|${claveTipoValorEntidad(v.Tipo)}`;
      if(!indice.has(k)) indice.set(k, v); // igual que .find: gana la primera fila
    });
    indicesValoresEntidad.set(valoresEntidad, indice);
  }
  return indice;
}
export function buscarValorEntidad(valoresEntidad, entidad, cliente, tipoRespuesta){
  if(!Array.isArray(valoresEntidad) || !valoresEntidad.length) return null;
  const k = `${claveValorEntidad(entidad)}|${claveValorEntidad(cliente)}|${claveTipoValorEntidad(tipoRespuesta)}`;
  return indiceValoresEntidad(valoresEntidad).get(k) || null;
}

// Combinaciones Entidad + Cliente + Tipo de estas tutelas que NO tienen un
// valor real en "Valores Entidad" (no existe la fila, o existe pero con el
// valor vacío/0) — por eso salen en $0 en los informes y órdenes. Una fila
// por combinación, con cuántas tutelas afecta.
export function valoresEntidadFaltantes(tutelas, valoresEntidad){
  const mapa = new Map();
  (tutelas||[]).forEach(t => {
    const fila = buscarValorEntidad(valoresEntidad, t.Entidad, t.Cliente, t.TipoRespuesta);
    if(fila && parseMonto(fila.ValorEntidad) > 0) return;
    const entidad = String(t.Entidad||"").trim(), cliente = String(t.Cliente||"").trim(), tipo = String(t.TipoRespuesta||"").trim();
    const k = `${entidad}|${cliente}|${tipo}`;
    if(!mapa.has(k)) mapa.set(k, { entidad, cliente, tipo, cantidad: 0, sinFila: !fila });
    mapa.get(k).cantidad++;
  });
  return Array.from(mapa.values());
}

// Total1..6 sí son columnas reales: se calculan al crear la factura (Cantidad ×
// Valor unitario) y ese valor queda guardado. Pero si esa columna llegó vacía o en
// 0 (factura antigua/incompleta), se recalcula en el momento desde Cantidad × Valor
// unitario en vez de mostrar un total en cero.
export function facturaLineItems(factura){
  return Array.from({length:6}, (_,i) => i+1).map(n => {
    const Cantidad = factura[`Cantidad${n}`] || "";
    const ValorUnitario = factura[`ValorUnitario${n}`] || "";
    const totalGuardado = parseMonto(factura[`Total${n}`]);
    const Total = totalGuardado > 0 ? totalGuardado : parseMonto(Cantidad) * parseMonto(ValorUnitario);
    return { n, Descripcion: factura[`Descripcion${n}`] || "", Cantidad, ValorUnitario, Total };
  });
}
// Crear un Intl.NumberFormat es caro y fmtMonto se llama varias veces por fila
// en cada render — se crea una sola vez.
const formatoMonto = new Intl.NumberFormat('es-CO', {minimumFractionDigits:2, maximumFractionDigits:2});
export function fmtMonto(n){
  return formatoMonto.format(n||0);
}
// Nombres de archivo no pueden tener estos caracteres en Windows — usado al
// armar el nombre sugerido de PDF de Factura/Orden de compra (ver
// FacturaDrawer.jsx/OrdenCompraDrawer.jsx) y de la ficha de proceso
// (informeProceso.js, que trae su propia copia histórica de esta función).
// Reglas por contrato (2026-11-11, pedido del usuario) — se aplican al abrir y guardar facturas y órdenes de compra, desde cualquier ruta del portal:
//  · Contrato GJU-31-03-2025-431 (Administración, SOS): Proceso = «Administracion Proceso» (como se escribe en las opciones de etapa).
//  · Contratos del Grupo Colmédica («Propuesta 20 Octubre 2021», «08 Mayo de 2013» y «Julio de 2020»): Proceso y Etapa = «Tutelas».
export const CONTRATO_ADMINISTRACION = 'GJU-31-03-2025-431';
export const PROCESO_ADMINISTRACION = 'Administracion Proceso';
const CONTRATOS_GRUPO_COLMEDICA = ['propuesta 20 octubre 2021', '08 mayo de 2013', 'julio de 2020'];
/** Contratos que NO tienen un número corto único (el de Administración trae muchos procesos; los del Grupo Colmédica son de tutelas): no se muestra ni se usa en el nombre del PDF. */
export function contratoSinNumeroCorto(contrato){
  const compacto = String(contrato || '').replace(/\s+/g, '').toLowerCase();
  const texto = normalize(String(contrato || '')).replace(/\s+/g, ' ').trim();
  return !!compacto && (compacto === CONTRATO_ADMINISTRACION.toLowerCase() || CONTRATOS_GRUPO_COLMEDICA.some(c => texto.includes(c)));
}
export function aplicarReglaContrato(doc){
  if(!doc || !doc.Contrato) return doc;
  const compacto = String(doc.Contrato).replace(/\s+/g, '').toLowerCase();
  const texto = normalize(String(doc.Contrato)).replace(/\s+/g, ' ').trim();
  if(compacto === CONTRATO_ADMINISTRACION.toLowerCase()){
    return doc.Proceso === PROCESO_ADMINISTRACION ? doc : { ...doc, Proceso: PROCESO_ADMINISTRACION };
  }
  if(CONTRATOS_GRUPO_COLMEDICA.some(c => texto.includes(c))){
    return doc.Proceso === 'Tutelas' && doc.EtapaContrato === 'Tutelas' ? doc : { ...doc, Proceso: 'Tutelas', EtapaContrato: 'Tutelas' };
  }
  return doc;
}

// Nombre de los PDF de facturas y órdenes de compra (2026-11-11, pedido del usuario): «FE <número> <cliente resumido> <etapa> <número corto>» — p. ej. «FE 826 SOS Admón Proceso 2015-00826»
// y «OC-2026-0012 Aliansalud Admón Proceso 2015-00826». Es el mismo nombre al descargar el PDF, al guardar la copia en Soportes de gastos y al adjuntarlo a los correos.
const CLIENTES_RESUMIDOS = [
  [/servicio occidental de salud|\bsos\b/, 'SOS'], [/aliansalud/, 'Aliansalud'], [/colmedica/, 'Colmedica'], [/unidad medica y de diagnostico|\bumd\b/, 'UMD'],
  [/famisanar/, 'Famisanar'], [/colpatria/, 'Colpatria'], [/salud total/, 'Salud Total'], [/coomeva/, 'Coomeva'], [/grupo colmedica/, 'Colmedica'],
];
export function clienteResumido(razonSocial, respaldo){
  const t = normalize(String(razonSocial || respaldo || '')).replace(/\s+/g, ' ').trim();
  if(!t) return '';
  for(const [re, corto] of CLIENTES_RESUMIDOS){ if(re.test(t)) return corto; }
  // Sin nombre conocido: se quitan las formas legales y se dejan las dos primeras palabras (máx. 22 letras).
  const limpio = String(razonSocial || respaldo || '').replace(/\b(s\.?\s?a\.?\s?s\.?|s\.?\s?a\.?|ltda\.?|e\.?\s?p\.?\s?s\.?|en liquidaci[oó]n|en reorganizaci[oó]n|entidad promotora de salud|y cia\.?)\b/gi, ' ').replace(/[.,]/g, ' ').replace(/\s+/g, ' ').trim();
  const palabras = limpio.split(' ').slice(0, 2).map(p => p.charAt(0).toUpperCase() + p.slice(1).toLowerCase());
  return palabras.join(' ').slice(0, 22).trim();
}
const ABREVIATURAS_ETAPA = [
  [/conciliacion/gi, 'Concil'], [/contestacion/gi, 'Contest'], [/audiencia/gi, 'Aud'], [/sentencia/gi, 'Sent'], [/reconocimiento/gi, 'Recon'],
  [/radicacion/gi, 'Rad'], [/oposicion/gi, 'Oposic'], [/reposicion/gi, 'Reposic'], [/\barticulo\b/gi, 'Art'], [/\bprimera\b/gi, '1ra'], [/\bsegunda\b/gi, '2da'], [/\brecurso\b/gi, 'Rec'],
];
export function etapaResumida(etapa){
  let t = String(etapa || '').trim();
  if(!t) return '';
  // Se abrevia sobre el texto sin tildes (las etapas se guardan así: «Administracion Proceso») y las que ya traen tilde también.
  const sinTildes = t.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  t = ABREVIATURAS_ETAPA.reduce((acc, [re, corto]) => acc.replace(re, corto), sinTildes);
  return t.replace(/\s+/g, ' ').trim();
}
/** «FE 826 SOS Admón Proceso 2015-00826»: el prefijo-número, el cliente resumido, la etapa abreviada y el número corto del proceso (las partes que falten se omiten). */
export function nombrePdfDocumento(prefijoNumero, cliente, proceso, etapa, procesoTexto){
  // «Proceso» del documento (su campo; normalmente el número corto, o «Tutelas» / «Administracion Proceso»); si está vacío, el número corto del proceso del contrato.
  const procesoDoc = String(procesoTexto || '').trim() || (proceso && !contratoSinNumeroCorto(proceso.NumeroContrato) ? proceso.Radicado : '') || '';
  const partes = [prefijoNumero, clienteResumido(cliente?.RazonSocial, proceso?.Entidad), etapaResumida(etapa), procesoDoc];
  // Sin repetidos: si el Proceso dice lo mismo que la Etapa (p. ej. «Tutelas» y «Tutelas») va una sola vez.
  const vistos = new Set();
  const unicas = partes.filter(p => {
    const clave = normalize(String(p || '')).replace(/\s+/g, ' ').trim();
    if(!clave || vistos.has(clave)) return false;
    vistos.add(clave);
    return true;
  });
  return nombreArchivoSeguro(unicas.join(' ').replace(/\s+/g, ' ').trim());
}

export function nombreArchivoSeguro(s){
  return (s||"").toString().replace(/[\/\\?%*:|"<>]/g, "-").trim();
}
// "Cifrado" visual del ID real de un colaborador — pedido explícito del
// usuario 2026-09-15: que se vea en caracteres especiales en vez del número
// desnudo (delante del nombre en Colaboradores MD, y dentro del QR de
// seguridad de la Certificación laboral). Ajustado el mismo día a pedido del
// usuario: un solo símbolo por dígito se veía muy corto/reconocible (varios
// colaboradores de un solo dígito terminaban con un único carácter) — ahora
// cada dígito se reemplaza por una cadena fija de 5 caracteres mezclados
// (letras, números y un símbolo), así que un ID de un solo dígito ya sale
// como un código de 5 caracteres, no de 1. Sigue siendo solo un disfraz
// visual (una sustitución fija, siempre reversible por quien conozca la
// tabla) — no es cifrado real ni pretende serlo, solo evita mostrar el ID
// desnudo.
const CIFRA_DIGITOS = [
  'Xk4#L', 'q7$Zm', 'P3j¡T', 'h9?Nc', 'R2w#Y',
  'b8$Jf', 'T4s¿G', 'm6!Qx', 'V1d%H', 'z5=Wp',
];
export function idCifrado(id){
  if(id==null) return '';
  return String(id).split('').map(ch => /[0-9]/.test(ch) ? CIFRA_DIGITOS[Number(ch)] : ch).join('');
}
// Fecha/TotalN/Subtotal/IVA/Total/ValorAPagar son columnas calculadas por fórmula
// en SharePoint — la app nunca les escribe un valor, solo las lee. El 19% de IVA
// es una constante fija (no hay una columna de "tasa"); se usa solo para armar una
// vista previa en la app cuando el dato calculado real todavía no existe (factura
// recién creada, antes de que SharePoint la recalcule).
export const IVA_RATE_DEFAULT = 19;

// Lista real de "Etapa Contrato" (Facturas y Órdenes de compra) — centralizada
// acá 2026-08-29 (antes vivía duplicada, byte-idéntica, en FacturaDrawer.jsx
// y OrdenCompraDrawer.jsx — ya causó un bug real cuando una copia quedó
// desactualizada contra la real de SharePoint, ver [[project_facturacion_data_model]]).
// Un solo lugar compartido de ahora en más, incluida la nueva sección
// "Honorarios por Proceso" que también la necesita.
export const ETAPA_CONTRATO_OPTIONS = [
  "% Antes de Sentencia","% Por Conciliacion","% Por Sentencia","% Reconocimiento Por Recurso",
  "Administracion Proceso","Admision","Asesoria","Asesorias","Aud artículo 72","Aud Artículo 77 del CPL y  SS",
  "Audiencia de Conciliacion","Auto de Pruebas","Contestacion","Cuota Litis","Entrega Poder","Entrega poder Demanda",
  "Escrito de Oposicion","Honorarios","Pro Frente a las exepciones","Radicacion Conciliacion","Radicacion Demanda",
  "Reforma","Sentencia 1ra","Sentencia 2da","Tutelas","Acta de audiencia","Recurso de Reposicion",
];
export function computeFacturaTotals(factura){
  // Comparamos numéricamente (>0), no con un simple truthy: un "0" guardado
  // literalmente en Subtotal/Total (factura incompleta) es texto no-vacío y
  // por lo tanto "truthy", pero no debe pisar el cálculo real a partir de las líneas.
  const subtotalCalc = facturaLineItems(factura).reduce((sum,li) => sum + parseMonto(li.Total), 0);
  const subtotalStored = parseMonto(factura.Subtotal);
  const subtotal = subtotalStored > 0 ? subtotalStored : subtotalCalc;
  const ivaStored = parseMonto(factura.Iva);
  const iva = ivaStored > 0 ? ivaStored : subtotal * (IVA_RATE_DEFAULT/100);
  const totalStored = parseMonto(factura.Total);
  const total = totalStored > 0 ? totalStored : subtotal + iva;
  return { subtotal, iva, total };
}

/* ---------------- Órdenes de Compra: mismo esquema de líneas que Facturas ---------------- */
export function clienteForOrdenCompra(clientes, oc){
  if(!oc || !oc.CodigoCliente) return null;
  const target = String(oc.CodigoCliente).trim();
  return clientes.find(c => String(c.id) === target) || null;
}
export function procesoForOrdenCompra(procesos, oc){
  if(!oc || !oc.Contrato) return null;
  return procesoPorContrato(procesos, oc.Contrato);
}
// El número de orden de compra es directamente el ID del elemento en
// SharePoint (a diferencia de Factura, que suma 91 por numeración heredada
// de Access) — no hace falta guardar un número aparte en ninguna columna.
// Formato de numeración pedido explícito del usuario 2026-09-15: distinto y
// más corporativo/serio que el de Facturas (que es un número simple) — para
// que a simple vista nunca se confunda un No. de Orden de compra con un No.
// de Factura. "OC-{año}-{consecutivo de 4 dígitos}", ej: "OC-2026-0002".
export function ordenCompraNumero(oc){
  if(!oc || oc.id==null) return "";
  const anio = oc.Anio || new Date().getFullYear();
  return `OC-${anio}-${String(oc.id).padStart(4,'0')}`;
}
export function ordenCompraLineItems(oc){
  return Array.from({length:6}, (_,i) => i+1).map(n => {
    const Cantidad = oc[`Cantidad${n}`] || "";
    const ValorUnitario = oc[`ValorUnitario${n}`] || "";
    const totalGuardado = parseMonto(oc[`Total${n}`]);
    const Total = totalGuardado > 0 ? totalGuardado : parseMonto(Cantidad) * parseMonto(ValorUnitario);
    return { n, Descripcion: oc[`Descripcion${n}`] || "", Cantidad, ValorUnitario, Total };
  });
}
export function computeOrdenCompraTotals(oc){
  const subtotalCalc = ordenCompraLineItems(oc).reduce((sum,li) => sum + parseMonto(li.Total), 0);
  const subtotalStored = parseMonto(oc.Subtotal);
  const subtotal = subtotalStored > 0 ? subtotalStored : subtotalCalc;
  const ivaStored = parseMonto(oc.Iva);
  const iva = ivaStored > 0 ? ivaStored : subtotal * (IVA_RATE_DEFAULT/100);
  const totalStored = parseMonto(oc.Total);
  const total = totalStored > 0 ? totalStored : subtotal + iva;
  return { subtotal, iva, total };
}
// La orden de compra guarda automáticamente, en su propio campo "Factura", el
// número de la factura de "base facturas" que comparte el MISMO Contrato +
// Proceso (Número Corto) + Etapa Contrato — las 3 iguales a la vez, no solo
// el Contrato (si hay varias coincidencias se toma la de número más alto/
// reciente) — así queda la referencia cruzada sin que el usuario tenga que
// buscarla a mano. Corregido 2026-09-07: antes solo comparaba Contrato, así
// que 2 órdenes con el mismo Contrato pero Proceso/Etapa distintos quedaban
// mal cruzadas con la misma factura — confirmado por el usuario con un caso
// real (Órdenes 244/232, mismo Contrato, ambas apuntando a la Factura 790).
//
// Optimización 2026-10-05: índice (Contrato|Proceso|Etapa) → factura de
// número más alto, calculado una sola vez por lista de facturas (mismo
// desempate que antes: gana el número mayor y, a igualdad, la primera).
const indicesFacturaParaOC = new WeakMap();
function claveFacturaOC(contrato, proceso, etapa){
  return normalize(contrato) + '\u0001' + normalize(proceso) + '\u0001' + normalize(etapa);
}
export function facturaForOrdenCompra(facturas, oc){
  if(!oc || !oc.Contrato) return null;
  const lista = facturas || [];
  let idx = indicesFacturaParaOC.get(lista);
  if(!idx || idx.largo !== lista.length){
    const mapa = new Map();
    for(const f of lista){
      const k = claveFacturaOC(f.Contrato, f.Proceso, f.EtapaContrato);
      const actual = mapa.get(k);
      if(!actual || Number(facturaNumero(f)) > Number(facturaNumero(actual))) mapa.set(k, f);
    }
    idx = { largo: lista.length, mapa };
    indicesFacturaParaOC.set(lista, idx);
  }
  return idx.mapa.get(claveFacturaOC(oc.Contrato, oc.Proceso, oc.EtapaContrato)) || null;
}

// ---------------------------------------------------------------------------
// Respuestas de las áreas a la solicitud de pruebas (2026-10-09, pedido del usuario): cuando las áreas
// contestan el correo de "Solicitud de pruebas", el portal verifica de qué áreas llegó respuesta y de cuáles
// no, guarda cada respuesta (el correo impreso + sus adjuntos) en la subcarpeta "Respuestas de áreas" de la
// carpeta de la tutela, y la agrega a "Lectura LexIA.txt" (sección 5) para que el artefacto y Pregúntame
// puedan leerla. Las áreas y sus correos salen de la agenda del Word del formato (SharePoint), así que si
// cambia la agenda, cambia aquí sin tocar código.
// ---------------------------------------------------------------------------
const RE_CORREO_AGENDA = /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:[.][A-Za-z0-9-]+)+/g;

// Texto del Word → [{ entidad, area, correos }] (solo la sección 1, la agenda).
export function parsearAgendaFormato(texto){
  const filas = [];
  let entidad = '';
  for(const linea of String(texto || '').split(/\r?\n/)){
    const t = linea.trim();
    if(/^qu[eé] informaci[oó]n se le puede pedir/i.test(t)) break;
    if(/^COLM[ÉE]DICA/i.test(t)){ entidad = 'COLMÉDICA'; continue; }
    if(/^ALIANSALUD/i.test(t)){ entidad = 'ALIANSALUD'; continue; }
    if(/^UNIDAD M[ÉE]DICA/i.test(t)){ entidad = 'UMD'; continue; }
    if(/^[ÁA]REA JUR[ÍI]DICA/i.test(t)){ entidad = 'JURÍDICA'; continue; }
    const correos = Array.from(new Set((t.match(RE_CORREO_AGENDA) || []).map(c => c.toLowerCase().replace(/[.]+$/, ''))));
    if(!correos.length || !entidad) continue;
    const primera = t.split(' | ')[0].trim();
    const area = /^[ÁA]rea\b/i.test(primera) ? primera : (entidad === 'JURÍDICA' ? 'Área jurídica' : '');
    if(!area) continue;
    filas.push({ entidad, area, correos });
  }
  return filas;
}
function indiceDeAgenda(filas){
  const m = new Map();
  filas.forEach(f => f.correos.forEach(c => { const l = m.get(c) || []; l.push(f); m.set(c, l); }));
  return m;
}
function entidadDeDominio(correo){
  const c = String(correo || '').toLowerCase();
  if(c.endsWith('@aliansalud.com.co')) return 'ALIANSALUD';
  if(c.endsWith('@colmedica.com')) return 'COLMÉDICA';
  if(c.endsWith('@umd.com.co')) return 'UMD';
  return '';
}
// Un mismo correo puede estar en la agenda de dos entidades (p. ej. servicio al cliente se comparte): se prefiere
// la entidad del cliente al que va la solicitud (el asunto termina en "- ALIANSALUD" / "- COLMÉDICA" / "- UMD").
function entidadPreferidaDeAsunto(asunto){
  const a = normalize(asunto || '');
  if(a.includes('aliansalud')) return 'ALIANSALUD';
  if(a.includes('colmedica')) return 'COLMÉDICA';
  if(/- umd\b/.test(a)) return 'UMD';
  return '';
}
function elegirFilaAgenda(posibles, preferida){
  return (posibles || []).find(f => f.entidad === preferida) || (posibles || [])[0] || null;
}
function nombreArchivoSeguroOneDrive(texto){
  return String(texto || '').replace(/[\\/:*?"<>|]/g, '-').replace(/\s+/g, ' ').trim();
}

// Solicitudes de pruebas de esta tutela (borradores y enviadas) en el buzón de Tutelas.
async function buscarSolicitudesPruebasDeTutela(correoBuzon, noTutela){
  const encontradas = [];
  let fallos = 0;
  for(const [carpeta, orden] of [['drafts', 'createdDateTime'], ['sentitems', 'sentDateTime']]){
    try{
      (await ultimosMensajesDeCarpeta(correoBuzon, carpeta, orden)).forEach(m => {
        if(!esSolicitudPruebasDeTutela(m, noTutela)) return;
        encontradas.push({
          id: m.id, asunto: m.subject || '', enviado: carpeta === 'sentitems',
          fecha: m.sentDateTime || m.createdDateTime || '',
          para: (m.toRecipients || []).map(r => String(r.emailAddress?.address || '').toLowerCase()).filter(Boolean),
          cc: (m.ccRecipients || []).map(r => String(r.emailAddress?.address || '').toLowerCase()).filter(Boolean),
          conversationId: m.conversationId || '', enlace: m.webLink || '',
        });
      });
    }catch(err){ fallos++; console.error('No se pudo buscar solicitudes de pruebas en ' + carpeta + ':', err); }
  }
  // Si no se pudo leer NINGUNA carpeta, es un error de permisos o de red — no "no hay solicitud".
  if(fallos === 2) throw new Error('No se pudieron leer los Borradores ni los Enviados del buzón de Tutelas (revisa el acceso a ese buzón).');
  return encontradas.sort((a, b) => String(a.fecha).localeCompare(String(b.fecha)));
}

// Respuestas que llegaron a la bandeja de entrada del buzón a esa solicitud (misma conversación, o mismo asunto).
async function buscarRespuestasDeSolicitud(correoBuzon, noTutela, solicitud){
  // Bandeja de entrada desde el día de la solicitud, la más reciente primero (misma forma de consulta que ya usa la lista de correos).
  const desde = solicitud.fecha ? new Date(solicitud.fecha).toISOString() : new Date(Date.now() - 30 * 86400000).toISOString();
  let mensajes = [];
  try{ mensajes = await ultimosMensajesDeCarpeta(correoBuzon, 'inbox', 'receivedDateTime', 300, `receivedDateTime ge ${desde}`); }
  catch(err){ console.error('No se pudieron buscar las respuestas de las áreas:', err); throw err; }
  const propio = String(correoBuzon || '').toLowerCase();
  return mensajes
    .filter(m => {
      if(esSolicitudPruebasDeTutela(m, noTutela)) return true;
      if(!solicitud.conversationId || m.conversationId !== solicitud.conversationId) return false;
      // Misma conversación que el correo original: puede traer también avisos del juzgado. Se aceptan las respuestas
      // («RE:», «RV:»…) o lo que escriba alguien a quien se le envió la solicitud.
      const remitente = String(m.from?.emailAddress?.address || '').toLowerCase();
      return /^\s*(re|rv|fw|fwd)\s*:/i.test(m.subject || '') || (solicitud.para || []).includes(remitente) || (solicitud.cc || []).includes(remitente);
    })
    .filter(m => String(m.from?.emailAddress?.address || '').toLowerCase() !== propio)
    .sort((a, b) => String(a.receivedDateTime).localeCompare(String(b.receivedDateTime)));
}

// Guarda UNA respuesta (correo impreso + adjuntos) en "<N> Tutela/Respuestas de áreas" y devuelve su registro para la sección 5.
async function guardarRespuestaDeArea({ correoBuzon, driveId, folderId, numero, entidad, area, respuesta }){
  const completo = await leerCorreoCompleto(correoBuzon, respuesta.id);
  const cuando = new Date(respuesta.receivedDateTime);
  const pad = n => String(n).padStart(2, '0');
  const fechaArchivo = `${cuando.getFullYear()}-${pad(cuando.getMonth() + 1)}-${pad(cuando.getDate())} ${pad(cuando.getHours())}${pad(cuando.getMinutes())}`;
  const base = nombreArchivoSeguroOneDrive(`${entidad || 'Sin entidad'} - ${area} - ${fechaArchivo}`);
  const carpeta = `${numero} Tutela/Respuestas de áreas`;
  const subir = (nombre, bytes, tipo) => graphFetch(`/drives/${driveId}/items/${folderId}:/${encodeURIComponent(carpeta + '/' + nombre).replace(/%2F/g, '/')}:/content`, {
    method: 'PUT', headers: { 'Content-Type': tipo || 'application/octet-stream' }, body: bytes,
  });
  const pdfBase64 = await construirPdfCorreoBase64(numero, completo, `Respuesta de ${entidad || ''} · ${area}`);
  await subir(`${base} - Respuesta.pdf`, base64ABytes(pdfBase64), 'application/pdf');
  const nombresAdjuntos = [];
  for(const adj of (completo.adjuntos || [])){
    if(!adj.base64) continue;
    const nombre = `${base} - ${nombreArchivoSeguroOneDrive(adj.nombre || 'adjunto')}`;
    await subir(nombre, base64ABytes(adj.base64), adj.tipo);
    nombresAdjuntos.push(nombre);
  }
  const cuerpo = String(completo.cuerpo || '');
  return {
    id: respuesta.id, entidad: entidad || '', area,
    fecha: cuando.toLocaleString('es-CO'),
    de: `${respuesta.from?.emailAddress?.name || ''} <${respuesta.from?.emailAddress?.address || ''}>`,
    asunto: completo.asunto || respuesta.subject || '',
    adjuntos: nombresAdjuntos,
    cuerpo: cuerpo.length > 8000 ? cuerpo.slice(0, 8000) + '…' : cuerpo,
    archivo: `${base} - Respuesta.pdf`,
  };
}

// Revisa qué áreas han respondido la(s) solicitud(es) de pruebas de esta tutela y guarda las respuestas nuevas.
// Devuelve { sinSolicitud, solicitudes:[{ asunto, enviado, fecha, enlace, areas:[{ entidad, area, respondio, fechaRespuesta,
// respuestas, noSolicitada }], sinIdentificar }], nuevasGuardadas, errores }.
export async function revisarRespuestasAreas({ config, correoBuzon, urlCarpeta, noTutela, guardar = true }){
  const formato = await leerFormatoSolicitudPruebas(config);
  const indice = indiceDeAgenda(parsearAgendaFormato(formato.texto));
  const solicitudes = await buscarSolicitudesPruebasDeTutela(correoBuzon, noTutela);
  const salida = { sinSolicitud: !solicitudes.length, solicitudes: [], nuevasGuardadas: 0, errores: [] };
  // APORTES (pedido del usuario 2026-10-13): además de las respuestas a la solicitud, cuentan los correos que las áreas (o las entidades) enviaron
  // APORTANDO pruebas de esta tutela, aunque no sean respuesta a nuestro correo: se buscan en todo el buzón por el número de la tutela y se dejan
  // los que vienen de una dirección de la agenda del formato o del dominio de Aliansalud, Colmédica o UMD.
  let aportes = [];
  try{
    const todos = await buscarCorreosDeTutelaEnBuzon(correoBuzon, noTutela);
    const propio = String(correoBuzon || '').toLowerCase();
    aportes = todos.filter(c => c.clase !== 'enviado por Tutelas' && c.clase !== 'juzgado').map(c => {
      const mm = /<([^>]+)>/.exec(c.de || '');
      const email = String((mm ? mm[1] : c.de) || '').trim().toLowerCase();
      return { c, email, nombre: String(c.de || '').replace(/<[^>]*>/g, '').trim() };
    }).filter(x => x.email && x.email !== propio && (indice.get(x.email) || entidadDeDominio(x.email)))
      .map(x => ({ id: x.c.id, from: { emailAddress: { name: x.nombre, address: x.email } }, receivedDateTime: x.c.fechaISO, subject: x.c.asunto }));
  }catch(err){ console.error('No se pudieron buscar los correos con aportes de las áreas:', err); }
  if(!solicitudes.length && aportes.length){
    // Hay aportes pero todavía no hay solicitud: se muestran igual, bajo una solicitud «virtual».
    solicitudes.push({ id: '', asunto: '(todavía no hay solicitud de pruebas) — aportes recibidos de las áreas', enviado: true, fecha: '', para: [], cc: [], conversationId: '', enlace: '' });
    salida.sinSolicitud = false;
  }

  let ctx = null;
  if(urlCarpeta){
    try{
      const { driveId, folderId } = await resolverCarpetaLexIAOneDrive(urlCarpeta);
      ctx = { driveId, folderId, leido: await leerEstadoLectura(driveId, folderId, noTutela) };
    }catch(err){ salida.errores.push('No se pudo abrir la carpeta de la tutela en OneDrive: ' + (err.message || err)); }
  }
  const yaGuardadas = new Set(((ctx?.leido?.estado.respuestasAreas) || []).map(r => r.id));
  const nuevasRespuestas = [];
  const resumenSolicitudes = [];

  for(const sol of solicitudes){
    const areas = new Map();
    const claveDe = f => `${f.entidad}|${f.area}`;
    const preferida = entidadPreferidaDeAsunto(sol.asunto);
    sol.para.forEach(c => {
      const f = elegirFilaAgenda(indice.get(c), preferida);
      if(f && !areas.has(claveDe(f))) areas.set(claveDe(f), { entidad: f.entidad, area: f.area, respuestas: [], noSolicitada: false });
    });
    const sinIdentificar = [];
    let respuestas = sol.enviado ? await buscarRespuestasDeSolicitud(correoBuzon, noTutela, sol) : [];
    const idsYa = new Set(respuestas.map(x => x.id));
    respuestas = respuestas.concat(aportes.filter(a => !idsYa.has(a.id)))
      .sort((a, b) => String(a.receivedDateTime).localeCompare(String(b.receivedDateTime)));
    for(const rp of respuestas){
      const email = String(rp.from?.emailAddress?.address || '').toLowerCase();
      const posibles = indice.get(email) || [];
      // El área jurídica va en copia: su respuesta no cuenta como respuesta de un área.
      if(posibles.length && posibles.every(f => f.entidad === 'JURÍDICA')) continue;
      let destino = null;
      for(const f of posibles){ if(areas.has(claveDe(f))){ destino = areas.get(claveDe(f)); break; } }
      const elegida = elegirFilaAgenda(posibles.filter(f => f.entidad !== 'JURÍDICA'), preferida);
      if(!destino && elegida){
        destino = { entidad: elegida.entidad, area: elegida.area, respuestas: [], noSolicitada: true };
        areas.set(claveDe(elegida), destino);
      }
      if(!destino){
        // Respondió alguien que no está en la agenda: se guarda igual, con la entidad que indique su dominio.
        destino = { entidad: entidadDeDominio(email), area: 'Área sin identificar (' + email + ')', respuestas: [], noSolicitada: true, sinIdentificar: true };
        sinIdentificar.push(destino);
      }
      destino.respuestas.push(rp);
    }
    const listaAreas = Array.from(areas.values()).concat(sinIdentificar);
    for(const a of listaAreas){
      for(const rp of a.respuestas){
        if(yaGuardadas.has(rp.id) || !guardar || !ctx) continue;
        try{
          nuevasRespuestas.push(await guardarRespuestaDeArea({ correoBuzon, driveId: ctx.driveId, folderId: ctx.folderId, numero: noTutela, entidad: a.entidad, area: a.area, respuesta: rp }));
          yaGuardadas.add(rp.id);
          salida.nuevasGuardadas++;
        }catch(err){
          console.error('No se pudo guardar la respuesta de ' + a.area + ':', err);
          salida.errores.push('No se pudo guardar la respuesta de ' + a.entidad + ' · ' + a.area + ': ' + (err.message || err));
        }
      }
    }
    const resumenAreas = listaAreas.map(a => {
      const ultima = a.respuestas[a.respuestas.length - 1];
      return {
        entidad: a.entidad, area: a.area, respondio: a.respuestas.length > 0, noSolicitada: !!a.noSolicitada,
        respuestas: a.respuestas.length,
        fechaRespuesta: ultima ? new Date(ultima.receivedDateTime).toLocaleString('es-CO') : '',
      };
    });
    const resumen = { asunto: sol.asunto, enviado: sol.enviado, fecha: sol.fecha ? new Date(sol.fecha).toLocaleString('es-CO') : '', enlace: sol.enlace, areas: resumenAreas };
    salida.solicitudes.push(resumen);
    resumenSolicitudes.push({ asunto: resumen.asunto, enviado: resumen.enviado, fecha: resumen.fecha, areas: resumenAreas });
  }

  // Sección 5 de "Lectura LexIA.txt": estado de las áreas y el contenido de las respuestas nuevas.
  if(guardar && ctx?.leido){
    const estado = ctx.leido.estado;
    estado.solicitudes = resumenSolicitudes;
    estado.respuestasAreas = [...(estado.respuestasAreas || []), ...nuevasRespuestas];
    try{ await escribirEstadoLectura(ctx.driveId, ctx.folderId, ctx.leido.ruta, estado); }
    catch(err){ salida.errores.push('No se pudo actualizar Lectura LexIA.txt: ' + (err.message || err)); }
  }
  return salida;
}

// Enlace directo ("file:///<unidad>/<id>") al archivo "Lectura LexIA.txt" de una tutela, para pegarlo en el artefacto Plan B.
// El buscador de SharePoint que usa el artefacto tarda horas en conocer las carpetas nuevas; este enlace funciona al instante
// porque apunta al archivo por su identificador. Devuelve "" si la tutela todavía no tiene archivo de lectura.
export async function uriLecturaLexIAParaArtefacto(urlCarpeta, numeroTutela){
  const { driveId, folderId } = await resolverCarpetaLexIAOneDrive(urlCarpeta);
  for(const ruta of [rutaLexIA(numeroTutela), rutaLexIAVieja(numeroTutela)]){
    try{
      const item = await graphFetch(`/drives/${driveId}/items/${folderId}:/${encodeURIComponent(ruta).replace(/%2F/g, '/')}?$select=id`);
      if(item?.id) return `file:///${driveId}/${item.id}`;
    }catch{ /* se prueba con el nombre viejo */ }
  }
  return '';
}

// ---------------------------------------------------------------------------
// TODOS los correos de una tutela (2026-10-13, pedido del usuario): la lista de «Leer correo de Tutelas» solo muestra los correos de los
// remitentes permitidos (juzgados). Para tener control total de una tutela se buscan en el buzón TODOS los correos que mencionan su número,
// de cualquier remitente y carpeta (bandeja de entrada, enviados, otras carpetas; sin los borradores), se leen y se guardan en la carpeta de la
// tutela, y se dejan resumidos en la sección 6 de «Lectura LexIA.txt». Así, al crear la solicitud de pruebas ya se sabe qué llegó.
// Correo generado por el portal desde Tutelas → Informes (también sus respuestas «RE:»): lista TODAS las tutelas del día, así que nunca es
// un correo de una tutela en particular aunque mencione su número.
function esCorreoGeneradoPorElPortal(asunto){
  return /notificaci[oó]n de tutelas del/i.test(asunto || '') && /vencimiento de las respuestas del/i.test(asunto || '');
}
function claseDeCorreoTutela(m, correoBuzon){
  const de = String(m.from?.emailAddress?.address || '').toLowerCase();
  if(de && de === String(correoBuzon || '').toLowerCase()) return 'enviado por Tutelas';
  if(/ramajudicial\.gov\.co$|@.*\.gov\.co$/.test(de)) return 'juzgado';
  const ent = entidadDeDominio(de);
  if(ent) return 'entidad (' + ent + ')';
  return 'otro remitente';
}
// Rebotes (2026-10-23, pedido del usuario): el servidor de correo avisa que un mensaje NO llegó («Mail Delivery Subsystem», «No se puede entregar: …»).
// Llegan al buzón de Tutelas con el número de la tutela en el asunto y no son una respuesta ni una prueba. Devuelve null si el correo no es un rebote, o
// { direcciones: [...que no recibieron], motivo: 'texto del servidor', motivoCorto: 'explicación breve' }.
const ASUNTOS_REBOTE = ['no se puede entregar', 'undeliverable', 'delivery status notification', 'mail delivery failed', 'returned mail', 'no se pudo entregar', 'failure notice'];
export function datosDeRebote(c){
  const de = String(c?.de || '').toLowerCase();
  const asunto = String(c?.asunto || '').trim().toLowerCase();
  const esRebote = de.includes('mailer-daemon') || de.includes('postmaster') || de.includes('mail delivery subsystem') || ASUNTOS_REBOTE.some(p => asunto.startsWith(p));
  if(!esRebote) return null;
  const texto = String(c?.resumen || '');
  const bajo = texto.toLowerCase();
  // Las direcciones que fallaron van después de «permanent fatal errors» (Proofpoint/Sendmail) o de «recipients or groups» (Exchange).
  let desde = Math.max(bajo.indexOf('permanent fatal errors'), bajo.indexOf('recipients or groups'), bajo.indexOf('could not be delivered'));
  if(desde < 0) desde = 0;
  const direcciones = [];
  (texto.slice(desde).match(/[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+([.][A-Za-z0-9-]+)+/g) || []).forEach(d => {
    const bajoD = d.toLowerCase();
    if(bajoD.includes('mailer-daemon') || bajoD.includes('postmaster')) return;
    if(!direcciones.includes(bajoD)) direcciones.push(bajoD);
  });
  const filaMotivo = bajo.indexOf('reason:');
  const motivo = filaMotivo >= 0 ? texto.slice(filaMotivo + 7, filaMotivo + 7 + 160).split(String.fromCharCode(10))[0].trim() : '';
  const razon = (motivo + ' ' + texto).toLowerCase();
  const motivoCorto = razon.includes('block list') || razon.includes('blocked using') || razon.includes('5.7.1')
    ? 'el servidor de destino bloqueó la conexión (lista de bloqueo)'
    : (razon.includes('user unknown') || razon.includes('5.1.1') || razon.includes('does not exist') || razon.includes('no existe')
      ? 'la dirección no existe o no está activa'
      : (razon.includes('mailbox full') || razon.includes('5.2.2') ? 'el buzón de destino está lleno' : 'el correo no se entregó'));
  return { direcciones: direcciones.slice(0, 6), motivo, motivoCorto };
}

export async function buscarCorreosDeTutelaEnBuzon(correoBuzon, noTutela){
  const token = await getMailToken();
  const n = String(noTutela || '').trim();
  if(!n) return [];
  const re = new RegExp('(^|[^0-9])' + n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '([^0-9]|$)');
  const params = new URLSearchParams({
    $search: '"' + n + '"',
    $top: '50',
    $select: 'id,subject,from,toRecipients,ccRecipients,receivedDateTime,sentDateTime,isDraft,hasAttachments,conversationId,webLink,body',
  });
  let url = `https://graph.microsoft.com/v1.0/users/${encodeURIComponent(correoBuzon)}/messages?${params.toString()}`;
  const salida = [];
  for(let pagina = 0; pagina < 5 && url; pagina++){
    const res = await fetch(url, { headers: { Authorization: `Bearer ${token}`, Prefer: 'outlook.body-content-type="text"' } });
    if(!res.ok) throw new Error(`Graph ${res.status} al buscar los correos de la tutela: ${(await res.text()).substring(0, 200)}`);
    const data = await res.json();
    for(const m of (data.value || [])){
      if(m.isDraft) continue;
      if(esCorreoGeneradoPorElPortal(m.subject)) continue;
      const cuerpo = m.body?.contentType === 'html' ? cuerpoCorreoComoTexto(m.body?.content || '') : String(m.body?.content || '');
      // El buscador de Outlook es amplio: se exige que el número aparezca como número completo en el asunto o el texto.
      if(!re.test((m.subject || '') + '\n' + cuerpo)) continue;
      salida.push({
        id: m.id, asunto: m.subject || '(sin asunto)',
        de: `${m.from?.emailAddress?.name || ''} <${m.from?.emailAddress?.address || ''}>`,
        fechaISO: m.receivedDateTime || m.sentDateTime || '',
        fecha: new Date(m.receivedDateTime || m.sentDateTime || Date.now()).toLocaleString('es-CO'),
        clase: claseDeCorreoTutela(m, correoBuzon),
        tieneAdjuntos: !!m.hasAttachments, conversationId: m.conversationId || '', enlace: m.webLink || '',
        // Los correos del juzgado, de las entidades y del usuario son los que más sirven para contestar: se guarda más texto de ellos.
        resumen: cuerpo.replace(/\s+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim().slice(0, claseDeCorreoTutela(m, correoBuzon) === 'otro remitente' ? 1200 : 3500),
      });
    }
    url = data['@odata.nextLink'] || '';
  }
  salida.forEach(c => { const r = datosDeRebote(c); if(r){ c.clase = 'rebote'; c.rebote = r; } });
  salida.sort((a, b) => String(a.fechaISO).localeCompare(String(b.fechaISO)));
  return salida;
}
// Nombres de los adjuntos de un correo (sin descargarlos).
async function nombresAdjuntosDeCorreo(correoBuzon, mensajeId){
  const token = await getMailToken();
  const res = await fetch(`https://graph.microsoft.com/v1.0/users/${encodeURIComponent(correoBuzon)}/messages/${mensajeId}/attachments?$select=name,size,isInline`, { headers: { Authorization: `Bearer ${token}` } });
  if(!res.ok) return [];
  return ((await res.json()).value || []).filter(a => !a.isInline).map(a => a.name).filter(Boolean);
}
async function conAdjuntos(correoBuzon, lista){
  const cola = lista.filter(c => c.tieneAdjuntos && !c.adjuntos);
  let i = 0;
  const trabajador = async () => { while(i < cola.length){ const c = cola[i++]; try{ c.adjuntos = await nombresAdjuntosDeCorreo(correoBuzon, c.id); }catch{ c.adjuntos = []; } } };
  await Promise.all(Array.from({ length: Math.min(4, cola.length) }, trabajador));
  lista.forEach(c => { if(!c.adjuntos) c.adjuntos = []; });
  return lista;
}
// Guarda UN correo (impreso en PDF + sus adjuntos) en "<N> Tutela/Correos de la tutela". Devuelve el nombre base del archivo.
async function guardarCorreoDeTutela({ correoBuzon, driveId, folderId, numero, correo }){
  const completo = await leerCorreoCompleto(correoBuzon, correo.id);
  const cuando = new Date(correo.fechaISO || Date.now());
  const pad = x => String(x).padStart(2, '0');
  const fechaArchivo = `${cuando.getFullYear()}-${pad(cuando.getMonth() + 1)}-${pad(cuando.getDate())} ${pad(cuando.getHours())}${pad(cuando.getMinutes())}`;
  const remitente = nombreArchivoSeguroOneDrive((correo.de || '').replace(/<.*>/, '').trim() || 'Sin remitente').slice(0, 40);
  const base = nombreArchivoSeguroOneDrive(`${fechaArchivo} - ${remitente} - ${(correo.asunto || '').slice(0, 50)}`);
  const carpeta = `${numero} Tutela/Correos de la tutela`;
  const subir = (nombre, bytes, tipo) => graphFetch(`/drives/${driveId}/items/${folderId}:/${encodeURIComponent(carpeta + '/' + nombre).replace(/%2F/g, '/')}:/content`, {
    method: 'PUT', headers: { 'Content-Type': tipo || 'application/octet-stream' }, body: bytes,
  });
  const pdfBase64 = await construirPdfCorreoBase64(numero, completo, `Correo de la tutela · ${correo.clase}`);
  await subir(`${base}.pdf`, base64ABytes(pdfBase64), 'application/pdf');
  const nombres = [];
  for(const adj of (completo.adjuntos || [])){
    if(!adj.base64) continue;
    const nombre = `${base} - ${nombreArchivoSeguroOneDrive(adj.nombre || 'adjunto')}`;
    await subir(nombre, base64ABytes(adj.base64), adj.tipo);
    nombres.push(adj.nombre || 'adjunto');
  }
  return { archivo: `${base}.pdf`, adjuntos: nombres.length ? nombres : undefined };
}

// Lee (y guarda) todos los correos que mencionan la tutela. Devuelve { total, nuevos, correos, errores }.
// De qué ÁREA viene un correo (2026-10-15, pedido del usuario: «reconocía de qué área venía y colocaba un chulo diciendo respondida»): por la dirección del remitente,
// con la agenda de áreas del formato de solicitud de pruebas. { entidad, area, juridica } o null si el remitente no está en la agenda.
function areaDeCorreoTutela(c, indice, correoBuzon){
  const mm = /<([^>]+)>/.exec(c.de || '');
  const email = String((mm ? mm[1] : c.de) || '').trim().toLowerCase();
  if(!email || !indice || email === String(correoBuzon || '').toLowerCase()) return null;
  const posibles = indice.get(email) || [];
  if(!posibles.length) return null;
  if(posibles.every(f => f.entidad === 'JURÍDICA')) return { entidad: 'JURÍDICA', area: posibles[0].area, juridica: true };
  const f = elegirFilaAgenda(posibles.filter(x => x.entidad !== 'JURÍDICA'), entidadPreferidaDeAsunto(c.asunto));
  return f ? { entidad: f.entidad, area: f.area, juridica: false } : null;
}
export async function leerTodosLosCorreosDeTutela({ correoBuzon, urlCarpeta, noTutela, guardar = true, config = null }){
  const salida = { total: 0, nuevos: 0, yaLeidos: 0, correos: [], errores: [] };
  const encontrados = await buscarCorreosDeTutelaEnBuzon(correoBuzon, noTutela);
  let indiceAreas = null;
  let motivoSinAreas = config ? '' : 'El portal no pasó la configuración para leer la agenda de áreas.';
  if(config){
    try{
      const fmt = await leerFormatoSolicitudPruebas(config);
      indiceAreas = indiceDeAgenda(parsearAgendaFormato(fmt.texto));
      if(!indiceAreas.size) motivoSinAreas = 'No encontré direcciones de áreas en el formato de solicitud de pruebas (la agenda de áreas está vacía o cambió de forma).';
    }catch(err){
      console.error('No se pudo leer la agenda de áreas para reconocer de qué área viene cada correo:', err);
      motivoSinAreas = 'No pude leer el formato de solicitud de pruebas para conocer las áreas: ' + (err && err.message ? err.message : err);
    }
  }
  let ctx = null;
  if(urlCarpeta){
    try{
      const { driveId, folderId } = await resolverCarpetaLexIAOneDrive(urlCarpeta);
      ctx = { driveId, folderId, leido: await leerEstadoLectura(driveId, folderId, noTutela) };
    }catch(err){ salida.errores.push('No se pudo abrir la carpeta de la tutela en OneDrive: ' + (err.message || err)); }
  }
  const previos = new Map(((ctx?.leido?.estado.correosTutela) || []).filter(c => !esCorreoGeneradoPorElPortal(c.asunto)).map(c => [c.id, c]));
  // Los correos que ya se leyeron antes se descartan: no se vuelven a pedir sus adjuntos ni a guardar; solo se procesan los nuevos.
  encontrados.forEach(c => { const pv = previos.get(c.id); if(pv && pv.adjuntos) c.adjuntos = pv.adjuntos; });
  const lista = await conAdjuntos(correoBuzon, encontrados);
  const final = [];
  for(const c of lista){
    const previo = previos.get(c.id);
    if(previo){ final.push({ ...c, archivo: previo.archivo, adjuntos: previo.adjuntos || c.adjuntos }); salida.yaLeidos++; continue; }
    let extra = {};
    if(guardar && ctx){
      try{ extra = await guardarCorreoDeTutela({ correoBuzon, driveId: ctx.driveId, folderId: ctx.folderId, numero: noTutela, correo: c }); }
      catch(err){ salida.errores.push('No se pudo guardar el correo «' + (c.asunto || '').slice(0, 60) + '»: ' + mensajeError(err)); }
    }
    final.push({ ...c, ...extra, adjuntos: extra.adjuntos || c.adjuntos });
    salida.nuevos++;
  }
  // Varios correos que fallan por lo mismo (página desactualizada) se resumen en UN solo aviso en vez de repetirlo por cada correo.
  const desactualizada = salida.errores.filter(e => /desactualizada/.test(e));
  if(desactualizada.length > 1){
    salida.errores = salida.errores.filter(e => !/desactualizada/.test(e));
    salida.errores.unshift('La página quedó desactualizada (se publicó una versión nueva del portal): ' + desactualizada.length + ' correos no se pudieron guardar. Recárgala con Ctrl + F5 y vuelve a pulsar «Leer correos nuevos de esta tutela».');
  }
  final.forEach(c => { const a = areaDeCorreoTutela(c, indiceAreas, correoBuzon); if(a) c.area = a; });
  // Áreas a las que se les pidió pruebas (la solicitud más reciente: enviada, o en Borradores si todavía no se envía) y cuáles ya respondieron (✓) o faltan (✗).
  if(indiceAreas){
    try{
      const sols = await buscarSolicitudesPruebasDeTutela(correoBuzon, noTutela);
      const sol = sols.filter(s => s.enviado).pop() || sols[sols.length - 1];
      const respondieronSinPedir = () => {
        const m = new Map();
        final.forEach(c => { if(c.area && !c.area.juridica){ const k = c.area.entidad + '|' + c.area.area; if(!m.has(k)) m.set(k, { entidad: c.area.entidad, area: c.area.area, respondio: true, noSolicitada: true }); } });
        return Array.from(m.values());
      };
      if(!sol){
        const ya = respondieronSinPedir();
        salida.areasSolicitud = ya.length
          ? { sinSolicitud: true, enviada: false, areas: ya }
          : { areas: [], mensaje: 'Todavía no hay solicitud de pruebas de esta tutela (ni en Borradores ni en Enviados): no se le ha pedido nada a las áreas.' };
      }
      if(sol){
        const clave = a => a.entidad + '|' + a.area;
        const preferida = entidadPreferidaDeAsunto(sol.asunto);
        const pedidas = new Map();
        sol.para.forEach(email => {
          const f = elegirFilaAgenda((indiceAreas.get(email) || []).filter(x => x.entidad !== 'JURÍDICA'), preferida);
          if(!f) return;
          if(!pedidas.has(clave(f))) pedidas.set(clave(f), { entidad: f.entidad, area: f.area, respondio: false, _emails: new Set() });
          pedidas.get(clave(f))._emails.add(email);
        });
        const desde = sol.enviado && sol.fecha ? new Date(sol.fecha).getTime() : 0;
        final.forEach(c => {
          if(!c.area || c.area.juridica) return;
          if(desde && c.fechaISO && new Date(c.fechaISO).getTime() < desde) return;   // solo cuentan las respuestas posteriores a la solicitud
          const mm = /<([^>]+)>/.exec(c.de || '');
          const remitente = String((mm ? mm[1] : c.de) || '').trim().toLowerCase();
          pedidas.forEach(p => { if(p._emails.has(remitente) || clave(c.area) === p.entidad + '|' + p.area) p.respondio = true; });
        });
        const extras = respondieronSinPedir().filter(x => ![...pedidas.values()].some(p => p.entidad === x.entidad && p.area === x.area));
        salida.areasSolicitud = { enviada: !!sol.enviado, fecha: sol.fecha ? new Date(sol.fecha).toLocaleString('es-CO') : '', areas: Array.from(pedidas.values()).map(({ _emails, ...a }) => a).concat(extras) };
        if(!pedidas.size && !extras.length) salida.areasSolicitud.mensaje = 'La solicitud de pruebas no tiene destinatarios que estén en la agenda de áreas, así que no puedo saber qué áreas faltan.';
      }
    }catch(err){
      console.error('No se pudo revisar qué áreas respondieron la solicitud de pruebas:', err);
      salida.areasSolicitud = { areas: [], mensaje: 'No pude revisar la solicitud de pruebas: ' + (err && err.message ? err.message : err) };
    }
  }else{
    salida.areasSolicitud = { areas: [], mensaje: motivoSinAreas || 'No pude conocer las áreas.' };
  }
  salida.total = final.length;
  salida.correos = final;
  salida.rebotes = final.filter(c => c.rebote).map(c => ({ fecha: c.fecha, direcciones: c.rebote.direcciones, motivo: c.rebote.motivoCorto, asunto: c.asunto, enlace: c.enlace || '' }));
  if(guardar && ctx?.leido){
    const estado = ctx.leido.estado;
    // Se guardan en la lectura sin los campos que solo sirven en pantalla.
    estado.correosTutela = final.map(({ id, asunto, de, fecha, clase, adjuntos, resumen, archivo }) => ({ id, asunto, de, fecha, clase, adjuntos, resumen, archivo }));
    estado.correosVerificado = new Date().toLocaleString('es-CO');   // hasta cuándo se revisaron los correos nuevos (lista de seguimiento)
    try{ await escribirEstadoLectura(ctx.driveId, ctx.folderId, ctx.leido.ruta, estado); }
    catch(err){ salida.errores.push('No se pudo actualizar Lectura LexIA.txt: ' + (err.message || err)); }
  }
  return salida;
}

// Lista de seguimiento de una tutela (2026-10-13, pedido del usuario): qué pasos ya se hicieron y cuándo. Combina lo guardado en «Lectura LexIA.txt»
// (lectura, última revisión de correos, respuestas de las áreas) con lo que hay en Borradores y Enviados del buzón de Tutelas (solicitud de pruebas,
// aplazamiento y escrito de contestación). Nunca lanza: lo que no se pudo averiguar queda vacío y se anota en `errores`.
// Cada paso es { enviado: bool, fecha, borrador?: bool } o null si todavía no existe.
const RE_ESCRITO_ENVIADO = /remito\s+(la\s+|el\s+)?(contestaci[oó]n|impugnaci[oó]n|aclaraci[oó]n|alcance|nulidad|cumplimiento|requerimiento|modulaci[oó]n|correcci[oó]n)/i;
export async function estadoSeguimientoTutela({ correoBuzon, urlCarpeta, noTutela }){
  const salida = { leido: '', correosVerificadoHasta: '', respuestas: null, pruebas: null, aplazamiento: null, escrito: null, escritos: [], actuaciones: [], errores: [] };
  const n = String(noTutela || '').trim();
  if(!n) return salida;
  const fechaDe = iso => iso ? new Date(iso).toLocaleString('es-CO') : '';
  if(urlCarpeta){
    try{
      const { driveId, folderId } = await resolverCarpetaLexIAOneDrive(urlCarpeta);
      const leido = await leerEstadoLectura(driveId, folderId, n);
      if(leido){
        const e = leido.estado;
        salida.leido = e.analizado || '';
        salida.correosVerificadoHasta = e.correosVerificado || '';
        salida.actuaciones = e.actuaciones || [];
        const recibidas = e.respuestasAreas || [];
        if(recibidas.length){
          const sols = e.solicitudes || [];
          const areas = (sols[sols.length - 1]?.areas || []).filter(a => !a.noSolicitada);
          salida.respuestas = { cantidad: recibidas.length, fecha: recibidas[recibidas.length - 1].fecha || '', areasRespondieron: areas.filter(a => a.respondio).length, areasTotal: areas.length };
        }
      }
    }catch(err){ salida.errores.push('No se pudo leer la lectura de la tutela: ' + (err.message || err)); }
  }
  const re = new RegExp('(^|[^0-9])' + n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '([^0-9]|$)');
  const etiquetaAplazamiento = normalize('LexIA Solicitud de aplazamiento ' + n);
  const hallados = { pruebas: [], aplazamiento: [], escrito: [] };
  let fallos = 0;
  for(const [carpeta, orden, top] of [['drafts', 'createdDateTime', 150], ['sentitems', 'sentDateTime', 300]]){
    try{
      (await ultimosMensajesDeCarpeta(correoBuzon, carpeta, orden, top)).forEach(m => {
        const enviado = carpeta === 'sentitems';
        const paso = { enviado, borrador: !enviado, fecha: fechaDe(m.sentDateTime || m.createdDateTime), _t: String(m.sentDateTime || m.createdDateTime || '') };
        if(esSolicitudPruebasDeTutela(m, n)){ hallados.pruebas.push(paso); return; }
        const previo = String(m.bodyPreview || '');
        // Aplazamiento: por la etiqueta del borrador o por el saludo del correo («Buenas tardes, remito Aplazamiento por COLMÉDICA.»).
        if((m.categories || []).some(c => { const x = normalize(c); return x === etiquetaAplazamiento || x.startsWith(etiquetaAplazamiento + ' '); }) || (re.test(m.subject || '') && /remito\s+aplazamiento/i.test(previo))){ hallados.aplazamiento.push(paso); return; }
        // Escrito de contestación (o aclaración, impugnación, alcance…): correo enviado con el número de la tutela en el asunto cuyo texto dice
        // «Remito contestación por UMD con (1) anexo». Se manda a la entidad cliente, no al juzgado. `palabra` = de qué escrito se trata.
        const esc = enviado && re.test(m.subject || '') ? RE_ESCRITO_ENVIADO.exec(previo) : null;
        if(esc){ paso.palabra = normalize(esc[2]).slice(0, 6); hallados.escrito.push(paso); }
      });
    }catch(err){ fallos++; console.error('No se pudo revisar ' + carpeta + ' para el seguimiento:', err); }
  }
  if(fallos === 2) salida.errores.push('No se pudieron leer los Borradores ni los Enviados del buzón de Tutelas.');
  // De cada tipo se toma el más importante: uno enviado (el más reciente) antes que un borrador.
  const mejor = lista => {
    if(!lista.length) return null;
    const enviados = lista.filter(p => p.enviado).sort((a, b) => b._t.localeCompare(a._t));
    const p = enviados[0] || lista.sort((a, b) => b._t.localeCompare(a._t))[0];
    return { enviado: p.enviado, borrador: p.borrador, fecha: p.fecha };
  };
  salida.pruebas = mejor(hallados.pruebas);
  salida.aplazamiento = mejor(hallados.aplazamiento);
  salida.escrito = mejor(hallados.escrito);
  salida.escritos = hallados.escrito.map(p => ({ enviado: p.enviado, fecha: p.fecha, palabra: p.palabra }));
  return salida;
}

// ---------------------------------------------------------------------------
// Actuaciones ya hechas (2026-10-14, pedido del usuario: que el portal y el artefacto no se pisen). Cuando uno de los dos redacta un aplazamiento o un
// escrito lo anota en «Lectura LexIA.txt» (campo «actuaciones»); antes de rehacerlo, el otro lo ve y pide confirmar. Además se reconoce el correo
// ya creado o enviado en el buzón de Tutelas.
function claveClienteActuacion(c){
  const x = normalize(c || '');
  if(x.includes('aliansalud')) return 'aliansalud';
  if(x.includes('colm')) return 'colmedica';
  if(x.includes('umd') || x.includes('unidad')) return 'umd';
  return '';
}
export async function registrarActuacion(urlCarpeta, numero, act){
  const { driveId, folderId } = await resolverCarpetaLexIAOneDrive(urlCarpeta);
  const leido = await leerEstadoLectura(driveId, folderId, numero);
  if(!leido) return false;
  const estado = leido.estado;
  const nueva = { ...act, por: act.por || 'portal', fecha: act.fecha || new Date().toLocaleString('es-CO') };
  const misma = a => a.tipo === nueva.tipo && claveClienteActuacion(a.cliente) === claveClienteActuacion(nueva.cliente) && (nueva.tipo === 'aplazamiento' || nueva.tipo === 'pruebas' || normalize(a.detalle || '').slice(0, 6) === normalize(nueva.detalle || '').slice(0, 6));
  estado.actuaciones = [...(estado.actuaciones || []).filter(a => !misma(a)), nueva].slice(-40);
  await escribirEstadoLectura(driveId, folderId, leido.ruta, estado);
  return true;
}
// tipo: 'aplazamiento' o 'escrito'; detalle (solo escritos): contestacion, impugnacion, aclaracion, alcance…; cliente: nombre completo o vacío (cualquiera).
// Devuelve { existe, mensaje }.
// La última actuación anotada en la lectura (sin mirar el buzón): { tipo, cliente, por, fecha, ... } o null.
export async function buscarActuacionRegistrada(urlCarpeta, numero, tipo){
  const { driveId, folderId } = await resolverCarpetaLexIAOneDrive(urlCarpeta);
  const leido = await leerEstadoLectura(driveId, folderId, numero);
  return ((leido && leido.estado.actuaciones) || []).filter(a => a.tipo === tipo).pop() || null;
}
export async function hayActuacionPrevia({ correoBuzon, urlCarpeta, noTutela, tipo, cliente, detalle }){
  const s = await estadoSeguimientoTutela({ correoBuzon, urlCarpeta, noTutela });
  const ck = claveClienteActuacion(cliente);
  const nombre = tipo === 'aplazamiento' ? 'el aplazamiento' : 'el escrito' + (detalle ? ' («' + detalle + '»)' : '');
  const palabra = normalize(detalle || '').slice(0, 6);
  let correo = null;
  if(tipo === 'aplazamiento') correo = s.aplazamiento;
  else{
    const lista = (s.escritos || []).filter(x => !palabra || !x.palabra || x.palabra === palabra);
    correo = lista.length ? lista[lista.length - 1] : null;
  }
  if(correo && correo.enviado) return { existe: true, mensaje: 'El correo con ' + nombre + ' ya se envió el ' + correo.fecha + '.' };
  if(correo) return { existe: true, mensaje: 'Ya hay un borrador de correo con ' + nombre + ' (' + correo.fecha + ').' };
  const act = (s.actuaciones || []).filter(a => a.tipo === tipo && (!ck || !a.cliente || claveClienteActuacion(a.cliente) === ck) && (tipo === 'aplazamiento' || tipo === 'pruebas' || !palabra || !a.detalle || normalize(a.detalle).slice(0, 6) === palabra)).pop();
  if(act) return { existe: true, mensaje: 'Ya lo redactó ' + (act.por === 'artefacto' ? 'el artefacto (Plan B)' : 'el portal') + ' el ' + act.fecha + (act.cliente ? ' (' + act.cliente + ')' : '') + '.' };
  return { existe: false, mensaje: '' };
}

// Resumen breve de lo que ya llegó, para el robot de la solicitud de pruebas. Búsqueda rápida (sin guardar nada ni gastar IA).
// Nunca lanza: si algo falla, devuelve [] y la solicitud se crea como antes.
// Cómo se rotula un correo ya recibido para el robot de la solicitud de pruebas: si viene de un área de la agenda, se dice (verificado por la dirección del remitente).
export function claseDeCorreoParaRobot(c){
  if(c && c.rebote) return 'REBOTE — NO SE ENTREGÓ a ' + (c.rebote.direcciones.join(', ') || 'una dirección') + ' (' + c.rebote.motivoCorto + '): NO es una respuesta ni una prueba recibida';
  const a = c && c.area;
  if(!a) return c ? c.clase : '';
  return a.juridica ? 'área jurídica (notificó la tutela)' : 'ÁREA ' + a.area + ' (' + a.entidad + ') — YA RESPONDIÓ (verificado por su dirección)';
}
export async function correosRecibidosParaSolicitud(correoBuzon, noTutela, config = null){
  try{
    const lista = await conAdjuntos(correoBuzon, await buscarCorreosDeTutelaEnBuzon(correoBuzon, noTutela));
    let indice = null;
    if(config){ try{ indice = indiceDeAgenda(parsearAgendaFormato((await leerFormatoSolicitudPruebas(config)).texto)); }catch(err){ console.error('No se pudo leer la agenda de áreas:', err); } }
    lista.forEach(c => { const a = areaDeCorreoTutela(c, indice, correoBuzon); if(a) c.area = a; });
    return lista.map(c => ({ fecha: c.fecha, de: c.de, asunto: c.asunto, clase: claseDeCorreoParaRobot(c), area: c.area ? (c.area.area + ' (' + c.area.entidad + ')') : '', adjuntos: c.adjuntos || [], extracto: (c.resumen || '').slice(0, 700) }));
  }catch(err){
    console.error('No se pudieron revisar los correos ya recibidos de la tutela:', err);
    return [];
  }
}

// ---------------------------------------------------------------------------
// Escrito con LexIA desde el portal (Plan A, 2026-10-13). Piezas de Graph que usa src/lib/escritoRobot.js.

// Texto de un archivo por ruta o por id (null si no existe). Ej.: "/drives/<id>/root:/ARCHIVO.json:/content"
export async function graphLeerTexto(path){
  const token = await getGraphToken();
  const res = await fetch(`https://graph.microsoft.com/v1.0${path}`, { headers: { Authorization: `Bearer ${token}` } });
  return res.ok ? res.text() : null;
}
// Descarga un archivo (bytes) de SharePoint por unidad e id.
export async function graphDescargarArchivo(driveId, itemId){
  // 1) enlace de descarga temporal (el mismo mecanismo que ya usa el resto del portal); 2) respaldo: /content con el token.
  let url = '';
  let detalle = '';
  try{
    const item = await graphFetch(`/drives/${driveId}/items/${itemId}?$select=@microsoft.graph.downloadUrl`);
    url = item?.['@microsoft.graph.downloadUrl'] || '';
  }catch(err){ detalle = String(err.message || err).slice(0, 160); }
  if(url){
    const res = await fetch(url);
    if(res.ok) return { bytes: await res.arrayBuffer() };
    detalle = `enlace temporal: código ${res.status}`;
  }
  const token = await getGraphToken();
  const res2 = await fetch(`https://graph.microsoft.com/v1.0/drives/${driveId}/items/${itemId}/content`, { headers: { Authorization: `Bearer ${token}` } });
  if(!res2.ok) throw new Error(`No pude descargar el modelo de SharePoint (código ${res2.status}${detalle ? '; ' + detalle : ''}).`);
  return { bytes: await res2.arrayBuffer() };
}

// El caso de una tutela tal como se le da al robot: «Lectura LexIA.txt» sin el bloque JSON del final (repite todo), sin la sección 2 (el
// correo, ya resumido en la 3) y sin la 6 (los demás correos van como resumen aparte). Devuelve null si la tutela no tiene lectura.
const cacheCasoEscrito = new Map();   // «tutela|ligero» -> { t, v }: la lectura de la tutela se reutiliza unos segundos (se borra al reescribirla)
export async function prepararCasoParaEscrito(urlCarpeta, numeroTutela, { ligero = false, indiceRegistro = 0 } = {}){
  const claveCache = numeroTutela + '|' + (ligero ? 'L' + indiceRegistro : 'F');
  const hit = cacheCasoEscrito.get(claveCache);
  if(hit && Date.now() - hit.t < 90000) return hit.v;
  const { driveId, folderId } = await resolverCarpetaLexIAOneDrive(urlCarpeta);
  const leido = await leerEstadoLectura(driveId, folderId, numeroTutela);
  if(!leido) return null;
  const e = leido.estado;
  // Modo LIGERO (modelos fijos como el aplazamiento, que solo piden datos): solo el registro de ESE cliente y los datos del portal; sin anexos,
  // solicitud de pruebas, respuestas de las áreas ni correos. Los datos que se necesitan están en las secciones 1 y 3.
  const eTexto = ligero
    ? { ...e, registros: [(e.registros || [])[indiceRegistro] || (e.registros || [])[0]].filter(Boolean), documentos: [], omitidos: [], solicitudes: [], respuestasAreas: [], correosTutela: [] }
    : e;
  let t = construirTextoDesdeEstado(eTexto);
  const j = t.indexOf(MARCADOR_JSON_INICIO);
  if(j >= 0) t = t.slice(0, j);
  const s6 = t.indexOf('################ 6.');
  if(s6 >= 0) t = t.slice(0, s6);
  const a = t.indexOf('################ 2.'), b = t.indexOf('################ 3.');
  if(a >= 0 && b > a) t = t.slice(0, a) + t.slice(b);
  if(t.length > 30000) t = t.slice(0, 30000) + '…';
  // Los demás correos de la tutela, resumidos (si el abogado ya pulsó «Leer todos los correos de esta tutela»).
  // Los correos de la tutela son FUNDAMENTALES para contestar: los del juzgado y de las entidades entran con más detalle (hasta 2.500 caracteres)
  // que los de otros remitentes (800); del más antiguo al más reciente, con tope total.
  const correos = ligero ? '' : (e.correosTutela || []).filter(c => !esCorreoGeneradoPorElPortal(c.asunto)).slice(-25).map(c =>
    `${c.fecha || ''} | ${c.clase || ''} | De: ${c.de || ''} | Asunto: ${c.asunto || ''}${c.adjuntos && c.adjuntos.length ? ' | Adjuntos: ' + c.adjuntos.join('; ') : ''}\n   ${String(c.resumen || '').replace(/\s+/g, ' ').slice(0, c.clase === 'otro remitente' ? 800 : 2500)}`
  ).join('\n').slice(0, 20000);
  const resultado = { textoCaso: t, registros: e.registros || [], correosResumen: correos, driveId, folderId, ruta: leido.ruta };
  cacheCasoEscrito.set(claveCache, { t: Date.now(), v: resultado });
  return resultado;
}
// Guarda un archivo en la carpeta de la tutela ("<N> Tutela/<nombre>"). Devuelve la ruta usada.
export async function guardarArchivoEnTutela(urlCarpeta, numeroTutela, nombre, bytes, tipoMime){
  const { driveId, folderId } = await resolverCarpetaLexIAOneDrive(urlCarpeta);
  const ruta = `${numeroTutela} Tutela/${nombre}`;
  await graphFetch(`/drives/${driveId}/items/${folderId}:/${encodeURIComponent(ruta).replace(/%2F/g, '/')}:/content`, {
    method: 'PUT', headers: { 'Content-Type': tipoMime || 'application/octet-stream' }, body: bytes,
  });
  return ruta;
}

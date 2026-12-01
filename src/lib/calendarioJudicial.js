// Calendario judicial de los Términos (2026-12-01, pedido del usuario: «vacancia judicial y Semana Santa como días no hábiles… buscar dónde salga ese calendario y se pueda consultar»).
// En los términos judiciales en DÍAS no se cuentan los días de vacancia judicial (Código General del Proceso, art. 118). Las vacancias colectivas de la Rama Judicial son:
//   · Vacancia de fin de año: del 20 de diciembre al 10 de enero siguiente (Decreto 546 de 1971 y Ley 270 de 1996, art. 146; cada año el Consejo Superior de la Judicatura la anuncia en ramajudicial.gov.co).
//   · Vacancia de Semana Santa: la semana santa de cada año (de lunes a domingo de Pascua; jueves y viernes santos ya son festivos).
//   · Cierres extraordinarios que decrete el Consejo Superior (paros, ajustes, receso): se agregan a mano en la pestaña «Calendario judicial».
// La vacancia NO aplica a tutelas ni a habeas corpus, ni a los términos de caducidad: por eso el conteo de las tutelas y de RDL no la usa (ver el parámetro `vacancia` de lib/audienciasTerminos.js).
// Los despachos penales municipales y de ejecución de penas siguen trabajando en la vacancia; como los procesos del portal son civiles, laborales y contencioso-administrativos, se aplica a todos.
// Todo es editable: el calendario se guarda en SharePoint (ADMINISTRACION/Vencimientos/calendario-judicial.json) y se corrige en un solo lugar.

export const FUENTES_CALENDARIO = [
  { texto: 'Anuncios de vacancia judicial (Consejo Superior de la Judicatura)', url: 'https://www.ramajudicial.gov.co/web/consejo-superior-de-la-judicatura/historico-de-noticias' },
  { texto: 'Vacancia judicial durante Semana Santa (Rama Judicial)', url: 'https://www.ramajudicial.gov.co/-/vacancia-judicial-durante-semana-santa' },
  { texto: 'Excepciones de la vacancia judicial (Rama Judicial)', url: 'https://www.ramajudicial.gov.co/-/consulte-las-excepciones-de-la-vacancia-judicial' },
  { texto: 'Ley 270 de 1996 (art. 146, vacaciones colectivas)', url: 'https://www.funcionpublica.gov.co/eva/gestornormativo/norma.php?i=6548' },
];

const pad = n => String(n).padStart(2, '0');
const fmt = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

/** Domingo de Pascua (Meeus/Jones/Butcher) como Date local. */
export function domingoDePascua(anio){
  const a = anio % 19, b = Math.floor(anio / 100), c = anio % 100, d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  const mes = Math.floor((h + l - 7 * m + 114) / 31), dia = ((h + l - 7 * m + 114) % 31) + 1;
  return new Date(anio, mes - 1, dia);
}

/** Las vacancias que fija la ley para un año: [{ id, nombre, desde, hasta, base: true }]. */
export function vacanciasBase(anio){
  const pascua = domingoDePascua(anio);
  const lunesSanto = new Date(pascua.getFullYear(), pascua.getMonth(), pascua.getDate() - 6);
  return [
    { id: 'fin-anio-' + anio, nombre: 'Vacancia judicial de fin de año', desde: `${anio}-12-20`, hasta: `${anio + 1}-01-10`, base: true },
    { id: 'semana-santa-' + anio, nombre: 'Vacancia judicial de Semana Santa', desde: fmt(lunesSanto), hasta: fmt(pascua), base: true },
  ];
}

// ---------- configuración (se carga de SharePoint al abrir el portal) ----------
// { usarVacancias: true, desactivadas: ['semana-santa-2027'], extras: [{ id, nombre, desde, hasta }], actualizado, por }
// ajustes: { idDeLaVacancia: { desde, hasta } } cuando el Consejo Superior fija fechas distintas a las de la ley
let config = { usarVacancias: true, desactivadas: [], extras: [], ajustes: {} };
let rangosCache = null;
export function configurarCalendarioJudicial(nueva){
  config = { usarVacancias: true, desactivadas: [], extras: [], ajustes: {}, ...(nueva || {}) };
  config.ajustes = config.ajustes && typeof config.ajustes === 'object' && !Array.isArray(config.ajustes) ? config.ajustes : {};
  config.desactivadas = Array.isArray(config.desactivadas) ? config.desactivadas : [];
  config.extras = (Array.isArray(config.extras) ? config.extras : []).filter(x => x && /^\d{4}-\d{2}-\d{2}$/.test(x.desde || '') && /^\d{4}-\d{2}-\d{2}$/.test(x.hasta || ''));
  rangosCache = null;
}
export const calendarioJudicialActual = () => config;

const conAjuste = r => { const aj = config.ajustes && config.ajustes[r.id]; return aj && /^\d{4}-\d{2}-\d{2}$/.test(aj.desde || '') && /^\d{4}-\d{2}-\d{2}$/.test(aj.hasta || '') ? { ...r, desde: aj.desde, hasta: aj.hasta, ajustada: true } : r; };

// ---------- días marcados en el calendario del portal (2026-12-01) ----------
// El «Día de la Rama Judicial» se da cada año en la última semana antes de la vacancia pero el Consejo Superior no lo fija con anticipación: se agrega al calendario del portal («+ Otro evento» con el título
// «Día de la Rama Judicial») y desde ahí se toma para el cálculo: ese día no cuenta como hábil en los términos.
let diasCalendario = [];   // [{ fecha: AAAA-MM-DD, asunto }]
const sinTildes = s => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
export const esEventoDiaRama = asunto => /dia de la rama judicial/.test(sinTildes(asunto));
/** Reemplaza la lista con los eventos del calendario cuyo título es «Día de la Rama Judicial». */
export function registrarDiasDelCalendario(eventos){
  const vistos = new Set();
  diasCalendario = (eventos || []).filter(e => e && esEventoDiaRama(e.asunto) && /^\d{4}-\d{2}-\d{2}$/.test(e.fecha || '')).filter(e => !vistos.has(e.fecha) && vistos.add(e.fecha)).map(e => ({ fecha: e.fecha, asunto: e.asunto })).sort((a, b) => a.fecha.localeCompare(b.fecha));
}
/** Agrega uno recién creado en el calendario (sin esperar a volver a leerlo). → true si era un «Día de la Rama Judicial». */
export function agregarDiaDelCalendario(fecha, asunto){
  if(!esEventoDiaRama(asunto) || !/^\d{4}-\d{2}-\d{2}$/.test(fecha || '')) return false;
  registrarDiasDelCalendario([...diasCalendario, { fecha, asunto }]);
  return true;
}
export const diasDelCalendario = () => diasCalendario;

/** Todos los rangos que cuentan como vacancia (los de la ley de los años vecinos, sin los desactivados, y los cierres extraordinarios). */
function rangosActivos(){
  if(rangosCache) return rangosCache;
  const hoy = new Date().getFullYear();
  const lista = [];
  if(config.usarVacancias){
    for(let a = hoy - 2; a <= hoy + 3; a++) vacanciasBase(a).forEach(r => { if(!config.desactivadas.includes(r.id)) lista.push(conAjuste(r)); });
  }
  config.extras.forEach(x => lista.push({ ...x, base: false }));
  rangosCache = lista;
  return lista;
}
/** Todos los rangos de un año para mostrarlos y activarlos o desactivarlos: [{ id, nombre, desde, hasta, base, activa }]. */
export function rangosDelAnio(anio){
  const base = vacanciasBase(anio).map(r => ({ ...conAjuste(r), activa: !config.desactivadas.includes(r.id), legal: r }));
  const extras = config.extras.filter(x => x.desde.startsWith(String(anio)) || x.hasta.startsWith(String(anio))).map(x => ({ ...x, base: false, activa: true }));
  return [...base, ...extras];
}
/** ¿La fecha (AAAA-MM-DD) cae en vacancia judicial o en un cierre extraordinario? */
export function esVacanciaJudicial(iso){
  const f = String(iso || '').slice(0, 10);
  if(!f) return false;
  if(config.usarVacancias && diasCalendario.some(d => d.fecha === f)) return true;   // «Día de la Rama Judicial» marcado en el calendario del portal
  return rangosActivos().some(r => f >= r.desde && f <= r.hasta);
}
/** Nombre de la vacancia en que cae la fecha, o ''. */
export function nombreVacancia(iso){
  const f = String(iso || '').slice(0, 10);
  if(config.usarVacancias && diasCalendario.some(d => d.fecha === f)) return 'Día de la Rama Judicial';
  const r = rangosActivos().find(x => f >= x.desde && f <= x.hasta);
  return r ? r.nombre : '';
}

// ---------- términos afectados ----------
/**
 * Términos todavía vigentes cuyo vencimiento guardado cambia al aplicar la vacancia: [{ termino, guardado, nuevo, proceso }].
 * sumar(fechaNotificacion, dias, conVacancia) viene de lib/audienciasTerminos.js (se pasa para no importar en círculo).
 */
export function terminosAfectadosPorVacancia(terminos, procesos, sumar, hoyISO){
  const salida = [];
  (terminos || []).forEach(t => {
    const notif = String(t.FechaNotificacion || '').slice(0, 10), dias = t.DiasHabiles;
    if(!notif || !dias) return;
    const guardado = String(t.VencimientoTermino || '').slice(0, 10) || sumar(notif, dias, false);
    if(!guardado || guardado < hoyISO) return;
    const nuevo = sumar(notif, dias, true);
    if(nuevo && nuevo !== guardado) salida.push({ termino: t, guardado, nuevo, proceso: (procesos || []).find(p => String(p.id) === String(t.Proceso)) || null });
  });
  return salida.sort((a, b) => a.guardado.localeCompare(b.guardado));
}

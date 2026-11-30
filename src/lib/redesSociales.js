// Modelo compartido del informe «Redes sociales» (2026-11-12): lo usan la pestaña de Informes, el Excel, el PDF y el correo «Revisión de publicaciones».
// Los datos viven en public/data/redes-sociales.json (lectura de Bustral + páginas públicas de cada red).

export const MESES = ['enero','febrero','marzo','abril','mayo','junio','julio','agosto','septiembre','octubre','noviembre','diciembre'];
export const RED_NOMBRE = { linkedin: 'LinkedIn', tiktok: 'TikTok', youtube: 'YouTube', facebook: 'Facebook', instagram: 'Instagram', spotify: 'Spotify' };
export const ESTADO = {
  video_aprobado: { texto: 'Video aprobado', clase: 'badge-verde' },
  guion_aprobado: { texto: 'Guion aprobado', clase: 'badge-verde' },
  video_objetado: { texto: 'Video objetado', clase: 'badge-rojo' },
  por_aprobar: { texto: 'Por aprobar', clase: 'badge-naranja' },
};
export const BUSTRAL_CALENDARIO = 'https://app.bustral.com/dashboard/social';

export const mesDe = f => String(f || '').slice(0, 7);
export function fechaLarga(f){
  if(!f) return '—';
  const [a, m, d] = String(f).split('-').map(Number);
  return `${d} de ${MESES[m - 1]} de ${a}`;
}
export function fechaCorta(f){
  if(!f) return '—';
  const [, m, d] = String(f).split('-').map(Number);
  return `${d} ${MESES[m - 1].slice(0, 3)}`;
}
// «2026-11-04» → «04/11/2026»; con fecha y hora de objeción/aprobación («2026-11-05 14:30») deja también la hora.
export function fechaDMA(f){
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{1,2}:\d{2}))?/.exec(String(f || ''));
  return m ? `${m[3]}/${m[2]}/${m[1]}${m[4] ? ' ' + m[4] : ''}` : '';
}
export function diasEntre(a, b){
  return Math.round((new Date(b + 'T00:00:00') - new Date(a + 'T00:00:00')) / 86400000);
}
export function totalVistas(p){
  return Object.values(p.vistas || {}).reduce((s, n) => s + (Number(n) || 0), 0);
}
export function nombreMes(mes){
  const [a, n] = String(mes).split('-').map(Number);
  return `${MESES[n - 1][0].toUpperCase()}${MESES[n - 1].slice(1)} ${a}`;
}
export function mesesDisponibles(datos){
  const s = new Set();
  (datos.publicadas || []).forEach(p => s.add(mesDe(p.fecha)));
  (datos.programadas || []).forEach(p => s.add(mesDe(p.fecha)));
  return [...s].sort();
}

// «Hoy» del calendario: la fecha de la lectura más reciente de los datos (el calendario de Bustral, las publicaciones de las redes o la última sincronización). Con ella se decide si una pieza programada ya
// está vencida sin publicar; antes se usaba solo la fecha de la primera lectura (12-nov) y el calendario quedaba como si el tiempo no hubiera pasado.
export function fechaCalendario(datos){
  return [datos.leido, datos.bustralPanel && datos.bustralPanel.calendarioLeido, datos.publicacionesRedes && datos.publicacionesRedes.leido, datos.sincronizado && datos.sincronizado.fecha].filter(Boolean).sort().pop();
}

// Identificador de una publicación a partir de su enlace (YouTube, Instagram, TikTok): sirve para saber si dos enlaces son la misma publicación.
export function claveEnlace(u){
  const s = String(u || ''); let r;
  if((r = /(?:youtube\.com\/(?:watch\?v=|shorts\/|embed\/)|youtu\.be\/)([\w-]{11})/.exec(s))) return 'yt:' + r[1];
  if((r = /instagram\.com\/(?:[\w.]+\/)?(?:reel|reels|p)\/([\w-]+)/.exec(s))) return 'ig:' + r[1];
  if((r = /tiktok\.com\/.*\/video\/(\d+)/.exec(s))) return 'tt:' + r[1];
  return s;
}
// La pieza realmente publicada de una pieza programada: por su enlace exacto («piezaUrl», lo seguro cuando hay varias piezas el mismo día) y, si no lo tiene, por la fecha en que salió («publicadaComo»).
export function piezaPublicadaDe(datos, g){
  if(g.piezaUrl){
    const k = claveEnlace(g.piezaUrl);
    const p = datos.publicadas.find(x => Object.values(x.urls || {}).some(u => claveEnlace(u) === k));
    if(p) return p;
  }
  return g.publicadaComo ? datos.publicadas.find(p => p.fecha === g.publicadaComo) || null : null;
}

// Título que tiene en el calendario de Bustral cada publicación real, por su enlace (clave del enlace → título). Bustral y las redes nombran distinto la misma pieza (p. ej. «Reel 1 · Incidente de impacto
// fiscal (Parte 1)…» en Bustral y «Reforma pensional: ¿hay plata para arrancar?» en las redes), así que la tabla de todas las publicaciones los junta para poder buscar por cualquiera de los dos nombres.
export function titulosBustralPorEnlace(datos){
  const mapa = new Map();
  (datos.programadas || []).forEach(g => {
    const p = piezaPublicadaDe(datos, g);
    if(!p) return;
    Object.values(p.urls || {}).forEach(u => { if(u) mapa.set(claveEnlace(u), g.titulo); });
  });
  return mapa;
}

// Piezas del calendario de Bustral que coinciden con un texto buscado y que TODAVÍA NO aparecen publicadas en ninguna red (2026-11-25, pedido del usuario: al buscar «…(Parte 2)» en la tabla de todas las
// publicaciones, saber que esa pieza está programada pero sin publicar). Devuelve [{ titulo, fecha, estado, vencida }], de la más próxima a la más lejana.
const sinTildes = s => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ').trim();
export function piezasSinPublicarQueCoinciden(datos, texto){
  const t = sinTildes(texto);
  if(!t) return [];
  const hoy = fechaCalendario(datos) || '';
  return (datos.programadas || [])
    .filter(g => sinTildes(g.titulo).includes(t) && !piezaPublicadaDe(datos, g))
    .map(g => ({ titulo: g.titulo, fecha: g.fecha, estado: g.estado, vencida: !!g.fecha && !!hoy && String(g.fecha) < String(hoy).slice(0, 10) }))
    .sort((a, b) => String(a.fecha).localeCompare(String(b.fecha)));
}

// «Actualizar redes» (2026-11-27, pedido del usuario: «salió otra publicación y el portal no la detecta; la idea es que se actualice con este botón»): lo que se lee en vivo de YouTube y Spotify se
// fusiona con lo guardado. Cada publicación en vivo que no está guardada se agrega y, si encaja con una pieza programada que aún no figura como publicada, se enlaza con ella (misma pieza con otro
// nombre: Bustral y las redes titulan distinto) por cercanía de fecha y palabras del título. Devuelve { datos, nuevas: [{ item, pieza }] }; `datos` es una copia: no modifica lo guardado.
const PALABRAS_COMUNES = new Set(['para', 'como', 'sobre', 'desde', 'entre', 'donde', 'cuando', 'todo', 'todos', 'esta', 'este', 'estos', 'pero', 'cafe', 'laboral', 'parte', 'decreto', 'circular', 'durante', 'trabajo']);
function palabrasClave(t){
  return new Set(sinTildes(t).replace(/[^a-z0-9ñ ]+/g, ' ').split(' ').filter(w => w.length >= 5 && !PALABRAS_COMUNES.has(w) && !/^\d+$/.test(w)));
}
export function fusionarEnVivo(datos, vivo){
  const lista = (vivo && vivo.publicaciones) || [];
  if(!datos || !lista.length) return { datos, nuevas: [] };
  const conocidas = new Set();
  (datos.publicadas || []).forEach(p => Object.values(p.urls || {}).forEach(u => { if(u) conocidas.add(claveEnlace(u)); }));
  const enTabla = (datos.publicacionesRedes && datos.publicacionesRedes.publicaciones) || [];
  enTabla.forEach(e => { if(e.url) conocidas.add(claveEnlace(e.url)); });
  const desde = [...(datos.publicadas || []).map(p => p.fecha), ...enTabla.map(e => e.fecha)].filter(Boolean).sort()[0] || '0000-00-00';
  const nuevos = lista.filter(x => x.url && x.fecha && x.fecha >= desde && !conocidas.has(claveEnlace(x.url))).sort((a, b) => String(a.fecha).localeCompare(String(b.fecha)));
  if(!nuevos.length) return { datos, nuevas: [] };

  const sinPublicar = (datos.programadas || []).filter(g => !piezaPublicadaDe(datos, g));
  const tomadas = new Set();
  const enlaces = new Map();   // url nueva → programada
  const nuevas = [];
  nuevos.forEach(x => {
    const palabras = palabrasClave(x.titulo);
    let mejor = null, mejorPuntos = -1;
    sinPublicar.forEach(g => {
      if(tomadas.has(g)) return;
      const d = Math.abs(diasEntre(g.fecha, x.fecha));
      if(d > 14) return;
      const comunes = [...palabrasClave(g.titulo)].filter(w => palabras.has(w)).length;
      const puntos = comunes * 10 - d;
      if((comunes >= 1 || d === 0) && puntos > mejorPuntos){ mejor = g; mejorPuntos = puntos; }
    });
    if(mejor){ tomadas.add(mejor); enlaces.set(x.url, mejor); }
    nuevas.push({ item: x, pieza: mejor });
  });

  const publicadas = [...(datos.publicadas || []), ...nuevos.map(x => ({
    fecha: x.fecha, titulo: x.titulo, redes: [x.red], urls: { [x.red]: x.url }, vistas: x.vistas != null ? { [x.red]: x.vistas } : {}, reacciones: {}, vivo: true,
  }))];
  const programadas = (datos.programadas || []).map(g => { const x = [...enlaces.entries()].find(([, p]) => p === g); return x ? { ...g, piezaUrl: x[0], vivo: true } : g; });
  const filasTabla = nuevos.filter(x => x.red === 'youtube').map(x => ({ red: x.red, tipo: 'video', fecha: x.fecha, titulo: x.titulo, url: x.url, vistas: x.vistas, meGusta: null, comentarios: null, vivo: true }));
  const publicacionesRedes = datos.publicacionesRedes ? { ...datos.publicacionesRedes, publicaciones: [...filasTabla, ...enTabla] } : datos.publicacionesRedes;
  return { datos: { ...datos, publicadas, programadas, publicacionesRedes }, nuevas };
}

// Todo lo del mes: filas del calendario (programadas cruzadas con lo realmente publicado + publicadas sin programar), indicadores y más/menos vista.
export function calcularVistaMes(datos, mes){
  const hoy = fechaCalendario(datos);
  const publicadasMes = datos.publicadas.filter(p => mesDe(p.fecha) === mes);
  const programadasMes = datos.programadas.filter(p => mesDe(p.fecha) === mes);

  // Cada programada se cruza con su publicación real (misma pieza, a veces otro día).
  const filasProg = programadasMes.map(g => {
    const real = piezaPublicadaDe(datos, g);
    const salioEn = real ? real.fecha : (g.publicadaEn ? g.publicadaComo : null);
    let cumpl, diasVencida = null;
    if(salioEn){
      const d = diasEntre(g.fecha, salioEn);
      cumpl = d === 0 ? { texto: 'Publicada a tiempo', clase: 'badge-verde' }
        : d > 0 ? { texto: `Publicada con ${d} día${d > 1 ? 's' : ''} de retraso`, clase: 'badge-naranja' }
        : { texto: `Publicada ${-d} día${d < -1 ? 's' : ''} antes`, clase: 'badge-verde' };
    } else if(g.fecha < hoy){
      // Cuántos días lleva vencida (2026-11-25, pedido del usuario: «ya pasó harto tiempo y nada que se publica, que se note»): se cuenta hasta hoy de verdad, no solo hasta la última lectura de Bustral.
      const d = new Date(); const hoyReal = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      diasVencida = Math.max(diasEntre(g.fecha, hoy), diasEntre(g.fecha, hoyReal));
      cumpl = { texto: `Sin publicar · vencida hace ${diasVencida} día${diasVencida === 1 ? '' : 's'}`, clase: 'badge-rojo' };
    } else if(g.fecha === hoy){
      cumpl = { texto: 'Programada para hoy', clase: 'badge-naranja' };
    } else {
      cumpl = { texto: 'Pendiente', clase: 'badge-gris' };
    }
    // Bustral a veces mueve la pieza en su calendario a la fecha en que se publicó (`fechaActual`): el cumplimiento se sigue midiendo contra la fecha ORIGINAL.
    if(cumpl && g.fechaActual && g.fechaActual !== g.fecha) cumpl = { ...cumpl, nota: `Se mide contra la fecha original (${fechaCorta(g.fecha)}). Hoy Bustral tiene esta pieza el ${fechaCorta(g.fechaActual)}: la movió.` };
    return { tipo: 'programada', fecha: g.fecha, titulo: g.titulo, g, real, salioEn, cumpl, diasVencida };
  });
  const vinculadas = new Set(filasProg.filter(f => f.real).map(f => f.real.fecha + '|' + f.real.titulo));
  const filasPub = publicadasMes
    .filter(p => !vinculadas.has(p.fecha + '|' + p.titulo))
    .map(p => ({ tipo: 'publicada', fecha: p.fecha, titulo: p.titulo, p, cumpl: null }));
  const filas = [...filasProg, ...filasPub].sort((a, b) => a.fecha.localeCompare(b.fecha));

  // Piezas realmente publicadas en el mes (sin contarlas dos veces).
  const piezasPublicadas = filasPub.length + filasProg.filter(f => f.salioEn).length;
  const porRed = {};
  publicadasMes.forEach(p => (p.redes || []).forEach(r => { porRed[r] = (porRed[r] || 0) + 1; }));

  const programadas = filasProg.length;
  const cumplidas = filasProg.filter(f => f.salioEn).length;
  const aTiempo = filasProg.filter(f => f.salioEn && diasEntre(f.fecha, f.salioEn) <= 0).length;
  const vencidasSin = filasProg.filter(f => !f.salioEn && f.fecha < hoy).length;
  const aprobadas = filasProg.filter(f => ['video_aprobado', 'guion_aprobado'].includes(f.g.estado)).length;
  const objetadas = filasProg.filter(f => f.g.estado === 'video_objetado').length;

  // Más / menos vista: solo hay vistas públicas de YouTube y TikTok.
  const conVistas = publicadasMes
    .concat(filasProg.filter(f => f.g.vistas && !f.real).map(f => ({ ...f.g, fecha: f.g.publicadaComo || f.g.fecha, redes: ['youtube', 'spotify'] })))
    .map(p => ({ p, v: totalVistas(p) }))
    .filter(x => x.v > 0 || (x.p.vistas && Object.keys(x.p.vistas).length))
    .sort((a, b) => b.v - a.v);
  return {
    filas, piezasPublicadas, porRed, programadas, cumplidas, aTiempo, vencidasSin, aprobadas, objetadas,
    mas: conVistas[0] || null, menos: conVistas.length > 1 ? conVistas[conVistas.length - 1] : null,
    hayProgramacion: programadas > 0,
    pct: programadas ? Math.round(cumplidas / programadas * 100) : null,
  };
}

// Una fila lista para escribir (correo, Excel y PDF): todas las fechas de la pieza en un solo objeto.
// Bustral solo guarda el ESTADO actual de cada video (aprobado / objetado); no registra cuándo se aprobó u objetó. Si alguien lo anota a mano en el JSON
// (`aprobadoEl` / `objetadoEl`, «AAAA-MM-DD» o «AAAA-MM-DD HH:MM») sale en el informe; si no, queda «no lo registra Bustral».
export function novedadesDelMes(datos, mes){
  const vista = calcularVistaMes(datos, mes);
  const filas = vista.filas.map(f => {
    const g = f.tipo === 'programada' ? f.g : null;
    const pub = f.tipo === 'publicada' ? f.p : (f.real || null);
    const redes = f.tipo === 'publicada'
      ? (f.p.redes || [])
      : f.real ? (f.real.redes || [])
      : (g && g.publicadaEn) ? Object.keys(g.publicadaEn) : [];
    const salioEl = f.tipo === 'publicada' ? f.fecha : f.salioEn;
    const vistas = pub ? totalVistas(pub) + (g ? totalVistas(g) : 0) : (g ? totalVistas(g) : 0);
    return {
      titulo: f.titulo,
      programada: g ? g.fecha : null,
      estado: g ? (ESTADO[g.estado]?.texto || g.estado) : 'Publicada sin programación en Bustral',
      estadoClave: g ? g.estado : null,
      objetadoEl: g?.objetadoEl || null,
      aprobadoEl: g?.aprobadoEl || null,
      nota: g?.objecion || null,   // lo que escribió quien objetó la pieza en Bustral
      publicadaEl: salioEl || null,
      hora: (pub && pub.hora) || (g && g.horaPublicada) || null,
      redes: redes.map(r => RED_NOMBRE[r] || r),
      cumplimiento: f.cumpl ? f.cumpl.texto : 'Fuera del calendario',
      claseCumplimiento: f.cumpl ? f.cumpl.clase : 'badge-gris',
      vistas: vistas || null,
    };
  });
  return { vista, filas, noPublicadas: filas.filter(x => x.programada && !x.publicadaEl && x.programada < fechaCalendario(datos)) };
}

// «Seguidores nuevos del mes»: si hay un conteo guardado de hace ~30 días se calcula solo (hoy − entonces); si no, el dato de Bustral o «sin medir».
export function nuevosDe(datos, red, s){
  const hoy = new Date(datos.leido + 'T00:00:00');
  const previos = (datos.historialSeguidores || [])
    .map(h => ({ h, dias: Math.round((hoy - new Date(h.fecha + 'T00:00:00')) / 86400000) }))
    .filter(x => x.dias >= 25 && x.dias <= 40 && x.h[red] != null)
    .sort((a, b) => Math.abs(a.dias - 30) - Math.abs(b.dias - 30));
  if(previos.length && s.actuales != null) return { valor: s.actuales - previos[0].h[red], texto: `Seguidores de hoy menos los que había el ${fechaLarga(previos[0].h.fecha)} (conteo guardado).` };
  if(s.nuevos30d != null) return { valor: s.nuevos30d, texto: red === 'facebook' ? 'Los que se sumaron menos los que dejaron de seguirte en 30 días (dato de Bustral).' : 'Suscriptores ganados en los últimos 30 días (dato de Bustral).' };
  return { valor: null, texto: 'Aún no se puede medir: el conteo de hoy queda guardado y el próximo mes se calcula solo.' };
}
export const REDES_ORDEN = ['facebook', 'instagram', 'tiktok', 'youtube', 'spotify', 'linkedin'];

// Estadísticas por publicación (2026-11-23): de la más reciente a la más antigua, con vistas, me gusta y comentarios por red donde la red los entrega.
export function estadisticasPorPublicacion(datos){
  const suma = arr => arr.reduce((s, [, n]) => s + (Number(n) || 0), 0);
  return (datos.publicadas || []).slice().sort((a, b) => String(b.fecha).localeCompare(String(a.fecha))).map(p => {
    const vistas = Object.entries(p.vistas || {}).filter(([, n]) => n != null);
    const reac = Object.entries(p.reacciones || {}).filter(([, r]) => r);
    const meGusta = reac.filter(([, r]) => r.meGusta != null).map(([red, r]) => [red, r.meGusta]);
    const comentarios = reac.filter(([, r]) => r.comentarios != null).map(([red, r]) => [red, r.comentarios]);
    return { p, titulo: p.titulo, fecha: p.fecha, redes: p.redes || [], vistas, totalVistas: suma(vistas), meGusta, totalMeGusta: suma(meGusta), comentarios, totalComentarios: suma(comentarios) };
  });
}

// Comparativo «lo que dice Bustral» frente a «lo que realmente se publicó» (2026-12-01): las diferencias del mes que merecen atención, de la más grave a la más leve.
// → { items: [{ clave, nivel: 'alta' | 'media' | 'info', fecha, titulo, texto, fila }], resumen: { alta, media, info }, total }
export function comparativoMes(vista, hoyISO){
  const hoy = hoyISO || (() => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; })();
  const corto = s => { const t = String(s || '').replace(/\s+/g, ' ').trim(); return t.length > 140 ? t.slice(0, 138) + '…' : t; };
  const items = [];
  const poner = (clave, nivel, fila, texto) => items.push({ clave, nivel, fecha: fila.fecha, titulo: fila.titulo, texto, fila });
  (vista.filas || []).forEach(f => {
    if(f.tipo === 'publicada'){
      poner('sin_programar', 'info', f, 'Se publicó el ' + fechaCorta(f.fecha) + ' pero no está en el calendario de Bustral.');
      return;
    }
    const g = f.g;
    if(f.salioEn && g.estado === 'video_objetado'){
      poner('objetada_publicada', 'alta', f, 'Bustral la tiene como «Video objetado», pero ya se publicó el ' + fechaCorta(f.salioEn) + '.' + (g.objecion ? ' Objeción: ' + corto(g.objecion) : ''));
    }
    if(!f.salioEn && f.diasVencida){
      poner(g.estado === 'video_objetado' ? 'vencida_objetada' : 'vencida', 'alta', f, 'Sin publicar: venció el ' + fechaCorta(f.fecha) + ' (hace ' + f.diasVencida + (f.diasVencida === 1 ? ' día' : ' días') + ').' + (g.estado === 'video_objetado' ? ' Está detenida por una objeción de video.' : ''));
    }
    if(f.salioEn){
      const d = diasEntre(f.fecha, f.salioEn);
      if(d > 0) poner('retraso', 'media', f, 'Se publicó con ' + d + (d === 1 ? ' día' : ' días') + ' de retraso (programada ' + fechaCorta(f.fecha) + ', salió ' + fechaCorta(f.salioEn) + ').');
      if(d < 0) poner('antes', 'info', f, 'Se publicó ' + (-d) + (d === -1 ? ' día' : ' días') + ' antes de lo programado (programada ' + fechaCorta(f.fecha) + ', salió ' + fechaCorta(f.salioEn) + ').');
    }
    if(!f.salioEn && g.estado === 'guion_aprobado' && !f.diasVencida){
      const dias = diasEntre(hoy, g.fecha);
      if(dias >= 0 && dias <= 5) poner('cerca_sin_video', 'media', f, (dias === 0 ? 'Es para hoy' : 'Faltan ' + dias + (dias === 1 ? ' día' : ' días')) + ' y solo tiene el guion aprobado, sin video.');
    }
    if(!f.salioEn && g.estado === 'por_aprobar'){
      poner('por_aprobar', 'alta', f, 'Guion por aprobar en Bustral (para el ' + fechaCorta(g.fecha) + ').' + (g.aprobarAntes ? ' Si no se decide antes del ' + fechaCorta(g.aprobarAntes) + ', Bustral lo aprueba solo.' : ' Si no se decide en 2 días, Bustral lo aprueba solo.') + (g.sinGuion ? ' Todavía no tiene guion ni copy: hay que pedirle a la community que lo complete antes de aprobarla.' : ''));
    }
    if(!f.salioEn && g.estado === 'video_objetado' && !f.diasVencida){
      const dias = diasEntre(hoy, g.fecha);
      if(dias >= 0 && dias <= 3) poner('cerca_objetada', 'alta', f, (dias === 0 ? 'Es para hoy' : 'Faltan ' + dias + (dias === 1 ? ' día' : ' días')) + ' y Bustral la tiene como «Video objetado»: hay que corregirla o decidir si sale así.');
    }
    if(g.fechaActual && g.fechaActual !== g.fecha) poner('movida', 'info', f, 'Bustral la movió: programada ' + fechaCorta(g.fecha) + ', hoy la tiene el ' + fechaCorta(g.fechaActual) + '.');
  });
  const orden = { alta: 0, media: 1, info: 2 };
  items.sort((a, b) => orden[a.nivel] - orden[b.nivel] || String(a.fecha).localeCompare(String(b.fecha)));
  const resumen = { alta: 0, media: 0, info: 0 };
  items.forEach(i => { resumen[i.nivel]++; });
  return { items, resumen, total: items.length };
}

// Filas para la campana (2026-12-01): lo del informe de redes que pide acción — piezas vencidas sin publicar, objetadas que están por salir, guion sin video cerca de su fecha y datos de Bustral viejos.
// Mismas filas que usa la campana para los pendientes: { clave, tipo: 'redes', fecha, texto, responsable, vencido, color, etiqueta }. Se calculan con la última lectura guardada (la fecha va en el texto).
export function filasDeRedes(datos, hoyISO){
  if(!datos || !Array.isArray(datos.programadas)) return [];
  const hoy = hoyISO || (() => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; })();
  const meses = new Set([mesDe(hoy)]);
  const sig = new Date(Number(hoy.slice(0, 4)), Number(hoy.slice(5, 7)), 1);   // mes siguiente
  meses.add(`${sig.getFullYear()}-${String(sig.getMonth() + 1).padStart(2, '0')}`);
  const lectura = datos.bustralPanel?.calendarioLeido || datos.leido;
  const filas = [];
  const ver = new Set(['vencida', 'vencida_objetada', 'cerca_objetada', 'cerca_sin_video', 'por_aprobar']);
  [...meses].forEach(m => {
    const v = calcularVistaMes(datos, m);
    comparativoMes(v, hoy).items.filter(i => ver.has(i.clave)).forEach(i => {
      const vencida = i.clave === 'vencida' || i.clave === 'vencida_objetada';
      filas.push({
        clave: 'redes|' + i.clave + '|' + i.fecha + '|' + i.titulo, tipo: 'redes', fecha: i.fecha, hora: '', radicado: '', cliente: '', responsable: 'Soporte', vencido: vencida,
        texto: i.titulo + ' — ' + i.texto + ' (según la lectura de Bustral del ' + fechaCorta(lectura) + ')',
        color: i.nivel === 'alta' ? 'rojo' : 'naranja',
        etiqueta: i.clave === 'vencida' || i.clave === 'vencida_objetada' ? 'Vencida sin publicar' : i.clave === 'cerca_objetada' ? 'Objetada y por salir' : i.clave === 'por_aprobar' ? 'Por aprobar' : 'Sin video',
      });
    });
  });
  const edad = lectura ? diasEntre(lectura, hoy) : null;
  if(edad != null && edad > 8) filas.push({ clave: 'redes|datos-viejos|' + lectura, tipo: 'redes', fecha: hoy, hora: '', radicado: '', cliente: '', responsable: 'Soporte', vencido: false, texto: 'El calendario de Bustral se leyó hace ' + edad + ' días (Bustral entrega su reporte cada semana): hay que actualizar el informe de redes.', color: 'naranja', etiqueta: 'Datos viejos' });
  return filas.sort((a, b) => (a.color === b.color ? String(a.fecha).localeCompare(String(b.fecha)) : a.color === 'rojo' ? -1 : 1));
}

// Series para las gráficas del informe (2026-12-01).
/** Piezas publicadas y vistas (YouTube + TikTok) por mes, sin huecos: [{ mes: 'AAAA-MM', piezas, vistas }]. */
export function serieMensual(datos){
  const mapa = new Map();
  (datos.publicadas || []).forEach(p => {
    const m = mesDe(p.fecha); if(!m) return;
    const e = mapa.get(m) || { mes: m, piezas: 0, vistas: 0 };
    e.piezas += 1; e.vistas += totalVistas(p);
    mapa.set(m, e);
  });
  const claves = [...mapa.keys()].sort();
  if(!claves.length) return [];
  const salida = [];
  let [a, m] = claves[0].split('-').map(Number);
  const [af, mf] = claves[claves.length - 1].split('-').map(Number);
  while(a < af || (a === af && m <= mf)){
    const k = `${a}-${String(m).padStart(2, '0')}`;
    salida.push(mapa.get(k) || { mes: k, piezas: 0, vistas: 0 });
    m += 1; if(m > 12){ m = 1; a += 1; }
  }
  return salida;
}
/** Las piezas del mes con más vistas (YouTube y TikTok por separado), de más a menos: [{ titulo, fecha, total, partes: [{ red, valor }] }]. */
export function vistasPorPieza(datos, mes, max = 10){
  return (datos.publicadas || []).filter(p => mesDe(p.fecha) === mes)
    .map(p => ({ titulo: p.titulo, fecha: p.fecha, total: totalVistas(p), partes: Object.entries(p.vistas || {}).filter(([, v]) => Number(v) > 0).map(([red, valor]) => ({ red, valor: Number(valor) })).sort((x, y) => y.valor - x.valor) }))
    .filter(x => x.total > 0).sort((a, b) => b.total - a.total).slice(0, max);
}

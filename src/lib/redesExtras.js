// Foto semanal de seguidores y vínculos manuales pieza programada ↔ publicación (2026-12-01). Funciones puras: lo que se guarda vive en SharePoint (ADMINISTRACION/Redes) o, en modo demo, en el navegador;
// aquí solo se mezcla con los datos del informe y se calculan las sugerencias.
import { claveEnlace, diasEntre, piezaPublicadaDe } from './redesSociales';

const REDES_SEGUIDORES = ['facebook', 'instagram', 'tiktok', 'youtube', 'linkedin', 'spotify'];
export { REDES_SEGUIDORES };
const sinTildes = s => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\s+/g, ' ').trim();

// ---------- fotos de seguidores ----------
/** Une el historial guardado en el archivo con las fotos tomadas en el portal (por fecha; la del portal gana). Más antigua primero. */
export function mezclarHistorial(base, fotos){
  const mapa = new Map();
  (base || []).forEach(h => { if(h && h.fecha) mapa.set(h.fecha, { ...h }); });
  (fotos || []).forEach(h => { if(h && h.fecha) mapa.set(h.fecha, { ...(mapa.get(h.fecha) || {}), ...h }); });
  return [...mapa.values()].sort((a, b) => String(a.fecha).localeCompare(String(b.fecha)));
}
/** Agrega (o reemplaza la del mismo día) una foto: { fecha, facebook, instagram, … }. */
export function agregarFoto(fotos, foto){
  const sin = (fotos || []).filter(f => f.fecha !== foto.fecha);
  return [...sin, foto].sort((a, b) => String(a.fecha).localeCompare(String(b.fecha)));
}
/** Tendencia por red entre las dos últimas fotos que tienen ese dato: { red, hoy, antes, cambio, pct, desde, hasta, serie: [{ fecha, valor }] }. */
export function tendenciaSeguidores(historial){
  return REDES_SEGUIDORES.map(red => {
    const serie = (historial || []).filter(h => h[red] != null && Number.isFinite(Number(h[red]))).map(h => ({ fecha: h.fecha, valor: Number(h[red]) }));
    if(!serie.length) return { red, hoy: null, antes: null, cambio: null, pct: null, desde: null, hasta: null, serie };
    const ult = serie[serie.length - 1], ant = serie.length > 1 ? serie[serie.length - 2] : null;
    return { red, hoy: ult.valor, antes: ant ? ant.valor : null, cambio: ant ? ult.valor - ant.valor : null, pct: ant && ant.valor ? (ult.valor - ant.valor) / ant.valor * 100 : null, desde: ant ? ant.fecha : null, hasta: ult.fecha, serie };
  });
}
/** Aplica el historial mezclado y los conteos más recientes a una copia de los datos del informe. */
export function aplicarFotos(datos, fotos){
  if(!datos) return datos;
  if(!fotos || !fotos.length) return datos;
  const historial = mezclarHistorial(datos.historialSeguidores, fotos);
  const ultima = fotos.slice().sort((a, b) => String(a.fecha).localeCompare(String(b.fecha))).pop();
  const seguidores = (datos.seguidores || []).map(s => (ultima.fecha >= (datos.leido || '') && ultima[s.red] != null ? { ...s, actuales: Number(ultima[s.red]) } : s));
  return { ...datos, historialSeguidores: historial, seguidores, fechaSeguidores: ultima.fecha };
}

// ---------- vínculos manuales ----------
export const claveVinculo = g => sinTildes(g && g.titulo);
/** Aplica los vínculos guardados: la programada recibe su `piezaUrl` y, si esa publicación no estaba entre las publicadas, se agrega. */
export function aplicarVinculos(datos, vinculos){
  if(!datos || !vinculos || !Object.keys(vinculos).length) return datos;
  const publicadas = [...(datos.publicadas || [])];
  const programadas = (datos.programadas || []).map(g => {
    const v = vinculos[claveVinculo(g)];
    if(!v || !v.url) return g;
    const k = claveEnlace(v.url);
    if(!publicadas.some(p => Object.values(p.urls || {}).some(u => claveEnlace(u) === k))){
      publicadas.push({ fecha: v.fecha, titulo: v.titulo || g.titulo, redes: v.red ? [v.red] : [], urls: v.red ? { [v.red]: v.url } : {}, vistas: v.vistas != null && v.red ? { [v.red]: v.vistas } : {}, reacciones: {}, vinculada: true });
    }
    return { ...g, piezaUrl: v.url, vinculoManual: true };
  });
  return { ...datos, publicadas, programadas };
}
const PALABRAS_COMUNES = new Set(['para', 'como', 'sobre', 'desde', 'entre', 'donde', 'cuando', 'todo', 'todos', 'esta', 'este', 'estos', 'pero', 'cafe', 'laboral', 'parte', 'decreto', 'circular', 'durante', 'trabajo']);
const palabras = t => new Set(sinTildes(t).replace(/[^a-z0-9ñ ]+/g, ' ').split(' ').filter(w => w.length >= 5 && !PALABRAS_COMUNES.has(w) && !/^\d+$/.test(w)));
/**
 * Publicaciones que podrían ser la pieza programada `g`: las que aún no están enlazadas a otra pieza, con fecha entre 7 días antes y 30 después, de la más probable a la menos
 * (palabras del título en común y cercanía de fecha). → [{ clave, red, fecha, titulo, url, vistas, puntos, comunes, dias }]
 */
export function candidatosParaPieza(datos, g, max = 8){
  const usadas = new Set();
  // ya son de otra pieza programada: por su enlace exacto o por la fecha en que salió
  (datos.programadas || []).forEach(x => {
    if(x === g) return;
    if(x.piezaUrl) usadas.add(claveEnlace(x.piezaUrl));
    const real = piezaPublicadaDe(datos, x);
    if(real) Object.values(real.urls || {}).forEach(u => { if(u) usadas.add(claveEnlace(u)); });
  });
  const todas = [];
  (datos.publicadas || []).forEach(p => Object.entries(p.urls || {}).forEach(([red, url]) => { if(url) todas.push({ red, fecha: p.fecha, titulo: p.titulo, url, vistas: (p.vistas || {})[red] ?? null }); }));
  const tabla = (datos.publicacionesRedes && datos.publicacionesRedes.publicaciones) || [];
  tabla.forEach(e => { if(e.url) todas.push({ red: e.red, fecha: e.fecha, titulo: e.titulo, url: e.url, vistas: e.vistas ?? null }); });
  const vistas = new Set();
  const pg = palabras(g.titulo);
  return todas.filter(c => { const k = claveEnlace(c.url); if(vistas.has(k) || usadas.has(k)) return false; vistas.add(k); return true; })
    .map(c => {
      const dias = diasEntre(g.fecha, c.fecha);
      const comunes = [...palabras(c.titulo)].filter(w => pg.has(w)).length;
      return { ...c, clave: claveEnlace(c.url), dias, comunes, puntos: comunes * 10 - Math.abs(dias) };
    })
    .filter(c => c.dias >= -7 && c.dias <= 30)
    .sort((a, b) => b.puntos - a.puntos)
    .slice(0, max);
}

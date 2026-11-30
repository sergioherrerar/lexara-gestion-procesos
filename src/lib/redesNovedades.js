// Novedades de Bustral (2026-12-01): cada vez que se relee el calendario de Bustral, el portal compara los estados y las fechas de cada pieza con la «foto» de la lectura anterior y deja una novedad por cada cambio
// («Reel 3 pasó de Video objetado a Video aprobado», «Bustral movió la pieza del 14 al 16 de dic»…). La foto y las novedades se guardan en SharePoint (ADMINISTRACION/Redes/estados-bustral.json).
import { ESTADO, fechaCorta } from './redesSociales';
import { claveVinculo } from './redesExtras';

const nombreEstado = e => (ESTADO[e] && ESTADO[e].texto) || e || 'sin estado';
const BUENOS = new Set(['video_aprobado', 'guion_aprobado']);

/** { clave de la pieza: { titulo, fecha, estado } } con lo que dice hoy el calendario de Bustral. */
export function fotoEstados(datos){
  const m = {};
  ((datos && datos.programadas) || []).forEach(g => { m[claveVinculo(g)] = { titulo: g.titulo, fecha: g.fecha, estado: g.estado }; });
  return m;
}

/** Diferencias entre la foto anterior y la actual → [{ id, tipo, titulo, texto, positivo, detectado }]. */
export function diferenciasBustral(antes, ahora, detectado){
  const salida = [];
  Object.entries(ahora || {}).forEach(([k, n]) => {
    const a = (antes || {})[k];
    if(!a){
      salida.push({ id: 'nueva|' + k + '|' + n.fecha, tipo: 'nueva', titulo: n.titulo, texto: 'Pieza nueva en Bustral para el ' + fechaCorta(n.fecha) + ' (' + nombreEstado(n.estado) + ').', positivo: false, detectado });
      return;
    }
    if(a.estado !== n.estado){
      salida.push({ id: 'estado|' + k + '|' + n.estado, tipo: 'estado', titulo: n.titulo, texto: 'Cambió de «' + nombreEstado(a.estado) + '» a «' + nombreEstado(n.estado) + '».', positivo: BUENOS.has(n.estado) && !BUENOS.has(a.estado), detectado });
    }
    if(a.fecha !== n.fecha){
      salida.push({ id: 'fecha|' + k + '|' + n.fecha, tipo: 'fecha', titulo: n.titulo, texto: 'Bustral la movió del ' + fechaCorta(a.fecha) + ' al ' + fechaCorta(n.fecha) + '.', positivo: false, detectado });
    }
  });
  Object.entries(antes || {}).forEach(([k, a]) => {
    if(!(ahora || {})[k]) salida.push({ id: 'quitada|' + k, tipo: 'quitada', titulo: a.titulo, texto: 'Ya no aparece en el calendario de Bustral (estaba para el ' + fechaCorta(a.fecha) + ').', positivo: false, detectado });
  });
  return salida;
}

const diasDesde = f => Math.floor((Date.now() - new Date(f + 'T12:00:00').getTime()) / 86400000);
/** Las novedades que siguen vigentes (por defecto, de los últimos 7 días). */
export function novedadesVigentes(novedades, dias = 7){
  return (novedades || []).filter(n => n && n.detectado && diasDesde(n.detectado) <= dias);
}

/**
 * Actualiza el archivo de estados con la lectura actual. → { archivo, nuevas } donde `archivo` es lo que hay que guardar (o null si no hay nada que guardar).
 * · Sin archivo previo: solo se toma la foto de partida (no hay novedades que avisar).
 * · Con archivo de otra lectura: se calculan las diferencias y se conservan las novedades de los últimos 14 días.
 */
export function actualizarEstados(archivo, datos, hoyISO){
  const lectura = (datos.bustralPanel && datos.bustralPanel.calendarioLeido) || datos.leido;
  const foto = fotoEstados(datos);
  if(!archivo || !archivo.estados) return { archivo: { leido: lectura, estados: foto, novedades: [] }, nuevas: [] };
  if(archivo.leido === lectura) return { archivo: null, nuevas: [] };
  const nuevas = diferenciasBustral(archivo.estados, foto, hoyISO);
  return { archivo: { leido: lectura, estados: foto, novedades: [...nuevas, ...novedadesVigentes(archivo.novedades, 14)] }, nuevas };
}

/** Filas para la campana: una por novedad vigente. */
export function filasDeNovedades(novedades, lectura){
  return novedadesVigentes(novedades).map(n => ({
    clave: 'redes|novedad|' + n.id, tipo: 'redes', fecha: n.detectado, hora: '', radicado: '', cliente: '', responsable: 'Soporte', vencido: false,
    texto: n.titulo + ' — ' + n.texto + (lectura ? ' (lectura de Bustral del ' + fechaCorta(lectura) + ')' : ''),
    color: n.positivo ? 'verde' : 'gris', etiqueta: 'Novedad en Bustral',
  }));
}

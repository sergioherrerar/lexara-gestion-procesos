// Enlaces para llegar al AUTO de una actuación (2026-11-30, pedido del usuario: «las dos opciones para corroborar que sea el mismo»).
// La Rama solo entrega el nombre y la anotación de la actuación, no el archivo; el auto está en:
//   1. SAMAI (expediente digital, si el proceso es de lo contencioso administrativo): ver lib/samai.js.
//   2. El Drive de RDL: en cada informe diario de RDL el radicado trae un enlace al ÚLTIMO AUTO de ese proceso (un solo archivo, el del informe más reciente; NO uno por actuación).
// Las carpetas de RDL se leen de los informes del buzón de Gerencia (una sola lectura trae las de todos los procesos) y se recuerdan en este navegador.
import { leerInformesRDL } from './graph';
import { parsearInformeRDL } from './coberturaRDL';
import { CORREO_GERENCIA_ACCESO } from './solicitudAccesoExpediente';

const CLAVE = 'lexara.carpetasRDL.v2';   // v2 (2026-11-30): el enlace de RDL es el del ÚLTIMO AUTO del proceso (un archivo), no una carpeta; se guarda de qué informe y de qué actuaciones es
const VIGENCIA_MS = 6 * 60 * 60 * 1000;   // pasadas 6 horas se vuelven a leer los informes si el proceso no estaba
const DIAS = 120;

function leerCache(){
  try{ const o = JSON.parse(localStorage.getItem(CLAVE) || 'null'); return o && o.mapa ? o : null; }catch(e){ return null; }
}
function guardarCache(o){ try{ localStorage.setItem(CLAVE, JSON.stringify(o)); }catch(e){ /* sin almacenamiento: se lee cada vez */ } }

const hoyISO = () => new Date().toISOString().slice(0, 10);
function haceDias(n){ const d = new Date(); d.setDate(d.getDate() - n); return d.toISOString().slice(0, 10); }

/** Lo que ya se leyó de los informes de RDL (sin pedir nada): { cargado: hay lectura de las últimas 6 horas, entry: { drive, fechas[] } | null }. */
export function consultarCacheRDL(c21){
  const cache = leerCache();
  if(!cache || Date.now() - cache.t >= VIGENCIA_MS) return { cargado: false, entry: null };
  return { cargado: true, entry: cache.mapa[c21] || null };
}

/** Último auto que RDL enlazó de un proceso (c21 = los 21 primeros dígitos del radicado) → { drive, driveRecibido: 'AAAA-MM-DD' del informe, driveFechas: [fechas de las actuaciones de ese informe], fechas: [todas las que RDL reportó] } o null. */
export async function carpetaRDLDe(c21, { buzon = CORREO_GERENCIA_ACCESO || 'gerencia@lexaraabogados.com', forzar = false } = {}){
  const cache = leerCache();
  if(cache && !forzar && cache.mapa[c21]) return cache.mapa[c21];
  if(cache && !forzar && Date.now() - cache.t < VIGENCIA_MS) return null;   // ya se leyeron los informes hace poco y ese proceso no estaba
  const crudos = (await leerInformesRDL(buzon, haceDias(DIAS))).slice().sort((a, b) => String(b.recibido).localeCompare(String(a.recibido)));   // el informe más reciente primero
  const mapa = {};
  crudos.forEach(inf => parsearInformeRDL(inf.html, inf.recibido).forEach(f => {
    if(!f.c21) return;
    const e = mapa[f.c21] || (mapa[f.c21] = { drive: '', driveRecibido: '', driveFechas: [], fechas: [] });
    const fechasFila = (f.actuaciones || []).map(a => a.fecha).filter(Boolean);
    if(f.registro){ const m = /^(\d{2})-(\d{2})-(\d{4})$/.exec(f.registro); if(m) fechasFila.push(`${m[3]}-${m[2]}-${m[1]}`); }
    if(!e.drive && f.drive){ e.drive = f.drive; e.driveRecibido = inf.recibido || ''; e.driveFechas = [...new Set(fechasFila)]; }   // el enlace del informe más reciente = el último auto
    fechasFila.forEach(x => { if(!e.fechas.includes(x)) e.fechas.push(x); });
  }));
  guardarCache({ t: Date.now(), desde: haceDias(DIAS), hasta: hoyISO(), mapa, c21s: Object.keys(mapa) });
  return mapa[c21] || null;
}

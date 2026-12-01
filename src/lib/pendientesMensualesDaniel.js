// Pendientes mensuales de Daniel (2026-12-01, pedido del usuario): cada mes debe hacer el informe de procesos judiciales de cuatro clientes del portal — SOS, Grupo Colmédica, Colpatria y Famisanar.
// Son pendientes REALES (lista Pendientes): de Mónica Paola Quintero Jiménez para Daniel Santiago Flechas Aguilar, con vencimiento el ÚLTIMO DÍA de cada mes (si cae en fin de semana o festivo, el último día hábil
// anterior) y, en DICIEMBRE, el último día hábil ANTES de la vacancia judicial (un día antes de que empiece). Se crean solos diez días antes de su vencimiento y salen en la campana de Daniel y en Vencimientos; con «Hecho» pasan a Terminado y a Mónica le queda el aviso (así funciona la campana).
// No se duplican: si ya hay uno igual de ese mes (por ejemplo el que se creó a mano), no se vuelve a crear. Funciones puras, sin red.
import { festivosColombia } from './horasExtras.js';
import { rangosDelAnio } from './calendarioJudicial.js';

export const PENDIENTES_MENSUALES = [
  { id: 'sos', texto: 'Informe de procesos judiciales EPS SOS' },
  { id: 'colmedica', texto: 'Informe de procesos judiciales Grupo Colmédica' },
  { id: 'colpatria', texto: 'Informe de procesos judiciales Colpatria' },
  { id: 'famisanar', texto: 'Informe de procesos judiciales EPS Famisanar' },
];
export const DIAS_ANTES = 10;   // se crean 10 días antes de su vencimiento (así el de diciembre, que vence antes de la vacancia, también se crea a tiempo)

const sinTildes = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
const pad = n => String(n).padStart(2, '0');
function esHabil(iso){
  const [a, m, d] = iso.split('-').map(Number);
  const dow = new Date(Date.UTC(a, m - 1, d)).getUTCDay();
  return dow !== 0 && dow !== 6 && !festivosColombia(a).has(iso);
}
const sumarDias = (iso, n) => { const [a, m, d] = iso.split('-').map(Number); const x = new Date(a, m - 1, d + n); return `${x.getFullYear()}-${pad(x.getMonth() + 1)}-${pad(x.getDate())}`; };
/**
 * Vencimiento del mes (AAAA-MM-DD): el último día del mes, o el último día hábil anterior si cae en fin de semana o festivo.
 * En diciembre: el último día hábil anterior al inicio de la vacancia judicial de fin de año (que empieza el 20 de diciembre; si en el Calendario judicial se cambió la fecha, se usa esa).
 */
export function fechaVencimientoMes(anio, mes1){
  let limite = `${anio}-${pad(mes1)}-${pad(new Date(anio, mes1, 0).getDate())}`;
  if(mes1 === 12){
    const v = rangosDelAnio(anio).find(r => r.id === 'fin-anio-' + anio && r.activa);
    if(v) limite = sumarDias(v.desde, -1);   // el día antes de que empiece la vacancia
  }
  for(let d = limite; d >= `${anio}-${pad(mes1)}-01`; d = sumarDias(d, -1)) if(esHabil(d)) return d;
  return limite;
}
/** Desde qué fecha se crean los pendientes de ese mes (10 días antes de su vencimiento). */
export const fechaCreacionMes = (anio, mes1) => sumarDias(fechaVencimientoMes(anio, mes1), -DIAS_ANTES);

/** Las personas a las que va dirigido: busca a Daniel y a Mónica en Colaboradores. → { de, para } con sus nombres completos (o null si no hay Daniel). */
export function personasDeLosPendientes(colaboradores){
  const nombres = (colaboradores || []).map(c => c.Nombre).filter(Boolean);
  const para = nombres.find(n => /daniel/.test(sinTildes(n)) && /flechas/.test(sinTildes(n)));
  const de = nombres.find(n => /monica/.test(sinTildes(n)) && /quintero/.test(sinTildes(n))) || 'Mónica Paola Quintero Jiménez';
  return para ? { de, para } : null;
}

/**
 * Los pendientes de este mes que todavía no existen: [{ id, texto, fecha }]. Solo desde 10 días antes de su vencimiento. Se considera que ya existe si hay un Pendiente con ese mismo texto, para Daniel, con fecha en este mes
 * (en cualquier estado). `pendientes`: la lista de Pendientes del portal.
 */
export function pendientesMensualesFaltantes({ hoy, pendientes, colaboradores }){
  const personas = personasDeLosPendientes(colaboradores);
  if(!personas) return [];
  const [anio, mes1] = hoy.split('-').map(Number);
  const prefijo = `${anio}-${pad(mes1)}-`;
  const fecha = fechaVencimientoMes(anio, mes1);
  if(hoy < fechaCreacionMes(anio, mes1)) return [];
  return PENDIENTES_MENSUALES.filter(t => !(pendientes || []).some(p =>
    sinTildes(p.Pendiente) === sinTildes(t.texto) && sinTildes(p.PendientePara) === sinTildes(personas.para) && String(p.FechaPendiente || '').slice(0, 10).startsWith(prefijo)
  )).map(t => ({ ...t, fecha, de: personas.de, para: personas.para }));
}

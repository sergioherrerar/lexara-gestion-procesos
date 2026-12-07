// Búsqueda de Procesos judiciales (2026-12-07, pedido del usuario: «que se pueda buscar cualquier número de proceso del histórico, el largo, el corto, todos, y el número de contrato»).
// Un proceso coincide si lo escrito aparece en CUALQUIERA de: número corto (Radicado), No. completo, Histórico de números completos (y los cortos que salen de esos largos),
// No. de contrato, Cliente, Apoderado o Despacho. Los números se comparan sin guiones, puntos ni espacios; los textos sin tildes, sin mayúsculas y por palabras
// (todas las palabras escritas deben estar, en cualquier orden, ignorando «de», «del» y «la»: «pro 26 julio 2024-127» encuentra «Pro 26 Julio de 2024-127»).
import { numeroCortoDeRadicadoLargo } from './graph';

const sinTildes = (v) => String(v == null ? '' : v).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const soloDigitos = (v) => String(v == null ? '' : v).replace(/\D/g, '');
const PALABRAS_VACIAS = new Set(['de', 'del', 'la', 'el', 'los', 'las']);
const quitarHtml = (v) => String(v == null ? '' : v).replace(/<[^>]*>/g, ' ');

function palabras(texto){
  return sinTildes(quitarHtml(texto)).split(/[^a-z0-9ñ]+/).filter(w => w && !PALABRAS_VACIAS.has(w));
}

/** Números cortos (AAAA-NNNNN) de todos los números largos de un texto (No. completo o Histórico), también si están pegados a otros. */
function cortosDeTexto(texto){
  const salida = new Set();
  const t = String(texto || '');
  // Cada número largo viene separado por espacios/saltos; si trae guiones (11001-31-05-012-2026-00117-00) se leen los dígitos completos.
  t.split(/[\s;,]+/).forEach(trozo => { const c = numeroCortoDeRadicadoLargo(trozo); if(c) salida.add(c); });
  const c2 = numeroCortoDeRadicadoLargo(t); if(c2) salida.add(c2);
  return salida;
}

/** Todos los números de un proceso, en dígitos sueltos, más sus cortos «AAAA-NNNNN». */
export function numerosDelProceso(p){
  const crudos = [p.Radicado, p.NoCompleto, p.HistoricoNumerosCompletos];
  const digitos = [];
  crudos.forEach(v => String(v || '').split(/[\s;,]+/).forEach(trozo => { const d = soloDigitos(trozo); if(d) digitos.push(d); }));
  const cortos = new Set();
  crudos.forEach(v => cortosDeTexto(v).forEach(c => cortos.add(c)));
  // El Radicado ya suele ser el corto («2021-01428»): se acepta tal cual, rellenando el consecutivo a 5 dígitos.
  String(p.Radicado || '').split(/[\s;,]+/).forEach(trozo => { const m = trozo.match(/^(\d{4})\D+(\d{1,5})$/); if(m) cortos.add(`${m[1]}-${m[2].padStart(5, '0')}`); });
  return { digitos, cortos };
}

/** Prepara la consulta una sola vez (rápido para filtrar 171+ procesos). */
export function prepararConsulta(texto){
  const q = String(texto || '').trim();
  if(!q) return null;
  const sinEspacios = q.replace(/\s+/g, '');
  const esNumero = /^[0-9\s.\-–\/]+$/.test(q);
  const digitos = esNumero ? soloDigitos(q) : '';
  // «2021-1428», «2021 01428», «2021/1428» → corto AAAA-NNNNN
  const m = q.match(/^(\d{4})\s*[-–\/\s.]\s*(\d{1,5})$/);
  const corto = m ? `${m[1]}-${m[2].padStart(5, '0')}` : '';
  return { q, minusculas: sinTildes(q), palabras: palabras(q), esNumero, digitos, corto, sinEspacios: sinTildes(sinEspacios) };
}

function coincidenPalabras(consulta, texto){
  if(!consulta.palabras.length) return false;
  const h = palabras(texto);
  if(!h.length) return false;
  const juntas = h.join(' ');
  // Cada palabra escrita debe estar como palabra completa o como comienzo/fragmento de alguna (2026 encuentra 2026; «127» encuentra «2024-127»).
  return consulta.palabras.every(w => juntas.includes(w));
}

/** ¿Este proceso coincide con la consulta ya preparada? */
export function procesoCoincide(p, consulta){
  if(!consulta) return true;
  // 1) Números del proceso (corto, largo, histórico, cortos derivados).
  const { digitos, cortos } = numerosDelProceso(p);
  if(consulta.corto && cortos.has(consulta.corto)) return true;
  if(consulta.esNumero && consulta.digitos.length >= 4 && digitos.some(d => d.includes(consulta.digitos))) return true;
  // Texto libre en los números (por si trae letras) y en el contrato.
  const numerosTexto = [p.Radicado, p.NoCompleto, p.HistoricoNumerosCompletos].map(v => sinTildes(v)).join(' ');
  if(numerosTexto.includes(consulta.minusculas)) return true;
  // 2) Contrato: texto tal cual o por palabras; también «sin espacios» (pro26julio2024127) y solo dígitos si lo escrito es número (2024-127).
  const contrato = quitarHtml(p.NumeroContrato);
  if(contrato){
    if(sinTildes(contrato).includes(consulta.minusculas)) return true;
    if(coincidenPalabras(consulta, contrato)) return true;
    if(consulta.sinEspacios.length >= 4 && sinTildes(contrato).replace(/\s+/g, '').includes(consulta.sinEspacios)) return true;
    if(consulta.esNumero && consulta.digitos.length >= 4 && soloDigitos(contrato).includes(consulta.digitos)) return true;
  }
  // 3) Personas y despacho.
  return [p.Cliente, p.Apoderado, p.Despacho].some(v => {
    const t = quitarHtml(v);
    return !!t && (sinTildes(t).includes(consulta.minusculas) || coincidenPalabras(consulta, t));
  });
}

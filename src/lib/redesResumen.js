// Resumen automático del mes (2026-12-01): las conclusiones que normalmente se escribirían a mano para el informe de redes, calculadas con los mismos datos del informe.
// → [{ tipo: 'bien' | 'atencion' | 'info', texto }]: cada punto es una frase lista para leer o copiar.
import { calcularVistaMes, comparativoMes, filasDeRedes, totalVistas, fechaCorta, serieMensual, MESES, RED_NOMBRE } from './redesSociales';
import { tendenciaSeguidores } from './redesExtras';

const fmt = n => Number(n).toLocaleString('es-CO');
const corto = (t, max = 48) => { const s = String(t || '').replace(/\s+/g, ' ').trim(); const antes = s.split(' · ')[0]; const base = /^(Reel|Café|Corto|Historia)\b/i.test(antes) && antes.length <= 12 ? antes : s; return base.length > max ? base.slice(0, max - 1) + '…' : base; };
const lista = a => (a.length <= 1 ? a.join('') : a.slice(0, -1).join(', ') + ' y ' + a[a.length - 1]);
const plural = (n, uno, varios) => (n === 1 ? uno : varios);

export function resumenDelMes(datos, mes, hoyISO){
  if(!datos || !mes) return [];
  const vista = calcularVistaMes(datos, mes);
  const nombreMes = MESES[Number(mes.slice(5, 7)) - 1];
  const puntos = [];

  // 1. Producción y cumplimiento del calendario
  if(vista.piezasPublicadas > 0 || vista.hayProgramacion){
    const porRed = Object.entries(vista.porRed || {}).map(([r, n]) => `${RED_NOMBRE[r] || r}: ${n}`);
    let texto = `En ${nombreMes} salieron ${vista.piezasPublicadas} ${plural(vista.piezasPublicadas, 'pieza', 'piezas')}${porRed.length ? ' (' + porRed.join(' · ') + ')' : ''}.`;
    let tipo = 'info';
    if(vista.hayProgramacion && vista.piezasPublicadas === 0){
      texto = `${nombreMes[0].toUpperCase() + nombreMes.slice(1)} tiene ${vista.programadas} ${plural(vista.programadas, 'pieza programada', 'piezas programadas')} en Bustral y todavía no sale ninguna.`;
    }else if(vista.hayProgramacion){
      texto += ` Del calendario de Bustral salieron ${vista.cumplidas} de ${vista.programadas} (${vista.pct}%), ${vista.aTiempo} a tiempo.`;
      tipo = vista.pct >= 80 ? 'bien' : 'atencion';
    }
    puntos.push({ tipo, texto });
  }

  // 1b. Frente al mes anterior
  const serie = serieMensual(datos);
  const i = serie.findIndex(s => s.mes === mes);
  if(i > 0 && serie[i].piezas > 0){
    const a = serie[i - 1], h = serie[i];
    const dp = h.piezas - a.piezas;
    const pv = a.vistas > 0 ? Math.round((h.vistas - a.vistas) / a.vistas * 100) : null;
    puntos.push({ tipo: (pv != null && pv < 0) ? 'atencion' : 'info', texto: `Frente a ${MESES[Number(a.mes.slice(5, 7)) - 1]}: ${dp === 0 ? 'las mismas piezas' : (dp > 0 ? '+' : '') + dp + ' ' + (Math.abs(dp) === 1 ? 'pieza' : 'piezas')} y ${fmt(h.vistas)} vistas${pv != null ? ' (' + (pv > 0 ? '+' : '') + pv + '%)' : ''}.` });
  }

  // 2. Lo que mejor funcionó
  if(vista.mas){
    const v = totalVistas(vista.mas.p);
    puntos.push({ tipo: 'bien', texto: `La pieza más vista fue «${corto(vista.mas.p.titulo, 70)}» con ${fmt(v)} vistas (sumando las redes que entregan vistas).` + (vista.menos ? ` La menos vista, «${corto(vista.menos.p.titulo, 70)}», tuvo ${fmt(totalVistas(vista.menos.p))}.` : '') });
  }

  // 3. Diferencias entre Bustral y lo publicado
  const comp = comparativoMes(vista, hoyISO);
  if(comp.total){
    const por = k => comp.items.filter(i => i.clave === k);
    const partes = [];
    const objPub = por('objetada_publicada');
    if(objPub.length) partes.push(`${objPub.length} ${plural(objPub.length, 'pieza objetada', 'piezas objetadas')} en Bustral que igual ${plural(objPub.length, 'se publicó', 'se publicaron')} (${lista(objPub.slice(0, 4).map(i => corto(i.titulo, 12)))})`);
    const venc = [...por('vencida'), ...por('vencida_objetada')];
    if(venc.length){ const d = venc.map(i => i.fila.diasVencida || 0).sort((a, b) => b - a)[0]; partes.push(`${venc.length} ${plural(venc.length, 'vencida', 'vencidas')} sin publicar (${lista(venc.slice(0, 3).map(i => corto(i.titulo, 12)))}${d ? ', la más atrasada hace ' + d + ' días' : ''})`); }
    if(partes.length) puntos.push({ tipo: 'atencion', texto: 'Para atender: ' + lista(partes) + '.' });
    const retr = por('retraso');
    if(retr.length){ const peor = retr.map(i => diasRetraso(i)).sort((a, b) => b - a)[0]; puntos.push({ tipo: 'info', texto: `${retr.length} ${plural(retr.length, 'pieza salió', 'piezas salieron')} con retraso frente al calendario${peor ? ' (el mayor, ' + peor + (peor === 1 ? ' día' : ' días') + ')' : ''}.` }); }
  }else if(vista.hayProgramacion){
    puntos.push({ tipo: 'bien', texto: 'Sin diferencias entre el calendario de Bustral y lo publicado.' });
  }

  // 4. Crecimiento de seguidores
  const tend = tendenciaSeguidores(datos.historialSeguidores).filter(t => t.cambio != null);
  if(tend.length){
    const desde = tend.map(t => t.desde).sort()[0];
    puntos.push({ tipo: 'info', texto: `Seguidores desde la foto del ${fechaCorta(desde)}: ${tend.map(t => `${RED_NOMBRE[t.red]} ${t.cambio > 0 ? '+' : ''}${fmt(t.cambio)}`).join(', ')}.` });
  }else{
    puntos.push({ tipo: 'info', texto: 'Aún no hay dos fotos de seguidores para medir el crecimiento: anota la foto semanal en la pestaña Redes.' });
  }

  // 5. Lo que viene
  const filas = filasDeRedes(datos, hoyISO).filter(f => f.etiqueta === 'Por aprobar' || f.etiqueta === 'Sin video' || f.etiqueta === 'Objetada y por salir');
  if(filas.length){
    const ap = filas.filter(f => f.etiqueta === 'Por aprobar'), sv = filas.filter(f => f.etiqueta === 'Sin video'), ob = filas.filter(f => f.etiqueta === 'Objetada y por salir');
    const partes = [];
    if(ap.length) partes.push(`${ap.length} ${plural(ap.length, 'guion por aprobar', 'guiones por aprobar')}`);
    if(sv.length) partes.push(`${sv.length} ${plural(sv.length, 'pieza próxima', 'piezas próximas')} sin video`);
    if(ob.length) partes.push(`${ob.length} ${plural(ob.length, 'objetada', 'objetadas')} a punto de salir`);
    puntos.push({ tipo: 'atencion', texto: 'Por delante: ' + lista(partes) + '.' });
  }
  return puntos;
}
function diasRetraso(i){ const m = /con (\d+) d/.exec(i.texto || ''); return m ? Number(m[1]) : 0; }

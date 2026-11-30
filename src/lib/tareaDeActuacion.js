// De la actuación a la tarea (2026-11-30, pedido del usuario): a partir del nombre de una actuación de la Rama se sugiere el PENDIENTE que normalmente deja (qué hacer y en cuántos días).
// Son solo sugerencias: el abogado las corrige en el formulario antes de crear nada, y el pendiente solo se guarda al presionar «Crear pendiente».
const norm = s => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\s+/g, ' ').trim();

const REGLAS = [
  { re: /alegatos|alegar/, texto: 'Presentar alegatos de conclusión', dias: 5 },
  { re: /^(sentencia|fallo)|sentencia de /, texto: 'Revisar la sentencia y decidir si se apela o se pide aclaración', dias: 3 },
  { re: /dictamen|pericial|peritaje/, texto: 'Revisar el dictamen pericial y decidir si se solicita aclaración o se contradice', dias: 5 },
  { re: /traslado|corre traslado/, texto: 'Pronunciarse sobre el traslado', dias: 3 },
  { re: /requer|requier/, texto: 'Atender el requerimiento del despacho', dias: 3 },
  { re: /desist/, texto: 'Revisar el desistimiento y confirmar con el cliente', dias: 3 },
  { re: /recurso|reposicion|apelacion|suplica|queja/, texto: 'Hacer seguimiento al recurso', dias: 5 },
  { re: /inadmite/, texto: 'Subsanar la demanda dentro del término', dias: 3 },
  { re: /admite|avoca/, texto: 'Verificar la notificación del auto admisorio y el término de contestación', dias: 3 },
  { re: /nulidad/, texto: 'Pronunciarse sobre la nulidad', dias: 3 },
  { re: /pruebas|decreta/, texto: 'Preparar la práctica de las pruebas decretadas', dias: 5 },
  { re: /audiencia|fija fecha|fijar fecha|diligencia/, texto: 'Preparar la audiencia', dias: 0, antesDeAudiencia: 3 },
  { re: /medida cautelar|embargo|secuestro/, texto: 'Hacer seguimiento a la medida cautelar', dias: 5 },
  { re: /^auto|providencia|ordena|resuelve|decide|niega|concede|aprueba/, texto: 'Revisar el auto y definir qué sigue', dias: 3 },
];

function sumarDias(iso, n){
  const [a, m, d] = String(iso).slice(0, 10).split('-').map(Number);
  const f = new Date(a, m - 1, d + n);
  return `${f.getFullYear()}-${String(f.getMonth() + 1).padStart(2, '0')}-${String(f.getDate()).padStart(2, '0')}`;
}

/**
 * Pendiente sugerido para una actuación. → { texto, fecha, observacion }
 * act: { actuacion, anotacion, fecha }; hoy: 'AAAA-MM-DD'; audienciaISO: fecha de la audiencia si la actuación trae una (el pendiente se pone unos días antes).
 */
export function sugerirPendienteDeActuacion(act, hoy, audienciaISO){
  const nombre = norm(act && act.actuacion);
  const regla = REGLAS.find(r => r.re.test(nombre)) || { texto: 'Revisar «' + String((act && act.actuacion) || 'la actuación').trim() + '»', dias: 3 };
  let fecha = sumarDias(hoy, regla.dias || 0);
  if(regla.antesDeAudiencia && audienciaISO){
    const antes = sumarDias(audienciaISO, -regla.antesDeAudiencia);
    fecha = antes >= hoy ? antes : audienciaISO >= hoy ? audienciaISO : hoy;
  }
  const f = String((act && act.fecha) || '').slice(0, 10);
  const [a, m, d] = f.split('-');
  return {
    texto: regla.texto,
    fecha,
    observacion: 'Desde la Rama Judicial' + (f ? ' · actuación del ' + d + '-' + m + '-' + a : '') + ': ' + String((act && act.actuacion) || '').trim() + (act && act.anotacion ? ' — ' + String(act.anotacion).replace(/\s+/g, ' ').trim().slice(0, 160) : ''),
  };
}

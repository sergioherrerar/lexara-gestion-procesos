import { useMemo } from 'react';
import { resumenDelMes } from '../lib/redesResumen';
import { MESES } from '../lib/redesSociales';

// «Lo más importante del mes» (2026-12-01): las conclusiones del informe escritas solas, para leer de un vistazo o copiar al correo de Bustral o a un reporte.
const MARCA = { bien: { clase: 'bien', icono: '✓' }, atencion: { clase: 'atencion', icono: '!' }, info: { clase: 'info', icono: 'i' } };

// Qué significa cada icono del resumen (2026-12-01, pedido del usuario: una tabla al lado con el significado)
const LEYENDA = [
  { tipo: 'bien', nombre: 'Verde (✓): va bien', detalle: 'No hay que hacer nada. Por ejemplo, el calendario de Bustral se cumplió en un 80% o más.' },
  { tipo: 'atencion', nombre: 'Naranja (!): atender o revisar', detalle: 'Hay algo por resolver: piezas objetadas o vencidas sin publicar, guiones por aprobar, vistas que bajaron o menos del 80% del calendario cumplido.' },
  { tipo: 'info', nombre: 'Gris (i): solo informa', detalle: 'Es un dato para saber (comparación con el mes anterior, retrasos, fotos de seguidores). No pide ninguna acción.' },
];

export default function RedesResumenMes({ datos, mes, notify }){
  const puntos = useMemo(() => resumenDelMes(datos, mes), [datos, mes]);
  if(!puntos.length) return null;
  const [anio, m] = mes.split('-').map(Number);
  const titulo = 'Lo más importante de ' + MESES[m - 1] + ' ' + anio;
  async function copiar(){
    const texto = titulo + '\n' + puntos.map(p => '• ' + p.texto).join('\n');
    try{ await navigator.clipboard.writeText(texto); notify?.('Resumen copiado: pégalo en el correo o en tu reporte.', 'success'); }
    catch(e){ notify?.('No se pudo copiar automáticamente; selecciona el texto y cópialo.', 'info'); }
  }
  return (
    <section className="redes-resumen-mes" aria-label={titulo}>
      <div className="redes-resumen-cab">
        <h3>{titulo}</h3>
        <button type="button" className="btn-secondary" onClick={copiar}>Copiar resumen</button>
      </div>
      <div className="redes-resumen-cuerpo">
        <ul>
          {puntos.map((p, i) => (
            <li key={i} className={'redes-punto redes-punto--' + MARCA[p.tipo].clase}>
              <span className="redes-punto-ico" aria-hidden="true">{MARCA[p.tipo].icono}</span>
              <span>{p.texto}</span>
            </li>
          ))}
        </ul>
        <aside className="redes-leyenda" aria-label="Qué significa cada icono">
          <table>
            <caption>Qué significa cada icono</caption>
            <thead><tr><th scope="col">Icono</th><th scope="col">Significa</th></tr></thead>
            <tbody>
              {LEYENDA.map(x => (
                <tr key={x.tipo}>
                  <td><span className={'redes-punto redes-punto--' + MARCA[x.tipo].clase}><span className="redes-punto-ico" aria-hidden="true">{MARCA[x.tipo].icono}</span></span></td>
                  <td><strong>{x.nombre}</strong><br /><span>{x.detalle}</span></td>
                </tr>
              ))}
            </tbody>
          </table>
        </aside>
      </div>
      <p className="save-hint" style={{ margin: '6px 0 0' }}>Se calcula solo con los datos del informe (calendario de Bustral, publicaciones y fotos de seguidores); cambia al elegir otro mes.</p>
    </section>
  );
}

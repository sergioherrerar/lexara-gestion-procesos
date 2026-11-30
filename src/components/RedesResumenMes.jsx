import { useMemo } from 'react';
import { resumenDelMes } from '../lib/redesResumen';
import { MESES } from '../lib/redesSociales';

// «Lo más importante del mes» (2026-12-01): las conclusiones del informe escritas solas, para leer de un vistazo o copiar al correo de Bustral o a un reporte.
const MARCA = { bien: { clase: 'bien', icono: '✓' }, atencion: { clase: 'atencion', icono: '!' }, info: { clase: 'info', icono: 'i' } };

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
      <ul>
        {puntos.map((p, i) => (
          <li key={i} className={'redes-punto redes-punto--' + MARCA[p.tipo].clase}>
            <span className="redes-punto-ico" aria-hidden="true">{MARCA[p.tipo].icono}</span>
            <span>{p.texto}</span>
          </li>
        ))}
      </ul>
      <p className="save-hint" style={{ margin: '6px 0 0' }}>Se calcula solo con los datos del informe (calendario de Bustral, publicaciones y fotos de seguidores); cambia al elegir otro mes.</p>
    </section>
  );
}

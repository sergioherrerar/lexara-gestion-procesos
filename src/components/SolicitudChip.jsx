// Etiqueta del estado de la solicitud (Enviada / Respondida / Borrador / Sin solicitud) de una factura o una orden de compra, con el detalle al pasar el mouse. `s` viene de estadoSolicitud().
export default function SolicitudChip({ s, enlace }){
  if(!s || !s.texto) return null;
  const cls = { verde: 'badge-verde', naranja: 'badge-naranja', amarillo: 'badge-amarillo', rojo: 'badge-rojo', gris: 'badge-gris' }[s.tono] || 'badge-gris';
  const contenido = <span className={'badge ' + cls} title={s.detalle || s.texto}>{s.texto}</span>;
  return enlace ? <a href={enlace} target="_blank" rel="noopener noreferrer" onClick={e => e.stopPropagation()} style={{ textDecoration: 'none' }}>{contenido}</a> : contenido;
}

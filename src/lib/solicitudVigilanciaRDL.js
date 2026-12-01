// Solicitud de vigilancia a RDL (2026-12-01, pedido del usuario): cuando se crea un proceso (desde una propuesta o desde Procesos judiciales) se le pide por correo a RDL Servicios Jurídicos que lo incluya en su vigilancia
// judicial. El correo sale AUTOMÁTICO desde el buzón con el que se inició sesión en el portal, con copia a Gerencia. Quedan registradas las solicitudes (por número de radicado) para no pedir dos veces lo mismo.
// Funciones puras: arman los datos y el correo; el envío lo hace quien las llama.
import { CORREO_RDL } from './correoRDL.js';

const esc = t => String(t ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const TH = 'padding:6px 10px; background:#004941; color:#ffffff; font-size:12.5px; text-align:left; border:1px solid #004941; width:200px;';
const TD = 'padding:6px 10px; font-size:13.5px; border:1px solid #e4e4e1; color:#1c2624; vertical-align:top;';
export const CATEGORIA_VIGILANCIA_RDL = 'Vigilancia RDL (solicitud de inclusión)';
export const CORREO_PARA_RDL = CORREO_RDL;

const digitos = v => String(v || '').replace(/\D/g, '');
/** Los datos del proceso que RDL necesita para vigilarlo. `c23` es el número de 23 dígitos (sin él no se puede pedir la vigilancia). */
export function datosParaVigilancia(p){
  const c23 = digitos(p && p.NoCompleto).slice(0, 23);
  const parte = /demandante/i.test(String((p && p.ParteActuamos) || '')) ? 'Demandante' : (/demandado/i.test(String((p && p.ParteActuamos) || '')) ? 'Demandado' : '');
  return {
    c23: c23.length === 23 ? c23 : '',
    corto: String((p && p.Radicado) || '').trim(),
    despacho: [p && p.Despacho, p && p.NumeroDespacho].filter(Boolean).join(' ').trim(),
    lugar: [p && p.Municipio, p && p.Departamento].filter(Boolean).join(', '),
    tipo: String((p && p.TipoProceso) || '').trim(),
    demandante: String((p && p.Demandante) || '').trim(),
    demandado: String((p && p.Demandado) || '').trim(),
    parte,
    apoderado: String((p && (p.Apoderado || p.AbogadoEncargado)) || '').trim(),
    cliente: String((p && p.Cliente) || '').trim(),
  };
}
export const puedePedirVigilancia = p => !!datosParaVigilancia(p).c23;

/** El correo para RDL: { asunto, html (sin firma ni cierre de </body>: lo agrega quien envía) }. */
export function construirCorreoVigilancia(p, { remitenteNombre = '' } = {}){
  const d = datosParaVigilancia(p);
  const filas = [
    ['Radicado (23 dígitos)', d.c23], ['Número corto', d.corto], ['Despacho', d.despacho], ['Ciudad', d.lugar], ['Tipo de proceso', d.tipo],
    ['Demandante', d.demandante], ['Demandado', d.demandado], ['Parte que representamos', d.parte], ['Apoderado de Lexara', d.apoderado], ['Cliente', d.cliente],
  ].filter(([, v]) => v);
  const tabla = `<table role="presentation" cellpadding="0" cellspacing="0" style="border-collapse:collapse; margin:10px 0 14px; width:100%; max-width:640px;">${filas.map(([k, v]) => `<tr><th style="${TH}">${esc(k)}</th><td style="${TD}">${esc(v)}</td></tr>`).join('')}</table>`;
  const partes = [d.demandante, d.demandado].filter(Boolean).join(' vs. ');
  const html = `<html><body style="font-family:Calibri,Arial,sans-serif; font-size:14px; color:#1c2624;">` +
    `<p style="margin:4px 0;">Buenos días, equipo de RDL Servicios Jurídicos.</p>` +
    `<p style="margin:8px 0;">Les solicitamos incluir en la <strong>vigilancia judicial</strong> el siguiente proceso nuevo de Lexara Abogados:</p>` +
    tabla +
    `<p style="margin:8px 0;">Les agradecemos <strong>confirmar por este medio</strong> que quedó incluido, y que aparezca en su «Informe de novedades judiciales» diario y en su lista mensual de procesos.</p>` +
    `<p style="margin:8px 0;">Quedamos atentos. Cordial saludo,</p>` + (remitenteNombre ? `<p style="margin:2px 0;">${esc(remitenteNombre)}<br>Lexara Abogados</p>` : '');
  return { asunto: `Solicitud de inclusión en la vigilancia judicial – ${d.c23}${partes ? ' – ' + partes : ''}`.slice(0, 250), html };
}

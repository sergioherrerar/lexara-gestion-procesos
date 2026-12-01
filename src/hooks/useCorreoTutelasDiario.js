import { useState, useEffect, useRef, useCallback } from 'react';
import { listarEnviadosConAdjuntos } from '../lib/graph';
import { correoDiarioEnviadoHoy, hoyISO } from '../lib/tutelasSeguimiento';

// Alerta diaria «Enviar el correo de tutelas notificadas y con vencimiento» (2026-12-01): revisa «Elementos enviados» del buzón de Tutelas@ para saber si el informe de hoy ya salió (asunto «Notificación de
// Tutelas del …»). Sin ventanas de permiso (silencioso): si no se puede leer, la alerta sigue y se quita con «Hecho». Se revisa al abrir y cada 10 minutos como máximo.
const ESPERA_MS = 10 * 60 * 1000;

export default function useCorreoTutelasDiario({ activo, config }){
  const [enviadoHoy, setEnviadoHoy] = useState(false);
  const ultima = useRef(0);
  const buzon = config && config.TUTELAS_BUZON_CORREO;

  const revisar = useCallback(async (forzar) => {
    if(!activo || !buzon) return;
    if(!forzar && Date.now() - ultima.current < ESPERA_MS) return;
    ultima.current = Date.now();
    try{
      const mensajes = await listarEnviadosConAdjuntos(buzon, hoyISO(), true);
      setEnviadoHoy(correoDiarioEnviadoHoy(mensajes, hoyISO()));
    }catch(err){ console.warn('Alerta del correo de tutelas: no se pudo revisar Enviados de Tutelas@', err); }
  }, [activo, buzon]);

  useEffect(() => { revisar(false); }, [revisar]);
  return { enviadoHoy, revisar };
}

import { useState, useEffect, useMemo, useCallback } from 'react';
import { etapasSinCobrar, etapasConOrdenSinFactura, filasDeCobros } from '../lib/etapasPorCobrar';
import { leerArchivoCobros, guardarArchivoCobros, listarValidacionesCobro, claveValidacionCobro, parseMonto, fechaFromPartes } from '../lib/graph';
import { etiquetaEtapa } from '../lib/propuestaServicios';
import { useOrdenesEstado } from './useOrdenesEstado';
import { ordenesVigentes } from '../lib/ordenesCompraGestion';

// Avisos de «Etapas por cobrar» para la campana (2026-12-01): una etapa que ya pasó y hay que validar (para el abogado del proceso) y una orden de compra que lleva más de 20 días sin factura (para Administración).
// Se apoya en lo que ya guarda la pestaña: la última revisión (revision-etapas.json, que se renueva sola al abrir la pestaña) y las validaciones del abogado. «Atendido» apaga un aviso 7 días para todo el equipo.
const DIAS_ATENDIDO = 7;
const vigente = a => !!a && !!a.cuando && (Date.now() - new Date(a.cuando).getTime()) < DIAS_ATENDIDO * 86400000;
const hoyLocal = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

export function useAlertasCobros({ activo, config, liveMode, nombre, formasPago, facturas, ordenesCompra: ordenesTodas, procesos }){
  const { estado: estadoOrdenes } = useOrdenesEstado();
  const ordenesCompra = useMemo(() => ordenesVigentes(ordenesTodas, estadoOrdenes), [ordenesTodas, estadoOrdenes]);   // las anuladas no cuentan
  const [guardado, setGuardado] = useState({ cache: null, validaciones: {}, observaciones: {} });
  const [atendidos, setAtendidos] = useState({});

  useEffect(() => {
    if(!activo || !liveMode || !config) return undefined;
    let vivo = true;
    (async () => {
      const [cache, validaciones, aten, obs] = await Promise.all([
        leerArchivoCobros(config, 'revision-etapas.json').catch(() => null),
        listarValidacionesCobro(config).catch(() => ({})),
        leerArchivoCobros(config, 'avisos-atendidos.json').catch(() => null),
        leerArchivoCobros(config, 'observaciones-etapas.json').catch(() => null),
      ]);
      if(!vivo) return;
      setGuardado({ cache: cache && cache.procesos ? cache : null, validaciones: validaciones || {}, observaciones: obs && typeof obs === 'object' && !Array.isArray(obs) ? obs : {} });
      setAtendidos(aten && typeof aten === 'object' && !Array.isArray(aten) ? aten : {});
    })();
    return () => { vivo = false; };
  }, [activo, liveMode, config]);

  const filas = useMemo(() => {
    if(!activo || !formasPago || !formasPago.length) return [];
    const args = { formasPago, facturas, ordenesCompra, procesos, parseMonto, facturasManuales: estadoOrdenes.facturasManuales };
    const pendientes = etapasSinCobrar(args);
    const sinFacturar = etapasConOrdenSinFactura(args);
    return filasDeCobros({
      cache: guardado.cache, validaciones: guardado.validaciones, observaciones: guardado.observaciones, pendientes, sinFacturar, claveValidacion: claveValidacionCobro, etiquetaEtapa,
      fechaOrden: x => fechaFromPartes(x.orden.Dia, x.orden.Mes, x.orden.Anio), hoyISO: hoyLocal(),
    }).filter(f => !vigente(atendidos[f.clave]));
  }, [activo, formasPago, facturas, ordenesCompra, procesos, guardado, atendidos, estadoOrdenes]);

  /** Marca un aviso como atendido para todo el equipo durante 7 días. */
  const atender = useCallback(async clave => {
    const sig = {};
    Object.entries(atendidos).forEach(([k, v]) => { if(vigente(v)) sig[k] = v; });
    sig[clave] = { por: nombre || '', cuando: new Date().toISOString() };
    setAtendidos(sig);
    if(liveMode && config) await guardarArchivoCobros(config, 'avisos-atendidos.json', sig);
  }, [atendidos, liveMode, config, nombre]);

  return { filas, atender };
}

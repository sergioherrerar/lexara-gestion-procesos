import { useState, useEffect, useMemo, lazy, Suspense } from 'react';
import { iniciarVencimientos } from './hooks/useVencimientosEstado';
import { iniciarOrdenesEstado } from './hooks/useOrdenesEstado';
import { useLexaraApp } from './hooks/useLexaraApp';
import { canAccessView } from './lib/permissions';
import LoginScreen from './components/LoginScreen';
import Sidebar from './components/Sidebar';
import Topbar from './components/Topbar';
import DashboardView from './components/DashboardView';
import ProcesosView from './components/ProcesosView';
import TutelasView from './components/TutelasView';
import ClientesView from './components/ClientesView';
import FacturacionView from './components/FacturacionView';
import OrdenesCompraView from './components/OrdenesCompraView';
import VencimientosView from './components/VencimientosView';
import SetupView from './components/SetupView';
import ProcesoDrawer from './components/ProcesoDrawer';
import CrearProcesoOpcionesModal from './components/CrearProcesoOpcionesModal';
import ClienteDrawer from './components/ClienteDrawer';
import FacturaDrawer from './components/FacturaDrawer';
import OrdenCompraDrawer from './components/OrdenCompraDrawer';
import SolicitudDocumentoModal from './components/SolicitudDocumentoModal';
import ColaboradorDrawer from './components/ColaboradorDrawer';
import FormaPagoDrawer from './components/FormaPagoDrawer';
import DesistimientoDrawer from './components/DesistimientoDrawer';
import TutelaDrawer from './components/TutelaDrawer';
import { Toast, ConfirmDialog } from './components/Feedback';
import CargaInicialOverlay from './components/CargaInicialOverlay';
import { cargarModulo, marcarCargaCorrecta } from './lib/cargaModulo';
import { useAvisoVersionNueva } from './hooks/useAvisoVersionNueva';
import { useNovedadesRama } from './hooks/useNovedadesRama';
import { useRevisiones } from './hooks/useRevisiones';

// Carga diferida (2026-10-05): Informes y Administración son los módulos más
// pesados (generadores de PDF/Excel/Word) y no se usan en cada sesión — se
// bajan solo la primera vez que alguien entra, en vez de retrasar el inicio
// para todos.
const InformesView = lazy(cargarModulo(() => import('./components/InformesView')));
const AdministracionView = lazy(cargarModulo(() => import('./components/AdministracionView')));

function CargandoModulo(){
  return <div className="view"><p style={{color:'var(--texto)', opacity:.6}}>Cargando módulo…</p></div>;
}

export default function App(){
  const app = useLexaraApp();
  // Balanza de la Rama Judicial (2026-11-13): novedades de los procesos vigentes de la persona, revisadas una vez al día.
  const nombreRama = app.liveMode ? (app.colaboradorActual?.Nombre || '') : '';
  const rama = useNovedadesRama({ procesos: app.procesos, nombre: nombreRama, liveMode: app.liveMode, url: app.config?.RAMA_JUDICIAL_URL });
  // Revisiones de procesos (2026-11-30): quién y cuándo revisó cada proceso (compartido por el equipo).
  const revisiones = useRevisiones({ config: app.config, liveMode: app.liveMode, nombre: app.colaboradorActual?.Nombre || '' });
  const novedadesIds = useMemo(() => new Set((rama.novedades || []).map(n => String(n.procesoId))), [rama.novedades]);
  const [pestanaProceso, setPestanaProceso] = useState(null);
  useAvisoVersionNueva(app.notify);   // avisa si se publicó una versión nueva y esta pestaña sigue con la vieja
  useEffect(() => { marcarCargaCorrecta(); }, []);
  // Vencimientos: carga de SharePoint lo cumplido y el calendario judicial (vacancias) al abrir el portal
  useEffect(() => { iniciarVencimientos(app.config, app.liveMode); }, [app.liveMode, app.config]);
  useEffect(() => { iniciarOrdenesEstado(app.config, app.liveMode); }, [app.liveMode, app.config]);
  // Pendientes mensuales de Daniel (informes de procesos judiciales): se crean solos desde el día 20 de cada mes
  useEffect(() => { app.generarPendientesMensuales(); }, [app.liveMode, app.canWrite, app.pendientes.length, app.colaboradores.length]);   // eslint-disable-line react-hooks/exhaustive-deps
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  // Ocultar el menú lateral (pedido explícito del usuario 2026-09-01) — se
  // recuerda entre sesiones en localStorage, para no tener que volver a
  // ocultarlo cada vez que se recarga la página. Solo aplica a la barra de
  // escritorio (el menú deslizable de celular usa mobileNavOpen, aparte).
  const [sidebarCollapsed, setSidebarCollapsed] = useState(() => {
    try{ return localStorage.getItem('lexara-sidebar-collapsed') === '1'; }catch{ return false; }
  });
  function toggleSidebarCollapsed(){
    setSidebarCollapsed(prev => {
      const next = !prev;
      try{ localStorage.setItem('lexara-sidebar-collapsed', next ? '1' : '0'); }catch{}
      return next;
    });
  }

  // Si los módulos permitidos cambian (o ya estaba en una sección
  // restringida) lo devuelve al Dashboard — no solo se oculta del menú, se
  // bloquea el acceso aunque ya estuviera ahí.
  useEffect(() => {
    if(app.appActive && !canAccessView(app.modulosPermitidos, app.view)){
      app.setView('dashboard');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [app.appActive, app.modulosPermitidos, app.view]);

  const feedback = (
    <>
      <Toast toast={app.toast} onClose={app.closeToast} />
      <ConfirmDialog confirmState={app.confirmState} onConfirm={app.acceptConfirm} onCancel={app.cancelConfirm} />
    </>
  );

  if(!app.appActive){
    return (
      <>
        <LoginScreen
          config={app.config}
          onSignIn={app.signIn}
          onEnterDemo={() => app.enterDemo()}
          onGoSetup={app.goSetup}
          signingIn={app.signingIn}
        />
        {feedback}
      </>
    );
  }

  function goView(view){
    app.setView(view);
    app.setSearchQuery('');
    setMobileNavOpen(false);
  }

  return (
    <div id="app" className="active">
      <div className={"sidebar-overlay" + (mobileNavOpen ? " active" : "")} onClick={() => setMobileNavOpen(false)}></div>
      <Sidebar
        view={app.view}
        onGoView={goView}
        account={app.account}
        liveMode={app.liveMode}
        modulosPermitidos={app.modulosPermitidos}
        onSignOut={app.signOut}
        mobileOpen={mobileNavOpen}
        collapsed={sidebarCollapsed}
        onToggleCollapsed={toggleSidebarCollapsed}
      />
      <div className="main">
        <Topbar
          config={app.config}
          formasPago={app.formasPago}
          facturas={app.facturas}
          ordenesCompra={app.ordenesCompra}
          ramaDisponible={app.liveMode && !!nombreRama && !!app.config?.RAMA_JUDICIAL_URL}
          novedadesRama={rama.novedades}
          revisandoRama={rama.revisando}
          onRevisarRama={rama.revisarAhora}
          ultimaRevisionRama={rama.ultima}
          totalRevisadosRama={rama.totalRevisados}
          todosEquipoRama={rama.todosEquipo}
          onCambiarTodosRama={rama.cambiarTodos}
          onAbrirProcesoRama={id => { setPestanaProceso('rama'); app.openProceso(id, { viewOnly: false }); }}
          nombreActual={app.liveMode ? (app.colaboradorActual?.Nombre || '') : ''}
          puedeVerEquipo={app.role === 'Administrador' || app.role === 'Jefe'}
          tutelas={app.tutelas}
          onIrAVencimientos={canAccessView(app.modulosPermitidos, 'vencimientos') ? () => goView('vencimientos') : null}
          view={app.view}
          liveMode={app.liveMode}
          searchQuery={app.searchQuery}
          onSearch={app.onSearch}
          onOpenMobileNav={() => setMobileNavOpen(true)}
          onRefresh={app.refreshData}
          refreshing={app.refreshing}
          cargandoInicial={app.signingIn && app.liveMode}
          audiencias={app.audiencias}
          terminos={app.terminos}
          pendientes={app.pendientes}
          procesos={app.procesos}
          tiposAccion={app.tiposAccion}
          colaboradores={app.colaboradores}
          onCrearEventoPersonalizado={app.crearEventoCalendarioPersonalizado}
          onListarOtrosEventosDelMes={app.listarOtrosEventosDelMes}
          onCrearAudiencia={app.crearAudiencia}
          onCrearTermino={app.crearTermino}
          onCreateTipoTermino={app.createTipoTermino}
          onCrearPendiente={app.crearPendiente}
          onEditarPendiente={app.editarPendiente}
          canWrite={app.canWrite}
          notify={app.notify}
        />
        {app.signingIn && app.liveMode && <CargaInicialOverlay />}

        <Suspense fallback={<CargandoModulo />}>
        {app.view === 'dashboard' && <DashboardView procesos={app.procesos} desistimientos={app.desistimientos} audiencias={app.audiencias} notify={app.notify} />}
        {app.view === 'informes' && canAccessView(app.modulosPermitidos, 'informes') && (
          <InformesView onAbrirBorradorOrdenCompra={canAccessView(app.modulosPermitidos, 'administracion') ? app.abrirBorradorOrdenCompra : undefined} onAbrirBorradorFactura={canAccessView(app.modulosPermitidos, 'administracion') ? app.abrirBorradorFactura : undefined} onQuitarPendienteAuto={app.eliminarPendienteSinPreguntar} onAnotarHistorico={app.anotarHistoricoProceso} seguidoresRedes={app.seguidoresRedes} onCrearSeguidoresRedes={app.crearSeguidoresRedes} onEditarSeguidoresRedes={app.editarSeguidoresRedes} procesos={app.procesos} clientes={app.clientes} facturas={app.facturas} ordenesCompra={app.ordenesCompra} desistimientos={app.desistimientos} tutelas={app.tutelas} valoresEntidad={app.valoresEntidad} notify={app.notify} liveMode={app.liveMode} config={app.config} requestConfirm={app.requestConfirm} corregirEntidadFaltanteTutelas={app.corregirEntidadFaltanteTutelas} colaboradores={app.colaboradores} onCreateHoraExtra={app.createHoraExtra} onEditarHoraExtra={app.editarHoraExtra} onEliminarHoraExtra={app.eliminarHoraExtra} horasExtras={app.horasExtras} vacacionesPeriodos={app.vacacionesPeriodos} onSolicitarVacaciones={app.solicitarVacaciones} onEditarPeriodoVacaciones={app.editarPeriodoVacaciones} onEliminarPeriodoVacaciones={app.eliminarPeriodoVacaciones} onReenviarSolicitudVacaciones={app.enviarCorreoSolicitudVacaciones} tasasInteres={app.tasasInteres} ipcMensual={app.ipcMensual} onCrearTasaInteres={app.crearTasaInteres} onEditarTasaInteres={app.editarTasaInteres} onEliminarTasaInteres={app.eliminarTasaInteres} onCrearIPC={app.crearIPC} onEditarIPC={app.editarIPC} onEliminarIPC={app.eliminarIPC} role={app.role} canWrite={app.canWrite} tiposAccion={app.tiposAccion} audiencias={app.audiencias} terminos={app.terminos} onCrearAudiencia={app.crearAudiencia} onCrearTermino={app.crearTermino} onCreateTipoTermino={app.createTipoTermino} onCrearProcesoDesdePropuesta={app.newProceso} formasPago={app.formasPago} onAbrirProceso={id => app.openProceso(id)} onAbrirFormaPago={app.openFormaPago} miNombre={app.colaboradorActual?.Nombre || ''} pendientes={app.pendientes} onCrearPendiente={app.crearPendiente} />
        )}
        {app.view === 'procesos' && canAccessView(app.modulosPermitidos, 'procesos') && (
          <ProcesosView
            procesos={app.procesos}
            currentFilter={app.currentFilter}
            setFilter={app.setFilter}
            searchQuery={app.searchQuery}
            onOpenProceso={app.openProceso}
            onCreateProceso={app.newProceso}
            canWrite={app.canWrite}
            liveMode={app.liveMode}
            notify={app.notify}
            config={app.config}
            requestConfirm={app.requestConfirm}
            vincularLinksProcesosMasivo={app.vincularLinksProcesosMasivo}
            actualizarLinksProcesosTodos={app.actualizarLinksProcesosTodos}
            audiencias={app.audiencias}
            terminos={app.terminos}
            guardarEstadoRapidoProceso={app.guardarEstadoRapidoProceso}
          />
        )}
        {app.view === 'tutelas' && canAccessView(app.modulosPermitidos, 'tutelas') && (
          <TutelasView
            tutelas={app.tutelas}
            temas={app.temas}
            searchQuery={app.searchQuery}
            onOpenTutela={app.openTutela}
            onCreateTutela={app.newTutela}
            onMarcarContestadas={app.marcarTutelasContestadas}
            onDuplicateTutela={app.duplicateTutela}
            onDeleteTutela={app.deleteTutela}
            onAgregarCorreccionIA={app.agregarCorreccionIA}
            canWrite={app.canWrite}
            liveMode={app.liveMode}
            config={app.config}
            notify={app.notify}
          />
        )}
        {app.view === 'clientes' && canAccessView(app.modulosPermitidos, 'clientes') && (
          <ClientesView
            clientes={app.clientes}
            procesos={app.procesos}
            searchQuery={app.searchQuery}
            onOpenCliente={app.openCliente}
            onDeleteCliente={app.deleteCliente}
            onCreateCliente={app.newCliente}
            canWrite={app.canWrite}
          />
        )}
        {app.view === 'facturacion' && canAccessView(app.modulosPermitidos, 'facturacion') && (
          <FacturacionView
            facturas={app.facturas}
            clientes={app.clientes}
            procesos={app.procesos}
            searchQuery={app.searchQuery}
            onOpenFactura={app.openFactura}
            onCreateFactura={app.newFactura}
            onDuplicateFactura={app.duplicateFactura}
            onPrintFactura={app.printFactura}
            printingId={app.autoPrintFacturaId}
            onCrearCorreo={f => app.crearCorreoSolicitudDocumento('factura', f)}
            generandoCorreoId={app.generandoCorreoDoc}
            onActualizar={app.liveMode ? app.refreshFacturasYOrdenes : null}
            actualizando={app.refreshingFacturas}
            config={app.config}
            notify={app.notify}
            liveMode={app.liveMode}
          />
        )}
        {app.view === 'ordenesCompra' && canAccessView(app.modulosPermitidos, 'ordenesCompra') && (
          <OrdenesCompraView
            ordenesCompra={app.ordenesCompra}
            clientes={app.clientes}
            procesos={app.procesos}
            facturas={app.facturas}
            searchQuery={app.searchQuery}
            onOpenOrdenCompra={app.openOrdenCompra}
            onCreateOrdenCompra={app.newOrdenCompra}
            onDuplicateOrdenCompra={app.duplicateOrdenCompra}
            onPrintOrdenCompra={app.printOrdenCompra}
            printingId={app.autoPrintOrdenCompraId}
            onCrearCorreo={oc => app.crearCorreoSolicitudDocumento('ordenCompra', oc)}
            generandoCorreoId={app.generandoCorreoDoc}
            onActualizar={app.liveMode ? app.refreshFacturasYOrdenes : null}
            actualizando={app.refreshingFacturas}
            onCreateFacturaFromOrdenCompra={app.createFacturaFromOrdenCompra}
            formasPago={app.formasPago}
            onAbrirBorradorOrdenCompra={app.abrirBorradorOrdenCompra}
            requestConfirm={app.requestConfirm}
            notify={app.notify}
            config={app.config}
            liveMode={app.liveMode}
            canWrite={app.canWrite}
            miNombre={app.colaboradorActual?.Nombre || ''}
          />
        )}
        {app.view === 'vencimientos' && canAccessView(app.modulosPermitidos, 'vencimientos') && (
          <VencimientosView
            procesos={app.procesos}
            tiposAccion={app.tiposAccion}
            colaboradores={app.colaboradores}
            audiencias={app.audiencias}
            terminos={app.terminos}
            pendientes={app.pendientes}
            notify={app.notify}
            onCrearAudiencia={app.crearAudiencia}
            onEditarAudiencia={app.editarAudiencia}
            onEliminarAudiencia={app.eliminarAudiencia}
            onCrearTermino={app.crearTermino}
            onEditarTermino={app.editarTermino}
            onEliminarTermino={app.eliminarTermino}
            onCrearPendiente={app.crearPendiente}
            onEditarPendiente={app.editarPendiente}
            onEliminarPendiente={app.eliminarPendiente}
            onCreateTipoTermino={app.createTipoTermino}
            canWrite={app.canWrite}
            miNombre={app.colaboradorActual?.Nombre || ''}
            onAbrirProceso={id => app.openProceso(id)}
          />
        )}
        {app.view === 'administracion' && canAccessView(app.modulosPermitidos, 'administracion') && (
          <AdministracionView
            onQuitarPendienteAuto={app.eliminarPendienteSinPreguntar}
            pendientes={app.pendientes}
            listas={app.lists}
            onCrearProcesoDesdePropuesta={app.newProceso}
            formasPago={app.formasPago}
            onAbrirProceso={id => app.openProceso(id)}
            onAbrirFormaPago={app.openFormaPago}
            miNombre={app.colaboradorActual?.Nombre || ''}
            onCrearPendiente={app.crearPendiente}
            liveMode={app.liveMode}
            onActualizarEquipo={app.refreshEquipoYVacaciones}
            colaboradores={app.colaboradores}
            searchQuery={app.searchQuery}
            onOpenColaborador={app.openColaborador}
            onCreateColaborador={app.newColaborador}
            onDeleteColaborador={app.deleteColaborador}
            canWrite={app.canWrite}
            notify={app.notify}
            config={app.config}
            tutelas={app.tutelas}
            valoresEntidad={app.valoresEntidad}
            clientes={app.clientes}
            procesos={app.procesos}
            facturas={app.facturas}
            ordenesCompra={app.ordenesCompra}
            onAbrirBorradorOrdenCompra={app.abrirBorradorOrdenCompra}
            onAbrirOrdenCompra={app.openOrdenCompra}
            onCrearOrdenesCompraEnLote={app.crearOrdenesCompraEnLote}
            onCrearFacturasDesdeOrdenes={app.crearFacturasDesdeOrdenes}
            onAbrirBorradorFactura={app.abrirBorradorFactura}
            horasExtras={app.horasExtras}
            onAprobarHoraExtra={app.aprobarHoraExtra}
            vacacionesPeriodos={app.vacacionesPeriodos}
            onCrearPeriodoVacaciones={app.crearPeriodoVacaciones}
            onEditarPeriodoVacaciones={app.editarPeriodoVacaciones}
            onEliminarPeriodoVacaciones={app.eliminarPeriodoVacaciones}
            onAprobarPeriodoVacaciones={app.aprobarPeriodoVacaciones}
            proveedoresGastos={app.proveedoresGastos}
            cuentasCobroGastos={app.cuentasCobroGastos}
            pagosPorRealizar={app.pagosPorRealizar}
            gastos={app.gastos}
            onAsignarPagosGerencia={app.asignarPagosAGerencia}
            onCrearProveedorGastos={app.crearProveedorGastos}
            onEditarProveedorGastos={app.editarProveedorGastos}
            onEliminarProveedorGastos={app.eliminarProveedorGastos}
            onCrearCuentaCobroGastos={app.crearCuentaCobroGastos}
            onEditarCuentaCobroGastos={app.editarCuentaCobroGastos}
            onEliminarCuentaCobroGastos={app.eliminarCuentaCobroGastos}
            onCrearPagoPorRealizar={app.crearPagoPorRealizar}
            onEditarPagoPorRealizar={app.editarPagoPorRealizar}
            onEliminarPagoPorRealizar={app.eliminarPagoPorRealizar}
            onCrearGasto={app.crearGasto}
            onEditarGasto={app.editarGasto}
            onEliminarGasto={app.eliminarGasto}
          />
        )}
        {app.view === 'setup' && canAccessView(app.modulosPermitidos, 'setup') && (
          <SetupView
            config={app.config}
            saveConfig={app.saveConfig}
            clearConfig={app.clearConfig}
            lists={app.lists}
            updateListMapping={app.updateListMapping}
            testStatus={app.testStatus}
            onTestConnection={app.testConnection}
            onApplyAllMappings={app.applyAllMappings}
            onDownloadMappings={app.downloadAllMappings}
          />
        )}
        </Suspense>
      </div>

      {app.opcionesCreacion && <CrearProcesoOpcionesModal updates={app.opcionesCreacion.updates} propuesta={app.propuestaDelDraft} liveMode={app.liveMode} formasPago={app.formasPago} verificarRDL={app.estadoVigilanciaRDL} onConfirmar={app.confirmarCreacionProceso} onCancelar={app.cancelarCreacionProceso} />}
      <ProcesoDrawer
        proceso={app.activeProceso}
        procesosLista={app.procesos}
        onNavegarProceso={id => app.openProceso(id, { viewOnly: app.procesoViewOnly })}
        requestConfirm={app.requestConfirm}
        onPedirVigilanciaRDL={app.solicitarVigilanciaRDL}
        pestanaInicial={pestanaProceso}
        onRamaVista={rama.marcarVista}
        revisiones={revisiones.revisiones}
        onMarcarRevisado={revisiones.marcar}
        novedadesIds={novedadesIds}
        onCrearPendiente={app.crearPendiente}
        pendientes={app.pendientes}
        miNombre={app.colaboradorActual?.Nombre || ''}
        clientes={app.clientes}
        colaboradores={app.colaboradores}
        facturas={app.facturas}
        ordenesCompra={app.ordenesCompra}
        formasPago={app.formasPago}
        desistimientos={app.desistimientos}
        audiencias={app.audiencias}
        terminos={app.terminos}
        tiposAccion={app.tiposAccion}
        liveMode={app.liveMode}
        onClose={() => { setPestanaProceso(null); app.closeDrawer(); }}
        onSave={app.saveProceso}
        onNavigateAway={app.rememberReturnToProceso}
        onCreateCliente={app.createCliente}
        onOpenFactura={app.openFactura}
        onPrintFactura={app.printFactura}
        onCreateFactura={app.newFacturaFromProceso}
        onOpenOrdenCompra={app.openOrdenCompra}
        onPrintOrdenCompra={app.printOrdenCompra}
        onCreateOrdenCompra={app.newOrdenCompraFromProceso}
        onOpenFormaPago={app.openFormaPago}
        onCreateFormaPago={app.newFormaPagoFromProceso}
        onOpenDesistimiento={app.openDesistimiento}
        onCreateDesistimiento={app.newDesistimientoFromProceso}
        onCrearAudiencia={app.crearAudiencia}
        onEditarAudiencia={app.editarAudiencia}
        onEliminarAudiencia={app.eliminarAudiencia}
        onCrearTermino={app.crearTermino}
        onEditarTermino={app.editarTermino}
        onEliminarTermino={app.eliminarTermino}
        onCreateTipoTermino={app.createTipoTermino}
        saving={app.saving}
        canWrite={app.canWrite && !app.procesoViewOnly}
        config={app.config}
        notify={app.notify}
      />
      <ClienteDrawer
        cliente={app.activeCliente}
        liveMode={app.liveMode}
        onClose={app.closeClienteDrawer}
        onSave={app.saveCliente}
        onDelete={app.deleteCliente}
        saving={app.saving}
        canWrite={app.canWrite}
      />
      <FacturaDrawer
        factura={app.activeFactura}
        clientes={app.clientes}
        procesos={app.procesos}
        liveMode={app.liveMode}
        onClose={app.closeFacturaDrawer}
        onSave={app.saveFactura}
        onUpdateCliente={app.updateCliente}
        autoPrint={!!app.activeFactura && app.autoPrintFacturaId === app.activeFactura.id}
        onAutoPrinted={app.clearAutoPrint}
        saving={app.saving}
        notify={app.notify}
      />
      <OrdenCompraDrawer
        ordenCompra={app.activeOrdenCompra}
        clientes={app.clientes}
        procesos={app.procesos}
        facturas={app.facturas}
        ordenesCompra={app.ordenesCompra}
        liveMode={app.liveMode}
        onClose={app.closeOrdenCompraDrawer}
        onSave={app.saveOrdenCompra}
        onUpdateCliente={app.updateCliente}
        autoPrint={!!app.activeOrdenCompra && app.autoPrintOrdenCompraId === app.activeOrdenCompra.id}
        onAutoPrinted={app.clearAutoPrintOrdenCompra}
        notify={app.notify}
        saving={app.saving}
      />
      {/* Copia del PDF a «1 Soportes de gastos MD / Año / Mes»: se arma sola, sin mostrar nada, tras guardar una factura u orden de compra (una a la vez). */}
      {app.copiaSoporteActual && app.copiaSoporteActual.tipo === 'factura' && !app.activeFactura && (
        <FacturaDrawer key={app.copiaSoporteActual.clave} factura={app.copiaSoporteActual.documento} clientes={app.clientes} procesos={app.procesos} liveMode={app.liveMode}
          autoPrint soloCopia subirCopia={app.copiaSoporteActual.subir} alPdfListo={app.copiaSoporteActual.correo ? (pdf => app.crearCorreoSolicitudDocumento('factura', app.copiaSoporteActual.documento, pdf)) : undefined}
          shareUrlSoportes={app.config?.GASTOS_SOPORTES_SHARE_URL} onClose={app.terminarCopiaSoporte} onAutoPrinted={app.terminarCopiaSoporte} notify={app.notify} />
      )}
      {app.copiaSoporteActual && app.copiaSoporteActual.tipo === 'ordenCompra' && !app.activeOrdenCompra && (
        <OrdenCompraDrawer key={app.copiaSoporteActual.clave} ordenCompra={app.copiaSoporteActual.documento} clientes={app.clientes} procesos={app.procesos} facturas={app.facturas} ordenesCompra={app.ordenesCompra} liveMode={app.liveMode}
          autoPrint soloCopia subirCopia={app.copiaSoporteActual.subir} alPdfListo={app.copiaSoporteActual.correo ? (pdf => app.crearCorreoSolicitudDocumento('ordenCompra', app.copiaSoporteActual.documento, pdf)) : undefined}
          shareUrlSoportes={app.config?.GASTOS_SOPORTES_SHARE_URL} onClose={app.terminarCopiaSoporte} onAutoPrinted={app.terminarCopiaSoporte} notify={app.notify} />
      )}
      {app.correoDocumento && (
        <SolicitudDocumentoModal
          tipo={app.correoDocumento.tipo}
          documento={app.correoDocumento.documento}
          clientes={app.clientes}
          colaboradores={app.colaboradores}
          liveMode={app.liveMode}
          notify={app.notify}
          onClose={app.cerrarCorreoDocumento}
        />
      )}
      <ColaboradorDrawer
        colaborador={app.activeColaborador}
        liveMode={app.liveMode}
        onClose={app.closeColaboradorDrawer}
        onSave={app.saveColaborador}
        onDelete={app.deleteColaborador}
        saving={app.saving}
        canWrite={app.canWrite}
      />
      <FormaPagoDrawer
        formaPago={app.activeFormaPago}
        procesos={app.procesos}
        facturas={app.facturas}
        ordenesCompra={app.ordenesCompra}
        liveMode={app.liveMode}
        onClose={app.closeFormaPagoDrawer}
        onSave={app.saveFormaPago}
        onDelete={app.deleteFormaPago}
        onAbrirFactura={app.abrirFacturaDesdeFormaPago}
        onAbrirOrden={app.abrirOrdenDesdeFormaPago}
        saving={app.saving}
        canWrite={app.canWrite}
      />
      <DesistimientoDrawer
        desistimiento={app.activeDesistimiento}
        procesos={app.procesos}
        liveMode={app.liveMode}
        onClose={app.closeDesistimientoDrawer}
        onSave={app.saveDesistimiento}
        onDelete={app.deleteDesistimiento}
        saving={app.saving}
        canWrite={app.canWrite}
      />
      <TutelaDrawer
        tutela={app.activeTutela}
        temas={app.temas}
        colaboradores={app.colaboradores}
        liveMode={app.liveMode}
        onClose={app.closeTutelaDrawer}
        onSave={app.saveTutela}
        onDelete={app.deleteTutela}
        onCreateTema={app.createTema}
        onSaveTema={app.saveTema}
        saving={app.saving}
        canWrite={app.canWrite}
        tutelas={app.tutelas}
        procesos={app.procesos}
        config={app.config}
        notify={app.notify}
        onAbrirProceso={id => app.openProceso(id)}
        onMarcarContestada={app.marcarTutelasContestadas}
      />
      {feedback}
    </div>
  );
}

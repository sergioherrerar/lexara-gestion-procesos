// Número pequeño de versión — pedido explícito del usuario 2026-08-31 ("un
// mensaje en pantalla de versión nueva... puede ser el número pequeño para
// saber cuál está arriba") — se ve chiquito al final del menú lateral
// (Sidebar.jsx, .app-version). SUBIR ESTE NÚMERO EN CADA PUBLICACIÓN (mismo
// hábito que actualizar CHANGELOG.md) — así, comparando el número que se ve
// en GitHub Pages contra el de cPanel, el usuario puede confirmar de un
// vistazo si ya subió la versión más reciente a cada sitio.
export const APP_VERSION = "1";

// Portal de clientes (carpeta portal-clientes/, página aparte para que cada cliente vea sus procesos). El equipo entra con su correo de Lexara y elige un cliente para verlo como él.
export const PORTAL_CLIENTES_URL = "https://www.lexaraabogados.com/portal-clientes/";
// Sitio web de Lexara: el botón «Inicio» del menú y del ingreso lleva aquí.
export const SITIO_WEB_URL = "https://www.lexaraabogados.com";
// Lexara al Día: noticias, videos, reels y publicaciones de redes (carpeta lexara-al-dia/).
export const LEXARA_AL_DIA_URL = "https://www.lexaraabogados.com/lexara-al-dia/";

// =========================================================================
// CONFIG — edítalo directamente aquí para dejar la conexión fija en producción.
// =========================================================================
export const INITIAL_CONFIG = {
  CLIENT_ID: "8bf7069f-55e7-47ae-bea2-f1f0aa38657d",   // ID de aplicación (cliente) de Azure AD — registro "Lexara–Procesos"
  TENANT_ID: "a89ceaa6-c4df-4b18-93a7-65dfa57a5541",   // ID de directorio (inquilino) — "md abogados sas"
  SP_HOST: "mydabogados.sharepoint.com",
  SP_SITE_PATH: "/sites/NuevosProcesosMD",
  // Las listas Tutelas/Tema/Valores Entidad viven en OTRO sitio de SharePoint
  // del mismo tenant — confirmado por el usuario 2026-08-17 con una captura
  // del origen de datos real: https://mydabogados.sharepoint.com/sites/TutelasMDABOGADOS
  SP_SITE_PATH_TUTELAS: "/sites/TutelasMDABOGADOS",
  // Carpeta (OneDrive/SharePoint, compartida por link) donde Siigo deja las
  // facturas electrónicas en PDF — confirmado por el usuario 2026-08-19.
  // Se prueban 2 nombres de archivo posibles por factura: el simple
  // ("804.pdf") y el esquema largo original de Siigo
  // ("F0030000000008040000.pdf"). Ver siigoNombresPosibles/abrirFacturaSiigo
  // en graph.js y [[project_facturacion_data_model]].
  SIIGO_SHARE_URL: "https://mydabogados.sharepoint.com/:f:/g/IgAk0b_81snoRKb78a5dUN0iAQOpYavGi8KaHX16JhvFC90?e=vJOmB3",
  // Carpeta raíz (OneDrive/SharePoint, compartida por link) donde quedan los
  // PDF de soporte de Gastos — una subcarpeta por Año y, dentro, una por Mes
  // en español (ej. "2026/Agosto") — confirmado por el usuario 2026-09-01,
  // mismo mecanismo de carpeta compartida que SIIGO_SHARE_URL de arriba. A
  // diferencia de Siigo, acá los nombres de archivo NO siguen ningún patrón
  // (los puso la persona a mano) — la app no adivina cuál es el soporte
  // correcto, solo lista los archivos de esa carpeta del mes para que el
  // usuario elija con un clic. Ver lib/gastos.js y [[project_gastos_modulo]].
  GASTOS_SOPORTES_SHARE_URL: "https://mydabogados.sharepoint.com/:f:/g/IgAADVSbZHufTL6YPL06oVvBAaBsQ2ucr_p9w8bP7v8W_HE?e=U3hfeM",
  // Portal de pagos del comercio "MD" en Davivienda (código 16310) —
  // entregado por el banco 2026-08-25. Es un formulario de LLENADO MANUAL
  // (concepto, valor, cliente, etc. — no acepta esos datos por parámetros de
  // URL, se probó con captura real del formulario), así que el botón de
  // "Pagar" solo abre este mismo enlace fijo en una pestaña nueva — no hay
  // forma de pre-llenar el valor/número de factura todavía. Si Davivienda
  // llega a dar documentación de parámetros soportados, ahí sí se podría
  // armar el link por factura.
  DAVIVIENDA_PAGOS_URL: "https://portalpagos.davivienda.com/#/comercio/16310/MD",
  // Módulo Administración > Documentos de la empresa — un solo enlace fijo a
  // la carpeta real de SharePoint con todos los documentos (pedido explícito
  // del usuario: "es un link para todos los documentos", sin lista/biblioteca
  // propia dentro de la app).
  DOCUMENTOS_EMPRESA_URL: "https://mydabogados.sharepoint.com/:f:/g/IgChHEoNJ81RTIM29zEZo0goASpa5NnRSXh6TeLdvLJ-QNA?e=uMeU0f",
  // Fuentes oficiales para actualizar las tablas de "Liquidación Intereses"
  // (Informes > Herramientas) — pedido explícito del usuario 2026-09-09:
  // botones que abren la página real donde se publica el dato nuevo cada
  // mes, para que sea rápido ir a mirar y cargar la fila que falte. No hay
  // forma de traer el dato en vivo (ambos publican como archivo Excel/PDF
  // nuevo cada mes, sin una dirección fija) — se sigue cargando a mano en
  // las listas SharePoint "TasasInteres"/"IPC", igual que antes con el Excel.
  IPC_FUENTE_URL: "https://www.dane.gov.co/index.php/estadisticas-por-tema/precios-y-costos/indice-de-precios-al-consumidor-ipc",
  TASAS_INTERES_FUENTE_URL: "https://www.superfinanciera.gov.co/publicaciones/10829/sala-de-prensacomunicados-de-prensa-interes-bancario-corriente-10829/",
  // "API Claude" Tarea 1 (2026-09-23, pedido explícito del usuario, ya con
  // aprobación interna — ver [[project_api_claude_tutelas]]): leer un correo
  // de este buzón y mandarlo al "robot" (PHP en el mismo cPanel de
  // www.lexaraabogados.com/app) para que la API de Claude extraiga los
  // campos de una Tutela nueva. El buzón todavía NO está compartido de
  // fábrica — cada cuenta que use el botón necesita acceso delegado
  // ("Acceso completo") a este buzón, dado desde admin.microsoft.com.
  TUTELAS_BUZON_CORREO: "Tutelas@lexaraabogados.com",
  // Buzón en cuyos BORRADORES se crea el memorial de Impulso Procesal (pedido del usuario 2026-10-21): quien lo use necesita acceso total (delegación) a este buzón.
  GERENCIA_BUZON_CORREO: "Gerencia@lexaraabogados.com",
  // URL real del robot en cPanel — confirmado subido 2026-09-23 (ver
  // robot-tutelas/ en este mismo repo, sube a public_html/robot-tutelas/,
  // NUNCA dentro de public_html/app/ que se reemplaza en cada publicación).
  ROBOT_CLAUDE_URL: "https://www.lexaraabogados.com/robot-tutelas/extraer-tutela.php",
  // Pestaña "Preguntas" de "Entrenar IA" (2026-09-23) — mismo robot/carpeta,
  // otro archivo: responde preguntas sobre las tutelas ya cargadas en el
  // portal, sin guardar nada. Ver robot-tutelas/responder-pregunta.php.
  ROBOT_PREGUNTAS_URL: "https://www.lexaraabogados.com/robot-tutelas/responder-pregunta.php",
  // "Solicitud de pruebas" (2026-10-07, pedido explícito del usuario): robot que arma el correo a
  // las áreas con el formato del despacho, y nombre del Word de ese formato en SharePoint (sitio
  // TutelasMDABOGADOS → Documentos — se lee de allá cada vez, así los cambios al Word se reflejan solos).
  // "Escrito con LexIA" desde el portal (Plan A, 2026-10-13): elegir el modelo y redactar la contestación u otros escritos con el menor gasto de créditos.
  ROBOT_ESCRITO_URL: "https://www.lexaraabogados.com/robot-tutelas/redactar-escrito.php",
  // Consulta de actuaciones en la Rama Judicial (2026-11-13): rama-judicial/consultar.php sube a public_html/rama-judicial/ (sin clave: lee la Consulta Nacional Unificada pública).
  // Plan B (2026-11-13): el hosting bloquea la salida por el puerto 448, así que la consulta corre en Netlify (rama-judicial/plan-b-netlify/). Si algún día el hosting abre el 448 se puede volver a https://www.lexaraabogados.com/rama-judicial/consultar.php
  RAMA_JUDICIAL_URL: "https://fluffy-cendol-243176.netlify.app/.netlify/functions/consultar",
  ROBOT_SOLICITUD_PRUEBAS_URL: "https://www.lexaraabogados.com/robot-tutelas/solicitud-pruebas.php",
  SOLICITUD_PRUEBAS_FORMATO_NOMBRE: "FORMATO SOLICITUD DE PRUEBAS.docx",
  // "Guardar lectura de LexIA en OneDrive" (2026-09-29, pedido explícito del
  // usuario: "que si de pronto se cierra el navegador no se pierda lo que
  // leyó la IA") — carpeta real de OneDrive (no una lista de SharePoint)
  // donde queda, por cada tutela, una subcarpeta "Tutela N" con un .txt del
  // correo completo + los datos que extrajo Claude. Necesita el permiso
  // Files.ReadWrite.All en Azure AD (ver getFilesToken en graph.js) — si
  // todavía no está aprobado, esta función falla sola sin romper el resto
  // del flujo de extracción (el usuario ve un aviso, pero los datos
  // extraídos igual quedan disponibles para crear la tutela).
  TUTELAS_ONEDRIVE_CARPETA_URL: "https://mydabogados-my.sharepoint.com/:f:/g/personal/tutelas_lexaraabogados_com/IgBn68eWTp8PRJ2V0cfH-ekEATMwdxnElIPo0v7Bp5x2KwA?e=mm3yG2",
};

// Lista fija de correos remitentes válidos para "Leer correo (IA)" en
// Tutelas — pedido explícito del usuario 2026-09-23: "no son mas de 5
// correos los cuales envían tutelas los puedo colocar manualmente" (en vez
// de leer la libreta de contactos real del buzón, que hubiera necesitado
// pedir un permiso nuevo en Azure AD). Confirmado 2026-09-23: daniacp@colmedica.com
// y Mgabrielac@aliansalud.com.co — puede haber más correos que "eventualmente
// los reemplazan", agregar cuando se confirmen.
// 2026-10-06, caso real tutela 28217: María Gabriela Charris escribió desde
// Mgabrielac@COLMEDICA.com (no desde @aliansalud.com.co) y el correo no
// aparecía en la lista de LexIA. Las mismas 2 personas escriben desde los dos
// dominios del grupo (Colmédica y Aliansalud), así que se permiten ambas
// variantes de cada una. Si algún correo de tutelas no aparece, lo más
// probable es que venga de una dirección que falta acá.
// Reuniones de Teams que se abren con un clic desde el Panorama general («Reuniones importantes», pedido del usuario 2026-10-27).
// Para agregar, quitar o cambiar una reunión basta editar esta lista: nombre, una línea de apoyo y el enlace de invitación de Teams.
export const REUNIONES_TEAMS = [
  { nombre: "Reunión semanal", detalle: "Reunión de Teams del equipo", url: "https://teams.microsoft.com/l/meetup-join/19:ExQcuPd2OC0bR9YMeT3OL1fjOTMTLRzzp2lXg2XTpT01%40thread.tacv2/1744732548582?context=%7b%22Tid%22:%22a89ceaa6-c4df-4b18-93a7-65dfa57a5541%22%2c%22Oid%22:%228822a97d-5224-4cc4-9895-c47c7769256e%22%7d" },
  { nombre: "Asesoría Jurídica", detalle: "Reunión de Teams de la asesoría", url: "https://teams.microsoft.com/l/meetup-join/19:3t8YIV8h6bWI6t3QBzGRRFh2YoXIymHkLyB0o7dAmRk1%40thread.tacv2/1746825072859?context=%7b%22Tid%22:%22a89ceaa6-c4df-4b18-93a7-65dfa57a5541%22%2c%22Oid%22:%228822a97d-5224-4cc4-9895-c47c7769256e%22%7d" },
  { nombre: "Universidad Nacional", detalle: "Reunión de Teams", url: "https://teams.microsoft.com/l/meetup-join/19:meeting_YjRhNGYxMjYtMjY4OS00ZmNlLWJiZjctN2RlYmY5MzU1YTBl%40thread.v2/0?context=%7b%22Tid%22:%22a89ceaa6-c4df-4b18-93a7-65dfa57a5541%22%2c%22Oid%22:%2208043049-5555-4bd7-8f72-0ae433572512%22%7d" },
];

// Sitios de SharePoint con acceso de un clic desde el Panorama general («Sitios de SharePoint», pedido del usuario 2026-10-27).
// Para agregar o cambiar uno basta editar esta lista: nombre, una línea de apoyo y la dirección del sitio.
export const SITIOS_SHAREPOINT = [
  { nombre: "Nuevos Procesos MD", detalle: "Sitio principal de procesos", url: "https://mydabogados.sharepoint.com/sites/NuevosProcesosMD/SitePages/CollabHome.aspx" },
  { nombre: "Tutelas MD Abogados", detalle: "Sitio de tutelas", url: "https://mydabogados.sharepoint.com/sites/TutelasMDABOGADOS" },
  { nombre: "Personal Mónica", detalle: "Sitio personal de Mónica", url: "https://mydabogados.sharepoint.com/sites/PersonalMonica" },
];

export const TUTELAS_REMITENTES_PERMITIDOS = [
  "daniacp@colmedica.com", "daniacp@aliansalud.com.co", "daniacp@umd.com.co",
  "Mgabrielac@aliansalud.com.co", "Mgabrielac@colmedica.com",
  "YessicaB@aliansalud.com.co", "YessicaB@colmedica.com",
  // 2026-11-25: Shirley Ximena Velandia Castillo (área jurídica del grupo Colmédica) también envía notificaciones de tutelas (p. ej. 28532); escribe desde los dos dominios.
  "SximenaV@aliansalud.com.co", "SximenaV@colmedica.com",
];

// "Diligenciamiento Formatos Empresas" (Informes > Herramientas) — agregada
// 2026-09-11, pedido explícito del usuario ("Opción 1 + A"): carpeta real
// con los documentos corporativos fijos de MD Abogados (Cámara de
// Comercio, RUT, certificación bancaria, etc. — ver
// DOCUMENTOS_CORPORATIVOS_TIPOS más abajo) que casi siempre hay que
// adjuntar cuando un banco/cliente/EPS pide su propio "formato de
// vinculación de proveedores". Ruta real dada por el usuario 2026-09-11,
// dentro del sitio RAÍZ del tenant ("Administración Lexara" en la UI de
// SharePoint — mismo sitio que ya usan Horas Extras/Vacaciones, ver
// useRootSite en graph.js) — sin necesidad de ningún link compartido, la
// app se conecta directo por ruta.
export const DOCUMENTOS_CORPORATIVOS_RUTA = "ADMINISTRACION/Documentos Actuales MD ABOGADOS";

// "Audiencias Términos" (Informes > Procesos Judiciales) — agregado
// 2026-09-13: al crear/editar/eliminar una Audiencia o Término, la app
// crea/mueve/borra automáticamente el evento correspondiente en un
// calendario de Outlook (pedido explícito del usuario). El permiso
// Calendars.ReadWrite YA está aprobado en Azure AD (confirmado 2026-09-13).
// El usuario decidió (2026-09-13) crear un calendario NUEVO y adicional (no
// el calendario principal) dentro del propio buzón de
// Soporte@lexaraabogados.com, y compartirlo desde ahí con el resto de
// cuentas — por eso 'secundario', buscado por NOMBRE (no hace falta ID
// técnico) entre los calendarios de quien inicia sesión (ver
// pathCalendario en graph.js). Nombre real confirmado por el usuario
// 2026-09-13 (captura de Outlook): "LexaraAbogados". Otras formas
// disponibles si el enfoque cambia:
//   { tipo:'personal' }                                     — el calendario principal de quien inicia sesión
//   { tipo:'buzon', correo:'correo@dominio' }                — el calendario principal de OTRO buzón con acceso delegado
//   { tipo:'grupo', id:'<id del grupo Microsoft 365>' }      — el calendario de un grupo
export const CALENDARIO_AUDIENCIAS_TERMINOS = { tipo:'secundario', nombreCalendario:'LexaraAbogados' };

// Cada "tipo" de documento del kit + pistas (hints) de nombre de archivo
// para encontrarlo dentro de DOCUMENTOS_CORPORATIVOS_URL — mismo criterio
// que siigoNombresPosibles/RUTAS_CARPETAS_ENTIDAD: nunca inventa, si ningún
// archivo real calza con las pistas de un tipo, ese tipo queda "no
// encontrado" en vez de adivinar cuál es. Los `hints` se comparan
// normalizados (sin tildes, minúsculas) contra el nombre real del archivo.
export const DOCUMENTOS_CORPORATIVOS_TIPOS = [
  { key: "camaraComercio", label: "Cámara de Comercio", hints: ["camara de comercio", "camara comercio", "camaracomercio"] },
  { key: "rut", label: "RUT", hints: ["rut"] },
  { key: "certificacionBancaria", label: "Certificación bancaria", hints: ["certificacion bancaria", "cert bancaria", "certificacion cuenta bancaria"] },
  { key: "estadosFinancieros", label: "Estados financieros", hints: ["estados financieros", "estado financiero"] },
  { key: "composicionAccionaria", label: "Composición accionaria", hints: ["composicion accionaria"] },
  { key: "cedulaRepresentante", label: "Cédula representante legal", hints: ["cedula representante", "cc representante", "cedula rep legal"] },
];

// Ficha de datos de MD Abogados SAS — texto fijo para copiar/pegar al
// llenar el formato de la empresa externa. Representante Legal/C.C./T.P.
// reusan EXACTAMENTE los mismos datos que ya usa FIRMA_DEFECTO en
// informesPDF.js (misma persona, un solo lugar de verdad).
// Dirección/Teléfono/Correo/Actividad económica: valores REALES sacados del
// certificado de Cámara de Comercio (25 de julio de 2026) — quedan acá como
// respaldo, pero la herramienta los vuelve a leer en vivo del documento real
// cada vez que lo carga (ver extraerDatosCamaraComercio en
// lib/documentosCorporativos.js), así que si el dato cambia (nueva dirección,
// nuevo teléfono) con solo subir el certificado actualizado ya queda al día
// sin tocar código. El correo real registrado en Cámara de Comercio es
// "gerencia@lexaraabogados.com" (DISTINTO del correo de soporte de esta app,
// Soporte@lexaraabogados.com) — se usa el de Cámara de Comercio acá porque es
// el que de verdad hay que reportarle a bancos/clientes.
export const FICHA_EMPRESA_MD = {
  razonSocial: "MD ABOGADOS SAS",
  nit: "900.495.788-3",
  representanteLegal: "MÓNICA PAOLA QUINTERO JIMÉNEZ",
  ccRepresentante: "C.C. No. 40.039.240 de Tunja",
  tarjetaProfesional: "T. P. No. 97.956 del C. S. de la J.",
  direccion: "Avenida Carrera 14 No. 47 - 39, Torre A Oficina 5, Bogotá D.C.",
  ciudad: "Bogotá D.C.",
  telefono: "3124420026",
  correo: "gerencia@lexaraabogados.com",
  actividadEconomica: "6910 (Actividades jurídicas)",
  // Estados Financieros 2025 (corte 31 de diciembre) — sacados del documento
  // real, PENDIENTE que el usuario los confirme (ver nota en CHANGELOG: a
  // diferencia de RUT/Cámara de Comercio, este documento no se lee en vivo
  // porque su tabla queda muy revuelta al extraer el texto — el riesgo de
  // tomar un número equivocado es real, así que se prefirió dejarlo fijo acá
  // y que el usuario lo actualice a mano una vez al año).
  valorActivos: "$397.185.912",
  valorPasivos: "$44.851.588",
  valorPatrimonio: "$352.334.324",
};

// =========================================================================
// "Buscar y vincular carpeta del proceso" (Link Carpetas / Link Cliente) —
// pedido explícito del usuario 2026-09-07: la carpeta real del proceso vive
// en la biblioteca de documentos del sitio principal, bajo Procesos/{Entidad}
// (o Procesos/Grupo Colmedica/{sub-Entidad} para ese grupo), y se identifica
// por "número corto" (ej. "2011-00576") en el NOMBRE de la carpeta, no por
// una relación real de SharePoint.
//
// La ruta se busca por el valor real de "Entidad" del proceso (normalizado
// a mayúsculas sin tildes) — el campo Entidad NO es una lista fija, sale de
// los valores reales que ya existen en Clientes, así que cualquier Entidad
// que no esté aquí simplemente no tiene ruta conocida todavía (se avisa,
// no se inventa una).
//
// profundidad:1 = las carpetas de proceso están directamente adentro de la
// ruta de arriba (Sos, Famisanar, Jrci, Gtm, Colpatria — confirmado por el
// usuario con una captura real de "Procesos/Sos").
// Bug real corregido 2026-09-10: Grupo Colmédica (Colmédica/Aliansalud/Umd)
// tenía profundidad:2 con una ruta que YA apunta directo a la sub-carpeta
// de Cliente (ej. "Procesos/Grupo Colmedica/Aliansalud") — profundidad:2
// hacía que bajara UN nivel de más buscando una carpeta de Cliente que ya
// no existe ahí (las carpetas de proceso están directas adentro), así que
// nunca encontraba nada. Confirmado con captura real: "Procesos/Grupo
// Colmedica" trae las 3 carpetas de Cliente (Aliansalud/Colmédica/Umd), y
// DENTRO de cada una ya están las carpetas de proceso por número corto —
// o sea, la carpeta de Cliente ya está incluida en la ruta de abajo, así
// que de ahí para abajo es profundidad:1 igual que las demás Entidades.
export const RUTAS_CARPETAS_ENTIDAD = {
  SOS: { ruta: "Procesos/Sos", profundidad: 1 },
  FAMISANAR: { ruta: "Procesos/Famisanar", profundidad: 1 },
  JRCI: { ruta: "Procesos/Jrci", profundidad: 1 },
  GTM: { ruta: "Procesos/Gtm", profundidad: 1 },
  COLPATRIA: { ruta: "Procesos/Colpatria", profundidad: 1 },
  // "GRUPO COLMEDICA" es el valor real confirmado para la sub-Entidad
  // "Colmédica" (ver ENTIDAD_UNIFICADA en InformesView.jsx) — Aliansalud y
  // Umd, si son valores reales distintos de Entidad, comparten la misma
  // carpeta raíz "Grupo Colmedica" pero cada uno su propia sub-carpeta.
  "GRUPO COLMEDICA": { ruta: "Procesos/Grupo Colmedica/Colmédica", profundidad: 1 },
  ALIANSALUD: { ruta: "Procesos/Grupo Colmedica/Aliansalud", profundidad: 1 },
  UMD: { ruta: "Procesos/Grupo Colmedica/Umd", profundidad: 1 },
};

// =========================================================================
// "Crear link para compartir" (Informes) — pedido explícito del usuario
// 2026-09-07: explorador genérico de SharePoint (Sitio → biblioteca de
// Documentos → subcarpetas/archivos) para generar un enlace de SOLO
// LECTURA que no caduca (sin expirationDateTime) de cualquier archivo o
// carpeta, sin depender de la lógica específica de Procesos judiciales de
// arriba. Los 3 primeros ya los usa la app en otros módulos; "Personal
// Mónica" es nuevo, solo para este explorador.
export const SITIOS_EXPLORADOR = [
  { key: "principal", nombre: "NuevosProcesosMD (sitio principal)", sitePath: null }, // null = config.SP_SITE_PATH
  { key: "tutelas", nombre: "TutelasMDABOGADOS", sitePathKey: "SP_SITE_PATH_TUTELAS" },
  { key: "raiz", nombre: "Administración Lexara (sitio raíz del tenant)", useRootSite: true },
  { key: "personalMonica", nombre: "Personal Mónica", sitePath: "/sites/PersonalMonica" },
];

// =========================================================================
// REGISTRO DE LISTAS DE SHAREPOINT
// Cada lista de SharePoint que la app usa se define una sola vez aquí:
// su nombre real, sus campos semánticos (con pistas para adivinar el
// mapeo) y el mapeo fijo ya confirmado columna-por-columna. Para agregar
// una lista nueva (Facturación, Desistimientos, ...) basta con sumar una
// entrada aquí y su vista de tabla — no hace falta tocar la lógica de
// conexión ni de mapeo, que es genérica para todas.
// =========================================================================
export const SHAREPOINT_LISTS_CONFIG = [
  {
    key: "procesos",
    listName: "Procesos Judiciales",
    label: "Procesos judiciales",
    semanticFields: [
      {key:"Radicado", label:"Numero_Corto", hint:["radicado"], required:true},
      {key:"Cliente", label:"Cliente", hint:["cliente","demandante"], required:true},
      {key:"Entidad", label:"Entidad", hint:["entidad"]},
      {key:"Apoderado", label:"Apoderado", hint:["apoderad"]},
      {key:"Despacho", label:"Despacho / juzgado", hint:["despacho","juzgado","corte"]},
      {key:"NumeroDespacho", label:"No. de despacho", hint:["numero de despacho","numero despacho","número de despacho"]},
      {key:"Instancia", label:"Instancia", hint:["instancia"]},
      {key:"TipoProceso", label:"Tipo de proceso", hint:["tipo de proceso","tipoproceso","tipo_proceso"]},
      {key:"TipoAccion", label:"Tipo de Acción", hint:["tipo de accion","tipo de acción","tipoaccion"]},
      {key:"NumeroContrato", label:"No. de contrato", hint:["contrato"]},
      {key:"EtapaProcesal", label:"Etapa procesal", hint:["etapa"]},
      {key:"Estado", label:"Estado", hint:["estado"], required:true},
      {key:"FechaAdmision", label:"Fecha de admisión", hint:["admision","admisión"]},
      {key:"FechaContestacion", label:"Fecha de contestación", hint:["contestacion","contestación"]},
      {key:"CalificacionContingencia", label:"Calificación de contingencia", hint:["calificacion","calificación","conting"]},
      {key:"EstadoVT", label:"Estado V/T", hint:["estado v/t","estado vt"]},
      {key:"Observaciones", label:"Observaciones", hint:["observ"]},
      {key:"LinkCarpeta", label:"Link a la carpeta", hint:["link carpeta","carpetas"]},
      // Campos adicionales de la lista real "Procesos Judiciales" — vistos en
      // el formulario Access original, todavía sin mapear (se confirman uno
      // a uno desde Configuración). Agrupados en la pestaña "Datos generales"
      // (rediseñada en tarjetas) y "Trazabilidad fechas" del panel de proceso.
      {key:"NoCompleto", label:"No. completo", hint:["no completo","numero completo","número completo"]},
      {key:"ParteActuamos", label:"Parte en que actuamos", hint:["parte en que actuamos","parte actuamos"]},
      {key:"AbogadoEncargado", label:"Abogado encargado", hint:["abogado encargado"]},
      {key:"CCApoderada", label:"CC Apoderada", hint:["cc apoderada","cc apoderado"]},
      {key:"Demandante", label:"Demandante", hint:["demandante"]},
      {key:"Demandado", label:"Demandado", hint:["demandado"]},
      {key:"LinkContrato", label:"Link contrato", hint:["link contrato"]},
      {key:"LinkCliente", label:"Link cliente", hint:["link cliente"]},
      {key:"LinkDespacho", label:"Link despacho", hint:["link despacho"]},
      {key:"CorreoDespacho", label:"Correo despacho", hint:["correo despacho"]},
      {key:"HistoricoNumerosCompletos", label:"Histórico números completos", hint:["historico numeros completos","histórico números completos"]},
      // Distinto del anterior: bitácora narrativa del proceso (actuaciones,
      // fechas y decisiones a lo largo del tiempo) — columna real de
      // SharePoint con texto enriquecido (permite negrita/subrayado/resaltado),
      // igual que Observaciones.
      {key:"Historico", label:"Histórico", hint:["historico","histórico"]},
      {key:"ValorRadicacion", label:"Valor radicación", hint:["valor radicacion","valor radicación"]},
      {key:"ValorReforma", label:"Valor reforma", hint:["valor reforma"]},
      {key:"ValorActualDemanda", label:"Valor actual demanda", hint:["valor actual demanda"]},
      {key:"FechaInstancia", label:"Fecha instancia", hint:["fecha instancia"]},
      {key:"FechaUltimoEstado", label:"Fecha último estado", hint:["fecha ultimo estado","fecha último estado"]},
      // Los siguientes 3 se agregaron en la pestaña "Trazabilidad fechas" —
      // Admitida/Prueba Pericial son listas Sí/No; Origen/Tipo Glosa es texto.
      {key:"Admitida", label:"Admitida", hint:["admitida"]},
      {key:"PruebaPericial", label:"Prueba Pericial", hint:["prueba pericial"]},
      {key:"OrigenTipoGlosa", label:"Origen/Tipo Glosa", hint:["origen tipo glosa","origen/tipo glosa","tipo glosa"]},
      // Agregados 2026-08-14 para el módulo "Informes" — Entidad SOS pide un
      // informe (Excel + PDF) con estas columnas exactas, tomadas de su
      // consulta real de Access. La mayoría de sus columnas ya existían acá
      // con otro nombre (ver mapeo en informeSOS.js); estas 13 son nuevas.
      {key:"NaturalezaProceso", label:"Naturaleza del proceso", hint:["naturaleza del proceso","naturaleza proceso"]},
      {key:"Subclasificacion", label:"Subclasificación", hint:["subclasificacion","subclasificación"]},
      {key:"Numero5Digitos", label:"Número 5 dígitos", hint:["numero 5 digitos","número 5 dígitos"]},
      {key:"FechaReformaDemanda", label:"Fecha reforma de demanda", hint:["fecha reforma de demanda","fecha reforma demanda"]},
      {key:"ValorCarteraActual", label:"Valor cartera actual", hint:["valor cartera actual","valor cartera"]},
      {key:"EnlaceProceso", label:"Enlace proceso", hint:["enlace proceso"]},
      {key:"GlosaDemandada", label:"Glosa demandada", hint:["glosa demandada"]},
      {key:"Departamento", label:"Departamento", hint:["departamento"]},
      {key:"Municipio", label:"Municipio", hint:["municipio"]},
      {key:"DemandanteIdentificacion", label:"No. de identificación demandante", hint:["identificacion demandante","identificación demandante","numero de identificacion demandante"]},
      {key:"MedidaCautelar", label:"Medida cautelar", hint:["medida cautelar"]},
      {key:"MontoMedidaCautelar", label:"Monto medida cautelar", hint:["monto medida cautelar"]},
      {key:"PorcentajeCalificacion", label:"Porcentaje de la calificación", hint:["porcentaje de la calificacion","porcentaje calificacion","porcentaje de la calificación"]},
      // Agregados 2026-08-16 al leer el informe real de la Entidad "Famisanar"
      // — 2 campos que no tenían equivalente entre los ya existentes.
      // "Radicado Actual" (formato "2024-10072") no es lo mismo que Radicado
      // (Numero_Corto, con guiones) ni que Numero5Digitos (solo los 5 dígitos
      // finales) — se deja como su propio campo en vez de adivinar el cálculo.
      {key:"RadicadoActual", label:"Radicado actual", hint:["radicado actual"]},
      {key:"FechaTerminacion", label:"Fecha terminación", hint:["fecha terminacion","fecha terminación"]},
      // Agregado 2026-09-17, pedido explícito del usuario para el informe SOS
      // ("entre columnas K-L introduce la columna 'Radicación del Proceso'").
      // Al principio se asumió que era la misma columna que Radicado
      // (Numero_Corto) — CORREGIDO al ver el mapeo real exportado por el
      // usuario: es una columna PROPIA de fecha ("Fecha Radicación del
      // Proceso"), distinta de la fecha de Admisión.
      {key:"RadicacionProceso", label:"Fecha radicación del proceso", hint:["radicacion del proceso","radicación del proceso","fecha radicacion del proceso"]},
    ],
    // Mapeo real completo, confirmado por el usuario desde Configuración y
    // exportado el 2026-08-16 ("actualiza el proceso de mapeo") — se deja
    // horneado acá como default para que la app funcione en cualquier
    // navegador/equipo sin tener que rehacer Configuración (antes solo vivía
    // en localStorage, ver [[project_mapping_persistence_and_link_fields]]).
    // OJO: varios campos "nuevos" de los informes por Entidad en realidad
    // APUNTAN A LA MISMA COLUMNA que un campo ya existente (no son columnas
    // reales aparte) — editar ambos en el mismo guardado puede pisarse entre
    // sí. Ver nota en [[project_informes_modulo]].
    mapping: {
      Radicado: "numero_x0020_corto",
      Cliente: "Cliente",
      Entidad: "Entidad",
      Apoderado: "Apoderada",
      Despacho: "Despacho",
      NumeroDespacho: "numero_x0020_de_x0020_despacho",
      Instancia: "Instancia",
      TipoProceso: "Tipo_x0020_de_x0020_Proceso",
      TipoAccion: "Tipo_x0020_de_x0020_Accion",
      NumeroContrato: "No_x0020_Contrato",
      EtapaProcesal: "Etapa_x0020_Procesal",
      Estado: "Estado",
      FechaAdmision: "Fecha_x0020_Admision_x0020_del_x",
      FechaContestacion: "Fecha_x0020_Contestacion_x0020_d",
      CalificacionContingencia: "Calificacion_de_la_contingencia",
      EstadoVT: "Estado_x0020_V_x002f_T",
      Observaciones: "Observaciones",
      // LinkCarpeta/LinkContrato/LinkCliente se recrearon como columnas de
      // texto plano el 2026-09-07 (venían como "Hipervínculo o imagen" —
      // mismo problema real que Soporte Factura/Pago de Gastos: Graph nunca
      // permite escribir ahí). El nombre interno nuevo quedó SIN espacio
      // (antes era "Link_x0020_Carpetas" con "_x0020_"), confirmado con el
      // mapeo real exportado por el usuario desde Configuración.
      LinkCarpeta: "LinkCarpetas",
      NoCompleto: "No_x0020_Completo",
      AbogadoEncargado: "abogado_x0020_encargado",
      CCApoderada: "CC_x0020_Apoderada",
      Demandante: "Demandante",
      Demandado: "Demandado",
      LinkContrato: "LinkContrato",
      LinkCliente: "LinkCliente",
      LinkDespacho: "LinkDespacho",
      CorreoDespacho: "Correo_x0020_despacho",
      HistoricoNumerosCompletos: "Historico_x0020_numeros_x0020_co",
      Historico: "Historico",
      ValorRadicacion: "Valor_x0020_radicacion",
      ValorReforma: "Valor_x0020_Reforma",
      ValorActualDemanda: "Valor_x0020_Actual_x0020_Demanda",
      FechaInstancia: "fecha_x0020_Instancia",
      FechaUltimoEstado: "fecha_x0020_ultimo_x0020_estado",
      ParteActuamos: "Parte_x0020_en_x0020_la_x0020_qu",
      Admitida: "Admitida",
      PruebaPericial: "Prueba_x0020_Pericial",
      OrigenTipoGlosa: "Origen_x002f_Tipo_x0020_Glosa",
      // Estos no son columnas propias — apuntan a la MISMA columna real de
      // otro campo (confirmado por el usuario en Configuración).
      NaturalezaProceso: "Tipo_x0020_de_x0020_Accion",       // = TipoAccion
      Subclasificacion: "Tipo_x0020_de_x0020_Proceso",       // = TipoProceso
      Numero5Digitos: "numero_x0020_corto",                  // = Radicado
      ValorCarteraActual: "Valor_x0020_Actual_x0020_Demanda", // = ValorActualDemanda
      // OJO: el mapeo auto-detectado el 2026-09-07 sugirió "LinkCarpetas" acá
      // en vez de "LinkCliente" (las 2 columnas se ven parecidas para el
      // adivinador de columnas ahora que ambas son texto plano) — se dejó el
      // alias histórico (= LinkCliente, para los informes SOS/Lexara) hasta
      // que el usuario confirme cuál es el correcto.
      EnlaceProceso: "LinkCliente",                          // = LinkCliente
      GlosaDemandada: "Origen_x002f_Tipo_x0020_Glosa",        // = OrigenTipoGlosa
      RadicadoActual: "No_x0020_Completo",                    // = NoCompleto
      // Este mapeo de por sí ya no se usa para calcular el valor real (ver
      // nota 2026-09-17 en informeSOS.js: el NIT vive en la lista Clientes,
      // no en el Proceso, así que ese archivo lo busca por Cliente/RazonSocial
      // en vez de leer esta columna) — se deja el mapeo solo para que
      // Configuración no muestre este campo como "sin mapear".
      DemandanteIdentificacion: "Cliente",                    // = Cliente
      Departamento: "Ciudad",
      Municipio: "Ciudad",                                    // mismo campo que Departamento
      FechaReformaDemanda: "Fecha_x0020_reforma_x0020_de_x00",
      MedidaCautelar: "Medidas_x0020_Cautelares",
      MontoMedidaCautelar: "Monto_x0020_Medida_x0020_Cautela",
      PorcentajeCalificacion: "Porcentaje_de_la_Calificacion",
      FechaTerminacion: "Fecha_x0020_Posible_x0020_Termin", // ojo: es "Fecha POSIBLE de terminación", no una fecha real ya ocurrida
      // Corregido 2026-09-17 al ver el mapeo real exportado por el usuario:
      // NO es la misma columna que Radicado (numero_x0020_corto, como se
      // había asumido al agregar este campo) — es su propia columna de
      // fecha, "Fecha Radicación del Proceso".
      RadicacionProceso: "Fecha_x0020_Radicacion_x0020_del",
    },
  },
  {
    key: "clientes",
    listName: "Clientes",
    label: "Clientes",
    semanticFields: [
      {key:"RazonSocial", label:"Razón social", hint:["razon social","razón social"], required:true},
      {key:"Nit", label:"NIT", hint:["nit"]},
      // No existe columna real "Ciudad" en la lista de Clientes (confirmado
      // por el usuario) — se quitó de aquí para que Configuración deje de
      // mostrarla como "sin mapear". El campo Ciudad de Facturas/Órdenes de
      // compra sigue funcionando igual (editable por documento), solo que
      // ya no intenta guardarse en ninguna columna real del Cliente.
      {key:"Direccion", label:"Dirección", hint:["direccion","dirrección","dirreccion"]},
      {key:"Telefono", label:"Teléfono", hint:["telefono","teléfono"]},
      {key:"Correo", label:"Correo", hint:["correo"]},
      {key:"Entidad", label:"Entidad", hint:["entidad"]},
    ],
    mapping: {
      RazonSocial: "RAZON_x0020_SOCIAL",
      Nit: "NIT",
      Direccion: "DIRRECCION",
      Telefono: "TELEFONO",
      Correo: "CORREO",
      Entidad: "Entidad",
    },
  },
  {
    key: "facturacion",
    listName: "base facturas",
    label: "Facturación",
    // Las líneas de detalle (Descripción/Cantidad/Valor unitario/Total) no son una
    // tabla aparte: son 6 juegos de columnas fijos en la misma lista (Descripcion1..6, etc.),
    // migrados así desde la base Access original.
    semanticFields: [
      {key:"Factura", label:"Factura", hint:["factura"], required:true},
      {key:"Dia", label:"Día", hint:["dia","día"]},
      {key:"Mes", label:"Mes", hint:["mes"]},
      {key:"Anio", label:"Año", hint:["año","ano","anio"]},
      {key:"Contrato", label:"Contrato", hint:["contrato"], required:true},
      ...Array.from({length:6}, (_,i) => i+1).flatMap(n => [
        {key:`Descripcion${n}`, label:`Descripción ${n}`, hint:[`descripcion ${n}`,`descripcion${n}`]},
        {key:`Cantidad${n}`, label:`Cantidad ${n}`, hint:[`cantidad ${n}`,`cantidad${n}`]},
        {key:`ValorUnitario${n}`, label:`Valor unitario ${n}`, hint:[`valor unitario ${n}`,`valorunitario${n}`]},
      ]),
      {key:"Observacion", label:"Observación", hint:["observacion","observación"]},
      {key:"EstadoFactura", label:"Estado de factura", hint:["estado de factura"]},
      {key:"CodigoCliente", label:"Código cliente", hint:["codigo cliente","código cliente","id cliente"], required:true},
      {key:"EtapaContrato", label:"Etapa contrato", hint:["etapa contrato","etapa"]},
      {key:"Proceso", label:"Proceso", hint:["proceso"]},
      {key:"Fecha", label:"Fecha", hint:["fecha"]},
      ...Array.from({length:6}, (_,i) => i+1).map(n => ({key:`Total${n}`, label:`Total ${n}`, hint:[`total ${n}`,`total${n}`]})),
      {key:"Subtotal", label:"Subtotales", hint:["subtotales","subtotal"]},
      {key:"Iva", label:"IVA", hint:["iva"]},
      {key:"Total", label:"Total", hint:["total"]},
      {key:"RetIva", label:"Ret IVA", hint:["ret iva","retencion iva","retención iva"]},
      {key:"ValorAPagar", label:"Valor a pagar", hint:["valor a pagar"]},
      // Fecha/TotalN/Subtotal/IVA/Total/RetIva sí son columnas reales en SharePoint.
      // Se calculan al crear una factura nueva (Fecha desde Día/Mes/Año, TotalN desde
      // CantidadN × Valor unitarioN, etc.) y ese valor calculado queda guardado. Al
      // editar una factura existente, solo se recalculan si el usuario cambia un
      // campo de origen — si no, se respeta el dato ya guardado (ver FacturaDrawer).
      // y el % de IVA, pero también se guardan como columnas reales en SharePoint.
    ],
    mapping: {
      Factura: "FACTURA",
      Dia: "DIA",
      Mes: "MES",
      Anio: "A_x00d1_O",
      Contrato: "CONTRATO",
      Descripcion1: "DESCRIPCION_x0020_1",
      Cantidad1: "CANTIDAD_x0020_1",
      ValorUnitario1: "VALOR_x0020_UNITARIO_x0020_1",
      Descripcion2: "DESCRIPCION_x0020_2",
      Cantidad2: "CANTIDAD_x0020_2",
      ValorUnitario2: "VALOR_x0020_UNITARIO_x0020_2",
      Descripcion3: "DESCRIPCION_x0020_3",
      Cantidad3: "CANTIDAD_x0020_3",
      ValorUnitario3: "VALOR_x0020_UNITARIO_x0020_3",
      Descripcion4: "DESCRIPCION_x0020_4",
      Cantidad4: "CANTIDAD_x0020_4",
      ValorUnitario4: "VALOR_x0020_UNITARIO_x0020_4",
      Descripcion5: "DESCRIPCION_x0020_5",
      Cantidad5: "CANTIDAD_x0020_5",
      ValorUnitario5: "VALOR_x0020_UNITARIO_x0020_5",
      Descripcion6: "DESCRIPCION_x0020_6",
      Cantidad6: "CANTIDAD_x0020_6",
      ValorUnitario6: "VALOR_x0020_UNITARIO_x0020_6",
      Observacion: "observacion",
      EstadoFactura: "Estado_x0020_de_x0020_factura",
      CodigoCliente: "CODIGO_x0020_CLIENTE",
      EtapaContrato: "ETAPA_x0020_CONTRATO",
      Proceso: "Proceso",
      Fecha: "FECHA",
      Total1: "TOTAL_x0020_1",
      Total2: "TOTAL_x0020_2",
      Total3: "TOTAL_x0020_3",
      Total4: "TOTAL_x0020_4",
      Total5: "TOTAL_x0020_5",
      Total6: "TOTAL_x0020_6",
      Subtotal: "SUBTOTALES",
      Iva: "IVA",
      Total: "TOTAL",
      RetIva: "RET_x0020_IVA",
      ValorAPagar: "VALOR_x0020_A_x0020_PAGAR",
    },
  },
  {
    key: "ordenesCompra",
    listName: "Órdenes de Compra",
    label: "Órdenes de compra",
    // Mismo esquema de líneas fijas (Descripcion/Cantidad/ValorUnitario x6) que
    // Facturación — es "el mismo formulario" pero contra otra lista. Diferencias:
    // el número de orden es directamente el ID (no hace falta columna propia,
    // ver ordenCompraNumero en graph.js), y el campo "Factura" no se autonumera:
    // guarda automáticamente el número de la factura de "base facturas" que
    // comparte el mismo Contrato (ver facturaForOrdenCompra en graph.js).
    semanticFields: [
      {key:"Contrato", label:"Contrato", hint:["contrato"], required:true},
      {key:"Proceso", label:"Proceso", hint:["proceso"]},
      {key:"CodigoCliente", label:"Código cliente", hint:["codigo cliente","código cliente","id cliente"]},
      {key:"Dia", label:"Día", hint:["dia","día"]},
      {key:"Mes", label:"Mes", hint:["mes"]},
      {key:"Anio", label:"Año", hint:["año","ano","anio"]},
      ...Array.from({length:6}, (_,i) => i+1).flatMap(n => [
        {key:`Descripcion${n}`, label:`Descripción ${n}`, hint:[`descripcion ${n}`,`descripcion${n}`]},
        {key:`Cantidad${n}`, label:`Cantidad ${n}`, hint:[`cantidad ${n}`,`cantidad${n}`]},
        {key:`ValorUnitario${n}`, label:`Valor unitario ${n}`, hint:[`valor unitario ${n}`,`valorunitario${n}`]},
      ]),
      {key:"Observacion", label:"Observación", hint:["observacion","observación"]},
      {key:"EtapaContrato", label:"Etapa contrato", hint:["etapa contrato","etapa"]},
      {key:"Fecha", label:"Fecha", hint:["fecha"]},
      ...Array.from({length:6}, (_,i) => i+1).map(n => ({key:`Total${n}`, label:`Total ${n}`, hint:[`total ${n}`,`total${n}`]})),
      {key:"Subtotal", label:"Subtotales", hint:["subtotales","subtotal"]},
      {key:"Iva", label:"IVA", hint:["iva"]},
      {key:"Total", label:"Total", hint:["total"]},
      {key:"RetIva", label:"Ret IVA", hint:["ret iva","retencion iva","retención iva"]},
      {key:"ValorAPagar", label:"Valor a pagar", hint:["valor a pagar"]},
      {key:"Factura", label:"Factura relacionada", hint:["factura"]},
    ],
    mapping: {
      Contrato: "CONTRATO",
      Proceso: "Proceso",
      CodigoCliente: "CODIGO_x0020_CLIENTE",
      Dia: "DIA",
      Mes: "MES",
      Anio: "A_x00d1_O",
      Descripcion1: "DESCRIPCION_x0020_1",
      Cantidad1: "CANTIDAD_x0020_1",
      ValorUnitario1: "VALOR_x0020_UNITARIO_x0020_1",
      Descripcion2: "DESCRIPCION_x0020_2",
      Cantidad2: "CANTIDAD_x0020_2",
      ValorUnitario2: "VALOR_x0020_UNITARIO_x0020_2",
      Descripcion3: "DESCRIPCION_x0020_3",
      Cantidad3: "CANTIDAD_x0020_3",
      ValorUnitario3: "VALOR_x0020_UNITARIO_x0020_3",
      Descripcion4: "DESCRIPCION_x0020_4",
      Cantidad4: "CANTIDAD_x0020_4",
      ValorUnitario4: "VALOR_x0020_UNITARIO_x0020_4",
      Descripcion5: "DESCRIPCION_x0020_5",
      Cantidad5: "CANTIDAD_x0020_5",
      ValorUnitario5: "VALOR_x0020_UNITARIO_x0020_5",
      Descripcion6: "DESCRIPCION_x0020_6",
      Cantidad6: "CANTIDAD_x0020_6",
      ValorUnitario6: "VALOR_x0020_UNITARIO_x0020_6",
      Observacion: "observacion",
      EtapaContrato: "ETAPA_x0020_CONTRATO",
      Fecha: "FECHA",
      Total1: "TOTAL_x0020_1",
      Total2: "TOTAL_x0020_2",
      Total3: "TOTAL_x0020_3",
      Total4: "TOTAL_x0020_4",
      Total5: "TOTAL_x0020_5",
      Total6: "TOTAL_x0020_6",
      Subtotal: "SUBTOTALES",
      Iva: "IVA",
      Total: "TOTAL",
      RetIva: "RET_x0020_IVA",
      ValorAPagar: "VALOR_x0020_A_x0020_PAGAR",
      Factura: "FACTURA",
    },
  },
  {
    key: "colaboradores",
    listName: "Equipo MD",
    label: "Colaborador Lexara",
    // Base del sistema de permisos (ver src/lib/permissions.js): "Módulos
    // permitidos" (texto, lista separada por comas de los módulos que puede
    // ver esta persona) y "Solo lectura" (Sí/No) son las columnas que de
    // verdad deciden el acceso — se cruza por Correo contra la cuenta de
    // Microsoft 365 con la que se inició sesión. El "Rol" (Administrador/
    // Jefe/Colaborador) ya no decide nada por sí solo: se conserva solo como
    // etiqueta informativa y como valor de respaldo mientras "Módulos
    // permitidos" esté vacío (colaboradores creados antes de este cambio).
    semanticFields: [
      {key:"Nombre", label:"Nombre", hint:["nombre"], required:true},
      {key:"TipoIdentificacion", label:"Tipo de identificación", hint:["tipo identif","tipo de identificacion","tipo de identificación"]},
      {key:"Identificacion", label:"Identificación", hint:["identificacion","identificación"]},
      {key:"Telefono", label:"Teléfono", hint:["telefono","teléfono"]},
      {key:"Direccion", label:"Dirección", hint:["direccion","dirección"]},
      {key:"Correo", label:"Correo", hint:["correo","email"], required:true},
      {key:"Activo", label:"Activo", hint:["activo"]},
      {key:"Rol", label:"Rol", hint:["rol"], required:true},
      {key:"TipoColaborador", label:"Tipo de contrato", hint:["tipo de contrato","tipo de colaborador","tipo colaborador"]},
      {key:"ModulosPermitidos", label:"Módulos permitidos", hint:["modulos permitidos","módulos permitidos","modulos permi"]},
      {key:"SoloLectura", label:"Solo lectura", hint:["solo lectura"]},
      // Agregados 2026-08-22 para la certificación laboral/de prestación de
      // servicios en PDF (ver informeCertificacion.js) — "Cargo" es el
      // título real del puesto (Gerente, Abogado de Procesos, Abogada
      // Junior, etc.), DISTINTO del "Rol" de arriba (que es solo el nivel de
      // permiso del sistema, no un cargo real).
      {key:"Cargo", label:"Cargo", hint:["cargo"]},
      {key:"FechaIngreso", label:"Fecha de ingreso", hint:["fecha de ingreso","fecha ingreso"]},
      {key:"FechaRetiro", label:"Fecha de retiro", hint:["fecha de retiro","fecha retiro"]},
      // 2026-10-28: fecha de nacimiento para la cuenta regresiva de cumpleaños (Colaboradores MD). Sin mapeo fijo: se adivina al conectar por el nombre
      // de la columna de SharePoint y se confirma en Configuración.
      {key:"FechaNacimiento", label:"Fecha de nacimiento", hint:["fecha de nacimiento","fecha nacimiento","nacimiento","cumpleanos","cumpleaños"]},
    ],
    mapping: {
      Nombre: "Nombre",
      TipoIdentificacion: "Tipo_x0020_Identificacion",
      Identificacion: "Identificacion",
      Telefono: "Telefono",
      Direccion: "Direccion",
      Correo: "Correo",
      Activo: "Activo",
      Rol: "Rol",
      TipoColaborador: "TipodeColaborador",
      ModulosPermitidos: "Modulospermitidos",
      SoloLectura: "Sololectura",
      Cargo: "Cargo",
      FechaIngreso: "Fechadeingreso",
      FechaRetiro: "FechaTerminaci_x00f3_n",
    },
  },
  {
    key: "formasPago",
    listName: "Formas de pago",
    label: "Formas de pago",
    // Igual que Facturación/Órdenes de compra, se asocia al proceso por
    // Contrato (columna real "Numero de Contrato"). 6 pagos fijos por
    // registro, cada uno con su Etapa procesal cumplida, valor y factura
    // asociada — no es una tabla aparte, son 6 juegos de columnas fijos.
    semanticFields: [
      {key:"Contrato", label:"Contrato", hint:["numero de contrato","numero contrato"], required:true},
      ...Array.from({length:6}, (_,i) => i+1).flatMap(n => [
        {key:`Pago${n}`, label:`Pago ${n} (etapa)`, hint:[`pago${n}`,`pago ${n}`]},
        {key:`ValorPago${n}`, label:`Valor pago ${n}`, hint:[`valor pago${n}`,`valor pago ${n}`]},
        {key:`FacturaPago${n}`, label:`Factura pago ${n}`, hint:[`factura pago${n}`,`factura pago ${n}`]},
        {key:`EtapaProcesalCumplida${n}`, label:`Pago ${n} cumplido`, hint:[n===1 ? "etapa procesal cumplida" : `etapa procesal cumplida ${n}`]},
      ]),
      {key:"Honorarios", label:"Honorarios", hint:["honorarios"]},
    ],
    mapping: {
      Contrato: "Numero_x0020_de_x0020_Contrato",
      Pago1: "Pago1", ValorPago1: "Valor_x0020_pago1", FacturaPago1: "factura_x0020_pago1", EtapaProcesalCumplida1: "EtapaProcesalCumplida",
      Pago2: "Pago2", ValorPago2: "Valor_x0020_pago2", FacturaPago2: "factura_x0020_pago2", EtapaProcesalCumplida2: "EtapaProcesalCumplida2",
      Pago3: "Pago3", ValorPago3: "Valor_x0020_pago3", FacturaPago3: "factura_x0020_pago3", EtapaProcesalCumplida3: "EtapaProcesalCumplida3",
      Pago4: "Pago4", ValorPago4: "Valor_x0020_pago4", FacturaPago4: "factura_x0020_pago4", EtapaProcesalCumplida4: "EtapaProcesalCumplida4",
      Pago5: "Pago5", ValorPago5: "Valor_x0020_pago5", FacturaPago5: "factura_x0020_pago5", EtapaProcesalCumplida5: "EtapaProcesalCumplida5",
      Pago6: "Pago6", ValorPago6: "Valor_x0020_pago6", FacturaPago6: "factura_x0020_pago6", EtapaProcesalCumplida6: "EtapaProcesalCumplida6",
      Honorarios: "Honorarios",
    },
  },
  {
    key: "desistimientos",
    listName: "Desistimientos tabla",
    label: "Desistimientos",
    // A diferencia de Facturación/Órdenes de compra/Formas de pago (que se
    // asocian por Contrato, un texto), esta se asocia por el campo "Proceso",
    // que guarda el ID real del elemento en la lista Procesos Judiciales —
    // relación por ID, no por texto. No existe columna real "Numero corto"
    // en esta lista (confirmado por el usuario) — en el formulario sigue
    // usándose como campo de búsqueda en pantalla para encontrar el proceso
    // por su Radicado, solo que ya no aparece en Configuración porque no hay
    // ninguna columna real que mapearle.
    semanticFields: [
      {key:"Proceso", label:"Proceso (ID)", hint:["proceso"], required:true},
      {key:"DesistimientoValor", label:"Desistimiento Valor", hint:["desistimiento valor"]},
      {key:"FechaRadicacion", label:"Fecha Radicación", hint:["fecha radicacion","fecha radicación"]},
      {key:"Aprobacion", label:"Aprobación", hint:["aprobacion","aprobación"]},
      {key:"FechaAprobacion", label:"Fecha de Aprobación", hint:["fecha de aprobacion","fecha de aprobación"]},
      {key:"Observaciones", label:"Observaciones", hint:["observaciones"]},
    ],
    mapping: {
      Proceso: "Proceso",
      DesistimientoValor: "Desistimiento_x0020_Valor",
      FechaRadicacion: "Fecha_x0020_Radicacion",
      Aprobacion: "Aprobacion",
      FechaAprobacion: "Fecha_x0020_de_x0020_Aprobacion",
      Observaciones: "Observaciones",
    },
  },
  {
    key: "tiposAccion",
    listName: "tipos de Accion",
    label: "Tipos de Acción",
    // Lista de referencia (no tiene módulo ni panel propio): guía qué
    // combinaciones de Tipo de Acción / Tipo de Proceso / Despacho son
    // válidas en Procesos Judiciales. La columna "Nombre Id Tipo Proceso"
    // guarda el Tipo de Acción (Administrativo/Civil/Laboral); a partir de
    // ahí, "Tipo de Proceso" y "Despacho" quedan filtrados a los valores que
    // de verdad aparecen juntos en esta lista — son selects dependientes en
    // el panel de Proceso judicial (ver tiposProcesoParaAccion/
    // despachosParaAccion en graph.js). "Descripcion"/"TipoAlerta"/"Dias" son
    // para más adelante (Términos/Impulso Procesal, "por configurar").
    semanticFields: [
      {key:"NombreIdTipoProceso", label:"Nombre (Tipo de Acción)", hint:["nombre id tipo proceso","nombre"], required:true},
      {key:"Descripcion", label:"Descripción", hint:["descripcion","descripción"]},
      {key:"TipoAlerta", label:"Tipo de Alerta", hint:["tipo alerta","tipo de alerta"]},
      {key:"Dias", label:"Días", hint:["dias","días"]},
      {key:"Despacho", label:"Despacho", hint:["despacho"]},
      {key:"TipoProceso", label:"Tipo de Proceso", hint:["tipo de proceso","tipo proceso"]},
      {key:"Link", label:"Link", hint:["link"]},
    ],
    mapping: {
      NombreIdTipoProceso: "Nombre_x0020_Id_x0020_Tipo_x0020",
      Descripcion: "descripcion",
      TipoAlerta: "Tipo_x0020_Alerta",
      Dias: "Dias",
      Despacho: "Despacho",
      TipoProceso: "tipo_x0020_Proceso",
      Link: "Link",
    },
  },
  // ------------------------------------------------------------------
  // Módulo "Tutelas" (agregado 2026-08-16) — mapeo confirmado y horneado en
  // el código desde 2026-08-25 (antes solo vivía en Configuración/localStorage).
  // ------------------------------------------------------------------
  {
    key: "tutelas",
    listName: "Tutelas",
    label: "Tutelas",
    // Esta lista vive en OTRO sitio de SharePoint ("Tutelas MD Abogados"),
    // no en el sitio principal (NuevosProcesosMD) — sitePathKey dice en qué
    // campo de INITIAL_CONFIG (config.js) está esa URL. Ver useLexaraApp.js
    // (siteIdForList) y [[project_tutelas_modulo]].
    sitePathKey: "SP_SITE_PATH_TUTELAS",
    semanticFields: [
      {key:"NoTutela", label:"No. Tutela", hint:["no tutela","numero tutela","número tutela"], required:true},
      {key:"Cliente", label:"Cliente", hint:["cliente"], required:true},
      {key:"Entidad", label:"Entidad", hint:["entidad"]},
      {key:"TipoVinculacionEntidad", label:"Tipo Vinculación Entidad", hint:["tipo vinculacion entidad","tipo vinculación entidad"]},
      {key:"MedidaCautelar", label:"Medida Cautelar", hint:["medida cautelar"]},
      {key:"Departamento", label:"Departamento", hint:["departamento"]},
      {key:"Ciudad", label:"Ciudad", hint:["ciudad"]},
      {key:"Proceso", label:"Proceso", hint:["proceso"]},
      {key:"FechaNotificacion", label:"Fecha Notificación", hint:["fecha notificacion","fecha notificación"]},
      {key:"FechaVencimiento", label:"Fecha Vencimiento", hint:["fecha vencimiento"]},
      {key:"Prestacion", label:"Prestación", hint:["prestacion","prestación"]},
      {key:"TipoRespuesta", label:"Tipo Respuesta", hint:["tipo respuesta"]},
      {key:"AbogadoRespuesta", label:"Abogado Respuesta", hint:["abogado respuesta"]},
      {key:"Tema", label:"Tema", hint:["tema"]},
      {key:"AgenciaOficiosa", label:"Agencia oficiosa", hint:["agencia oficiosa"]},
      {key:"Usuario", label:"Usuario", hint:["usuario"]},
      {key:"NoIdentificacion", label:"No. Identificación", hint:["no identificacion","no identificación","numero identificacion"]},
      {key:"Juzgado", label:"Juzgado", hint:["juzgado"]},
      {key:"Correo", label:"Correo", hint:["correo"]},
      // Campo de texto grande al final del formulario Access original —
      // muy probablemente texto enriquecido real en SharePoint, igual que
      // Historico/Observaciones en Procesos Judiciales.
      {key:"Solicita", label:"Solicita", hint:["solicita"]},
      // "Entrenar IA" (2026-09-23, pedido explícito del usuario) — columna
      // NUEVA de texto enriquecido con "Anexar cambios al texto existente"
      // activado en SharePoint: cada corrección que el abogado escriba
      // queda anexada con fecha/autor automáticos (no hay que armar ese
      // historial a mano, SharePoint ya lo hace). Sin mapeo horneado
      // todavía — se agregó DESPUÉS del mapeo confirmado 2026-08-25, así
      // que hay que confirmarla una vez en Configuración (o dejar que
      // guessListMapping la adivine sola por el hint).
      {key:"CorreccionIA", label:"Corrección IA", hint:["correccion ia","corrección ia"]},
      // Contestación enviada (2026-11-03): «Contestada» es Opción SI/NO y «Fecha contestación» fecha y hora; las llena el portal al reconocer el correo enviado desde Tutelas@ (ver contestacionesEnviadas.js).
      {key:"Contestada", label:"Contestada", hint:["contestada"]},
      {key:"FechaContestacion", label:"Fecha contestación", hint:["fecha contestacion","fecha contestación"]},
    ],
    // Mapeo real completo, confirmado por el usuario desde Configuración y
    // exportado el 2026-08-25 ("mira el mapeo si quedó bien") — se deja
    // horneado acá, mismo criterio que Procesos Judiciales arriba, para que
    // no haga falta rehacer Configuración en ninguno de los 2 sitios en vivo
    // (GitHub Pages + cPanel — cada uno tiene su propio localStorage, ver
    // [[project_deploy_workflow]] y [[project_mapping_persistence_and_link_fields]]).
    mapping: {
      NoTutela: "No_x0020_Tutela",
      Cliente: "Cliente",
      Entidad: "Entidad",
      TipoVinculacionEntidad: "Tipo_x0020_Vinculacion_x0020_Ent",
      MedidaCautelar: "Medida_x0020_Cautelar",
      Departamento: "Departamento",
      Ciudad: "Ciudad",
      Proceso: "Proceso",
      FechaNotificacion: "fecha_x0020_Notificacion",
      FechaVencimiento: "Vencimiento",
      Prestacion: "Prestacion",
      TipoRespuesta: "Tipo_x0020_Respuesta",
      AbogadoRespuesta: "Abogado_x0020_Tutela",
      Tema: "Tema",
      AgenciaOficiosa: "Agencia_x0020_oficiosa",
      Usuario: "Usuario",
      NoIdentificacion: "No_x0020_Identificacion",
      Juzgado: "juzgado",
      Correo: "Correo_x0020_Juzgados",
      Solicita: "Solicita",
      // "Entrenar IA" — columna confirmada en Configuración (export
      // 2026-10-06). Horneada acá para que "Enséñame" no dependa de que cada
      // navegador/sitio (GitHub Pages y cPanel) la haya mapeado o adivinado.
      CorreccionIA: "CorreccionIA",
    },
  },
  // Lista de referencia para el select "Tema" de Tutelas — sin panel propio
  // por ahora, el botón "Editar Tema" del panel de Tutela edita/crea
  // registros acá mismo (ver TutelaDrawer.jsx). Campos confirmados por el
  // usuario 2026-08-17 viendo las columnas reales de la lista: además del
  // nombre del Tema, cada fila trae su Prestación y Cliente asociados
  // (Prestación Tema / Cliente Tema) — todavía no se usan en el mini-editor
  // de TutelaDrawer.jsx (que solo edita el nombre), quedan mapeables desde
  // Configuración para cuando se necesiten.
  {
    key: "temas",
    listName: "Tema",
    label: "Tema",
    sitePathKey: "SP_SITE_PATH_TUTELAS",
    semanticFields: [
      {key:"Nombre", label:"Tema", hint:["tema","nombre"], required:true},
      {key:"PrestacionTema", label:"Prestación Tema", hint:["prestacion tema","prestación tema"]},
      {key:"ClienteTema", label:"Cliente Tema", hint:["cliente tema"]},
    ],
    mapping: {
      Nombre: "Tema",
      PrestacionTema: "PrestacionTema",
      ClienteTema: "ClienteTema",
    },
  },
  // Lista de referencia para "Valores Entidad" — igual que "Tema", el botón
  // "Editar Valor Entidad" del panel de Tutela edita/crea registros acá.
  // Campos confirmados por el usuario 2026-08-17: los links de carpeta que
  // al principio se habían puesto por error dentro de Tutelas en realidad
  // son de acá (son datos fijos por Entidad, no por Tutela individual).
  {
    key: "valoresEntidad",
    listName: "Valores Entidad",
    label: "Valores Entidad",
    sitePathKey: "SP_SITE_PATH_TUTELAS",
    semanticFields: [
      {key:"Entidad", label:"Entidad", hint:["entidad"], required:true},
      // "Cliente" — agregado 2026-08-29: la lista real tiene una columna
      // "Clientess" (así, con doble "s", confirmado por el usuario con una
      // captura real) — el cruce correcto para Valor Entidad/Valor Abogado
      // de una Tutela es por Entidad + Cliente + Tipo (Tipo == Tipo
      // Respuesta de la tutela), no solo por Entidad — ver
      // buscarValorEntidad en graph.js.
      {key:"Cliente", label:"Cliente", hint:["clientess","cliente"]},
      {key:"Tipo", label:"Tipo", hint:["tipo"]},
      {key:"ValorEntidad", label:"Valor Entidad", hint:["valor entidad"]},
      {key:"ValorAbogado", label:"Valor Abogado", hint:["valor abogado"]},
      {key:"LinkCarpetas", label:"Link Carpetas", hint:["link carpetas"]},
      {key:"LinkFormatos", label:"Link Formatos", hint:["link formatos"]},
    ],
    mapping: {
      Entidad: "Entidad",
      Cliente: "Clientess",
      Tipo: "Tipo",
      ValorEntidad: "Valor_x0020_Entidad",
      ValorAbogado: "Valor_x0020_Abogado",
      LinkCarpetas: "Link_x0020_carpetas",
      LinkFormatos: "Link_x0020_formatos",
    },
  },
  // Módulo "Horas Extras" (Administración) — agregado 2026-08-31, pedido
  // explícito del usuario, con la normatividad colombiana de recargos (ver
  // [[project_horas_extras]]). La lista vive en el sitio RAÍZ del tenant
  // ("Administracion Lexara" en la UI, mismo sitio del Excel de Vacaciones,
  // NO el sitio principal "NuevosProcesosMD") — useRootSite en vez de
  // sitePathKey (ver siteIdForList en useLexaraApp.js). Colaborador se dejó
  // como texto simple (no Búsqueda/Lookup real) a propósito — la lista de
  // origen (Equipo MD) vive en otro sitio, y una Búsqueda de SharePoint no
  // puede apuntar a un sitio distinto; el desplegable de nombres reales lo arma
  // la app en el formulario, no una relación nativa de SharePoint. "Aprobado"
  // es un Sí/No real (se detecta solo como booleano, igual que Medida
  // Cautelar en Tutelas — ver separarCamposYLookups en graph.js).
  {
    key: "horasExtras",
    listName: "Horas Extras",
    label: "Horas Extras",
    useRootSite: true,
    semanticFields: [
      {key:"Colaborador", label:"Colaborador", hint:["colaborador"], required:true},
      {key:"Fecha", label:"Fecha", hint:["fecha"], required:true},
      {key:"HoraInicio", label:"Hora Inicio", hint:["hora inicio","horainicio"], required:true},
      {key:"HoraFin", label:"Hora Fin", hint:["hora fin","horafin"], required:true},
      {key:"HorasDiurnas", label:"Horas Diurnas", hint:["horas diurnas","horasdiurnas"]},
      {key:"HorasNocturnas", label:"Horas Nocturnas", hint:["horas nocturnas","horasnocturnas"]},
      {key:"HorasDiurnasFestivas", label:"Horas Diurnas Festivas", hint:["horas diurnas festivas","horasdiurnasfestivas"]},
      {key:"HorasNocturnasFestivas", label:"Horas Nocturnas Festivas", hint:["horas nocturnas festivas","horasnocturnasfestivas"]},
      {key:"Aprobado", label:"Aprobado", hint:["aprobado"]},
      {key:"Observaciones", label:"Observaciones", hint:["observaciones"]},
    ],
    // Nombres reales = igual al nombre semántico (ninguna columna tiene
    // espacios, así que SharePoint no les agregó ningún "_x0020_").
    mapping: {
      Colaborador: "Colaborador",
      Fecha: "Fecha",
      HoraInicio: "HoraInicio",
      HoraFin: "HoraFin",
      HorasDiurnas: "HorasDiurnas",
      HorasNocturnas: "HorasNocturnas",
      HorasDiurnasFestivas: "HorasDiurnasFestivas",
      HorasNocturnasFestivas: "HorasNocturnasFestivas",
      Aprobado: "Aprobado",
      Observaciones: "Observaciones",
    },
  },
  // Módulo "Vacaciones" (Administración) — reemplaza por completo el Excel
  // real que se usaba antes ("Vacaciones.xlsx", ver la saga de 404 en
  // [[project_administracion_modulo]]) — pedido explícito del usuario
  // 2026-08-31: "no vamos a dejar el excel, vamos a crear lista en
  // SharePoint". A diferencia del Excel (una fila por persona + 36 pares fijos
  // de columnas Días/Nota — un tope arbitrario y nada relacional), esta lista
  // tiene UNA FILA POR PERÍODO tomado — sin límite de cuántos puede tener
  // cada quien. Los totales (Días laborados/generados/pendientes/tomados)
  // YA NO son fórmulas de ningún archivo — la app los calcula en vivo a
  // partir de "Fecha de Ingreso" (ya existe en Equipo MD) + la suma de "Dias"
  // de esta lista (ver lib/vacaciones.js). Vive en el sitio principal
  // NuevosProcesosMD (igual que Equipo MD) — sin sitePathKey ni useRootSite.
  {
    key: "vacacionesPeriodos",
    listName: "Vacaciones",
    label: "Vacaciones",
    semanticFields: [
      {key:"Colaborador", label:"Colaborador", hint:["colaborador"], required:true},
      {key:"FechaInicio", label:"Fecha Inicio", hint:["fecha inicio","fechainicio"], required:true},
      {key:"FechaFin", label:"Fecha Fin", hint:["fecha fin","fechafin"], required:true},
      {key:"Dias", label:"Días", hint:["dias","días"], required:true},
      {key:"Observaciones", label:"Observaciones", hint:["observaciones"]},
      // Aprobación de la solicitud (2026-10-29): el colaborador la pide desde Informes y Administración la aprueba, igual que «Aprobado» en Horas Extras. Sin mapeo
      // fijo: el nombre interno real de «Aprobación» (con tilde) lo detecta guessListMapping por su nombre visible.
      {key:"Aprobacion", label:"Aprobación", hint:["aprobacion","aprobación"]},
    ],
    // Nombres reales = igual al nombre semántico (ninguna columna tiene
    // espacios, así que SharePoint no les agregó ningún "_x0020_").
    mapping: {
      Colaborador: "Colaborador",
      FechaInicio: "FechaInicio",
      FechaFin: "FechaFin",
      Dias: "Dias",
      Observaciones: "Observaciones",
    },
  },
  // Módulo "Gastos" (Administración) — agregado 2026-09-01, reemplaza el
  // Excel mensual real ("PAGOS DE {MES} {AÑO}.xlsx", una carpeta por mes en
  // OneDrive con ese Excel + los PDF de soporte sueltos) por 4 listas reales
  // de SharePoint. Viven en el sitio PRINCIPAL "NuevosProcesosMD" (igual que
  // Vacaciones — SIN useRootSite/sitePathKey), confirmado por el usuario
  // 2026-09-01 — NO en el sitio raíz "Administracion Lexara" donde vive
  // Horas Extras (primer intento, corregido tras ver el error real "no se
  // encontró la lista" en Configuración). El Excel tenía 4 hojas; acá cada
  // una es su propia lista:
  //   - "Proveedores Gastos MD" — el directorio maestro (persiste entre
  //     meses, se le van agregando nuevos proveedores/trabajadores).
  //   - "Cuentas de Cobro MD" / "Pagos por Realizar MD" / "Gastos MD" — se
  //     reinician cada mes (según el usuario), un registro por fila.
  // Identificación/Entidad/Cuenta/Tipo Cuenta de cada Cuenta de
  // cobro/Pago/Gasto NO se guardan repetidos en cada lista — la app los
  // busca en vivo en Proveedores Gastos MD por el nombre de "Pagado a"
  // (mismo criterio que ya usa el Excel con VLOOKUP) — ver lib/gastos.js.
  // Los "Tipo"/"Entidad"/"Tipo Cuenta" NO son columnas Choice estrictas de
  // SharePoint a propósito (pedido explícito del usuario, después del bug
  // real de la tilde en "Etapa Contrato" de Facturas) — son listas fijas acá
  // mismo en el código (TIPO_DOCUMENTO_OPTIONS/ENTIDAD_BANCARIA_OPTIONS/
  // TIPO_CUENTA_OPTIONS en lib/gastos.js), la columna de SharePoint es texto
  // simple. `mapping` queda vacío hasta que el usuario confirme cada una en
  // Configuración (columnas con espacios en el nombre — SharePoint les
  // agrega "_x0020_" al nombre interno real, no se puede adivinar a mano).
  {
    key: "proveedoresGastos",
    listName: "Proveedores Gastos MD",
    label: "Proveedores Gastos MD",
    semanticFields: [
      {key:"PagadoA", label:"Pagado a", hint:["pagado a","pagadoa"], required:true},
      {key:"Identificacion", label:"Identificación", hint:["identificacion","identificación"]},
      {key:"Entidad", label:"Entidad", hint:["entidad"]},
      {key:"Cuenta", label:"Cuenta", hint:["cuenta"]},
      {key:"TipoCuenta", label:"Tipo Cuenta", hint:["tipo cuenta","tipocuenta"]},
      {key:"Observacion", label:"Observación", hint:["observacion","observación"]},
    ],
    // Mapeo real confirmado por el usuario 2026-09-02 (ver
    // lexara-mapeo-sharepoint.json) — se deja de default para que un
    // navegador nuevo (sin este mapeo ya guardado en su localStorage) no
    // tenga que volver a adivinarlo en Configuración.
    mapping: { PagadoA:"Pagadoa", Identificacion:"identificaci_x00f3_n", Entidad:"Entidad", Cuenta:"Cuenta", TipoCuenta:"TipoCuenta", Observacion:"Observacion" },
  },
  {
    key: "cuentasCobroGastos",
    listName: "Cuentas de Cobro MD",
    label: "Cuentas de Cobro MD",
    semanticFields: [
      {key:"PagadoA", label:"Pagado a", hint:["pagado a","pagadoa"], required:true},
      {key:"Fecha", label:"Fecha", hint:["fecha"], required:true},
      {key:"ValorAPagar", label:"Valor a pagar", hint:["valor a pagar","valorapagar"], required:true},
      {key:"Observacion", label:"Observación", hint:["observacion","observación"]},
    ],
    mapping: { PagadoA:"Pagadoa", Fecha:"Fecha", ValorAPagar:"Valorapagar", Observacion:"Observaci_x00f3_n" },
  },
  {
    key: "pagosPorRealizar",
    listName: "Pagos por Realizar MD",
    label: "Pagos por Realizar MD",
    semanticFields: [
      {key:"Numero", label:"Numero", hint:["numero","número"]},
      {key:"PagadoA", label:"Pagado a", hint:["pagado a","pagadoa"], required:true},
      {key:"Fecha", label:"Fecha", hint:["fecha"], required:true},
      {key:"ValorAPagar", label:"Valor a pagar", hint:["valor a pagar","valorapagar"], required:true},
      {key:"TipoDocumento", label:"Tipo Documento", hint:["tipo documento","tipodocumento"]},
      {key:"Observacion", label:"Observación", hint:["observacion","observación"]},
    ],
    mapping: { Numero:"Numero", PagadoA:"Pagadoa", Fecha:"Fecha", ValorAPagar:"Valorapagar", TipoDocumento:"TipoCuenta", Observacion:"Observacion" },
  },
  {
    key: "gastos",
    listName: "Gastos MD",
    label: "Gastos MD",
    semanticFields: [
      {key:"Numero", label:"Numero", hint:["numero","número"]},
      {key:"PagadoA", label:"Pagado a", hint:["pagado a","pagadoa"], required:true},
      {key:"Fecha", label:"Fecha", hint:["fecha"], required:true},
      {key:"ValorAPagar", label:"Valor a pagar", hint:["valor a pagar","valorapagar"], required:true},
      {key:"TipoDocumento", label:"Tipo Documento", hint:["tipo documento","tipodocumento"]},
      // Bug real corregido 2026-09-02: a esta lista (a diferencia de las
      // otras 3 de Gastos) le faltaba declarar "Observacion" como campo
      // semántico desde que se creó el módulo — sin esto, `list.mapping`
      // nunca tenía esa clave, así que se descartaba en silencio al guardar
      // (separarCamposYLookups, graph.js: `if(!list.mapping[key]) return;`)
      // y tampoco se leía al cargar la lista. Lo que se veía guardado
      // después de escribirlo era solo el estado optimista en memoria — al
      // recargar la página, siempre volvía a quedar vacío. Reportado por el
      // usuario 2026-09-02 ("la Observación no la está llenando").
      {key:"Observacion", label:"Observación", hint:["observacion","observación"]},
      // Columnas de texto plano (no Hipervínculo — ver graph.js,
      // separarCamposYLookups, nota 2026-09-01/02: Graph nunca permite
      // escribir un campo de Hipervínculo). El nombre interno real quedó con
      // un "2" al final porque SharePoint no reutiliza el nombre interno de
      // la columna vieja eliminada aunque el nombre visible sea igual.
      {key:"SoporteFactura", label:"Soporte Factura", hint:["soporte factura","soportefactura"]},
      {key:"SoportePago", label:"Soporte Pago", hint:["soporte pago","soportepago"]},
    ],
    // Observacion queda SIN mapeo fijo a propósito — a diferencia de los
    // demás campos de esta lista (ya confirmados con el usuario), el nombre
    // interno real de esa columna todavía no se sabe. guessListMapping()
    // (graph.js) lo adivina solo al conectar comparando el hint de arriba
    // contra las columnas reales — si por lo que sea no acierta, se
    // confirma a mano una sola vez en Configuración, igual que las otras 3
    // listas de Gastos la primera vez.
    mapping: { Numero:"Numero", PagadoA:"Pagadoa", Fecha:"Fecha", ValorAPagar:"Valorapagar", TipoDocumento:"TipoDocumento", SoporteFactura:"SoporteFactura2", SoportePago:"SoportePago2", Observacion:"Observacion" },
  },
  // Herramienta "Liquidación Intereses" (Informes > Herramientas) — agregada
  // 2026-09-09, pedido explícito del usuario: reemplaza el cálculo manual en
  // Excel ("INTERESES UNO A UNO.xlsm" / "Liquidador Intereses e IPC.xlsx").
  // Estas 2 listas son las tablas de referencia (sin panel propio, mismo
  // criterio que Tipos de Acción/Valores Entidad) que la app cruza en vivo
  // para calcular interés moratorio e indexación por IPC — ver
  // lib/liquidacionIntereses.js. Se cargan completas al iniciar sesión
  // (no son muchas filas) y se mantienen así: cuando DANE/Superfinanciera
  // publiquen el dato nuevo del mes/período, se agrega una fila más acá
  // (mismo hábito que ya tenía el usuario con su Excel).
  {
    key: "tasasInteres",
    listName: "TasasInteres",
    label: "Tasas de interés (Liquidación Intereses)",
    semanticFields: [
      {key:"FechaDesde", label:"Fecha Desde", hint:["fechadesde","fecha desde"], required:true},
      {key:"FechaHasta", label:"Fecha Hasta", hint:["fechahasta","fecha hasta"], required:true},
      {key:"TasaAnual", label:"Tasa Anual", hint:["tasaanual","tasa anual"], required:true},
    ],
    mapping: { FechaDesde:"FechaDesde", FechaHasta:"FechaHasta", TasaAnual:"TasaAnual" },
  },
  {
    key: "ipc",
    listName: "IPC",
    label: "IPC mensual (Liquidación Intereses)",
    semanticFields: [
      {key:"Anio", label:"Año", hint:["anio","año"], required:true},
      {key:"Mes", label:"Mes", hint:["mes"], required:true},
      {key:"Indice", label:"Índice", hint:["indice","índice"], required:true},
    ],
    mapping: { Anio:"Anio", Mes:"Mes", Indice:"Indice" },
  },
  // Foto semanal de seguidores de las redes sociales (2026-12-01): una fila por fecha con el conteo de cada red. La lista «Seguidores Redes» se creó en el sitio principal con estos nombres exactos
  // de columna; «Title» lleva la fecha como texto (la columna es obligatoria por defecto en SharePoint). Ver RedesSeguidoresFoto.jsx.
  {
    key: "seguidoresRedes",
    listName: "Seguidores Redes",
    label: "Seguidores de redes (foto semanal)",
    semanticFields: [
      {key:"Titulo", label:"Título", hint:["title","titulo","título"]},
      {key:"Fecha", label:"Fecha", hint:["fecha"], required:true},
      {key:"Facebook", label:"Facebook", hint:["facebook"]},
      {key:"Instagram", label:"Instagram", hint:["instagram"]},
      {key:"TikTok", label:"TikTok", hint:["tiktok"]},
      {key:"YouTube", label:"YouTube", hint:["youtube"]},
      {key:"LinkedIn", label:"LinkedIn", hint:["linkedin"]},
      {key:"Spotify", label:"Spotify", hint:["spotify"]},
      {key:"Nota", label:"Nota", hint:["nota"]},
      {key:"RegistradoPor", label:"Registrado por", hint:["registradopor","registrado por"]},
    ],
    mapping: { Titulo:"Title", Fecha:"Fecha", Facebook:"Facebook", Instagram:"Instagram", TikTok:"TikTok", YouTube:"YouTube", LinkedIn:"LinkedIn", Spotify:"Spotify", Nota:"Nota", RegistradoPor:"RegistradoPor" },
  },
  // Módulo "Audiencias Términos" (Informes > Procesos Judiciales) — agregado
  // 2026-09-12 a pedido explícito del usuario, con base en 2 listas reales
  // de SharePoint ("Audiencia" y "Terminos") que reemplazan el seguimiento
  // manual que antes se llevaba en un formulario de Access. Igual que
  // Desistimientos, ambas se asocian a Procesos Judiciales por ID (no por
  // texto) — el campo real en las 2 listas se llama "Procesos MD". El
  // mapeo queda vacío a propósito (igual que otras listas nuevas): se
  // adivina solo al conectar comparando los hints de abajo contra las
  // columnas reales, y se confirma a mano en Configuración si hiciera falta.
  {
    key: "audiencias",
    listName: "Audiencia",
    label: "Audiencias",
    semanticFields: [
      {key:"Proceso", label:"Proceso (ID)", hint:["procesos md","proceso"], required:true},
      {key:"Descripcion", label:"Tipo de audiencia", hint:["descripcion","tipo de audiencia","audiencia"]},
      {key:"FechaAudiencia", label:"Fecha de la audiencia", hint:["fecha audiencia","fecha de audiencia","fecha"], required:true},
      {key:"HoraAudiencia", label:"Hora de la audiencia", hint:["hora audiencia","hora de audiencia","hora"]},
      {key:"Abogado", label:"Abogado responsable", hint:["abogado audiencia","abogado","responsable"]},
      {key:"Link", label:"Link", hint:["link"]},
      // 2026-10-27: la lista real "Audiencia" ya tiene la columna «Observación» (antes no existía, por eso se había quitado). Sin mapeo fijo a
      // propósito: se adivina sola al conectar por el nombre y se puede confirmar en Configuración → mapeo de columnas.
      {key:"Observacion", label:"Observación", hint:["observacion","observación","observaciones"]},
    ],
    // Mapeo real confirmado por el usuario 2026-09-15 (exportado desde
    // Configuración) — se deja fijo para no depender de que se vuelva a
    // adivinar en cada conexión nueva.
    mapping: {
      Proceso: "Procesos_x0020_MD",
      Descripcion: "Tipo_x0020_Audiencia",
      FechaAudiencia: "Fecha_x0020_Audiencia",
      HoraAudiencia: "Hora_x0020_Audiencia",
      Abogado: "Abogado_x0020_Audiencia",
      Link: "Link_x0020_Audiencias",
    },
  },
  {
    key: "terminos",
    listName: "Terminos",
    label: "Términos",
    // VencimientoTermino se guarda en SharePoint por trazabilidad/compatibilidad
    // con el sistema anterior, pero la app NUNCA confía en ese valor guardado
    // para pintar el contador — siempre lo recalcula en vivo con
    // sumarDiasHabilesJudiciales(FechaNotificacion, DiasHabiles) desde
    // src/lib/audienciasTerminos.js, para que el contador de días hábiles
    // restantes siempre sea respecto a la fecha de hoy real.
    // "Abogado"/"Link"/"Observaciones" quitados 2026-09-15: confirmado por el
    // usuario contra la lista real (Configuración) que esas 3 columnas no
    // existen en "Terminos" — "Abogado" se había adivinado mal contra
    // "Aplicación modificada por" (AppEditor, una columna de sistema de
    // SharePoint, no un campo real de la lista), un mapeo peligroso de dejar
    // (escribirle ahí ensuciaría el registro de auditoría de SharePoint).
    semanticFields: [
      {key:"Proceso", label:"Proceso (ID)", hint:["procesos md","proceso"], required:true},
      {key:"Descripcion", label:"Tipo de término", hint:["descripcion","tipo de termino","tipo de término"]},
      {key:"FechaNotificacion", label:"Fecha de notificación", hint:["fecha notificacion","fecha de notificacion","fecha de notificación","fecha"], required:true},
      {key:"DiasHabiles", label:"Días hábiles", hint:["dias habiles","días hábiles","dias"]},
      {key:"VencimientoTermino", label:"Vencimiento", hint:["vencimiento termino","vencimiento del termino","fecha de vencimiento","vencimiento"]},
      // 2026-10-27: la lista real "Terminos" ya tiene la columna «Observacion» (antes no existía). Sin mapeo fijo: se adivina al conectar y se confirma en Configuración.
      {key:"Observacion", label:"Observación", hint:["observacion","observación","observaciones"]},
    ],
    // Mapeo real confirmado por el usuario 2026-09-15 (exportado desde
    // Configuración) — a propósito SIN "Abogado" (esa columna no existe de
    // verdad en "Terminos", ver nota arriba).
    mapping: {
      Proceso: "Procesos_x0020_MD",
      Descripcion: "Tipo_x0020_de_x0020_Terminos",
      FechaNotificacion: "Fecha_x0020_Notificacion",
      DiasHabiles: "Dias_x0020_Habiles",
      VencimientoTermino: "Vencimiento_x0020_Termino1",
    },
  },
  // Módulo "Pendientes" (2026-09-17, pedido explícito del usuario: "ayúdame
  // a mirar si puedo hacer con mismo TO DO visualizar las tareas y
  // asignarlas") — lista real "Pendientes" ya existente en SharePoint,
  // reusada como el TO DO del equipo (Microsoft To Do es personal, no se
  // puede asignar a otra persona; Planner necesitaría un Microsoft 365 Group
  // aparte). Mapeo real confirmado por el usuario (exportado desde
  // Configuración) — se deja fijo para no depender de que se vuelva a
  // adivinar en cada conexión nueva, mismo criterio que Audiencias/Términos.
  {
    key: "pendientes",
    listName: "Pendientes",
    label: "Pendientes",
    semanticFields: [
      {key:"Pendiente", label:"Pendiente", hint:["pendiente"], required:true},
      {key:"PendienteDe", label:"Pendiente de", hint:["pendiente de"]},
      {key:"PendientePara", label:"Pendiente para", hint:["pendiente para"]},
      {key:"FechaPendiente", label:"Fecha pendiente", hint:["fecha pendiente"]},
      {key:"Observacion", label:"Observación", hint:["observacion","observación"]},
      {key:"Estado", label:"Estado", hint:["estado"]},
      {key:"ProcesoMD", label:"Proceso (ID)", hint:["procesos md","proceso"]},
    ],
    mapping: {
      ProcesoMD: "Procesos_x0020_MD",
      Pendiente: "Pendiente",
      PendienteDe: "Pendiente_x0020_De",
      PendientePara: "Pendiente_x0020_Para",
      FechaPendiente: "Fecha_x0020_Pendiente",
      Observacion: "Observacion",
      Estado: "Estado",
    },
  },
];

export const DEMO_PROCESOS = [
  {id:1, Radicado:"11001-31-03-045-2023-00218-00", Cliente:"Grupo Andino S.A.S.", Entidad:"Aseguradora Cordillera", Apoderado:"María Fernanda Ruiz", Despacho:"Juzgado 45 Civil del Circuito de Bogotá", Instancia:"Primera instancia", Estado:"En trámite", EstadoVT:"VIGENTE", EtapaProcesal:"Período probatorio", TipoProceso:"Ejecutivo", NumeroContrato:"CT-2023-118", FechaAdmision:"2023-05-12", FechaContestacion:"2023-06-30", CalificacionContingencia:"PROBABLE", Observaciones:"Pendiente dictamen pericial contable.",
    NoCompleto:"1100131030452023002180", ParteActuamos:"Con el Demandante", Demandante:"Grupo Andino S.A.S.", Demandado:"Aseguradora Cordillera", AbogadoEncargado:"María Fernanda Ruiz", CCApoderada:"52.884.221",
    LinkContrato:"https://mydabogados/contrato-118", LinkCliente:"https://mydabogados/cliente-1", LinkDespacho:"https://mydabogados/despacho-45",
    CorreoDespacho:"juzgado45civil@cendoj.ramajudicial.gov.co", HistoricoNumerosCompletos:"11001-31-03-045-2023-00218-00 (anterior: 2023-00218)",
    Historico:"<div>12-05-2023 radicación de la demanda.</div><div><u>30-06-2023</u> contestación de la demanda por la aseguradora.</div><div>18-09-2023 auto que <b>decreta pruebas</b> y fija <span style=\"background-color:#fff3b0\">audiencia de instrucción</span>.</div>",
    ValorRadicacion:"120.000.000,00", ValorReforma:"120.000.000,00", ValorActualDemanda:"135.400.000,00",
    FechaInstancia:"2023-05-20", FechaUltimoEstado:"2024-11-03",
    Admitida:"Sí", PruebaPericial:"Sí", OrigenTipoGlosa:"Glosa parcial - honorarios"},
  {id:2, Radicado:"05001-31-03-012-2022-00341-00", Cliente:"Constructora del Sur Ltda.", Entidad:"Sector Privado", Apoderado:"Carlos Andrés Peña", Despacho:"Juzgado 12 Civil del Circuito de Medellín", Instancia:"Segunda instancia", Estado:"En apelación", EstadoVT:"VIGENTE", FechaUltimoEstado:"2026-07-01", EtapaProcesal:"Alegatos de conclusión", TipoProceso:"Ordinario", NumeroContrato:"CT-2022-076", FechaAdmision:"2022-09-03", FechaContestacion:"2022-11-15", CalificacionContingencia:"PROBABLE", Observaciones:"Riesgo de fallo desfavorable, revisar con el cliente."},
  {id:3, Radicado:"76001-31-03-008-2024-00092-00", Cliente:"Inversiones Cali Norte", Entidad:"Sector Privado", Apoderado:"María Fernanda Ruiz", Despacho:"Juzgado 8 Civil del Circuito de Cali", Instancia:"Primera instancia", Estado:"Admitida", EstadoVT:"EN REVISION", FechaUltimoEstado:"2026-01-15", EtapaProcesal:"Traslado de la demanda", TipoProceso:"Verbal", NumeroContrato:"CT-2024-004", FechaAdmision:"2024-02-20", FechaContestacion:"", CalificacionContingencia:"REMOTO", Observaciones:""},
  {id:4, Radicado:"11001-31-03-021-2021-00567-00", Cliente:"Grupo Andino S.A.S.", Entidad:"Aseguradora Cordillera", Apoderado:"Jorge Iván Salcedo", Despacho:"Juzgado 21 Civil del Circuito de Bogotá", Instancia:"Casación", Estado:"En corte", EstadoVT:"VIGENTE", FechaUltimoEstado:"2024-03-01", EtapaProcesal:"Traslado en casación", TipoProceso:"Ordinario", NumeroContrato:"CT-2021-201", FechaAdmision:"2021-04-18", FechaContestacion:"2021-07-02", CalificacionContingencia:"PROBABLE", Observaciones:"Enviado a la Corte Suprema desde marzo."},
  {id:5, Radicado:"13001-31-03-003-2023-00450-00", Cliente:"Distribuidora Caribe SAS", Entidad:"Sector Público", Apoderado:"Carlos Andrés Peña", Despacho:"Juzgado 3 Civil del Circuito de Cartagena", Instancia:"Primera instancia", Estado:"Terminado", EstadoVT:"TERMINADO", EtapaProcesal:"Sentencia en firme", TipoProceso:"Ejecutivo", NumeroContrato:"CT-2023-055", FechaAdmision:"2023-01-30", FechaContestacion:"2023-03-11", CalificacionContingencia:"Baja", Observaciones:"Fallo a favor. Pendiente archivar expediente."},
  // Ejemplo Entidad "SOS" (2026-08-14) — datos ficticios, solo para probar el
  // módulo Informes y el formato de exportación Excel/PDF de esta Entidad
  // (ver src/lib/informeSOS.js). No es información real de ningún cliente.
  {id:6, Radicado:"11001-33-44-006-2025-00099-00", Cliente:"EPS Ejemplo de Salud S.A.", Entidad:"SOS", Apoderado:"Dahiana Camila Pedraza", Despacho:"Juzgado 6 Administrativo de Bogotá", Instancia:"Primera instancia",
    Estado:"<div>10-02-2026 Auto admite demanda.</div><div>18-03-2026 Notificación de auto admisorio.</div><div>05-05-2026 Contestación de la demanda por ADRES.</div><div>22-06-2026 Al despacho para resolver.</div>",
    EstadoVT:"VIGENTE", FechaUltimoEstado:"2026-06-22", EtapaProcesal:"Traslado para alegar de conclusión", TipoProceso:"Nulidad y restablecimiento del derecho", TipoAccion:"Administrativo",
    NumeroContrato:"CT-2025-090", FechaAdmision:"2026-02-10", FechaContestacion:"2026-05-05", CalificacionContingencia:"PROBABLE", PorcentajeCalificacion:"0,5",
    Observaciones:"Ejemplo de proceso de recobro ante ADRES.",
    NoCompleto:"1100133440062025000990", ParteActuamos:"Con el Demandante", Demandante:"EPS Ejemplo de Salud S.A.", DemandanteIdentificacion:"900.000.111-2", Demandado:"ADRES", AbogadoEncargado:"Dahiana Camila Pedraza", CCApoderada:"1.014.300.118",
    RadicacionProceso:"2021-08-24T07:00:00Z",
    NaturalezaProceso:"Administrativo", Subclasificacion:"Nulidad y restablecimiento del derecho", Numero5Digitos:"2025-00099",
    Departamento:"BOGOTÁ D.C.", Municipio:"BOGOTÁ D.C.", GlosaDemandada:"Recobro por glosa de auditoría", MedidaCautelar:"No",
    ValorRadicacion:"850.000.000,00", ValorReforma:"850.000.000,00", ValorActualDemanda:"912.400.000,00", ValorCarteraActual:"912.400.000,00",
    HistoricoNumerosCompletos:"11001-33-44-006-2025-00099-00", EnlaceProceso:"https://mydabogados/proceso-ejemplo-sos",
    Historico:"<div>10-02-2026 Auto admite demanda.</div><div>18-03-2026 Notificación de auto admisorio.</div><div>05-05-2026 Contestación de la demanda por ADRES.</div><div>22-06-2026 Al despacho para resolver.</div>",
    Admitida:"Sí", PruebaPericial:"No", OrigenTipoGlosa:"Glosa de auditoría"},
  // Ejemplo Entidad "Famisanar" (2026-08-16) — datos ficticios, solo para
  // probar el informe de esta Entidad (ver src/lib/informeFamisanar.js).
  {id:7, Radicado:"11001-31-05-008-2024-00100-00", Cliente:"EPS Ejemplo Laboral S.A.", Entidad:"Famisanar", Apoderado:"Carlos Andrés Peña", Despacho:"Juzgado Laboral del Circuito", NumeroDespacho:"Ejemplo-8", NaturalezaProceso:"Laboral", Instancia:"Primera instancia",
    Estado:"<div>10-01-2026 Auto admite demanda.</div><div>15-04-2026 Contestación de la demanda.</div><div>20-06-2026 Al despacho para fallo.</div>",
    EstadoVT:"VIGENTE", FechaUltimoEstado:"2026-06-20", EtapaProcesal:"Al despacho para fallo", TipoProceso:"Ordinario laboral", TipoAccion:"Laboral",
    NumeroContrato:"CT-2024-100", FechaAdmision:"2026-01-10", FechaContestacion:"2026-04-15", CalificacionContingencia:"PROBABLE",
    Observaciones:"Ejemplo de proceso laboral.",
    NoCompleto:"1100131050082024001000", RadicadoActual:"2024-00100", ParteActuamos:"Con el Demandante", Demandante:"EPS Ejemplo Laboral S.A.", Demandado:"Instituto Ejemplo de Seguros",
    ValorActualDemanda:"245.600.000,00", HistoricoNumerosCompletos:"11001-31-05-008-2024-00100-00",
    Historico:"<div>10-01-2026 Auto admite demanda.</div><div>15-04-2026 Contestación de la demanda.</div><div>20-06-2026 Al despacho para fallo.</div>"},
  // Ejemplo Entidad "Colpatria" (2026-08-16) — datos ficticios, solo para
  // probar el formato genérico de Lexara (ver src/lib/informeLexara.js),
  // aplicado también a Coomeva/GTM/JRCI/Particulares/Salud Total.
  {id:8, Radicado:"11001-31-03-020-2024-00200-00", Cliente:"Aseguradora Ejemplo S.A.", Entidad:"Colpatria", Apoderado:"Ariana Andrea Torres", Despacho:"Juzgado Civil del Circuito", NumeroDespacho:"Ejemplo-20", NaturalezaProceso:"Civil", Instancia:"Primera instancia",
    Estado:"<div>05-02-2026 Auto admite demanda.</div><div>10-05-2026 Contestación de la demanda.</div><div>18-07-2026 Al despacho para decretar pruebas.</div>",
    EstadoVT:"VIGENTE", FechaUltimoEstado:"2026-07-18", EtapaProcesal:"Al despacho para decretar pruebas", TipoProceso:"Ordinario", TipoAccion:"Civil",
    NumeroContrato:"CT-2024-200", FechaAdmision:"2026-02-05", FechaContestacion:"2026-05-10", CalificacionContingencia:"POSIBLE",
    Observaciones:"Ejemplo de proceso civil.",
    NoCompleto:"1100131032020024002000", RadicadoActual:"2024-00200", ParteActuamos:"Con el Demandante", Demandante:"Aseguradora Ejemplo S.A.", Demandado:"Constructora Ejemplo Ltda.",
    ValorActualDemanda:"180.300.000,00", HistoricoNumerosCompletos:"11001-31-03-020-2024-00200-00",
    Historico:"<div>05-02-2026 Auto admite demanda.</div><div>10-05-2026 Contestación de la demanda.</div><div>18-07-2026 Al despacho para decretar pruebas.</div>"},
  // Ejemplo Entidad "Aliansalud" (2026-08-16) — datos ficticios, solo para
  // probar el formato propio de esta Entidad (ver src/lib/informeAliansalud.js).
  {id:9, Radicado:"05001-23-33-000-2024-00300-00", Cliente:"Aliansalud Ejemplo EPS", Entidad:"Aliansalud", Apoderado:"Jorge Iván Salcedo", Despacho:"Tribunal Administrativo Ejemplo", NumeroDespacho:"Ejemplo", Instancia:"Segunda instancia",
    Estado:"<div>12-03-2026 Auto admite llamamiento en garantía.</div><div>02-06-2026 Contestación al llamamiento en garantía.</div>",
    EstadoVT:"VIGENTE", FechaUltimoEstado:"2026-06-02", EtapaProcesal:"Traslado de excepciones", TipoProceso:"Ordinario", TipoAccion:"Administrativo",
    NumeroContrato:"CT-2024-300", FechaAdmision:"2024-08-01", FechaContestacion:"2024-09-15", CalificacionContingencia:"PROBABLE",
    Observaciones:"Ejemplo de proceso administrativo.",
    NoCompleto:"0500123330002024003000", ParteActuamos:"Con el Demandado", Demandante:"Ejemplo Médico S.A.", Demandado:"Aliansalud Ejemplo EPS",
    HistoricoNumerosCompletos:"05001-23-33-000-2024-00300-00",
    Historico:"<div>01-08-2024 Radicación de la demanda.</div><div>15-09-2024 Contestación de la demanda.</div><div>12-03-2026 Auto admite llamamiento en garantía.</div><div>02-06-2026 Contestación al llamamiento en garantía.</div>"},
  // Ejemplo Entidad "GRUPO COLMEDICA" (2026-08-16) — datos ficticios, solo
  // para probar el formato propio de esta Entidad (ver src/lib/informeColmedica.js).
  {id:10, Radicado:"11001-31-05-012-2024-00400-00", Cliente:"Colmedica Ejemplo EPS", Entidad:"GRUPO COLMEDICA", Apoderado:"Ariana Andrea Torres", Despacho:"Juzgado Laboral del Circuito Ejemplo", NumeroDespacho:"12", Instancia:"Primera instancia",
    Estado:"<div>03-04-2026 Auto admite demanda.</div><div>20-06-2026 Contestación de la demanda.</div>",
    EstadoVT:"VIGENTE", FechaUltimoEstado:"2026-06-20", EtapaProcesal:"Traslado de excepciones", TipoProceso:"Ordinario laboral", TipoAccion:"Laboral",
    NumeroContrato:"CT-2024-400", FechaAdmision:"2026-04-03", FechaContestacion:"2026-06-20", CalificacionContingencia:"POSIBLE",
    Observaciones:"Ejemplo de proceso de Grupo Colmédica.",
    NoCompleto:"1100131050122024004000", ParteActuamos:"Con el Demandado", Demandante:"Ejemplo Asegurador S.A.", Demandado:"Colmedica Ejemplo EPS",
    HistoricoNumerosCompletos:"11001-31-05-012-2024-00400-00",
    Historico:"<div>01-02-2024 Radicación de la demanda.</div><div>03-04-2026 Auto admite demanda.</div><div>20-06-2026 Contestación de la demanda.</div>"},
];

export const DEMO_CLIENTES = [
  {id:1, RazonSocial:"Grupo Andino S.A.S.", Nit:"900.123.456-7", Ciudad:"Bogotá", Direccion:"Calle 100 #15-20", Telefono:"601 654 3210", Correo:"contacto@grupoandino.com", Entidad:"Privada"},
  {id:2, RazonSocial:"Constructora del Sur Ltda.", Nit:"890.234.567-1", Ciudad:"Medellín", Direccion:"Carrera 43A #30-10", Telefono:"604 512 3344", Correo:"info@constructorasur.com", Entidad:"Privada"},
  {id:3, RazonSocial:"Inversiones Cali Norte", Nit:"805.345.678-2", Ciudad:"Cali", Direccion:"Avenida 6N #28-45", Telefono:"602 660 7788", Correo:"admin@calinorte.com", Entidad:"Privada"},
  {id:4, RazonSocial:"Distribuidora Caribe SAS", Nit:"812.456.789-3", Ciudad:"Cartagena", Direccion:"Calle 35 #22-18", Telefono:"605 690 1122", Correo:"ventas@distcaribe.com", Entidad:"Privada"},
  // Ejemplo Entidad "SOS" — ver nota en DEMO_PROCESOS id:6, datos ficticios.
  {id:5, RazonSocial:"EPS Ejemplo de Salud S.A.", Nit:"900.000.111-2", Ciudad:"Bogotá", Direccion:"Avenida Ejemplo #1-00", Telefono:"601 000 0000", Correo:"contacto@epsejemplo.com", Entidad:"SOS"},
  // Ejemplo Entidad "Famisanar" — ver nota en DEMO_PROCESOS id:7, datos ficticios.
  {id:6, RazonSocial:"EPS Ejemplo Laboral S.A.", Nit:"900.000.222-3", Ciudad:"Bogotá", Direccion:"Avenida Ejemplo #2-00", Telefono:"601 000 1111", Correo:"contacto@epsejemplolaboral.com", Entidad:"Famisanar"},
  // Ejemplo Entidad "Colpatria" — ver nota en DEMO_PROCESOS id:8, datos ficticios.
  {id:7, RazonSocial:"Aseguradora Ejemplo S.A.", Nit:"900.000.333-4", Ciudad:"Bogotá", Direccion:"Avenida Ejemplo #3-00", Telefono:"601 000 2222", Correo:"contacto@aseguradoraejemplo.com", Entidad:"Colpatria"},
  // Ejemplo Entidad "Aliansalud" — ver nota en DEMO_PROCESOS id:9, datos ficticios.
  {id:8, RazonSocial:"Aliansalud Ejemplo EPS", Nit:"900.000.444-5", Ciudad:"Medellín", Direccion:"Avenida Ejemplo #4-00", Telefono:"601 000 3333", Correo:"contacto@aliansaludejemplo.com", Entidad:"Aliansalud"},
  // Ejemplo Entidad "GRUPO COLMEDICA" — ver nota en DEMO_PROCESOS id:10, datos ficticios.
  {id:9, RazonSocial:"Colmedica Ejemplo EPS", Nit:"900.000.555-6", Ciudad:"Bogotá", Direccion:"Avenida Ejemplo #5-00", Telefono:"601 000 4444", Correo:"contacto@colmedicaejemplo.com", Entidad:"GRUPO COLMEDICA"},
];

export const DEMO_FACTURAS = [
  {id:1, Factura:"92", CodigoCliente:"1", Contrato:"CT-2023-118", Proceso:"2023-00218", Dia:"15", Mes:"01", Anio:"2024", Fecha:"2024-01-15", EtapaContrato:"Contestacion", EstadoFactura:"Radicada", Observacion:"",
    Descripcion1:"Honorarios generados por la contestación realizada dentro del proceso 2023-00218 de Grupo Andino S.A.S. contra Aseguradora Cordillera. Por valor de 2 SMLV.", Cantidad1:"2", ValorUnitario1:"1.471.348,75", Total1:"2.942.697,50",
    Descripcion2:"", Cantidad2:"", ValorUnitario2:"",
    Descripcion3:"", Cantidad3:"", ValorUnitario3:"",
    Descripcion4:"", Cantidad4:"", ValorUnitario4:"",
    Descripcion5:"", Cantidad5:"", ValorUnitario5:"",
    Descripcion6:"", Cantidad6:"", ValorUnitario6:"",
    Subtotal:"2.942.697,50", Iva:"559.112,53", Total:"3.501.810,03", RetIva:"", ValorAPagar:"3.501.810,03"},
  {id:2, Factura:"93", CodigoCliente:"2", Contrato:"CT-2022-076", Proceso:"2022-00341", Dia:"01", Mes:"03", Anio:"2024", Fecha:"2024-03-01", EtapaContrato:"Honorarios", EstadoFactura:"Pagada", Observacion:"",
    Descripcion1:"Honorarios por apelación dentro del proceso 2022-00341.", Cantidad1:"1", ValorUnitario1:"5.200.000", Total1:"5.200.000",
    Descripcion2:"", Cantidad2:"", ValorUnitario2:"",
    Descripcion3:"", Cantidad3:"", ValorUnitario3:"",
    Descripcion4:"", Cantidad4:"", ValorUnitario4:"",
    Descripcion5:"", Cantidad5:"", ValorUnitario5:"",
    Descripcion6:"", Cantidad6:"", ValorUnitario6:"",
    Subtotal:"5.200.000", Iva:"988.000", Total:"6.188.000", RetIva:"", ValorAPagar:"6.188.000"},
];

export const DEMO_ORDENES_COMPRA = [
  {id:1, Contrato:"CT-2023-118", Proceso:"2023-00218", CodigoCliente:"1", Dia:"10", Mes:"01", Anio:"2024", Fecha:"2024-01-10", EtapaContrato:"Contestacion", Observacion:"", Factura:"92",
    Descripcion1:"Suministro de papelería y copias certificadas para el proceso 2023-00218.", Cantidad1:"1", ValorUnitario1:"350.000,00", Total1:"350.000,00",
    Descripcion2:"", Cantidad2:"", ValorUnitario2:"",
    Descripcion3:"", Cantidad3:"", ValorUnitario3:"",
    Descripcion4:"", Cantidad4:"", ValorUnitario4:"",
    Descripcion5:"", Cantidad5:"", ValorUnitario5:"",
    Descripcion6:"", Cantidad6:"", ValorUnitario6:"",
    Subtotal:"350.000,00", Iva:"66.500,00", Total:"416.500,00", RetIva:"", ValorAPagar:"416.500,00"},
  {id:2, Contrato:"CT-2022-076", Proceso:"2022-00341", CodigoCliente:"2", Dia:"25", Mes:"02", Anio:"2024", Fecha:"2024-02-25", EtapaContrato:"Honorarios", Observacion:"", Factura:"93",
    Descripcion1:"Gastos de desplazamiento y notificación judicial, proceso 2022-00341.", Cantidad1:"1", ValorUnitario1:"180.000,00", Total1:"180.000,00",
    Descripcion2:"", Cantidad2:"", ValorUnitario2:"",
    Descripcion3:"", Cantidad3:"", ValorUnitario3:"",
    Descripcion4:"", Cantidad4:"", ValorUnitario4:"",
    Descripcion5:"", Cantidad5:"", ValorUnitario5:"",
    Descripcion6:"", Cantidad6:"", ValorUnitario6:"",
    Subtotal:"180.000,00", Iva:"34.200,00", Total:"214.200,00", RetIva:"", ValorAPagar:"214.200,00"},
];

// Cargo agregado 2026-09-21 (antes no lo traía ninguno) — para que en modo
// demo también se puedan probar los selectores de "Abogado responsable" que
// filtran colaboradores por Cargo (Audiencias, Abogado Respuesta de
// Tutelas): sin esto esas listas salían vacías en demo, aunque en producción
// sí funcionaran. Valores ficticios, no representan el Cargo real de nadie.
export const DEMO_COLABORADORES = [
  {id:1, Nombre:"Monica Paola Gómez", TipoIdentificacion:"C.C.", Identificacion:"40.039.240", Telefono:"+57 312 4420026", Direccion:"Carrera 56B", Correo:"Gerencia@lexaraabogados.com", Activo:true, Rol:"Jefe", Cargo:"Contador Publico", FechaIngreso:"2021-01-01", FechaNacimiento:"1984-11-02"},
  {id:2, Nombre:"Sergio Alexander Herrera", TipoIdentificacion:"C.C.", Identificacion:"80.728.333", Telefono:"+57 310 4380043", Direccion:"Calle 128 No 87", Correo:"Soporte@lexaraabogados.com", Activo:true, Rol:"Administrador", Cargo:"Analista de Help Desk", FechaIngreso:"2023-01-10", FechaNacimiento:"1990-02-29"},
  {id:3, Nombre:"Dahiana Camila Pedraza", TipoIdentificacion:"C.C.", Identificacion:"1.014.300.118", Telefono:"+57 3202751824", Direccion:"Cll 69a #105-35", Correo:"dcpedrazap@lexaraabogados.com", Activo:true, Rol:"Colaborador", Cargo:"Abogado Especialista", FechaIngreso:"2024-01-15"},
  {id:4, Nombre:"Daniel Santiago Flechas", TipoIdentificacion:"C.C.", Identificacion:"1.032.502.681", Telefono:"+57 310 4112130", Direccion:"Carrera 49B", Correo:"Asesoriajuridica@lexaraabogados.com", Activo:true, Rol:"Colaborador", Cargo:"Abogado Procesos", FechaIngreso:"2023-02-07", FechaNacimiento:"1996-10-30"},
  {id:5, Nombre:"Ariana Andrea Torres", TipoIdentificacion:"C.C", Identificacion:"1.006.415.925", Telefono:"+57 3124720", Direccion:"Calle 27a #33-6", Correo:"Tutelas@lexaraabogados.com", Activo:true, Rol:"Colaborador", Cargo:"Abogado Procesos", FechaIngreso:"2024-08-26"},
];

export const DEMO_FORMAS_PAGO = [
  {id:1, Contrato:"CT-2023-118",
    Pago1:"Contestacion", ValorPago1:"1.500.000,00", FacturaPago1:"92", EtapaProcesalCumplida1:true,
    Pago2:"Sentencia 1ra", ValorPago2:"1.442.697,50", FacturaPago2:"", EtapaProcesalCumplida2:false,
    Pago3:"", ValorPago3:"", FacturaPago3:"", EtapaProcesalCumplida3:false,
    Pago4:"", ValorPago4:"", FacturaPago4:"", EtapaProcesalCumplida4:false,
    Pago5:"", ValorPago5:"", FacturaPago5:"", EtapaProcesalCumplida5:false,
    Pago6:"", ValorPago6:"", FacturaPago6:"", EtapaProcesalCumplida6:false,
    Honorarios:"2.942.697,50"},
  {id:2, Contrato:"CT-2022-076",
    Pago1:"Honorarios", ValorPago1:"5.200.000,00", FacturaPago1:"93", EtapaProcesalCumplida1:true,
    Pago2:"", ValorPago2:"", FacturaPago2:"", EtapaProcesalCumplida2:false,
    Pago3:"", ValorPago3:"", FacturaPago3:"", EtapaProcesalCumplida3:false,
    Pago4:"", ValorPago4:"", FacturaPago4:"", EtapaProcesalCumplida4:false,
    Pago5:"", ValorPago5:"", FacturaPago5:"", EtapaProcesalCumplida5:false,
    Pago6:"", ValorPago6:"", FacturaPago6:"", EtapaProcesalCumplida6:false,
    Honorarios:"5.200.000,00"},
];

export const DEMO_DESISTIMIENTOS = [
  {id:1, Proceso:1, NumeroCorto:"11001-31-03-045-2023-00218-00", DesistimientoValor:"792.695,00", FechaRadicacion:"2023-10-20", Aprobacion:"Aprobado", FechaAprobacion:"2024-06-22", Observaciones:""},
  // Ejemplo Entidad "SOS" (2026-08-16) — datos ficticios, solo para probar el
  // informe de Desistimientos de esa Entidad (ver src/lib/informeSOS.js).
  {id:2, Proceso:6, NumeroCorto:"11001-33-44-006-2025-00099-00", DesistimientoValor:"1.250.000,00", FechaRadicacion:"2026-04-10", Aprobacion:"APROBADO", FechaAprobacion:"2026-05-02", Observaciones:"Desistimiento parcial de pretensiones de mora."},
  // Agregado 2026-09-22 (pedido explícito del usuario, viendo el Dashboard
  // en modo demo: "aca incluye no aprobado") — antes los 2 de ejemplo solo
  // traían "Aprobado", así que el panel "Desistimientos por estado" nunca
  // mostraba de ejemplo un 3er estado real. La lógica ya soportaba cualquier
  // valor real de "Aprobación" sin cambiar código — solo faltaba el dato.
  {id:3, Proceso:4, NumeroCorto:"11001-31-03-021-2021-00567-00", DesistimientoValor:"450.000,00", FechaRadicacion:"2024-02-15", Aprobacion:"No aprobado", FechaAprobacion:"", Observaciones:"Desistimiento rechazado por el despacho."},
];

// Lista de referencia "tipos de Accion" — guía las combinaciones válidas de
// Tipo de Acción / Tipo de Proceso / Despacho en Procesos Judiciales (ver
// tiposProcesoParaAccion/despachosParaAccion en graph.js).
export const DEMO_TIPOS_ACCION = [
  {id:1, NombreIdTipoProceso:"Administrativo", Descripcion:"Apelacion De Sentencias Art. 292 CPACA", TipoAlerta:"Termino", Dias:"5,00", Despacho:"Consejo De Estado Sección Primera", TipoProceso:"Nulidad simple", Link:"http://www.secretariasenado.gov.co/senado/basedoc/ley_1564_2012_pr007.html"},
  {id:2, NombreIdTipoProceso:"Administrativo", Descripcion:"Audiencia De Alegaciones Y Juzgamiento Art. 182 Cpaca", TipoAlerta:"Audiencia", Dias:"", Despacho:"Consejo De Estado Sección Segunda", TipoProceso:"Nulidad y reestablecimiento del derecho", Link:"http://www.secretariasenado.gov.co/senado/basedoc/ley_1437_2011_pr004.html"},
  {id:3, NombreIdTipoProceso:"Administrativo", Descripcion:"Audiencia De Pruebas Art. 181 Cpaca", TipoAlerta:"Audiencia", Dias:"", Despacho:"Consejo De Estado Sección Tercera", TipoProceso:"Reparación directa", Link:"http://www.secretariasenado.gov.co/senado/basedoc/ley_1437_2011_pr004.html"},
  {id:4, NombreIdTipoProceso:"Administrativo", Descripcion:"Audiencia Inicial Art. 180 Cpaca", TipoAlerta:"Audiencia", Dias:"", Despacho:"Consejo De Estado Sección Cuarta", TipoProceso:"", Link:"http://www.secretariasenado.gov.co/senado/basedoc/ley_1437_2011_pr004.html"},
  {id:5, NombreIdTipoProceso:"Administrativo", Descripcion:"Contestacion Art. 172 CPACA", TipoAlerta:"Termino", Dias:"30,00", Despacho:"Consejo De Estado Sección Quinto", TipoProceso:"", Link:"http://www.secretariasenado.gov.co/senado/basedoc/ley_1437_2011_pr004.html"},
  {id:6, NombreIdTipoProceso:"Administrativo", Descripcion:"Continuacion Art. 180 Cpaca", TipoAlerta:"Termino", Dias:"30,00", Despacho:"Consejo De Estado Sección Sexta", TipoProceso:"", Link:""},
  {id:7, NombreIdTipoProceso:"Administrativo", Descripcion:"Continuacion Art. 181 Cpaca", TipoAlerta:"Termino", Dias:"30,00", Despacho:"Juzgado Administrativo", TipoProceso:"", Link:""},
  {id:8, NombreIdTipoProceso:"Administrativo", Descripcion:"Recurso De Apelacion Auto Art. 244 CPACA", TipoAlerta:"Termino", Dias:"3,00", Despacho:"Procuradurías Administrativas", TipoProceso:"", Link:"http://www.secretariasenado.gov.co/senado/basedoc/ley_1437_2011_pr005.html"},
  {id:9, NombreIdTipoProceso:"Administrativo", Descripcion:"Recurso De Queja Art. 245 CPACA", TipoAlerta:"Termino", Dias:"3,00", Despacho:"Tribunal Administrativo", TipoProceso:"", Link:"http://www.secretariasenado.gov.co/senado/basedoc/ley_1437_2011_pr005.html"},
  {id:10, NombreIdTipoProceso:"Administrativo", Descripcion:"Recurso Reposicion Auto ART. 242 CPACA", TipoAlerta:"Termino", Dias:"3,00", Despacho:"", TipoProceso:"", Link:"http://www.secretariasenado.gov.co/senado/basedoc/ley_1437_2011_pr005.html"},
  {id:11, NombreIdTipoProceso:"Administrativo", Descripcion:"Termino Para La Reforma Art. 173 CPACA", TipoAlerta:"Termino", Dias:"40,00", Despacho:"", TipoProceso:"", Link:"http://www.secretariasenado.gov.co/senado/basedoc/ley_1437_2011_pr004.html"},
  {id:12, NombreIdTipoProceso:"Administrativo", Descripcion:"Subsanacion de la Demanda Art 170 CPACA", TipoAlerta:"Termino", Dias:"10,00", Despacho:"", TipoProceso:"", Link:""},
  {id:13, NombreIdTipoProceso:"Civil", Descripcion:"Audiencia Art. 372 Y 373 Cg", TipoAlerta:"Audiencia", Dias:"", Despacho:"Centro De Conciliación Civil De La Procuraduría", TipoProceso:"Declarativo", Link:""},
  {id:14, NombreIdTipoProceso:"Civil", Descripcion:"Audiencia De Instruccion Y Juzgamiento Art 373 Cgp", TipoAlerta:"Audiencia", Dias:"", Despacho:"Corte Suprema De Justicia Civil Y Agraria", TipoProceso:"Ejecutivo", Link:"http://www.secretariasenado.gov.co/senado/basedoc/ley_1564_2012_pr009.html"},
  {id:15, NombreIdTipoProceso:"Civil", Descripcion:"Audiencia Inicial Art 372 Cgp", TipoAlerta:"Audiencia", Dias:"", Despacho:"Juzgado Civil Del Circuito", TipoProceso:"", Link:"http://www.secretariasenado.gov.co/senado/basedoc/ley_1564_2012_pr009.html"},
  {id:16, NombreIdTipoProceso:"Civil", Descripcion:"Contestacion Art. 369 CGP", TipoAlerta:"Termino", Dias:"20,00", Despacho:"Juzgado Civil Municipal", TipoProceso:"", Link:"http://www.secretariasenado.gov.co/senado/basedoc/ley_1564_2012_pr009.html"},
  {id:17, NombreIdTipoProceso:"Civil", Descripcion:"Recurso De Apelacion Auto Art. 322 CGP", TipoAlerta:"Termino", Dias:"3,00", Despacho:"Juzgado De Pequeñas Causas Y Competencias Múltiples", TipoProceso:"", Link:"http://www.secretariasenado.gov.co/senado/basedoc/ley_1564_2012_pr007.html"},
  {id:18, NombreIdTipoProceso:"Civil", Descripcion:"Recurso De Casacion Art. 337 CGP", TipoAlerta:"Termino", Dias:"3,00", Despacho:"Superintendencia De Industria Y Comercio", TipoProceso:"", Link:"http://www.secretariasenado.gov.co/senado/basedoc/ley_1564_2012_pr008.html"},
  {id:19, NombreIdTipoProceso:"Civil", Descripcion:"Recurso De Queja Art. 353 CGP", TipoAlerta:"Termino", Dias:"3,00", Despacho:"Superintendencia Financiera", TipoProceso:"", Link:"http://www.secretariasenado.gov.co/senado/basedoc/ley_1564_2012_pr008.html"},
  {id:20, NombreIdTipoProceso:"Civil", Descripcion:"Recurso De Suplica Art. 353 CGP", TipoAlerta:"Termino", Dias:"3,00", Despacho:"Tribunal Superior Sala Civil", TipoProceso:"", Link:"http://www.secretariasenado.gov.co/senado/basedoc/ley_1564_2012_pr008.html"},
  {id:21, NombreIdTipoProceso:"Civil", Descripcion:"Recurso Reposicion Auto Art. 318 CGP", TipoAlerta:"Termino", Dias:"3,00", Despacho:"", TipoProceso:"", Link:"http://www.secretariasenado.gov.co/senado/basedoc/ley_1564_2012_pr007.html"},
  {id:22, NombreIdTipoProceso:"Laboral", Descripcion:"Alegatos En Apelacion Art. 13 Ley 2213 De 2022", TipoAlerta:"Termino", Dias:"5,00", Despacho:"Corte Suprema De Justicia Sala Laboral", TipoProceso:"Ordinario laboral", Link:"https://www.funcionpublica.gov.co/eva/gestornormativo/norma.php?i=187626"},
  {id:23, NombreIdTipoProceso:"Laboral", Descripcion:"Art. 72 Cpl Y Ss Unica Instancia", TipoAlerta:"Audiencia", Dias:"", Despacho:"Juzgado Laboral Del Circuito", TipoProceso:"Ejecutivo laboral", Link:"http://www.secretariasenado.gov.co/senado/basedoc/codigo_procedimental_laboral_pr001.html"},
  {id:24, NombreIdTipoProceso:"Laboral", Descripcion:"Art. 77 Cpl Y Ss Conciliacion Y Primera De Tramite", TipoAlerta:"Audiencia", Dias:"", Despacho:"Juzgado Laboral Municipal De Pequeñas Causas", TipoProceso:"", Link:"http://www.secretariasenado.gov.co/senado/basedoc/codigo_procedimental_laboral_pr001.html"},
  {id:25, NombreIdTipoProceso:"Laboral", Descripcion:"Art. 77 Y Art. 80 Cpl Y Ss", TipoAlerta:"Audiencia", Dias:"", Despacho:"Superintendencia Nacional De Salud", TipoProceso:"", Link:""},
  {id:26, NombreIdTipoProceso:"Laboral", Descripcion:"Art. 80 Cpl Y Ss Pruebas Alegatos Y Fallo", TipoAlerta:"Audiencia", Dias:"", Despacho:"Tribunal Superior Sala Laboral", TipoProceso:"", Link:"http://www.secretariasenado.gov.co/senado/basedoc/codigo_procedimental_laboral_pr001.html"},
  {id:27, NombreIdTipoProceso:"Laboral", Descripcion:"Casacion Art. 88 CPL Y SS", TipoAlerta:"Termino", Dias:"15,00", Despacho:"", TipoProceso:"", Link:"http://www.secretariasenado.gov.co/senado/basedoc/codigo_procedimental_laboral_pr002.html"},
  {id:28, NombreIdTipoProceso:"Laboral", Descripcion:"Contestacion Art. 74 CPL Y SS", TipoAlerta:"Termino", Dias:"10,00", Despacho:"", TipoProceso:"", Link:"http://www.secretariasenado.gov.co/senado/basedoc/codigo_procedimental_laboral_pr001.html"},
  {id:29, NombreIdTipoProceso:"Laboral", Descripcion:"Continuacion Art. 77 Cpl Y Ss", TipoAlerta:"Termino", Dias:"10,00", Despacho:"", TipoProceso:"", Link:""},
  {id:30, NombreIdTipoProceso:"Laboral", Descripcion:"Continuacion Art. 80 Cpl Y Ss", TipoAlerta:"Termino", Dias:"10,00", Despacho:"", TipoProceso:"", Link:""},
  {id:31, NombreIdTipoProceso:"Laboral", Descripcion:"Recurso De Apelacion Auto Art. 65 CPL Y SS", TipoAlerta:"Termino", Dias:"3,00", Despacho:"", TipoProceso:"", Link:"http://www.secretariasenado.gov.co/senado/basedoc/codigo_procedimental_laboral_pr001.html"},
  {id:32, NombreIdTipoProceso:"Laboral", Descripcion:"Recurso Reposicion Auto Art. 63 CPL Y SS", TipoAlerta:"Termino", Dias:"2,00", Despacho:"", TipoProceso:"", Link:"http://www.secretariasenado.gov.co/senado/basedoc/codigo_procedimental_laboral_pr001.html"},
  {id:33, NombreIdTipoProceso:"Laboral", Descripcion:"Subsanacion Art. 28 CPL Y SS", TipoAlerta:"Termino", Dias:"5,00", Despacho:"", TipoProceso:"", Link:"http://www.secretariasenado.gov.co/senado/basedoc/codigo_procedimental_laboral.html"},
  {id:34, NombreIdTipoProceso:"Laboral", Descripcion:"Termino Para La Reforma", TipoAlerta:"Termino", Dias:"15,00", Despacho:"", TipoProceso:"", Link:"http://www.secretariasenado.gov.co/senado/basedoc/codigo_procedimental_laboral.html"},
];

// Datos ficticios del módulo "Audiencias Términos" (2026-09-12), solo para
// probar la pantalla nueva en modo demo — no son información real de ningún
// proceso. Proceso:1 y Proceso:6 corresponden a los mismos procesos de
// ejemplo de DEMO_PROCESOS (Grupo Andino / EPS Ejemplo de Salud SOS).
export const DEMO_AUDIENCIAS = [
  {id:1, Proceso:1, Descripcion:"Audiencia Inicial Art. 180 Cpaca", FechaAudiencia:"2026-09-25", HoraAudiencia:"09:00", Abogado:"María Fernanda Ruiz", Link:""},
  {id:2, Proceso:6, Descripcion:"Audiencia De Alegaciones Y Juzgamiento Art. 182 Cpaca", FechaAudiencia:"2026-09-14", HoraAudiencia:"14:30", Abogado:"Dahiana Camila Pedraza", Link:""},
  {id:3, Proceso:2, Descripcion:"Audiencia Art. 372 Y 373 Cg", FechaAudiencia:"2026-08-30", HoraAudiencia:"08:00", Abogado:"Carlos Andrés Peña", Link:""},
];

export const DEMO_TERMINOS = [
  {id:1, Proceso:1, Descripcion:"Apelacion De Sentencias Art. 292 CPACA", FechaNotificacion:"2026-09-08", DiasHabiles:"5,00", VencimientoTermino:"2026-09-15"},
  {id:2, Proceso:6, Descripcion:"Contestacion Art. 369 CGP", FechaNotificacion:"2026-09-01", DiasHabiles:"20,00", VencimientoTermino:"2026-09-29"},
  {id:3, Proceso:2, Descripcion:"Casacion Art. 88 CPL Y SS", FechaNotificacion:"2026-07-01", DiasHabiles:"15,00", VencimientoTermino:"2026-07-23"},
];

// Datos ficticios del módulo "Pendientes" (2026-09-17), solo para probar la
// pantalla nueva en modo demo — no son información real de ningún caso.
export const DEMO_PENDIENTES = [
  {id:1, Pendiente:"No dejar pasar las fechas de pagos", PendienteDe:"Dahiana Camila Pedraza", PendientePara:"Sergio Alexander Herrera Ramírez", FechaPendiente:"", Observacion:"Semanalmente", Estado:"Vigente", ProcesoMD:""},
  {id:2, Pendiente:"Estar pendiente de acceso", PendienteDe:"Mónica Paola Quintero", PendientePara:"Sergio Herrera Ramírez", FechaPendiente:"2026-09-24", Observacion:"Semanalmente", Estado:"Vigente", ProcesoMD:1},
  {id:3, Pendiente:"Revisar traslado de la demanda", PendienteDe:"Carlos Andrés Peña", PendientePara:"María Fernanda Ruiz", FechaPendiente:"2026-09-20", Observacion:"", Estado:"Terminado", ProcesoMD:2},
];

// Datos ficticios del módulo Tutelas (2026-08-16) — inventados solo para
// probar la pantalla nueva, no son información real de ningún caso.
export const DEMO_TEMAS = [
  {id:1, Nombre:"Recobro", PrestacionTema:"Económica", ClienteTema:""},
  {id:2, Nombre:"Prestación de servicio", PrestacionTema:"Asistencial", ClienteTema:""},
  {id:3, Nombre:"Suministro de medicamento", PrestacionTema:"Asistencial", ClienteTema:""},
];
// "Tipo" y "Cliente" (2026-08-29, corregido con datos reales — ver
// [[project_graph_create_lookup_boolean_bug]] y buscarValorEntidad en
// graph.js): el cruce real no es solo por Entidad, es Entidad + Cliente +
// Tipo (Tipo == Tipo Respuesta de la tutela). La fila 1 calza exacto con la
// única tutela de ejemplo (DEMO_TUTELAS) para que el demo siga mostrando
// datos reales en los informes de Tutelas.
export const DEMO_VALORES_ENTIDAD = [
  {id:1, Entidad:"SOS", Cliente:"EPS Ejemplo de Salud S.A.", Tipo:"ACLARACION", ValorEntidad:"350.000,00", ValorAbogado:"150.000,00", LinkCarpetas:"", LinkFormatos:""},
  {id:2, Entidad:"Famisanar", Cliente:"Aseguradora Ejemplo S.A.", Tipo:"TUTELA", ValorEntidad:"400.000,00", ValorAbogado:"180.000,00", LinkCarpetas:"", LinkFormatos:""},
];
export const DEMO_TUTELAS = [
  {id:1, NoTutela:"T-2026-0001", createdDateTime:"2026-06-05T14:30:00Z", Cliente:"EPS Ejemplo de Salud S.A.", Entidad:"SOS", TipoVinculacionEntidad:"Accionada", MedidaCautelar:"No",
    Departamento:"Bogotá D.C.", Ciudad:"Bogotá D.C.", Proceso:"", FechaNotificacion:"2026-06-10", FechaVencimiento:"2026-06-20",
    Prestacion:"Asistencial", TipoRespuesta:"ACLARACION", AbogadoRespuesta:"Ariana Martin Mendoza", Tema:"Suministro de medicamento", AgenciaOficiosa:"No",
    Usuario:"Juan Ejemplo Pérez", NoIdentificacion:"1.000.111.222", Juzgado:"Juzgado 5 Civil Municipal de Bogotá", Correo:"ejemplo@correo.com",
    Solicita:"<div>Solicita el suministro inmediato del medicamento formulado.</div>"},
];

// Horas Extras (2026-08-31) — datos ficticios: HorasDiurnas/Nocturnas/etc. ya
// vienen calculadas (así se guardan de verdad, ver clasificarHorasExtra en
// lib/horasExtras.js) para no depender del cálculo de festivos en el demo.
export const DEMO_HORAS_EXTRAS = [
  {id:1, Colaborador:"Ariana Andrea Torres", Fecha:"2026-08-05", HoraInicio:"18:00", HoraFin:"19:30", HorasDiurnas:1, HorasNocturnas:0.5, HorasDiurnasFestivas:0, HorasNocturnasFestivas:0, Aprobado:true, Observaciones:""},
  {id:2, Colaborador:"Ariana Andrea Torres", Fecha:"2026-08-16", HoraInicio:"20:00", HoraFin:"22:30", HorasDiurnas:0, HorasNocturnas:2.5, HorasDiurnasFestivas:0, HorasNocturnasFestivas:0, Aprobado:false, Observaciones:""},
  {id:3, Colaborador:"Daniel Santiago Flechas", Fecha:"2026-08-09", HoraInicio:"20:00", HoraFin:"22:00", HorasDiurnas:0, HorasNocturnas:0, HorasDiurnasFestivas:0, HorasNocturnasFestivas:2, Aprobado:true, Observaciones:"Domingo — apoyo turno de tutelas"},
];

// Vacaciones (2026-08-31) — reemplaza el Excel real, una fila por período
// tomado (no una fila por persona). Ver [[project_administracion_modulo]].
export const DEMO_VACACIONES_PERIODOS = [
  {id:1, Colaborador:"Ariana Andrea Torres", FechaInicio:"2025-01-30", FechaFin:"2025-01-31", Dias:2, Observaciones:"", Aprobacion:true, createdDateTime:"2025-01-20T12:00:00Z"},
  {id:2, Colaborador:"Daniel Santiago Flechas", FechaInicio:"2025-12-15", FechaFin:"2025-12-19", Dias:5, Observaciones:"", Aprobacion:true, createdDateTime:"2025-12-01T12:00:00Z"},
  {id:3, Colaborador:"Ariana Andrea Torres", FechaInicio:"2026-12-21", FechaFin:"2026-12-23", Dias:3, Observaciones:"Solicitud de ejemplo", Aprobacion:false, createdDateTime:"2026-10-29T12:00:00Z"},
];

// Gastos (2026-09-01) — reemplaza el Excel mensual real ("PAGOS DE {MES}
// {AÑO}.xlsx"), 4 listas (ver SHAREPOINT_LISTS_CONFIG arriba y
// [[project_gastos_modulo]]). Proveedores Gastos MD es la única que persiste
// entre meses; las otras 3 se piensan como "del mes en curso".
export const DEMO_PROVEEDORES_GASTOS = [
  {id:1, PagadoA:"MAYERLY HERNANDEZ ZAPATA", Identificacion:"23.500.609", Entidad:"BANCOLOMBIA", Cuenta:"644-373352-55", TipoCuenta:"AHORROS", Observacion:"Arriendo bodega"},
  {id:2, PagadoA:"CLARO", Identificacion:"800.153.993-7", Entidad:"NO APLICA", Cuenta:"6225120282", TipoCuenta:"NO APLICA", Observacion:"Líneas telefónicas"},
  {id:3, PagadoA:"MONICA PAOLA QUINTERO JIMENEZ", Identificacion:"40.039.240", Entidad:"NO APLICA", Cuenta:"NO APLICA", TipoCuenta:"NO APLICA", Observacion:""},
  {id:4, PagadoA:"RESEARCH & DEVELOPMENT IN LAW SAS", Identificacion:"900.834.898-0", Entidad:"BANCOLOMBIA", Cuenta:"053-40918772", TipoCuenta:"AHORROS", Observacion:"Vigilancia de procesos"},
];
export const DEMO_CUENTAS_COBRO_GASTOS = [
  {id:1, PagadoA:"MAYERLY HERNANDEZ ZAPATA", Fecha:"2026-08-30", ValorAPagar:280000, Observacion:"Arriendo bodega"},
  {id:2, PagadoA:"MONICA PAOLA QUINTERO JIMENEZ", Fecha:"2026-08-30", ValorAPagar:170000, Observacion:"SharePoint, licencias Teams, correos"},
];
export const DEMO_PAGOS_POR_REALIZAR = [
  {id:1, Numero:"RDL1801", PagadoA:"RESEARCH & DEVELOPMENT IN LAW SAS", Fecha:"2026-08-31", ValorAPagar:689724, TipoDocumento:"Factura", Observacion:"Vigilancia de procesos"},
  {id:2, Numero:"", PagadoA:"MAYERLY HERNANDEZ ZAPATA", Fecha:"2026-08-31", ValorAPagar:280000, TipoDocumento:"Soporte de pago", Observacion:"Arriendo bodega"},
];
export const DEMO_GASTOS = [
  {id:1, Numero:"70940076", PagadoA:"MAYERLY HERNANDEZ ZAPATA", Fecha:"2026-08-10", ValorAPagar:280000, TipoDocumento:"Soporte de pago", SoporteFactura:"", SoportePago:""},
  {id:2, Numero:"E6071426412", PagadoA:"CLARO", Fecha:"2026-08-17", ValorAPagar:270091.6, TipoDocumento:"Factura", SoporteFactura:"", SoportePago:""},
  {id:3, Numero:"RDL1801", PagadoA:"RESEARCH & DEVELOPMENT IN LAW SAS", Fecha:"2026-08-31", ValorAPagar:689724, TipoDocumento:"Factura", SoporteFactura:"", SoportePago:""},
];
// Muestra chica (no las ~250/280 filas reales) SOLO para poder probar la
// herramienta "Liquidación Intereses" en modo demo — son valores REALES
// (tomados de las tablas históricas reales del usuario), recortados a la
// ventana Sep-2025/Jun-2026 para que quepan acá y alcance para un cálculo
// de ejemplo. Al conectar en vivo, la app usa la lista completa real.
export const DEMO_TASAS_INTERES = [
  {id:1, FechaDesde:"2025-09-30", FechaHasta:"2025-10-31", TasaAnual:0.2436},
  {id:2, FechaDesde:"2025-10-31", FechaHasta:"2025-11-30", TasaAnual:0.2499},
  {id:3, FechaDesde:"2025-11-30", FechaHasta:"2025-12-31", TasaAnual:0.2502},
  {id:4, FechaDesde:"2025-12-31", FechaHasta:"2026-01-31", TasaAnual:0.2436},
  {id:5, FechaDesde:"2026-01-31", FechaHasta:"2026-02-28", TasaAnual:0.2523},
  {id:6, FechaDesde:"2026-02-28", FechaHasta:"2026-03-31", TasaAnual:0.2523},
  {id:7, FechaDesde:"2026-03-31", FechaHasta:"2026-04-30", TasaAnual:0.2676},
  {id:8, FechaDesde:"2026-04-30", FechaHasta:"2026-05-31", TasaAnual:0.2817},
  {id:9, FechaDesde:"2026-05-31", FechaHasta:"2026-06-30", TasaAnual:0.2879},
  {id:10, FechaDesde:"2026-06-30", FechaHasta:"2026-07-31", TasaAnual:0.2879},
  {id:11, FechaDesde:"2026-07-31", FechaHasta:"2026-08-31", TasaAnual:0.2966},
];
export const DEMO_IPC = [
  {id:1, Anio:2025, Mes:9, Indice:151.48},
  {id:2, Anio:2025, Mes:10, Indice:151.76},
  {id:3, Anio:2025, Mes:11, Indice:151.87},
  {id:4, Anio:2025, Mes:12, Indice:152.27},
  {id:5, Anio:2026, Mes:1, Indice:154.07},
  {id:6, Anio:2026, Mes:2, Indice:155.73},
  {id:7, Anio:2026, Mes:3, Indice:156.94},
  {id:8, Anio:2026, Mes:4, Indice:158.17},
  {id:9, Anio:2026, Mes:5, Indice:158.91},
  {id:10, Anio:2026, Mes:6, Indice:159.53},
];

export const ICON_SVG = `<svg viewBox="0 0 100 100" fill="none" xmlns="http://www.w3.org/2000/svg"><path d="M20 30 L50 50 L80 30" stroke="currentColor" stroke-width="14" fill="none" stroke-linecap="square"/><path d="M20 70 L50 50 L80 70" stroke="currentColor" stroke-width="14" fill="none" stroke-linecap="square"/></svg>`;

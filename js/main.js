/* ------------------------------------------------------------------------------------- */
/*              REGISTRO DE PROVEEDORES CONTRA EL BACKEND (Portal PROGEN)                */
/* ------------------------------------------------------------------------------------- */
/*
  Contrato: portal-progen-backend/docs/zona-proveedores-api.md
  GET /formulario → POST / → por archivo: POST /:numero/adjuntos →
  PUT .../archivo → POST .../confirmar → POST /:numero/enviar.
*/

/* Catálogo de GET /formulario: listas, contactos, documentos y límites. */
let catalogo = null;
let tokenFormulario = null;
let tokenFormularioEn = 0;

/* Borrador creado en este envío ({ numero, token, datos }), para reintentar sin duplicarlo. */
let envio = null;
let enviando = false;

/* El token del formulario dura 4 h; se renueva antes de que venza. */
const RENOVAR_TOKEN_MS = 3.5 * 60 * 60 * 1000;
/* El backend rechaza un token usado antes de 3 s (así detecta bots). */
const TOKEN_ESPERA_MINIMA_MS = 3000;
/* La confirmación (y la IA) tiene un límite por IP por minuto: tras un 429 se espera
   la ventana y se reintenta sólo la confirmación, hasta estas veces. */
const LIMITE_ESPERA_MS = 60 * 1000;
const LIMITE_REINTENTOS = 3;

class ErrorApi extends Error {
  constructor(status, mensaje, detalles, reintentarEnMs) {
    super(mensaje);
    this.status = status;
    this.detalles = detalles;
    this.reintentarEnMs = reintentarEnMs;
  }
}

function pausa(ms) {
  return new Promise(function (resolver) {
    setTimeout(resolver, ms);
  });
}

/** Llama la API. `registro: true` agrega X-Registro-Token; `archivo` va como cuerpo crudo. */
async function llamarApi(ruta, opciones) {
  opciones = opciones || {};
  const headers = {};
  let body;
  if (opciones.archivo) {
    headers["Content-Type"] = opciones.archivo.type;
    body = opciones.archivo;
  } else if (opciones.body) {
    headers["Content-Type"] = "application/json";
    body = JSON.stringify(opciones.body);
  }
  if (opciones.registro) headers["X-Registro-Token"] = envio.token;

  let respuesta;
  try {
    respuesta = await fetch(ZONA_PROVEEDORES_API_URL + ruta, {
      method: opciones.method || "GET",
      headers: headers,
      body: body,
    });
  } catch (error) {
    throw new ErrorApi(0, "No hay conexión con el servidor. Intenta de nuevo.");
  }
  const datos = respuesta.status === 204 ? {} : await respuesta.json().catch(() => ({}));
  if (!respuesta.ok) {
    // Retry-After sólo se puede leer si el CORS del backend lo expone; si no, se usa LIMITE_ESPERA_MS.
    const reintentarEn = Number(respuesta.headers.get("Retry-After"));
    throw new ErrorApi(
      respuesta.status,
      datos.message || "Algo salió mal (" + respuesta.status + "). Intenta de nuevo.",
      datos.details,
      reintentarEn > 0 ? reintentarEn * 1000 : null,
    );
  }
  return datos;
}

/* ------------------------------  Catálogo del formulario  ----------------------------- */

/** Reemplaza las opciones de un select (deja la primera, "Selecciona…"). Acepta textos o { valor, texto }. */
function llenarSelect(select, opciones) {
  const anterior = select.value;
  while (select.options.length > 1) select.remove(1);
  opciones.forEach(function (o) {
    const valor = typeof o === "string" ? o : o.valor;
    select.appendChild(new Option(typeof o === "string" ? o : o.texto, valor));
  });
  select.value = anterior;
  if (select.selectedIndex < 0) select.selectedIndex = 0;
  /* Los selects de pocas opciones se muestran como selector segmentado */
  if (select.hasAttribute("data-segmentado")) pintarSegmentado(select);
}

async function cargarCatalogo() {
  const aviso = document.getElementById("errorCatalogo");
  aviso.style.display = "none";
  document.getElementById("boton").disabled = true;
  try {
    catalogo = await llamarApi("/formulario");
  } catch (error) {
    document.getElementById("errorCatalogoTexto").textContent = "No se pudo cargar el formulario: " + error.message;
    aviso.style.display = "";
    return;
  }
  tokenFormulario = catalogo.token;
  tokenFormularioEn = Date.now();

  llenarSelect(document.getElementById("t_registro"), catalogo.tiposRegistro);
  llenarSelect(document.getElementById("t_empresa"), catalogo.tiposEmpresa);
  llenarSelect(document.getElementById("t_identificacion"), catalogo.tiposIdentificacion);
  llenarSelect(document.getElementById("moneda"), catalogo.monedas);
  llenarSelect(document.getElementById("tipoactividad"), catalogo.tiposActividad);
  [
    ["condicionPagoNacional", catalogo.condicionesPago.nacional],
    ["condicionPago", catalogo.condicionesPago.exterior],
  ].forEach(function (par) {
    llenarSelect(
      document.getElementById(par[0]),
      par[1].map(function (c) {
        return { valor: c.id, texto: c.texto };
      }),
    );
  });
  document.getElementById("textoAutorizacion").textContent = catalogo.autorizacionDatos.texto;

  configurarInputsDeArchivo();
  actualizarCondicionPago();
  actualizarContactoProgen();
  actualizarDocumentos();
  document.getElementById("boton").disabled = false;
}

/** Un token del formulario crea un solo registro: para otro registro se pide uno nuevo. */
async function renovarToken() {
  const nuevo = await llamarApi("/formulario");
  tokenFormulario = nuevo.token;
  tokenFormularioEn = Date.now();
}

/* -------------------------------------  Mensajes  ------------------------------------- */
/*
  En la página, sin ventanas: el progreso va en #estadoEnvio (role="status"), junto al
  botón, y los errores en #alertaEnvio (role="alert"), arriba del formulario. Siempre con
  el `message` del backend.
*/

const ICONO_ALERTA = {
  aviso:
    '<svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#9A5B00" stroke-width="2" stroke-linecap="round"><path d="M12 3l10 18H2z"></path><path d="M12 10v5M12 18h.01"></path></svg>',
  error:
    '<svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#B42318" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="9.5"></circle><path d="M9 9l6 6M15 9l-6 6"></path></svg>',
};

function sinMovimiento() {
  return window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/** Línea de progreso junto al botón. Vacía = se muestra la nota de ayuda. */
function pintarEstadoEnvio(texto) {
  const estado = document.getElementById("estadoEnvio");
  estado.innerHTML = "";
  estado.closest(".envio").classList.toggle("trabajando", !!texto);
  if (!texto) return;
  const spinner = document.createElement("span");
  spinner.className = "spinner spinner-sm";
  spinner.setAttribute("aria-hidden", "true");
  estado.appendChild(spinner);
  estado.appendChild(document.createTextNode(texto));
}

/**
 * Alerta arriba del formulario. `variante`: "aviso" (ámbar, faltantes) o "error" (rojo).
 * `opciones.frase`: una línea que dice qué hacer. `opciones.recargar`: botón para recargar.
 */
function mostrarAlerta(variante, titulo, lista, opciones) {
  opciones = opciones || {};
  const alerta = document.getElementById("alertaEnvio");
  alerta.className = "alerta alerta--" + variante;
  alerta.innerHTML = ICONO_ALERTA[variante];
  const cuerpo = document.createElement("div");
  cuerpo.className = "alerta-cuerpo";
  const p = document.createElement("p");
  p.className = "alerta-titulo";
  p.textContent = titulo;
  cuerpo.appendChild(p);
  if (opciones.frase) {
    const frase = document.createElement("p");
    frase.className = "alerta-texto";
    frase.textContent = opciones.frase;
    cuerpo.appendChild(frase);
  }
  if (lista && lista.length) {
    const ul = document.createElement("ul");
    ul.className = "alerta-lista";
    lista.forEach(function (item) {
      const li = document.createElement("li");
      li.textContent = item;
      ul.appendChild(li);
    });
    cuerpo.appendChild(ul);
  }
  if (opciones.recargar) {
    const boton = document.createElement("button");
    boton.type = "button";
    boton.className = "btn-secundario";
    boton.textContent = "Recargar formulario";
    boton.addEventListener("click", function () {
      location.reload();
    });
    cuerpo.appendChild(boton);
  }
  alerta.appendChild(cuerpo);
  alerta.style.display = "";
  irAPasoConError();
  alerta.scrollIntoView({ block: "start", behavior: sinMovimiento() ? "auto" : "smooth" });
}

function ocultarAlerta() {
  const alerta = document.getElementById("alertaEnvio");
  alerta.style.display = "none";
  alerta.innerHTML = "";
}

/** `tipo`: "cargando" (línea de progreso), "aviso" o "error" (alerta). `titulo` ya no se usa. */
function mostrarMensaje(tipo, titulo, texto, lista, opciones) {
  if (tipo === "cargando") {
    pintarEstadoEnvio(texto);
    return;
  }
  pintarEstadoEnvio("");
  mostrarAlerta(tipo === "aviso" ? "aviso" : "error", texto, lista, opciones);
}

function mostrarError(texto, lista, opciones) {
  mostrarMensaje("error", "", texto, lista, opciones);
}

/** "a, b y c" */
function enumerar(nombres) {
  if (nombres.length <= 1) return nombres.join("");
  return nombres.slice(0, -1).join(", ") + " y " + nombres[nombres.length - 1];
}

/** Alerta ámbar con los documentos obligatorios que faltan (revisión del navegador o 409 de /enviar). */
function mostrarFaltantes(titulo, categorias) {
  mostrarMensaje("aviso", "", titulo, null, {
    frase:
      enumerar(categorias.map(etiquetaDocumento)) +
      (categorias.length === 1 ? ". Complétalo" : ". Complétalos") +
      " abajo y pulsa Enviar solicitud otra vez.",
  });
}

function cerrarMensaje() {
  pintarEstadoEnvio("");
}

/* ---------------------------------  Modo subida  ------------------------------------- */
/* Tras crear el borrador, la página muestra sólo los documentos y su estado (diseño 2).
   «Corregir mis datos» vuelve al formulario completo sin perder lo que ya se subió.      */

function enModoSubida() {
  return document.getElementById("contenido").classList.contains("subiendo");
}

function pintarCabeceraSubida(subiendo) {
  document.getElementById("solicitudCreada").textContent = envio ? "Solicitud " + envio.numero + " creada" : "";
  document.getElementById("tituloSubida").textContent = subiendo
    ? "Estamos subiendo tus documentos"
    : "Falta un paso para enviar tu solicitud";
  document.getElementById("textoSubida").textContent = subiendo
    ? "No cierres esta página. Los que tienen revisión automática tardan unos segundos cada uno."
    : "Revisa los documentos marcados y pulsa Enviar solicitud otra vez. Lo que ya subiste queda guardado.";
}

function entrarModoSubida() {
  pintarCabeceraSubida(true);
  if (enModoSubida()) return;
  document.getElementById("contenido").classList.add("subiendo");
  document.getElementById("cabeceraSubida").style.display = "";
  actualizarDocumentos();
  window.scrollTo(0, 0);
  document.getElementById("tituloSubida").focus({ preventScroll: true });
}

function salirModoSubida() {
  if (enviando) return;
  document.getElementById("contenido").classList.remove("subiendo");
  document.getElementById("cabeceraSubida").style.display = "none";
  /* Vuelve al paso con el campo que marcó el backend, o al primero */
  const conError = pasoConError();
  ocultarAlerta();
  actualizarDocumentos();
  irAPaso(conError >= 0 ? conError : 0);
}

function mostrarConfirmacion(numero) {
  cerrarMensaje();
  document.getElementById("cabeceraSubida").style.display = "none";
  document.getElementById("contenido").style.display = "none";
  document.getElementById("numeroRegistro").textContent = numero;
  document.getElementById("confirmacion").style.display = "";
  window.scrollTo(0, 0);
}

/* ------------------------------------  Envío  --------------------------------------- */

/** Cuerpo de POST /: sólo los campos que el contrato pide para el caso. */
function datosRegistro() {
  const datos = {
    token: tokenFormulario,
    sitioWeb: document.getElementById("sitioWeb").value,
    aceptaTratamientoDatos: document.getElementById("aceptaTratamientoDatos").checked,
    tipoRegistro: valorCampo("tipoRegistro"),
    tipoEmpresa: valorCampo("tipoEmpresa"),
    pais: valorCampo("pais"),
    ciudad: valorCampo("ciudad"),
    nombre: valorCampo("nombre"),
    contactoNombre: valorCampo("contactoNombre"),
    contactoTelefono: valorCampo("contactoTelefono"),
    contactoCorreo: valorCampo("contactoCorreo"),
  };
  if (esExterior()) {
    datos.direccion = valorCampo("direccion");
    datos.contactoCargo = valorCampo("contactoCargo");
    datos.moneda = valorCampo("moneda");
    datos.tipoActividad = valorCampo("tipoActividad");
  } else {
    datos.tipoIdentificacion = valorCampo("tipoIdentificacion");
    datos.numeroIdentificacion = valorCampo("numeroIdentificacion");
    if (datos.tipoIdentificacion === "NIT") datos.digitoVerificacion = valorCampo("digitoVerificacion");
  }
  if (esInscripcion()) datos.condicionPagoId = valorCampo("condicionPagoId");
  if (!esTaller()) datos.contactoProgenId = valorCampo("contactoProgenId");
  return datos;
}

/** Crea el borrador, o reusa el de un intento anterior si los datos no cambiaron. */
async function crearBorrador() {
  const datos = datosRegistro();
  const huella = JSON.stringify(Object.assign({}, datos, { token: null }));
  if (envio && envio.datos === huella) return;
  if (envio || Date.now() - tokenFormularioEn > RENOVAR_TOKEN_MS) {
    // Cambiaron los datos tras un intento fallido: es otro registro. El borrador anterior lo borra el backend.
    await renovarToken();
    datos.token = tokenFormulario;
    Object.keys(estadoArchivos).forEach(function (nombre) {
      estadoArchivos[nombre].subido = null;
      estadoArchivos[nombre].pendiente = null;
    });
  }
  const espera = TOKEN_ESPERA_MINIMA_MS - (Date.now() - tokenFormularioEn);
  if (espera > 0) await pausa(espera);
  // 201 crea el borrador; 200 es un reintento con el mismo token y devuelve el mismo borrador.
  const r = await llamarApi("/", { method: "POST", body: datos });
  envio = { numero: r.numero, token: r.token, datos: huella };
}

/** Quita del borrador un adjunto que quedó a medias, para no ocupar cupo. Si ya no existe, no importa. */
function descartarAdjunto(adjuntoId) {
  llamarApi("/" + envio.numero + "/adjuntos/" + adjuntoId, { method: "DELETE", registro: true }).catch(function () {});
}

/** La IA rechazó el archivo: 400 de /confirmar con el detalle de las reglas. El backend ya lo borró. */
function esRechazoIa(error) {
  const d = error.detalles;
  return error.status === 400 && !!d && !Array.isArray(d) && (!!d.reglas || d.field === "archivo");
}

/** POST .../confirmar; ante un 429 espera la ventana del límite (con cuenta regresiva) y reintenta. */
async function confirmarConEspera(input, adjuntoId, avisar) {
  const ruta = "/" + envio.numero + "/adjuntos/" + adjuntoId + "/confirmar";
  for (let intento = 0; ; intento++) {
    pintarEstado(input, usaIa(input) ? "verificando" : "subiendo");
    avisar(usaIa(input) ? "Verificando con IA" : "Confirmando");
    try {
      return await llamarApi(ruta, { method: "POST", registro: true });
    } catch (error) {
      if (error.status !== 429 || intento >= LIMITE_REINTENTOS) throw error;
      for (let s = Math.ceil((error.reintentarEnMs || LIMITE_ESPERA_MS) / 1000); s > 0; s--) {
        pintarEstado(input, "esperando", String(s));
        avisar("Esperando para verificar");
        await pausa(1000);
      }
    }
  }
}

/**
 * Registra el archivo, lo sube (al backend o directo a S3) y lo confirma. Si ya
 * estaba subido sin confirmar (p. ej. tras un 429), sólo reintenta la confirmación.
 * `avisar(fase, detalle)` muestra el progreso; un rechazo de la IA lanza `error.rechazoIa`.
 */
async function subirDocumento(input, avisar) {
  avisar = avisar || function () {};
  const estado = estadoArchivos[input.name];
  const file = input.files[0];
  if (estado.subido && estado.subido.archivo === file) return;

  if (!estado.pendiente || estado.pendiente.archivo !== file) {
    if (estado.pendiente) descartarAdjunto(estado.pendiente.adjuntoId);
    estado.pendiente = null;
    const pedido = {
      categoria: categoriaPorCampo[input.name],
      nombre: file.name,
      tipoContenido: file.type,
      tamano: file.size,
    };
    if (estado.subido) pedido.reemplazaId = estado.subido.adjuntoId;

    pintarEstado(input, "subiendo");
    avisar("Subiendo");
    const ruta = "/" + envio.numero + "/adjuntos";
    const subida = await llamarApi(ruta, { method: "POST", body: pedido, registro: true });
    try {
      if (SUBIDA_POR_BACKEND) {
        await llamarApi(ruta + "/" + subida.adjuntoId + "/archivo", { method: "PUT", archivo: file, registro: true });
      } else {
        let respuesta;
        try {
          respuesta = await fetch(subida.url, { method: subida.metodo, headers: subida.encabezados, body: file });
        } catch (error) {
          respuesta = null;
        }
        if (!respuesta || !respuesta.ok)
          throw new ErrorApi(respuesta ? respuesta.status : 0, "No se pudo subir el archivo. Intenta de nuevo.");
      }
    } catch (error) {
      descartarAdjunto(subida.adjuntoId);
      throw error;
    }
    estado.pendiente = { archivo: file, adjuntoId: subida.adjuntoId };
  }

  const adjuntoId = estado.pendiente.adjuntoId;
  let confirmado;
  try {
    confirmado = await confirmarConEspera(input, adjuntoId, avisar);
  } catch (error) {
    // Sin conexión, 429 agotado o falla del servidor: el archivo ya está arriba; se reintenta sólo la confirmación.
    if (error.status === 0 || error.status === 429 || error.status >= 500) throw error;
    estado.pendiente = null;
    // Un 400 de /confirmar ya borró el archivo (no coincide o lo rechazó la IA); otro error lo deja a medias.
    if (error.status !== 400) descartarAdjunto(adjuntoId);
    error.rechazoIa = esRechazoIa(error);
    throw error;
  }
  estado.pendiente = null;
  estado.subido = { archivo: file, adjuntoId: adjuntoId, validacionIa: confirmado.validacionIa || null };
}

function bloquearEnvio(bloquear) {
  enviando = bloquear;
  document.getElementById("boton").disabled = bloquear;
}

async function submitForm() {
  if (enviando || !catalogo) return;
  ocultarAlerta();
  if (!validaciones()) return;
  bloquearEnvio(true);
  let documentoActual = null;
  let enviado = null;
  try {
    mostrarMensaje("cargando", "", "Creando la solicitud…");
    await crearBorrador();
    entrarModoSubida();
    pintarExpediente();

    const pendientes = inputsDelCaso().filter(function (input) {
      const estado = estadoArchivos[input.name];
      return input.files[0] && !(estado.subido && estado.subido.archivo === input.files[0]);
    });
    // Un rechazo de la IA no detiene los demás archivos: queda marcado en su fila y se sigue.
    const rechazados = [];
    for (let i = 0; i < pendientes.length; i++) {
      documentoActual = pendientes[i];
      const etiqueta = documentoDe(documentoActual).label;
      const avisar = function (fase) {
        mostrarMensaje("cargando", "", fase + " " + (i + 1) + " de " + pendientes.length + ": " + etiqueta + "…");
      };
      try {
        await subirDocumento(documentoActual, avisar);
        pintarEstado(documentoActual, "listo");
      } catch (error) {
        if (!error.rechazoIa) throw error;
        rechazarArchivo(documentoActual, error.message);
        rechazados.push(etiqueta + ": " + error.message);
      }
    }
    documentoActual = null;
    if (rechazados.length) {
      mostrarError(
        rechazados.length === 1
          ? "Un documento no pasó la revisión automática"
          : rechazados.length + " documentos no pasaron la revisión automática",
        rechazados,
        { frase: "Elige otro archivo para cada uno y pulsa Enviar solicitud otra vez." },
      );
      return;
    }

    mostrarMensaje("cargando", "", "Enviando la solicitud…");
    enviado = await llamarApi("/" + envio.numero + "/enviar", { method: "POST", registro: true });
    mostrarConfirmacion(enviado.numero);
  } catch (error) {
    manejarErrorEnvio(error, documentoActual);
  } finally {
    bloquearEnvio(false);
    cerrarMensaje();
    if (!enviado && enModoSubida()) pintarCabeceraSubida(false);
  }
}

/** Vuelve a subir sólo ese archivo, sobre el mismo borrador. */
async function reintentarArchivo(input) {
  if (enviando) return;
  if (!envio || !input.files[0]) return submitForm();
  ocultarAlerta();
  bloquearEnvio(true);
  if (enModoSubida()) pintarCabeceraSubida(true);
  const etiqueta = documentoDe(input).label;
  try {
    await subirDocumento(input, function (fase) {
      mostrarMensaje("cargando", "", fase + ": " + etiqueta + "…");
    });
    pintarEstado(input, "listo");
  } catch (error) {
    if (error.rechazoIa) {
      rechazarArchivo(input, error.message);
      mostrarError("«" + etiqueta + "» no pasó la revisión automática", [error.message], {
        frase: "Elige otro archivo para ese documento y pulsa Enviar solicitud otra vez.",
      });
    } else manejarErrorEnvio(error, input);
  } finally {
    bloquearEnvio(false);
    cerrarMensaje();
    if (enModoSubida()) pintarCabeceraSubida(false);
  }
}

function manejarErrorEnvio(error, documentoActual) {
  console.error("Error en el envío del registro:", error);
  const detalles = error.detalles;

  // El token del registro venció o el borrador ya no existe: el próximo intento lo recupera o crea otro.
  if (error.status === 404) envio = null;

  // Falló la subida de un archivo: se reintenta sólo ese, sin volver a crear el registro.
  if (documentoActual) {
    pintarEstado(documentoActual, "error", error.message);
    if (error.status !== 404) {
      mostrarError("No se pudo subir «" + documentoDe(documentoActual).label + "»", null, {
        frase: error.message + " Tu solicitud sigue guardada: usa Reintentar en ese documento.",
      });
      return;
    }
  }

  // El token del formulario venció: hay que recargar la página.
  if (error.status === 400 && /venci/i.test(error.message)) {
    mostrarError(error.message, null, { recargar: true });
    return;
  }

  // Documentos faltantes: se marcan para subirlos y volver a enviar.
  if (error.status === 409 && detalles && Array.isArray(detalles.faltantes)) {
    marcarFaltantes(detalles.faltantes);
    mostrarFaltantes(error.message, detalles.faltantes);
    return;
  }

  // Errores de un campo: `details` es [{ field, message }] (validación) o { field } (regla del backend).
  if (detalles) {
    const lista = Array.isArray(detalles) ? detalles : [Object.assign({ message: error.message }, detalles)];
    const mensajes = [];
    lista.forEach(function (d) {
      if (!d) return;
      if (d.field) marcarCampo(d.field, d.message || error.message);
      if (d.message && d.message !== error.message && !mensajes.includes(d.message)) mensajes.push(d.message);
    });
    mostrarError(error.message, mensajes, {
      frase: enModoSubida() ? "Pulsa «Corregir mis datos» para revisar los campos marcados." : "",
    });
    return;
  }

  mostrarError(error.message);
}

$(document).ready(cargarCatalogo);

/* ------------------------------------------------------------------------------------- */
/*                                  CARGUE DE ARCHIVOS                                   */
/* ------------------------------------------------------------------------------------- */
/*
  Los inputs de archivo conservan su `name`. Cada `documentos[i].camposFormulario`
  de GET /formulario dice qué inputs van a esa categoría, y `documentosPorCaso`
  qué categorías son requeridas u opcionales en cada caso. Nada de eso está fijo aquí.
*/

/* Dónde está cada grupo de inputs en el HTML (sólo diseño, no reglas). */
const CONTENEDOR_POR_TIPO_EMPRESA = {
  "Persona Natural": "Persona_Natural",
  "Persona Jurídica": "Persona_Juridica",
  "Taller de Servicio/Mecánico aliado": "Taller_Servicio",
};

/*
  Por `name` de input: { subido, pendiente, estado, mensaje }.
  - subido: { archivo, adjuntoId, validacionIa } ya confirmado en el borrador.
  - pendiente: { archivo, adjuntoId } ya subido pero sin confirmar (p. ej. tras un 429),
    para reintentar sólo la confirmación.
*/
const estadoArchivos = {};
let categoriaPorCampo = {};
let inputsConfigurados = false;

function inputsDeArchivo() {
  return Array.from(document.querySelectorAll("#formulario input[type=file]"));
}

/** Lee el mapeo input → categoría del catálogo y conecta los inputs (una sola vez). */
function configurarInputsDeArchivo() {
  categoriaPorCampo = {};
  catalogo.documentos.forEach(function (d) {
    d.camposFormulario.forEach(function (campo) {
      categoriaPorCampo[campo] = d.id;
    });
  });
  if (inputsConfigurados) return;
  inputsConfigurados = true;
  inputsDeArchivo().forEach(function (input) {
    estadoArchivos[input.name] = { subido: null, pendiente: null, estado: "", mensaje: "" };
    input.addEventListener("change", function () {
      archivoOnchange(input);
    });
  });
}

function documentoDe(input) {
  const id = categoriaPorCampo[input.name];
  return catalogo.documentos.find(function (d) {
    return d.id === id;
  });
}

function etiquetaDocumento(id) {
  const documento = catalogo.documentos.find(function (d) {
    return d.id === id;
  });
  return documento ? documento.label : id;
}

/** El caso de `documentosPorCaso` según país y tipo de empresa, o null si faltan datos. */
function casoActual() {
  if (!catalogo || !document.getElementById("pais").value) return null;
  const exterior = esExterior();
  const tipoEmpresa = document.getElementById("t_empresa").value;
  if (!exterior && !tipoEmpresa) return null;
  return (
    catalogo.documentosPorCaso.find(function (caso) {
      return exterior
        ? caso.tipoProveedor === "Exterior"
        : caso.tipoProveedor === "Nacional" && caso.tipoEmpresa === tipoEmpresa;
    }) || null
  );
}

/** Lo que revisa la IA en el caso actual: { categoria: "texto del requisito" }. */
function requisitosIa() {
  const caso = casoActual();
  return (caso && caso.validacionIa) || {};
}

function usaIa(input) {
  return Object.prototype.hasOwnProperty.call(requisitosIa(), categoriaPorCampo[input.name]);
}

function tiposParaIa() {
  return catalogo.adjuntos.tiposParaIa || catalogo.adjuntos.tiposPermitidos;
}

/* Iconos de trazo (decorativos: el texto de al lado dice lo mismo) */
const ICONO_ESCUDO =
  '<svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#2B3A9E" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3l7 3v5c0 4.5-3 8.5-7 10-4-1.5-7-5.5-7-10V6z"></path><path d="M9 12l2 2 4-4"></path></svg>';
const ICONO_PENDIENTE =
  '<svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#9AA6F0" stroke-width="2"><circle cx="12" cy="12" r="9"></circle></svg>';
const ICONO_LISTO =
  '<svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#7FE0B0" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"></circle><path d="M8 12.5l2.7 2.7L16 10"></path></svg>';
const ICONO_PROBLEMA =
  '<svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#FFB4A8" stroke-width="2.2" stroke-linecap="round"><circle cx="12" cy="12" r="9"></circle><path d="M12 7.5v5.5M12 16.5h.01"></path></svg>';

/** La fila (.doc) de un input de archivo. */
function filaDe(input) {
  return input.closest(".doc");
}

/** "El NIT debe…" → "el NIT debe…", para leerse tras "Revisión automática:". No toca siglas. */
function continuarFrase(texto) {
  return /^[A-ZÁÉÍÓÚÑ][a-záéíóúñ]/.test(texto) ? texto.charAt(0).toLowerCase() + texto.slice(1) : texto;
}

/** Texto del requisito de la IA debajo del nombre (o nada si el documento no pasa por la IA). */
function pintarRequisitoIa(input, texto) {
  const info = filaDe(input).querySelector(".doc-info");
  let nota = info.querySelector(".requisito-ia");
  if (!texto) {
    if (nota) nota.remove();
    return;
  }
  if (!nota) {
    nota = document.createElement("p");
    nota.className = "requisito-ia";
    nota.innerHTML = ICONO_ESCUDO + "<span></span>";
    info.appendChild(nota);
  }
  nota.querySelector("span").textContent = "Revisión automática: " + continuarFrase(texto);
}

function megasMaximos() {
  return Math.round(catalogo.adjuntos.tamanoMaximoBytes / (1024 * 1024));
}

/** Formatos y tamaño permitidos debajo del input. */
function textoFormatos(conIa) {
  return (conIa ? "PDF, PNG, JPG o WEBP" : "PDF, imagen, Word o Excel") + ". Hasta " + megasMaximos() + " MB.";
}

/** Introducción de la sección Documentos según el caso. */
function pintarTextoDocumentos(caso) {
  let texto;
  if (!caso) texto = "Elige el país y el tipo de empresa para ver los documentos que te pedimos.";
  else if (esExterior())
    texto =
      "Para proveedores del exterior todos los documentos son opcionales, pero ayudan a que Finanzas apruebe más rápido.";
  else if (Object.keys(caso.validacionIa || {}).length)
    texto =
      "Los documentos con revisión automática se verifican al subirlos y tardan unos segundos. Si uno no pasa, te decimos por qué y subes otro.";
  else texto = "Adjunta los documentos obligatorios de tu tipo de empresa.";
  document.getElementById("textoDocumentos").textContent = texto;
}

function contenedorDelCaso() {
  if (esExterior()) return document.getElementById("archivosExterior");
  const id = CONTENEDOR_POR_TIPO_EMPRESA[document.getElementById("t_empresa").value];
  return id ? document.getElementById(id) : null;
}

/** Los inputs que aplican al caso actual (en su contenedor y con categoría requerida u opcional). */
function inputsDelCaso() {
  const caso = casoActual();
  const contenedor = contenedorDelCaso();
  if (!caso || !contenedor) return [];
  const aplica = caso.requeridos.concat(caso.opcionales);
  return inputsDeArchivo().filter(function (input) {
    return contenedor.contains(input) && aplica.includes(categoriaPorCampo[input.name]);
  });
}

/** Muestra sólo los documentos del caso y marca como obligatorios los `requeridos`. */
function actualizarDocumentos() {
  const caso = casoActual();
  const tipoEmpresa = document.getElementById("t_empresa").value;
  Object.keys(CONTENEDOR_POR_TIPO_EMPRESA).forEach(function (tipo) {
    document.getElementById(CONTENEDOR_POR_TIPO_EMPRESA[tipo]).style.display =
      !esExterior() && tipo === tipoEmpresa ? "" : "none";
  });
  document.getElementById("archivosExterior").style.display = esExterior() ? "" : "none";
  pintarTextoDocumentos(caso);
  if (!catalogo) return;

  const activos = inputsDelCaso();
  const requisitos = requisitosIa();
  inputsDeArchivo().forEach(function (input) {
    const activo = activos.includes(input);
    const requisito = activo ? requisitos[categoriaPorCampo[input.name]] : undefined;
    const fila = filaDe(input);
    const documento = documentoDe(input);
    fila.style.display = activo ? "" : "none";
    input.required = activo && caso.requeridos.includes(categoriaPorCampo[input.name]);
    /* El nombre visible es el `label` del catálogo, no el texto del HTML */
    if (documento) fila.querySelector(".doc-nombre").textContent = documento.label;
    /* Los documentos que revisa la IA sólo se aceptan en PDF o imagen */
    if (requisito !== undefined) input.accept = tiposParaIa().join(",");
    else input.removeAttribute("accept");
    fila.querySelector(".doc-formatos").textContent = textoFormatos(requisito !== undefined);
    pintarRequisitoIa(input, requisito);
    pintarEstado(input);
  });
  pintarExpediente();
}

/* ------------------------------  Selección de archivos  ------------------------------- */

/** Tamaño y tipo contra `adjuntos` del catálogo. El backend lo vuelve a revisar. */
function problemaConArchivo(file, input) {
  const limites = catalogo.adjuntos;
  const tipo = (file.type || "").toLowerCase();
  if (file.size === 0) return "El archivo está vacío.";
  if (file.size > limites.tamanoMaximoBytes) {
    return "El archivo supera los " + megasMaximos() + " MB.";
  }
  if (!limites.tiposPermitidos.includes(tipo)) {
    return "Sólo se permiten PDF, imágenes y documentos de Word o Excel.";
  }
  if (usaIa(input) && !tiposParaIa().includes(tipo)) {
    return "Este documento se verifica con IA: súbelo en PDF o imagen (PNG, JPG o WEBP).";
  }
  return null;
}

function archivoOnchange(input) {
  const file = input.files[0];
  if (!file) {
    if (estadoArchivos[input.name].subido) quitarArchivo(input);
    else pintarEstado(input, "");
    return;
  }
  const problema = problemaConArchivo(file, input);
  if (problema) {
    input.value = "";
    pintarEstado(input, "invalido", problema);
    return;
  }
  pintarEstado(input, "");
}

/** Quita el archivo; si ya estaba en el borrador, lo borra con DELETE /:numero/adjuntos/:adjuntoId. */
async function quitarArchivo(input) {
  const estado = estadoArchivos[input.name];
  if (estado.subido && envio) {
    if (enviando) return;
    pintarEstado(input, "subiendo", "Quitando…");
    try {
      await llamarApi("/" + envio.numero + "/adjuntos/" + estado.subido.adjuntoId, {
        method: "DELETE",
        registro: true,
      });
    } catch (error) {
      if (error.status !== 404) {
        pintarEstado(input, "error", error.message);
        return;
      }
    }
  }
  estado.subido = null;
  input.value = "";
  pintarEstado(input, "");
}

/** La IA rechazó el archivo (el backend ya lo borró): se pide otro sin tocar los demás. */
function rechazarArchivo(input, mensaje) {
  const estado = estadoArchivos[input.name];
  const file = input.files[0];
  /* Se guarda el nombre para mostrar «archivo.jpg, ya no está guardado» */
  if (file) estado.ultimoArchivo = { nombre: file.name, tamano: file.size };
  estado.pendiente = null;
  input.value = "";
  pintarEstado(input, "rechazado", mensaje);
}

/* ------------------------------  Estado de cada archivo  ------------------------------ */

function boton(clase, texto, accion) {
  const b = document.createElement("button");
  b.type = "button";
  b.className = clase;
  b.textContent = texto;
  b.addEventListener("click", accion);
  return b;
}

/* Iconos de estado (diseño 2): trazo de 24 px, siempre acompañados de texto */
const ICONOS_ESTADO = {
  subido:
    '<svg aria-hidden="true" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#1D7A4E" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9.5"></circle><path d="M8 12.5l2.7 2.7L16 10"></path></svg>',
  verificado:
    '<svg aria-hidden="true" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#1D7A4E" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2.5l8 3.2v5.6c0 5-3.3 9.2-8 10.7-4.7-1.5-8-5.7-8-10.7V5.7z"></path><path d="M8.5 12l2.5 2.5 4.5-4.5"></path></svg>',
  finanzas:
    '<svg aria-hidden="true" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#5A6478" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2.5l8 3.2v5.6c0 5-3.3 9.2-8 10.7-4.7-1.5-8-5.7-8-10.7V5.7z"></path><path d="M9 12h6"></path></svg>',
  cargando:
    '<svg class="spin" aria-hidden="true" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#2B3A9E" stroke-width="2.4" stroke-linecap="round"><path d="M12 3a9 9 0 1 1-9 9"></path></svg>',
  rechazado:
    '<svg aria-hidden="true" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#B42318" stroke-width="2.2" stroke-linecap="round"><circle cx="12" cy="12" r="9.5"></circle><path d="M9 9l6 6M15 9l-6 6"></path></svg>',
  esperando:
    '<svg aria-hidden="true" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#9A5B00" stroke-width="2.2" stroke-linecap="round"><circle cx="12" cy="12" r="9.5"></circle><path d="M12 7v5l3 2"></path></svg>',
  error:
    '<svg aria-hidden="true" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#B42318" stroke-width="2.2" stroke-linecap="round"><path d="M4 16.5A4.5 4.5 0 0 1 7 8.3 6 6 0 0 1 18.5 10 4 4 0 0 1 19 18H7"></path><path d="M3 3l18 18"></path></svg>',
  faltante:
    '<svg aria-hidden="true" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#9A5B00" stroke-width="2.2" stroke-linecap="round"><path d="M12 3l10 18H2z"></path><path d="M12 10v5M12 18h.01"></path></svg>',
  pendiente:
    '<svg aria-hidden="true" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#B9C1CF" stroke-width="2.2"><circle cx="12" cy="12" r="9.5"></circle></svg>',
};

/** Estado final de un documento ya confirmado: Verificado, Lo revisa Finanzas o Subido. */
function estadoListo(guardado) {
  const ia = guardado.subido && guardado.subido.validacionIa;
  if (ia && ia.estado === "valido") return "Verificado";
  /* "sin_validar": la IA no respondió; no es un error, Finanzas lo revisa */
  if (ia && ia.estado === "sin_validar") return "Lo revisa Finanzas";
  return "Subido";
}

/** El archivo del documento: el elegido, el ya subido o el último que rechazó la IA. */
function archivoDe(input) {
  const guardado = estadoArchivos[input.name];
  const file = (input.files && input.files[0]) || (guardado.subido && guardado.subido.archivo);
  if (file) return { nombre: file.name, tamano: file.size };
  return guardado.estado === "rechazado" ? guardado.ultimoArchivo || null : null;
}

/** 1258291 → "1,2 MB"; 389120 → "380 KB". */
function tamanoLegible(bytes) {
  if (bytes < 1024 * 1024) return Math.max(1, Math.round(bytes / 1024)) + " KB";
  return (bytes / (1024 * 1024)).toFixed(1).replace(".", ",") + " MB";
}

function minutosSegundos(segundos) {
  return Math.floor(segundos / 60) + ":" + String(segundos % 60).padStart(2, "0");
}

/** { icono, texto, clase } del estado de un documento. */
function vistaEstado(input, guardado) {
  switch (guardado.estado) {
    case "subiendo":
      return { icono: "cargando", texto: guardado.mensaje || "Subiendo…", clase: "cargando" };
    case "verificando":
      return { icono: "cargando", texto: "Verificando con IA…", clase: "cargando" };
    case "esperando":
      return {
        icono: "esperando",
        texto: "Seguimos en " + minutosSegundos(Number(guardado.mensaje) || 0),
        clase: "esperando",
      };
    case "listo": {
      const texto = estadoListo(guardado);
      if (texto === "Verificado") return { icono: "verificado", texto: texto, clase: "ok" };
      if (texto === "Lo revisa Finanzas") return { icono: "finanzas", texto: texto, clase: "finanzas" };
      return { icono: "subido", texto: texto, clase: "ok" };
    }
    case "rechazado":
      return { icono: "rechazado", texto: "No pasó la revisión", clase: "error" };
    case "invalido":
      return { icono: "rechazado", texto: "No se puede usar este archivo", clase: "error" };
    case "error":
      return { icono: "error", texto: "No se pudo subir", clase: "error" };
    case "faltante":
      return { icono: "faltante", texto: "Falta este documento", clase: "aviso" };
  }
  if (archivoDe(input)) return { icono: "pendiente", texto: "Por subir", clase: "pendiente" };
  return { icono: "pendiente", texto: input.required ? "Pendiente" : "Opcional", clase: "pendiente" };
}

/**
 * Pinta el chip y el estado del documento. `estado`: "" (pendiente), "subiendo",
 * "verificando" (la IA lo revisa), "esperando" (límite de verificaciones: `mensaje` son
 * los segundos que faltan), "listo", "error" (falló la subida: se puede reintentar),
 * "rechazado" (no pasó la revisión de la IA), "invalido" (no pasó la revisión del
 * navegador) o "faltante" (obligatorio sin archivo). Sin argumentos, repinta.
 * En el formulario, sin estado no se pinta nada (el input ya muestra el archivo); en la
 * subida cada fila muestra nombre, archivo, tamaño y estado (diseño 2).
 */
function pintarEstado(input, estado, mensaje) {
  const guardado = estadoArchivos[input.name];
  if (!guardado) return;
  if (estado !== undefined) {
    guardado.estado = estado;
    guardado.mensaje = mensaje || "";
  }
  const fila = filaDe(input);
  const archivo = archivoDe(input);
  fila.classList.toggle("fila-error", ["error", "rechazado", "invalido", "faltante"].includes(guardado.estado));
  /* En la subida no se listan los opcionales sin archivo */
  fila.classList.toggle("doc--sin-uso", !guardado.estado && !archivo && !input.required);

  const chip = fila.querySelector(".chip");
  chip.textContent = input.required ? "Obligatorio" : "Opcional";
  chip.className = "chip " + (input.required ? "chip--obligatorio" : "chip--opcional");

  const celda = fila.querySelector(".estado-archivo");
  celda.innerHTML = "";
  if (!guardado.estado && !enModoSubida()) {
    pintarExpediente();
    return;
  }

  const vista = vistaEstado(input, guardado);
  const cabeza = document.createElement("div");
  cabeza.className = "estado-fila";
  const icono = document.createElement("span");
  icono.className = "estado-icono";
  icono.innerHTML = ICONOS_ESTADO[vista.icono];
  const info = document.createElement("div");
  info.className = "estado-info";
  const nombre = document.createElement("p");
  nombre.className = "estado-doc";
  nombre.textContent = documentoDe(input) ? documentoDe(input).label : input.name;
  info.appendChild(nombre);
  if (archivo) {
    const meta = document.createElement("p");
    meta.className = "estado-meta";
    meta.textContent =
      archivo.nombre + ", " + (guardado.estado === "rechazado" ? "ya no está guardado" : tamanoLegible(archivo.tamano));
    info.appendChild(meta);
  }
  const texto = document.createElement("span");
  texto.className = "estado-texto estado--" + vista.clase;
  texto.textContent = vista.texto;
  cabeza.appendChild(icono);
  cabeza.appendChild(info);
  cabeza.appendChild(texto);
  celda.appendChild(cabeza);

  /* Lo que hay que hacer, debajo y alineado con el nombre */
  const extra = document.createElement("div");
  extra.className = "estado-extra";
  const elegirOtro = function (rotulo) {
    const acciones = document.createElement("div");
    acciones.className = "estado-acciones solo-subida";
    acciones.appendChild(
      boton("btn-secundario", rotulo, function () {
        input.click();
      }),
    );
    return acciones;
  };
  const nota = function (contenido) {
    const p = document.createElement("p");
    p.className = "estado-nota";
    p.textContent = contenido;
    return p;
  };
  if (guardado.estado === "rechazado" || guardado.estado === "invalido") {
    const caja = document.createElement("div");
    caja.className = "caja-error";
    caja.textContent = guardado.mensaje;
    extra.appendChild(caja);
    extra.appendChild(elegirOtro("Elegir otro archivo"));
  } else if (guardado.estado === "esperando") {
    extra.appendChild(
      nota(
        "Hicimos muchas verificaciones seguidas. El archivo ya está subido: cuando termine la cuenta, solo repetimos la revisión.",
      ),
    );
  } else if (guardado.estado === "error") {
    const acciones = document.createElement("div");
    acciones.className = "estado-acciones";
    acciones.appendChild(
      boton("btn-secundario", "Reintentar", function () {
        reintentarArchivo(input);
      }),
    );
    acciones.appendChild(
      boton("btn-terciario", "Quitar", function () {
        quitarArchivo(input);
      }),
    );
    const motivo = document.createElement("span");
    motivo.className = "estado-nota";
    motivo.textContent = (guardado.mensaje ? guardado.mensaje + " " : "") + "Tu solicitud sigue guardada.";
    acciones.appendChild(motivo);
    extra.appendChild(acciones);
  } else if (guardado.estado === "faltante") {
    extra.appendChild(elegirOtro(archivo ? "Elegir otro archivo" : "Elegir archivo"));
  } else if (guardado.estado === "listo") {
    if (estadoListo(guardado) === "Lo revisa Finanzas")
      extra.appendChild(
        nota("La revisión automática no pudo confirmarlo. No tienes que hacer nada: una persona lo revisará."),
      );
    const acciones = document.createElement("div");
    acciones.className = "estado-acciones solo-formulario";
    acciones.appendChild(
      boton("btn-terciario", "Quitar", function () {
        quitarArchivo(input);
      }),
    );
    extra.appendChild(acciones);
  } else if (!guardado.estado && archivo) {
    extra.appendChild(elegirOtro("Cambiar archivo"));
  } else if (!guardado.estado && input.required) {
    extra.appendChild(elegirOtro("Elegir archivo"));
  }
  if (extra.childNodes.length) celda.appendChild(extra);
  pintarExpediente();
}

/* ------------------------------------  Tu expediente  --------------------------------- */
/* Panel lateral que se actualiza en vivo con el caso elegido y el estado de cada documento. */

function tieneArchivo(input) {
  return !!estadoArchivos[input.name].subido || !!(input.files && input.files[0]);
}

/** [texto, variante] del estado de un documento en el panel. */
function estadoEnExpediente(input) {
  const guardado = estadoArchivos[input.name];
  switch (guardado.estado) {
    case "listo":
      return estadoListo(guardado) === "Lo revisa Finanzas" ? ["Lo revisa Finanzas", ""] : [estadoListo(guardado), "ok"];
    case "subiendo":
      return ["Subiendo", ""];
    case "verificando":
      return ["Verificando", ""];
    case "esperando":
      return ["En espera", "espera"];
    case "error":
      return ["Reintentar", "error"];
    case "rechazado":
    case "invalido":
      return ["Sube otro", "error"];
    case "faltante":
      return ["Falta", "error"];
  }
  if (tieneArchivo(input)) return enModoSubida() ? ["Por subir", ""] : ["Elegido", "ok"];
  return input.required ? ["Pendiente", ""] : ["Opcional", ""];
}

/** "ESTADOS UNIDOS" → "Estados Unidos". */
function nombrePropio(texto) {
  return texto
    .toLowerCase()
    .split(" ")
    .map(function (palabra, i) {
      if (i > 0 && ["de", "del", "y", "e", "la", "las", "los", "el"].includes(palabra)) return palabra;
      return palabra.charAt(0).toUpperCase() + palabra.slice(1);
    })
    .join(" ");
}

function pintarExpediente() {
  /* El panel lateral se quitó de la página; si vuelve, se pinta solo */
  if (!document.getElementById("expedienteTitulo")) return;
  const registro = document.getElementById("t_registro").value;
  const tipoEmpresa = document.getElementById("t_empresa").value;
  const pais = document.getElementById("pais").value;
  const exterior = esExterior();
  const creado = typeof envio !== "undefined" && !!envio && !!envio.numero;

  /* Título: el número PRV una vez creado el borrador; antes, el tipo de registro */
  document.getElementById("expedienteTitulo").textContent = creado
    ? envio.numero
    : (registro || "Solicitud") + " de proveedor";

  /* Subtítulo con el caso: "Nacional, persona jurídica"; tras crear el borrador,
     "Inscripción, nacional, persona jurídica" (el título ya es el número) */
  let sub;
  if (!pais) sub = "Elige el país y el tipo de empresa para ver tu caso.";
  else {
    const ambito = exterior ? "exterior, " + nombrePropio(pais) : "nacional";
    const partes = creado && registro ? [registro, ambito] : [ambito.charAt(0).toUpperCase() + ambito.slice(1)];
    if (tipoEmpresa) partes.push(tipoEmpresa.toLowerCase());
    sub = partes.join(", ");
  }
  document.getElementById("expedienteSub").textContent = sub;

  /* Contador. Antes de enviar cuenta los que tienen archivo; después, los ya subidos.
     Nacional cuenta los obligatorios; exterior, los adjuntos (todos opcionales). */
  const inputs = catalogo && casoActual() ? inputsDelCaso() : [];
  const obligatorios = inputs.filter(function (input) {
    return input.required;
  });
  const listo = creado
    ? function (input) {
        return !!estadoArchivos[input.name].subido;
      }
    : tieneArchivo;
  const numero = (exterior ? inputs : obligatorios).filter(listo).length;
  document.getElementById("expedienteNumero").textContent = String(numero);
  let conteo;
  if (exterior) conteo = creado ? "documentos subidos (todos opcionales)" : "documentos adjuntos (todos opcionales)";
  else if (!inputs.length) conteo = "documentos obligatorios";
  else conteo = "de " + obligatorios.length + (creado ? " obligatorios listos" : " documentos obligatorios");
  document.getElementById("expedienteConteo").textContent = conteo;

  const barra = document.getElementById("expedienteBarra");
  const conBarra = creado && !exterior && obligatorios.length > 0;
  barra.style.display = conBarra ? "" : "none";
  if (conBarra)
    document.getElementById("expedienteBarraValor").style.width =
      Math.round((numero / obligatorios.length) * 100) + "%";

  const lista = document.getElementById("expedienteLista");
  lista.innerHTML = "";
  inputs.forEach(function (input) {
    const estado = estadoEnExpediente(input);
    /* En la subida no se listan los opcionales sin archivo */
    if (creado && !input.required && !tieneArchivo(input) && !estadoArchivos[input.name].estado) return;
    const li = document.createElement("li");
    li.innerHTML = estado[1] === "ok" ? ICONO_LISTO : estado[1] === "error" ? ICONO_PROBLEMA : ICONO_PENDIENTE;
    const nombre = document.createElement("span");
    nombre.className = "expediente-doc";
    nombre.textContent = documentoDe(input).label;
    const texto = document.createElement("span");
    texto.className = "expediente-estado" + (estado[1] ? " expediente-estado--" + estado[1] : "");
    texto.textContent = estado[0];
    li.appendChild(nombre);
    li.appendChild(texto);
    lista.appendChild(li);
  });
}

/** Marca como faltantes los documentos de estas categorías (409 de /enviar o revisión del navegador). */
function marcarFaltantes(categorias) {
  inputsDelCaso().forEach(function (input) {
    if (categorias.includes(categoriaPorCampo[input.name])) pintarEstado(input, "faltante");
  });
}

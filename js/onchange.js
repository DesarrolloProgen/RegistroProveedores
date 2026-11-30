/* ------------------------------------------------------------------------------------- */
/*                                 FUNCIONES ONCHANGE                                    */
/* ------------------------------------------------------------------------------------- */
/* Qué se muestra según lo elegido: país (nacional o exterior), tipo de empresa
   (jurídica, natural o taller), tipo de identificación y tipo de registro
   (inscripción o actualización). Las listas y las reglas (contactos, condiciones de
   pago, documentos por caso) salen de GET /formulario; aquí sólo se decide qué se ve. */

const TALLER = "Taller de Servicio/Mecánico aliado";

const TEXTO_CASO = {
  nacional:
    "Proveedor nacional: te pediremos identificación y los documentos obligatorios según tu tipo de empresa.",
  exterior: "Proveedor del exterior: no pedimos identificación colombiana y todos los documentos son opcionales.",
};

const AYUDA_IDENTIFICACION = {
  NIT: "Escribe el NIT sin el dígito de verificación y pon el DV aparte. Lo comprobamos con el algoritmo de la DIAN.",
  otra: "La cédula no lleva dígito de verificación.",
};

function mostrar(id, visible) {
  document.getElementById(id).style.display = visible ? "" : "none";
}

function hayPais() {
  return !!document.getElementById("pais").value;
}

/* El país decide el tipo de proveedor: COLOMBIA es nacional; cualquier otro, del exterior. */
function esExterior() {
  const pais = document.getElementById("pais").value;
  return !!pais && pais.trim().toUpperCase() !== "COLOMBIA";
}

function esTaller() {
  return document.getElementById("t_empresa").value === TALLER;
}

function esInscripcion() {
  return document.getElementById("t_registro").value === "Inscripción";
}

/* ------------------------------------------------------------------------------------- */
/*                               SELECTOR SEGMENTADO                                     */
/* ------------------------------------------------------------------------------------- */
/* Los botones se generan desde las <option> de un <select> oculto que conserva su id:
   llenarSelect, valorCampo y los onchange siguen leyendo el select como antes.          */

function pintarSegmentado(select) {
  const grupo = document.querySelector('.segmentado[data-para="' + select.id + '"]');
  if (!grupo) return;
  grupo.innerHTML = "";
  Array.from(select.options).forEach(function (opcion) {
    if (!opcion.value) return;
    const boton = document.createElement("button");
    boton.type = "button";
    boton.className = "segmento";
    boton.textContent = opcion.text;
    boton.setAttribute("aria-pressed", select.value === opcion.value ? "true" : "false");
    boton.addEventListener("click", function () {
      if (select.value === opcion.value) return;
      select.value = opcion.value;
      /* Dispara el onchange del select (y la limpieza de marcas de validaciones.js) */
      select.dispatchEvent(new Event("change", { bubbles: true }));
      pintarSegmentado(select);
      grupo.querySelector('[aria-pressed="true"]').focus();
    });
    grupo.appendChild(boton);
  });
}

/* ------------------------------------------------------------------------------------- */
/*                       CONTACTO PROGEN: SEGÚN EL TIPO DE PROVEEDOR                      */
/* ------------------------------------------------------------------------------------- */
/* - Taller de Servicio/Mecánico aliado -> no elige: el backend le asigna el de talleres
   - Proveedor Nacional (Colombia)      -> contactosProgen.nacional
   - Proveedor Exterior                -> contactosProgen.exterior                       */
function actualizarContactoProgen() {
  mostrar("filaNombreContactoProgen", !esTaller());
  mostrar("filaContactoTaller", esTaller());
  if (!catalogo) return;

  const contactos = catalogo.contactosProgen[esExterior() ? "exterior" : "nacional"];
  llenarSelect(
    document.getElementById("nombreContactoProgen"),
    contactos
      .map(function (c) {
        return { valor: c.id, texto: c.nombre };
      })
      /* Orden alfabético A-Z (ignora tildes y mayúsculas), sin importar el orden de la BD. */
      .sort(function (a, b) {
        return a.texto.localeCompare(b.texto, "es", { sensitivity: "base" });
      }),
  );
}

/* ------------------------------------------------------------------------------------- */
/*            CONDICIÓN DE PAGO: SÓLO EN INSCRIPCIÓN, CON LAS OPCIONES DEL ÁMBITO         */
/* ------------------------------------------------------------------------------------- */
/* Nacional -> condicionesPago.nacional (#condicionPagoNacional)
   Exterior -> condicionesPago.exterior (#condicionPago)
   En actualización no se pide: se mantiene la condición actual.                         */
function actualizarCondicionPago() {
  const registro = document.getElementById("t_registro").value;
  const inscripcion = esInscripcion();
  [
    ["condicionPagoNacional", false],
    ["condicionPago", true],
  ].forEach(function (par) {
    const select = document.getElementById(par[0]);
    const visible = inscripcion && par[1] === esExterior();
    select.closest(".campo").style.display = visible ? "" : "none";
    if (!visible) select.selectedIndex = 0;
    pintarSegmentado(select);
  });
  mostrar("ayudaCondicionActualizacion", !!registro && !inscripcion);
}

/* ------------------------------------------------------------------------------------- */
/*                                  ONCHANGE DE CADA CAMPO                                */
/* ------------------------------------------------------------------------------------- */

function tipoRegistroOnchange() {
  actualizarCondicionPago();
  pintarExpediente();
}

/* Tipo de empresa: documentos del caso y contacto PROGEN (los talleres no eligen) */
function tipopersonaOnchange() {
  actualizarDocumentos();
  actualizarContactoProgen();
}

/* Tipo de identificación: NIT lleva DV aparte; la cédula no */
function tipoindentificacionOnchange(selected) {
  const tipo = selected.value;
  mostrar("cedula", !!tipo && tipo !== "NIT");
  mostrar("nit", tipo === "NIT");
  document.getElementById("ayudaIdentificacion").textContent = !tipo
    ? ""
    : tipo === "NIT"
      ? AYUDA_IDENTIFICACION.NIT
      : AYUDA_IDENTIFICACION.otra;
}

/* País: decide si es proveedor nacional o del exterior */
function paisOnchange() {
  const elegido = hayPais();
  const exterior = esExterior();

  /* Nacional: identificación y municipio. Exterior: dirección, ciudad, moneda, actividad y cargo. */
  mostrar("datos", elegido && !exterior);
  mostrar("exterior", exterior);
  mostrar("filaCargo", exterior);

  document.getElementById("textoCaso").textContent = !elegido
    ? ""
    : exterior
      ? TEXTO_CASO.exterior
      : TEXTO_CASO.nacional;

  actualizarCondicionPago();
  actualizarDocumentos();
  actualizarContactoProgen();
}

/* ------------------------------------------------------------------------------------- */
/*                               FORMULARIO POR PASOS                                     */
/* ------------------------------------------------------------------------------------- */
/*
  Cada <fieldset class="seccion"> del formulario es un paso. Se muestra uno a la vez con
  botones Anterior / Siguiente; «Siguiente» revisa sólo los campos de ese paso. El paso de
  documentos no bloquea: los faltantes se revisan al enviar (validaciones()).
  En modo subida (tras crear el borrador) se ven documentos y envío juntos, sin pasos.
*/

let pasoActual = 0;

function pasosDelFormulario() {
  return Array.prototype.slice.call(document.querySelectorAll("#formulario > fieldset.seccion"));
}

function tituloDePaso(fieldset) {
  const legend = fieldset.querySelector("legend");
  const numero = legend.querySelector(".seccion-numero");
  return legend.textContent.replace(numero ? numero.textContent : "", "").trim();
}

/** Problemas de datos (validaciones.js) cuyos campos están dentro del paso. */
function problemasDelPaso(fieldset) {
  const ids = camposDelCaso();
  return problemasEnDatos().filter(function (p) {
    const el = ids[p.campo] && document.getElementById(ids[p.campo]);
    return el && fieldset.contains(el);
  });
}

function pintarIndicador() {
  const pasos = pasosDelFormulario();
  const lista = document.getElementById("pasos");
  lista.innerHTML = "";
  pasos.forEach(function (fieldset, i) {
    const li = document.createElement("li");
    li.className = "paso" + (i === pasoActual ? " paso--actual" : i < pasoActual ? " paso--hecho" : "");
    if (i === pasoActual) li.setAttribute("aria-current", "step");
    const numero = document.createElement("span");
    numero.className = "paso-numero";
    numero.setAttribute("aria-hidden", "true");
    numero.textContent = String(i + 1);
    const nombre = document.createElement("span");
    nombre.className = "paso-nombre";
    nombre.textContent = tituloDePaso(fieldset);
    li.appendChild(numero);
    li.appendChild(nombre);
    lista.appendChild(li);
  });
}

function irAPaso(indice, enfocar) {
  const pasos = pasosDelFormulario();
  pasoActual = Math.max(0, Math.min(indice, pasos.length - 1));
  pasos.forEach(function (fieldset, i) {
    fieldset.classList.toggle("paso-oculto", i !== pasoActual);
  });
  pintarIndicador();
  if (enfocar === false) return;
  window.scrollTo(0, 0);
  const primero = pasos[pasoActual].querySelector(
    "input:not([type=hidden]):not([tabindex='-1']), select:not([tabindex='-1']):not(.select2-hidden-accessible), .segmento, .select2-selection",
  );
  if (primero) primero.focus({ preventScroll: true });
}

function pasoSiguiente() {
  const fieldset = pasosDelFormulario()[pasoActual];
  limpiarMarcas();
  ocultarAlerta();
  const problemas = problemasDelPaso(fieldset);
  if (problemas.length) {
    problemas.forEach(function (p) {
      marcarCampo(p.campo, p.mensaje);
    });
    mostrarAlerta(
      "error",
      "Revisa los datos marcados antes de continuar.",
      problemas.map(function (p) {
        return p.mensaje;
      }),
    );
    return;
  }
  irAPaso(pasoActual + 1);
}

function pasoAnterior() {
  ocultarAlerta();
  irAPaso(pasoActual - 1);
}

/** Primer paso con un campo marcado o un documento con problema; -1 si no hay. */
function pasoConError() {
  return pasosDelFormulario().findIndex(function (fieldset) {
    return !!fieldset.querySelector(".is-invalid, .mensaje-campo, .fila-error");
  });
}

/** Tras una validación o un error del backend, muestra el paso donde está el problema. */
function irAPasoConError() {
  if (enModoSubida()) return;
  const indice = pasoConError();
  if (indice >= 0 && indice !== pasoActual) irAPaso(indice, false);
}

function crearBoton(clase, texto, accion) {
  const boton = document.createElement("button");
  boton.type = "button";
  boton.className = clase;
  boton.textContent = texto;
  boton.addEventListener("click", accion);
  return boton;
}

$(document).ready(function () {
  const pasos = pasosDelFormulario();
  pasos.forEach(function (fieldset, i) {
    const anterior = i > 0 && crearBoton("btn-secundario btn-anterior", "Anterior", pasoAnterior);
    /* En el último paso ya está «Enviar solicitud»: «Anterior» va a su lado */
    if (i === pasos.length - 1) {
      const envio = fieldset.querySelector(".envio");
      envio.insertBefore(anterior, envio.firstChild);
      return;
    }
    const nav = document.createElement("div");
    nav.className = "pasos-nav";
    if (anterior) nav.appendChild(anterior);
    nav.appendChild(crearBoton("btn-principal btn-principal--chico btn-siguiente", "Siguiente", pasoSiguiente));
    fieldset.appendChild(nav);
  });
  irAPaso(0, false);
});

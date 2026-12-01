/**
 * Utilidades de la interfaz y espacio de nombres compartido por los scripts del POS.
 * @module js/dom
 */

/**
 * Contenedor de los módulos que registra el navegador en el orden indicado por index.html.
 * @namespace POS
 * @global
 */
const POS = {};

/**
 * Operaciones reutilizadas al construir y actualizar la interfaz.
 * @namespace dom
 * @memberof POS
 */
POS.dom = (() => {
  'use strict';

  /**
   * @memberof POS.dom
   * @static
   * @param {string} id Identificador HTML.
   * @returns {?HTMLElement} Elemento encontrado o `null`.
   */
  const porId = (id) => document.getElementById(id);
  let temporizador;

  /**
   * Muestra un aviso durante siete segundos y sustituye cualquier aviso anterior.
   * @memberof POS.dom
   * @static
   * @param {string} mensaje Texto que se muestra.
   * @param {boolean} [error=false] Activa el estilo de error.
   */
  function notificar(mensaje, error = false) {
    const aviso = porId('avisoPos');
    clearTimeout(temporizador);
    aviso.textContent = mensaje;
    aviso.classList.toggle('text-red-700', error);
    aviso.classList.toggle('text-pinkPastelDark', !error);
    aviso.classList.remove('hidden');
    temporizador = setTimeout(() => aviso.classList.add('hidden'), 7000);
  }

  /**
   * Inserta una celda y muestra el contenido como texto literal.
   * @memberof POS.dom
   * @static
   * @param {HTMLTableRowElement} fila Fila en la que se inserta la celda.
   * @param {string|number} contenido Texto o valor numérico para la celda.
   * @param {string} clases Clases CSS de la celda.
   * @returns {HTMLTableCellElement} Celda insertada.
   */
  function celda(fila, contenido, clases) {
    const td = fila.insertCell();
    td.className = clases;
    td.textContent = contenido;
    return td;
  }

  /**
   * Añade una fila informativa que abarca todo el ancho de la tabla.
   * @memberof POS.dom
   * @static
   * @param {HTMLTableSectionElement} tabla Sección en la que se inserta la fila.
   * @param {number} columnas Número total de columnas.
   * @param {string} mensaje Texto que explica por qué no hay registros visibles.
   */
  function filaVacia(tabla, columnas, mensaje) {
    const td = celda(tabla.insertRow(), mensaje, 'p-4 text-center text-gray-400 text-xs');
    td.colSpan = columnas;
  }

  /**
   * Añade un botón con nombre accesible y un icono decorativo.
   * @memberof POS.dom
   * @static
   * @param {HTMLElement} contenedor Elemento que recibe el botón.
   * @param {Object} opciones Configuración del botón.
   * @param {string} opciones.etiqueta Nombre leído por la tecnología de asistencia.
   * @param {string} [opciones.texto] Texto visible junto al icono.
   * @param {string} opciones.icono Clase de Bootstrap Icons.
   * @param {string} opciones.clases Clases CSS del botón.
   * @param {function(MouseEvent): *} opciones.accion Manejador del clic.
   */
  function botonAccion(contenedor, { etiqueta, texto, icono, clases, accion }) {
    const boton = document.createElement('button');
    boton.type = 'button';
    boton.className = clases;
    boton.setAttribute('aria-label', etiqueta);

    const i = document.createElement('i');
    i.className = `bi ${icono}`;
    i.setAttribute('aria-hidden', 'true');
    boton.append(i);
    if (texto) boton.append(` ${texto}`);

    boton.addEventListener('click', accion);
    contenedor.append(boton);
  }

  return { porId, celda, filaVacia, botonAccion, notificar };
})();

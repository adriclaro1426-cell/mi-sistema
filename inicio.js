/**
 * Tablero de caja con tasa vigente, valor del inventario y ventas del día.
 * @module js/inicio
 */

/**
 * Conecta el formulario de tasa y dibuja el tablero.
 * @function iniciarTablero
 * @memberof POS
 * @static
 * @param {EstadoPos} estado Estado de caja y operaciones de la API.
 * @param {function(): void} alCambiarTasa Refresca los importes de la vista abierta.
 * @returns {function(): void} Función para volver a dibujar el tablero.
 */
POS.iniciarTablero = (() => {
  'use strict';

  const { porId, notificar } = POS.dom;

  return function iniciarTablero(estado, alCambiarTasa) {
    const entradaTasa = porId('tasaDolarInput');
    const botonManual = porId('guardarTasa');
    const botonBcv = porId('consultarTasaBcv');
    const textoBcv = porId('consultarTasaTexto');
    const origen = porId('tasaOrigen');

    /** Calcula el valor del inventario y muestra los indicadores del estado actual. */
    function actualizar() {
      const inversion = estado.productos.reduce((total, producto) => {
        return total + producto.precioUSD * producto.stock;
      }, 0);
      entradaTasa.value = estado.tasa;
      origen.textContent = estado.tasaBcvFecha
        ? `Fuente: BCV vía DolarApi · Fecha valor: ${estado.tasaBcvFecha.split('-').reverse().join('/')}`
        : 'Tasa guardada sin fecha valor BCV.';
      porId('dashTasa').textContent = Number(estado.tasa).toFixed(2);
      porId('dashInversion').textContent = inversion.toFixed(2);
      porId('dashVentasHoy').textContent = estado.ventasHoy.toFixed(2);
    }

    /**
     * Ejecuta una sola operación de tasa mientras el formulario está ocupado.
     * @param {function(): Promise<void>} guardar Operación de guardado.
     * @param {string} mensaje Confirmación que se muestra al guardar.
     * @returns {Promise<void>} Finaliza al actualizar la vista o informar un error.
     */
    async function cambiarTasa(guardar, mensaje) {
      if (botonManual.disabled) return;
      botonManual.disabled = true;
      botonBcv.disabled = true;
      entradaTasa.readOnly = true;
      try {
        await guardar();
        actualizar();
        alCambiarTasa();
        notificar(mensaje);
      } catch (error) {
        notificar(error.message, true);
      } finally {
        botonManual.disabled = false;
        botonBcv.disabled = false;
        entradaTasa.readOnly = false;
      }
    }

    botonManual.addEventListener('click', () => {
      cambiarTasa(() => estado.guardarTasa(entradaTasa.value), 'Tasa guardada.');
    });
    botonBcv.addEventListener('click', async () => {
      textoBcv.textContent = 'Consultando al BCV…';
      await cambiarTasa(estado.actualizarTasaBcv, 'Tasa BCV actualizada.');
      textoBcv.textContent = 'Actualizar desde el BCV';
    });

    actualizar();
    return actualizar;
  };
})();

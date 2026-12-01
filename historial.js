/**
 * Historial de ventas por fecha comercial y acciones de cierre de caja.
 * @module js/historial
 */

/**
 * Conecta el filtro por fecha y la descarga del cierre con la API.
 * @function iniciarHistorial
 * @memberof POS
 * @static
 * @param {EstadoPos} estado Estado de caja y operaciones de ventas.
 * @param {function(): void} actualizarTablero Actualiza los indicadores tras una anulación.
 * @returns {function(): Promise<void>} Función para recargar el historial visible.
 */
POS.iniciarHistorial = (() => {
  'use strict';

  const { porId, celda, filaVacia, botonAccion, notificar } = POS.dom;
  const { sumarPagos } = POS.pagos;
  const { imprimirTicket, descargarCierre } = POS.reportes;

  return function iniciarHistorial(estado, actualizarTablero) {
    const filtro = porId('filtroFecha');
    const tabla = porId('historialBody');
    let consulta = 0;

    /**
     * Confirma la anulación y actualiza el historial y el tablero tras la respuesta.
     * @param {module:server/ventas~Venta} venta Venta seleccionada.
     * @returns {Promise<void>} Finaliza al actualizar la interfaz o cancelar.
     */
    async function anularVenta(venta) {
      if (!confirm('¿Anular esta venta del cierre? Las existencias se ajustan desde el depósito.')) return;
      try {
        await estado.anularVenta(venta.clave);
        actualizarTablero();
        await actualizar();
        notificar('Venta anulada.');
      } catch (error) {
        notificar(error.message, true);
      }
    }

    /**
     * Dibuja las filas, acciones y totales por método de pago.
     * @param {module:server/ventas~Venta[]} ventas Ventas activas de la fecha visible.
     */
    function render(ventas) {
      tabla.replaceChildren();
      if (ventas.length === 0) {
        filaVacia(tabla, 6, 'No hay ventas registradas en esta fecha.');
      }

      for (const venta of ventas) {
        const { pagoMovil, punto, efectivoBS, efectivoUSD } = venta.pagos;
        const detalle = `PM: ${pagoMovil.toFixed(2)} | Pt: ${punto.toFixed(2)} | EfBs: ${efectivoBS.toFixed(2)} | Ef$: $${efectivoUSD.toFixed(2)}`;
        const fila = tabla.insertRow();
        fila.className = 'hover:bg-pinkPastelBg/40';
        celda(fila, venta.id, 'p-3 font-mono text-xs font-bold');
        celda(fila, venta.hora, 'p-3 text-gray-600');
        celda(fila, venta.cliente, 'p-3 font-semibold');
        celda(fila, `$${venta.totalUSD.toFixed(2)}`, 'p-3 font-extrabold text-pinkPastelDark');
        celda(fila, detalle, 'p-3 text-xs text-gray-500');
        const acciones = celda(fila, '', 'p-3 text-center space-x-2');
        botonAccion(acciones, {
          etiqueta: `Imprimir ticket ${venta.id}`,
          texto: 'Imprimir',
          icono: 'bi-printer',
          clases: 'text-pinkPastelText hover:text-pinkPastelDark font-bold text-xs',
          accion: () => imprimirTicket(venta)
        });
        botonAccion(acciones, {
          etiqueta: `Anular venta ${venta.id}`,
          icono: 'bi-trash',
          clases: 'text-red-500 hover:text-red-700 font-bold text-xs',
          accion: () => anularVenta(venta)
        });
      }

      const totales = sumarPagos(ventas);
      porId('sumPagoMovil').textContent = totales.pagoMovil.toFixed(2);
      porId('sumPunto').textContent = totales.punto.toFixed(2);
      porId('sumEfectivoBS').textContent = totales.efectivoBS.toFixed(2);
      porId('sumEfectivoUSD').textContent = totales.efectivoUSD.toFixed(2);
    }

    /**
     * Carga la fecha seleccionada. Si el filtro cambia durante la consulta,
     * solo la consulta más reciente actualiza el historial.
     * @returns {Promise<void>} Finaliza tras procesar la consulta.
     */
    async function actualizar() {
      const solicitud = ++consulta;
      const fecha = filtro.value || estado.fecha;
      filtro.value = fecha;
      try {
        const ventas = await estado.consultarVentas(fecha);
        if (solicitud === consulta) render(ventas);
      } catch (error) {
        if (solicitud === consulta) {
          render([]);
          notificar(error.message, true);
        }
      }
    }

    filtro.addEventListener('change', actualizar);
    porId('descargarCierre').addEventListener('click', async () => {
      const fecha = filtro.value;
      try {
        const ventas = await estado.consultarVentas(fecha);
        descargarCierre(fecha, ventas, sumarPagos(ventas));
      } catch (error) {
        notificar(error.message, true);
      }
    });

    return actualizar;
  };
})();

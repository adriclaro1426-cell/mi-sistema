/**
 * Cálculo del resumen de cobro en pantalla y acumulación de pagos para el cierre.
 * @module js/pagos
 */

/**
 * Operaciones de cobro utilizadas por el carrito y el historial.
 * @namespace pagos
 * @memberof POS
 */
POS.pagos = (() => {
  'use strict';

  const { porId } = POS.dom;
  const SIN_PAGOS = { pagoMovil: 0, punto: 0, efectivoBS: 0, efectivoUSD: 0 };

  /**
   * Acumula los importes por método en la moneda de cada uno.
   * @memberof POS.pagos
   * @static
   * @param {module:server/ventas~Venta[]} ventas Ventas incluidas en el cierre.
   * @returns {module:server/ventas~PagosVenta} Totales en Bs o USD, según el método.
   */
  function sumarPagos(ventas) {
    const totales = { ...SIN_PAGOS };
    for (const { pagos } of ventas) {
      for (const campo of Object.keys(totales)) {
        totales[campo] += pagos[campo];
      }
    }
    return totales;
  }

  /**
   * Conecta los campos de cobro y sus vistas previas con el carrito.
   * @memberof POS.pagos
   * @static
   * @param {EstadoPos} estado Estado del que se lee la tasa vigente.
   * @param {function(): number} obtenerTotal Devuelve el total actual del carrito en USD.
   * @returns {{datosPago: function(): Object, actualizar: function(): void, limpiar: function(): void}} Operaciones del formulario de cobro.
   */
  function iniciarCobro(estado, obtenerTotal) {
    const selector = porId('metodoPagoSelect');
    const panel = porId('panelPagoMixto');
    const campos = {
      pagoMovil: porId('mPagoMovil'),
      punto: porId('mPunto'),
      efectivoBS: porId('mEfecBS'),
      efectivoUSD: porId('mEfecUSD')
    };

    /**
     * Lee los importes parciales, asignando cero a los campos vacíos.
     * @returns {module:server/ventas~PagosVenta} Importes en la moneda de cada campo.
     */
    function leerPagoMixto() {
      return Object.fromEntries(Object.entries(campos).map(([campo, entrada]) => {
        return [campo, entrada.valueAsNumber || 0];
      }));
    }

    /**
     * Prepara el método y los importes parciales para la solicitud de venta.
     * @returns {{metodo: string, pagos: (module:server/ventas~PagosVenta|undefined)}} Datos de cobro. Los importes se envían para el método mixto.
     */
    function datosPago() {
      return { metodo: selector.value, pagos: selector.value === 'mixto' ? leerPagoMixto() : undefined };
    }

    /** Muestra el equivalente en USD recibido y la diferencia con el total del carrito. */
    function actualizar() {
      const totalUSD = obtenerTotal();
      let recibido = totalUSD;
      if (selector.value === 'mixto') {
        const { pagoMovil, punto, efectivoBS, efectivoUSD } = leerPagoMixto();
        recibido = efectivoUSD + (estado.tasa ? (pagoMovil + punto + efectivoBS) / estado.tasa : 0);
      }
      porId('montoRecibidoUSD').textContent = recibido.toFixed(2);
      porId('montoRestanteUSD').textContent = (recibido - totalUSD).toFixed(2);
    }

    /** Ajusta la visibilidad de los campos de pago mixto y recalcula el resumen. */
    function cambiarMetodo() {
      panel.classList.toggle('hidden', selector.value !== 'mixto');
      actualizar();
    }

    /** Vacía los campos de pago mixto después de confirmar una venta. */
    function limpiar() {
      for (const entrada of Object.values(campos)) entrada.value = '';
    }

    selector.addEventListener('change', cambiarMetodo);
    panel.addEventListener('input', actualizar);

    return { datosPago, actualizar, limpiar };
  }

  return { iniciarCobro, sumarPagos };
})();

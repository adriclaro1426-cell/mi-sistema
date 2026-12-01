/**
 * Impresión del ticket en el navegador y exportación del cierre con jsPDF.
 * @module js/reportes
 */

/**
 * Acciones de impresión y exportación disponibles en el historial.
 * @namespace reportes
 * @memberof POS
 */
POS.reportes = (() => {
  'use strict';

  const { porId } = POS.dom;

  /**
   * Rellena la plantilla con los datos históricos de la venta y llama a window.print.
   * @memberof POS.reportes
   * @static
   * @param {module:server/ventas~Venta} venta Venta seleccionada en el historial.
   */
  function imprimirTicket(venta) {
    porId('tFechaHora').textContent = `${venta.fecha}, ${venta.hora}`;
    porId('tCliente').textContent = venta.cliente.toUpperCase();
    porId('tTotalUSD').textContent = venta.totalUSD.toFixed(2);

    const lista = porId('tItemsList');
    lista.replaceChildren();
    for (const item of venta.items) {
      const fila = document.createElement('div');
      fila.className = 'ticket-item';
      const nombre = document.createElement('span');
      nombre.textContent = item.nombre.toUpperCase();
      const subtotal = document.createElement('span');
      subtotal.textContent = `$${(item.precioUSD * item.cant).toFixed(2)}`;
      fila.append(nombre, subtotal);
      lista.append(fila);
    }

    window.print();
  }

  /**
   * Genera y descarga el PDF del cierre si están disponibles jsPDF y AutoTable.
   * Muestra un aviso cuando falta una de las bibliotecas.
   * @memberof POS.reportes
   * @static
   * @param {string} fecha Fecha comercial en formato AAAA-MM-DD.
   * @param {module:server/ventas~Venta[]} ventas Ventas del cierre.
   * @param {module:server/ventas~PagosVenta} totales Totales en la moneda de cada método.
   */
  function descargarCierre(fecha, ventas, totales) {
    const JsPDF = window.jspdf?.jsPDF;
    if (!JsPDF) return alert('No se pudo cargar la biblioteca de reportes PDF.');

    const doc = new JsPDF();
    if (typeof doc.autoTable !== 'function') return alert('No se pudo cargar la biblioteca de tablas PDF.');

    const { pagoMovil, punto, efectivoBS, efectivoUSD } = totales;
    doc.setFontSize(16);
    doc.setTextColor(219, 39, 119);
    doc.text('Cierre de Caja - Sistem', 14, 18);
    doc.setFontSize(10);
    doc.setTextColor(100, 100, 100);
    doc.text(`Fecha del Reporte: ${fecha}`, 14, 25);
    doc.text('Totales en Métodos de Pago:', 14, 34);
    doc.text(`- Pago Móvil: ${pagoMovil.toFixed(2)} Bs`, 16, 40);
    doc.text(`- Punto de Venta: ${punto.toFixed(2)} Bs`, 16, 46);
    doc.text(`- Efectivo Bs: ${efectivoBS.toFixed(2)} Bs`, 16, 52);
    doc.text(`- Efectivo $: $${efectivoUSD.toFixed(2)}`, 16, 58);
    doc.autoTable({
      startY: 66,
      head: [['N° Control', 'Hora', 'Cliente', 'Total USD', 'Total Bs']],
      body: ventas.map((venta) => [
        venta.id, venta.hora, venta.cliente, `$${venta.totalUSD.toFixed(2)}`, `${venta.totalBS.toFixed(2)} Bs`
      ]),
      headStyles: { fillColor: [251, 207, 232], textColor: [157, 23, 77] }
    });
    doc.save(`Cierre_Caja_Sistem_${fecha}.pdf`);
  }

  return { imprimirTicket, descargarCierre };
})();

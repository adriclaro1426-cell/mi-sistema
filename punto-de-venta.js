/**
 * Carrito y cobro en el navegador. Mantiene los datos del intento pendiente
 * para volver a enviar la misma operación si la respuesta es incierta.
 * @module js/punto-de-venta
 */

/**
 * Conecta el lector, el carrito y el formulario de cobro con la API.
 * @function iniciarPuntoDeVenta
 * @memberof POS
 * @static
 * @param {EstadoPos} estado Estado de caja y operación de registro de ventas.
 * @param {function(): void} actualizarTablero Refresca los indicadores de caja después del cobro.
 * @returns {function(): void} Función para volver a dibujar el carrito y aplicar el bloqueo de edición.
 */
POS.iniciarPuntoDeVenta = (() => {
  'use strict';

  const { porId, celda, botonAccion, notificar } = POS.dom;

  return function iniciarPuntoDeVenta(estado, actualizarTablero) {
    const lector = porId('barcodeReader');
    const tabla = porId('carritoBody');
    const cliente = porId('clienteNombre');
    const modalPrecio = porId('modalPrecioAgregado');
    const nombreAgregado = porId('paNombre');
    const montoAgregado = porId('paMonto');
    const botonVenta = porId('registrarVenta');
    const vista = porId('tab-pos');
    const carrito = [];
    let intento;

    /** @returns {number} Importe orientativo del carrito en USD, redondeado a dos decimales. */
    function totalCarrito() {
      const total = carrito.reduce((suma, item) => suma + item.precioUSD * item.cant, 0);
      return Number(total.toFixed(2));
    }

    const cobro = POS.pagos.iniciarCobro(estado, totalCarrito);

    /**
     * Actualiza una línea si la cantidad es entera, positiva y compatible
     * con las existencias conocidas cuando corresponde a un producto.
     * @param {module:server/ventas~ItemSolicitud} item Línea editable del carrito.
     * @param {HTMLInputElement} entrada Campo de cantidad.
     */
    function cambiarCantidad(item, entrada) {
      const cantidad = entrada.valueAsNumber;
      if (!Number.isInteger(cantidad) || cantidad < 1) {
        entrada.value = item.cant;
        return;
      }
      const producto = estado.productos.find((actual) => actual.id === item.productoId);
      if (item.productoId && (!producto || cantidad > producto.stock)) {
        entrada.value = item.cant;
        notificar('La cantidad supera las existencias disponibles.', true);
        return;
      }
      item.cant = cantidad;
      renderCarrito();
    }

    /** Dibuja el carrito y actualiza el resumen en dólares y bolívares. */
    function renderCarrito() {
      tabla.replaceChildren();
      for (const [indice, item] of carrito.entries()) {
        const fila = tabla.insertRow();
        celda(fila, item.nombre, 'p-3 font-bold text-gray-700');

        const cantidad = document.createElement('input');
        cantidad.type = 'number';
        cantidad.min = 1;
        cantidad.value = item.cant;
        cantidad.className = 'w-12 border border-pinkPastelBorder rounded text-center font-bold';
        cantidad.setAttribute('aria-label', `Cantidad de ${item.nombre}`);
        cantidad.addEventListener('change', () => cambiarCantidad(item, cantidad));
        celda(fila, '', 'p-3 text-center').append(cantidad);

        celda(fila, `$${item.precioUSD.toFixed(2)}`, 'p-3 text-right');
        celda(fila, `$${(item.precioUSD * item.cant).toFixed(2)}`, 'p-3 text-right font-extrabold text-pinkPastelDark');
        botonAccion(celda(fila, '', 'p-3 text-center'), {
          etiqueta: `Quitar ${item.nombre} del carrito`,
          icono: 'bi-trash',
          clases: 'text-red-400 hover:text-red-600',
          accion() {
            carrito.splice(indice, 1);
            renderCarrito();
          }
        });
      }

      const total = totalCarrito();
      porId('posTotalUSD').textContent = total.toFixed(2);
      const totalCentavos = BigInt(Math.round(total * 100));
      const tasaCentavos = BigInt(Math.round(estado.tasa * 100));
      const totalBs = Number((totalCentavos * tasaCentavos + 50n) / 100n) / 100;
      porId('posTotalBS').textContent = totalBs.toFixed(2);
      cobro.actualizar();
    }

    /** Busca el código escrito y agrega una unidad si el catálogo indica stock suficiente. */
    function buscarCodigo() {
      const codigo = lector.value.trim();
      if (!codigo) return;
      const producto = estado.productos.find((actual) => actual.codigo === codigo);
      if (!producto) return notificar('Código de producto no registrado en depósito.', true);
      if (producto.stock <= 0) return notificar('Atención: Producto sin stock en inventario.', true);

      const item = carrito.find((actual) => actual.productoId === producto.id);
      if (item) {
        if (item.cant >= producto.stock) return notificar('Límite de stock alcanzado.', true);
        item.cant++;
      } else {
        const { nombre, precioUSD } = producto;
        carrito.push({ productoId: producto.id, nombre, precioUSD, cant: 1 });
      }
      lector.value = '';
      renderCarrito();
    }

    /** Abre el formulario de cargo manual con los campos vacíos. */
    function abrirPrecioAgregado() {
      nombreAgregado.value = '';
      montoAgregado.value = '';
      modalPrecio.classList.remove('hidden');
    }

    /** Oculta el formulario de cargo manual. */
    function cerrarPrecioAgregado() {
      modalPrecio.classList.add('hidden');
    }

    /** Valida el importe del cargo manual y lo agrega como una línea del carrito. */
    function agregarPrecio() {
      const precioUSD = montoAgregado.valueAsNumber;
      if (!(precioUSD > 0) || !montoAgregado.validity.valid) {
        return notificar('Ingresa un monto positivo con hasta dos decimales.', true);
      }
      const nombre = nombreAgregado.value.trim() || 'Precio Agregado';
      carrito.push({ nombre, precioUSD, cant: 1 });
      cerrarPrecioAgregado();
      renderCarrito();
    }

    /**
     * Cambia la disponibilidad de los campos durante un cobro pendiente.
     * El botón de registro se gestiona por separado para permitir reintentos.
     * @param {boolean} bloquear Deshabilita la edición cuando es verdadero.
     */
    function bloquearEdicion(bloquear) {
      for (const control of vista.querySelectorAll('input, select, button')) {
        if (control !== botonVenta) control.disabled = bloquear;
      }
    }

    /**
     * Envía el carrito con una clave de idempotencia. Si el resultado es
     * incierto, conserva la clave y los datos para el siguiente intento.
     * @returns {Promise<void>} Finaliza después de procesar la respuesta o mostrar un aviso.
     */
    async function registrarVenta() {
      if (botonVenta.disabled) return;
      if (carrito.length === 0) return notificar('El carrito está vacío.', true);
      intento ??= {
        clave: crypto.randomUUID(),
        datos: {
          cliente: cliente.value.trim(),
          items: carrito.map((item) => ({ ...item })),
          tasa: estado.tasa,
          ...cobro.datosPago()
        }
      };
      botonVenta.disabled = true;
      bloquearEdicion(true);
      try {
        const venta = await estado.registrarVenta(intento.datos, intento.clave);
        intento = undefined;
        carrito.length = 0;
        cliente.value = '';
        cobro.limpiar();
        renderCarrito();
        actualizarTablero();
        notificar(venta.anulada ? 'La venta ya había sido registrada y está anulada.' : '¡Venta registrada exitosamente!');
      } catch (error) {
        if (error.estado >= 400 && error.estado < 500 && error.estado !== 401) {
          intento = undefined;
          notificar(error.message, true);
          if (error.estado === 409) {
            try {
              await estado.cargar();
              renderCarrito();
            } catch {
              // El aviso del conflicto sigue visible si la actualización falla.
            }
          }
        } else {
          notificar(`${error.message} Pulsa Registrar venta para reintentar la misma operación.`, true);
        }
      } finally {
        botonVenta.disabled = false;
        bloquearEdicion(Boolean(intento));
      }
    }

    lector.addEventListener('keydown', (evento) => {
      if (evento.key === 'Enter') buscarCodigo();
    });
    porId('buscarCodigo').addEventListener('click', buscarCodigo);
    porId('abrirPrecioAgregado').addEventListener('click', abrirPrecioAgregado);
    porId('cancelarPrecioAgregado').addEventListener('click', cerrarPrecioAgregado);
    porId('agregarPrecio').addEventListener('click', agregarPrecio);
    botonVenta.addEventListener('click', registrarVenta);

    return () => {
      renderCarrito();
      bloquearEdicion(Boolean(intento));
    };
  };
})();

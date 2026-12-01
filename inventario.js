/**
 * Vistas de depósito y existencias. Gestiona el formulario de productos,
 * las revisiones de edición y la búsqueda local de existencias.
 * @module js/inventario
 */

/**
 * Conecta el formulario y el buscador con el estado compartido.
 * @function iniciarInventario
 * @memberof POS
 * @static
 * @param {EstadoPos} estado Estado de caja y operaciones de inventario.
 * @param {function(): void} actualizarTablero Refresca los indicadores después de una escritura.
 * @returns {{mostrarDeposito: function(): void, mostrarExistencias: function(): void}} Funciones para dibujar ambas vistas.
 */
POS.iniciarInventario = (() => {
  'use strict';

  const { porId, celda, filaVacia, botonAccion, notificar } = POS.dom;

  return function iniciarInventario(estado, actualizarTablero) {
    const formulario = porId('prodForm');
    const codigo = porId('pCodigo');
    const nombre = porId('pNombre');
    const precio = porId('pPrecioUSD');
    const precioBs = porId('pPrecioBS');
    const stock = porId('pStock');
    const buscador = porId('searchStock');
    const tablaDeposito = porId('depositoTableBody');
    const tablaExistencias = porId('existenciasBody');
    let productoEnEdicion = null;

    /** Muestra una conversión orientativa a bolívares con la tasa vigente. */
    function convertirPrecio() {
      precioBs.value = `${((precio.valueAsNumber || 0) * estado.tasa).toFixed(2)} Bs`;
    }

    /** Restablece los campos y vuelve al modo de alta de producto. */
    function limpiarFormulario() {
      formulario.reset();
      productoEnEdicion = null;
    }

    const guardar = formulario.querySelector('button[type=submit]');

    /**
     * Envía el formulario y actualiza la vista cuando el servidor confirma los cambios.
     * @param {SubmitEvent} evento Envío del formulario de productos.
     * @returns {Promise<void>} Finaliza tras guardar el producto o informar del error.
     */
    async function guardarProducto(evento) {
      evento.preventDefault();
      if (guardar.disabled) return;
      const producto = {
        codigo: codigo.value.trim(),
        nombre: nombre.value.trim(),
        precioUSD: precio.value,
        stock: stock.valueAsNumber
      };
      guardar.disabled = true;
      try {
        await estado.guardarProducto(producto, productoEnEdicion);
        limpiarFormulario();
        renderDeposito();
        actualizarTablero();
        notificar('Producto guardado correctamente en depósito.');
      } catch (error) {
        notificar(error.message, true);
      } finally {
        guardar.disabled = false;
      }
    }

    /**
     * Carga un producto en el formulario y conserva su revisión para el próximo guardado.
     * @param {module:server/inventario~Producto} producto Registro seleccionado.
     */
    function editarProducto(producto) {
      productoEnEdicion = producto;
      codigo.value = producto.codigo;
      nombre.value = producto.nombre;
      precio.value = producto.precioUSD;
      stock.value = producto.stock;
      convertirPrecio();
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }

    /**
     * Solicita confirmación y envía la baja del producto usando su revisión.
     * @param {module:server/inventario~Producto} producto Registro seleccionado.
     * @returns {Promise<void>} Finaliza tras cancelar, guardar el cambio o informar del error.
     */
    async function eliminarProducto(producto) {
      if (!confirm('¿Deseas eliminar este producto del depósito?')) return;
      try {
        await estado.eliminarProducto(producto);
        if (productoEnEdicion?.id === producto.id) limpiarFormulario();
        renderDeposito();
        actualizarTablero();
      } catch (error) {
        notificar(error.message, true);
      }
    }

    /** Dibuja el catálogo con sus acciones de edición y eliminación. */
    function renderDeposito() {
      tablaDeposito.replaceChildren();
      if (estado.productos.length === 0) {
        filaVacia(tablaDeposito, 6, 'No hay productos registrados en el depósito. Registra uno arriba.');
      }

      for (const producto of estado.productos) {
        const fila = tablaDeposito.insertRow();
        fila.className = 'hover:bg-pinkPastelBg/50';
        celda(fila, producto.codigo, 'p-3 font-mono text-xs font-semibold');
        celda(fila, producto.nombre, 'p-3 font-bold text-gray-700');
        celda(fila, `$${producto.precioUSD.toFixed(2)}`, 'p-3 font-semibold');
        celda(fila, `${(producto.precioUSD * estado.tasa).toFixed(2)} Bs`, 'p-3 text-gray-600');
        celda(fila, producto.stock, 'p-3 font-bold');
        const acciones = celda(fila, '', 'p-3 text-center space-x-2');
        botonAccion(acciones, {
          etiqueta: `Editar ${producto.nombre}`,
          texto: 'Editar',
          icono: 'bi-pencil-fill',
          clases: 'text-pinkPastelText hover:text-pinkPastelDark font-bold text-xs',
          accion: () => editarProducto(producto)
        });
        botonAccion(acciones, {
          etiqueta: `Eliminar ${producto.nombre}`,
          icono: 'bi-trash-fill',
          clases: 'text-red-500 hover:text-red-700 font-bold text-xs',
          accion: () => eliminarProducto(producto)
        });
      }
    }

    /** Dibuja las existencias filtradas por código o nombre, sin distinguir mayúsculas. */
    function renderExistencias() {
      const consulta = buscador.value.toLowerCase();
      const productos = estado.productos.filter((producto) => {
        return producto.codigo.toLowerCase().includes(consulta)
          || producto.nombre.toLowerCase().includes(consulta);
      });
      tablaExistencias.replaceChildren();
      if (productos.length === 0) {
        filaVacia(tablaExistencias, 5, 'No se encontraron existencias.');
      }

      for (const producto of productos) {
        const fila = tablaExistencias.insertRow();
        const colorStock = producto.stock <= 3 ? 'text-red-500' : 'text-gray-700';
        fila.className = 'hover:bg-pinkPastelBg/40';
        celda(fila, producto.codigo, 'p-3 font-mono text-xs');
        celda(fila, producto.nombre, 'p-3 font-bold text-gray-700');
        celda(fila, `${producto.stock} unid.`, `p-3 text-center font-extrabold ${colorStock}`);
        celda(fila, `$${producto.precioUSD.toFixed(2)}`, 'p-3 text-right font-bold text-pinkPastelDark');
        celda(fila, `${(producto.precioUSD * estado.tasa).toFixed(2)} Bs`, 'p-3 text-right text-gray-600');
      }
    }

    formulario.addEventListener('submit', guardarProducto);
    precio.addEventListener('input', convertirPrecio);
    buscador.addEventListener('input', renderExistencias);
    porId('limpiarProducto').addEventListener('click', limpiarFormulario);

    return {
      /** Dibuja el depósito y descarta la edición si cambió la revisión del producto. */
      mostrarDeposito() {
        if (productoEnEdicion && !estado.productos.some(({ id, revision }) =>
          id === productoEnEdicion.id && revision === productoEnEdicion.revision)) {
          limpiarFormulario();
        }
        if (precio.value) convertirPrecio();
        renderDeposito();
      },
      mostrarExistencias: renderExistencias
    };
  };
})();

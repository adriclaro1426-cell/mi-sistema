/**
 * Cliente de la API y estado de caja compartido por las vistas del navegador.
 * @module js/estado
 */

/**
 * Estado de caja y operaciones disponibles para los controladores de la interfaz.
 * Cada escritura aplica los datos actualizados que devuelve el servidor.
 * @typedef {Object} EstadoPos
 * @global
 * @property {number} tasa Tasa en Bs por USD.
 * @property {?string} tasaBcvFecha Fecha valor AAAA-MM-DD si la tasa viene del BCV.
 * @property {module:server/inventario~Producto[]} productos Catálogo de la última respuesta aplicada.
 * @property {number} ventasHoy Total en USD para la fecha comercial.
 * @property {string} fecha Fecha comercial AAAA-MM-DD. Cadena vacía antes de la primera carga.
 * @property {function(Object=): Promise<void>} cargar Refresca el estado. Con `inicio: true`, permite comprobar si existe una sesión sin mostrar el aviso de vencimiento.
 * @property {function(string): Promise<void>} abrirSesion Autentica con la clave de caja y carga los datos de la sesión.
 * @property {function(string): Promise<void>} abrirDeposito Autoriza cambios en el inventario con la clave de depósito.
 * @property {function((string|number)): Promise<void>} guardarTasa Guarda la tasa en Bs por USD.
 * @property {function(): Promise<void>} actualizarTasaBcv Consulta y aplica al estado la tasa oficial de la caja.
 * @property {function(module:server/validacion~DatosProducto, module:server/inventario~Producto=): Promise<void>} guardarProducto Crea el producto o usa el identificador y la revisión del registro anterior para editarlo.
 * @property {function(module:server/inventario~Producto): Promise<void>} eliminarProducto Envía el identificador y la revisión para eliminar el producto.
 * @property {function(string): Promise<module:server/ventas~Venta[]>} consultarVentas Consulta las ventas activas para una fecha AAAA-MM-DD.
 * @property {function(number): Promise<void>} anularVenta Anula la venta por su identificador interno.
 * @property {function(module:server/ventas~SolicitudVenta, string): Promise<module:server/ventas~Venta>} registrarVenta Envía el cobro con una clave de idempotencia y devuelve la venta confirmada.
 */

/**
 * Crea el cliente y sus datos iniciales. Las consultas leen la sesión del navegador.
 * @memberof POS
 * @static
 * @param {function(): void} alExpirarSesion Manejador del estado 401 durante el uso de la caja.
 * @returns {EstadoPos} Cliente de la API y datos de caja.
 */
POS.crearEstado = (alExpirarSesion) => {
  'use strict';

  let datos = { tasa: 36.50, tasaBcvFecha: null, productos: [], ventasHoy: 0, fecha: '' };
  let generacion = 0;

  /**
   * Envía una solicitud a la API con un tiempo límite de 15 segundos.
   * Adjunta el estado HTTP al error cuando el servidor devuelve un fallo en JSON.
   * @param {string} ruta Ruta relativa a `/api`.
   * @param {Object} [opciones] Opciones de la solicitud.
   * @param {string} [opciones.metodo=GET] Método HTTP.
   * @param {Object} [opciones.cuerpo] Contenido que se serializa como JSON.
   * @param {string} [opciones.clave] Valor del encabezado Idempotency-Key.
   * @param {boolean} [opciones.inicio=false] Indica una operación de inicio de sesión o restauración.
   * @returns {Promise<*>} Respuesta decodificada, o `undefined` si el servidor devuelve 204.
   * @throws {Error} Si falla la solicitud, la lectura del JSON o la operación en el servidor.
   */
  async function solicitar(ruta, { metodo = 'GET', cuerpo, clave, inicio = false } = {}) {
    const headers = {};
    if (cuerpo !== undefined) headers['Content-Type'] = 'application/json';
    if (clave) headers['Idempotency-Key'] = clave;

    let respuesta;
    try {
      respuesta = await fetch(`/api${ruta}`, {
        method: metodo,
        headers,
        body: JSON.stringify(cuerpo),
        signal: AbortSignal.timeout(15_000)
      });
    } catch {
      throw new Error('No se pudo conectar con el servidor local.');
    }
    if (respuesta.status === 204) return;

    const resultado = await respuesta.json();
    if (!respuesta.ok) {
      if (respuesta.status === 401 && !inicio) alExpirarSesion();
      const error = new Error(resultado.error || 'No se pudo completar la operación.');
      error.estado = respuesta.status;
      throw error;
    }
    return resultado;
  }

  /**
   * Reemplaza el estado visible e invalida las lecturas iniciadas antes.
   * @param {module:server/inventario~EstadoCaja} estado Estado recibido de la API.
   */
  function aplicar(estado) {
    ++generacion;
    datos = estado;
  }

  /**
   * Consulta el estado y solo lo aplica si sigue siendo la lectura vigente.
   * @param {Object} [opciones] Opciones de carga.
   * @param {boolean} [opciones.inicio=false] Indica que se está comprobando la sesión inicial.
   * @returns {Promise<void>} Finaliza cuando termina la consulta.
   */
  async function cargar({ inicio = false } = {}) {
    const consulta = ++generacion;
    const estado = await solicitar('/estado', { inicio });
    if (consulta === generacion) aplicar(estado);
  }

  /**
   * Ejecuta una escritura y aplica el estado que devuelve el servidor.
   * @param {string} ruta Ruta relativa a `/api`.
   * @param {string} metodo Método HTTP de la escritura.
   * @param {Object} [cuerpo] Datos de la modificación.
   * @returns {Promise<void>} Finaliza cuando se aplica la respuesta.
   */
  async function modificar(ruta, metodo, cuerpo) {
    aplicar(await solicitar(ruta, { metodo, cuerpo }));
  }

  return {
    get tasa() { return datos.tasa; },
    get tasaBcvFecha() { return datos.tasaBcvFecha; },
    get productos() { return datos.productos; },
    get ventasHoy() { return datos.ventasHoy; },
    get fecha() { return datos.fecha; },
    cargar,
    async abrirSesion(clave) {
      aplicar(await solicitar('/sesion', { metodo: 'POST', cuerpo: { clave }, inicio: true }));
    },
    abrirDeposito: (clave) => solicitar('/sesion/deposito', { metodo: 'POST', cuerpo: { clave } }),
    guardarTasa: (tasa) => modificar('/tasa', 'PUT', { tasa }),
    actualizarTasaBcv: () => modificar('/tasa/bcv', 'POST'),
    guardarProducto: (producto, anterior) => anterior
      ? modificar(`/productos/${anterior.id}`, 'PUT', { ...producto, revision: anterior.revision })
      : modificar('/productos', 'POST', producto),
    eliminarProducto: ({ id, revision }) => modificar(`/productos/${id}`, 'DELETE', { revision }),
    consultarVentas: (fecha) => solicitar(`/ventas?fecha=${encodeURIComponent(fecha)}`),
    anularVenta: (id) => modificar(`/ventas/${id}`, 'DELETE'),
    async registrarVenta(cuerpo, clave) {
      const resultado = await solicitar('/ventas', { metodo: 'POST', cuerpo, clave });
      aplicar(resultado.estado);
      return resultado.venta;
    }
  };
};

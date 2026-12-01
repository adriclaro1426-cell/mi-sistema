/**
 * Registro, consulta y anulación de ventas. El registro confirma la venta y el
 * descuento de existencias en una misma transacción.
 * @module server/ventas
 */

import { createHash } from 'node:crypto';
import { transaccion } from './base.js';
import { tasaVigente } from './inventario.js';
import { ErrorPos, centavos, convertirBs, entero, fechaCaja, horaCaja, limitarImporte, texto } from './validacion.js';

const camposPago = {
  pago_movil: 'pagoMovil',
  punto: 'punto',
  efectivo_bs: 'efectivoBS',
  efectivo_usd: 'efectivoUSD'
};
const pagosVacios = { pagoMovil: 0, punto: 0, efectivoBS: 0, efectivoUSD: 0 };

/**
 * Desglose por método. En SQLite los valores están en centavos de la moneda
 * indicada. En las respuestas de la API están expresados en Bs o USD.
 * @typedef {Object} PagosVenta
 * @property {number} pagoMovil Pago móvil en bolívares.
 * @property {number} punto Pago con punto de venta en bolívares.
 * @property {number} efectivoBS Efectivo en bolívares.
 * @property {number} efectivoUSD Efectivo en dólares.
 */

/**
 * Línea de la solicitud de cobro.
 * @typedef {Object} ItemSolicitud
 * @property {number} [productoId] Identificador del catálogo. Se omite para un cargo manual.
 * @property {string} [nombre] Concepto obligatorio para un cargo manual.
 * @property {number|string} precioUSD Precio en dólares que vio el operador o importe unitario del cargo manual.
 * @property {number} cant Cantidad entera positiva.
 */

/**
 * @typedef {Object} SolicitudVenta
 * @property {ItemSolicitud[]} items Entre 1 y 200 líneas del carrito.
 * @property {string} [cliente] Nombre del cliente. Por defecto, GENERAL.
 * @property {number|string} tasa Tasa en Bs por USD que vio el operador.
 * @property {'pago_movil'|'punto'|'efectivo_bs'|'efectivo_usd'|'mixto'} metodo Método de cobro.
 * @property {Object<string, (number|string)>} [pagos] Importes para el método mixto, con los campos de PagosVenta. Los campos omitidos valen cero.
 */

/**
 * @typedef {Object} ItemVenta
 * @property {string} codigo Código al momento de la venta o PRECIO-AGR para un cargo manual.
 * @property {string} nombre Nombre registrado en la venta.
 * @property {number} precioUSD Precio unitario histórico en dólares.
 * @property {number} cant Unidades vendidas.
 */

/**
 * @typedef {Object} Venta
 * @property {number} clave Identificador interno para operar sobre la venta.
 * @property {string} id Número de control para el historial y los reportes.
 * @property {string} fecha Fecha comercial en formato AAAA-MM-DD.
 * @property {string} hora Hora registrada para el ticket.
 * @property {string} cliente Nombre registrado del cliente.
 * @property {?number} tasa Tasa aplicada en Bs por USD. Nula cuando falta en el historial importado.
 * @property {number} totalUSD Total en dólares.
 * @property {number} totalBS Total en bolívares.
 * @property {PagosVenta} pagos Importes cobrados en las monedas correspondientes.
 * @property {boolean} anulada Indica que la venta fue retirada del cierre.
 * @property {ItemVenta[]} items Líneas en el orden del carrito.
 */

/**
 * @typedef {Object} ItemEnCentavos
 * @property {number} cantidad Unidades de la línea.
 * @property {number} precio Precio unitario en centavos de USD.
 * @property {number} [productoId] Identificador del catálogo durante la validación.
 * @property {string} [codigo] Código incorporado antes de insertar la línea.
 * @property {string} [nombre] Nombre incorporado antes de insertar la línea.
 */

/**
 * Normaliza la solicitud y convierte a centavos los importes del cliente.
 * @param {SolicitudVenta} datos Solicitud recibida por la API.
 * @returns {{items: ItemEnCentavos[], metodo: string, pagos: PagosVenta, cliente: string, tasa: number}} Solicitud normalizada.
 * @throws {ErrorPos} Con estado 400 cuando la solicitud es inválida.
 */
function prepararSolicitud(datos) {
  if (!Array.isArray(datos?.items) || datos.items.length === 0 || datos.items.length > 200) {
    throw new ErrorPos(400, 'Incluye entre 1 y 200 renglones en el carrito.');
  }
  const items = datos.items.map((item) => {
    const cantidad = entero(item?.cant, 'La cantidad', 1, 1_000_000_000);
    const precio = centavos(item?.precioUSD, 'El precio');
    if (item.productoId === undefined) {
      if (!precio) throw new ErrorPos(400, 'El cargo manual debe ser mayor que cero.');
      return { codigo: 'PRECIO-AGR', nombre: texto(item.nombre, 'El concepto', 200), cantidad, precio };
    }
    return { productoId: entero(item.productoId, 'El producto'), cantidad, precio };
  });
  const metodo = datos.metodo;
  if (metodo !== 'mixto' && !Object.hasOwn(camposPago, metodo)) {
    throw new ErrorPos(400, 'El método de pago es inválido.');
  }
  const pagos = Object.fromEntries(Object.keys(pagosVacios).map((campo) => [
    campo, metodo === 'mixto' ? centavos(datos.pagos?.[campo] ?? 0, 'El pago parcial') : 0
  ]));
  return {
    items,
    metodo,
    pagos,
    cliente: texto(datos.cliente === '' || datos.cliente == null ? 'GENERAL' : datos.cliente, 'El cliente', 200),
    tasa: centavos(datos.tasa, 'La tasa', 1)
  };
}

/**
 * Valida la cobertura del pago mixto o asigna el total al método elegido.
 * En el segundo caso completa el objeto de pagos recibido.
 * @param {{metodo: string, pagos: PagosVenta, tasa: number}} solicitud Datos de cobro en centavos, con la tasa en centésimas.
 * @param {number} totalUSD Total de la venta en centavos de USD.
 * @param {number} totalBS Total de la venta en centavos de bolívar.
 * @returns {PagosVenta} Desglose en centavos de la moneda de cada método.
 * @throws {ErrorPos} Con estado 422 si el pago mixto no cubre la venta.
 */
function calcularPagos(solicitud, totalUSD, totalBS) {
  const { metodo, pagos, tasa } = solicitud;
  if (metodo !== 'mixto') {
    pagos[camposPago[metodo]] = metodo === 'efectivo_usd' ? totalUSD : totalBS;
    return pagos;
  }
  const bolivares = pagos.pagoMovil + pagos.punto + pagos.efectivoBS;
  const faltanteUSD = Math.max(0, totalUSD - pagos.efectivoUSD);
  if (bolivares < convertirBs(faltanteUSD, tasa)) {
    throw new ErrorPos(422, 'El pago recibido no cubre el total de la venta.');
  }
  return pagos;
}

/**
 * Convierte los valores de SQLite a los datos usados por la interfaz.
 * @param {Object} fila Registro de la tabla ventas.
 * @param {Object[]} items Filas de lineas_venta en orden de posición.
 * @returns {Venta} Venta con importes en unidades monetarias.
 */
function formatearVenta(fila, items) {
  return {
    clave: fila.id,
    id: fila.referencia_legada ?? `VEN-${String(fila.id).padStart(6, '0')}`,
    fecha: fila.fecha,
    hora: fila.hora,
    cliente: fila.cliente,
    tasa: fila.tasa_cent === null ? null : fila.tasa_cent / 100,
    totalUSD: fila.total_usd / 100,
    totalBS: fila.total_bs / 100,
    pagos: {
      pagoMovil: fila.pago_movil / 100,
      punto: fila.punto / 100,
      efectivoBS: fila.efectivo_bs / 100,
      efectivoUSD: fila.efectivo_usd / 100
    },
    anulada: fila.anulada_en !== null,
    items: items.map((item) => ({
      codigo: item.codigo,
      nombre: item.nombre,
      precioUSD: item.precio_cent / 100,
      cant: item.cantidad
    }))
  };
}

/**
 * @param {DatabaseSync} db Conexión SQLite inicializada.
 * @param {Object} fila Registro de venta ya consultado.
 * @returns {Venta} Venta con sus líneas, ordenadas por posición.
 */
function ventaPorId(db, fila) {
  const items = db.prepare('SELECT * FROM lineas_venta WHERE venta_id = ? ORDER BY posicion').all(fila.id);
  return formatearVenta(fila, items);
}

/**
 * Inserta la cabecera y las líneas de una venta dentro de la transacción
 * iniciada por quien llama. Se usa en el cobro y en la importación.
 * @param {DatabaseSync} db Conexión con una transacción de escritura activa.
 * @param {Object} venta Cabecera preparada para SQLite.
 * @param {string} venta.fecha Fecha comercial en formato AAAA-MM-DD.
 * @param {string} venta.hora Hora que se muestra en el historial.
 * @param {string} venta.cliente Nombre registrado del cliente.
 * @param {number} venta.totalUSD Total en centavos de USD.
 * @param {number} venta.totalBS Total en centavos de bolívar.
 * @param {PagosVenta} venta.pagos Desglose en centavos por moneda.
 * @param {number} [venta.tasa] Tasa en centésimas de Bs por USD.
 * @param {string} [venta.registradaEn] Instante de registro en ISO 8601.
 * @param {string} [venta.solicitud] Clave de idempotencia de un cobro.
 * @param {string} [venta.huella] Huella del cobro normalizado.
 * @param {string} [venta.referencia] Número de control de una venta importada.
 * @param {ItemEnCentavos[]} items Líneas con código, nombre, cantidad y precio ya validados.
 * @returns {number} Identificador interno generado por SQLite.
 * @throws {Error} Si falla la escritura de la cabecera o de una línea.
 */
export function insertarVenta(db, venta, items) {
  const resultado = db.prepare(`
    INSERT INTO ventas (
      solicitud, huella, referencia_legada, fecha, hora, registrada_en, cliente, tasa_cent,
      total_usd, total_bs, pago_movil, punto, efectivo_bs, efectivo_usd
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    venta.solicitud ?? null, venta.huella ?? null, venta.referencia ?? null,
    venta.fecha, venta.hora, venta.registradaEn ?? null, venta.cliente, venta.tasa ?? null,
    venta.totalUSD, venta.totalBS, venta.pagos.pagoMovil, venta.pagos.punto,
    venta.pagos.efectivoBS, venta.pagos.efectivoUSD
  );
  const id = resultado.lastInsertRowid;
  const insertarLinea = db.prepare(`
    INSERT INTO lineas_venta (venta_id, posicion, codigo, nombre, precio_cent, cantidad)
    VALUES (?, ?, ?, ?, ?, ?)
  `);
  for (const [posicion, item] of items.entries()) {
    insertarLinea.run(id, posicion, item.codigo, item.nombre, item.precio, item.cantidad);
  }
  return id;
}

/**
 * Verifica tasa, precios, stock y pago antes de confirmar la venta. Una clave
 * y una solicitud previamente confirmadas devuelven la venta original.
 * @param {DatabaseSync} db Conexión SQLite inicializada.
 * @param {SolicitudVenta} datos Solicitud de cobro de la interfaz.
 * @param {string} claveSolicitud Valor del encabezado Idempotency-Key.
 * @param {Date} [ahora] Instante del cobro. Por defecto, el instante actual.
 * @returns {{repetida: boolean, venta: Venta}} Venta confirmada e indicador de reintento.
 * @throws {ErrorPos} Con estado 400 por entradas inválidas, 409 por conflictos de precio, tasa, stock o clave, o 422 por pago insuficiente.
 */
export function registrarVenta(db, datos, claveSolicitud, ahora = new Date()) {
  const clave = texto(claveSolicitud, 'La clave de la solicitud', 128);
  const solicitud = prepararSolicitud(datos);
  const huella = createHash('sha256').update(JSON.stringify(solicitud)).digest('hex');

  return transaccion(db, () => {
    const existente = db.prepare('SELECT * FROM ventas WHERE solicitud = ?').get(clave);
    if (existente) {
      if (existente.huella !== huella) throw new ErrorPos(409, 'Esa solicitud ya se usó para otra venta.');
      return { repetida: true, venta: ventaPorId(db, existente) };
    }
    const tasa = tasaVigente(db);
    if (tasa !== solicitud.tasa) throw new ErrorPos(409, 'La tasa cambió. Revisa el total antes de cobrar.');

    const buscarProducto = db.prepare('SELECT * FROM productos WHERE id = ?');
    const cantidades = new Map();
    const items = solicitud.items.map((item) => {
      if (!item.productoId) return item;
      const producto = buscarProducto.get(item.productoId);
      if (!producto) throw new ErrorPos(409, 'Un producto ya no está disponible.');
      if (producto.precio_cent !== item.precio) {
        throw new ErrorPos(409, `El precio de ${producto.nombre} cambió. Revisa el carrito.`);
      }
      const cantidadTotal = (cantidades.get(producto.id) ?? 0) + item.cantidad;
      if (cantidadTotal > producto.stock) {
        throw new ErrorPos(409, `No hay existencias suficientes para ${producto.nombre}.`);
      }
      cantidades.set(producto.id, cantidadTotal);
      return { ...item, codigo: producto.codigo, nombre: producto.nombre };
    });

    const totalUSD = limitarImporte(items.reduce((total, item) => {
      return total + BigInt(item.precio) * BigInt(item.cantidad);
    }, 0n));
    const totalBS = convertirBs(totalUSD, tasa);
    const pagos = calcularPagos(solicitud, totalUSD, totalBS);

    const descontar = db.prepare('UPDATE productos SET stock = stock - ?, revision = revision + 1 WHERE id = ?');
    for (const [id, cantidad] of cantidades) descontar.run(cantidad, id);
    const id = insertarVenta(db, {
      solicitud: clave, huella, fecha: fechaCaja(ahora), hora: horaCaja(ahora), registradaEn: ahora.toISOString(),
      cliente: solicitud.cliente, tasa, totalUSD, totalBS, pagos
    }, items);
    const fila = db.prepare('SELECT * FROM ventas WHERE id = ?').get(id);
    return { repetida: false, venta: ventaPorId(db, fila) };
  });
}

/**
 * @param {DatabaseSync} db Conexión SQLite inicializada.
 * @param {string} fecha Fecha comercial validada en formato AAAA-MM-DD.
 * @returns {Venta[]} Ventas activas de la fecha, ordenadas por identificador interno.
 */
export function ventasPorFecha(db, fecha) {
  const ventas = db.prepare('SELECT * FROM ventas WHERE fecha = ? AND anulada_en IS NULL ORDER BY id').all(fecha);
  const lineas = db.prepare(`
    SELECT l.* FROM ventas v JOIN lineas_venta l ON l.venta_id = v.id
    WHERE v.fecha = ? AND v.anulada_en IS NULL ORDER BY l.venta_id, l.posicion
  `).all(fecha);
  const porVenta = Map.groupBy(lineas, (linea) => linea.venta_id);
  return ventas.map((venta) => formatearVenta(venta, porVenta.get(venta.id) ?? []));
}

/**
 * Marca la venta como anulada y la retira del cierre. La reposición física
 * se registra por separado mediante un ajuste en el depósito.
 * @param {DatabaseSync} db Conexión SQLite inicializada.
 * @param {number} id Identificador interno de la venta.
 * @throws {ErrorPos} Con estado 404 si la venta no existe o ya estaba anulada.
 */
export function anularVenta(db, id) {
  const resultado = db.prepare('UPDATE ventas SET anulada_en = ? WHERE id = ? AND anulada_en IS NULL')
    .run(new Date().toISOString(), id);
  if (!resultado.changes) throw new ErrorPos(404, 'La venta ya no está en el cierre.');
}

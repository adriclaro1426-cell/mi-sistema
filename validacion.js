/**
 * Valida entradas y convierte fechas e importes a los formatos usados por la caja.
 * @module server/validacion
 */

/**
 * Datos recibidos al crear o editar un producto.
 * @typedef {Object} DatosProducto
 * @property {string} codigo Código único para buscar el producto.
 * @property {string} nombre Nombre que se muestra en caja y depósito.
 * @property {number|string} precioUSD Precio en dólares con hasta dos decimales.
 * @property {number} stock Cantidad entera no negativa.
 * @property {number} [revision] Revisión leída del servidor. Obligatoria al editar.
 */

const MAX_CENTAVOS = 1_000_000_000_000;
const zonaCaja = 'America/Caracas';
const formatoFecha = new Intl.DateTimeFormat('sv-SE', {
  timeZone: zonaCaja,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit'
});
const formatoHora = new Intl.DateTimeFormat('en-GB', {
  timeZone: zonaCaja,
  hourCycle: 'h23',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit'
});

/** Error de la aplicación con un estado HTTP y un mensaje apto para la interfaz. */
export class ErrorPos extends Error {
  /**
   * @param {number} estado Código de estado HTTP.
   * @param {string} mensaje Motivo que devuelve la API.
   */
  constructor(estado, mensaje) {
    super(mensaje);
    this.estado = estado;
  }
}

/**
 * @param {Date} [fecha] Instante que se quiere mostrar. Por defecto, el instante actual.
 * @returns {string} Fecha comercial de Caracas en formato AAAA-MM-DD.
 */
export const fechaCaja = (fecha = new Date()) => formatoFecha.format(fecha);

/**
 * @param {Date} fecha Instante que se quiere mostrar.
 * @returns {string} Hora de Caracas en formato HH:mm:ss de 24 horas.
 */
export const horaCaja = (fecha) => formatoHora.format(fecha);

/**
 * @param {*} valor Entrada en formato AAAA-MM-DD.
 * @returns {string} Fecha válida del calendario.
 * @throws {ErrorPos} Si el formato es inválido o la fecha no existe.
 */
export function validarFecha(valor) {
  if (typeof valor !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(valor)) {
    throw new ErrorPos(400, 'Usa una fecha en formato AAAA-MM-DD.');
  }
  const fecha = new Date(`${valor}T00:00:00Z`);
  if (Number.isNaN(fecha.getTime()) || fecha.toISOString().slice(0, 10) !== valor) {
    throw new ErrorPos(400, 'La fecha indicada no existe.');
  }
  return valor;
}

/**
 * Valida un texto después de quitar los espacios iniciales y finales.
 * @param {*} valor Entrada que se quiere validar.
 * @param {string} campo Nombre del campo para el mensaje de error.
 * @param {number} maximo Longitud máxima de la cadena.
 * @returns {string} Texto no vacío y sin espacios en los extremos.
 * @throws {ErrorPos} Si la entrada no es texto o incumple la longitud.
 */
export function texto(valor, campo, maximo) {
  if (typeof valor !== 'string' || !valor.trim() || valor.trim().length > maximo) {
    throw new ErrorPos(400, `${campo} debe tener entre 1 y ${maximo} caracteres.`);
  }
  return valor.trim();
}

/**
 * @param {*} valor Entrada numérica que se quiere validar.
 * @param {string} campo Nombre del campo para el mensaje de error.
 * @param {number} [minimo=1] Límite inferior inclusive.
 * @param {number} [maximo=Number.MAX_SAFE_INTEGER] Límite superior inclusive.
 * @returns {number} Entero seguro dentro del intervalo.
 * @throws {ErrorPos} Si la entrada incumple el tipo, la precisión o los límites.
 */
export function entero(valor, campo, minimo = 1, maximo = Number.MAX_SAFE_INTEGER) {
  if (!Number.isSafeInteger(valor) || valor < minimo || valor > maximo) {
    throw new ErrorPos(400, `${campo} debe ser un entero válido.`);
  }
  return valor;
}

/**
 * @param {bigint} valor Importe entero no negativo en centavos.
 * @returns {number} Importe en centavos dentro del máximo del POS.
 * @throws {ErrorPos} Si supera el máximo permitido.
 */
export function limitarImporte(valor) {
  if (valor > MAX_CENTAVOS) throw new ErrorPos(400, 'El importe supera el máximo permitido.');
  return Number(valor);
}

/**
 * Convierte un importe con hasta dos decimales a centavos enteros.
 * @param {*} valor Importe no negativo en formato decimal, como número o cadena.
 * @param {string} campo Nombre del campo para el mensaje de error.
 * @param {number} [minimo=0] Mínimo permitido en centavos.
 * @returns {number} Importe entero en centavos.
 * @throws {ErrorPos} Si el formato o los límites son inválidos.
 */
export function centavos(valor, campo, minimo = 0) {
  if (!['string', 'number'].includes(typeof valor) || !/^(?:\d{1,11}(\.\d{1,2})?|\.\d{1,2})$/.test(String(valor))) {
    throw new ErrorPos(400, `${campo} debe ser un importe no negativo con hasta dos decimales.`);
  }
  const [parteEntera, decimales = ''] = String(valor).split('.');
  const resultado = Number(parteEntera) * 100 + Number(decimales.padEnd(2, '0'));
  return entero(resultado, campo, minimo, MAX_CENTAVOS);
}

/**
 * Normaliza un producto antes de guardarlo en SQLite.
 * @param {DatosProducto} producto Datos del formulario o de la importación.
 * @returns {{codigo: string, nombre: string, precio: number, stock: number}} Producto con precio en centavos de USD.
 * @throws {ErrorPos} Si alguno de los campos es inválido.
 */
export function validarProducto(producto) {
  return {
    codigo: texto(producto?.codigo, 'El código', 100),
    nombre: texto(producto?.nombre, 'El nombre', 200),
    precio: centavos(producto?.precioUSD, 'El precio'),
    stock: entero(producto?.stock, 'El stock', 0, 1_000_000_000)
  };
}

/**
 * Convierte a bolívares con aritmética entera y redondea al centavo más próximo.
 * Un medio centavo se redondea hacia arriba.
 * @param {number} usd Importe no negativo en centavos de USD.
 * @param {number} tasa Tasa en centésimas de Bs por USD.
 * @returns {number} Importe en centavos de bolívar.
 * @throws {ErrorPos} Si el resultado supera el máximo permitido.
 */
export function convertirBs(usd, tasa) {
  return limitarImporte((BigInt(usd) * BigInt(tasa) + 50n) / 100n);
}

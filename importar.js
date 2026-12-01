/**
 * Importa el respaldo JSON de la versión anterior. La ejecución directa acepta
 * la ruta del archivo como argumento de `npm run importar`.
 * @module server/importar
 */

import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { abrirBase, transaccion } from './base.js';
import { guardarProducto, guardarTasa } from './inventario.js';
import { insertarVenta } from './ventas.js';
import { centavos, entero, texto, validarFecha } from './validacion.js';

/**
 * Venta del respaldo anterior a SQLite.
 * @typedef {Object} VentaLegada
 * @property {string} id Número de control original.
 * @property {string} fecha Fecha original en formato AAAA-MM-DD.
 * @property {string} hora Hora original que se mostró en el ticket.
 * @property {string} cliente Nombre registrado del cliente.
 * @property {number} totalUSD Total registrado en dólares.
 * @property {number} totalBS Total registrado en bolívares.
 * @property {module:server/ventas~PagosVenta} pagos Importes históricos en la moneda de cada método.
 * @property {module:server/ventas~ItemVenta[]} items Líneas del ticket con sus precios históricos.
 */

/**
 * Redondea un importe histórico a dos decimales antes de pasarlo a centavos.
 * @param {number} valor Importe no negativo del respaldo.
 * @param {string} campo Nombre del campo para el mensaje de error.
 * @returns {number} Importe en centavos.
 * @throws {Error} Si el importe es inválido o excede el límite del POS.
 */
function importeLegado(valor, campo) {
  if (typeof valor !== 'number' || !Number.isFinite(valor) || valor < 0) {
    throw new Error(`${campo} no es un importe válido.`);
  }
  return centavos(valor.toFixed(2), campo);
}

/**
 * Inserta una venta histórica con su fecha y número de control originales.
 * @param {DatabaseSync} db Conexión con la transacción de importación activa.
 * @param {VentaLegada} venta Venta del respaldo exportado por el navegador.
 * @throws {Error} Si los datos de la venta o sus líneas son inválidos.
 */
function importarFila(db, venta) {
  if (!Array.isArray(venta?.items) || venta.items.length === 0) throw new Error('Faltan los renglones.');
  const items = venta.items.map((item) => ({
    codigo: texto(item.codigo, 'El código', 100),
    nombre: texto(item.nombre, 'El nombre', 200),
    precio: importeLegado(item.precioUSD, 'El precio'),
    cantidad: entero(item.cant, 'La cantidad')
  }));
  insertarVenta(db, {
    referencia: texto(venta.id, 'La referencia', 100),
    fecha: validarFecha(venta.fecha),
    hora: texto(venta.hora, 'La hora', 32),
    cliente: texto(venta.cliente, 'El cliente', 200),
    totalUSD: importeLegado(venta.totalUSD, 'El total en dólares'),
    totalBS: importeLegado(venta.totalBS, 'El total en bolívares'),
    pagos: {
      pagoMovil: importeLegado(venta.pagos?.pagoMovil, 'Pago móvil'),
      punto: importeLegado(venta.pagos?.punto, 'Punto de venta'),
      efectivoBS: importeLegado(venta.pagos?.efectivoBS, 'Efectivo en bolívares'),
      efectivoUSD: importeLegado(venta.pagos?.efectivoUSD, 'Efectivo en dólares')
    }
  }, items);
}

/**
 * Carga el respaldo en una base sin productos ni ventas, en una sola
 * transacción. El stock del respaldo se usa como saldo inicial.
 * @param {DatabaseSync} db Conexión SQLite inicializada.
 * @param {Object} datos Respaldo exportado desde el navegador.
 * @param {?Object} [datos.config] Configuración heredada.
 * @param {number|string} [datos.config.tasa] Tasa en Bs por USD, si se exportó.
 * @param {module:server/validacion~DatosProducto[]} datos.productos Catálogo y existencias.
 * @param {VentaLegada[]} datos.ventas Ventas históricas con sus líneas y pagos.
 * @returns {{productos: number, ventas: number}} Cantidad de filas importadas por grupo.
 * @throws {Error} Si la base contiene datos o el respaldo es inválido. Un error de fila indica la posición que falló.
 */
export function importarDatos(db, datos) {
  if (!Array.isArray(datos?.productos) || !Array.isArray(datos?.ventas)) {
    throw new Error('El archivo debe contener los arreglos productos y ventas.');
  }
  return transaccion(db, () => {
    const { ocupada } = db.prepare('SELECT EXISTS(SELECT 1 FROM productos) OR EXISTS(SELECT 1 FROM ventas) AS ocupada').get();
    if (ocupada) throw new Error('La importación requiere una base sin productos ni ventas.');
    if (datos.config?.tasa !== undefined) guardarTasa(db, datos.config.tasa);
    for (const [i, producto] of datos.productos.entries()) {
      try {
        guardarProducto(db, producto);
      } catch (error) {
        throw new Error(`Producto ${i + 1}: ${error.message}`, { cause: error });
      }
    }
    for (const [i, venta] of datos.ventas.entries()) {
      try {
        importarFila(db, venta);
      } catch (error) {
        throw new Error(`Venta ${i + 1}: ${error.message}`, { cause: error });
      }
    }
    return { productos: datos.productos.length, ventas: datos.ventas.length };
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  let db;
  try {
    const archivo = process.argv[2];
    if (!archivo) throw new Error('Indica el archivo con npm run importar -- ruta/al/archivo.json');
    const datos = JSON.parse(readFileSync(archivo, 'utf8').replace(/^\uFEFF/, ''));
    db = abrirBase();
    const { productos, ventas } = importarDatos(db, datos);
    console.log(`Importación completada con ${productos} productos y ${ventas} ventas.`);
  } catch (error) {
    process.exitCode = 1;
    console.error(error.message);
  } finally {
    db?.close();
  }
}

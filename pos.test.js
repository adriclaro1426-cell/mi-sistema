/**
 * Pruebas del contrato HTTP, la persistencia y la importación histórica del POS.
 * @module test/pos
 */

import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtempSync, readFileSync, rmdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { crearApp } from '../server/app.js';
import { abrirBase } from '../server/base.js';
import { consultarTasaBcv } from '../server/bcv.js';
import { importarDatos } from '../server/importar.js';
import { actualizarTasaBcv, estadoCaja, guardarProducto, guardarTasa } from '../server/inventario.js';
import { registrarVenta, ventasPorFecha } from '../server/ventas.js';

const ahora = new Date('2026-11-17T02:24:51.000Z');
const fecha = '2026-11-16';
const producto = { codigo: '001', nombre: 'Café molido', precioUSD: '4.25', stock: 2 };
const pagoMixto = { pagoMovil: 200, punto: 50, efectivoBS: 50, efectivoUSD: 4 };
/**
 * @param {number} id Identificador del producto de prueba.
 * @param {Object} [cambios] Campos del pedido que el caso necesita sustituir.
 * @returns {module:server/ventas~SolicitudVenta} Solicitud para un cobro mixto.
 */
const pedido = (id, cambios = {}) => ({
  tasa: 50,
  cliente: 'Cliente de prueba',
  items: [{ productoId: id, precioUSD: 4.25, cant: 2 }, { nombre: 'Envoltura', precioUSD: 1.50, cant: 1 }],
  metodo: 'mixto',
  pagos: pagoMixto,
  ...cambios
});

/**
 * Reserva una ruta SQLite y registra su limpieza al terminar la prueba.
 * @param {TestContext} t Contexto de la prueba.
 * @returns {string} Ruta del archivo SQLite temporal.
 */
function rutaTemporal(t) {
  const carpeta = mkdtempSync(join(tmpdir(), 'pos-pruebas-'));
  const ruta = join(carpeta, 'pos.sqlite');
  t.after(() => {
    for (const archivo of [ruta, ruta + '-wal', ruta + '-shm']) rmSync(archivo, { force: true });
    rmdirSync(carpeta);
  });
  return ruta;
}

test('la migración BCV conserva la tasa de una base existente y persiste la fecha valor', async (t) => {
  const ruta = rutaTemporal(t);
  const anterior = new DatabaseSync(ruta);
  anterior.exec(readFileSync(new URL('../server/esquema.sql', import.meta.url), 'utf8'));
  anterior.exec('UPDATE configuracion SET tasa_cent = 8750 WHERE id = 1');
  anterior.close();

  let db = abrirBase(ruta);
  try {
    assert.equal(estadoCaja(db, fecha).tasa, 87.5);
    assert.equal(estadoCaja(db, fecha).tasaBcvFecha, null);
    await actualizarTasaBcv(db, fecha, async () => ({ fecha, tasaCent: 9005 }));
    await assert.rejects(
      actualizarTasaBcv(db, fecha, async () => ({ fecha: '2026-11-13', tasaCent: 7900 })),
      { estado: 409 }
    );
    db.close();
    db = abrirBase(ruta);
    assert.equal(estadoCaja(db, fecha).tasa, 90.05);
    assert.equal(estadoCaja(db, fecha).tasaBcvFecha, fecha);
  } finally {
    if (db.isOpen) db.close();
  }
});

test('una consulta BCV en curso respeta una edición manual posterior', async () => {
  const db = abrirBase(':memory:');
  try {
    const { promise, resolve } = Promise.withResolvers();
    const pendiente = actualizarTasaBcv(db, fecha, () => promise);
    guardarTasa(db, 325);
    resolve({ fecha, tasaCent: 30000 });
    await assert.rejects(pendiente, { estado: 409 });
    assert.equal(estadoCaja(db, fecha).tasa, 325);
    assert.equal(estadoCaja(db, fecha).tasaBcvFecha, null);
  } finally {
    db.close();
  }
});

test('API de caja con permisos, cobro, idempotencia y cierre en Caracas', async (t) => {
  const db = abrirBase(':memory:');
  let falloBcv = false;
  const consultarBcv = (dia) => consultarTasaBcv(dia, async () => falloBcv
    ? new Response(null, { status: 503 })
    : Response.json([
      { fuente: 'oficial', fecha: '2026-11-17', promedio: 52.15 },
      { fuente: 'paralelo', fecha: '2026-11-16', promedio: 100 },
      { fuente: 'oficial', fecha: '2026-11-13', promedio: 49.16 },
      { fuente: 'oficial', fecha: '2026-11-16', promedio: 50.005 }
    ]));
  const app = crearApp({ db, claveCaja: 'caja-ejemplo', claveDeposito: 'deposito-ejemplo', reloj: () => ahora, consultarBcv });
  const servidor = app.listen(0, '127.0.0.1');
  t.after(async () => {
    await new Promise((resolve) => servidor.close(resolve));
    db.close();
  });
  await once(servidor, 'listening');
  const origen = `http://127.0.0.1:${servidor.address().port}`;
  let cookie;
  /**
   * Envía una solicitud al servidor de prueba y conserva la cookie de sesión.
   * @param {string} metodo Método HTTP.
   * @param {string} rutaApi Ruta relativa a `/api`.
   * @param {Object} [cuerpo] Datos en JSON.
   * @param {string} [clave] Clave de idempotencia opcional.
   * @param {Object<string, string>} [encabezados] Encabezados específicos del caso.
   * @returns {Promise<{status: number, datos: *}>} Estado HTTP y respuesta, con datos nulos para 204.
   */
  async function api(metodo, rutaApi, cuerpo, clave, encabezados = {}) {
    const headers = { ...encabezados };
    if (cuerpo !== undefined) headers['Content-Type'] = 'application/json';
    if (cookie) headers.Cookie = cookie;
    if (clave) headers['Idempotency-Key'] = clave;
    const respuesta = await fetch(origen + '/api' + rutaApi, { method: metodo, headers, body: JSON.stringify(cuerpo) });
    if (respuesta.headers.has('set-cookie')) cookie = respuesta.headers.get('set-cookie').split(';')[0];
    return { status: respuesta.status, datos: respuesta.status === 204 ? null : await respuesta.json() };
  }

  assert.equal((await api('GET', '/estado')).status, 401);
  assert.equal((await api('POST', '/tasa/bcv')).status, 401);
  assert.equal((await api('POST', '/sesion', { clave: 'incorrecta' })).status, 401);
  assert.equal((await api('POST', '/sesion', { clave: 'caja-ejemplo' })).status, 200);
  assert.equal((await api('PUT', '/tasa', { tasa: 50 }, undefined, { Origin: 'https://otro.example' })).status, 403);
  assert.equal((await api('POST', '/productos', producto)).status, 403);
  assert.equal((await api('POST', '/sesion/deposito', { clave: 'incorrecta' })).status, 403);
  assert.equal((await api('POST', '/sesion/deposito', { clave: 'deposito-ejemplo' })).status, 204);
  assert.equal((await api('PUT', '/tasa', { tasa: 0 })).status, 400);
  const oficial = await api('POST', '/tasa/bcv');
  assert.equal(oficial.status, 200);
  assert.equal(oficial.datos.tasa, 50.01);
  assert.equal(oficial.datos.tasaBcvFecha, fecha);
  falloBcv = true;
  assert.equal((await api('POST', '/tasa/bcv')).status, 502);
  assert.equal((await api('GET', '/estado')).datos.tasa, 50.01);
  const manual = (await api('PUT', '/tasa', { tasa: 50 })).datos;
  assert.equal(manual.tasa, 50);
  assert.equal(manual.tasaBcvFecha, null);
  const alta = await api('POST', '/productos', producto);
  assert.equal(alta.status, 201);
  const [registro] = alta.datos.productos;
  assert.equal((await api('POST', '/productos', producto)).status, 409);

  const insuficiente = pedido(registro.id, { pagos: { efectivoUSD: 1 } });
  assert.equal((await api('POST', '/ventas', insuficiente, 'venta-insuficiente')).status, 422);
  assert.equal((await api('POST', '/ventas', pedido(registro.id, { tasa: 51 }), 'tasa-obsoleta')).status, 409);
  const datos = pedido(registro.id);
  const [primera, segunda] = await Promise.all([
    api('POST', '/ventas', datos, 'solicitud-a'),
    api('POST', '/ventas', datos, 'solicitud-b')
  ]);
  assert.deepEqual([primera.status, segunda.status].sort(), [201, 409]);
  const confirmada = primera.status === 201 ? primera : segunda;
  const clave = primera.status === 201 ? 'solicitud-a' : 'solicitud-b';
  const venta = confirmada.datos.venta;
  assert.equal(venta.totalUSD, 10);
  assert.equal(venta.totalBS, 500);
  assert.equal(venta.fecha, fecha);
  assert.equal(venta.hora, '22:24:51');
  assert.deepEqual(venta.pagos, pagoMixto);
  assert.equal((await api('PUT', `/productos/${registro.id}`, { ...producto, revision: registro.revision })).status, 409);
  assert.equal((await api('POST', '/ventas', datos, clave)).datos.venta.clave, venta.clave);
  assert.equal((await api('POST', '/ventas', { ...datos, cliente: 'Otro' }, clave)).status, 409);
  assert.equal((await api('GET', `/ventas?fecha=${fecha}`)).datos.length, 1);
  assert.deepEqual((await api('GET', '/ventas?fecha=2026-11-17')).datos, []);
  assert.equal((await api('GET', '/ventas?fecha=2026-02-30')).status, 400);

  assert.equal(confirmada.datos.estado.productos[0].stock, 0);
  const anulacion = await api('DELETE', `/ventas/${venta.clave}`);
  assert.equal(anulacion.status, 200);
  assert.equal(anulacion.datos.ventasHoy, 0);
  assert.equal(anulacion.datos.productos[0].stock, 0);
  assert.equal((await api('POST', '/ventas', datos, clave)).datos.venta.anulada, true);
  const eliminado = await api('DELETE', `/productos/${registro.id}`, {
    revision: anulacion.datos.productos[0].revision
  });
  assert.deepEqual(eliminado.datos.productos, []);
});

test('stock, venta y clave de reintento sobreviven después de cerrar SQLite', (t) => {
  const ruta = rutaTemporal(t);
  const datos = pedido(1, { tasa: 36.5 });
  const db = abrirBase(ruta);
  let venta;
  try {
    guardarProducto(db, producto);
    venta = registrarVenta(db, datos, 'caja-1', ahora).venta;
  } finally {
    db.close();
  }

  const abiertaDeNuevo = abrirBase(ruta);
  try {
    assert.equal(estadoCaja(abiertaDeNuevo, fecha).productos[0].stock, 0);
    assert.equal(ventasPorFecha(abiertaDeNuevo, fecha)[0].clave, venta.clave);
    assert.equal(registrarVenta(abiertaDeNuevo, datos, 'caja-1', ahora).repetida, true);
  } finally {
    abiertaDeNuevo.close();
  }
});

test('revierte el descuento si falla la inserción de un renglón', () => {
  const db = abrirBase(':memory:');
  try {
    guardarProducto(db, producto);
    db.exec(`
      CREATE TRIGGER fallo_de_prueba BEFORE INSERT ON lineas_venta
      BEGIN SELECT RAISE(ABORT, 'fallo simulado'); END;
    `);
    assert.throws(() => registrarVenta(db, pedido(1, { tasa: 36.5 }), 'clave', ahora), /fallo simulado/);
    assert.equal(estadoCaja(db, fecha).productos[0].stock, 2);
    assert.deepEqual(ventasPorFecha(db, fecha), []);
  } finally {
    db.close();
  }
});

test('importa datos anteriores sin descontar el histórico ni duplicar la carga', () => {
  const db = abrirBase(':memory:');
  try {
    const anterior = {
      id: 'VEN-12345', fecha, hora: '22:24:51', cliente: 'Anterior',
      totalUSD: 4.25, totalBS: 212.5, pagos: { ...pagoMixto, efectivoUSD: 0 },
      items: [{ codigo: '001', nombre: 'Café molido', precioUSD: 4.25, cant: 1 }]
    };
    const exportacion = { config: { tasa: 50 }, productos: [producto], ventas: [anterior] };
    assert.throws(() => importarDatos(db, { ...exportacion, ventas: [{ ...anterior, items: [] }] }), /Venta 1/);
    assert.equal(estadoCaja(db, fecha).productos.length, 0);
    assert.equal(estadoCaja(db, fecha).tasa, 36.5);
    assert.deepEqual(importarDatos(db, exportacion), { productos: 1, ventas: 1 });
    assert.equal(estadoCaja(db, fecha).productos[0].stock, 2);
    assert.equal(ventasPorFecha(db, fecha)[0].id, anterior.id);
    assert.throws(() => importarDatos(db, exportacion), /base sin productos ni ventas/);
  } finally {
    db.close();
  }
});

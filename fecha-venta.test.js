/**
 * Regresión HTTP para el cambio de fecha comercial de las ventas en Caracas.
 * @module test/fecha-venta
 */

import assert from 'node:assert/strict';
import { once } from 'node:events';
import { test } from 'node:test';
import { crearApp } from '../server/app.js';
import { abrirBase } from '../server/base.js';

const casos = [
  ['2026-11-16T23:59:59Z', '2026-11-16', '19:59:59'],
  ['2026-11-17T00:00:00Z', '2026-11-16', '20:00:00'],
  ['2026-11-17T00:00:01Z', '2026-11-16', '20:00:01'],
  ['2026-11-17T03:59:59Z', '2026-11-16', '23:59:59'],
  ['2026-11-17T04:00:00Z', '2026-11-17', '00:00:00'],
  ['2026-11-17T04:00:01Z', '2026-11-17', '00:00:01'],
  ['2026-12-01T00:00:00Z', '2026-11-30', '20:00:00'],
  ['2026-12-01T04:00:00Z', '2026-12-01', '00:00:00'],
  ['2027-01-01T00:00:00Z', '2026-12-31', '20:00:00'],
  ['2027-01-01T04:00:00Z', '2027-01-01', '00:00:00'],
  ['2028-03-01T00:00:00Z', '2028-02-29', '20:00:00'],
  ['2028-03-01T04:00:00Z', '2028-03-01', '00:00:00']
];

test('la API agrupa las ventas por fecha de Caracas y conserva esa fecha al reintentar', async (t) => {
  const db = abrirBase(':memory:');
  let reloj;
  const app = crearApp({ db, claveCaja: 'caja-prueba', claveDeposito: 'deposito-prueba', reloj: () => reloj });
  const servidor = app.listen(0, '127.0.0.1');
  t.after(async () => {
    await new Promise((resolve) => servidor.close(resolve));
    db.close();
  });
  await once(servidor, 'listening');
  const origen = `http://127.0.0.1:${servidor.address().port}/api`;
  reloj = new Date(casos[0][0]);
  const sesion = await fetch(`${origen}/sesion`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ clave: 'caja-prueba' })
  });
  assert.equal(sesion.status, 200);
  const cookie = sesion.headers.get('set-cookie').split(';')[0];
  const { tasa } = await sesion.json();

  /**
   * @param {number} indice Identifica el cobro y su clave de idempotencia.
   * @returns {Promise<Response>} Respuesta HTTP con la venta y el estado de caja.
   */
  function cobrar(indice) {
    return fetch(`${origen}/ventas`, {
      method: 'POST',
      headers: { Cookie: cookie, 'Content-Type': 'application/json', 'Idempotency-Key': `fecha-${indice}` },
      body: JSON.stringify({
        tasa, cliente: `Caso ${indice}`, metodo: 'efectivo_usd',
        items: [{ nombre: 'Artículo de prueba', precioUSD: 1, cant: 1 }]
      })
    });
  }

  const ventasPorDia = new Map();
  for (const [indice, [instante, fecha, hora]] of casos.entries()) {
    reloj = new Date(instante);
    const respuesta = await cobrar(indice);
    assert.equal(respuesta.status, 201, instante);
    const { venta, estado } = await respuesta.json();
    assert.equal(venta.fecha, fecha, instante);
    assert.equal(venta.hora, hora, instante);
    assert.equal(estado.fecha, fecha, instante);
    const guardada = db.prepare('SELECT fecha, hora, registrada_en FROM ventas WHERE id = ?').get(venta.clave);
    assert.deepEqual({ ...guardada }, { fecha, hora, registrada_en: instante.replace('Z', '.000Z') }, instante);
    const ventas = ventasPorDia.get(fecha) ?? [];
    ventas.push(venta);
    ventasPorDia.set(fecha, ventas);
    assert.equal(estado.ventasHoy, ventas.length, instante);

    if (indice === 4) {
      const repetida = await cobrar(3);
      assert.equal(repetida.status, 200);
      const datos = await repetida.json();
      assert.deepEqual(datos.venta, ventasPorDia.get('2026-11-16')[3]);
      assert.equal(datos.estado.fecha, '2026-11-17');
      assert.equal(datos.estado.ventasHoy, 1);
    }
  }

  for (const [fecha, esperadas] of ventasPorDia) {
    const consulta = await fetch(`${origen}/ventas?fecha=${fecha}`, { headers: { Cookie: cookie } });
    assert.equal(consulta.status, 200);
    assert.deepEqual(await consulta.json(), esperadas, fecha);
  }
});

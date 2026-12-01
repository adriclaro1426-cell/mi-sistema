/**
 * Punto de entrada de la caja. Lee la configuración del entorno, abre SQLite
 * y escucha en la interfaz local.
 * @module server/servidor
 */

import { abrirBase } from './base.js';
import { crearApp } from './app.js';

const puerto = Number(process.env.PORT || '3000');
if (!Number.isInteger(puerto) || puerto < 1 || puerto > 65535) {
  throw new Error('PORT debe ser un número entre 1 y 65535.');
}

const db = abrirBase();
let app;
try {
  app = crearApp({
    db,
    claveCaja: process.env.POS_CLAVE_CAJA,
    claveDeposito: process.env.POS_CLAVE_DEPOSITO
  });
} catch (error) {
  db.close();
  throw error;
}

const servidor = app.listen(puerto, '127.0.0.1', (error) => {
  if (error) {
    console.error(`No se pudo iniciar el POS en http://127.0.0.1:${puerto}: ${error.message}`);
    db.close();
    process.exitCode = 1;
    return;
  }
  console.log(`POS disponible en http://127.0.0.1:${puerto}`);
});

/** Deja de aceptar conexiones HTTP y cierra SQLite cuando termina el servidor. */
function cerrar() {
  servidor.close(() => db.close());
}
process.once('SIGINT', cerrar);
process.once('SIGTERM', cerrar);

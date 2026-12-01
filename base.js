/**
 * Apertura e inicialización de SQLite y control de transacciones de escritura.
 * @module server/base
 */

import { mkdirSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';

const rutaPredeterminada = fileURLToPath(new URL('../data/pos.sqlite', import.meta.url));

/**
 * Ejecuta una operación síncrona en una transacción de escritura. Si la
 * operación o la confirmación fallan, revierte los cambios.
 * @template T
 * @param {DatabaseSync} db Conexión abierta, sin una transacción previa.
 * @param {function(): T} operacion Trabajo síncrono sobre la misma conexión.
 * @returns {T} Resultado de la operación tras confirmar la transacción.
 * @throws {Error} Si falla SQLite o si la operación lanza un error.
 */
export function transaccion(db, operacion) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const resultado = operacion();
    db.exec('COMMIT');
    return resultado;
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

/**
 * Abre SQLite, instala el esquema inicial cuando corresponde y configura la conexión.
 * @param {string} [ruta] Archivo SQLite o `:memory:`. Usa `POS_DB_PATH` o `data/pos.sqlite` por defecto.
 * @returns {DatabaseSync} Conexión abierta. Quien la recibe debe cerrarla.
 * @throws {Error} Si falla la apertura o el esquema tiene una versión incompatible.
 */
export function abrirBase(ruta = process.env.POS_DB_PATH || rutaPredeterminada) {
  const archivo = ruta === ':memory:' ? ruta : resolve(ruta);
  if (archivo !== ':memory:') mkdirSync(dirname(archivo), { recursive: true });

  const db = new DatabaseSync(archivo);
  try {
    db.exec('PRAGMA busy_timeout = 5000; PRAGMA foreign_keys = ON;');
    /** @returns {number} Versión del esquema registrada en SQLite. */
    const version = () => db.prepare('PRAGMA user_version').get().user_version;
    if (version() < 2) {
      transaccion(db, () => {
        if (version() === 0) db.exec(readFileSync(new URL('./esquema.sql', import.meta.url), 'utf8'));
        if (version() === 1) {
          db.exec(readFileSync(new URL('./migraciones/002-tasa-bcv.sql', import.meta.url), 'utf8'));
        }
      });
    }
    if (version() !== 2) throw new Error('La versión del archivo SQLite no es compatible.');
    db.exec('PRAGMA journal_mode = WAL; PRAGMA synchronous = FULL;');
    return db;
  } catch (error) {
    db.close();
    throw error;
  }
}

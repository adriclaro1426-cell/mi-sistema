/**
 * Sesiones de caja y autorización de depósito. La cookie transporta un
 * identificador opaco y el servidor conserva la sesión en memoria.
 * @module server/sesiones
 */

import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { ErrorPos } from './validacion.js';

const DURACION = 8 * 60 * 60 * 1000;
const COOKIE = 'pos_sesion';
/**
 * @param {string} clave Texto que se va a comparar.
 * @returns {Buffer} Huella SHA-256 de longitud fija.
 */
const hash = (clave) => createHash('sha256').update(clave).digest();

/**
 * @param {Request} req Solicitud HTTP de Express.
 * @returns {string|undefined} Identificador hexadecimal de la cookie, si coincide con el formato esperado.
 */
const tokenDe = (req) => req.get('cookie')?.match(/(?:^|;\s*)pos_sesion=([0-9a-f]{64})(?:;|$)/)?.[1];

/**
 * Crea las operaciones de sesión de una instancia de la aplicación.
 * @param {string} claveCaja Clave para iniciar sesión.
 * @param {string} claveDeposito Clave para autorizar cambios de inventario.
 * @returns {{abrir: Function, exigir: Function, autorizarDeposito: Function, exigirDeposito: Function}} Operaciones para los manejadores de Express.
 * @throws {Error} Si falta una clave o ambas coinciden.
 */
export function crearSesiones(claveCaja, claveDeposito) {
  if (typeof claveCaja !== 'string' || !claveCaja.trim() ||
      typeof claveDeposito !== 'string' || !claveDeposito.trim() || claveCaja === claveDeposito) {
    throw new Error('Configura dos claves distintas en POS_CLAVE_CAJA y POS_CLAVE_DEPOSITO.');
  }
  const verificadorCaja = hash(claveCaja);
  const verificadorDeposito = hash(claveDeposito);
  const sesiones = new Map();

  /**
   * @param {*} valor Clave remitida por el cliente.
   * @param {Buffer} verificador Huella de la clave de caja.
   * @throws {ErrorPos} Con estado 401 si la clave no coincide.
   */
  function comprobarClave(valor, verificador) {
    if (typeof valor !== 'string' || !timingSafeEqual(hash(valor), verificador)) {
      throw new ErrorPos(401, 'Contraseña incorrecta.');
    }
  }

  /**
   * Valida la clave de caja y emite una cookie para una nueva sesión de ocho horas.
   * @param {Request} req Solicitud con la clave en `body.clave`.
   * @param {Response} res Respuesta que recibe la cookie HttpOnly.
   * @throws {ErrorPos} Con estado 401 por una clave incorrecta.
   */
  function abrir(req, res) {
    comprobarClave(req.body?.clave, verificadorCaja);
    const ahora = Date.now();
    for (const [token, sesion] of sesiones) {
      if (sesion.expira <= ahora) sesiones.delete(token);
    }
    sesiones.delete(tokenDe(req));
    const token = randomBytes(32).toString('hex');
    sesiones.set(token, { expira: ahora + DURACION, deposito: false });
    res.cookie(COOKIE, token, { httpOnly: true, sameSite: 'strict', maxAge: DURACION, path: '/' });
  }

  /**
   * Resuelve la cookie y adjunta la sesión vigente a `req.sesionPos`.
   * @param {Request} req Solicitud HTTP de Express.
   * @param {Response} _res Respuesta de Express.
   * @param {NextFunction} siguiente Continúa el procesamiento si la sesión es válida.
   * @throws {ErrorPos} Con estado 401 si falta una sesión vigente.
   */
  function exigir(req, _res, siguiente) {
    const token = tokenDe(req);
    const sesion = sesiones.get(token);
    if (!sesion || sesion.expira <= Date.now()) {
      sesiones.delete(token);
      throw new ErrorPos(401, 'Inicia sesión en la caja.');
    }
    req.sesionPos = sesion;
    siguiente();
  }

  /**
   * Habilita el acceso al depósito para la sesión actual.
   * @param {Request} req Solicitud con sesión resuelta y clave en `body.clave`.
   * @throws {ErrorPos} Con estado 403 si la clave de depósito es incorrecta.
   */
  function autorizarDeposito(req) {
    if (typeof req.body?.clave !== 'string' || !timingSafeEqual(hash(req.body.clave), verificadorDeposito)) {
      throw new ErrorPos(403, 'Clave de depósito incorrecta.');
    }
    req.sesionPos.deposito = true;
  }

  /**
   * @param {Request} req Solicitud con la sesión ya resuelta por exigir.
   * @param {Response} _res Respuesta de Express.
   * @param {NextFunction} siguiente Continúa si la sesión tiene acceso al depósito.
   * @throws {ErrorPos} Con estado 403 si la sesión carece de autorización.
   */
  function exigirDeposito(req, _res, siguiente) {
    if (!req.sesionPos.deposito) throw new ErrorPos(403, 'Se requiere acceso al depósito.');
    siguiente();
  }

  return { abrir, exigir, autorizarDeposito, exigirDeposito };
}

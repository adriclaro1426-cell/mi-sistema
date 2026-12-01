/**
 * Obtiene por HTTPS la referencia oficial USD/VES que DolarApi atribuye al BCV.
 * @module server/bcv
 */

import { ErrorPos, limitarImporte, validarFecha } from './validacion.js';

const URL_HISTORICO = 'https://ve.dolarapi.com/v1/historicos/dolares/oficial';

/**
 * Elige la cotización oficial más reciente aplicable en la fecha comercial.
 * Redondea la publicación a las centésimas que usa el POS.
 * @param {string} fechaCaja Fecha comercial de Caracas en formato AAAA-MM-DD.
 * @param {typeof fetch} [solicitar=fetch] Cliente HTTPS.
 * @returns {Promise<{fecha: string, tasaCent: number}>} Fecha valor y tasa en centésimas de Bs por USD.
 * @throws {ErrorPos} Con estado 502 si el proveedor falla o devuelve datos inválidos, o 504 si no responde a tiempo.
 */
export async function consultarTasaBcv(fechaCaja, solicitar = fetch) {
  let historico;
  try {
    const respuesta = await solicitar(URL_HISTORICO, {
      headers: { Accept: 'application/json' },
      redirect: 'error',
      signal: AbortSignal.timeout(8_000)
    });
    if (!respuesta.ok) throw new Error(`HTTP ${respuesta.status}`);
    historico = await respuesta.json();
  } catch (error) {
    if (error.name === 'TimeoutError') {
      throw new ErrorPos(504, 'La consulta BCV tardó demasiado. Se conserva la tasa guardada.');
    }
    throw new ErrorPos(502, 'No se pudo consultar la tasa BCV. Se conserva la tasa guardada.');
  }

  try {
    let vigente;
    for (const cotizacion of historico) {
      const fecha = cotizacion?.fecha;
      if (cotizacion?.fuente !== 'oficial' || typeof fecha !== 'string' || fecha > fechaCaja) continue;
      if (!vigente || fecha > vigente.fecha) vigente = cotizacion;
    }

    const fecha = validarFecha(vigente?.fecha);
    const valor = vigente.promedio;
    if (typeof valor !== 'number' || !/^\d+(?:\.\d+)?$/.test(String(valor))) {
      throw new Error('Cotización inválida');
    }
    const [entera, fraccion = ''] = String(valor).split('.');
    const decimales = fraccion.padEnd(3, '0');
    const redondeo = decimales[2] >= '5' ? 1n : 0n;
    const tasaCent = limitarImporte(BigInt(entera) * 100n + BigInt(decimales.slice(0, 2)) + redondeo);
    if (tasaCent === 0) throw new Error('Cotización sin valor positivo');
    return { fecha, tasaCent };
  } catch {
    throw new ErrorPos(502, 'La fuente no devolvió una tasa BCV válida para la caja. Se conserva la tasa guardada.');
  }
}

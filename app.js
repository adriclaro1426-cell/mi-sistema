/**
 * Inicia la interfaz, coordina la navegación y recupera la sesión de caja.
 * Cuando index.html se abre como archivo local, ofrece exportar el respaldo
 * de la versión anterior para importarlo en SQLite.
 * @module js/app
 */

(() => {
  'use strict';

  const { porId, notificar } = POS.dom;

  if (location.protocol === 'file:') {
    const panel = porId('loginForm');
    porId('loginIntro').textContent = 'Inicia el servidor local y abre http://127.0.0.1:3000.';
    const exportar = document.createElement('button');
    exportar.type = 'button';
    exportar.className = 'w-full bg-pinkPastelBtn text-pinkPastelDark py-3 rounded-xl font-bold';
    exportar.textContent = 'Exportar los datos de esta copia';
    exportar.addEventListener('click', () => {
      try {
        const leer = (clave) => JSON.parse(localStorage.getItem(clave));
        const datos = {
          config: leer('pos_config_pastel'),
          productos: leer('pos_productos_real') ?? [],
          ventas: leer('pos_ventas_real') ?? []
        };
        const enlace = document.createElement('a');
        const url = URL.createObjectURL(new Blob([JSON.stringify(datos)], { type: 'application/json' }));
        enlace.href = url;
        enlace.download = 'pos-legado.json';
        enlace.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
      } catch {
        notificar('El navegador no pudo leer los datos de esta copia.', true);
      }
    });
    panel.replaceChildren(exportar);
    return;
  }

  const pantalla = porId('loginScreen');
  const errorLogin = porId('errorLoginGen');
  const claveCaja = porId('passGeneral');
  const modalDeposito = porId('modalClaveDeposito');
  const claveDeposito = porId('passDeposito');
  const errorDeposito = porId('errorPassDep');
  const botonDeposito = porId('ingresarDeposito');

  /**
   * @param {HTMLElement} elemento Contenedor del mensaje en el formulario.
   * @param {string} mensaje Motivo que se muestra al usuario.
   */
  function mostrarError(elemento, mensaje) {
    elemento.textContent = mensaje;
    elemento.classList.remove('hidden');
  }

  const estado = POS.crearEstado(() => {
    modalDeposito.classList.add('hidden');
    pantalla.classList.remove('hidden');
    mostrarError(errorLogin, 'La sesión terminó. Vuelve a entrar en la caja.');
  });
  const actualizarTablero = POS.iniciarTablero(estado, refrescarConversiones);
  const inventario = POS.iniciarInventario(estado, actualizarTablero);
  const actualizarCarrito = POS.iniciarPuntoDeVenta(estado, actualizarTablero);
  const actualizarHistorial = POS.iniciarHistorial(estado, actualizarTablero);

  const vistas = {
    inicio: actualizarTablero,
    pos: actualizarCarrito,
    deposito: inventario.mostrarDeposito,
    existencias: inventario.mostrarExistencias,
    historial: actualizarHistorial
  };
  let navegacion = 0;
  let vistaActiva = 'inicio';

  /** Actualiza los importes en Bs si la caja cambió de pestaña durante la consulta BCV. */
  function refrescarConversiones() {
    if (['pos', 'deposito', 'existencias'].includes(vistaActiva)) vistas[vistaActiva]();
  }

  /**
   * Selecciona la pestaña y ejecuta su actualización con el estado disponible.
   * @param {string} vista Clave registrada en el mapa de vistas.
   * @returns {void|Promise<void>} Actualización de la vista, asíncrona para el historial.
   */
  function activarVista(vista) {
    vistaActiva = vista;
    for (const nombre of Object.keys(vistas)) {
      const activa = nombre === vista;
      const boton = porId(`btn-${nombre}`);
      porId(`tab-${nombre}`).classList.toggle('hidden', !activa);
      boton.classList.toggle('bg-pinkPastelBtn', activa);
      boton.classList.toggle('text-pinkPastelDark', activa);
      boton.classList.toggle('text-gray-600', !activa);
    }
    return vistas[vista]();
  }

  /**
   * Refresca el estado antes de mostrar la vista. Si el usuario navega de nuevo,
   * descarta la navegación anterior.
   * @param {string} vista Clave registrada en el mapa de vistas.
   * @returns {Promise<void>} Finaliza tras actualizar la vista o mostrar un aviso.
   */
  async function mostrarVista(vista) {
    const solicitud = ++navegacion;
    try {
      await estado.cargar();
      if (solicitud === navegacion) await activarVista(vista);
    } catch (error) {
      if (solicitud === navegacion) notificar(error.message, true);
    }
  }

  /** Abre el formulario de acceso al depósito y coloca el foco en la clave. */
  function solicitarDeposito() {
    ++navegacion;
    claveDeposito.value = '';
    errorDeposito.classList.add('hidden');
    modalDeposito.classList.remove('hidden');
    claveDeposito.focus();
  }

  /** Cierra el formulario de autorización y borra la clave escrita. */
  function cerrarDeposito() {
    modalDeposito.classList.add('hidden');
    claveDeposito.value = '';
  }

  /**
   * Solicita autorización al servidor y abre el depósito si el formulario sigue activo.
   * @returns {Promise<void>} Finaliza tras procesar la respuesta o si hay una solicitud en curso.
   */
  async function entrarDeposito() {
    if (botonDeposito.disabled) return;
    botonDeposito.disabled = true;
    try {
      await estado.abrirDeposito(claveDeposito.value);
      if (modalDeposito.classList.contains('hidden')) return;
      cerrarDeposito();
      await mostrarVista('deposito');
    } catch (error) {
      mostrarError(errorDeposito, error.message);
    } finally {
      botonDeposito.disabled = false;
    }
  }

  for (const vista of Object.keys(vistas)) {
    const accion = vista === 'deposito' ? solicitarDeposito : () => mostrarVista(vista);
    porId(`btn-${vista}`).addEventListener('click', accion);
  }
  porId('cancelarDeposito').addEventListener('click', cerrarDeposito);
  botonDeposito.addEventListener('click', entrarDeposito);
  claveDeposito.addEventListener('keydown', (evento) => {
    if (evento.key === 'Enter') entrarDeposito();
  });

  porId('loginForm').addEventListener('submit', async (evento) => {
    evento.preventDefault();
    const boton = evento.currentTarget.querySelector('button[type=submit]');
    if (boton.disabled) return;
    boton.disabled = true;
    try {
      await estado.abrirSesion(claveCaja.value);
      claveCaja.value = '';
      errorLogin.classList.add('hidden');
      pantalla.classList.add('hidden');
      activarVista('inicio');
    } catch (error) {
      mostrarError(errorLogin, error.message);
    } finally {
      boton.disabled = false;
    }
  });

  estado.cargar({ inicio: true }).then(() => {
    pantalla.classList.add('hidden');
    activarVista('inicio');
  }).catch((error) => {
    if (error.estado !== 401) mostrarError(errorLogin, error.message);
  });
})();

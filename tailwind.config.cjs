/**
 * Define la paleta del POS y los archivos fuente de los que Tailwind extrae las clases.
 * @module tailwind.config
 */

module.exports = {
  content: ['./index.html', './js/*.js'],
  theme: {
    extend: {
      colors: {
        pinkPastelBg: '#fff5f8',
        pinkPastelCard: '#ffe4e6',
        pinkPastelBorder: '#fecdd3',
        pinkPastelBtn: '#fbcfe8',
        pinkPastelBtnHover: '#f472b6',
        pinkPastelText: '#db2777',
        pinkPastelDark: '#9d174d'
      }
    }
  }
};

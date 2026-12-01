# Contribuir a POS local

Para reportar un error, indica la versión o commit, el sistema operativo, la versión de Node.js, los pasos para reproducirlo y el resultado esperado. Antes de proponer un cambio, revisa si ya existe una incidencia relacionada. Para problemas de seguridad, usa el [canal privado](SECURITY.md).

Para preparar un pull request:

1. Crea una rama a partir de `main`. Si contribuyes desde fuera del repositorio, trabaja desde un fork.
2. Instala el proyecto según el [README](README.md). Para probar cobros, usa claves ficticias y una base SQLite aparte. Puedes apuntar `POS_DB_PATH` a una ruta dentro de `data/`.
3. Ejecuta `npm run build` y `npm test`. Si cambias el comportamiento, incluye el caso de regresión que corresponda y describe cómo comprobarlo desde la interfaz.
4. Abre el pull request contra `main`. Explica qué cambia, cómo lo verificaste y si necesitas migrar datos existentes.

Usa datos ficticios en los ejemplos, capturas, registros y exportaciones. Consulta el [código de conducta](CODE_OF_CONDUCT.md) al participar.

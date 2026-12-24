# ALOJO MORA — instrucciones para agentes

La fuente de verdad para continuidad entre ChatGPT, Gemini y otros colaboradores es [docs/CONTINUIDAD.md](docs/CONTINUIDAD.md). Leerla y revisar el código real antes de modificar nada. El README tiene secciones históricas; si discrepa del código, verificar y documentar la diferencia.

## Reglas obligatorias

- `main` es producción (GitHub Pages). Crear una rama de trabajo desde el último main, implementar una sola fase por vez y abrir PR. No fusionar, desplegar ni modificar producción sin aprobación explícita de Byron.
- Mantener la solución gratuita ya elegida: GitHub Pages + Google Drive + Google Identity. No añadir Oracle, Cloud Run, Supabase, backend pagado, nueva cuenta, ni activar facturación. No ampliar el permiso OAuth de solo lectura.
- Libros: conservar lo existente. No cambiar la extracción de portadas, enriquecimiento, búsqueda, selección manual ni la vista de cuatro páginas. Únicamente se podrá reutilizar su caché para el catálogo maestro cuando esa fase esté aprobada.
- No romper películas, series, música, navegación, intro, favoritos, historial, reproductores, PWA, portadas, permisos ni sesiones. No recomendar contenido ajeno al catálogo local.
- El repositorio es público. Nunca guardar credenciales, token OAuth, claves de APIs, correos reales, IDs/enlaces privados de Drive, catálogo real, portadas privadas ni archivos del usuario. Usar datos sintéticos en ejemplos y pruebas.
- No confundir ocultar controles en la interfaz con autorización. Los permisos reales de los archivos los administra Google Drive. No entregar a invitados credenciales del dueño.
- Respetar las autorizaciones de archivos; no aumentar permisos, descargar material de terceros ni eludir restricciones de proveedores.
- Trabajar sobre el módulo necesario y con cambios pequeños; no reescribir app.js completo. Leer primero funciones y pruebas relevantes. Usar pruebas automatizadas existentes y agregar regresiones.
- Antes de declarar una fase lista: ejecutar `npm ci --ignore-scripts`, `npm test` y `npm run build` cuando el entorno lo permita. Si un comando no se ejecuta, documentarlo. Pruebas simuladas no equivalen a una prueba real con cuentas de Google.
- Al finalizar, actualizar únicamente el apartado BITÁCORA de docs/CONTINUIDAD.md: fecha, rama, commit/ref, fase, archivos, pruebas, riesgos y siguiente paso. Responder en español con un resumen breve. No marcar como completado nada no probado.

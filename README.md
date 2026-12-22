# ALOJO MORA — interfaz web
PWA independiente y estática; acceso a los archivos privados exclusivamente mediante Google Drive y Google Identity Services. No contiene catálogo, enlaces de archivos o carpeta privada. No requiere Supabase, servidor propio ni claves secretas.

## Configuración
1. Crear un cliente OAuth web en un proyecto de Google Cloud, habilitar Google Drive API y configurar el origen HTTPS exacto de GitHub Pages en los orígenes JavaScript autorizados. Completar pantalla de consentimiento y, si se usa modo de prueba, añadir únicamente los usuarios autorizados. La API de lectura de Drive usa un ámbito restringido; Google controla la disponibilidad, consentimiento, usuarios de prueba y verificaciones.
2. Guardar solamente el identificador público de cliente OAuth en config.js. No guardar el secreto de cliente, tokens, enlaces privados ni inventario.
3. La persona selecciona la carpeta de Drive e inicia sesión, y Google decide si tiene permiso. La interfaz solo consulta esa carpeta y subcarpetas. Los tokens permanecen únicamente en memoria.
4. Publicar con GitHub Pages, fuente GitHub Actions. Ejecutar npm ci, npm test y npm run build para validar localmente.
5. El catálogo se vuelve a escanear cada minuto mientras esté abierto y al recuperar foco; se refresca al iniciar sesión. Una versión estática no puede ejecutar tareas cuando está cerrada. Nuevos archivos entran en la cola de enriquecimiento.
6. PDF: portada real de primera página si es posible y muestra de hasta cuatro páginas (sin visor completo). La lectura completa se hace únicamente en Drive, sujeto a permisos. Para EPUB se intenta recuperar portada y metadatos; no tiene paginación fija. El contenido se procesa en memoria; Drive puede prohibir descargar, en cuyo caso no habrá vista previa.
7. Descripciones y portadas de referencia: fuentes públicas Google Books y Open Library, con coincidencia estricta; no se inventa una sinopsis si no existe. Las fichas y portadas se guardan localmente por cuenta y carpeta en IndexedDB. Permite borrar caché. El catálogo se obtiene siempre de Drive después de autorizar.
8. El servicio worker no almacena datos privados ni libros. El contenido requiere conexión. Archivos autorizados se comparten como lectores en Drive.

Mantener el repositorio privado original como respaldo del sitio previo. No publicar la carpeta src/catalog.json de aquel repositorio.

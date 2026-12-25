# ALOJO MORA — continuidad y plan de trabajo
Actualización de decisiones: 24 de diciembre de 2026.

## 1. Objetivo confirmado

Biblioteca PWA privada para el dueño y familiares de confianza. Contenido alojado en Google Drive; interfaz en GitHub Pages. La meta actual es compartir sin contratar servicios ni crear cuentas adicionales, simplificar invitaciones y reutilizar las fichas que ya completó el dueño.

**Decisión explícita de Byron:** se acepta que los invitados con permiso de lector puedan ver la carpeta compartida desde Google Drive y descargar copias. No podrán modificar, renombrar, borrar ni administrar los originales. No se pretende ocultar una autorización real mediante CSS ni bloquear descargas a costa de romper el reproductor. No se incorporará un servidor intermediario de streaming en esta etapa.

## 2. Estado comprobado

- Repositorio único público: ByronMetalia/alojo-mora-web. Producción: https://byronmetalia.github.io/alojo-mora-web/
- Último cambio funcional comprobado: commit 187346e8d553a547ed91a1d811fca565c57ea800. GitHub Actions publicó correctamente (run 51630430280). 76 pruebas automatizadas aprobadas en esa versión.
- PWA reconoce Media → Libros, Películas, Series y Música. OAuth Google Drive de solo lectura (`drive.readonly`), acceso mediante cuentas ya autorizadas y catálogo/metadata recordables en IndexedDB por cuenta/carpeta/dispositivo. El catálogo y los archivos privados NO están en el repo.
- Películas/series: fichas, portadas, selección manual, logos, reparto, tráiler integrado, episodios; se quitó Descubrir en TMDB y se muestran únicamente relaciones con contenido local.
- Libros: Google Books y Open Library, fichas revisadas sin consultas repetitivas innecesarias, conservando portadas. El dueño acepta que hay libros sin coincidencia. **Módulo congelado: no cambiar lógica de libros ni las vistas previas.**
- Las credenciales opcionales de TMDB y Google Books se configuran en el navegador del dueño y no están en el repo. Las fichas y elecciones son locales; una cuenta/dispositivo nuevo no recibe todavía las fichas personalizadas del dueño. No todos los metadatos existentes están necesariamente completos.
- Los reproductores de vídeo y música leen archivos autorizados directamente de Drive. No mover almacenamiento, no transcodificar, no modificar los archivos originales.
- El código actual incluye invitaciones mediante enlace de carpeta y un mecanismo privado de fichas de películas en Drive (`alojo-peliculas.json`); revisar y reutilizar cuando sea apropiado. No eliminar las compatibilidades sin motivo.
- Se autorizó la planificación de esta etapa, no un cambio de OAuth, publicación automática de catálogos privados ni una migración a servicios de pago.

## 3. Arquitectura aprobada (sin costo adicional contratado)

GitHub Pages (PWA) → inicio de sesión Google → API Drive de solo lectura → archivos compartidos como lector, más catálogo maestro privado publicado por el dueño directamente en una carpeta de Drive.

- Drive sigue verificando acceso; nunca usar URL pública de archivos, enlace "cualquiera con el enlace" ni credenciales del propietario para invitados.
- Los invitados no necesitan configurar APIs de fichas. Solo deben autorizar su propia cuenta, recibir acceso a la carpeta correspondiente y consumir las fichas ya preparadas. Ocultar controles de administración/metadata a lectores cuando la identidad y rol estén comprobados; no presentarlo como seguridad del backend.
- Como no hay backend ni escritura OAuth, la solicitud de acceso se delega al flujo nativo de Google Drive mediante enlace restringido de la carpeta invitada. El dueño aprueba allí como lector. No inventar un endpoint de solicitudes ni una lista que parezca aprobar permisos reales.
- La aprobación de Drive y el consentimiento OAuth de Google Cloud son independientes. Mientras el proyecto esté en Testing, la lista de testers sigue aplicando. Pasar a producción es un paso manual separado: revisar estado y requisitos del permiso restringido antes de cambiar nada. No afirmar que se aprobó cuando no se ha verificado.
- El catálogo maestro contendrá solo metadatos y referencias a las portadas existentes. Publicación inicial manual por el dueño: exportar desde su navegador y subir el resultado a Drive; no añadir permiso de escritura de Drive a la app. No subir a GitHub.
- Para invitados con acceso solo a una sección: cada manifest se limita a esa sección; nunca compartir el inventario global de secciones que no pueden consultar. Google Drive es la autoridad de acceso. Los registros del manifest nunca crean nuevos archivos/entradas si el escaneo no los autoriza.
- Favoritos/progreso siguen locales en esta fase. Eventual sincronización por usuario se evaluará por separado, no se implementará sin autorización. Ningún usuario ve historial de otros.

## 4. Fases ordenadas (todas pendientes salvo la documentación)

### Fase 1 — Contrato y prueba del catálogo maestro (rama independiente)
**Primera tarea de Gemini.** Auditar cómo se almacenan y versionan las fichas de cada módulo, qué campos son públicos o locales (incluidos Blob de portadas extraídas) y el mecanismo de fichas privadas ya existente. Proponer un manifiesto versionado, por sección de Media, con campos mínimos, límites y validaciones; determinar cómo exportar y restaurar portadas locales sin regenerarlas. Preparar pruebas con datos sintéticos y, si es viable, funciones puras aisladas, sin conectar todavía a app.js ni cambiar UI/reproductores/libros. Documentar la estrategia de archivos de portada y revisión de metadatos conocidos sin resultado. No iniciar la fase 2 antes de aprobar esto.

Criterios mínimos: exportación sin claves/tokens, contenido de archivos originales ni preferencias/historial personales; validación de esquema/tamaño/URLs; coincidencia estricta por identidad de archivo autorizado y versión (modifiedTime u otra huella comprobada); rechazo de registro ajeno, inválido o obsoleto; no ejecutar HTML ni usar enlaces arbitrarios del manifiesto.

### Fase 2 — Exportar y consultar catálogo maestro privado
Agregar al administrador una exportación de fichas ya guardadas, incluidos recursos de portada cuando sea necesario. El dueño sube manualmente el manifiesto y sus recursos a la sección que corresponde en Drive (ruta y formato aprobados en fase 1). Los lectores obtienen las fichas al abrir/actualizar la sección y almacenan caché local; no consultan TMDB/Google Books con claves del propietario ni recalculan portadas ya publicadas. Mantener visibles los archivos nuevos aunque aún no tengan ficha; usar un estado provisional, sin agregar recomendaciones externas. En caso de manifiesto faltante/inválido, no provocar pérdida de catálogo ni romper el flujo existente del dueño. No cambiar la lógica interna de libros/reproductores. Probar prioridad de portadas elegidas por el dueño, nuevas versiones, acceso restringido por sección y ausencia de manifest.

### Fase 3 — Invitaciones y experiencia de lector
Reutilizar enlace de invitación existente (ID en enlace de forma explícita, nunca incrustado en repositorio público). Usuario inicia sesión con Google; si Drive deniega el acceso, explicar que debe solicitarlo y mostrar un botón que abre la solicitud nativa de Google Drive sobre la carpeta invitada. El dueño concede acceso de lector en Drive; luego el invitado vuelve/reintenta. Si Google OAuth Testing impide iniciar sesión, explicar que se necesita alta como tester o revisar producción. Diferenciar fallo de red, sesión vencida y falta de permiso; no afirmar con certeza que un 404 equivale a archivo inexistente. Verificar rol/propiedad real disponible en Drive; mostrar un modo lector sin editor de fichas, claves, ni enlaces voluntarios a archivos originales en UI de invitados donde sea compatible con reproducción/vistas previas. Mantener administración del dueño. La eliminación de botones no impide descarga vía Drive ni sustituye el control real de accesos.

### Fase 4 — Pruebas con dos cuentas y puesta en marcha
Probar con el dueño y un invitado de confianza, antes de compartir a más personas:
- invitado sin permiso: no aparecen archivos privados; solicitud/reintento funciona;
- invitado como lector: visualiza catálogo ya preparado, portadas, tráileres, libros y media permitido; no configura claves, no modifica originales;
- el dueño conserva sus portadas, edición local, reproductores e historial;
- cuenta con acceso a solo una sección: no aparecen datos de otras;
- retirada de acceso: los archivos dejan de ser reproducibles; verificar estado de la copia local recordada y evitar presentar datos recordados como autorización vigente; no prometer revocación de copias descargadas;
- prueba de actualizaciones y funcionamiento móvil/PC; pruebas de concurrencia progresivas, sin prometer número fijo de espectadores.

Actualizar documentación. Revisar consentimiento OAuth/manual de permisos en Google Cloud y Drive con el dueño. Publicar solo tras aprobación de Byron y CI exitosa.

## 5. Trabajo futuro no autorizado en esta etapa

Backend que oculte las carpetas de Drive a los lectores, bloqueo de descargas (puede impedir lectura por API), sincronización de favoritos/progreso entre dispositivos, nuevos servicios o costes y rediseños. Solo retomarlos si Byron lo pide expresamente.

## BITÁCORA (actualizar después de cada fase)

| Fecha | Estado | Evidencia / siguiente paso |
|---|---|---|
| 2026-12-24 | Base funcional publicada | commit 187346e8d553a547ed91a1d811fca565c57ea800; CI 51630430280; 76 pruebas aprobadas. |
| 2026-12-24 | Decisiones de etapa documentadas, sin cambios funcionales | Crear rama `feat/catalogo-maestro-acceso` desde main y comenzar Fase 1. Registrar aquí resultados, pruebas y pendientes antes de solicitar revisión. |

Plantilla para la siguiente entrada:
- Fecha, agente y rama:
- Fase y objetivo:
- Archivos modificados:
- Commit/ref y pruebas ejecutadas (resultado; distinguir simuladas de reales):
- Decisiones, riesgos y pendientes:
- Siguiente tarea concreta:

### 2026-12-24 — Fase 1, ChatGPT / feat/catalogo-maestro-acceso
- Base: main 836ed5fcb64afeb0850b04d633e4f861a85947e1. Se verificó que la rama estaba idéntica; no incluye los cambios de Gemini. Los acuerdos de conversación posteriores (publicación incremental automática e invitaciones por sección con gestión desde app) quedan en docs/CONTRATO-CATALOGO-MAESTRO.md como dirección pendiente de verificar e integrar; ninguna ampliación OAuth se realizó.
- Cambios: master-catalog.js, master-cache.js, master-catalog-tests.mjs, package.json y contrato. Exportación/validación/conciliación aisladas por sección, adaptador de caché existente, portadas por hash, sin modificación de app.js ni libros, reproductores, interfaz o Drive. Se exige confirmación de fichas de películas/series antiguas sin revisión del archivo. No se publica catálogo real.
- Verificación: npm ci --ignore-scripts completado; npm test 88/88 (12 nuevas + 76 existentes), npm run build y node --check correctos. Los recursos binarios de la versión base faltantes en el entorno local se restauraron desde el repositorio comprobando su hash; no se incluyen como cambios. Pruebas sintéticas, sin cuentas reales.
- Ref: rama feat/catalogo-maestro-acceso, PR de revisión Fase 1, sin fusionar main. La siguiente fase es conectar la exportación/lectura privada y verificar la publicación incremental con permisos limitados; después login, solicitudes y gestión de lectores por sección. No afirmar que ya se implementaron esas funciones.

### 2026-12-24 — Fase 2, integración inicial de catálogo privado
- Rama apilada `feat/catalogo-maestro-integracion` sobre `feat/catalogo-maestro-acceso` (52fbfdff8c3437dff8a1d6c6bbb2265521039a99, PR #1). Se mantiene main/producción sin cambios; PR independiente contra la fase anterior para revisión.
- Archivos: app.js, library.js, music-ui.js, index.html, master-drive.js, build.mjs, master-catalog-tests.mjs, session-tests.mjs y bitácora. Se conserva book-metadata.js y la extracción/selección/vista previa de libros, así como los reproductores originales.
- En Gestión del propietario verificado por Drive aparece Catálogo maestro: seleccionar carpeta/sección y descargar ZIP con fichas/portadas ya guardadas. Para fichas antiguas de películas/series sin revisión, requiere confirmación explícita de su vigencia. Si ya hay un maestro válido, concilia entradas aún vigentes y aborta si perdería fichas/arte. Extraer el ZIP y subir JSON y recursos a la sección correspondiente; no a Media raíz ni al repositorio. Actualizar/reemplazar el archivo existente, evitar nombres duplicados. No se ha implementado escritura automática.
- Lectura: por carpeta autorizada del escaneo, manifest directo único, validación de tamaño, revisión y pertenencia; los maestros ausentes/inválidos no rompen la lista. Lectores verificados ven metadatos publicados sin cola automática de enriquecimiento para esos archivos; los nuevos quedan provisionales. Los campos de fichas locales del dueño tienen prioridad. Se mantiene el manifiesto legado de películas. Portadas raster se cargan en segundo plano, deduplicadas por carpeta/hash, con comprobación de integridad, caché privada por cuenta si se recuerda el dispositivo. Fichas importadas no se escriben como fichas manuales locales. Si el lector vuelve a abrir snapshot marcado, necesita revalidación Google antes de mostrarlo; no se garantiza revocar copias descargadas.
- Administrador verificado: sólo el propietario de cada carpeta puede exportar; el lector exclusivo no ve la exportación ni la configuración de claves en este menú. Los permisos reales siguen siendo de Drive. Las identidades/capacidades desconocidas mantienen el flujo anterior y no habilitan exportación. Sin cambios de OAuth, ACL, Google Cloud ni registros reales.
- Pruebas locales: npm ci --ignore-scripts correcto, npm test 93/93 (5 nuevas frente a Fase 1: transporte/aislamiento e integración simulada propietario/lector), npm run build y node --check correctos. Pruebas simuladas, no sustituyen cuentas reales ni verificación de interfaz en producción. Los binarios base se mantuvieron intactos.
- Pendientes: verificar el ZIP y la lectura con dos cuentas reales; evaluar permiso limitado de escritura para actualización automática incremental sin ampliar el permiso vigente ni contratar servicios; solicitudes de acceso Google, permisos por sección y panel de invitados aún pendientes. No aprobar ni fusionar main hasta validación y autorización de Byron.

### 2026-12-24 — Prioridad independiente: recuperación de vídeo (ChatGPT)
- Byron informó que una película en móvil quedaba cargando y solo se recuperaba temporalmente al salir y volver a reproducir. No hay captura de un diagnóstico real de red/dispositivo; el motivo exacto no está confirmado.
- Rama `fix/video-recuperacion-red` desde main 836ed5fcb64afeb0850b04d633e4f861a85947e1. Las fases de catálogo e integración continúan en sus PR separados (#1 y #2); no se mezclan con la corrección ni se publica nada sin autorización.
- Cambios: video-player.js, video-recovery.js, native-player.js, app.js/index.html (estado del control y explicación de resolución), build.mjs, package.json, session-tests.mjs, video-recovery-tests.mjs. No se modifica book-metadata.js, música, OAuth, catálogo ni archivos originales.
- Transporte autenticado: 15 s para cabecera, 12 s sin bytes en fragmentos; reintento acotado de la misma región si hay timeout, fallo temporal o descarga incompleta, descarte de bytes parciales, backoff con jitter. No se reintentan denegaciones de acceso o permiso vencido ni se excede el presupuesto de miniaturas. Rango máximo de 2 MiB; ajuste gradual de rangos futuros hasta 256 KiB con demoras/reintentos, crecimiento al recuperar velocidad.
- Recuperación: si un motor queda sin avanzar/perder datos, reconstruir únicamente ese motor y su fuente; hasta tres intentos y ventana de 120 s, espera limitada si está offline, watchdog de 30 s sin progreso de reproducción/red (120 s aunque siga llegando información), conserva posición reproducible, audio, volumen y resolución elegida; pausa, salida, fin y cambio de cuenta cancelan reintentos. Si se agotan, permite reintentar con el botón Reproducir. No repite intro ni abre otra película. No elude errores de autorización ni restricciones de autoplay. El motor nativo acumula al menos ~3 s antes de empezar (o el resto de un clip corto) y aumenta gradual y acotadamente el búfer de recuperación con interrupciones frecuentes, reduciéndolo tras avance estable.
- Limitación importante: reducir la resolución dibujada NO cambia el bitrate ni la resolución codificada del archivo en Drive. Se adapta lectura/búfer, no transcodifica ni inventa variantes. No se promete reproducción continua si la conexión media no sostiene el bitrate; ABR real necesita versiones de menor bitrate autorizadas/preparadas por el propietario y un diseño que gestione dichas variantes. No contratar servidores ni aumentar permisos.
- Validación local: npm ci --ignore-scripts, npm test 87/87 (76 originales + 11 escenarios de red/recuperación), npm run build, node --check correctos. Pruebas sintéticas de fallos y pruebas preexistentes con fixture MKV; falta reproducir una película real en el Samsung y verificar recuperación al alternar Internet, brillo/audio, fullscreen, cambio de capítulo y final de película. PR de revisión independiente; integrar esta corrección en las ramas del catálogo antes de su futura publicación.

### 2026-12-24 — Revisión conjunta del catálogo y del reproductor
- Rama de revisión `feat/catalogo-maestro-validacion` desde main `fc35a7ce513c42dd36a5f2eabe5683c3cce91f4e`, que ya contiene el PR #3 publicado (Actions 51687486679, éxito). Se integran los cambios de los PR #1/#2 sin alterar sus ramas ni producción. Las versiones de app y del import del reproductor, el empaquetado y los mocks de pruebas se conciliaron; no se modifica ningún motor de vídeo respecto a main.
- Archivos: app.js, index.html, build.mjs, package.json, session-tests.mjs, library.js, music-ui.js, master-catalog.js, master-cache.js, master-drive.js, master-catalog-tests.mjs y contrato/bitácora. Sin cambios en el módulo de libros, reproductores, OAuth, archivos privados o permisos de Drive.
- Pruebas locales conjuntas: npm ci --ignore-scripts correcto, npm test 104/104 (76 existentes + 17 catálogo + 11 recuperación), npm run build y node --check correctos; se comprobó que los cuatro módulos nuevos están empaquetados. Pruebas sintéticas; no sustituyen verificación en dispositivos y cuentas reales.
- Pendiente: aprobar la publicación de esta revisión, comprobar exportación ZIP, carga manual y lectura privada con dos cuentas reales (por sección), así como recuperación de vídeo en móvil. La subida automática a Drive y el panel de permisos todavía no están implementados; no se cambia el alcance de solo lectura ni se contratan servicios.

### 2026-12-24 — Diagnóstico de acceso al catálogo maestro
- Base de producción: `5a264e32d4af51dc62ee1856b939547cdec2b806` (PR #4, Actions 51688307329, éxito). Byron confirmó que no aparecía la exportación aun después de conectar y actualizar Drive. No se conoce la respuesta real de permisos de sus carpetas.
- Rama `fix/catalogo-maestro-permisos`. El diálogo muestra una razón cuando la exportación está deshabilitada (sesión guardada, verificación pendiente, fallo, lectura o propiedad no confirmada) y permite reintentar. Actualiza el estado del control cuando una sincronización termina con el diálogo abierto; evita exportaciones concurrentes. Reconoce propietarios y colaboradores de una unidad compartida que Drive confirme con `driveId`, `canEdit` y `canAddChildren` (la propiedad individual no existe en unidades compartidas). Los lectores y editores de carpetas ordinarias sin propiedad siguen sin exportar. Se vuelve a verificar la capacidad antes de exportar. No concede permisos, no añade scopes, no sube archivos ni cambia fichas, libros, reproductores ni datos reales.
- Archivos: app.js, index.html, library.js (metadatos de permisos y supportsAllDrives), master-drive.js, master-catalog-tests.mjs, session-tests.mjs y bitácora. Versiones estáticas renovadas para evitar mezcla con la versión previa.
- Pruebas: npm ci --ignore-scripts, npm test 106/106, npm run build, node --check correctos. Las nuevas regresiones son sintéticas (capacidades de unidad compartida, lector y permisos desconocidos; inicio recordado y actualización del diálogo). Pendiente publicación autorizada y comprobación con la cuenta real. El problema específico de Byron todavía no se puede dar por resuelto hasta que vea la exportación o el diagnóstico.

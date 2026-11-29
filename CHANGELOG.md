# Historial de cambios

Los cambios publicados se registran aquí por versión. Las fechas corresponden a la publicación en GitHub.

## 1.3.4 — 2026-11-29

### Rediseño visual y controles personales

- Simplifica la cabecera y agrupa apariencia, integración Android, privacidad, respaldos y reproducción en un panel de ajustes.
- Añade selección de tamaño de texto, pistas ocultas restaurables y exportación/importación de favoritos y listas en JSON.
- Renueva el reproductor de pantalla completa con carátula cuadrada, fondo ambiental, acceso a cola, temporizador y velocidad de audio.
- Mejora las tarjetas de biblioteca, el acceso de búsqueda y las áreas seguras de Android; mantiene las animaciones pausadas en segundo plano.
- El APK usa `versionName 1.3.4` y `versionCode 9`; GitHub Actions publica el artefacto firmado `app-release-apk` cuando la firma está configurada.

## 1.3.3 — 2026-11-29

### Metadatos y biblioteca musical

- Lee etiquetas ID3v2 de MP3 para obtener título, artista y álbum leyendo solo el encabezado y los datos de etiqueta, sin copiar el archivo de audio.
- Muestra la carátula incrustada en los reproductores y sincroniza la portada del tema activo con MediaSession, notificación Android, widget y Mini Panel; conserva la carátula dinámica como respaldo.
- Añade filtros rápidos de biblioteca por todas las canciones, carpeta, artista y álbum.
- El APK usa `versionName 1.3.3` y `versionCode 8`; GitHub Actions publica el artefacto firmado `app-release-apk` cuando la firma está configurada.

## 1.3.2 — 2026-11-29

### Reproducción y controles Android

- Añade un widget de pantalla de inicio con título, artista, avance y controles de reproducción.
- Añade el Mini Panel flotante y movible, sincronizado con Media3, con permiso de superposición controlado desde la app.
- Mantiene activo el manejo de Audio Focus y la pausa automática al desconectar audífonos.
- El APK usa `versionName 1.3.2` y `versionCode 7`; GitHub Actions publica el artefacto firmado `app-release-apk` cuando la firma está configurada.

## 1.3.1 — 2026-11-29

### Biblioteca y experiencia

- Añade orden de canciones por orden original, título o artista y guarda la preferencia en el dispositivo.
- Mejora la comodidad táctil del control de orden en pantallas móviles.

## 1.3.0 — 2026-11-29

### Reproducción y biblioteca

- Añade carátula multimedia generada según el color de acento y sincroniza los metadatos y posición de reproducción con Android.
- Solicita el permiso de notificaciones en Android 13 o posterior y mantiene la sesión multimedia a cargo del servicio Android de reproducción.
- Añade eliminación individual, selección múltiple y vaciado de listas con confirmación.
- Elimina descargas MP3/MP4 de la carpeta `Download` y limpia las referencias de la biblioteca, favoritos y listas personalizadas.
- Actualiza la versión Android a 1.3.0.

## 1.2.1 — 2026-11-29

### Organización del proyecto

- Separa la estructura HTML, los estilos CSS y la lógica JavaScript en `src/`.
- Añade una preparación de interfaz web para generar los archivos de `www/` antes de sincronizar Capacitor.
- Actualiza el flujo de GitHub Actions para preparar la interfaz antes de compilar Android.
- Incrementa la versión Android a 1.2.1.

## 1.2.0 — 2026-11-29

### Rendimiento y audio

- Evita crear reproductores temporales y decodificar metadatos para cada archivo al cargar la biblioteca.
- Obtiene la duración cuando se reproduce una pista y actualiza solo su tarjeta.
- Evita volver a recorrer Descargas cada vez que se cambia temporalmente a otra aplicación.
- Inicializa la ruta de audio web solo cuando se reproduce audio o video dentro de la interfaz.
- Usa una latencia orientada a reproducción y limita picos al aplicar el ecualizador.
- Configura foco de audio para ExoPlayer y pausa si se desconectan auriculares.

### Documentación

- Amplía las instrucciones de funcionamiento, permisos, instalación y compilación.
- Incrementa la versión Android a 1.2.0.

## 1.1.0 — 2026-11-29

### Mejoras

- Detecta automáticamente archivos MP3 y MP4 en `Download` después de conceder el acceso solicitado por Android.
- Reproduce canciones locales mediante AndroidX Media3 y ofrece controles desde las superficies multimedia del sistema.
- Añade controles de pausa, pista anterior, pista siguiente y búsqueda de posición desde la notificación multimedia.

### Documentación

- Registra el flujo de compilación Debug con GitHub Actions.
- Identifica la versión Android como 1.1.0.


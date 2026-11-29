# Historial de cambios

Los cambios publicados se registran aquí por versión. Las fechas corresponden a la publicación en GitHub.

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


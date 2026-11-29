# LarkLite

LarkLite es un reproductor personal para Android que organiza música y videos guardados en el teléfono. Permite reproducir archivos locales, mantener la música en segundo plano y controlar la reproducción desde Android. Versión actual del APK: **1.3.4** (`versionCode 9`).

## Funciones

- Busca archivos MP3 y MP4 en la carpeta `Download` al abrir la aplicación y después de conceder el permiso solicitado por Android.
- Permite seleccionar manualmente otros archivos de audio y video.
- Incluye controles para reproducir, pausar, cambiar de pista y ajustar la posición.
- Muestra la sesión de reproducción en los controles del sistema y en la pantalla bloqueada.
- Genera una carátula para el panel multimedia y sincroniza título, artista, posición y controles.
- Permite eliminar pistas individualmente o seleccionar varias; los archivos de Download se borran con confirmación.
- Conserva listas, favoritos y preferencias de la aplicación.
- Ordena la biblioteca por orden original, título o artista.
- Incluye un widget de inicio con información de la pista, progreso y controles de reproducción.
- Ofrece un Mini Panel flotante, movible sobre otras aplicaciones, con controles y progreso sincronizados con Media3.
- Gestiona Audio Focus y pausa la reproducción al desconectar audífonos.
- Lee título, artista, álbum y carátula incrustada de MP3 sin duplicar el audio; permite filtrar la biblioteca por carpeta, artista o álbum.
- Incluye un panel de ajustes para personalizar el tema y el tamaño de texto, administrar widgets, Mini Panel, temporizador, respaldos y pistas ocultas.
- Renueva el reproductor a pantalla completa con portada destacada, fondo ambiental, cola, velocidad de audio y controles adaptados a las áreas seguras del teléfono.

## Acceso a archivos

Para buscar automáticamente en `Download`, Android requiere habilitar el acceso especial **Permitir administrar todos los archivos** para LarkLite. El acceso se usa para localizar archivos MP3 y MP4 en esa carpeta. También se pueden cargar archivos mediante el selector del teléfono.

## Instalar la versión de Android

1. Abre la última ejecución de **Compilar APK Android** en [GitHub Actions](https://github.com/ITSamA21s/mp3-personal/actions/workflows/build-apk.yml).
2. Descarga `app-release-apk` y extrae el APK. Esta compilación firmada está preparada para actualizar la aplicación instalada conservando sus datos.
3. Si la ejecución solo ofrece `app-debug-apk`, esa compilación puede tener una firma distinta y Android podría no permitir instalarla encima de la versión firmada. No desinstales LarkLite si quieres conservar los datos; usa una compilación `app-release-apk` firmada con la misma clave.
4. Instala el APK. Para activar el Mini Panel, toca **Mini Panel** en la app y permite **Mostrar sobre otras aplicaciones** en los ajustes de Android.

La versión Android se identifica con `versionName` y `versionCode` en `android/app/build.gradle`. La versión actual es `1.3.4` / `9`. Para publicar una versión futura, actualiza ambos valores y `package.json`, y registra sus cambios en `CHANGELOG.md`.

## Compilar

El código fuente de la interfaz está organizado así:

```text
src/
├── index.html       Estructura de la interfaz
├── css/app.css      Estilos
└── js/app.js        Lógica de reproducción e interfaz
scripts/build-web.mjs  Copia la fuente a www/ para Capacitor
```

Edita los archivos de `src/` y ejecuta `npm run sync` para preparar `www/` y sincronizarlo con Android. La sesión multimedia, el servicio de reproducción y el Mini Panel están en `android/app/src/main/java/com/larklite/player/`. GitHub Actions prepara la interfaz y compila automáticamente al actualizar `main` o `master`: produce `app-release-apk` cuando están configurados los secretos de firma y `app-debug-apk` como alternativa. También se puede iniciar manualmente desde **Actions**.

La aplicación usa Capacitor para la interfaz y AndroidX Media3 ExoPlayer para la reproducción nativa en segundo plano. Las entradas de versión se mantienen en `package.json` y `android/app/build.gradle`. La carpeta `www/` contiene los archivos preparados para Capacitor.

## Cambios

Consulta el [historial de cambios](CHANGELOG.md) para ver las mejoras y correcciones de cada versión.


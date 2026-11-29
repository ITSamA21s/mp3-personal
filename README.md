# LarkLite

LarkLite es un reproductor personal para Android que organiza música y videos guardados en el teléfono. Permite reproducir archivos locales, mantener la música en segundo plano y controlar la reproducción desde Android. Versión actual: 1.3.1.

## Funciones

- Busca archivos MP3 y MP4 en la carpeta `Download` al abrir la aplicación y después de conceder el permiso solicitado por Android.
- Permite seleccionar manualmente otros archivos de audio y video.
- Incluye controles para reproducir, pausar, cambiar de pista y ajustar la posición.
- Muestra la sesión de reproducción en los controles del sistema y en la pantalla bloqueada.
- Genera una carátula para el panel multimedia y sincroniza título, artista, posición y controles.
- Permite eliminar pistas individualmente o seleccionar varias; los archivos de Download se borran con confirmación.
- Conserva listas, favoritos y preferencias de la aplicación.
- Ordena la biblioteca por orden original, título o artista.

## Acceso a archivos

Para buscar automáticamente en `Download`, Android requiere habilitar el acceso especial **Permitir administrar todos los archivos** para LarkLite. El acceso se usa para localizar archivos MP3 y MP4 en esa carpeta. También se pueden cargar archivos mediante el selector del teléfono.

## Instalar la versión de Android

1. Abre la última ejecución de **Compilar APK Android** en [GitHub Actions](https://github.com/ITSamA21s/mp3-personal/actions/workflows/build-apk.yml).
2. Descarga el artefacto `app-debug-apk` y extrae el archivo APK.
3. Instala el APK en el teléfono y habilita el acceso a archivos cuando Android lo solicite.

Las compilaciones de depuración pueden requerir desinstalar una versión instalada previamente si Android detecta una firma diferente. Desinstalar borra los datos internos de la aplicación; los archivos originales del teléfono permanecen.

## Compilar

El código fuente de la interfaz está organizado así:

```text
src/
├── index.html       Estructura de la interfaz
├── css/app.css      Estilos
└── js/app.js        Lógica de reproducción e interfaz
scripts/build-web.mjs  Copia la fuente a www/ para Capacitor
```

Edita los archivos de `src/` y ejecuta `npm run sync` para preparar `www/` y sincronizarlo con Android. La sesión multimedia y el servicio de reproducción en primer plano se encuentran en `android/app/src/main/java/com/larklite/player/`. El flujo de GitHub Actions realiza esos pasos y compila automáticamente la versión Debug en cada actualización de las ramas `main` o `master`. También se puede iniciar manualmente desde la pestaña **Actions** del repositorio.

La aplicación usa Capacitor para la interfaz y AndroidX Media3 ExoPlayer para la reproducción nativa en segundo plano. Las entradas de versión se mantienen en `package.json` y `android/app/build.gradle`. La carpeta `www/` contiene los archivos preparados para Capacitor.

## Cambios

Consulta el [historial de cambios](CHANGELOG.md) para ver las mejoras y correcciones de cada versión.


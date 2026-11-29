package com.larklite.player;

import android.content.ComponentName;
import android.net.Uri;
import android.util.Base64;

import androidx.annotation.Nullable;
import androidx.media3.common.MediaItem;
import androidx.media3.common.MediaMetadata;
import androidx.media3.common.Player;
import androidx.media3.session.MediaController;
import androidx.media3.session.SessionToken;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.common.util.concurrent.ListenableFuture;
import com.google.common.util.concurrent.MoreExecutors;

import org.json.JSONObject;

import java.util.ArrayList;
import java.util.List;

@CapacitorPlugin(name = "NativePlayback")
public class NativePlaybackPlugin extends Plugin {
    private MediaController controller;
    private ListenableFuture<MediaController> controllerFuture;
    private final Player.Listener playerListener = new Player.Listener() {
        @Override
        public void onEvents(Player player, Player.Events events) {
            emitPlaybackState();
        }
    };

    @Override
    protected void handleOnDestroy() {
        if (controller != null) {
            controller.removeListener(playerListener);
            controller.release();
            controller = null;
        }
        controllerFuture = null;
        super.handleOnDestroy();
    }

    @PluginMethod
    public void playQueue(PluginCall call) {
        JSArray tracks = call.getArray("tracks");
        int startIndex = call.getInt("startIndex", 0);
        if (tracks == null || tracks.length() == 0) {
            call.reject("La lista de reproducción está vacía.");
            return;
        }
        ensureController(() -> {
            try {
                List<MediaItem> items = new ArrayList<>();
                for (int i = 0; i < tracks.length(); i++) {
                    JSONObject track = tracks.getJSONObject(i);
                    String id = track.optString("id");
                    String uri = track.optString("uri");
                    String artwork = track.optString("artwork", "");
                    if (id.isEmpty() || uri.isEmpty()) continue;
                    MediaMetadata.Builder metadata = new MediaMetadata.Builder()
                        .setTitle(track.optString("title", "Audio"))
                        .setArtist(track.optString("artist", ""))
                        .setAlbumTitle(track.optString("album", "LarkLite Reproductor"));
                    setArtworkData(metadata, artwork);
                    items.add(new MediaItem.Builder()
                        .setMediaId(id)
                        .setUri(Uri.parse(uri))
                        .setMediaMetadata(metadata.build())
                        .build());
                }
                if (items.isEmpty()) {
                    call.reject("No hay canciones de Descargas que se puedan reproducir.");
                    return;
                }
                int safeIndex = Math.max(0, Math.min(startIndex, items.size() - 1));
                controller.setMediaItems(items, safeIndex, 0L);
                controller.prepare();
                controller.play();
                call.resolve();
            } catch (Exception exception) {
                call.reject("No se pudo iniciar la reproducción.", exception);
            }
        }, call);
    }

    @PluginMethod
    public void play(PluginCall call) {
        withController(call, MediaController::play);
    }

    @PluginMethod
    public void pause(PluginCall call) {
        withController(call, MediaController::pause);
    }

    @PluginMethod
    public void stop(PluginCall call) {
        withController(call, controller -> {
            controller.stop();
            controller.clearMediaItems();
        });
    }

    @PluginMethod
    public void next(PluginCall call) {
        withController(call, MediaController::seekToNextMediaItem);
    }

    @PluginMethod
    public void previous(PluginCall call) {
        withController(call, MediaController::seekToPreviousMediaItem);
    }

    @PluginMethod
    public void updateMetadata(PluginCall call) {
        String mediaId = call.getString("id", "");
        String title = call.getString("title", "Audio");
        String artist = call.getString("artist", "");
        String album = call.getString("album", "LarkLite Reproductor");
        String artwork = call.getString("artwork", "");
        withController(call, player -> {
            MediaItem current = player.getCurrentMediaItem();
            if (current == null || !current.mediaId.equals(mediaId) || current.localConfiguration == null) {
                call.resolve();
                return;
            }
            try {
                MediaMetadata.Builder metadata = new MediaMetadata.Builder()
                    .setTitle(title)
                    .setArtist(artist)
                    .setAlbumTitle(album);
                setArtworkData(metadata, artwork);
                MediaItem updated = new MediaItem.Builder()
                    .setMediaId(current.mediaId)
                    .setUri(current.localConfiguration.uri)
                    .setMediaMetadata(metadata.build())
                    .build();
                player.replaceMediaItem(player.getCurrentMediaItemIndex(), updated);
                call.resolve();
            } catch (Exception exception) {
                call.reject("No se pudo actualizar la carátula multimedia.", exception);
            }
        });
    }

    private static void setArtworkData(MediaMetadata.Builder metadata, String artwork) {
        int separator = artwork == null ? -1 : artwork.indexOf(',');
        if (separator < 0 || separator >= artwork.length() - 1) return;
        byte[] image = Base64.decode(artwork.substring(separator + 1), Base64.DEFAULT);
        if (image.length > 0 && image.length <= 2 * 1024 * 1024) {
            metadata.setArtworkData(image, MediaMetadata.PICTURE_TYPE_FRONT_COVER);
        }
    }

    @PluginMethod
    public void removeTracks(PluginCall call) {
        JSArray tracks = call.getArray("ids");
        if (tracks == null || tracks.length() == 0) {
            call.resolve();
            return;
        }
        withController(call, player -> {
            List<String> ids = new ArrayList<>();
            for (int i = 0; i < tracks.length(); i++) {
                String id = tracks.optString(i, "");
                if (!id.isEmpty()) ids.add(id);
            }
            for (int i = player.getMediaItemCount() - 1; i >= 0; i--) {
                if (ids.contains(player.getMediaItemAt(i).mediaId)
                        && i != player.getCurrentMediaItemIndex()) {
                    player.removeMediaItem(i);
                }
            }
            call.resolve();
        });
    }

    @PluginMethod
    public void seekTo(PluginCall call) {
        long positionMs = Math.max(0L, (long) (call.getDouble("seconds", 0.0) * 1000));
        withController(call, controller -> controller.seekTo(positionMs));
    }

    @PluginMethod
    public void setModes(PluginCall call) {
        int repeat = call.getInt("repeat", 0);
        boolean shuffle = call.getBoolean("shuffle", false);
        withController(call, controller -> {
            controller.setRepeatMode(repeat);
            controller.setShuffleModeEnabled(shuffle);
        });
    }

    @PluginMethod
    public void setPlaybackSpeed(PluginCall call) {
        double requested = call.getDouble("speed", 1.0);
        float speed = (float) Math.max(0.5, Math.min(2.0, requested));
        withController(call, controller -> controller.setPlaybackSpeed(speed));
    }

    @PluginMethod
    public void getPlaybackState(PluginCall call) {
        withController(call, controller -> emitPlaybackState());
    }

    private interface ControllerAction {
        void run(MediaController controller);
    }

    private void withController(PluginCall call, ControllerAction action) {
        ensureController(() -> {
            action.run(controller);
            call.resolve();
        }, call);
    }

    private void ensureController(@Nullable Runnable ready) {
        ensureController(ready, null);
    }

    private void ensureController(@Nullable Runnable ready, @Nullable PluginCall call) {
        if (controller != null) {
            if (ready != null) ready.run();
            return;
        }
        if (controllerFuture == null) {
            SessionToken token = new SessionToken(getContext(), new ComponentName(getContext(), MediaPlaybackService.class));
            controllerFuture = new MediaController.Builder(getContext(), token).buildAsync();
            controllerFuture.addListener(() -> {
                try {
                    controller = controllerFuture.get();
                    controller.addListener(playerListener);
                    emitPlaybackState();
                    if (ready != null) ready.run();
                } catch (Exception exception) {
                    controllerFuture = null;
                    if (call != null) call.reject("No se pudo conectar con el reproductor de Android.", exception);
                }
            }, MoreExecutors.directExecutor());
        } else if (ready != null) {
            controllerFuture.addListener(() -> {
                if (controller != null) ready.run();
                else if (call != null) call.reject("No se pudo conectar con el reproductor de Android.");
            }, MoreExecutors.directExecutor());
        }
    }

    private void emitPlaybackState() {
        if (controller == null) return;
        JSObject state = new JSObject();
        state.put("mediaId", controller.getCurrentMediaItem() != null ? controller.getCurrentMediaItem().mediaId : "");
        state.put("playing", controller.isPlaying());
        state.put("position", Math.max(0L, controller.getCurrentPosition()) / 1000.0);
        state.put("duration", controller.getDuration() > 0 ? controller.getDuration() / 1000.0 : 0);
        state.put("hasMedia", controller.getCurrentMediaItem() != null);
        notifyListeners("playbackState", state);
    }
}


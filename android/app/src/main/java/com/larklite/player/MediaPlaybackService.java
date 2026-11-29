package com.larklite.player;

import androidx.annotation.Nullable;
import androidx.media3.common.AudioAttributes;
import androidx.media3.common.C;
import androidx.media3.exoplayer.ExoPlayer;
import androidx.media3.session.MediaSession;
import androidx.media3.session.MediaSessionService;
import android.content.Intent;
import android.os.Handler;
import android.os.Looper;
import android.util.Base64;

public class MediaPlaybackService extends MediaSessionService {
    public static final String ACTION_PREVIOUS = "com.larklite.player.widget.PREVIOUS";
    public static final String ACTION_PLAY_PAUSE = "com.larklite.player.widget.PLAY_PAUSE";
    public static final String ACTION_NEXT = "com.larklite.player.widget.NEXT";
    public static final String ACTION_FLOATING_STATE_REQUEST = "com.larklite.player.overlay.STATE_REQUEST";
    public static final String ACTION_FLOATING_STATE_UPDATE = "com.larklite.player.overlay.STATE_UPDATE";
    private ExoPlayer player;
    private MediaSession mediaSession;
    private final Handler widgetHandler = new Handler(Looper.getMainLooper());
    private final Runnable widgetRefresh = new Runnable() {
        @Override public void run() {
            if (player == null) return;
            LarkLiteWidgetProvider.refreshAll(MediaPlaybackService.this, player);
            if (player.isPlaying()) widgetHandler.postDelayed(this, 10000L);
        }
    };

    @Override
    public void onCreate() {
        super.onCreate();
        player = new ExoPlayer.Builder(this).build();
        player.setAudioAttributes(
            new AudioAttributes.Builder()
                .setUsage(C.USAGE_MEDIA)
                .setContentType(C.AUDIO_CONTENT_TYPE_MUSIC)
                .build(),
            true
        );
        player.setHandleAudioBecomingNoisy(true);
        player.addListener(new androidx.media3.common.Player.Listener() {
            @Override public void onEvents(androidx.media3.common.Player player,
                                           androidx.media3.common.Player.Events events) {
                LarkLiteWidgetProvider.refreshAll(MediaPlaybackService.this, player);
                publishFloatingState();
                widgetHandler.removeCallbacks(widgetRefresh);
                if (player.isPlaying()) widgetHandler.postDelayed(widgetRefresh, 10000L);
            }
        });
        mediaSession = new MediaSession.Builder(this, player).build();
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent != null && player != null) {
            String action = intent.getAction();
            if (ACTION_FLOATING_STATE_REQUEST.equals(action)) publishFloatingState();
            else if (ACTION_PREVIOUS.equals(action)) player.seekToPreviousMediaItem();
            else if (ACTION_NEXT.equals(action)) player.seekToNextMediaItem();
            else if (ACTION_PLAY_PAUSE.equals(action)) {
                if (player.isPlaying()) player.pause(); else player.play();
            }
        }
        return super.onStartCommand(intent, flags, startId);
    }

    private void publishFloatingState() {
        if (player == null) return;
        androidx.media3.common.MediaItem item = player.getCurrentMediaItem();
        CharSequence metadataTitle = item == null ? null : item.mediaMetadata.title;
        CharSequence metadataArtist = item == null ? null : item.mediaMetadata.artist;
        String title = metadataTitle == null || metadataTitle.length() == 0
            ? "Sin reproducción" : metadataTitle.toString();
        String artist = metadataArtist == null ? "" : metadataArtist.toString();
        long duration = Math.max(0L, player.getDuration());
        long position = Math.max(0L, player.getCurrentPosition());
        Intent update = new Intent(ACTION_FLOATING_STATE_UPDATE)
            .setPackage(getPackageName())
            .putExtra("title", title)
            .putExtra("artist", artist)
            .putExtra("duration", duration)
            .putExtra("position", position)
            .putExtra("playing", player.isPlaying());
        byte[] artwork = item == null ? null : item.mediaMetadata.artworkData;
        if (artwork != null && artwork.length > 0 && artwork.length <= 2 * 1024 * 1024) {
            update.putExtra("artwork", Base64.encodeToString(artwork, Base64.NO_WRAP));
        }
        sendBroadcast(update);
    }

    @Nullable
    @Override
    public MediaSession onGetSession(MediaSession.ControllerInfo controllerInfo) {
        return mediaSession;
    }

    @Override
    public void onDestroy() {
        widgetHandler.removeCallbacks(widgetRefresh);
        if (mediaSession != null) {
            mediaSession.release();
            mediaSession = null;
        }
        if (player != null) {
            player.release();
            player = null;
        }
        super.onDestroy();
    }
}


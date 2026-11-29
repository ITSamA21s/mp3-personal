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

public class MediaPlaybackService extends MediaSessionService {
    public static final String ACTION_PREVIOUS = "com.larklite.player.widget.PREVIOUS";
    public static final String ACTION_PLAY_PAUSE = "com.larklite.player.widget.PLAY_PAUSE";
    public static final String ACTION_NEXT = "com.larklite.player.widget.NEXT";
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
            if (ACTION_PREVIOUS.equals(action)) player.seekToPreviousMediaItem();
            else if (ACTION_NEXT.equals(action)) player.seekToNextMediaItem();
            else if (ACTION_PLAY_PAUSE.equals(action)) {
                if (player.isPlaying()) player.pause(); else player.play();
            }
        }
        return super.onStartCommand(intent, flags, startId);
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


package com.larklite.player;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.graphics.BitmapFactory;
import android.graphics.Color;
import android.widget.RemoteViews;

import androidx.media3.common.MediaItem;
import androidx.media3.common.Player;

import java.util.Locale;

public class LarkLiteWidgetProvider extends AppWidgetProvider {
    @Override
    public void onUpdate(Context context, AppWidgetManager manager, int[] ids) {
        refreshAll(context, null);
    }

    public static void refreshAll(Context context, Player player) {
        AppWidgetManager manager = AppWidgetManager.getInstance(context);
        int[] ids = manager.getAppWidgetIds(new ComponentName(context, LarkLiteWidgetProvider.class));
        for (int id : ids) {
            RemoteViews views = new RemoteViews(context.getPackageName(), R.layout.larklite_widget);
            MediaItem item = player == null ? null : player.getCurrentMediaItem();
            CharSequence rawTitle = item == null ? null : item.mediaMetadata.title;
            CharSequence rawArtist = item == null ? null : item.mediaMetadata.artist;
            String title = rawTitle == null || rawTitle.length() == 0 ? "LarkLite" : rawTitle.toString();
            String artist = rawArtist == null || rawArtist.length() == 0
                ? "Tu música, siempre a mano" : rawArtist.toString();
            long duration = player == null ? 0L : Math.max(0L, player.getDuration());
            long position = player == null ? 0L : Math.max(0L, player.getCurrentPosition());
            boolean playing = player != null && player.isPlaying();

            views.setTextViewText(R.id.widget_title, title);
            views.setTextViewText(R.id.widget_artist, artist);
            views.setTextViewText(R.id.widget_time, format(position) + " / " + format(duration));
            byte[] artwork = item == null ? null : item.mediaMetadata.artworkData;
            if (artwork != null && artwork.length > 0) {
                android.graphics.Bitmap bitmap = BitmapFactory.decodeByteArray(artwork, 0, artwork.length);
                if (bitmap != null) views.setImageViewBitmap(R.id.widget_artwork, bitmap);
                else views.setImageViewResource(R.id.widget_artwork, R.mipmap.ic_launcher);
            } else {
                views.setImageViewResource(R.id.widget_artwork, R.mipmap.ic_launcher);
            }
            views.setProgressBar(R.id.widget_progress, 1000,
                duration > 0 ? (int) Math.min(1000L, position * 1000L / duration) : 0, false);
            views.setTextViewText(R.id.widget_play_pause, playing ? "Ⅱ" : "▶");
            styleButton(views, R.id.widget_previous);
            styleButton(views, R.id.widget_play_pause);
            styleButton(views, R.id.widget_next);
            setAction(context, views, R.id.widget_previous, MediaPlaybackService.ACTION_PREVIOUS, id * 10 + 1);
            setAction(context, views, R.id.widget_play_pause, MediaPlaybackService.ACTION_PLAY_PAUSE, id * 10 + 2);
            setAction(context, views, R.id.widget_next, MediaPlaybackService.ACTION_NEXT, id * 10 + 3);
            manager.updateAppWidget(id, views);
        }
    }

    private static void styleButton(RemoteViews views, int viewId) {
        views.setInt(viewId, "setBackgroundColor", Color.rgb(21, 26, 35));
        views.setTextColor(viewId, Color.WHITE);
    }

    private static void setAction(Context context, RemoteViews views, int viewId, String action, int requestCode) {
        Intent intent = new Intent(context, MediaPlaybackService.class).setAction(action);
        PendingIntent pending = PendingIntent.getService(context, requestCode, intent,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        views.setOnClickPendingIntent(viewId, pending);
    }

    private static String format(long millis) {
        long seconds = millis / 1000L;
        return String.format(Locale.getDefault(), "%02d:%02d", seconds / 60L, seconds % 60L);
    }
}

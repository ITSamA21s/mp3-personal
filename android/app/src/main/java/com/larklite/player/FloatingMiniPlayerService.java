package com.larklite.player;

import android.app.PendingIntent;
import android.app.Service;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.res.ColorStateList;
import android.graphics.BitmapFactory;
import android.graphics.Color;
import android.graphics.PixelFormat;
import android.graphics.drawable.GradientDrawable;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.SystemClock;
import android.provider.Settings;
import android.util.Base64;
import android.util.DisplayMetrics;
import android.view.Gravity;
import android.view.MotionEvent;
import android.view.View;
import android.view.WindowManager;
import android.widget.LinearLayout;
import android.widget.ImageView;
import android.widget.ProgressBar;
import android.widget.TextView;

import java.util.Locale;

public class FloatingMiniPlayerService extends Service {
    private static final int COLOR_BACKGROUND = Color.rgb(11, 14, 20);
    private static final int COLOR_CARD = Color.rgb(21, 26, 35);
    private static final int COLOR_SECONDARY = Color.rgb(184, 192, 204);
    private static final int COLOR_ACCENT = Color.rgb(250, 204, 21);
    private static volatile boolean running;

    private final Handler handler = new Handler();
    private WindowManager windowManager;
    private WindowManager.LayoutParams windowParams;
    private View panel;
    private TextView titleView;
    private TextView artistView;
    private TextView timeView;
    private TextView playPauseView;
    private ImageView artworkView;
    private ProgressBar progressBar;
    private BroadcastReceiver stateReceiver;
    private boolean receiverRegistered;
    private boolean playing;
    private long positionMs;
    private long durationMs;
    private long stateReceivedAt;

    private final Runnable progressTicker = new Runnable() {
        @Override public void run() {
            renderProgress();
            if (playing && running) handler.postDelayed(this, 1000L);
        }
    };

    public static boolean isRunning() {
        return running;
    }

    @Override
    public void onCreate() {
        super.onCreate();
        if (!Settings.canDrawOverlays(this)) {
            stopSelf();
            return;
        }
        windowManager = (WindowManager) getSystemService(WINDOW_SERVICE);
        createPanel();
        if (!running) return;
        registerStateReceiver();
        Intent request = new Intent(this, MediaPlaybackService.class)
            .setAction(MediaPlaybackService.ACTION_FLOATING_STATE_REQUEST);
        startService(request);
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        return START_STICKY;
    }

    private void createPanel() {
        LinearLayout card = new LinearLayout(this);
        card.setOrientation(LinearLayout.VERTICAL);
        card.setPadding(dp(14), dp(10), dp(14), dp(10));
        GradientDrawable cardBackground = new GradientDrawable();
        cardBackground.setColor(COLOR_BACKGROUND);
        cardBackground.setCornerRadius(dp(18));
        cardBackground.setStroke(dp(1), Color.rgb(50, 58, 72));
        card.setBackground(cardBackground);
        card.setElevation(dp(12));

        LinearLayout header = new LinearLayout(this);
        header.setGravity(Gravity.CENTER_VERTICAL);
        header.setOrientation(LinearLayout.HORIZONTAL);
        artworkView = new ImageView(this);
        artworkView.setImageResource(R.mipmap.ic_launcher);
        artworkView.setScaleType(ImageView.ScaleType.CENTER_CROP);
        artworkView.setClipToOutline(true);
        GradientDrawable artworkBackground = new GradientDrawable();
        artworkBackground.setColor(COLOR_CARD);
        artworkBackground.setCornerRadius(dp(8));
        artworkView.setBackground(artworkBackground);
        LinearLayout.LayoutParams artworkParams = new LinearLayout.LayoutParams(dp(36), dp(36));
        artworkParams.rightMargin = dp(10);
        header.addView(artworkView, artworkParams);
        titleView = new TextView(this);
        titleView.setText("Sin reproducción");
        titleView.setTextColor(Color.WHITE);
        titleView.setTextSize(14);
        titleView.setTypeface(null, 1);
        titleView.setSingleLine(true);
        titleView.setEllipsize(android.text.TextUtils.TruncateAt.END);
        header.addView(titleView, new LinearLayout.LayoutParams(0, dp(32), 1f));

        TextView close = makeButton("✕", "Cerrar Mini Panel");
        close.setTextColor(COLOR_SECONDARY);
        header.addView(close, new LinearLayout.LayoutParams(dp(38), dp(34)));
        close.setOnClickListener(view -> stopSelf());
        titleView.setOnTouchListener(new DragTouchListener());
        card.addView(header);

        artistView = new TextView(this);
        artistView.setTextColor(COLOR_SECONDARY);
        artistView.setTextSize(11);
        artistView.setSingleLine(true);
        artistView.setEllipsize(android.text.TextUtils.TruncateAt.END);
        card.addView(artistView, new LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.MATCH_PARENT, dp(18)));

        progressBar = new ProgressBar(this, null, android.R.attr.progressBarStyleHorizontal);
        progressBar.setMax(1000);
        progressBar.setProgressTintList(ColorStateList.valueOf(COLOR_ACCENT));
        progressBar.setProgressBackgroundTintList(ColorStateList.valueOf(Color.rgb(56, 64, 77)));
        LinearLayout.LayoutParams progressParams = new LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.MATCH_PARENT, dp(4));
        progressParams.topMargin = dp(7);
        card.addView(progressBar, progressParams);

        LinearLayout controls = new LinearLayout(this);
        controls.setGravity(Gravity.CENTER_VERTICAL);
        controls.setOrientation(LinearLayout.HORIZONTAL);
        timeView = new TextView(this);
        timeView.setText("00:00 / 00:00");
        timeView.setTextColor(COLOR_SECONDARY);
        timeView.setTextSize(10);
        timeView.setTypeface(android.graphics.Typeface.MONOSPACE);
        controls.addView(timeView, new LinearLayout.LayoutParams(0, dp(40), 1f));

        TextView previous = makeButton("|◀", "Anterior");
        playPauseView = makeButton("▶", "Reproducir o pausar");
        TextView next = makeButton("▶|", "Siguiente");
        controls.addView(previous, buttonParams());
        controls.addView(playPauseView, buttonParams());
        controls.addView(next, buttonParams());
        setPlaybackAction(previous, MediaPlaybackService.ACTION_PREVIOUS, 701);
        setPlaybackAction(playPauseView, MediaPlaybackService.ACTION_PLAY_PAUSE, 702);
        setPlaybackAction(next, MediaPlaybackService.ACTION_NEXT, 703);
        card.addView(controls);

        DisplayMetrics metrics = getResources().getDisplayMetrics();
        int panelWidth = Math.min(dp(360), Math.max(dp(240), metrics.widthPixels - dp(24)));
        windowParams = new WindowManager.LayoutParams(
            panelWidth,
            WindowManager.LayoutParams.WRAP_CONTENT,
            Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
                ? WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY
                : WindowManager.LayoutParams.TYPE_PHONE,
            WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE
                | WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN,
            PixelFormat.TRANSLUCENT
        );
        windowParams.gravity = Gravity.TOP | Gravity.START;
        windowParams.x = dp(12);
        windowParams.y = dp(110);
        panel = card;
        try {
            windowManager.addView(panel, windowParams);
            running = true;
        } catch (WindowManager.BadTokenException | SecurityException error) {
            stopSelf();
        }
    }

    private void registerStateReceiver() {
        stateReceiver = new BroadcastReceiver() {
            @Override public void onReceive(Context context, Intent intent) {
                titleView.setText(intent.getStringExtra("title") == null
                    ? "Sin reproducción" : intent.getStringExtra("title"));
                String artist = intent.getStringExtra("artist");
                artistView.setText(artist == null || artist.isEmpty() ? "LarkLite" : artist);
                String artwork = intent.getStringExtra("artwork");
                if (artwork == null || artwork.isEmpty()) {
                    artworkView.setImageResource(R.mipmap.ic_launcher);
                } else {
                    try {
                        byte[] image = Base64.decode(artwork, Base64.DEFAULT);
                        android.graphics.Bitmap bitmap = BitmapFactory.decodeByteArray(image, 0, image.length);
                        if (bitmap != null) artworkView.setImageBitmap(bitmap);
                        else artworkView.setImageResource(R.mipmap.ic_launcher);
                    } catch (IllegalArgumentException ignored) {
                        artworkView.setImageResource(R.mipmap.ic_launcher);
                    }
                }
                positionMs = Math.max(0L, intent.getLongExtra("position", 0L));
                durationMs = Math.max(0L, intent.getLongExtra("duration", 0L));
                playing = intent.getBooleanExtra("playing", false);
                stateReceivedAt = SystemClock.elapsedRealtime();
                playPauseView.setText(playing ? "Ⅱ" : "▶");
                handler.removeCallbacks(progressTicker);
                renderProgress();
                if (playing) handler.postDelayed(progressTicker, 1000L);
            }
        };
        IntentFilter filter = new IntentFilter(MediaPlaybackService.ACTION_FLOATING_STATE_UPDATE);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            registerReceiver(stateReceiver, filter, Context.RECEIVER_NOT_EXPORTED);
        } else {
            registerReceiver(stateReceiver, filter);
        }
        receiverRegistered = true;
    }

    private void renderProgress() {
        if (timeView == null || progressBar == null) return;
        long current = positionMs;
        if (playing) current += Math.max(0L, SystemClock.elapsedRealtime() - stateReceivedAt);
        if (durationMs > 0L) current = Math.min(current, durationMs);
        timeView.setText(format(current) + " / " + format(durationMs));
        progressBar.setProgress(durationMs > 0L
            ? (int) Math.min(1000L, current * 1000L / durationMs) : 0);
    }

    private TextView makeButton(String text, String description) {
        TextView button = new TextView(this);
        button.setText(text);
        button.setTextColor(Color.WHITE);
        button.setTextSize(14);
        button.setGravity(Gravity.CENTER);
        button.setContentDescription(description);
        GradientDrawable background = new GradientDrawable();
        background.setColor(COLOR_CARD);
        background.setCornerRadius(dp(10));
        button.setBackground(background);
        return button;
    }

    private LinearLayout.LayoutParams buttonParams() {
        LinearLayout.LayoutParams params = new LinearLayout.LayoutParams(dp(38), dp(34));
        params.leftMargin = dp(6);
        return params;
    }

    private void setPlaybackAction(View view, String action, int requestCode) {
        Intent serviceIntent = new Intent(this, MediaPlaybackService.class).setAction(action);
        PendingIntent pendingIntent = PendingIntent.getService(this, requestCode, serviceIntent,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        view.setOnClickListener(clicked -> {
            try {
                pendingIntent.send();
            } catch (PendingIntent.CanceledException ignored) {
            }
        });
    }

    private class DragTouchListener implements View.OnTouchListener {
        private float downX;
        private float downY;
        private int initialX;
        private int initialY;

        @Override public boolean onTouch(View view, MotionEvent event) {
            switch (event.getAction()) {
                case MotionEvent.ACTION_DOWN:
                    downX = event.getRawX();
                    downY = event.getRawY();
                    initialX = windowParams.x;
                    initialY = windowParams.y;
                    return true;
                case MotionEvent.ACTION_MOVE:
                    windowParams.x = initialX + Math.round(event.getRawX() - downX);
                    windowParams.y = initialY + Math.round(event.getRawY() - downY);
                    if (panel != null && panel.isAttachedToWindow()) {
                        windowManager.updateViewLayout(panel, windowParams);
                    }
                    return true;
                case MotionEvent.ACTION_UP:
                    view.performClick();
                    return true;
                default:
                    return false;
            }
        }
    }

    private int dp(float value) {
        return Math.round(value * getResources().getDisplayMetrics().density);
    }

    private static String format(long milliseconds) {
        long totalSeconds = milliseconds / 1000L;
        return String.format(Locale.getDefault(), "%02d:%02d", totalSeconds / 60L, totalSeconds % 60L);
    }

    @Override
    public void onDestroy() {
        running = false;
        handler.removeCallbacksAndMessages(null);
        if (receiverRegistered) {
            unregisterReceiver(stateReceiver);
            receiverRegistered = false;
        }
        if (windowManager != null && panel != null && panel.isAttachedToWindow()) {
            windowManager.removeView(panel);
        }
        panel = null;
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }
}

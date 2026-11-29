package com.larklite.player;

import android.Manifest;
import android.content.pm.PackageManager;
import android.os.Build;
import android.os.Bundle;
import android.appwidget.AppWidgetManager;
import android.content.ComponentName;
import android.content.Intent;
import android.net.Uri;
import android.provider.Settings;
import android.webkit.JavascriptInterface;
import android.widget.Toast;
import androidx.core.app.ActivityCompat;
import androidx.core.content.ContextCompat;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    private static final int NOTIFICATION_PERMISSION_REQUEST = 7301;
    private boolean awaitingOverlayPermission;

    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(MediaLibraryPlugin.class);
        registerPlugin(NativePlaybackPlugin.class);
        super.onCreate(savedInstanceState);

        if (Build.VERSION.SDK_INT >= 33
                && ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS)
                != PackageManager.PERMISSION_GRANTED) {
            ActivityCompat.requestPermissions(
                this,
                new String[] { Manifest.permission.POST_NOTIFICATIONS },
                NOTIFICATION_PERMISSION_REQUEST
            );
        }

        if (getBridge() != null && getBridge().getWebView() != null) {
            getBridge().getWebView().getSettings().setMediaPlaybackRequiresUserGesture(false);
            getBridge().getWebView().addJavascriptInterface(new AndroidBridge(), "AndroidBridge");
        }
    }

    private final class AndroidBridge {
        @JavascriptInterface
        public void pinHomeScreenWidget() {
            runOnUiThread(() -> {
                if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) {
                    Toast.makeText(MainActivity.this, "Agrega LarkLite desde la lista de widgets del launcher.", Toast.LENGTH_LONG).show();
                    return;
                }
                AppWidgetManager manager = AppWidgetManager.getInstance(MainActivity.this);
                ComponentName provider = new ComponentName(MainActivity.this, LarkLiteWidgetProvider.class);
                if (!manager.isRequestPinAppWidgetSupported()
                        || !manager.requestPinAppWidget(provider, null, null)) {
                    Toast.makeText(MainActivity.this, "Mantén pulsada la pantalla de inicio y agrega el widget LarkLite.", Toast.LENGTH_LONG).show();
                }
            });
        }

        @JavascriptInterface
        public void toggleFloatingPlayer() {
            runOnUiThread(() -> {
                if (!Settings.canDrawOverlays(MainActivity.this)) {
                    awaitingOverlayPermission = true;
                    Intent settingsIntent = new Intent(
                        Settings.ACTION_MANAGE_OVERLAY_PERMISSION,
                        Uri.parse("package:" + getPackageName())
                    );
                    try {
                        startActivity(settingsIntent);
                    } catch (android.content.ActivityNotFoundException error) {
                        startActivity(new Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION));
                    }
                    Toast.makeText(MainActivity.this, "Activa Permitir mostrar sobre otras apps para usar el Mini Panel.", Toast.LENGTH_LONG).show();
                    return;
                }
                toggleFloatingService();
            });
        }
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (!awaitingOverlayPermission) return;
        awaitingOverlayPermission = false;
        if (Settings.canDrawOverlays(this)) startFloatingService();
        else Toast.makeText(this, "El Mini Panel necesita permiso para mostrarse sobre otras aplicaciones.", Toast.LENGTH_LONG).show();
    }

    private void toggleFloatingService() {
        if (FloatingMiniPlayerService.isRunning()) {
            stopService(new Intent(this, FloatingMiniPlayerService.class));
            Toast.makeText(this, "Mini Panel cerrado.", Toast.LENGTH_SHORT).show();
        } else {
            startFloatingService();
        }
    }

    private void startFloatingService() {
        if (!Settings.canDrawOverlays(this)) return;
        startService(new Intent(this, FloatingMiniPlayerService.class));
        Toast.makeText(this, "Mini Panel activado.", Toast.LENGTH_SHORT).show();
    }
}


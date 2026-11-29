package com.larklite.player;

import android.Manifest;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.Settings;
import android.webkit.MimeTypeMap;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

import java.io.File;
import java.util.Arrays;
import java.util.Locale;

@CapacitorPlugin(
    name = "MediaLibrary",
    permissions = {
        @Permission(alias = "legacy", strings = { Manifest.permission.READ_EXTERNAL_STORAGE })
    }
)
public class MediaLibraryPlugin extends Plugin {

    @PluginMethod
    public void listDownloads(PluginCall call) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            if (Environment.isExternalStorageManager()) {
                scanDownloads(call);
            } else {
                JSObject result = new JSObject();
                result.put("needsAccess", true);
                call.resolve(result);
            }
            return;
        }

        if (getPermissionState("legacy") == PermissionState.GRANTED) {
            scanDownloads(call);
        } else {
            requestPermissionForAlias("legacy", call, "legacyPermissionCallback");
        }
    }

    @PluginMethod
    public void openAllFilesSettings(PluginCall call) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.R) {
            call.reject("El acceso especial a archivos solo está disponible en Android 11 o posterior.");
            return;
        }

        try {
            Intent intent = new Intent(Settings.ACTION_MANAGE_APP_ALL_FILES_ACCESS_PERMISSION);
            intent.setData(Uri.parse("package:" + getContext().getPackageName()));
            getActivity().startActivity(intent);
            call.resolve();
        } catch (Exception exception) {
            call.reject("No se pudo abrir la configuración de acceso a archivos.", exception);
        }
    }

    @PermissionCallback
    private void legacyPermissionCallback(PluginCall call) {
        if (getPermissionState("legacy") == PermissionState.GRANTED) {
            scanDownloads(call);
        } else {
            call.reject("Permite el acceso a archivos para leer la carpeta Download.");
        }
    }

    private void scanDownloads(PluginCall call) {
        new Thread(() -> {
            JSArray files = new JSArray();
            File downloads = Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS);
            collectMediaFiles(downloads, files, 0);
            JSObject result = new JSObject();
            result.put("files", files);
            result.put("needsAccess", false);
            call.resolve(result);
        }, "LarkLiteDownloadScan").start();
    }

    private void collectMediaFiles(File directory, JSArray files, int depth) {
        if (directory == null || !directory.isDirectory() || depth > 16) return;
        File[] entries = directory.listFiles();
        if (entries == null) return;
        Arrays.sort(entries, (left, right) -> left.getName().compareToIgnoreCase(right.getName()));

        for (File entry : entries) {
            if (entry.isDirectory()) {
                collectMediaFiles(entry, files, depth + 1);
                continue;
            }
            if (!entry.isFile()) continue;

            String name = entry.getName();
            int dot = name.lastIndexOf('.');
            String extension = dot >= 0 ? name.substring(dot + 1).toLowerCase(Locale.ROOT) : "";
            if (!extension.equals("mp3") && !extension.equals("mp4")) continue;

            String mimeType = MimeTypeMap.getSingleton().getMimeTypeFromExtension(extension);
            JSObject file = new JSObject();
            file.put("name", name);
            file.put("mimeType", mimeType != null ? mimeType : (extension.equals("mp4") ? "video/mp4" : "audio/mpeg"));
            file.put("size", entry.length());
            file.put("url", Uri.fromFile(entry).toString());
            files.put(file);
        }
    }
}

import fs from 'fs';
import path from 'path';

const appVersion = process.env.APP_VERSION || '2.0.0';
const runNumber = Number(process.env.RUN_NUM || '2');

const folder = process.env.VITE_TRIAL_FOLDER_ID;
const trialTarget = !process.env.CI && folder && /^[a-zA-Z0-9_-]{10,100}$/.test(folder)
  ? 'https://drive.google.com/drive/folders/' + folder : '';
const androidRoot = path.resolve(process.cwd(), 'android');
if (!fs.existsSync(androidRoot)) {
  console.error('android/ directory does not exist. Run "npx cap add android" first.');
  process.exit(1);
}

// 1. Update app/build.gradle versionCode & versionName
const gradlePath = path.join(androidRoot, 'app/build.gradle');
if (fs.existsSync(gradlePath)) {
  let gradle = fs.readFileSync(gradlePath, 'utf8');
  gradle = gradle
    .replace(/versionCode\s+\d+/, `versionCode ${runNumber}`)
    .replace(/versionName\s+"[^"]+"/, `versionName "${appVersion}"`);
  fs.writeFileSync(gradlePath, gradle, 'utf8');
  console.log(`Updated build.gradle: versionCode=${runNumber}, versionName=${appVersion}`);
}

// 2. Patch AndroidManifest.xml: adjustResize + minimal on-demand permissions (NO broad storage perms)
const manifestPath = path.join(androidRoot, 'app/src/main/AndroidManifest.xml');
if (fs.existsSync(manifestPath)) {
  let manifest = fs.readFileSync(manifestPath, 'utf8');

  // Ensure windowSoftInputMode="adjustResize" on MainActivity for keyboard layout safety
  if (!manifest.includes('android:windowSoftInputMode=')) {
    manifest = manifest.replace(
      'android:name=".MainActivity"',
      'android:name=".MainActivity"\n            android:windowSoftInputMode="adjustResize"'
    );
  }

  // Capacitor delegates capture to ACTION_IMAGE_CAPTURE. Remove our old permission
  // even when reusing an existing Gradle project. resolveActivity needs visibility.
  manifest = manifest.replace(/\s*<uses-permission\s+android:name="android\.permission\.CAMERA"\s*\/>/g, '');
  const additions = [];
  if (!manifest.includes('android.media.action.IMAGE_CAPTURE')) {
    additions.push('    <queries><intent><action android:name="android.media.action.IMAGE_CAPTURE" /></intent></queries>');
  }
  if (!manifest.includes('android.hardware.camera')) {
    additions.push('    <uses-feature android:name="android.hardware.camera" android:required="false" />');
  }
  if (!manifest.includes('android.permission.POST_NOTIFICATIONS')) {
    additions.push('    <uses-permission android:name="android.permission.POST_NOTIFICATIONS" />');
  }
  if (additions.length > 0) {
    manifest = manifest.replace(
      '</manifest>',
      `${additions.join('\n')}\n</manifest>`
    );
  }

  fs.writeFileSync(manifestPath, manifest, 'utf8');
  console.log('Configured AndroidManifest.xml (adjustResize + minimal on-demand permissions)');
}

// 3. Patch styles.xml for cutout & edge-to-edge system bar transparency
const stylesPath = path.join(androidRoot, 'app/src/main/res/values/styles.xml');
if (fs.existsSync(stylesPath)) {
  let styles = fs.readFileSync(stylesPath, 'utf8');
  if (!styles.includes('windowLayoutInDisplayCutoutMode')) {
    styles = styles.replace(
      /<style name="AppTheme\.NoActionBar"[^>]*>/,
      `$&\n        <item name="android:windowLayoutInDisplayCutoutMode">shortEdges</item>\n        <item name="android:statusBarColor">@android:color/transparent</item>\n        <item name="android:navigationBarColor">@android:color/transparent</item>`
    );
    fs.writeFileSync(stylesPath, styles, 'utf8');
    console.log('Configured styles.xml for edge-to-edge display cutouts');
  }
}

// 4. Write Edge-to-Edge MainActivity.java with real WindowInsets -> CSS variables,
//    WindowInsetsControllerCompat light/dark bar theming, version lookup, external browser open,
//    and on-demand Android 13+ notification permission request.
const mainActivityPath = path.join(
  androidRoot,
  'app/src/main/java/com/nurnote/app/MainActivity.java'
);
fs.mkdirSync(path.dirname(mainActivityPath), { recursive: true });

const mainActivityJava = `package com.nurnote.app;

import android.Manifest;
import android.content.Intent;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.view.View;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;
import androidx.annotation.NonNull;
import androidx.core.app.ActivityCompat;
import androidx.core.content.ContextCompat;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.BridgeActivity;
import java.util.Locale;

public class MainActivity extends BridgeActivity {
    private static final int REQ_POST_NOTIFICATIONS = 1042;
    private volatile String latestInsetsJson = "{\\"top\\":0,\\"bottom\\":0,\\"left\\":0,\\"right\\":0}";

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        // Enable true Edge-to-Edge on Android 10 through Android 15+
        WindowCompat.setDecorFitsSystemWindows(getWindow(), false);
        getWindow().setStatusBarColor(Color.TRANSPARENT);
        getWindow().setNavigationBarColor(Color.TRANSPARENT);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            getWindow().setNavigationBarContrastEnforced(false);
        }
        applySystemBarsAppearance(false);

        final View contentRoot = findViewById(android.R.id.content);
        if (contentRoot != null) {
            ViewCompat.setOnApplyWindowInsetsListener(contentRoot, (view, windowInsets) -> {
                Insets bars = windowInsets.getInsets(
                    WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout()
                );
                Insets ime = windowInsets.getInsets(WindowInsetsCompat.Type.ime());
                float density = getResources().getDisplayMetrics().density;
                if (density <= 0f) density = 1f;

                float topDp = bars.top / density;
                float bottomDp = bars.bottom / density;
                float leftDp = bars.left / density;
                float rightDp = bars.right / density;

                // Keep soft keyboard above inputs without adding extra nav inset padding
                int imeBottomPx = Math.max(0, ime.bottom - bars.bottom);
                view.setPadding(0, 0, 0, imeBottomPx);

                latestInsetsJson = String.format(
                    Locale.US,
                    "{\\"top\\":%.2f,\\"bottom\\":%.2f,\\"left\\":%.2f,\\"right\\":%.2f}",
                    topDp, bottomDp, leftDp, rightDp
                );
                pushInsetsToWebView();
                return windowInsets;
            });
            ViewCompat.requestApplyInsets(contentRoot);
        }

        if (getBridge() != null && getBridge().getWebView() != null) {
            WebView webView = getBridge().getWebView();
            webView.addJavascriptInterface(new NurNoteNativeBridge(), "NurNoteNative");
            webView.post(this::pushInsetsToWebView);
        }
    }

    @Override
    public void onResume() {
        super.onResume();
        View contentRoot = findViewById(android.R.id.content);
        if (contentRoot != null) {
            ViewCompat.requestApplyInsets(contentRoot);
        }
        pushInsetsToWebView();
    }

    private void applySystemBarsAppearance(boolean isDark) {
        WindowInsetsControllerCompat controller =
            WindowCompat.getInsetsController(getWindow(), getWindow().getDecorView());
        if (controller != null) {
            // Light theme background -> dark status/nav bar icons; Dark theme -> light icons
            controller.setAppearanceLightStatusBars(!isDark);
            controller.setAppearanceLightNavigationBars(!isDark);
        }
    }

    private void pushInsetsToWebView() {
        if (getBridge() == null || getBridge().getWebView() == null) return;
        final WebView webView = getBridge().getWebView();
        final String json = latestInsetsJson;
        webView.post(() -> {
            String js = "(function(){"
                + "var i=" + json + ";"
                + "window.__NURNOTE_INSETS__=i;"
                + "var r=document.documentElement;"
                + "if(r){"
                + "r.style.setProperty('--native-safe-top',i.top+'px');"
                + "r.style.setProperty('--native-safe-bottom',i.bottom+'px');"
                + "r.style.setProperty('--native-safe-left',i.left+'px');"
                + "r.style.setProperty('--native-safe-right',i.right+'px');"
                + "}"
                + "window.dispatchEvent(new CustomEvent('nurnote:insets',{detail:i}));"
                + "})();";
            webView.evaluateJavascript(js, null);
        });
    }

    private void dispatchNotificationPermissionResult(String state) {
        if (getBridge() == null || getBridge().getWebView() == null) return;
        final WebView webView = getBridge().getWebView();
        webView.post(() -> webView.evaluateJavascript(
            "window.dispatchEvent(new CustomEvent('nurnote:notification-permission',{detail:{state:'" + state + "'}}));",
            null
        ));
    }

    @Override
    public void onRequestPermissionsResult(
        int requestCode,
        @NonNull String[] permissions,
        @NonNull int[] grantResults
    ) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
        if (requestCode == REQ_POST_NOTIFICATIONS) {
            boolean granted = grantResults.length > 0 && grantResults[0] == PackageManager.PERMISSION_GRANTED;
            dispatchNotificationPermissionResult(granted ? "granted" : "denied");
        }
    }

    // The system picker grants access only to the document selected by the user.
    private String pendingJson;
    private final androidx.activity.result.ActivityResultLauncher<String> createJson =
        registerForActivityResult(new androidx.activity.result.contract.ActivityResultContracts.CreateDocument("application/json"),
            uri -> {
                final String json = pendingJson;
                if (json == null) return;
                if (uri == null) {
                    finishJsonSave("cancelled");
                    return;
                }
                new Thread(() -> {
                    try (java.io.OutputStream out = getContentResolver().openOutputStream(uri, "wt")) {
                        if (out == null) throw new java.io.IOException();
                        java.io.Writer writer = new java.io.OutputStreamWriter(out, java.nio.charset.StandardCharsets.UTF_8);
                        writer.write(json);
                        writer.flush();
                    } catch (Exception e) {
                        runOnUiThread(() -> finishJsonSave("failed"));
                        return;
                    }
                    runOnUiThread(() -> finishJsonSave("saved"));
                }).start();
            });

    private void finishJsonSave(String result) {
        pendingJson = null;
        if (isDestroyed() || getBridge() == null || getBridge().getWebView() == null) return;
        getBridge().getWebView().evaluateJavascript(
            "window.dispatchEvent(new CustomEvent('nurnote:json-save',{detail:'" + result + "'}));", null);
    }

    private class NurNoteNativeBridge {
        @JavascriptInterface
        public void saveJson(String filename, String json) {
            runOnUiThread(() -> {
                if (pendingJson != null) return;
                if (filename == null || !filename.matches("nurnote-[A-Za-z0-9_-]+[.]json") || json == null) {
                    finishJsonSave("failed");
                    return;
                }
                pendingJson = json;
                try {
                    createJson.launch(filename);
                } catch (Exception e) {
                    finishJsonSave("failed");
                }
            });
        }

        @JavascriptInterface
        public String getInsetsJson() {
            return latestInsetsJson;
        }

        @JavascriptInterface
        public void setDarkTheme(boolean isDark) {
            runOnUiThread(() -> applySystemBarsAppearance(isDark));
        }

        @JavascriptInterface
        public String getAppVersion() {
            try {
                PackageInfo info = getPackageManager().getPackageInfo(getPackageName(), 0);
                return info.versionName != null ? info.versionName : "${appVersion}";
            } catch (Exception e) {
                return "${appVersion}";
            }
        }

        @JavascriptInterface
        public void openExternalUrl(String url) {
            if (url == null || ${trialTarget ? `!url.equals("${trialTarget}")` : '!url.startsWith("https://github.com/")'}) return;
            runOnUiThread(() -> {
                try {
                    Intent intent = new Intent(Intent.ACTION_VIEW, Uri.parse(url));
                    intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    startActivity(intent);
                } catch (Exception ignored) {
                    // Ignore if no browser available
                }
            });
        }

        @JavascriptInterface
        public String getNotificationPermissionState() {
            if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) {
                return "granted";
            }
            int status = ContextCompat.checkSelfPermission(
                MainActivity.this,
                Manifest.permission.POST_NOTIFICATIONS
            );
            return status == PackageManager.PERMISSION_GRANTED ? "granted" : "prompt";
        }

        @JavascriptInterface
        public void requestNotificationPermission() {
            if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) {
                dispatchNotificationPermissionResult("granted");
                return;
            }
            int status = ContextCompat.checkSelfPermission(
                MainActivity.this,
                Manifest.permission.POST_NOTIFICATIONS
            );
            if (status == PackageManager.PERMISSION_GRANTED) {
                dispatchNotificationPermissionResult("granted");
                return;
            }
            runOnUiThread(() -> ActivityCompat.requestPermissions(
                MainActivity.this,
                new String[]{Manifest.permission.POST_NOTIFICATIONS},
                REQ_POST_NOTIFICATIONS
            ));
        }
    }
}
`;

fs.writeFileSync(mainActivityPath, mainActivityJava, 'utf8');
console.log(`Configured Edge-to-Edge MainActivity.java at ${mainActivityPath}`);

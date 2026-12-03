package org.plainnotes.app;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Intent;
import android.content.IntentSender;
import android.content.pm.ApplicationInfo;
import android.graphics.Insets;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.provider.MediaStore;
import android.util.Base64;
import android.view.ViewGroup;
import android.view.WindowInsets;
import android.webkit.JavascriptInterface;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.Toast;

import androidx.webkit.WebViewAssetLoader;

import com.google.android.gms.auth.api.identity.AuthorizationRequest;
import com.google.android.gms.auth.api.identity.AuthorizationResult;
import com.google.android.gms.auth.api.identity.Identity;
import com.google.android.gms.common.api.ApiException;
import com.google.android.gms.common.api.Scope;

import org.json.JSONObject;

import java.io.OutputStream;
import java.util.Collections;
import java.util.Locale;

/**
 * Plain Notes for Android. The interface is bundled in the app and notes are stored
 * on the phone (WebView IndexedDB), so it works offline and without the computer.
 * Google Drive sync runs in the web code; this activity only supplies what a WebView
 * cannot do itself: Google sign-in, the file picker, and saving files to Downloads.
 */
public class MainActivity extends Activity {
    static final String APP_ORIGIN = "https://appassets.androidplatform.net";
    static final String START_URL = APP_ORIGIN + "/assets/www/index.html";
    static final String DRIVE_FILE = "https://www.googleapis.com/auth/drive.file";
    private static final int FILE_CHOOSER = 1;
    private static final int AUTHORIZE = 2;
    private static final int MAX_BRIDGE_BYTES = 30 * 1024 * 1024;

    private WebView webView;
    private WebViewAssetLoader assets;
    /** Origin of the page shown; the JavaScript bridge answers only the bundled app. */
    private volatile String pageOrigin = "";
    private ValueCallback<Uri[]> pendingFiles;
    private int pendingAuthorization = -1;
    private final boolean korean = Locale.getDefault().getLanguage().equals("ko");

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        if (getActionBar() != null) getActionBar().hide();
        FrameLayout root = new FrameLayout(this);
        // Android 15 draws apps edge to edge; keep content clear of the system bars and keyboard.
        root.setOnApplyWindowInsetsListener((view, insets) -> {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                Insets bars = insets.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.ime());
                view.setPadding(bars.left, bars.top, bars.right, bars.bottom);
                return WindowInsets.CONSUMED;
            }
            return insets;
        });
        setContentView(root);
        if ((getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) != 0) WebView.setWebContentsDebuggingEnabled(true);

        assets = new WebViewAssetLoader.Builder()
            .addPathHandler("/assets/", new WebViewAssetLoader.AssetsPathHandler(this))
            .build();
        webView = new WebView(this);
        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setSupportMultipleWindows(false);
        settings.setJavaScriptCanOpenWindowsAutomatically(false);
        settings.setGeolocationEnabled(false);

        webView.addJavascriptInterface(new Bridge(), "PlainNotesAndroid");
        webView.setWebViewClient(new WebViewClient() {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                return assets.shouldInterceptRequest(request.getUrl());
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri url = request.getUrl();
                if (APP_ORIGIN.equals(originOf(url))) return false;
                // Links in notes open in the browser; only web links are allowed.
                String scheme = url.getScheme() == null ? "" : url.getScheme().toLowerCase(Locale.ROOT);
                if (scheme.equals("https") || scheme.equals("http")) {
                    try { startActivity(new Intent(Intent.ACTION_VIEW, url)); } catch (ActivityNotFoundException ignored) { }
                }
                return true;
            }

            @Override
            public void onPageStarted(WebView view, String url, android.graphics.Bitmap favicon) {
                pageOrigin = originOf(Uri.parse(url));
            }
        });
        webView.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams params) {
                if (pendingFiles != null) pendingFiles.onReceiveValue(null);
                pendingFiles = callback;
                try {
                    Intent intent = params.createIntent();
                    if (params.getMode() == FileChooserParams.MODE_OPEN_MULTIPLE) intent.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
                    startActivityForResult(intent, FILE_CHOOSER);
                } catch (ActivityNotFoundException error) {
                    pendingFiles = null;
                    callback.onReceiveValue(null);
                    return false;
                }
                return true;
            }
        });
        root.addView(webView, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        if (state == null || webView.restoreState(state) == null) webView.loadUrl(START_URL);
    }

    private static String originOf(Uri uri) {
        if (uri == null || uri.getScheme() == null || uri.getHost() == null) return "";
        String origin = uri.getScheme().toLowerCase(Locale.ROOT) + "://" + uri.getHost().toLowerCase(Locale.ROOT);
        if (uri.getPort() != -1) origin += ":" + uri.getPort();
        return origin;
    }

    private String text(String english, String korean) {
        return this.korean ? korean : english;
    }

    /** Ask Google for a drive.file access token, showing the consent screen only when allowed. */
    private void requestToken(int id, boolean interactive) {
        AuthorizationRequest request = AuthorizationRequest.builder()
            .setRequestedScopes(Collections.singletonList(new Scope(DRIVE_FILE)))
            .build();
        Identity.getAuthorizationClient(this).authorize(request)
            .addOnSuccessListener(result -> {
                if (result.hasResolution()) {
                    if (!interactive || result.getPendingIntent() == null) {
                        reply(id, null, text("Sign in to Google again from Settings.", "설정에서 Google에 다시 로그인하세요."));
                        return;
                    }
                    try {
                        pendingAuthorization = id;
                        startIntentSenderForResult(result.getPendingIntent().getIntentSender(), AUTHORIZE, null, 0, 0, 0, null);
                    } catch (IntentSender.SendIntentException error) {
                        pendingAuthorization = -1;
                        reply(id, null, error.getMessage());
                    }
                } else {
                    reply(id, result.getAccessToken(), null);
                }
            })
            .addOnFailureListener(error -> reply(id, null, error.getMessage()));
    }

    private void reply(int id, String token, String error) {
        String script = "window.__plainNotesAuthResult && window.__plainNotesAuthResult(" + id + ","
            + (token == null ? "null" : JSONObject.quote(token)) + ","
            + (error == null ? "null" : JSONObject.quote(error)) + ")";
        runOnUiThread(() -> { if (webView != null) webView.evaluateJavascript(script, null); });
    }

    @Override
    protected void onSaveInstanceState(Bundle state) {
        super.onSaveInstanceState(state);
        if (webView != null) webView.saveState(state);
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode == FILE_CHOOSER && pendingFiles != null) {
            pendingFiles.onReceiveValue(WebChromeClient.FileChooserParams.parseResult(resultCode, data));
            pendingFiles = null;
        } else if (requestCode == AUTHORIZE && pendingAuthorization != -1) {
            int id = pendingAuthorization;
            pendingAuthorization = -1;
            try {
                AuthorizationResult result = Identity.getAuthorizationClient(this).getAuthorizationResultFromIntent(data);
                reply(id, result.getAccessToken(), null);
            } catch (ApiException error) {
                reply(id, null, text("Google sign-in was cancelled.", "Google 로그인이 취소되었습니다."));
            }
        }
    }

    @Override
    @SuppressWarnings("deprecation")
    public void onBackPressed() {
        // Let the app close an open note or menu first; otherwise leave the app.
        webView.evaluateJavascript("typeof window.plainNotesBack === 'function' && window.plainNotesBack()", handled -> {
            if (!"true".equals(handled)) MainActivity.super.onBackPressed();
        });
    }

    @Override
    protected void onDestroy() {
        if (webView != null) webView.destroy();
        super.onDestroy();
    }

    /** Native helpers for the bundled web app. Every method checks that the bundled app is the caller. */
    private final class Bridge {
        @JavascriptInterface
        public void authorize(int id, boolean interactive) {
            if (!APP_ORIGIN.equals(pageOrigin)) return;
            runOnUiThread(() -> requestToken(id, interactive));
        }

        @JavascriptInterface
        public void signOut() {
            // Plain Notes keeps no Google token on the phone; access can be removed under
            // Google Account → Security → Third-party connections.
        }

        @JavascriptInterface
        public boolean saveFile(String name, String mimeType, String base64) {
            if (!APP_ORIGIN.equals(pageOrigin) || base64 == null || base64.length() > MAX_BRIDGE_BYTES * 4 / 3 + 4) return false;
            String safeName = name == null ? "attachment" : name.replaceAll("[\\\\/:*?\"<>|\\x00-\\x1f]", "_");
            if (safeName.isEmpty() || safeName.length() > 200) safeName = "attachment";
            try {
                byte[] bytes = Base64.decode(base64, Base64.DEFAULT);
                ContentValues values = new ContentValues();
                values.put(MediaStore.Downloads.DISPLAY_NAME, safeName);
                values.put(MediaStore.Downloads.MIME_TYPE, mimeType == null || mimeType.isEmpty() ? "application/octet-stream" : mimeType);
                ContentResolver resolver = getContentResolver();
                Uri target = resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values);
                if (target == null) return false;
                try (OutputStream output = resolver.openOutputStream(target)) {
                    if (output == null) return false;
                    output.write(bytes);
                }
                final String saved = safeName;
                runOnUiThread(() -> Toast.makeText(MainActivity.this, text("Saved to Downloads: ", "다운로드 폴더에 저장: ") + saved, Toast.LENGTH_SHORT).show());
                return true;
            } catch (Exception error) {
                return false;
            }
        }
    }
}

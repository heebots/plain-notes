package org.plainnotes.app;

import android.app.Activity;
import android.app.DownloadManager;
import android.content.ActivityNotFoundException;
import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.ApplicationInfo;
import android.graphics.Insets;
import android.net.Uri;
import android.net.http.SslError;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.provider.MediaStore;
import android.text.InputType;
import android.util.Base64;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowInsets;
import android.webkit.CookieManager;
import android.webkit.JavascriptInterface;
import android.webkit.SslErrorHandler;
import android.webkit.URLUtil;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.TextView;
import android.widget.Toast;

import java.io.OutputStream;
import java.util.Locale;

/**
 * A thin shell around the Plain Notes web app served by the user's own computer.
 *
 * The phone stores no notes itself. It opens one HTTPS address (the user's reverse
 * proxy in front of Plain Notes), keeps navigation on that origin, and offers two
 * native helpers the web page cannot do inside a WebView: choosing files and saving
 * downloads.
 */
public class MainActivity extends Activity {
    private static final String PREFERENCES = "plain-notes";
    private static final String SERVER = "server";
    private static final int FILE_CHOOSER = 1;
    private static final int MAX_BRIDGE_BYTES = 30 * 1024 * 1024;

    private FrameLayout root;
    private WebView webView;
    private String serverOrigin;
    /** Origin of the page currently shown; the JavaScript bridge only answers this origin. */
    private volatile String pageOrigin = "";
    private ValueCallback<Uri[]> pendingFiles;
    private final boolean korean = Locale.getDefault().getLanguage().equals("ko");

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        if (getActionBar() != null) getActionBar().hide();
        root = new FrameLayout(this);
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
        serverOrigin = preferences().getString(SERVER, "");
        if (serverOrigin.isEmpty()) showSetup(null);
        else showApp(state);
    }

    private SharedPreferences preferences() {
        return getSharedPreferences(PREFERENCES, Context.MODE_PRIVATE);
    }

    private String text(String english, String korean) {
        return this.korean ? korean : english;
    }

    /** Accept only an https origin with no credentials, path, query or fragment. */
    static String validOrigin(String input) {
        if (input == null) return null;
        String value = input.trim();
        if (!value.contains("://")) value = "https://" + value;
        Uri uri = Uri.parse(value);
        if (!"https".equalsIgnoreCase(uri.getScheme()) || uri.getHost() == null || uri.getHost().isEmpty()) return null;
        if (uri.getUserInfo() != null || uri.getQuery() != null || uri.getFragment() != null) return null;
        String path = uri.getPath();
        if (path != null && !path.isEmpty() && !path.equals("/")) return null;
        String origin = "https://" + uri.getHost().toLowerCase(Locale.ROOT);
        if (uri.getPort() != -1 && uri.getPort() != 443) origin += ":" + uri.getPort();
        return origin;
    }

    private static String originOf(String url) {
        if (url == null) return "";
        Uri uri = Uri.parse(url);
        if (uri.getScheme() == null || uri.getHost() == null) return "";
        String origin = uri.getScheme().toLowerCase(Locale.ROOT) + "://" + uri.getHost().toLowerCase(Locale.ROOT);
        int port = uri.getPort();
        if (port != -1 && !(port == 443 && "https".equalsIgnoreCase(uri.getScheme()))) origin += ":" + port;
        return origin;
    }

    private void showSetup(String error) {
        if (webView != null) {
            root.removeView(webView);
            webView.destroy();
            webView = null;
        }
        LinearLayout form = new LinearLayout(this);
        form.setOrientation(LinearLayout.VERTICAL);
        form.setGravity(Gravity.CENTER_VERTICAL);
        int padding = dp(24);
        form.setPadding(padding, padding, padding, padding);

        TextView title = new TextView(this);
        title.setText("Plain Notes");
        title.setTextSize(26);
        form.addView(title);

        TextView intro = new TextView(this);
        intro.setText(text(
            "Enter the https:// address of the computer that runs Plain Notes (Settings → Other devices on that computer).",
            "Plain Notes가 실행 중인 컴퓨터의 https:// 주소를 입력하세요. (그 컴퓨터의 설정 → 다른 기기)"));
        intro.setPadding(0, dp(12), 0, dp(12));
        form.addView(intro);

        EditText address = new EditText(this);
        address.setHint("https://my-pc.tailnet.ts.net");
        address.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_URI);
        address.setSingleLine(true);
        address.setText(serverOrigin);
        form.addView(address);

        TextView message = new TextView(this);
        message.setText(error == null ? "" : error);
        message.setPadding(0, dp(8), 0, dp(8));
        form.addView(message);

        Button connect = new Button(this);
        connect.setText(text("Connect", "연결"));
        connect.setOnClickListener(view -> {
            String origin = validOrigin(address.getText().toString());
            if (origin == null) {
                message.setText(text("Use an https:// address without a path.", "경로 없이 https:// 주소를 입력하세요."));
                return;
            }
            if (!origin.equals(serverOrigin)) {
                // A different server must not receive the previous server's device cookie.
                CookieManager.getInstance().removeAllCookies(null);
            }
            serverOrigin = origin;
            preferences().edit().putString(SERVER, origin).apply();
            root.removeAllViews();
            showApp(null);
        });
        form.addView(connect);
        root.removeAllViews();
        root.addView(form, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
    }

    private void showError(String detail) {
        LinearLayout panel = new LinearLayout(this);
        panel.setOrientation(LinearLayout.VERTICAL);
        panel.setGravity(Gravity.CENTER);
        int padding = dp(24);
        panel.setPadding(padding, padding, padding, padding);
        TextView message = new TextView(this);
        message.setText(text(
            "Plain Notes on your computer cannot be reached. Check that the computer is on, Plain Notes is running, and this phone can reach " + serverOrigin + ".",
            "컴퓨터의 Plain Notes에 연결할 수 없습니다. 컴퓨터가 켜져 있고 Plain Notes가 실행 중인지, 이 휴대폰에서 " + serverOrigin + "에 접속할 수 있는지 확인하세요.")
            + (detail == null ? "" : "\n\n" + detail));
        message.setGravity(Gravity.CENTER);
        panel.addView(message);
        Button retry = new Button(this);
        retry.setText(text("Try again", "다시 시도"));
        retry.setOnClickListener(view -> {
            root.removeView(panel);
            webView.setVisibility(View.VISIBLE);
            webView.loadUrl(serverOrigin + "/");
        });
        panel.addView(retry);
        Button change = new Button(this);
        change.setText(text("Change address", "주소 변경"));
        change.setOnClickListener(view -> showSetup(null));
        panel.addView(change);
        webView.setVisibility(View.GONE);
        root.addView(panel, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
    }

    private void showApp(Bundle state) {
        if ((getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) != 0) WebView.setWebContentsDebuggingEnabled(true);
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
        settings.setSaveFormData(false);

        CookieManager cookies = CookieManager.getInstance();
        cookies.setAcceptCookie(true);
        cookies.setAcceptThirdPartyCookies(webView, false);

        webView.addJavascriptInterface(new Bridge(), "PlainNotesAndroid");
        webView.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri url = request.getUrl();
                if (originOf(url.toString()).equals(serverOrigin)) return false;
                // Everything else opens outside the app, and only web links are allowed.
                String scheme = url.getScheme() == null ? "" : url.getScheme().toLowerCase(Locale.ROOT);
                if (scheme.equals("https") || scheme.equals("http")) {
                    try { startActivity(new Intent(Intent.ACTION_VIEW, url)); } catch (ActivityNotFoundException ignored) { }
                }
                return true;
            }

            @Override
            public void onPageStarted(WebView view, String url, android.graphics.Bitmap favicon) {
                pageOrigin = originOf(url);
            }

            @Override
            public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
                if (request.isForMainFrame()) showError(String.valueOf(error.getDescription()));
            }

            @Override
            public void onReceivedSslError(WebView view, SslErrorHandler handler, SslError error) {
                // Never accept an invalid certificate: that is exactly what an attacker would present.
                handler.cancel();
                showError(text("The server's HTTPS certificate is not valid.", "서버의 HTTPS 인증서가 올바르지 않습니다."));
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
        webView.setDownloadListener((url, userAgent, contentDisposition, mimeType, length) -> {
            if (!originOf(url).equals(serverOrigin)) return;
            DownloadManager.Request request = new DownloadManager.Request(Uri.parse(url));
            String cookie = CookieManager.getInstance().getCookie(url);
            if (cookie != null) request.addRequestHeader("Cookie", cookie);
            request.addRequestHeader("User-Agent", userAgent);
            String name = URLUtil.guessFileName(url, contentDisposition, mimeType);
            request.setTitle(name);
            request.setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED);
            request.setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, name);
            ((DownloadManager) getSystemService(DOWNLOAD_SERVICE)).enqueue(request);
            Toast.makeText(this, text("Downloading ", "다운로드 중: ") + name, Toast.LENGTH_SHORT).show();
        });
        root.addView(webView, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        if (state == null || webView.restoreState(state) == null) webView.loadUrl(serverOrigin + "/");
    }

    @Override
    protected void onSaveInstanceState(Bundle state) {
        super.onSaveInstanceState(state);
        if (webView != null) webView.saveState(state);
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode != FILE_CHOOSER || pendingFiles == null) return;
        pendingFiles.onReceiveValue(WebChromeClient.FileChooserParams.parseResult(resultCode, data));
        pendingFiles = null;
    }

    @Override
    @SuppressWarnings("deprecation")
    public void onBackPressed() {
        if (webView == null) { super.onBackPressed(); return; }
        // Let the app close an open note or menu first; otherwise leave the app.
        webView.evaluateJavascript("typeof window.plainNotesBack === 'function' && window.plainNotesBack()", handled -> {
            if ("true".equals(handled)) return;
            if (webView.canGoBack()) webView.goBack();
            else MainActivity.super.onBackPressed();
        });
    }

    @Override
    protected void onDestroy() {
        if (webView != null) webView.destroy();
        super.onDestroy();
    }

    private int dp(int value) {
        return Math.round(value * getResources().getDisplayMetrics().density);
    }

    /** Saves files the web page created in memory (attachments), which a WebView cannot download itself. */
    private final class Bridge {
        @JavascriptInterface
        public boolean saveFile(String name, String mimeType, String base64) {
            if (!serverOrigin.equals(pageOrigin) || base64 == null || base64.length() > MAX_BRIDGE_BYTES * 4 / 3 + 4) return false;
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

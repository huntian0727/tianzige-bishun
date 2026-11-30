package com.tianzige.bishun;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.res.AssetManager;
import android.graphics.Color;
import android.net.Uri;
import android.os.Bundle;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.view.Window;
import android.webkit.JavascriptInterface;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.ScrollView;
import android.widget.TextView;

import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsControllerCompat;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.PrintWriter;
import java.io.StringWriter;
import java.nio.charset.StandardCharsets;
import java.util.HashMap;
import java.util.Map;

public class MainActivity extends Activity {

    private static final String VIRTUAL_HOST = "hanzi.local";
    private static final String START_URL = "https://" + VIRTUAL_HOST + "/index.html";
    private FrameLayout rootLayout;
    private WebView webView;
    private AppUpdater appUpdater;
    private TtsBridge ttsBridge;
    private PrintBridge printBridge;

    @SuppressLint("SetJavaScriptEnabled")
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        try {
            rootLayout = new FrameLayout(this);
            rootLayout.setBackgroundColor(Color.parseColor("#FBF8F1"));
            rootLayout.setFitsSystemWindows(true);

            webView = new WebView(this);
            webView.setBackgroundColor(Color.parseColor("#FBF8F1"));
            webView.setOverScrollMode(View.OVER_SCROLL_NEVER);

            WebSettings settings = webView.getSettings();
            settings.setJavaScriptEnabled(true);
            settings.setDomStorageEnabled(true);
            settings.setAllowFileAccess(false);
            settings.setAllowContentAccess(false);
            settings.setBuiltInZoomControls(false);
            settings.setDisplayZoomControls(false);
            settings.setUseWideViewPort(true);
            settings.setLoadWithOverviewMode(true);
            settings.setCacheMode(WebSettings.LOAD_NO_CACHE);

            appUpdater = new AppUpdater(this, webView);
            webView.addJavascriptInterface(appUpdater, "AndroidUpdater");

            ttsBridge = new TtsBridge(this);
            webView.addJavascriptInterface(ttsBridge, "AndroidTts");

            printBridge = new PrintBridge(this);
            webView.addJavascriptInterface(printBridge, "AndroidPrint");

            webView.addJavascriptInterface(new ThemeBridge(), "AndroidTheme");

            final AssetManager assets = getAssets();
            webView.setWebViewClient(new WebViewClient() {
                @Override
                public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                    Uri uri = request.getUrl();
                    if (uri != null && VIRTUAL_HOST.equals(uri.getHost())) {
                        String path = uri.getPath();
                        if (path == null || path.isEmpty() || "/".equals(path)) {
                            path = "/index.html";
                        }
                        if (path.contains("..")) {
                            return notFoundResponse();
                        }
                        String assetPath = "www" + path;
                        try {
                            InputStream stream = assets.open(assetPath);
                            String mime = guessMimeType(assetPath);
                            Map<String, String> headers = new HashMap<>();
                            headers.put("Cache-Control", "no-store");
                            return new WebResourceResponse(mime, "UTF-8", 200, "OK", headers, stream);
                        } catch (IOException e) {
                            return notFoundResponse();
                        }
                    }
                    // WebView 自身始终纯离线：仅在用户主动点击检查更新时由原生 AppUpdater 发起请求
                    return notFoundResponse();
                }

                @Override
                public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                    Uri uri = request.getUrl();
                    return uri == null || !VIRTUAL_HOST.equals(uri.getHost());
                }
            });

            rootLayout.addView(webView, new FrameLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT,
                    ViewGroup.LayoutParams.MATCH_PARENT
            ));

            // 必须先 setContentView 初始化窗口层级，再配置状态栏外观
            setContentView(rootLayout);
            applySystemBarsSafe("#FBF8F1", true);

            webView.loadUrl(START_URL);
        } catch (Throwable t) {
            showFallbackErrorScreen(t);
        }
    }

    private class ThemeBridge {
        @JavascriptInterface
        public void setSystemBars(String bgHex, boolean isLightBackground) {
            runOnUiThread(() -> applySystemBarsSafe(bgHex, isLightBackground));
        }
    }

    private void applySystemBarsSafe(String bgHex, boolean isLightBackground) {
        try {
            int color = Color.parseColor(bgHex);
            if (rootLayout != null) rootLayout.setBackgroundColor(color);
            if (webView != null) webView.setBackgroundColor(color);

            Window window = getWindow();
            if (window == null) return;
            window.setStatusBarColor(color);
            window.setNavigationBarColor(color);

            View decor = window.getDecorView();
            if (decor != null) {
                WindowInsetsControllerCompat controller =
                        WindowCompat.getInsetsController(window, decor);
                if (controller != null) {
                    controller.setAppearanceLightStatusBars(isLightBackground);
                    controller.setAppearanceLightNavigationBars(isLightBackground);
                }
            }
        } catch (Throwable ignored) {
            // 状态栏配色失败不影响主功能运行
        }
    }

    private void showFallbackErrorScreen(Throwable t) {
        ScrollView scroll = new ScrollView(this);
        scroll.setBackgroundColor(Color.parseColor("#FBF8F1"));
        TextView tv = new TextView(this);
        tv.setPadding(48, 96, 48, 48);
        tv.setTextColor(Color.parseColor("#232220"));
        tv.setTextSize(14f);
        tv.setGravity(Gravity.START);
        StringWriter sw = new StringWriter();
        t.printStackTrace(new PrintWriter(sw));
        tv.setText("启动初始化失败，请截图反馈以下信息：\n\n" + sw);
        scroll.addView(tv);
        setContentView(scroll);
    }

    private static WebResourceResponse notFoundResponse() {
        return new WebResourceResponse(
            "text/plain",
            "UTF-8",
            404,
            "Not Found",
            null,
            new ByteArrayInputStream("Not Found".getBytes(StandardCharsets.UTF_8))
        );
    }

    private static String guessMimeType(String path) {
        String lower = path.toLowerCase();
        if (lower.endsWith(".html")) return "text/html";
        if (lower.endsWith(".css")) return "text/css";
        if (lower.endsWith(".js")) return "application/javascript";
        if (lower.endsWith(".json")) return "application/json";
        if (lower.endsWith(".svg")) return "image/svg+xml";
        if (lower.endsWith(".png")) return "image/png";
        return "application/octet-stream";
    }

    @Override
    public void onBackPressed() {
        if (webView != null) {
            webView.evaluateJavascript(
                "window.__handleBackPress ? window.__handleBackPress() : false",
                value -> {
                    if (!"true".equals(value) && !isFinishing() && !isDestroyed()) {
                        runOnUiThread(() -> {
                            if (!isFinishing() && !isDestroyed()) {
                                MainActivity.super.onBackPressed();
                            }
                        });
                    }
                }
            );
        } else {
            super.onBackPressed();
        }
    }

    @Override
    protected void onDestroy() {
        if (printBridge != null) {
            printBridge.destroy();
            printBridge = null;
        }
        if (ttsBridge != null) {
            ttsBridge.destroy();
            ttsBridge = null;
        }
        if (appUpdater != null) {
            appUpdater.destroy();
            appUpdater = null;
        }
        if (webView != null) {
            webView.destroy();
            webView = null;
        }
        super.onDestroy();
    }
}

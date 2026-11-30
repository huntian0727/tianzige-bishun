package com.tianzige.bishun;

import android.app.Activity;
import android.content.Context;
import android.print.PrintAttributes;
import android.print.PrintDocumentAdapter;
import android.print.PrintManager;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;
import android.webkit.WebViewClient;

/**
 * 基于 Android 原生 PrintManager 的 A4 田字格字帖打印 / 导出 PDF 桥接。
 * 支持直接另存为矢量高清 PDF 或连接家用无线打印机。
 */
public class PrintBridge {

    private final Activity activity;
    // 强引用防止打印队列初始化完成前被 GC 回收
    private WebView activePrintWebView;

    public PrintBridge(Activity activity) {
        this.activity = activity;
    }

    @JavascriptInterface
    public boolean printHtml(String jobTitle, String htmlContent) {
        if (htmlContent == null || htmlContent.isEmpty()) return false;
        final String safeTitle = (jobTitle != null && !jobTitle.trim().isEmpty())
                ? jobTitle.trim()
                : "田字格练字帖";

        activity.runOnUiThread(() -> {
            try {
                if (activity.isFinishing() || activity.isDestroyed()) return;

                WebView printWebView = new WebView(activity);
                printWebView.getSettings().setJavaScriptEnabled(false);
                printWebView.setWebViewClient(new WebViewClient() {
                    @Override
                    public void onPageFinished(WebView view, String url) {
                        try {
                            PrintManager pm = (PrintManager) activity.getSystemService(Context.PRINT_SERVICE);
                            if (pm == null) return;
                            PrintDocumentAdapter adapter = view.createPrintDocumentAdapter(safeTitle);
                            PrintAttributes attrs = new PrintAttributes.Builder()
                                    .setMediaSize(PrintAttributes.MediaSize.ISO_A4)
                                    .setColorMode(PrintAttributes.COLOR_MODE_COLOR)
                                    .setMinMargins(PrintAttributes.Margins.NO_MARGINS)
                                    .build();
                            pm.print(safeTitle, adapter, attrs);
                        } catch (Throwable ignored) {
                        }
                    }
                });

                activePrintWebView = printWebView;
                printWebView.loadDataWithBaseURL(
                        "https://hanzi.local/",
                        htmlContent,
                        "text/html",
                        "UTF-8",
                        null
                );
            } catch (Throwable ignored) {
            }
        });
        return true;
    }

    public void destroy() {
        if (activePrintWebView != null) {
            try {
                activePrintWebView.destroy();
            } catch (Throwable ignored) {
            }
            activePrintWebView = null;
        }
    }
}

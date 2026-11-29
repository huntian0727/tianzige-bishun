package com.tianzige.bishun;

import android.app.Activity;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;

import androidx.core.content.FileProvider;

import org.json.JSONObject;

import java.io.BufferedInputStream;
import java.io.BufferedReader;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicBoolean;

/**
 * 基于 GitHub Releases 的应用内手动检查更新与 APK 下载安装器。
 * 平时不会主动联网，仅在用户点击“检查更新”后触发请求。
 */
public class AppUpdater {

    private static final String LATEST_MANIFEST_URL =
            "https://github.com/" + BuildConfig.GITHUB_REPO + "/releases/latest/download/latest.json";
    private static final String LATEST_REDIRECT_URL =
            "https://github.com/" + BuildConfig.GITHUB_REPO + "/releases/latest";
    private static final String GITHUB_RELEASES_PAGE =
            "https://github.com/" + BuildConfig.GITHUB_REPO + "/releases";
    private static final String USER_AGENT =
            "TianzigeBishun-Android/" + BuildConfig.VERSION_NAME;

    private final Activity activity;
    private final WebView webView;
    private final ExecutorService executor = Executors.newSingleThreadExecutor();
    private final AtomicBoolean cancelFlag = new AtomicBoolean(false);
    private volatile File lastDownloadedApk = null;

    public AppUpdater(Activity activity, WebView webView) {
        this.activity = activity;
        this.webView = webView;
    }

    @JavascriptInterface
    public String getAppVersion() {
        return BuildConfig.VERSION_NAME;
    }

    @JavascriptInterface
    public String getReleasesPageUrl() {
        return GITHUB_RELEASES_PAGE;
    }

    @JavascriptInterface
    public void checkUpdate() {
        executor.execute(() -> {
            try {
                JSONObject info = fetchViaLatestManifest();
                if (info == null) {
                    info = fetchViaLatestRedirect();
                }
                if (info == null) {
                    JSONObject upToDate = new JSONObject();
                    upToDate.put("status", "up_to_date");
                    upToDate.put("currentVersion", BuildConfig.VERSION_NAME);
                    upToDate.put("latestVersion", BuildConfig.VERSION_NAME);
                    upToDate.put("htmlUrl", GITHUB_RELEASES_PAGE);
                    dispatchJs("window.__onUpdateCheckResult", upToDate.toString());
                    return;
                }

                String latestVersion = normalizeVersion(info.optString("version", info.optString("tagName", "")));
                boolean hasUpdate = !latestVersion.isEmpty()
                        && compareVersions(latestVersion, BuildConfig.VERSION_NAME) > 0;

                JSONObject res = new JSONObject();
                res.put("status", hasUpdate ? "available" : "up_to_date");
                res.put("currentVersion", BuildConfig.VERSION_NAME);
                res.put("latestVersion", latestVersion.isEmpty() ? BuildConfig.VERSION_NAME : latestVersion);
                res.put("tagName", info.optString("tagName", "v" + latestVersion));
                res.put("releaseNotes", info.optString("releaseNotes", ""));
                res.put("htmlUrl", info.optString("htmlUrl", GITHUB_RELEASES_PAGE));
                res.put("apkUrl", info.optString("apkUrl", ""));
                res.put("apkName", info.optString("apkName", "tianzige-bishun-v" + latestVersion + ".apk"));
                res.put("apkSize", info.optLong("apkSize", 0));
                dispatchJs("window.__onUpdateCheckResult", res.toString());
            } catch (Exception e) {
                try {
                    JSONObject err = new JSONObject();
                    err.put("status", "error");
                    err.put("message", e.getMessage() != null ? e.getMessage() : "网络连接失败");
                    err.put("htmlUrl", GITHUB_RELEASES_PAGE);
                    dispatchJs("window.__onUpdateCheckResult", err.toString());
                } catch (Exception ignored) {
                }
            }
        });
    }

    /**
     * 主通道：拉取 Release 附件中的 latest.json（走 GitHub 静态下载链路，无 60次/小时 API 限流）
     */
    private JSONObject fetchViaLatestManifest() {
        HttpURLConnection conn = null;
        try {
            conn = openFollowingRedirects(LATEST_MANIFEST_URL, 6);
            int code = conn.getResponseCode();
            if (code >= 200 && code < 300) {
                String body = readStreamToString(conn.getInputStream());
                return new JSONObject(body);
            }
            return null;
        } catch (Exception ignored) {
            return null;
        } finally {
            if (conn != null) conn.disconnect();
        }
    }

    /**
     * 兜底通道：通过 /releases/latest 的 302 跳转地址解析最新版本号（同样无 API 限流）
     */
    private JSONObject fetchViaLatestRedirect() throws IOException {
        HttpURLConnection conn = null;
        try {
            conn = (HttpURLConnection) new URL(LATEST_REDIRECT_URL).openConnection();
            conn.setInstanceFollowRedirects(false);
            conn.setConnectTimeout(12000);
            conn.setReadTimeout(12000);
            conn.setRequestProperty("User-Agent", USER_AGENT);
            int code = conn.getResponseCode();
            if (code == 404) return null;
            if (code == HttpURLConnection.HTTP_MOVED_PERM
                    || code == HttpURLConnection.HTTP_MOVED_TEMP
                    || code == 307
                    || code == 308) {
                String loc = conn.getHeaderField("Location");
                if (loc != null && loc.contains("/releases/tag/")) {
                    String tag = loc.substring(loc.lastIndexOf("/releases/tag/") + "/releases/tag/".length()).trim();
                    int qIdx = tag.indexOf('?');
                    if (qIdx >= 0) tag = tag.substring(0, qIdx);
                    String ver = normalizeVersion(tag);
                    try {
                        JSONObject obj = new JSONObject();
                        obj.put("version", ver);
                        obj.put("tagName", tag);
                        obj.put("releaseNotes", "新版本已发布，可点击立即下载更新。");
                        obj.put("htmlUrl", loc);
                        obj.put("apkName", "tianzige-bishun-v" + ver + ".apk");
                        obj.put("apkUrl", "https://github.com/" + BuildConfig.GITHUB_REPO
                                + "/releases/download/" + tag + "/tianzige-bishun-v" + ver + ".apk");
                        obj.put("apkSize", 0);
                        return obj;
                    } catch (Exception ignored) {
                    }
                }
            }
            throw new IOException("无法获取版本信息（HTTP " + code + "）");
        } finally {
            if (conn != null) conn.disconnect();
        }
    }

    @JavascriptInterface
    public void downloadAndInstall(String downloadUrl, String fileName) {
        if (downloadUrl == null || !downloadUrl.startsWith("https://")) {
            dispatchDownloadState("error", "无效的下载地址");
            return;
        }
        cancelFlag.set(false);
        executor.execute(() -> {
            HttpURLConnection conn = null;
            File targetFile = null;
            try {
                File updateDir = new File(activity.getCacheDir(), "updates");
                if (!updateDir.exists()) {
                    //noinspection ResultOfMethodCallIgnored
                    updateDir.mkdirs();
                }
                // 清理旧的缓存安装包
                File[] existing = updateDir.listFiles();
                if (existing != null) {
                    for (File f : existing) {
                        //noinspection ResultOfMethodCallIgnored
                        f.delete();
                    }
                }

                String safeName = (fileName != null && fileName.toLowerCase().endsWith(".apk"))
                        ? fileName.replaceAll("[^a-zA-Z0-9._-]", "_")
                        : "tianzige-update.apk";
                targetFile = new File(updateDir, safeName);

                conn = openFollowingRedirects(downloadUrl, 6);
                int code = conn.getResponseCode();
                if (code < 200 || code >= 300) {
                    throw new IOException("下载失败（HTTP " + code + "）");
                }

                long totalBytes = parseContentLength(conn);
                long downloaded = 0;
                long lastEmitTime = 0;

                try (InputStream in = new BufferedInputStream(conn.getInputStream(), 16384);
                     FileOutputStream out = new FileOutputStream(targetFile)) {
                    byte[] buffer = new byte[16384];
                    int read;
                    while ((read = in.read(buffer)) != -1) {
                        if (cancelFlag.get()) {
                            //noinspection ResultOfMethodCallIgnored
                            targetFile.delete();
                            dispatchDownloadState("cancelled", "已取消下载");
                            return;
                        }
                        out.write(buffer, 0, read);
                        downloaded += read;

                        long now = System.currentTimeMillis();
                        if (now - lastEmitTime >= 150 || (totalBytes > 0 && downloaded >= totalBytes)) {
                            lastEmitTime = now;
                            int percent = totalBytes > 0
                                    ? (int) Math.min(100, (downloaded * 100L) / totalBytes)
                                    : -1;
                            dispatchProgress(percent, downloaded, totalBytes);
                        }
                    }
                    out.flush();
                }

                if (downloaded < 100_000) {
                    throw new IOException("下载文件不完整，请重试或改用浏览器下载");
                }

                lastDownloadedApk = targetFile;
                dispatchProgress(100, downloaded, totalBytes > 0 ? totalBytes : downloaded);
                dispatchDownloadState("ready", "下载完成");

                final File apkToInstall = targetFile;
                activity.runOnUiThread(() -> launchInstaller(apkToInstall));
            } catch (Exception e) {
                if (targetFile != null && targetFile.exists()) {
                    //noinspection ResultOfMethodCallIgnored
                    targetFile.delete();
                }
                dispatchDownloadState("error", e.getMessage() != null ? e.getMessage() : "下载出错，请重试");
            } finally {
                if (conn != null) conn.disconnect();
            }
        });
    }

    @JavascriptInterface
    public void cancelDownload() {
        cancelFlag.set(true);
    }

    @JavascriptInterface
    public void installDownloadedApk() {
        final File apk = lastDownloadedApk;
        if (apk == null || !apk.exists()) {
            dispatchDownloadState("error", "未找到已下载的安装包，请重新下载");
            return;
        }
        activity.runOnUiThread(() -> launchInstaller(apk));
    }

    @JavascriptInterface
    public void openInBrowser(String url) {
        if (url == null || !url.startsWith("https://")) return;
        activity.runOnUiThread(() -> {
            try {
                Intent intent = new Intent(Intent.ACTION_VIEW, Uri.parse(url));
                intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                activity.startActivity(intent);
            } catch (Exception ignored) {
            }
        });
    }

    private void launchInstaller(File apkFile) {
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
                    && !activity.getPackageManager().canRequestPackageInstalls()) {
                dispatchDownloadState("need_permission",
                        "请在系统设置中允许「田字格笔顺」安装应用，返回后点击「立即安装」即可。");
                Intent permIntent = new Intent(
                        Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                        Uri.parse("package:" + activity.getPackageName())
                );
                permIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                activity.startActivity(permIntent);
                return;
            }

            Uri apkUri = FileProvider.getUriForFile(
                    activity,
                    activity.getPackageName() + ".fileprovider",
                    apkFile
            );
            Intent installIntent = new Intent(Intent.ACTION_VIEW);
            installIntent.setDataAndType(apkUri, "application/vnd.android.package-archive");
            installIntent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            installIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            activity.startActivity(installIntent);
        } catch (Exception e) {
            dispatchDownloadState("error", "无法调起系统安装器：" + e.getMessage());
        }
    }

    private static HttpURLConnection openFollowingRedirects(String initialUrl, int maxHops) throws IOException {
        String currentUrl = initialUrl;
        for (int hop = 0; hop < maxHops; hop++) {
            HttpURLConnection conn = (HttpURLConnection) new URL(currentUrl).openConnection();
            conn.setInstanceFollowRedirects(false);
            conn.setConnectTimeout(15000);
            conn.setReadTimeout(30000);
            conn.setRequestProperty("User-Agent", USER_AGENT);

            int code = conn.getResponseCode();
            if (code == HttpURLConnection.HTTP_MOVED_PERM
                    || code == HttpURLConnection.HTTP_MOVED_TEMP
                    || code == HttpURLConnection.HTTP_SEE_OTHER
                    || code == 307
                    || code == 308) {
                String location = conn.getHeaderField("Location");
                conn.disconnect();
                if (location == null || location.isEmpty()) {
                    throw new IOException("重定向地址为空");
                }
                currentUrl = new URL(new URL(currentUrl), location).toString();
                continue;
            }
            return conn;
        }
        throw new IOException("下载重定向次数过多");
    }

    private static long parseContentLength(HttpURLConnection conn) {
        String header = conn.getHeaderField("Content-Length");
        if (header != null) {
            try {
                return Long.parseLong(header.trim());
            } catch (NumberFormatException ignored) {
            }
        }
        return conn.getContentLength();
    }

    private static String readStreamToString(InputStream stream) throws IOException {
        StringBuilder sb = new StringBuilder();
        try (BufferedReader reader = new BufferedReader(new InputStreamReader(stream, StandardCharsets.UTF_8))) {
            String line;
            while ((line = reader.readLine()) != null) {
                sb.append(line).append('\n');
            }
        }
        String result = sb.toString();
        if (result.startsWith("\uFEFF")) {
            result = result.substring(1);
        }
        return result;
    }

    private static String normalizeVersion(String tag) {
        if (tag == null) return "";
        String cleaned = tag.trim();
        if (cleaned.startsWith("v") || cleaned.startsWith("V")) {
            cleaned = cleaned.substring(1);
        }
        return cleaned;
    }

    static int compareVersions(String v1, String v2) {
        String[] p1 = normalizeVersion(v1).split("[^0-9]+");
        String[] p2 = normalizeVersion(v2).split("[^0-9]+");
        int len = Math.max(p1.length, p2.length);
        for (int i = 0; i < len; i++) {
            int n1 = (i < p1.length && !p1[i].isEmpty()) ? safeParseInt(p1[i]) : 0;
            int n2 = (i < p2.length && !p2[i].isEmpty()) ? safeParseInt(p2[i]) : 0;
            if (n1 != n2) return Integer.compare(n1, n2);
        }
        return 0;
    }

    private static int safeParseInt(String s) {
        try {
            return Integer.parseInt(s);
        } catch (NumberFormatException e) {
            return 0;
        }
    }

    private void dispatchProgress(int percent, long downloaded, long total) {
        try {
            JSONObject obj = new JSONObject();
            obj.put("percent", percent);
            obj.put("downloaded", downloaded);
            obj.put("total", total);
            dispatchJs("window.__onUpdateDownloadProgress", obj.toString());
        } catch (Exception ignored) {
        }
    }

    private void dispatchDownloadState(String state, String message) {
        try {
            JSONObject obj = new JSONObject();
            obj.put("state", state);
            obj.put("message", message);
            dispatchJs("window.__onUpdateDownloadState", obj.toString());
        } catch (Exception ignored) {
        }
    }

    private void dispatchJs(String fnName, String jsonPayload) {
        final String script = "if(" + fnName + "){" + fnName + "(" + JSONObject.quote(jsonPayload) + ");}";
        activity.runOnUiThread(() -> {
            if (webView != null) {
                webView.evaluateJavascript(script, null);
            }
        });
    }

    public void destroy() {
        cancelFlag.set(true);
        executor.shutdownNow();
    }
}

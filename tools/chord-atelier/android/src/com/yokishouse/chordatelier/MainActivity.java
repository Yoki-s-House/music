package com.yokishouse.chordatelier;

import android.app.Activity;
import android.content.ClipData;
import android.content.Intent;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.view.View;
import android.view.WindowInsets;
import android.webkit.JavascriptInterface;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.TextView;
import android.widget.Toast;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.util.Collections;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import org.json.JSONObject;

public final class MainActivity extends Activity {
    private static final String HOST = "appassets.androidplatform.net";
    private static final String HOME = "https://" + HOST + "/assets/www/index.html";
    private static final int SAVE_PDF = 40, SHARE_PDF = 41;
    private final ExecutorService writer = Executors.newSingleThreadExecutor();
    private WebView web;
    private PdfTransfer transfer;
    private PdfTransfer.Result pendingPdf;
    private volatile boolean exportBusy;

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        File directory = new File(getCacheDir(), "pdf-exports");
        transfer = new PdfTransfer(directory);
        File[] previous = directory.listFiles();
        if (previous != null) for (File file : previous) {
            if (file.isFile() && file.lastModified() < System.currentTimeMillis() - 86400000L
                    && file.getName().matches("[0-9a-f-]{36}\\.pdf(\\.name)?")) file.delete();
        }

        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(Color.rgb(243, 245, 241));
        root.setOnApplyWindowInsetsListener((view, insets) -> {
            if (Build.VERSION.SDK_INT >= 30) {
                android.graphics.Insets safe = insets.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout() | WindowInsets.Type.ime());
                view.setPadding(safe.left, safe.top, safe.right, safe.bottom);
                return WindowInsets.CONSUMED;
            }
            view.setPadding(insets.getSystemWindowInsetLeft(), insets.getSystemWindowInsetTop(), insets.getSystemWindowInsetRight(), insets.getSystemWindowInsetBottom());
            return insets.consumeSystemWindowInsets();
        });
        setContentView(root);
        try { web = new WebView(this); }
        catch (RuntimeException error) {
            TextView message = new TextView(this);
            message.setText("编曲工坊需要 Android System WebView。请先在系统应用商店启用或更新它，再打开本应用。");
            message.setTextSize(18); message.setPadding(32, 64, 32, 32); root.addView(message);
            return;
        }
        root.addView(web, new FrameLayout.LayoutParams(-1, -1));
        web.setBackgroundColor(Color.rgb(243, 245, 241));
        WebSettings settings = web.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setAllowFileAccessFromFileURLs(false);
        settings.setAllowUniversalAccessFromFileURLs(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setMediaPlaybackRequiresUserGesture(true);
        settings.setSupportMultipleWindows(false);
        settings.setJavaScriptCanOpenWindowsAutomatically(false);
        web.setWebChromeClient(new WebChromeClient() {
            @Override public boolean onConsoleMessage(android.webkit.ConsoleMessage message) {
                if (message.messageLevel() == android.webkit.ConsoleMessage.MessageLevel.ERROR)
                    android.util.Log.e("MusicAtelier", "JS_ERROR " + message.message());
                return true;
            }
        });
        web.addJavascriptInterface(new AndroidBridge(), "NativeAndroid");
        web.setWebViewClient(new WebViewClient() {
            @Override public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                Uri uri = request.getUrl();
                String path = uri.getPath();
                // loadDataWithBaseURL internally uses a data: navigation. Do not turn the
                // app's own inline document or data images into an artificial HTTP 403.
                if ("data".equals(uri.getScheme()) || ("about".equals(uri.getScheme()) && "blank".equals(uri.getSchemeSpecificPart()))) return null;
                if ("GET".equals(request.getMethod()) && "https".equals(uri.getScheme()) && HOST.equals(uri.getHost())
                        && (uri.getPort() == -1 || uri.getPort() == 443) && uri.getUserInfo() == null
                        && path != null && path.startsWith("/assets/www/") && !path.contains("..") && !path.contains("\\")) {
                    String asset = path.substring("/assets/".length());
                    try {
                        InputStream stream = getAssets().open(asset);
                        String mime = asset.endsWith(".html") ? "text/html" : asset.endsWith(".js") ? "application/javascript"
                            : asset.endsWith(".css") ? "text/css" : asset.endsWith(".svg") ? "image/svg+xml"
                            : asset.endsWith(".png") ? "image/png" : "application/octet-stream";
                        return new WebResourceResponse(mime, asset.endsWith(".png") ? null : "UTF-8", 200, "OK", Collections.singletonMap("Cache-Control", "no-store"), stream);
                    } catch (IOException ignored) {}
                }
                return new WebResourceResponse("text/plain", "UTF-8", 403, "Blocked", Collections.emptyMap(), new ByteArrayInputStream(new byte[0]));
            }
            @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                String url = request.getUrl().toString();
                return !(url.equals(HOME) || url.startsWith(HOME + "#"));
            }
            @Override public void onPageFinished(WebView view, String url) {
                view.requestApplyInsets();
                view.postDelayed(() -> view.evaluateJavascript("JSON.stringify({title:document.title,cards:document.querySelectorAll('.event').length,native:!!window.NativeAndroid})",
                    value -> android.util.Log.i("MusicAtelier", "PAGE_READY " + value)), 1000);
            }
            @Override public void onReceivedError(WebView view, WebResourceRequest request, android.webkit.WebResourceError error) {
                if (request.isForMainFrame()) android.util.Log.e("MusicAtelier", "PAGE_ERROR " + error.getErrorCode() + " " + error.getDescription());
            }
        });
        // The whole page is also embedded in DEX; no AssetManager lookup is needed at launch.
        try {
            String page = EmbeddedPage.read();
            android.util.Log.i("MusicAtelier", "BUNDLED_PAGE_READY " + page.length());
            web.loadDataWithBaseURL(HOME, page, "text/html", null, HOME);
        } catch (IOException error) {
            android.util.Log.e("MusicAtelier", "Bundled page decode failed", error);
            TextView message = new TextView(this);
            message.setText("启动未完成，请关闭应用后重试。错误代码：PAGE_DECODE");
            message.setTextSize(18); message.setPadding(32, 64, 32, 32);
            root.addView(message);
        }
        if (Build.VERSION.SDK_INT >= 33) getOnBackInvokedDispatcher().registerOnBackInvokedCallback(
            android.window.OnBackInvokedDispatcher.PRIORITY_DEFAULT, this::handleBack);
    }

    private void handleBack() {
        if (web == null) { finish(); return; }
        web.evaluateJavascript("(function(){var d=document.querySelector('dialog[open]');if(d){var b=d.querySelector('#pdfClose');if(!b||!b.disabled)d.close();return true;}return false;})()", value -> {
            if (!"true".equals(value)) finish();
        });
    }
    @Override public void onBackPressed() { handleBack(); }

    @Override public void onPause() {
        if (web != null) web.evaluateJavascript("if(typeof pause==='function')pause();", null);
        super.onPause();
    }
    @Override public void onDestroy() {
        if (transfer != null) transfer.close();
        writer.shutdown();
        if (web != null) { web.removeJavascriptInterface("NativeAndroid"); web.destroy(); web = null; }
        super.onDestroy();
    }

    public final class AndroidBridge {
        @JavascriptInterface public String beginPdf(String name, String mode, int size) {
            if (exportBusy || isFinishing()) return "";
            try { return transfer.begin(name, mode, size); }
            catch (IOException | IllegalArgumentException | IllegalStateException error) { return ""; }
        }
        @JavascriptInterface public boolean appendPdf(String token, String base64) {
            try { return transfer.append(token, base64); } catch (IOException error) { return false; }
        }
        @JavascriptInterface public boolean finishPdf(String token) {
            try {
                PdfTransfer.Result result = transfer.finish(token);
                exportBusy = true;
                runOnUiThread(() -> openPdfAction(result));
                return true;
            } catch (IOException error) { return false; }
        }
        @JavascriptInterface public void cancelPdf(String token) { transfer.cancel(token); }
    }

    private void openPdfAction(PdfTransfer.Result result) {
        if (isFinishing() || isDestroyed()) { exportBusy = false; return; }
        pendingPdf = result;
        try {
            if ("save".equals(result.mode)) {
                Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT);
                intent.addCategory(Intent.CATEGORY_OPENABLE);
                intent.setType("application/pdf");
                intent.putExtra(Intent.EXTRA_TITLE, result.displayName);
                startActivityForResult(intent, SAVE_PDF);
            } else {
                Uri uri = new Uri.Builder().scheme("content").authority(PdfProvider.AUTHORITY).appendPath(result.file.getName()).build();
                Intent intent = new Intent(Intent.ACTION_SEND);
                intent.setType("application/pdf");
                intent.putExtra(Intent.EXTRA_STREAM, uri);
                intent.putExtra(Intent.EXTRA_SUBJECT, result.displayName);
                intent.setClipData(ClipData.newRawUri(result.displayName, uri));
                intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                startActivityForResult(Intent.createChooser(intent, "分享编曲谱"), SHARE_PDF);
            }
        } catch (RuntimeException error) {
            pendingPdf = null; exportBusy = false;
            notifyPdf("无法打开系统保存或分享界面，请检查系统文件管理组件。");
        }
    }

    @Override protected void onActivityResult(int request, int result, Intent data) {
        super.onActivityResult(request, result, data);
        if (request != SAVE_PDF && request != SHARE_PDF) return;
        PdfTransfer.Result file = pendingPdf;
        pendingPdf = null;
        if (request == SHARE_PDF) { exportBusy = false; notifyPdf("分享窗口已关闭，PDF 仍可保存或再次分享。"); return; }
        if (file == null || result != RESULT_OK || data == null || data.getData() == null) {
            exportBusy = false; notifyPdf("已取消保存，PDF 仍可再次导出。"); return;
        }
        Uri destination = data.getData();
        writer.execute(() -> {
            String message;
            try (InputStream input = new FileInputStream(file.file); OutputStream output = getContentResolver().openOutputStream(destination, "w")) {
                if (output == null) throw new IOException("No destination stream");
                byte[] bytes = new byte[16384]; int length;
                while ((length = input.read(bytes)) != -1) output.write(bytes, 0, length);
                output.flush();
                message = "PDF 已保存到你选择的位置。";
            } catch (IOException | RuntimeException error) { message = "保存未完成，请重新选择位置再试。"; }
            exportBusy = false;
            final String text = message;
            runOnUiThread(() -> notifyPdf(text));
        });
    }

    private void notifyPdf(String message) {
        if (isFinishing() || isDestroyed() || web == null) return;
        web.evaluateJavascript("if(window.onNativePdfResult)window.onNativePdfResult(" + JSONObject.quote(message) + ");", null);
        Toast.makeText(this, message, Toast.LENGTH_SHORT).show();
    }
}

package com.probon.motor2d;

import android.app.Activity;
import android.content.Intent;
import android.graphics.Color;
import android.net.Uri;
import android.os.Bundle;
import android.view.Window;
import android.view.WindowManager;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.util.HashMap;

// App Android de Void2D: un WebView que sirve la misma app web empaquetada en
// assets/www a través de https://appassets.androidplatform.net (sin AndroidX).
public class MainActivity extends Activity {
  private static final String HOST = "appassets.androidplatform.net";
  private static final String START_URL = "https://appassets.androidplatform.net/index.html";
  private static final int FILE_CHOOSER_REQUEST = 4201;
  private WebView webView;
  private ValueCallback<Uri[]> fileChooserCallback;

  @Override
  protected void onCreate(Bundle savedInstanceState) {
    super.onCreate(savedInstanceState);
    requestWindowFeature(Window.FEATURE_NO_TITLE);
    getWindow().setFlags(WindowManager.LayoutParams.FLAG_FULLSCREEN, WindowManager.LayoutParams.FLAG_FULLSCREEN);
    webView = new WebView(this);
    webView.setBackgroundColor(Color.parseColor("#000000"));
    WebSettings settings = webView.getSettings();
    settings.setJavaScriptEnabled(true);
    settings.setDomStorageEnabled(true);
    settings.setDatabaseEnabled(true);
    settings.setAllowFileAccess(false);
    settings.setMediaPlaybackRequiresUserGesture(false);
    settings.setSupportZoom(false);
    settings.setBuiltInZoomControls(false);
    settings.setLoadWithOverviewMode(true);
    settings.setUseWideViewPort(true);
    // Selector de archivos para los <input type="file"> de la app (PNG, JSON,
    // .probon y copias de seguridad): sin esto el WebView no abre el elegido.
    webView.setWebChromeClient(new WebChromeClient() {
      @Override
      public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams params) {
        if (fileChooserCallback != null) fileChooserCallback.onReceiveValue(null);
        fileChooserCallback = callback;
        Intent intent = new Intent(Intent.ACTION_GET_CONTENT);
        intent.addCategory(Intent.CATEGORY_OPENABLE);
        intent.setType("*/*");
        try {
          startActivityForResult(Intent.createChooser(intent, "Elige un archivo"), FILE_CHOOSER_REQUEST);
        } catch (Exception err) {
          fileChooserCallback = null;
          callback.onReceiveValue(null);
          return false;
        }
        return true;
      }
    });
    webView.setWebViewClient(new WebViewClient() {
      @Override
      public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
        Uri uri = request.getUrl();
        if (uri == null || !HOST.equals(uri.getHost())) return null;
        String path = uri.getPath();
        if (path == null || path.isEmpty() || "/".equals(path)) path = "/index.html";
        else if (path.endsWith("/")) path = path + "index.html";
        if (path.contains("..")) return notFound();
        try {
          InputStream stream = getAssets().open("www" + path);
          return new WebResourceResponse(mimeFor(path), charsetFor(path), stream);
        } catch (IOException err) {
          return notFound();
        }
      }

      @Override
      public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
        Uri uri = request.getUrl();
        if (uri != null && HOST.equals(uri.getHost())) return false;
        if (uri != null) {
          try { startActivity(new Intent(Intent.ACTION_VIEW, uri)); } catch (Exception err) { /* sin navegador */ }
        }
        return true;
      }
    });
    setContentView(webView);
    if (savedInstanceState == null || webView.restoreState(savedInstanceState) == null) webView.loadUrl(START_URL);
  }

  private static WebResourceResponse notFound() {
    byte[] body = "404 · Void2D".getBytes(StandardCharsets.UTF_8);
    return new WebResourceResponse("text/plain", "utf-8", 404, "Not Found", new HashMap<String, String>(), new ByteArrayInputStream(body));
  }

  private static String mimeFor(String path) {
    String p = path.toLowerCase();
    if (p.endsWith(".html")) return "text/html";
    if (p.endsWith(".js") || p.endsWith(".mjs")) return "text/javascript";
    if (p.endsWith(".css")) return "text/css";
    if (p.endsWith(".json")) return "application/json";
    if (p.endsWith(".webmanifest")) return "application/manifest+json";
    if (p.endsWith(".svg")) return "image/svg+xml";
    if (p.endsWith(".png")) return "image/png";
    if (p.endsWith(".jpg") || p.endsWith(".jpeg")) return "image/jpeg";
    if (p.endsWith(".webp")) return "image/webp";
    if (p.endsWith(".wasm")) return "application/wasm";
    if (p.endsWith(".txt")) return "text/plain";
    return "application/octet-stream";
  }

  private static String charsetFor(String path) {
    String mime = mimeFor(path);
    if (mime.startsWith("text/") || mime.equals("application/json") || mime.equals("application/manifest+json")) return "utf-8";
    return null;
  }

  @Override
  protected void onActivityResult(int requestCode, int resultCode, Intent data) {
    if (requestCode == FILE_CHOOSER_REQUEST && fileChooserCallback != null) {
      Uri[] result = null;
      if (resultCode == RESULT_OK && data != null && data.getData() != null) {
        result = new Uri[] { data.getData() };
      }
      ValueCallback<Uri[]> callback = fileChooserCallback;
      fileChooserCallback = null;
      callback.onReceiveValue(result);
      return;
    }
    super.onActivityResult(requestCode, resultCode, data);
  }

  @Override
  protected void onSaveInstanceState(Bundle outState) {
    super.onSaveInstanceState(outState);
    if (webView != null) webView.saveState(outState);
  }

  @Override
  protected void onPause() {
    if (webView != null) webView.onPause();
    super.onPause();
  }

  @Override
  protected void onResume() {
    super.onResume();
    if (webView != null) webView.onResume();
  }

  @Override
  public void onBackPressed() {
    if (webView != null && webView.canGoBack()) webView.goBack();
    else super.onBackPressed();
  }

  @Override
  protected void onDestroy() {
    if (webView != null) {
      webView.destroy();
      webView = null;
    }
    super.onDestroy();
  }
}

// Exportación de un juego como proyecto Android independiente: reutiliza el
// paquete web del juego (escenas, runtime y assets), lo mete en assets/www y
// genera un proyecto con Activity WebView, manifiesto configurable, guion de
// compilación de APK de prueba y AAB firmada con keystore externo, y flujo de
// GitHub Actions. No es la app del editor de Probon.
import { createZip } from './zip.js';

export const ANDROID_PROJECT_FORMAT = 'probon-android-project';
export const ANDROID_PROJECT_VERSION = 1;
export const ANDROID_MIN_SDK = 24;
export const ANDROID_TARGET_SDK = 34;
export const BUNDLETOOL_VERSION = '1.18.3';
export const BUNDLETOOL_SHA256 = 'a099cfa1543f55593bc2ed16a70a7c67fe54b1747bb7301f37fdfd6d91028e29';
export const ANDROID_ASSETS_HOST = 'gameassets.probon.local';

export const ANDROID_ORIENTATIONS = Object.freeze([
  Object.freeze({ id: 'landscape', label: 'Horizontal', screenOrientation: 'sensorLandscape' }),
  Object.freeze({ id: 'portrait', label: 'Vertical', screenOrientation: 'sensorPortrait' }),
  Object.freeze({ id: 'auto', label: 'Automática', screenOrientation: 'unspecified' }),
]);

const ORIENTATION_BY_ID = new Map(ANDROID_ORIENTATIONS.map((entry) => [entry.id, entry]));

const JAVA_KEYWORDS = new Set([
  'abstract', 'assert', 'boolean', 'break', 'byte', 'case', 'catch', 'char', 'class', 'const',
  'continue', 'default', 'do', 'double', 'else', 'enum', 'extends', 'final', 'finally', 'float',
  'for', 'goto', 'if', 'implements', 'import', 'instanceof', 'int', 'interface', 'long', 'native',
  'new', 'package', 'private', 'protected', 'public', 'return', 'short', 'static', 'strictfp',
  'super', 'switch', 'synchronized', 'this', 'throw', 'throws', 'transient', 'try', 'void',
  'volatile', 'while', 'true', 'false', 'null',
]);

function cleanText(value, max = 120) {
  return String(value ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, max);
}

function slugify(value) {
  return String(value || 'juego').toLowerCase().normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '').slice(0, 48) || 'juego';
}

function escapeXml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' }[c]));
}

function escapeAndroidString(value) {
  let text = String(value ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim();
  text = text.replace(/\\/g, '\\\\').replace(/'/g, "\\'").replace(/"/g, '\\"');
  if (/^[@?]/.test(text)) text = `\\${text}`;
  return escapeXml(text);
}

export function androidScreenOrientation(orientation) {
  return (ORIENTATION_BY_ID.get(orientation) || ORIENTATION_BY_ID.get('landscape')).screenOrientation;
}

export function defaultAndroidApplicationId(source = '') {
  const base = slugify(cleanText(source, 80) || 'juego').replace(/-/g, '');
  let segment = base.replace(/[^a-z0-9]/g, '').slice(0, 32) || 'juego';
  if (!/^[a-z]/.test(segment) || JAVA_KEYWORDS.has(segment)) segment = `g${segment}`;
  return `com.probon.game.${segment}`;
}

export function defaultAndroidConfig(source = {}) {
  const appName = cleanText(source.appName ?? source.name ?? 'Juego', 60) || 'Juego';
  const slugSeed = cleanText(source.slug, 80) || appName;
  return {
    appName,
    applicationId: defaultAndroidApplicationId(slugSeed),
    orientation: 'landscape',
    versionName: '1.0.0',
    versionCode: 1,
  };
}

export function normalizeAndroidConfig(raw = {}, defaults = {}) {
  const base = { ...defaultAndroidConfig({ name: defaults.appName ?? defaults.name, slug: defaults.slug }), ...defaults };
  const src = raw && typeof raw === 'object' ? raw : {};
  const read = (key, alias) => {
    if (src[key] !== undefined && src[key] !== null) return src[key];
    if (alias && src[alias] !== undefined && src[alias] !== null) return src[alias];
    return base[key];
  };
  const errors = [];

  const rawName = read('appName', 'name');
  const appName = cleanText(rawName, 60);
  if (!appName) errors.push('El nombre de la app no puede estar vacío.');

  const applicationId = cleanText(read('applicationId', 'packageId'), 150);
  if (!applicationId) {
    errors.push('El identificador de aplicación es obligatorio (por ejemplo com.probon.game.mijuego).');
  } else {
    const shapeOk = /^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)+$/.test(applicationId);
    if (!shapeOk || applicationId.length > 150) {
      errors.push('El identificador debe tener al menos dos segmentos separados por puntos, en minúsculas y empezando por letra (por ejemplo com.probon.game.mijuego).');
    } else {
      const keyword = applicationId.split('.').find((segment) => JAVA_KEYWORDS.has(segment));
      if (keyword) errors.push(`El identificador no puede usar la palabra reservada «${keyword}» como segmento.`);
    }
  }

  const rawOrientation = cleanText(read('orientation'), 20).toLowerCase();
  if (!ORIENTATION_BY_ID.has(rawOrientation)) {
    errors.push('La orientación debe ser horizontal, vertical o automática.');
  }

  const versionName = cleanText(read('versionName'), 40);
  if (!/^[0-9]+(\.[0-9]+){0,3}([-+][0-9A-Za-z][0-9A-Za-z._-]*)?$/.test(versionName)) {
    errors.push('La versión debe ser un número como 1.0.0 (hasta cuatro partes y un sufijo opcional).');
  }

  const rawVersionCode = read('versionCode');
  const versionCodeNumber = Number(rawVersionCode);
  const versionCodeOk = Number.isInteger(versionCodeNumber) && versionCodeNumber >= 1 && versionCodeNumber <= 2100000000;
  if (!versionCodeOk) {
    errors.push('El código de versión debe ser un número entero entre 1 y 2100000000.');
  }

  const config = {
    appName: appName || base.appName || 'Juego',
    applicationId: applicationId || base.applicationId || 'com.probon.game.juego',
    orientation: ORIENTATION_BY_ID.has(rawOrientation) ? rawOrientation : (ORIENTATION_BY_ID.has(base.orientation) ? base.orientation : 'landscape'),
    versionName: versionName || base.versionName || '1.0.0',
    versionCode: versionCodeOk ? versionCodeNumber : (base.versionCode || 1),
  };
  return { ok: errors.length === 0, errors, config };
}

function buildAndroidManifest(config) {
  return `<?xml version="1.0" encoding="utf-8"?>
<manifest xmlns:android="http://schemas.android.com/apk/res/android"
    package="${escapeXml(config.applicationId)}"
    android:versionCode="${config.versionCode}"
    android:versionName="${escapeXml(config.versionName)}">
  <uses-sdk android:minSdkVersion="${ANDROID_MIN_SDK}" android:targetSdkVersion="${ANDROID_TARGET_SDK}" />
  <application
      android:label="@string/app_name"
      android:icon="@drawable/ic_game"
      android:allowBackup="false"
      android:hardwareAccelerated="true"
      android:usesCleartextTraffic="false"
      android:theme="@android:style/Theme.Black.NoTitleBar.Fullscreen">
    <activity
        android:name=".MainActivity"
        android:exported="true"
        android:screenOrientation="${androidScreenOrientation(config.orientation)}"
        android:configChanges="orientation|screenSize|keyboardHidden|screenLayout|smallestScreenSize">
      <intent-filter>
        <action android:name="android.intent.action.MAIN" />
        <category android:name="android.intent.category.LAUNCHER" />
      </intent-filter>
    </activity>
  </application>
</manifest>
`;
}

function buildStringsXml(config) {
  return `<?xml version="1.0" encoding="utf-8"?>
<resources>
  <string name="app_name">${escapeAndroidString(config.appName)}</string>
</resources>
`;
}

function buildGameIconXml() {
  return `<?xml version="1.0" encoding="utf-8"?>
<vector xmlns:android="http://schemas.android.com/apk/res/android"
    android:width="108dp"
    android:height="108dp"
    android:viewportWidth="108"
    android:viewportHeight="108">
  <path android:fillColor="#071512" android:pathData="M0,0h108v108H0z" />
  <path android:fillColor="#3fc493" android:pathData="M22,26h64a12,12 0 0 1 12,12v32a12,12 0 0 1 -12,12H22a12,12 0 0 1 -12,-12V38a12,12 0 0 1 12,-12z" />
  <path android:fillColor="#04180f" android:pathData="M28,52h12v-8h8v8h8v8h-8v8h-8v-8H28z" />
  <path android:fillColor="#f2b758" android:pathData="M72,48a5,5 0 1 1 0,10a5,5 0 1 1 0,-10z" />
  <path android:fillColor="#f2b758" android:pathData="M84,58a5,5 0 1 1 0,10a5,5 0 1 1 0,-10z" />
</vector>
`;
}

function buildMainActivityJava(config) {
  const host = ANDROID_ASSETS_HOST;
  return `package ${config.applicationId};

import android.app.Activity;
import android.graphics.Color;
import android.net.Uri;
import android.os.Bundle;
import android.view.Window;
import android.view.WindowManager;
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

// App Android del juego: un WebView sin conexión que sirve assets/www por
// https://${host}/index.html, con almacenamiento local para recuperar la
// partida al cerrar y volver a abrir. No es el editor de Probon.
public class MainActivity extends Activity {
  private static final String HOST = "${host}";
  private static final String START_URL = "https://${host}/index.html";
  private WebView webView;

  @Override
  protected void onCreate(Bundle savedInstanceState) {
    super.onCreate(savedInstanceState);
    requestWindowFeature(Window.FEATURE_NO_TITLE);
    getWindow().setFlags(WindowManager.LayoutParams.FLAG_FULLSCREEN, WindowManager.LayoutParams.FLAG_FULLSCREEN);
    webView = new WebView(this);
    webView.setBackgroundColor(Color.parseColor("#05110e"));
    webView.setVerticalScrollBarEnabled(false);
    webView.setHorizontalScrollBarEnabled(false);
    webView.setOverScrollMode(WebView.OVER_SCROLL_NEVER);
    webView.setFocusable(true);
    webView.setFocusableInTouchMode(true);
    WebSettings settings = webView.getSettings();
    settings.setJavaScriptEnabled(true);
    settings.setDomStorageEnabled(true);
    settings.setDatabaseEnabled(true);
    settings.setAllowFileAccess(false);
    settings.setAllowContentAccess(false);
    settings.setMediaPlaybackRequiresUserGesture(false);
    settings.setSupportZoom(false);
    settings.setBuiltInZoomControls(false);
    settings.setDisplayZoomControls(false);
    settings.setLoadWithOverviewMode(true);
    settings.setUseWideViewPort(true);
    settings.setJavaScriptCanOpenWindowsAutomatically(false);
    settings.setSupportMultipleWindows(false);
    webView.setWebChromeClient(new WebChromeClient());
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
        return uri == null || !HOST.equals(uri.getHost());
      }
    });
    setContentView(webView);
    webView.requestFocus();
    if (savedInstanceState == null || webView.restoreState(savedInstanceState) == null) webView.loadUrl(START_URL);
  }

  private static WebResourceResponse notFound() {
    byte[] body = "404 · Juego".getBytes(StandardCharsets.UTF_8);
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
    if (p.endsWith(".gif")) return "image/gif";
    if (p.endsWith(".wasm")) return "application/wasm";
    if (p.endsWith(".txt") || p.endsWith(".pbs")) return "text/plain";
    if (p.endsWith(".xml")) return "text/xml";
    if (p.endsWith(".ttf")) return "font/ttf";
    if (p.endsWith(".woff")) return "font/woff";
    if (p.endsWith(".woff2")) return "font/woff2";
    if (p.endsWith(".mp3")) return "audio/mpeg";
    if (p.endsWith(".wav")) return "audio/wav";
    if (p.endsWith(".ogg")) return "audio/ogg";
    if (p.endsWith(".m4a")) return "audio/mp4";
    if (p.endsWith(".webm")) return "audio/webm";
    return "application/octet-stream";
  }

  private static String charsetFor(String path) {
    String mime = mimeFor(path);
    if (mime.startsWith("text/") || mime.equals("application/json") || mime.equals("application/manifest+json")) return "utf-8";
    return null;
  }

  private void saveGame() {
    if (webView == null) return;
    webView.evaluateJavascript("(function(){try{return window.__probonSave ? window.__probonSave() : false;}catch(err){return false;}})()", null);
  }

  @Override
  protected void onSaveInstanceState(Bundle outState) {
    saveGame();
    super.onSaveInstanceState(outState);
    if (webView != null) webView.saveState(outState);
  }

  @Override
  protected void onPause() {
    saveGame();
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
`;
}

function buildAndroidBuildScript(config, slug) {
  const lines = [
    '#!/usr/bin/env bash',
    '# Compila el APK de prueba y la AAB de distribución del juego exportado.',
    '# Requiere JDK 17 y Android SDK (platforms/android-34 y build-tools).',
    '# La AAB se firma con un keystore externo: GAME_KEYSTORE_PATH o GAME_KEYSTORE_BASE64,',
    '# GAME_KEYSTORE_PASSWORD, GAME_KEY_ALIAS y GAME_KEY_PASSWORD.',
    'set -euo pipefail',
    '',
    'ROOT="$(cd "$(dirname "$0")" && pwd)"',
    'OUT="$ROOT/build"',
    'DIST="$OUT/dist"',
    'APP_SLUG="' + slug + '"',
    'APP_ID="' + config.applicationId + '"',
    'APP_NAME="' + cleanText(config.appName, 60).replace(/["`$\\]/g, '') + '"',
    'APP_VERSION_NAME="' + config.versionName + '"',
    'APP_VERSION_CODE="' + config.versionCode + '"',
    'BUNDLETOOL_VERSION="' + BUNDLETOOL_VERSION + '"',
    'BUNDLETOOL_URL="https://github.com/google/bundletool/releases/download/${BUNDLETOOL_VERSION}/bundletool-all-${BUNDLETOOL_VERSION}.jar"',
    '',
    'MODE="${1:-all}"',
    'case "$MODE" in',
    '  all|test-apk|release-aab) ;;',
    '  *) echo "Uso: bash android/build-game.sh [test-apk|release-aab|all]" >&2; exit 2 ;;',
    'esac',
    '',
    'SDK="${ANDROID_HOME:-${ANDROID_SDK_ROOT:-$HOME/Android/Sdk}}"',
    'ANDROID_JAR="$SDK/platforms/android-34/android.jar"',
    'BUILD_TOOLS="$SDK/build-tools/34.0.0"',
    'if [ ! -x "$BUILD_TOOLS/aapt2" ]; then',
    '  BUILD_TOOLS="$(ls -d "$SDK"/build-tools/* 2>/dev/null | sort -V | tail -n 1 || true)"',
    'fi',
    'if [ ! -f "$ANDROID_JAR" ]; then echo "Falta android.jar en $ANDROID_JAR" >&2; exit 1; fi',
    'if [ -z "$BUILD_TOOLS" ] || [ ! -x "$BUILD_TOOLS/aapt2" ]; then echo "Falta build-tools de Android" >&2; exit 1; fi',
    'if ! command -v javac >/dev/null 2>&1; then echo "Falta javac (JDK 17)" >&2; exit 1; fi',
    'if ! command -v keytool >/dev/null 2>&1; then echo "Falta keytool (JDK 17)" >&2; exit 1; fi',
    '',
    'rm -rf "$OUT/gen" "$OUT/classes" "$OUT/dex" "$OUT/aab-module"',
    'rm -f "$OUT/res.zip" "$OUT/base.apk" "$OUT/aligned.apk" "$OUT/base-proto.apk" "$OUT/base.zip" "$OUT/sources.txt" "$OUT/release.keystore"',
    'mkdir -p "$OUT/gen" "$OUT/classes" "$OUT/dex" "$DIST"',
    '"$BUILD_TOOLS/aapt2" compile --dir "$ROOT/res" -o "$OUT/res.zip"',
    '',
    'compile_java_and_dex() {',
    '  find "$ROOT/java" "$OUT/gen" -name "*.java" > "$OUT/sources.txt"',
    '  javac -encoding UTF-8 -source 8 -target 8 -classpath "$ANDROID_JAR" -d "$OUT/classes" @"$OUT/sources.txt"',
    '  local d8_files',
    '  d8_files="$(find "$OUT/classes" -name "*.class" | tr "\\n" " ")"',
    '  # shellcheck disable=SC2086',
    '  "$BUILD_TOOLS/d8" --release --lib "$ANDROID_JAR" --min-api 24 --output "$OUT/dex" $d8_files',
    '}',
    '',
    'build_test_apk() {',
    '  "$BUILD_TOOLS/aapt2" link -o "$OUT/base.apk" -I "$ANDROID_JAR" --manifest "$ROOT/AndroidManifest.xml" --java "$OUT/gen" --min-sdk-version 24 --target-sdk-version 34 -A "$ROOT/assets" "$OUT/res.zip"',
    '  compile_java_and_dex',
    '  (cd "$OUT/dex" && zip -q -j "$OUT/base.apk" classes.dex)',
    '  "$BUILD_TOOLS/zipalign" -f -p 4 "$OUT/base.apk" "$OUT/aligned.apk"',
    '  rm -f "$OUT/test.keystore"',
    '  keytool -genkeypair -keystore "$OUT/test.keystore" -storepass android -alias testkey -keypass android -dname "CN=Probon Game Test,O=Probon,C=US" -keyalg RSA -keysize 2048 -validity 10000 >/dev/null 2>&1',
    '  "$BUILD_TOOLS/apksigner" sign --ks "$OUT/test.keystore" --ks-pass "pass:android" --ks-key-alias testkey --key-pass "pass:android" --out "$DIST/${APP_SLUG}-test.apk" "$OUT/aligned.apk"',
    '  "$BUILD_TOOLS/apksigner" verify --verbose "$DIST/${APP_SLUG}-test.apk" > "$OUT/verify-test.txt"',
    '  echo "APK de prueba: android/build/dist/${APP_SLUG}-test.apk"',
    '}',
    '',
    'build_release_aab() {',
    '  local ks=""',
    '  if [ -n "${GAME_KEYSTORE_PATH:-}" ]; then',
    '    ks="$GAME_KEYSTORE_PATH"',
    '  elif [ -n "${GAME_KEYSTORE_BASE64:-}" ]; then',
    '    printf "%s" "$GAME_KEYSTORE_BASE64" | base64 -d > "$OUT/release.keystore"',
    '    ks="$OUT/release.keystore"',
    '  fi',
    '  if [ -z "$ks" ] || [ ! -f "$ks" ]; then echo "Falta la firma externa: define GAME_KEYSTORE_PATH o GAME_KEYSTORE_BASE64." >&2; exit 1; fi',
    '  if [ -z "${GAME_KEYSTORE_PASSWORD:-}" ] || [ -z "${GAME_KEY_ALIAS:-}" ]; then echo "Faltan GAME_KEYSTORE_PASSWORD o GAME_KEY_ALIAS para firmar la AAB." >&2; exit 1; fi',
    '  local ks_pass="$GAME_KEYSTORE_PASSWORD"',
    '  local key_pass="${GAME_KEY_PASSWORD:-$ks_pass}"',
    '  local bt="$ROOT/.tools/bundletool-all-${BUNDLETOOL_VERSION}.jar"',
    '  if [ ! -f "$bt" ]; then',
    '    mkdir -p "$ROOT/.tools"',
    '    echo "Descargando bundletool ${BUNDLETOOL_VERSION}…"',
    '    if command -v curl >/dev/null 2>&1; then',
    '      curl -fsSL -o "$bt" "$BUNDLETOOL_URL"',
    '    elif command -v wget >/dev/null 2>&1; then',
    '      wget -q -O "$bt" "$BUNDLETOOL_URL"',
    '    else',
    '      echo "Falta curl o wget para descargar bundletool (o deja el jar en android/.tools)." >&2; exit 1',
    '    fi',
    '  fi',
    '  if command -v sha256sum >/dev/null 2>&1; then',
    '    echo "' + BUNDLETOOL_SHA256 + '  $bt" | sha256sum -c - >/dev/null || { echo "El bundletool descargado no coincide con la huella esperada." >&2; exit 1; }',
    '  fi',
    '  "$BUILD_TOOLS/aapt2" link --proto-format -o "$OUT/base-proto.apk" -I "$ANDROID_JAR" --manifest "$ROOT/AndroidManifest.xml" --java "$OUT/gen" --min-sdk-version 24 --target-sdk-version 34 -A "$ROOT/assets" "$OUT/res.zip"',
    '  compile_java_and_dex',
    '  rm -rf "$OUT/aab-module"',
    '  mkdir -p "$OUT/aab-module"',
    '  (cd "$OUT/aab-module" && unzip -q "$OUT/base-proto.apk")',
    '  mkdir -p "$OUT/aab-module/manifest" "$OUT/aab-module/dex"',
    '  mv "$OUT/aab-module/AndroidManifest.xml" "$OUT/aab-module/manifest/AndroidManifest.xml"',
    '  cp "$OUT/dex/classes.dex" "$OUT/aab-module/dex/classes.dex"',
    '  rm -rf "$OUT/aab-module/assets"',
    '  mkdir -p "$OUT/aab-module/assets"',
    '  cp -R "$ROOT/assets/." "$OUT/aab-module/assets/"',
    '  local module_items="manifest resources.pb dex assets"',
    '  if [ -d "$OUT/aab-module/res" ]; then module_items="$module_items res"; fi',
    '  rm -f "$OUT/base.zip"',
    '  # shellcheck disable=SC2086',
    '  (cd "$OUT/aab-module" && zip -q -r "$OUT/base.zip" $module_items)',
    '  local aab="$DIST/${APP_SLUG}-release.aab"',
    '  java -jar "$bt" build-bundle --modules="$OUT/base.zip" --output="$aab"',
    '  jarsigner -sigalg SHA256withRSA -digestalg SHA-256 -keystore "$ks" -storepass "$ks_pass" -keypass "$key_pass" "$aab" "$GAME_KEY_ALIAS"',
    '  jarsigner -verify -verbose -certs "$aab" > "$OUT/verify-aab.txt"',
    '  echo "AAB de distribución firmada: android/build/dist/${APP_SLUG}-release.aab"',
    '}',
    '',
    'case "$MODE" in',
    '  test-apk) build_test_apk ;;',
    '  release-aab) build_release_aab ;;',
    '  all) build_test_apk; build_release_aab ;;',
    'esac',
    '',
    'echo "Juego ${APP_NAME}: ${APP_ID} · versión ${APP_VERSION_NAME} (${APP_VERSION_CODE})"',
  ];
  return `${lines.join('\n')}\n`;
}

function buildAndroidWorkflow() {
  const lines = [
    'name: Juego Android (APK de prueba y AAB)',
    '',
    'on:',
    '  push:',
    '    paths:',
    '      - "android/**"',
    '      - ".github/workflows/android-game.yml"',
    '  workflow_dispatch:',
    '',
    'jobs:',
    '  build:',
    '    runs-on: ubuntu-latest',
    '    env:',
    '      GAME_KEYSTORE_BASE64: ${{ secrets.GAME_KEYSTORE_BASE64 }}',
    '      GAME_KEYSTORE_PASSWORD: ${{ secrets.GAME_KEYSTORE_PASSWORD }}',
    '      GAME_KEY_ALIAS: ${{ secrets.GAME_KEY_ALIAS }}',
    '      GAME_KEY_PASSWORD: ${{ secrets.GAME_KEY_PASSWORD }}',
    '    steps:',
    '      - name: Descargar repositorio',
    '        uses: actions/checkout@v4',
    '      - name: Configurar Java 17',
    '        uses: actions/setup-java@v5',
    '        with:',
    '          distribution: temurin',
    '          java-version: "17"',
    '      - name: Preparar Android SDK',
    '        run: |',
    '          set -euo pipefail',
    '          if [ -z "${ANDROID_HOME:-}" ]; then',
    '            if [ -d /usr/local/lib/android/sdk ]; then export ANDROID_HOME=/usr/local/lib/android/sdk; else export ANDROID_HOME="$HOME/Android/Sdk"; fi',
    '          fi',
    '          echo "ANDROID_HOME=$ANDROID_HOME" >> "$GITHUB_ENV"',
    '          echo "ANDROID_SDK_ROOT=$ANDROID_HOME" >> "$GITHUB_ENV"',
    '          SDKMGR="$(command -v sdkmanager || true)"',
    '          if [ -z "$SDKMGR" ]; then',
    '            SDKMGR="$(find "$ANDROID_HOME" -path "*/cmdline-tools/*/bin/sdkmanager" 2>/dev/null | sort -V | tail -n 1 || true)"',
    '          fi',
    '          if [ -z "$SDKMGR" ]; then echo "No se encontró sdkmanager en $ANDROID_HOME" >&2; exit 1; fi',
    '          yes | "$SDKMGR" --licenses >/dev/null 2>&1 || true',
    '          "$SDKMGR" "platforms;android-34" "build-tools;34.0.0" >/dev/null',
    '      - name: Compilar APK de prueba',
    '        run: bash android/build-game.sh test-apk',
    '      - name: Compilar AAB de distribución con firma externa',
    "        if: ${{ env.GAME_KEYSTORE_BASE64 != '' }}",
    '        run: bash android/build-game.sh release-aab',
    '      - name: Guardar APK de prueba',
    '        uses: actions/upload-artifact@v4',
    '        with:',
    '          name: game-test-apk',
    '          path: android/build/dist/*-test.apk',
    '      - name: Guardar AAB firmada',
    "        if: ${{ env.GAME_KEYSTORE_BASE64 != '' }}",
    '        uses: actions/upload-artifact@v4',
    '        with:',
    '          name: game-release-aab',
    '          path: android/build/dist/*-release.aab',
  ];
  return `${lines.join('\n')}\n`;
}

function buildAndroidReadme(config, meta) {
  const lines = [
    `${config.appName} · juego Android de Probon`,
    '',
    'Proyecto Android autónomo del juego, no la app del editor de Probon.',
    `Identificador: ${config.applicationId} (el editor usa com.probon.motor2d, así que se pueden instalar los dos a la vez).`,
    `Versión: ${config.versionName} (código ${config.versionCode}) · orientación: ${(ORIENTATION_BY_ID.get(config.orientation) || {}).label || config.orientation}.`,
    `Modo del juego: ${meta.mode === 'colony' ? 'colonia' : '2D con escenas'}.`,
    '',
    'Contenido:',
    '  android/AndroidManifest.xml    manifiesto con nombre, identificador, orientación y versión',
    '  android/java/.../MainActivity.java  WebView sin conexión que sirve assets/www',
    '  android/assets/www/            juego completo: index.html, game.js, game.json, runtime/ y assets/',
    '  android/res/                   nombre e icono del juego',
    '  android/build-game.sh          compilación reproducible de APK de prueba y AAB firmada',
    '  .github/workflows/android-game.yml  flujo de Actions que compila y guarda los artefactos',
    '  Descomprime el paquete en la raíz de un repositorio para usar el flujo de Actions sin cambios.',
    '',
    'APK de prueba:',
    '  Requisitos: JDK 17 y Android SDK con platforms/android-34 y build-tools.',
    '  bash android/build-game.sh test-apk',
    '  Instalar en un dispositivo: adb install -r android/build/dist/' + meta.slug + '-test.apk',
    '  Abrir directamente el juego: adb shell am start -n ' + config.applicationId + '/.MainActivity',
    '  Comprobar sin conexión (modo avión), responder al tacto y, tras cerrar y reabrir, la partida recuperada.',
    '  La APK de prueba va firmada con un keystore de prueba generado al compilar.',
    '',
    'AAB de distribución con firma externa:',
    '  El proyecto no guarda ninguna clave. Define un keystore externo antes de compilar:',
    '    GAME_KEYSTORE_PATH=/ruta/upload-keystore.jks (o GAME_KEYSTORE_BASE64 en base64)',
    '    GAME_KEYSTORE_PASSWORD, GAME_KEY_ALIAS, GAME_KEY_PASSWORD',
    '  bash android/build-game.sh release-aab',
    '  Genera android/build/dist/' + meta.slug + '-release.aab, la firma con jarsigner y la verifica.',
    '  Si usas GitHub Actions, configura los secretos GAME_KEYSTORE_BASE64, GAME_KEYSTORE_PASSWORD,',
    '  GAME_KEY_ALIAS y GAME_KEY_PASSWORD; el flujo guarda la APK de prueba y la AAB firmada.',
    '  La AAB usa bundletool ' + BUNDLETOOL_VERSION + ' descargado en android/.tools (sin claves dentro del proyecto).',
    '',
    'Juego sin conexión:',
    '  Los recursos viven en android/assets/www y el manifiesto no pide permiso INTERNET.',
    '  La Activity intercepta https://' + ANDROID_ASSETS_HOST + '/ y sirve los archivos locales.',
    '  El WebView tiene zoom desactivado y ocupa toda la pantalla para responder al tacto;',
    '  el juego usa los controles táctiles y de ratón/teclado ya exportados.',
    '',
    'Recuperar la partida al cerrar:',
    '  MainActivity llama a window.__probonSave() al pausar y guardar el estado; el juego activa',
    '  persist en game.json y guarda escena, posición, progreso e inventario en localStorage del',
    '  WebView (almacenamiento local de la app). Al volver a abrir, se restaura la partida.',
    '  Desinstalar la app borra su almacenamiento local.',
    '',
    'Compilación completa: bash android/build-game.sh all (requiere firma externa para la AAB).',
  ];
  return `${lines.join('\n')}\n`;
}

function buildGitignore() {
  return [
    'android/build/',
    'android/.tools/',
    '*.keystore',
    '*.jks',
    'keystore.properties',
    '',
  ].join('\n');
}

export function buildGameAndroidProject(webGame, rawConfig = {}, options = {}) {
  const webName = cleanText(webGame?.name, 60) || 'Juego';
  const webSlug = cleanText(webGame?.slug, 60) || slugify(webName);
  const baseConfig = defaultAndroidConfig({ name: webName, slug: webSlug });
  const mergedRaw = { ...baseConfig, ...(rawConfig && typeof rawConfig === 'object' ? rawConfig : {}) };
  if (rawConfig && typeof rawConfig === 'object' && rawConfig.name !== undefined && rawConfig.appName === undefined) {
    mergedRaw.appName = rawConfig.name;
  }
  const normalized = normalizeAndroidConfig(mergedRaw, baseConfig);
  const errors = [...normalized.errors];
  const warnings = Array.isArray(webGame?.warnings) ? webGame.warnings.slice() : [];
  if (!webGame || !Array.isArray(webGame.files) || !webGame.files.length) {
    errors.push('No hay archivos del juego web para empaquetar en Android.');
  }
  if (webGame && webGame.ok === false) {
    errors.push('El juego tiene referencias faltantes; corrígelas antes de exportar el proyecto Android.');
  }
  const config = normalized.config;
  const projectSlug = slugify(config.appName);
  const filename = `${projectSlug}-android.zip`;
  if (errors.length) {
    return {
      ok: false, format: ANDROID_PROJECT_FORMAT, version: ANDROID_PROJECT_VERSION,
      config, filename, files: [], zip: null, size: 0, errors, warnings, summary: null,
    };
  }

  const gameFiles = [];
  for (const file of webGame.files) {
    const rawPath = cleanText(file?.path, 240).replace(/\\/g, '/').replace(/^\.\//, '').replace(/^\/+/, '');
    if (!rawPath || rawPath.includes('..')) {
      errors.push(`Ruta de archivo del juego inválida: ${file?.path || '?'}.`);
      continue;
    }
    const entry = { path: rawPath, data: file.data, mime: file.mime || 'application/octet-stream' };
    if (rawPath === 'game.json') {
      let json = null;
      try { json = JSON.parse(typeof entry.data === 'string' ? entry.data : ''); } catch (err) { json = null; }
      if (!json || typeof json !== 'object') errors.push('game.json del juego no es un JSON válido.');
      else {
        json.persist = true;
        entry.data = JSON.stringify(json);
      }
    }
    gameFiles.push(entry);
  }
  for (const required of ['index.html', 'game.js', 'game.json']) {
    if (!gameFiles.some((file) => file.path === required)) errors.push(`Falta ${required} en el paquete del juego.`);
  }
  if (!gameFiles.some((file) => file.path.startsWith('runtime/'))) {
    errors.push('Falta el runtime del motor en el paquete del juego.');
  }
  if (errors.length) {
    return {
      ok: false, format: ANDROID_PROJECT_FORMAT, version: ANDROID_PROJECT_VERSION,
      config, filename, files: [], zip: null, size: 0, errors, warnings, summary: null,
    };
  }

  const javaPath = `android/java/${config.applicationId.replace(/\./g, '/')}/MainActivity.java`;
  const files = [];
  const add = (path, data, mime) => files.push({ path, data, mime });
  add('README.md', buildAndroidReadme(config, { mode: webGame.mode, slug: projectSlug }), 'text/markdown');
  add('.gitignore', buildGitignore(), 'text/plain');
  add('android/AndroidManifest.xml', buildAndroidManifest(config), 'application/xml');
  add(javaPath, buildMainActivityJava(config), 'text/x-java-source');
  add('android/res/values/strings.xml', buildStringsXml(config), 'application/xml');
  add('android/res/drawable/ic_game.xml', buildGameIconXml(), 'application/xml');
  add('android/build-game.sh', buildAndroidBuildScript(config, projectSlug), 'text/x-shellscript');
  add('.github/workflows/android-game.yml', buildAndroidWorkflow(config), 'application/yaml');
  for (const file of gameFiles) {
    add(`android/assets/www/${file.path}`, file.data, file.mime || 'application/octet-stream');
  }
  const zip = createZip(files, { date: options.date });
  const runtimeFiles = gameFiles.filter((file) => file.path.startsWith('runtime/')).length;
  const assetFiles = gameFiles.filter((file) => file.path.startsWith('assets/')).length;
  const orientationEntry = ORIENTATION_BY_ID.get(config.orientation) || ORIENTATION_BY_ID.get('landscape');
  const summary = {
    appName: config.appName,
    applicationId: config.applicationId,
    orientation: config.orientation,
    orientationLabel: orientationEntry.label,
    screenOrientation: orientationEntry.screenOrientation,
    versionName: config.versionName,
    versionCode: config.versionCode,
    gameMode: webGame.mode || 'blank',
    gameFiles: gameFiles.length,
    runtimeFiles,
    assetFiles,
    totalFiles: files.length,
    testApk: `android/build/dist/${projectSlug}-test.apk`,
    releaseAab: `android/build/dist/${projectSlug}-release.aab`,
    buildScript: 'android/build-game.sh',
    workflow: '.github/workflows/android-game.yml',
    offline: true,
    touch: true,
    persistence: true,
  };
  return {
    ok: true,
    format: ANDROID_PROJECT_FORMAT,
    version: ANDROID_PROJECT_VERSION,
    config,
    filename,
    files,
    zip,
    size: zip.length,
    errors: [],
    warnings,
    summary,
  };
}

export function downloadAndroidProject(result) {
  if (!result || !result.zip) return false;
  try {
    const blob = new Blob([result.zip], { type: 'application/zip' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = result.filename || 'juego-android.zip';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
    return true;
  } catch (err) {
    return false;
  }
}

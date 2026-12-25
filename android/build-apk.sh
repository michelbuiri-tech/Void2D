#!/usr/bin/env bash
# Compila la APK de Probon con las herramientas del SDK de Android (aapt2, javac,
# d8, zipalign y apksigner), sin Gradle. Empaqueta la app web en assets/www y la
# firma con el keystore de publicación si están los secretos ANDROID_KEYSTORE_*
# o, si faltan, con un certificado de depuración estable (ANDROID_KEYSTORE_FILE,
# reutilizado entre compilaciones para actualizar encima) o uno nuevo.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
OUT="$ROOT/android/build"
SDK="${ANDROID_HOME:-${ANDROID_SDK_ROOT:-$HOME/Android/Sdk}}"
ANDROID_JAR="$SDK/platforms/android-34/android.jar"
BUILD_TOOLS="$SDK/build-tools/34.0.0"
if [ ! -x "$BUILD_TOOLS/aapt2" ]; then
  BUILD_TOOLS="$(ls -d "$SDK"/build-tools/* 2>/dev/null | sort -V | tail -n 1 || true)"
fi
VERSION="$(node -p "require('$ROOT/package.json').version")"
VERSION_CODE="${VERSION_CODE:-1}"

if [ ! -f "$ANDROID_JAR" ]; then echo "Falta android.jar en $ANDROID_JAR" >&2; exit 1; fi
if [ -z "$BUILD_TOOLS" ] || [ ! -x "$BUILD_TOOLS/aapt2" ]; then echo "Falta build-tools de Android" >&2; exit 1; fi

rm -rf "$OUT"
mkdir -p "$OUT/assets/www" "$OUT/gen" "$OUT/classes" "$OUT/dex" "$OUT/dist"

# Archivos web que van dentro de la APK (la app funciona sin servidor).
cp "$ROOT/index.html" "$ROOT/styles.css" "$ROOT/theme-godot.css" "$ROOT/theme-probon.css" "$ROOT/theme-void.css" \
   "$ROOT/icon.svg" "$ROOT/manifest.webmanifest" "$ROOT/sw.js" "$OUT/assets/www/"
cp -R "$ROOT/src" "$OUT/assets/www/src"

# Manifiesto con la versión de package.json y el código incremental de Actions.
cp "$ROOT/android/AndroidManifest.xml" "$OUT/AndroidManifest.xml"
sed -i -E "s/android:versionCode=\"[0-9]+\"/android:versionCode=\"${VERSION_CODE}\"/; s/android:versionName=\"[^\"]*\"/android:versionName=\"${VERSION}\"/" "$OUT/AndroidManifest.xml"

"$BUILD_TOOLS/aapt2" compile --dir "$ROOT/android/res" -o "$OUT/res.zip"
"$BUILD_TOOLS/aapt2" link -o "$OUT/base.apk" -I "$ANDROID_JAR" \
  --manifest "$OUT/AndroidManifest.xml" --java "$OUT/gen" \
  --min-sdk-version 24 --target-sdk-version 34 \
  -A "$OUT/assets" "$OUT/res.zip"

find "$ROOT/android/java" "$OUT/gen" -name '*.java' > "$OUT/sources.txt"
javac -encoding UTF-8 -source 8 -target 8 -classpath "$ANDROID_JAR" -d "$OUT/classes" @"$OUT/sources.txt"

D8_FILES="$(find "$OUT/classes" -name '*.class' | tr '\n' ' ')"
# shellcheck disable=SC2086
"$BUILD_TOOLS/d8" --release --lib "$ANDROID_JAR" --min-api 24 --output "$OUT/dex" $D8_FILES
(cd "$OUT/dex" && zip -q -j "$OUT/base.apk" classes.dex)
"$BUILD_TOOLS/zipalign" -f -p 4 "$OUT/base.apk" "$OUT/aligned.apk"

if [ -n "${ANDROID_KEYSTORE_BASE64:-}" ]; then
  printf '%s' "$ANDROID_KEYSTORE_BASE64" | base64 -d > "$OUT/release.keystore"
  KS="$OUT/release.keystore"
  KS_PASS="${ANDROID_KEYSTORE_PASSWORD:-}"
  KEY_ALIAS="${ANDROID_KEY_ALIAS:-}"
  KEY_PASS="${ANDROID_KEY_PASSWORD:-$KS_PASS}"
  if [ -z "$KS_PASS" ] || [ -z "$KEY_ALIAS" ]; then
    echo "Faltan ANDROID_KEYSTORE_PASSWORD o ANDROID_KEY_ALIAS para firmar la APK." >&2
    exit 1
  fi
  CERT_KIND="release"
elif [ -n "${ANDROID_KEYSTORE_FILE:-}" ] && [ -f "${ANDROID_KEYSTORE_FILE}" ]; then
  # Keystore de depuración estable: el mismo entre compilaciones para que la
  # APK se actualice encima sin desinstalar mientras no haya secretos de publicación.
  KS="$ANDROID_KEYSTORE_FILE"
  KS_PASS="${ANDROID_KEYSTORE_PASSWORD:-android}"
  KEY_ALIAS="${ANDROID_KEY_ALIAS:-androiddebugkey}"
  KEY_PASS="${ANDROID_KEY_PASSWORD:-$KS_PASS}"
  CERT_KIND="debug"
else
  keytool -genkeypair -keystore "$OUT/debug.keystore" -storepass android -alias androiddebugkey \
    -keypass android -dname "CN=Android Debug,O=Android,C=US" -keyalg RSA -keysize 2048 -validity 10000 \
    >/dev/null 2>&1
  KS="$OUT/debug.keystore"
  KS_PASS="android"
  KEY_ALIAS="androiddebugkey"
  KEY_PASS="android"
  CERT_KIND="debug"
fi

"$BUILD_TOOLS/apksigner" sign --ks "$KS" --ks-pass "pass:$KS_PASS" --ks-key-alias "$KEY_ALIAS" \
  --key-pass "pass:$KEY_PASS" --out "$OUT/dist/probon-android.apk" "$OUT/aligned.apk"
"$BUILD_TOOLS/apksigner" verify --verbose "$OUT/dist/probon-android.apk" > "$OUT/verify.txt"
"$BUILD_TOOLS/apksigner" verify --print-certs "$OUT/dist/probon-android.apk" > "$OUT/cert.txt"
CERT_SHA="$(grep -m1 'SHA-256 digest' "$OUT/cert.txt" | sed 's/.*: //' || true)"
CERT_SUBJECT="$(grep -m1 'certificate DN' "$OUT/cert.txt" | sed 's/.*: //' || true)"
CERT_KIND="$CERT_KIND" CERT_SHA="$CERT_SHA" CERT_SUBJECT="$CERT_SUBJECT" VERSION="$VERSION" VERSION_CODE="$VERSION_CODE" \
  node -e "const fs=require('fs'); const info={version:process.env.VERSION,versionCode:Number(process.env.VERSION_CODE)||1,certificate:process.env.CERT_KIND,certificateSubject:process.env.CERT_SUBJECT||'',certificateSha256:process.env.CERT_SHA||'',apk:'probon-android.apk',builtAt:new Date().toISOString()}; fs.writeFileSync(process.argv[1], JSON.stringify(info,null,2)+'\n');" "$OUT/dist/probon-android.json"

echo "APK lista: android/build/dist/probon-android.apk (certificado $CERT_KIND, versión $VERSION, código $VERSION_CODE)"

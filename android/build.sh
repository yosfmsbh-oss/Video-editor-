#!/usr/bin/env bash
# Build a signed standalone APK without Gradle; requires JDK 17+ and Android SDK 35.
set -euo pipefail
cd "$(dirname "$0")/.."
ROOT="$PWD"
SDK="${ANDROID_SDK_ROOT:-${ANDROID_HOME:-}}"
if [[ -z "$SDK" ]]; then echo 'Set ANDROID_SDK_ROOT to your Android SDK.' >&2; exit 1; fi
PLATFORM="$SDK/platforms/android-35/android.jar"
TOOLS="$SDK/build-tools/35.0.0"
if [[ ! -x "$TOOLS/aapt2" && -x "$SDK/build-tools/android-15/aapt2" ]]; then TOOLS="$SDK/build-tools/android-15"; fi
[[ -f "$PLATFORM" && -x "$TOOLS/aapt2" && -x "$TOOLS/d8" && -x "$TOOLS/apksigner" ]] || { echo 'Install platforms;android-35 and build-tools;35.0.0.' >&2; exit 1; }
OUT="$ROOT/android/build"
mkdir -p "$OUT"
rm -rf "$OUT/classes" "$OUT/dex" "$OUT/assets" "$OUT/generated"
mkdir -p "$OUT/classes" "$OUT/dex" "$OUT/assets/web" "$OUT/generated" "$ROOT/android/.signing"
npm run build
cp -a dist/. "$OUT/assets/web/"
"$TOOLS/aapt2" compile --dir android/src/main/res -o "$OUT/resources.zip"
"$TOOLS/aapt2" link -o "$OUT/unsigned.apk" -I "$PLATFORM" --manifest android/src/main/AndroidManifest.xml --java "$OUT/generated" -A "$OUT/assets" "$OUT/resources.zip"
if command -v javac >/dev/null; then
 find android/src/main/java "$OUT/generated" -name '*.java' -print0 | xargs -0 javac -encoding UTF-8 -source 8 -target 8 -bootclasspath "$PLATFORM:$TOOLS/core-lambda-stubs.jar" -d "$OUT/classes"
else
 : "${ECJ_JAR:?Install a JDK or set ECJ_JAR to the Eclipse Java compiler jar}"
 find android/src/main/java "$OUT/generated" -name '*.java' -print0 | xargs -0 java -jar "$ECJ_JAR" -encoding UTF-8 -source 8 -target 8 -bootclasspath "$PLATFORM:$TOOLS/core-lambda-stubs.jar" -d "$OUT/classes" -proc:none
fi
find "$OUT/classes" -name '*.class' -print0 | xargs -0 "$TOOLS/d8" --lib "$PLATFORM" --min-api 29 --output "$OUT/dex"
(cd "$OUT/dex" && zip -q "$OUT/unsigned.apk" classes*.dex)
"$TOOLS/zipalign" -f -p 4 "$OUT/unsigned.apk" "$OUT/aligned.apk"
KEYSTORE="${FRAMEFORGE_ANDROID_KEYSTORE:-$ROOT/android/.signing/development.jks}"
if [[ ! -f "$KEYSTORE" ]]; then
 [[ -z "${FRAMEFORGE_ANDROID_KEYSTORE:-}" ]] || { echo 'Custom keystore not found.' >&2; exit 1; }
 keytool -genkeypair -storetype PKCS12 -keystore "$KEYSTORE" -storepass android -keypass android -alias frameforge -keyalg RSA -keysize 3072 -validity 10000 -dname 'CN=Frameforge Development,O=Frameforge' >/dev/null
fi
if [[ -z "${FRAMEFORGE_ANDROID_KEYSTORE:-}" ]]; then export FRAMEFORGE_ANDROID_STOREPASS=android FRAMEFORGE_ANDROID_KEYPASS=android; fi
: "${FRAMEFORGE_ANDROID_STOREPASS:?Set the keystore password}" "${FRAMEFORGE_ANDROID_KEYPASS:?Set the key password}"
APK="$OUT/Frameforge-Studio-Android.apk"
"$TOOLS/apksigner" sign --ks "$KEYSTORE" --ks-key-alias "${FRAMEFORGE_ANDROID_ALIAS:-frameforge}" --ks-pass env:FRAMEFORGE_ANDROID_STOREPASS --key-pass env:FRAMEFORGE_ANDROID_KEYPASS --out "$APK" "$OUT/aligned.apk"
"$TOOLS/apksigner" verify --verbose --print-certs "$APK"
"$TOOLS/aapt2" dump badging "$APK" > "$OUT/badging.txt"
head -15 "$OUT/badging.txt"
ls -lh "$APK"

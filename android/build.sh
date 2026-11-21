#!/bin/sh
# Builds the Quire Android app without Gradle or Android Studio.
# Needs (Ubuntu): apt install aapt apksigner dalvik-exchange android-sdk-platform-23 zipalign, plus a JDK.
# Signing key: KEYSTORE (default ./quire.keystore, never committed). Keep it: updates must use the same key.
set -e
cd "$(dirname "$0")"
JAR=/usr/lib/android-sdk/platforms/android-23/android.jar
VER=$(sed -n 's/.*VERSION = "\(.*\)".*/\1/p' src/app/quire/writer/BuildInfo.java)
KS=${KEYSTORE:-quire.keystore}
rm -rf build && mkdir -p build/gen build/classes build/dex
aapt package -f -m -J build/gen -M AndroidManifest.xml -S res -I "$JAR" --version-name "$VER" --version-code "$(echo "$VER" | awk -F. '{print $1*10000+$2*100+$3}')" -F build/unsigned.apk
javac -nowarn -source 8 -target 8 -bootclasspath "$JAR" -d build/classes $(find src build/gen -name '*.java') 2>&1 | grep -v 'warning: \[options\]' || true
[ -f build/classes/app/quire/writer/MainActivity.class ] || { echo "javac failed"; exit 1; }
dalvik-exchange --dex --min-sdk-version=26 --output=build/dex/classes.dex build/classes
(cd build/dex && aapt add ../unsigned.apk classes.dex >/dev/null)
zipalign -f 4 build/unsigned.apk build/aligned.apk
[ -f "$KS" ] || keytool -genkeypair -keystore "$KS" -alias quire -keyalg RSA -keysize 2048 -validity 10000 -storepass "${KS_PASS:-quirewriter}" -keypass "${KS_PASS:-quirewriter}" -dname "CN=Quire"
apksigner sign --ks "$KS" --ks-pass "pass:${KS_PASS:-quirewriter}" --out "build/Quire-$VER.apk" build/aligned.apk
apksigner verify "build/Quire-$VER.apk" && ls -l "build/Quire-$VER.apk"

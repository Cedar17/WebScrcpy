#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
sdk="$ANDROID_HOME/platforms/android-35/android.jar"
export PATH="$ANDROID_HOME/build-tools/35.0.0:$PATH"
ndk="${ANDROID_NDK_HOME:-${ANDROID_NDK_ROOT:-}}"
: "${ndk:?Set ANDROID_NDK_HOME}"
version=$(sed -n 's/.*android:versionName="\([^"]*\)".*/\1/p' AndroidManifest.xml)
[[ "$version" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]]
apk=WebScrcpy-$version-arm64.apk
mkdir -p out
cd out
rm -rf classes assets lib tests generated
rm -f classes*.dex
mkdir -p classes assets lib/arm64-v8a generated
cp -R ../res generated/
fetch() {
    test -s "$1" || curl -fsSL --retry 3 --remove-on-error "$2" -o "$1"
    echo "$3  $1" | sha256sum -c -
}
maven=https://repo.maven.apache.org/maven2/org/nanohttpd
fetch http.jar "$maven/nanohttpd/2.3.1/nanohttpd-2.3.1.jar" de864c47818157141a24c9acb36df0c47d7bf15b7ff48c90610f3eb4e5df0e58
fetch ws.jar "$maven/nanohttpd-websocket/2.3.1/nanohttpd-websocket-2.3.1.jar" 8f81a852052b62dee7bb85c232e367369c3ac25fbc59fb62151e56a31aa3bb8a
fetch mux.tgz https://registry.npmjs.org/jmuxer/-/jmuxer-2.1.4.tgz f64726df200ccdf647b2485a8fc11b98c9eaaabd708176f90a147c2073ac93b9
echo '764eb6f79811d5211fe9df341120882ba9994c7a61b897d7bf3fb662e53bc536  ../vendor/scrcpy-server-v5.0.1' | sha256sum -c -
cp ../web/* ../NOTICE ../vendor/LICENSE assets/
cp ../LICENSE assets/AGPL
tar -xOf mux.tgz package/dist/jmuxer.min.js > assets/mux.js
for f in ../web/*.js; do node --check "$f"; done
node ../test/player.js
javap -classpath http.jar:ws.jar -p -c 'fi.iki.elonen.NanoWSD$WebSocketFrame' | sed -n '/public void write(/,/^}/p'
javap -classpath http.jar:ws.jar -p 'fi.iki.elonen.NanoWSD$WebSocket'
javap -classpath http.jar:ws.jar -p -c 'fi.iki.elonen.NanoHTTPD$ClientHandler' | grep -E 'OutputStream|Buffered'
if [[ ${GITHUB_ACTIONS:-} == true ]]; then
    sudo apt-get update -qq
    sudo apt-get install -y -qq --no-install-recommends ffmpeg
    node ../test/stream.js
fi
"$ndk/toolchains/llvm/prebuilt/linux-x86_64/bin/aarch64-linux-android26-clang" \
    -Wall -Werror -Os -s -Wl,-z,max-page-size=16384 ../src/launch.c -o lib/arm64-v8a/liblaunch.so
label="v$version"
if [[ ${GITHUB_REF_TYPE:-} != tag && -n ${GITHUB_RUN_NUMBER:-} ]]; then
    label+="  ·  Build $GITHUB_RUN_NUMBER"
fi
printf '<resources><string name="version">%s</string></resources>' "$label" > generated/res/values/version.xml
aapt package -f -M ../AndroidManifest.xml -S generated/res -m -J generated -A assets -I "$sdk" \
    --version-code "$((2000000 + ${GITHUB_RUN_NUMBER:-0}))" -F raw.apk
java -m jdk.compiler/com.sun.tools.javac.Main -source 8 -target 8 -encoding UTF-8 \
    -cp "$sdk:http.jar:ws.jar" -d classes ../src/*.java generated/io/github/cedar17/webscrcpy/R.java
java -m jdk.compiler/com.sun.tools.javac.Main -cp "classes:$sdk" -d tests ../test/Protocol.java
java -ea -cp "tests:classes:$sdk" io.github.cedar17.webscrcpy.Protocol
d8 --release --min-api 26 --lib "$sdk" --output . http.jar ws.jar $(find classes -name '*.class')
unzip -p ../vendor/scrcpy-server-v5.0.1 classes.dex > classes2.dex
zip -9q raw.apk classes*.dex lib/arm64-v8a/*
zipalign -f 4 raw.apk aligned.apk
base64 -d ../ci/signing/webscrcpy.p12.b64 > test.p12
apksigner sign --ks test.p12 --ks-pass pass:webscrcpy --out "../$apk" aligned.apk
cd ..
apksigner verify --print-certs "$apk" | tee out/cert
grep -q 3addc9e5d6be37dcd5c10fee3f3131add98aeba0b9ea1d2391a7b567f9a5885f out/cert
aapt dump badging "$apk" > out/badging
grep "^package: name='io.github.cedar17.webscrcpy'.*versionName='$version'" out/badging
grep "^native-code: 'arm64-v8a'$" out/badging
sha256sum "$apk"

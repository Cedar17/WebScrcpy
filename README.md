# WebScrcpy

**Control your rooted Android device directly from a browser over pure TCP.** Install one APK on the device, grant root, start the service and open its address. No PC, ADB, WebRTC, UDP or relay server is required for screen streaming.

[中文使用说明](doc/android-apk.md)

## Quick start

1. Download the Android arm64 APK from [Releases](https://github.com/Cedar17/WebScrcpy/releases) or the Build APK Actions artifact for development builds.
2. Install on a rooted Android 8+ device and grant root.
3. Configure a six-digit PIN, start the service and open the displayed HTTP URL (default port 8079) in your browser.
4. Start streaming from the local device page. H.264 is recommended; H.265 and Opus audio depend on browser and device support.

## Architecture

```mermaid
flowchart LR
  subgraph Android["Rooted Android"]
    S["scrcpy-server / MediaCodec"] <-->|"Local abstract sockets"| G["Embedded Go server"]
  end
  G <-->|"HTTP / WebSocket TCP"| B["Browser / MSE"]
```

Video, audio and control share the WebSocket endpoint. The APK runs a foreground service with optional boot startup. Touch, keyboard, clipboard and screen controls are retained where supported.

WebScrcpy is an independently maintained fork focused exclusively on rooted Android self-hosting. Desktop capture, NAS/fnOS, Docker and external ADB device management are not supported.

## Build

Use GitHub Actions **Build APK**, or use Go, JDK 17 and Android SDK 34:

```sh
make prepare-apk
./gradlew assembleDebug
```

Version 1.5 uses the Android application ID `io.github.cedar17.webscrcpy`. Stop WebScrcpy before updating. When migrating from v1.4, uninstall it before installing v1.5. Grant root to the new app and configure your PIN and boot setting again. See [CHANGELOG](CHANGELOG.md).

The checked-in `public/static/ui.css` is generated with Tailwind CSS 3.4.17 from an input containing `@tailwind base;` and `@tailwind utilities;`. When changing utility classes, regenerate it with `npx tailwindcss@3.4.17 -i input.css --content './public/{console,unlock}.html,./public/static/{console,common}.js' --minify -o output.css` and retain the license header.

## Security and compatibility

HTTP/WS is unencrypted. A six-digit PIN is required. Authentication lasts two hours for new requests and reconnects; established streams can continue. Use a trusted private network or secure VPN; never expose this root service directly to the Internet. The APK serves all browser assets locally. The public CI test signing key is not suitable for production distribution; a privately signed release requires uninstalling test-signed APKs first.

## Credits and license

Based on [huonwe/webscreen](https://github.com/huonwe/webscreen) and [youyoudezhuzhu/webscreen](https://github.com/youyoudezhuzhu/webscreen). Capture/control uses [scrcpy](https://github.com/Genymobile/scrcpy) (Apache-2.0); browser playback uses JMuxer (bundled license). Original copyright notices and [AGPL-3.0](LICENSE) remain in effect.

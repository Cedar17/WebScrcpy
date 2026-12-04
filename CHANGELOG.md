# Changelog

## 1.6.0 — Optional PIN and UI refinements

- Make the browser PIN optional for manual and boot startup. Show the six digits as entered in the Android app.
- Show Root permission and service status on one line each.
- Shorten the browser device subtitle and center the text inside stream settings badges.

## 1.5.0 — Local device

- Rename the Android application to WebScrcpy (`io.github.cedar17.webscrcpy`); uninstall v1.4 before installing and granting root again.
- Bundle the browser UI and scrcpy server in one Android arm64 APK; use native HTTP/WebSocket TCP and local abstract sockets.
- Replace multi-device and shared streaming with one active capture session. Explicit connections take over; automatic retries cannot steal another browser's session.
- Use native scrcpy control packets, serialized direct media writes, typed capture configuration, and decoder-provided video geometry. Remove gamepads and obsolete compatibility layers.
- Consolidate Android readiness and root process management; preserve boot startup, privacy backlight recovery, clipboard and UHID input.
- Remove PIN retry counters and lockouts; retain PIN validation and authenticated sessions.
- Use native responsive CSS, a compact PIN unlock page, a touch keypad, English/Chinese UI, one capture form, integer kbps bitrate and the Android service's dynamic color palette. Remove the local timestamp override and unused install manifest.
- Consolidate session cleanup, input lifecycle, encoder selection, root command execution and CI validation. Use version tags for releases.

## 1.4.0 — Cleanup

- Remove unused OCR translation and empty command script, obsolete transport callbacks and unsupported driver constants.
- Drop stale Docker/fnOS build ignore entries and legacy debug configuration.
- Remove unused WebRTC structs, driver stubs and obsolete device-ignore UI code/translations.
- Prune unused Android resources, old screenshot, redundant config types and unused browser control declarations.
- Consolidate tiny source files and use the concrete Scrcpy driver directly, eliminating the single-function utils package and the unused generic driver abstraction.
- Group driver lifecycle, control and keyframe methods by responsibility; consolidate connection settings and screen presentation helpers.
- Remove unreachable TCP socket setup from the local Unix-socket driver, redundant wrappers and stale browser rendering/loading paths.
- Remove unused scrcpy protocol declarations, obsolete remote-device backlight identifiers, and a duplicate NAL boundary check.
- Remove unused Android permissions and the unreachable pre-unlock boot receiver branch; retain normal boot startup.
- Remove redundant driver configuration assignments and fix the Android-only build output suffix.
- Collapse the two legacy browser data-channel facades into one TCP control channel, remove the inert browser wake-lock script, and retain only consumed SPS display dimensions.
- Drop the unused legacy mouse event parser, unused event declarations, and duplicate feedback packet construction; preserve UHID mouse and touch input.
- Remove impossible error returns from driver startup and frame-header parsing, duplicate connection-failure cleanup, and unused frame flags; embed the single scrcpy server directly and consolidate agent forwarding helpers.
- Keep the existing Android lifecycle, TCP protocol, media buffering, controls, authentication and signing unchanged.

## 1.3.0 — Android-only TCP

- Pure TCP WebSocket transport, JMuxer/MSE video and WebM/Opus audio.
- Retain user-tested TCP baseline low-latency buffering.
- Restrict deployment to the local rooted Android device; remove WebRTC, external ADB management, Linux desktop, Docker and fnOS paths.
- Build only Android arm64; check that legacy dependencies are absent.
- Retain package ID, port, foreground service, boot startup and Android controls.
- Fresh CI and device regression testing pending. APK size savings are not claimed until measured.

# Changelog

## 1.5.0 — Local device (development)

- Serialize Android lifecycle and HTTP readiness in one executor. Cancel scrcpy startup on browser disconnect or takeover, and send privacy backlight commands over the active WebSocket. Use native scrcpy encoder discovery, reuse owned video packet storage, and load browser controls as ES modules.

- Give the gateway session sole ownership of its WebSocket and send queue. Share scrcpy packet reading, Android readiness transitions, and HID key mappings between the physical and on-screen keyboards.

- Unify absolute input with Pointer Events and pointer capture; preserve distinct touch IDs and discard stale motion after release. Consolidate video geometry and Android command deduplication. Test pointer ordering and WebSocket framing without adding dependencies.

- Route owned media directly into the single bounded WebSocket queue; write headers and payloads separately, remove three relay channels, consolidate parameter-set handling in Go, and use JSON clipboard feedback. Use the native WebSocket for browser control and track UHID devices per session.

- Collapse the generic driver hierarchy into one `scrcpy` package and session. Remove redundant H.264/H.265 SPS dimension parsers; use decoded video dimensions in the browser. Replace runtime-generated capture settings with a fixed HTML form backed by typed defaults and the device encoder list.

- Prevent automatic retries from taking over another browser, consolidate UHID device creation, simplify controls, styling, and the APK build pipeline; retain the tested UHID volume path.

- Access backlight sysfs directly as root, persist the original brightness, restore it on disconnect/takeover/shutdown, and reject stale browser requests.

- Use a typed capture configuration and direct scrcpy argument list; cache Opus and video encoder probing together and align browser FPS defaults.

- Use native scrcpy control packets directly, validate allowed message types and exact lengths, remove intermediate event objects, and correctly handle clipboard acknowledgements and UHID output framing.

- Replace shared streaming with one active browser session; a new connection takes over, the old browser stops automatic reconnect, and each session starts fresh capture.
- Drop UHID gamepad support and cached replay frames; use on-demand video scratch storage and independently owned audio packets instead of fixed 24 MiB ring buffers.

- Normalize capture defaults before session matching, align the displayed default bitrate with the actual 4 Mbps, and remove the redundant codec-options disable switch (leave the options field empty instead).
- Use Android 12+ system dynamic colors without adding a UI dependency.

- Remove the intermediate streamAgent package; use the concrete scrcpy driver from the TCP session, retain capture retry and feedback, and reject malformed clipboard packets.

- Replace generated Tailwind styles with shared native CSS and responsive layouts. Center the device card and support the on-page PIN keypad alongside physical keyboard input.

- Fix renamed root process detection and stopping; require a six-digit PIN before starting, remove legacy browser configuration migration, and copy the URL by tapping it.

- Remove the nonfunctional automatic rotation path; keep explicit device rotation.
- Refine player toolbar, manual reconnect, shared privacy-control feedback, and native button/log presentation.
- Polish PIN entry, localized lockout countdown, device-loading/retry controls, and expired-session recovery while retaining the existing UI layout.

- Compress the native server inside the APK and name all new CI and release artifacts WebScrcpy.
- Connect the local scrcpy sockets directly and share parameter sets and key frames through a single capture cache.
- Share browser input framing and trim Android root, address, and log refresh work.
- Replace the multi-device console with one local Android card, a single capture session and shared browser connections.
- Bundle the browser UI assets and return to the main page immediately after PIN unlock.
- Use the Go standard HTTP server with Gorilla WebSocket and consolidate Android readiness checks in the service.
- Set the Android application ID to `io.github.cedar17.webscrcpy`. Stop and uninstall v1.4 before installing this version and granting root again.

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

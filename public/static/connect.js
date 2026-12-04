import {uhidCreate, uhidDestroy} from './control.js';
import {i18n} from './i18n.js';
import {loadStreamConfig} from './stream-config.js';
import {AudioPlayer} from './audio.js';
import {VideoPlayer, latencyPolicy, bufferLag, codecSupported} from './playback.js';
import {remoteVideo, showToast} from './viewport.js';
// Same-origin WebSocket: original control packets and timestamped media.
let current = null;
let retryCount = 0;
let retryTimer = null;
let stopped = false;
const browserID = Array.from(crypto.getRandomValues(new Uint8Array(16)), (x) =>
    x.toString(16).padStart(2, '0'),
).join('');

export function controlSocket() {
    const s = current;
    return s?.player?.ready && s.canControl && s.socket.readyState === WebSocket.OPEN ? s.socket : null;
}

export function sendControlMessage(data) {
    const socket = controlSocket();
    if (!socket) return false;
    if (socket.bufferedAmount > 1024 * 1024) {
        failSession(current, i18n.t('control_congested'));
        return false;
    }
    try {
        socket.send(data);
        return true;
    } catch (error) {
        console.warn('[control]', error);
        failSession(current, i18n.t('stream_failed'));
        return false;
    }
}

function closeSession() {
    const s = current;
    current = null;
    if (!s) return;
    setControlAvailable(false);
    clearInterval(s.watchdog);
    s.socket.onclose = null;
    s.socket.close();
    s.player?.destroy();
    s.audio?.destroy();
}
function requestKeyframe(s) {
    if (s.socket.readyState === WebSocket.OPEN) s.socket.send(Uint8Array.of(17));
}
function scheduleRetry() {
    if (stopped || retryTimer !== null) return;
    retryTimer = setTimeout(
        () => {
            retryTimer = null;
            start(false);
        },
        Math.min(8000, 500 * Math.pow(2, Math.min(retryCount++, 4))),
    );
}
function failSession(s, message, retry = true) {
    if (current !== s) return;
    if (message) showToast(message, 3000);
    closeSession();
    if (retry) scheduleRetry();
}
export function reconnect() {
    if (stopped) return;
    clearTimeout(retryTimer);
    retryTimer = null;
    retryCount = 0;
    closeSession();
    start(true);
}

export function start(takeover = true) {
    if (stopped || current) return;
    if (!window.MediaSource || !window.JMuxer) {
        showToast(i18n.t('h264_unavailable'), 5000);
        return;
    }
    const config = loadStreamConfig();
    const codec = config.capture.video_codec || 'h264';
    if (codec === 'h265' && !codecSupported(codec) && codecSupported('h264')) {
        config.capture.video_codec = 'h264';
        delete config.capture.video_encoder;
        showToast(i18n.t('h265_fallback'), 3000);
    } else if (!codecSupported(codec)) {
        showToast(i18n.t('video_codec_unavailable'), 5000);
        return;
    }
    const video = remoteVideo;
    const socket = new WebSocket(
        (location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/screen/ws',
    );
    socket.binaryType = 'arraybuffer';
    const s = {
        socket,
        player: null,
        audio: null,
        opened: Date.now(),
        watchdog: null,
        uhid: new Set(),
    };
    current = s;
    socket.onopen = () => {
        socket.send(JSON.stringify({...config.capture, browser: browserID, takeover}));
    };
    socket.onerror = () => console.warn('[stream] websocket error');
    socket.onclose = (event) => {
        if (current !== s) return;
        if (event.code === 4001) {
            failSession(s, i18n.t('session_replaced'), false);
            return;
        }
        if (event.code === 4002) {
            failSession(s, i18n.t('stream_congested'));
            return;
        }
        if (event.code === 4401) {
            stopped = true;
            closeSession();
            location.replace('/unlock');
            return;
        }
        failSession(s, i18n.t('connection_disconnected'));
    };
    socket.onmessage = (event) => {
        if (current !== s) return;
        try {
            if (typeof event.data === 'string') {
                const meta = JSON.parse(event.data);
                if (typeof meta.clipboard === 'string') {
                    window.dispatchEvent(
                        new CustomEvent('webscrcpy-clipboard', {detail: meta.clipboard}),
                    );
                    return;
                }
                if (meta.error_code) {
                    console.warn('[stream]', meta.error);
                    failSession(s, i18n.t(meta.error_code), false);
                    return;
                }
                if ('backlight_off' in meta || 'backlight_error' in meta) {
                    window.dispatchEvent(new CustomEvent('webscrcpy-backlight', {detail: meta}));
                    return;
                }
                if (!meta.video_codec || s.player) return;
                s.canControl = meta.control;
                if (meta.warning_code) showToast(i18n.t(meta.warning_code), 3000);
                const codec = meta.video_codec;
                if (!codecSupported(codec)) {
                    failSession(s, i18n.t('video_codec_unavailable'), false);
                    return;
                }
                s.player = new VideoPlayer(video, meta, config, {
                    ready: () => {
                        if (current !== s) return;
                        setControlAvailable(s.canControl);
                    },
                    unsupported: () => failSession(s, i18n.t('video_codec_unavailable'), false),
                    error: () => requestKeyframe(s),
                });
                if (meta.audio_codec) {
                    if (AudioPlayer.supported() && meta.audio_codec === 'opus') {
                        s.audio = new AudioPlayer((error) => {
                            console.warn('[audio]', error);
                            if (current === s) showToast(i18n.t('audio_unavailable'), 3000);
                        });
                    } else showToast(i18n.t('audio_unavailable'), 3000);
                }
                return;
            }
            const data = new Uint8Array(event.data);
            if (data.length < 10) return;
            const pts = Number(
                new DataView(data.buffer, data.byteOffset, data.byteLength).getBigUint64(2, false),
            );
            const payload = data.subarray(10);
            if (data[0] === 1 && s.player) {
                s.player.feed(payload, pts);
                retryCount = 0;
            } else if (data[0] === 2 && s.audio) s.audio.feed(payload, pts, !!(data[1] & 1));
        } catch (e) {
            console.error('[stream]', e);
            failSession(s, i18n.t('stream_failed'));
        }
    };
    const latency = latencyPolicy(config.av_sync);
    s.watchdog = setInterval(() => {
        if (current !== s) return;
        // Allow takeover cleanup, codec discovery, socket startup and first frame.
        if ((!s.player?.firstFrame || !s.player?.ready) && Date.now() - s.opened > 35000) {
            failSession(s, i18n.t('video_start_failed'));
            return;
        }
        s.player?.catchUp(latency);
        const target = config.av_sync
            ? Math.max(latency.target, bufferLag(video) || 0)
            : latency.target;
        s.audio?.catchUp(latency, target);
    }, 100);
}
window.addEventListener('pagehide', () => {
    stopped = true;
    if (retryTimer !== null) clearTimeout(retryTimer);
    retryTimer = null;
    closeSession();
});
window.addEventListener('pageshow', (event) => {
    if (event.persisted) {
        stopped = false;
        start();
    }
});
export function controlReady() {
    return controlSocket() !== null;
}

function setControlAvailable(available) {
    document.querySelectorAll('.feature-control').forEach((element) => {
        element.hidden = !available;
    });
    window.dispatchEvent(
        new Event(available ? 'webscrcpy-control-open' : 'webscrcpy-control-closed'),
    );
}

export function createUHIDDevice(id, name, descriptor, vendor, product) {
    if (!controlReady()) return null;
    const s = current;
    if (s.uhid.has(id)) return 'existing';
    if (!sendControlMessage(uhidCreate(id, name, descriptor, vendor, product))) return null;
    s.uhid.add(id);
    return 'created';
}

export function destroyUHIDDevice(id) {
    const s = current;
    if (s?.uhid.delete(id)) sendControlMessage(uhidDestroy(id));
}

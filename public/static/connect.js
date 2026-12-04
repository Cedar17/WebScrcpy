import {uhidCreate, uhidDestroy} from './control.js';
import {i18n} from './i18n.js';
import {loadStreamConfig} from './stream-config.js';
import {TCPAudio} from './tcp-audio.js';
import {VideoPlayer, latencyPolicy, bufferLag, codecSupported} from './playback.js';
import {remoteVideo, showToast} from './viewport.js';
// Same-origin WebSocket: original control packets and timestamped media.
let tcpCurrent = null;
let tcpRetry = 0;
let tcpReconnect = null;
let tcpStopped = false;
const browserID = Array.from(crypto.getRandomValues(new Uint8Array(16)), (x) =>
    x.toString(16).padStart(2, '0'),
).join('');

export function controlSocket() {
    const s = tcpCurrent;
    return s?.ready && s.canControl && s.socket.readyState === WebSocket.OPEN ? s.socket : null;
}

export function sendControlMessage(data) {
    const socket = controlSocket();
    if (!socket) return false;
    if (socket.bufferedAmount > 1024 * 1024) {
        tcpFail(tcpCurrent, i18n.t('control_congested'));
        return false;
    }
    try {
        socket.send(data);
        return true;
    } catch (error) {
        console.warn('[control]', error);
        tcpFail(tcpCurrent, i18n.t('stream_failed'));
        return false;
    }
}

function tcpClose() {
    const s = tcpCurrent;
    tcpCurrent = null;
    if (!s) return;
    setControlAvailable(false);
    clearInterval(s.watchdog);
    s.socket.onclose = null;
    s.socket.close();
    s.player?.destroy();
    if (s.audio) s.audio.destroy();
}
function tcpRequestKey(s) {
    if (s.socket.readyState === WebSocket.OPEN) s.socket.send(Uint8Array.of(17));
}
function tcpScheduleRetry() {
    if (tcpStopped || tcpReconnect !== null) return;
    tcpReconnect = setTimeout(
        () => {
            tcpReconnect = null;
            start(false);
        },
        Math.min(8000, 500 * Math.pow(2, Math.min(tcpRetry++, 4))),
    );
}
function tcpFail(s, message, retry = true) {
    if (tcpCurrent !== s) return;
    if (message) showToast(message, 3000);
    tcpClose();
    if (retry) tcpScheduleRetry();
}
export function reconnect() {
    if (tcpStopped) return;
    clearTimeout(tcpReconnect);
    tcpReconnect = null;
    tcpRetry = 0;
    tcpClose();
    start(true);
}

export function start(takeover = true) {
    if (tcpStopped || tcpCurrent) return;
    if (!window.MediaSource || !window.JMuxer || !codecSupported('h264')) {
        showToast(i18n.t('h264_unavailable'), 5000);
        return;
    }
    const config = loadStreamConfig();
    if (config.capture.video_codec === 'h265' && !codecSupported('h265')) {
        config.capture.video_codec = 'h264';
        delete config.capture.video_encoder;
        showToast(i18n.t('h265_fallback'), 3000);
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
        ready: false,
        opened: Date.now(),
        watchdog: null,
        uhid: new Set(),
    };
    tcpCurrent = s;
    socket.onopen = () => {
        socket.send(JSON.stringify({...config.capture, browser: browserID, takeover}));
    };
    socket.onerror = () => console.warn('[tcp] websocket error');
    socket.onclose = (event) => {
        if (tcpCurrent !== s) return;
        if (event.code === 4001) {
            tcpFail(s, i18n.t('session_replaced'), false);
            return;
        }
        if (event.code === 4002) {
            tcpFail(s, i18n.t('stream_congested'));
            return;
        }
        if (event.code === 4401) {
            tcpStopped = true;
            tcpClose();
            location.replace('/unlock');
            return;
        }
        tcpFail(s, i18n.t('connection_disconnected'));
    };
    socket.onmessage = (event) => {
        if (tcpCurrent !== s) return;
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
                    tcpFail(s, i18n.t(meta.error_code), false);
                    return;
                }
                if ('backlight_off' in meta || 'backlight_error' in meta) {
                    window.dispatchEvent(new CustomEvent('webscrcpy-backlight', {detail: meta}));
                    return;
                }
                if (!meta.video_codec || s.player) return;
                s.canControl = meta.control;
                if (meta.warning_code) showToast(i18n.t(meta.warning_code), 3000);
                const codec = meta.video_codec.toLowerCase();
                if (!codecSupported(codec)) {
                    tcpFail(s, i18n.t('video_codec_unavailable'), false);
                    return;
                }
                s.player = new VideoPlayer(video, meta, config, {
                    ready: () => {
                        if (tcpCurrent !== s) return;
                        s.ready = true;
                        setControlAvailable(s.canControl);
                    },
                    unsupported: () => tcpFail(s, i18n.t('video_codec_unavailable'), false),
                    error: () => tcpRequestKey(s),
                });
                if (meta.audio_codec) {
                    if (TCPAudio.supported() && meta.audio_codec === 'opus') {
                        s.audio = new TCPAudio((error) => {
                            console.warn('[audio]', error);
                            if (tcpCurrent === s) showToast(i18n.t('audio_unavailable'), 3000);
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
                tcpRetry = 0;
            } else if (data[0] === 2 && s.audio) s.audio.feed(payload, pts, !!(data[1] & 1));
        } catch (e) {
            console.error('[tcp]', e);
            tcpFail(s, i18n.t('stream_failed'));
        }
    };
    const latency = latencyPolicy(config.av_sync);
    s.watchdog = setInterval(() => {
        if (tcpCurrent !== s) return;
        // Allow takeover cleanup, codec discovery, socket startup and first frame.
        if ((!s.player?.firstFrame || !s.ready) && Date.now() - s.opened > 35000) {
            tcpFail(s, i18n.t('video_start_failed'));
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
    tcpStopped = true;
    if (tcpReconnect !== null) clearTimeout(tcpReconnect);
    tcpReconnect = null;
    tcpClose();
});
window.addEventListener('pageshow', (event) => {
    if (event.persisted) {
        tcpStopped = false;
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
    const s = tcpCurrent;
    if (s.uhid.has(id)) return 'existing';
    if (!sendControlMessage(uhidCreate(id, name, descriptor, vendor, product))) return null;
    s.uhid.add(id);
    return 'created';
}

export function destroyUHIDDevice(id) {
    const s = tcpCurrent;
    if (s?.uhid.delete(id)) sendControlMessage(uhidDestroy(id));
}

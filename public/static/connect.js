import {uhidCreate, uhidDestroy} from './control.js';
export {uhidInput, createKeyPacket} from './control.js';
import {i18n} from './i18n.js';
import {loadStreamConfig} from './stream-config.js';
import {TCPAudio} from './tcp-audio.js';
import {remoteVideo, showToast} from './viewport.js';
// TCP/MSE live playback settings in seconds.
const tcpLatency = (sync) =>
    sync
        ? {target: 0.18, accelerate: 0.3, seek: 0.65, rate: 1.1}
        : {target: 0.08, accelerate: 0.15, seek: 0.35, rate: 1.15};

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
    socket.send(data);
    return true;
}

function tcpClose() {
    const s = tcpCurrent;
    tcpCurrent = null;
    if (!s) return;
    setControlAvailable(false);
    clearInterval(s.watchdog);
    s.socket.onclose = null;
    s.socket.close();
    if (s.muxer) s.muxer.destroy();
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
function tcpCodecSupported(codec) {
    if (codec === 'h265')
        return ['hvc1.1.6.L93.B0', 'hev1.1.6.L93.B0', 'hvc1.1.6.L153.B0'].some((c) =>
            MediaSource.isTypeSupported('video/mp4; codecs="' + c + '"'),
        );
    return ['avc1.640033', 'avc1.42E01E', 'avc1.4D401E'].some((c) =>
        MediaSource.isTypeSupported('video/mp4; codecs="' + c + '"'),
    );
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
    if (!window.MediaSource || !window.JMuxer || !tcpCodecSupported('h264')) {
        showToast(i18n.t('h264_unavailable'), 5000);
        return;
    }
    const config = loadStreamConfig();
    if (config.capture.video_codec === 'h265' && !tcpCodecSupported('h265')) {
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
        muxer: null,
        audio: null,
        ready: false,
        lastPTS: null,
        lastArrival: null,
        queue: [],
        queueBytes: 0,
        opened: Date.now(),
        watchdog: null,
        firstFrame: false,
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
        if (event.code === 4401) {
            tcpStopped = true;
            tcpClose();
            location.replace('/unlock');
            return;
        }
        tcpFail(s, i18n.t('connection_disconnected'));
    };
    function feedVideo(payload, pts) {
        const arrival = performance.now();
        const stamp = config.use_local_timestamp ? arrival * 1000 : pts;
        const fps = s.fps;
        let duration = s.lastPTS === null ? 1000 / fps : (stamp - s.lastPTS) / 1000;
        s.lastPTS = stamp;
        // A static screen can have very large PTS gaps; do not create seconds of buffered video.
        const nominal = 1000 / fps;
        const idle = s.lastArrival === null ? 0 : arrival - s.lastArrival;
        s.lastArrival = arrival;
        if (
            duration <= 0 ||
            duration > Math.max(120, 4 * nominal) ||
            idle > Math.max(120, 4 * nominal)
        )
            duration = nominal;
        duration = Math.min(
            duration,
            config.av_sync ? Math.max(120, nominal) : Math.max(40, 2 * nominal),
        );
        duration = Math.max(1, Math.round(duration));
        const item = {video: payload, duration, isLastVideoFrameComplete: true};
        if (!s.ready) {
            s.queueBytes += payload.length;
            if (s.queueBytes > 16 * 1024 * 1024 || s.queue.length >= 120)
                throw Error('Video player initialization timed out');
            s.queue.push(item);
        } else {
            s.muxer.feed(item);
        }
        s.firstFrame = true;
        tcpRetry = 0;
        if (video.paused) video.play().catch(() => {});
    }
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
                if (meta.error) {
                    tcpFail(s, meta.error, false);
                    return;
                }
                if ('backlight_off' in meta || 'backlight_error' in meta) {
                    window.dispatchEvent(new CustomEvent('webscrcpy-backlight', {detail: meta}));
                    return;
                }
                if (!meta.video_codec || s.muxer) return;
                s.canControl = meta.control;
                s.fps = Math.max(1, Number(meta.fps) || Number(config.capture.max_fps) || 60);
                if (meta.warning) showToast(meta.warning, 3000);
                const codec = meta.video_codec.toLowerCase();
                if (!tcpCodecSupported(codec)) {
                    tcpFail(s, 'Unsupported stream codec: ' + codec, false);
                    return;
                }
                s.muxer = new JMuxer({
                    node: video,
                    mode: 'video',
                    videoCodec: codec === 'h265' ? 'H265' : 'H264',
                    fps: s.fps,
                    flushingTime: 0,
                    maxDelay: 60000,
                    clearBuffer: true,
                    onReady: () => {
                        if (tcpCurrent !== s) return;
                        s.ready = true;
                        setControlAvailable(s.canControl);
                        for (const item of s.queue) s.muxer.feed(item);
                        s.queue = [];
                        s.queueBytes = 0;
                        video.play().catch(() => {});
                    },
                    onUnsupportedCodec: (codec) =>
                        tcpFail(s, 'Unsupported video codec: ' + codec, false),
                    onError: (e) => {
                        console.warn('[tcp video]', e);
                        tcpRequestKey(s);
                    },
                });
                if (meta.audio_codec) {
                    if (TCPAudio.supported() && meta.audio_codec === 'opus') {
                        s.audio = new TCPAudio(config.av_sync, video, (error) => {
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
            if (data[0] === 1 && s.muxer) feedVideo(payload, pts);
            else if (data[0] === 2 && s.audio) s.audio.feed(payload, pts, !!(data[1] & 1));
        } catch (e) {
            console.error('[tcp]', e);
            tcpFail(s, e.message);
        }
    };
    const latency = tcpLatency(config.av_sync);
    s.watchdog = setInterval(() => {
        if (tcpCurrent !== s) return;
        // Allow takeover cleanup, codec discovery, socket startup and first frame.
        if ((!s.firstFrame || !s.ready) && Date.now() - s.opened > 35000) {
            tcpFail(s, i18n.t('video_start_failed'));
            return;
        }
        s.audio?.catchUp();
        if (s.ready && video.buffered.length) {
            const end = video.buffered.end(video.buffered.length - 1);
            const lag = end - video.currentTime;
            const p = latency;
            if (!video.seeking && lag > p.seek) {
                video.playbackRate = 1;
                video.currentTime = Math.max(
                    video.buffered.start(video.buffered.length - 1),
                    end - p.target,
                );
            } else if (!video.seeking) {
                const rate = lag > p.accelerate ? p.rate : 1;
                if (video.playbackRate !== rate) video.playbackRate = rate;
            }
        }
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
    if (!controlReady()) return false;
    const s = tcpCurrent;
    if (s.uhid.has(id)) return true;
    if (!sendControlMessage(uhidCreate(id, name, descriptor, vendor, product))) return false;
    s.uhid.add(id);
    return true;
}

export function destroyUHIDDevice(id) {
    const s = tcpCurrent;
    if (s?.uhid.delete(id)) sendControlMessage(uhidDestroy(id));
}

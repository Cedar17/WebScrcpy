import {i18n, loadStreamConfig, showToast} from './common.js';
import {TCPAudio} from './tcp-audio.js';
import {remoteVideo} from './viewport.js';
// TCP/MSE live playback settings in seconds.
const tcpLatency = sync => sync ? {target:0.18, accelerate:0.30, seek:0.65, rate:1.10} : {target:0.08, accelerate:0.15, seek:0.35, rate:1.15};

// Same-origin WebSocket: original control packets and timestamped media.
let tcpCurrent = null;
let tcpRetry = 0;
let tcpReconnect = null;
let tcpStopped = false;
const browserID = Array.from(crypto.getRandomValues(new Uint8Array(16)), x => x.toString(16).padStart(2, "0")).join("");

export function controlSocket() {
    const s = tcpCurrent;
    return s?.ready && s.canControl && s.socket.readyState === WebSocket.OPEN ? s.socket : null;
}

export function sendControlMessage(data) {
    const socket = controlSocket();
    if (!socket) return false;
    if (socket.bufferedAmount > 1024*1024) {
        tcpFail(tcpCurrent, 'TCP control connection congested');
        return false;
    }
    socket.send(data);
    return true;
}

function copyDeviceClipboard(message) {
    if (navigator.clipboard) navigator.clipboard.writeText(message).catch(() => tcpCopyFallback(message));
    else tcpCopyFallback(message);
}
function tcpCopyFallback(message) {
    const field = document.createElement('textarea');
    field.value = message;
    field.style.position = 'fixed';
    field.style.opacity = '0';
    document.body.appendChild(field);
    field.select();
    let copied = false;
    try { copied = document.execCommand('copy'); } catch (_) {}
    field.remove();
    if (!copied) window.prompt('Copy from device:', message);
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
    tcpReconnect = setTimeout(() => {
        tcpReconnect = null;
        start(false);
    }, Math.min(8000,500 * Math.pow(2,Math.min(tcpRetry++,4))));
}
function tcpFail(s, message, retry = true) {
    if (tcpCurrent !== s) return;
    if (message) showToast(message,3000);
    tcpClose();
    if (retry) tcpScheduleRetry();
}
function tcpCodecSupported(codec) {
    if (codec === 'h265') return ['hvc1.1.6.L93.B0','hev1.1.6.L93.B0','hvc1.1.6.L153.B0'].some(c => MediaSource.isTypeSupported('video/mp4; codecs="'+c+'"'));
    return ['avc1.640033','avc1.42E01E','avc1.4D401E'].some(c => MediaSource.isTypeSupported('video/mp4; codecs="'+c+'"'));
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
        showToast('This browser cannot play H.264 using Media Source Extensions.',5000);
        return;
    }
    const config = loadStreamConfig();
    if (config.capture.video_codec === 'h265' && !tcpCodecSupported('h265')) {
        config.capture.video_codec = 'h264';
        showToast('H.265 unavailable in this browser; using H.264.',3000);
    }
    const video = remoteVideo;
    const socket = new WebSocket((location.protocol === 'https:' ? 'wss://' : 'ws://')+location.host+'/screen/ws');
    socket.binaryType = 'arraybuffer';
    const s = {socket,muxer:null,audio:null,ready:false,lastPTS:null,lastArrival:null,queue:[],queueBytes:0,opened:Date.now(),watchdog:null,firstFrame:false,uhid:new Set()};
    tcpCurrent = s;
    let connected = false;
    socket.onopen = () => {
        connected = true;
        socket.send(JSON.stringify({...config.capture, browser: browserID, takeover}));
    };
    socket.onerror = () => console.warn('[tcp] websocket error');
    socket.onclose = async event => {
        if (tcpCurrent !== s) return;
        if (event.code === 4001) {
            tcpFail(s, i18n.t('session_replaced'), false);
            return;
        }
        // A rejected WebSocket handshake does not expose the HTTP status.
        if (!connected) {
            try {
                const response = await fetch('/api/local', {signal: AbortSignal.timeout(3000)});
                if (tcpCurrent === s && response.status === 401) {
                    tcpStopped = true;
                    tcpClose();
                    location.replace('/unlock');
                    return;
                }
            } catch (_) {}
        }
        tcpFail(s, i18n.t('connection_disconnected'));
    };
    function feedVideo(payload, pts) {
        const arrival = performance.now();
        const stamp = config.use_local_timestamp ? arrival*1000 : pts;
        const fps = Math.max(1,Number(config.capture.max_fps)||120);
        let duration = s.lastPTS===null ? 1000/fps : (stamp-s.lastPTS)/1000;
        s.lastPTS=stamp;
        // A static screen can have very large PTS gaps; do not create seconds of buffered video.
        const nominal = 1000/fps;
        const idle = s.lastArrival === null ? 0 : arrival-s.lastArrival;
        s.lastArrival = arrival;
        if (duration<=0 || duration>Math.max(120,4*nominal) || idle>Math.max(120,4*nominal)) duration=nominal;
        duration = Math.min(duration,config.av_sync ? Math.max(120,nominal) : Math.max(40,2*nominal));
        duration=Math.max(1,Math.round(duration));
        const item={video:payload,duration,isLastVideoFrameComplete:true};
        if (!s.ready) {
            s.queueBytes+=payload.length;
            if(s.queueBytes>16*1024*1024 || s.queue.length>=120) throw Error('Video player initialization timed out');
            s.queue.push(item);
        } else {
            s.muxer.feed(item);
        }
        s.firstFrame=true;
        tcpRetry=0;
        if(video.paused) video.play().catch(()=>{});
    }
    socket.onmessage = event => {
        if (tcpCurrent!==s) return;
        try {
            if (typeof event.data==='string') {
                const msg=JSON.parse(event.data);
                if (typeof msg.clipboard === 'string') { copyDeviceClipboard(msg.clipboard); return; }
                if (msg.error) { tcpFail(s, msg.error, false); return; }
                if ('backlight_off' in msg || 'backlight_error' in msg) {
                    window.dispatchEvent(new CustomEvent('webscrcpy-backlight', {detail: msg}));
                    return;
                }
                if (!msg.media_meta || s.muxer) return;
                const caps=msg.capabilities||{};
                s.canControl = !!caps.can_control;
                const meta=msg.media_meta||{};
                if (meta.warning) showToast(meta.warning, 3000);
                const codec=(meta.video_codec||config.capture.video_codec||'h264').toLowerCase();
                if (!tcpCodecSupported(codec)) { tcpFail(s,'Unsupported stream codec: '+codec,false); return; }
                s.muxer=new JMuxer({
                    node:video,mode:'video',videoCodec:codec==='h265'?'H265':'H264',
                    fps:Number(meta.fps)||Number(config.capture.max_fps)||120,
                    flushingTime:0,maxDelay:60000,clearBuffer:true,
                    onReady:() => {
                        if (tcpCurrent!==s) return;
                        s.ready=true;
                        setControlAvailable(s.canControl);
                        for(const item of s.queue) s.muxer.feed(item);
                        s.queue=[]; s.queueBytes=0;
                        video.play().catch(()=>{});
                    },
                    onUnsupportedCodec: codec => tcpFail(s,'Unsupported video codec: '+codec,false),
                    onError: e => {console.warn('[tcp video]',e);tcpRequestKey(s);}
                });
                if(caps.can_audio) {
                    if(TCPAudio.supported() && String(meta.audio_codec||'opus').trim()==='opus') {
                        s.audio=new TCPAudio(config.av_sync,video);
                    } else showToast('Audio codec is not supported by this browser.',3000);
                }
                return;
            }
            const data=new Uint8Array(event.data);
            if(data.length<10) return;
            const pts=Number(new DataView(data.buffer,data.byteOffset,data.byteLength).getBigUint64(2,false));
            const payload=data.subarray(10);
            if(data[0]===1 && s.muxer) feedVideo(payload,pts);
            else if(data[0]===2 && s.audio) s.audio.feed(payload,pts,!!(data[1]&1));
        } catch(e) { console.error('[tcp]',e); tcpFail(s,e.message); }
    };
    const latency = tcpLatency(config.av_sync);
    s.watchdog=setInterval(()=>{
        if(tcpCurrent!==s) return;
        // Allow all three backend startup attempts (up to 15s each plus backoff).
        if ((!s.firstFrame || !s.ready) && Date.now() - s.opened > 50000) {
            tcpFail(s, 'Video player did not start');
            return;
        }
        s.audio?.catchUp();
        if(s.ready && video.buffered.length) {
            const end=video.buffered.end(video.buffered.length-1);
            const lag=end-video.currentTime;
            const p = latency;
            if (!video.seeking && lag>p.seek) {
                video.playbackRate=1;
                video.currentTime=Math.max(video.buffered.start(video.buffered.length-1),end-p.target);
            } else if (!video.seeking) {
                const rate=lag>p.accelerate?p.rate:1;
                if(video.playbackRate!==rate) video.playbackRate=rate;
            }
        }
    },100);
}
window.addEventListener('pagehide',()=>{
    tcpStopped=true;
    if(tcpReconnect!==null) clearTimeout(tcpReconnect);
    tcpReconnect=null;
    tcpClose();
});
window.addEventListener('pageshow',event=>{
    if(event.persisted){tcpStopped=false;start();}
});
export function controlReady() {
    return controlSocket() !== null;
}

function setControlAvailable(available) {
    document.querySelectorAll('.feature-control').forEach(element => {
        element.hidden = !available;
    });
    window.dispatchEvent(new Event(available ? 'webscrcpy-control-open' : 'webscrcpy-control-closed'));
}

function uhidCreate(id, name, descriptor, vendor = 0x18d1, product = 1) {
    const encoded = new TextEncoder().encode('WebScrcpy ' + name).subarray(0, 255);
    const packet = new Uint8Array(10 + encoded.length + descriptor.length);
    const view = new DataView(packet.buffer);
    packet[0] = 12;
    view.setUint16(1, id);
    view.setUint16(3, vendor);
    view.setUint16(5, product);
    packet[7] = encoded.length;
    packet.set(encoded, 8);
    view.setUint16(8 + encoded.length, descriptor.length);
    packet.set(descriptor, 10 + encoded.length);
    return packet;
}

export function uhidInput(id, report) {
    const packet = new Uint8Array(5 + report.length);
    const view = new DataView(packet.buffer);
    packet[0] = 13;
    view.setUint16(1, id);
    view.setUint16(3, report.length);
    packet.set(report, 5);
    return packet;
}

function uhidDestroy(id) {
    return Uint8Array.of(14, id >> 8, id);
}

// Native scrcpy inject-keycode packet (repeat and metastate default to zero).
export function createKeyPacket(action, keyCode) {
    const packet = new Uint8Array(14);
    const view = new DataView(packet.buffer);
    packet[1] = action;
    view.setUint32(2, keyCode);
    return packet;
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

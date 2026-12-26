'use strict';

const bytes = (...parts) => {
    const data = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
    let offset = 0;
    for (const part of parts) { data.set(part, offset); offset += part.length; }
    return data;
};
const hex = s => Uint8Array.from(s.match(/../g), n => parseInt(n, 16));
const opusMime = 'audio/webm; codecs="opus"';

// One WebM cluster per packet. Absolute timestamps avoid signed block timecode rollover.
function element(id, ...body) {
    const data = bytes(...body);
    const n = data.length;
    const size = n < 127 ? [128 + n] : [64 + (n >> 8), n & 255];
    return bytes(hex(id), size, data);
}

function opusHeader(head) {
    const webm = element('1a45dfa3', hex('4286810142f7810142f2810442f381084282847765626d4287810442858102'));
    const info = element('1549a966', hex('2ad7b1830f42404d808257535741825753'));
    const track = element('ae', hex('d7810173c581018381028686415f4f505553'),
        element('63a2', head), hex('56aa83632ea056bb8404c4b400'),
        element('e1', hex('b584473b80009f81'), [head[9]]));
    return bytes(webm, hex('1853806701ffffffffffffff'), info, element('1654ae6b', track));
}

function sound(node, mute) {
    const source = new MediaSource();
    const url = URL.createObjectURL(source);
    const queue = [];
    let buffer, origin;
    function drain() {
        if (source.readyState !== 'open' || !queue.length || buffer?.updating) return;
        try {
            if (!buffer) {
                buffer = source.addSourceBuffer(opusMime);
                buffer.onupdateend = drain;
                buffer.onerror = mute;
            }
            if (buffer.buffered.length && node.currentTime - buffer.buffered.start(0) > 25)
                buffer.remove(0, node.currentTime - 5);
            else buffer.appendBuffer(queue.shift());
        } catch { mute(); }
    }
    source.onsourceopen = drain;
    node.src = url;
    node.play().catch(() => {});
    return {
        feed(data, pts, config) {
            if (config) queue.push(opusHeader(data));
            else {
                origin ??= pts;
                const time = new DataView(new ArrayBuffer(4));
                time.setUint32(0, Math.max(0, Math.round((pts - origin) / 1000)));
                queue.push(element('1f43b675', element('e7', new Uint8Array(time.buffer)),
                    element('a3', [129,0,0,128], data)));
            }
            if (queue.length > 200) throw Error('Opus');
            drain();
        },
        stop() {
            source.onsourceopen = null;
            if (buffer) buffer.onupdateend = buffer.onerror = null;
            buffer = null;
            URL.revokeObjectURL(url);
            node.removeAttribute('src');
            node.load();
        }
    };
}

function player(options, failed) {
    const audio = $('audio');
    let mux, voice, last, dimensions, pending, config;
    const fps = +options.fps || 120, nominal = 1000 / fps;
    function reset() {
        mux?.destroy();
        last = config = null;
        pending = [];
        const next = new JMuxer({
            node: video, mode: 'video', videoCodec: options.codec.toUpperCase(),
            fps, flushingTime: 0, maxDelay: 350,
            onReady() {
                if (mux !== next || !pending) return;
                for (const packet of pending) mux.feed(packet);
                pending = null;
            },
            onError: failed, onUnsupportedCodec: failed
        });
        mux = next;
        video.play().catch(() => {});
    }
    function mute() {
        voice?.stop();
        voice = null;
        notice(t('音频不可用','Audio unavailable'));
    }
    reset();
    if (options.audio) {
        try { voice = sound(audio,mute); } catch { mute(); }
    }
    function lag(node) {
        const b = node.buffered;
        return b.length ? b.end(b.length - 1) - node.currentTime : 0;
    }
    function tune(node, delta) {
        if (delta > .16 && !node.seeking) node.currentTime += delta;
        const rate = delta > .05 ? 1.06 : delta < -.04 ? .96 : 1;
        if (node.playbackRate !== rate) node.playbackRate = rate;
    }
    const tick = setInterval(() => {
        // Drain fragments even if the last frame arrived while MSE was updating.
        if (!pending && mux.bufferControllers) mux.releaseBuffer();
        const v = lag(video), a = voice ? lag(audio) : 0;
        const delay = options.sync && voice ? Math.min(.16, Math.max(v,a)) : .04;
        tune(video,v-delay);
        if (voice) tune(audio,a-delay);
    }, 40);
    return {
        feed(raw) {
            const view = new DataView(raw);
            const type = view.getUint8(0);
            if (type === 4) return mute();
            if (type === 0) {
                const size = view.getUint32(1) + 'x' + view.getUint32(5);
                if (dimensions && size !== dimensions) reset();
                dimensions = size;
                return;
            }
            const flags = view.getUint8(1), data = new Uint8Array(raw, 9);
            const pts = (view.getUint32(1) & 0x1fffffff) * 4294967296 + view.getUint32(5);
            if (type === 2) {
                try { voice?.feed(data, pts, flags & 64); } catch { mute(); }
                return;
            }
            if (flags & 64) { config = config ? bytes(config, data) : data; return; }
            if (last === null && !(flags & 32)) return;
            const dt = (pts - last) / 1000;
            const packet = {
                video: config ? bytes(config, data) : data, isLastVideoFrameComplete: true,
                duration: Math.max(1, Math.round(last !== null && dt > 0 && dt < Math.max(150, 4*nominal) ? dt : nominal))
            };
            config = null;
            last = pts;
            if (!pending) mux.feed(packet);
            else if (pending.length < 120) pending.push(packet);
            else failed();
        },
        stop() {
            clearInterval(tick);
            mux.destroy();
            mux = null;
            voice?.stop();
            video.replaceChildren();
            video.removeAttribute('src');
            video.load();
        }
    };
}

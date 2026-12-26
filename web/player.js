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
    const n = body.reduce((sum, part) => sum + part.length, 0);
    const size = n < 127 ? [128 + n] : [64 + (n >> 8), n & 255];
    return bytes(hex(id), size, ...body);
}

function opusHeader(head) {
    const webm = element('1a45dfa3', hex('4286810142f7810142f2810442f381084282847765626d4287810442858102'));
    const info = element('1549a966', hex('2ad7b1830f42404d808257535741825753'));
    const track = element('ae', hex('d7810173c581018381028686415f4f505553'),
        element('63a2', head), hex('56aa83632ea056bb8404c4b400'),
        element('e1', hex('b584473b80009f81'), [head[9]]));
    return bytes(webm, hex('1853806701ffffffffffffff'), info, element('1654ae6b', track));
}

// Cluster + absolute timecode + SimpleBlock. Two-byte EBML sizes keep offsets fixed.
const cluster = hex('1f43b6754000e78400000000a3400081000080');
function opusPacket(data, ms) {
    const packet = new Uint8Array(cluster.length + data.length);
    const view = new DataView(packet.buffer);
    packet.set(cluster);
    view.setUint16(4, 0x4000 + packet.length - 6);
    view.setUint32(8, ms);
    view.setUint16(13, 0x4000 + data.length + 4);
    packet.set(data, cluster.length);
    return packet;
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
            else buffer.appendBuffer(queue.length === 1 ? queue.pop() : bytes(...queue.splice(0)));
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
                queue.push(opusPacket(data, Math.max(0, Math.round((pts - origin) / 1000))));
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
    let mux, voice, last, dimensions, pending, config, remainder, buffer;
    const fps = +options.fps || 120, nominal = 1000 / fps;
    let arrival, jitter, interval;
    function append(packet) {
        mux.feed(packet);
        // JMuxer creates the buffer lazily. Flush the tail even if the screen goes idle.
        if (!buffer && mux?.bufferControllers?.video) {
            buffer = mux.bufferControllers.video.sourceBuffer;
            buffer.onupdateend = () => mux.releaseBuffer();
        }
    }
    function destroy() {
        if (buffer) buffer.onupdateend = null;
        buffer = null;
        mux?.destroy();
        mux = null;
    }
    function reset() {
        destroy();
        remainder = jitter = interval = 0;
        last = config = null;
        pending = [];
        const next = new JMuxer({
            node: video, mode: 'video', videoCodec: options.codec.toUpperCase(),
            fps, flushingTime: 0, maxDelay: Infinity,
            onReady() {
                if (mux !== next || !pending) return;
                for (const packet of pending) append(packet);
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
    function tune(node, delta, liveVideo = false) {
        if (node.seeking) return;
        let rate = 1;
        if (delta > .16) {
            const b = node.buffered;
            node.currentTime = Math.max(b.start(b.length - 1), node.currentTime + delta);
        } else if (delta > .04 || (delta > .025 && node.playbackRate > 1)) {
            rate = node === video ? 1.12 : 1.06;
        } else if (liveVideo) {
            // Rebuild a small jitter reserve without pausing or seeking.
            if (delta < (node.playbackRate < 1 ? .025 : .01)) rate = .96;
        } else if (delta < -.04) rate = .96;
        if (node.playbackRate !== rate) node.playbackRate = rate;
    }
    const tick = setInterval(() => {
        const v = lag(video), a = voice ? lag(audio) : 0;
        const sync = options.sync && voice;
        const delay = sync ? Math.min(.16, Math.max(v,a)) : .04;
        // At low FPS, sample near the middle of a frame instead of chasing each sawtooth.
        const phase = !sync && interval && v > 0 && v < .16
            ? Math.min(performance.now()-arrival,interval) - interval * .4 : 0;
        tune(video,v-delay+(sync ? 0 : phase-jitter)/1000,!sync);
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
            // Keep a short reserve for late packets, ignoring idle screen gaps.
            const now = performance.now();
            if (last !== null && dt > 0 && dt < 150) {
                jitter = Math.max(jitter * Math.exp(-dt/3000), Math.min(30, now-arrival-dt-4));
            } else jitter = 0;
            interval = last !== null && dt > 25 && dt <= 100 ? dt : 0;
            arrival = now;
            // JMuxer consumes integer milliseconds. Carry fractions across frames.
            const span = last !== null && dt > 0 && dt < Math.max(150, 4*nominal) ? dt : nominal;
            const duration = Math.max(1, Math.round(span + remainder));
            remainder = Math.max(-.5, span + remainder - duration);
            const packet = {
                video: config ? bytes(config, data) : data, isLastVideoFrameComplete: true,
                duration
            };
            config = null;
            last = pts;
            if (!pending) append(packet);
            else if (pending.length < 120) pending.push(packet);
            else failed();
        },
        stop() {
            clearInterval(tick);
            destroy();
            voice?.stop();
            video.replaceChildren();
            video.removeAttribute('src');
            video.load();
        }
    };
}

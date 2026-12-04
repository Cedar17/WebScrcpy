// Shared bounded-latency playback policy, independent of the transport.
export function latencyPolicy(matchAudio) {
    return matchAudio
        ? {target: 0.18, accelerate: 0.3, seek: 0.65, rate: 1.1}
        : {target: 0.08, accelerate: 0.15, seek: 0.35, rate: 1.15};
}

export function bufferLag(media) {
    const buffered = media.buffered;
    return buffered.length ? buffered.end(buffered.length - 1) - media.currentTime : null;
}

export function catchUp(media, policy, target = policy.target) {
    const lag = bufferLag(media);
    if (media.seeking || lag === null) return;
    if (lag > target + policy.seek - policy.target) {
        media.playbackRate = 1;
        media.currentTime = Math.max(
            media.buffered.start(media.buffered.length - 1),
            media.buffered.end(media.buffered.length - 1) - target,
        );
    } else {
        const rate = lag > target + policy.accelerate - policy.target ? policy.rate : 1;
        if (media.playbackRate !== rate) media.playbackRate = rate;
    }
}

export function codecSupported(codec) {
    if (codec === 'h265')
        return ['hvc1.1.6.L93.B0', 'hev1.1.6.L93.B0', 'hvc1.1.6.L153.B0'].some((c) =>
            MediaSource.isTypeSupported('video/mp4; codecs="' + c + '"'),
        );
    return ['avc1.640033', 'avc1.42E01E', 'avc1.4D401E'].some((c) =>
        MediaSource.isTypeSupported('video/mp4; codecs="' + c + '"'),
    );
}

export class VideoPlayer {
    constructor(video, meta, config, callbacks) {
        if (
            !Number.isFinite(meta.fps) ||
            meta.fps <= 0 ||
            !Number.isSafeInteger(meta.max_video_packet_bytes) ||
            meta.max_video_packet_bytes <= 0
        ) {
            throw new Error('Invalid video metadata');
        }
        this.video = video;
        this.config = config;
        this.fps = meta.fps;
        this.queueLimit = meta.max_video_packet_bytes * 2;
        this.queue = [];
        this.queueBytes = 0;
        this.lastPTS = null;
        this.lastArrival = null;
        this.firstFrame = false;
        this.ready = false;
        this.closed = false;
        this.muxer = new JMuxer({
            node: video,
            mode: 'video',
            videoCodec: meta.video_codec === 'h265' ? 'H265' : 'H264',
            fps: this.fps,
            flushingTime: 0,
            maxDelay: 60000,
            clearBuffer: true,
            onReady: () => {
                if (this.closed) return;
                this.ready = true;
                for (const item of this.queue) this.muxer.feed(item);
                this.queue = [];
                this.queueBytes = 0;
                callbacks.ready();
                video.play().catch(() => {});
            },
            onUnsupportedCodec: callbacks.unsupported,
            onError: (error) => {
                console.warn('[video]', error);
                callbacks.error();
            },
        });
    }

    feed(payload, pts) {
        if (this.closed) return;
        const arrival = performance.now();
        const stamp = this.config.use_local_timestamp ? arrival * 1000 : pts;
        const nominal = 1000 / this.fps;
        let duration = this.lastPTS === null ? nominal : (stamp - this.lastPTS) / 1000;
        const idle = this.lastArrival === null ? 0 : arrival - this.lastArrival;
        this.lastPTS = stamp;
        this.lastArrival = arrival;
        // Do not turn a static screen's long timestamp gap into buffered video.
        if (
            duration <= 0 ||
            duration > Math.max(120, 4 * nominal) ||
            idle > Math.max(120, 4 * nominal)
        ) {
            duration = nominal;
        }
        duration = Math.min(
            duration,
            this.config.av_sync ? Math.max(120, nominal) : Math.max(40, 2 * nominal),
        );
        const item = {
            video: payload,
            duration: Math.max(1, Math.round(duration)),
            isLastVideoFrameComplete: true,
        };
        if (this.ready) this.muxer.feed(item);
        else {
            this.queueBytes += payload.length;
            if (this.queueBytes > this.queueLimit || this.queue.length >= 120) {
                throw new Error('Video player initialization timed out');
            }
            this.queue.push(item);
        }
        this.firstFrame = true;
        if (this.video.paused) this.video.play().catch(() => {});
    }

    catchUp(policy) {
        if (this.ready && !this.closed) catchUp(this.video, policy);
    }

    destroy() {
        this.closed = true;
        this.muxer.destroy();
        this.queue = [];
        this.queueBytes = 0;
    }
}

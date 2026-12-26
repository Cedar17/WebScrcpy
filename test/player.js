'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
let mux, tick, total, releases;
class JMuxer {
    constructor(options) {
        this.options = options;
        mux = this;
        total = releases = 0;
    }
    feed(packet) {
        this.bufferControllers ??= {video: {sourceBuffer: {}}};
        assert.ok(Number.isInteger(packet.duration) && packet.duration > 0);
        total += packet.duration;
    }
    releaseBuffer() { releases++; }
    destroy() { assert.ok(!this.bufferControllers?.video.sourceBuffer.onupdateend); }
}
const video = {
    play: async () => {}, replaceChildren() {}, removeAttribute() {}, load() {},
    currentTime: 0, playbackRate: 1, buffered: {length: 1, start: () => 0, end: () => 1}
};
let now = 0;
const context = {performance: {now: () => now}, JMuxer, video, $: () => null, setInterval(fn) { tick = fn; }, clearInterval() {}};
vm.runInNewContext(fs.readFileSync(__dirname + '/../web/player.js','utf8'), context);
function packet(us, flags = 0, type = 1) {
    const raw = new ArrayBuffer(10);
    const view = new DataView(raw);
    view.setUint8(0,type);
    view.setBigUint64(1,BigInt(us) | (BigInt(flags) << 56n));
    return raw;
}
for (const fps of [24,30,59.94,60,90,120]) {
    const player = context.player({fps:120, codec:'h264'},assert.fail);
    player.feed(packet(1,0,0));
    player.feed(packet(0,32));
    assert.equal(total,0);
    mux.options.onReady();
    assert.equal(mux.options.maxDelay,Infinity);
    for (let i = 1; i <= 6000; i++) {
        const pts = Math.round(i*1e6/fps);
        player.feed(packet(pts));
        assert.ok(Math.abs(total - 1000/120 - pts/1000) <= .501);
    }
    const before = total;
    player.feed(packet(1e9));
    assert.ok([8,9].includes(total-before));
    mux.bufferControllers.video.sourceBuffer.onupdateend();
    assert.equal(releases,1);
    video.currentTime = .85;
    tick();
    assert.ok(video.playbackRate > 1);
    video.currentTime = .7;
    tick();
    assert.equal(video.currentTime,.96);
    assert.equal(video.playbackRate,1);
    player.feed(packet(2,0,0));
    mux.options.onReady();
    player.feed(packet(1e9));
    assert.equal(total,0);
    player.feed(packet(1e9,32));
    assert.equal(total,8);
    player.stop();
}
// The same buffer depth needs more reserve after a late frame.
const live = context.player({fps:60, codec:'h265'},assert.fail);
mux.options.onReady();
live.feed(packet(0,32));
video.currentTime = .93;
tick();
assert.equal(video.playbackRate,1);
now = 47;
live.feed(packet(16667));
tick();
assert.equal(video.playbackRate,.96);
now += 2000;
live.feed(packet(2016667));
tick();
assert.equal(video.playbackRate,1);
live.stop();

// A busy audio SourceBuffer should drain a burst on the next updateend.
const writes = [];
const sb = {buffered: {length:0}, appendBuffer(data) { writes.push(data); this.updating = true; }};
context.MediaSource = class { readyState = 'open'; addSourceBuffer() { return sb; } };
context.URL = {createObjectURL:()=>'', revokeObjectURL() {}};
const voice = context.sound(video, assert.fail);
const opus = new Uint8Array(200);
for (let i=0; i<5; i++) voice.feed(opus, i*20000, false);
assert.equal(writes.length,1);
sb.updating = false;
sb.onupdateend();
assert.equal(writes.length,2);
assert.equal(writes[1].length,4*writes[0].length);
assert.equal(new DataView(writes[1].buffer).getUint32(8),20);
voice.stop();

// A 40 ms poll sees different points in the frame interval at low frame rates.
for (const fps of [15,24,30,60,120]) {
    const stream = context.player({fps:120, codec:'h265'},assert.fail);
    mux.options.onReady();
    video.currentTime = 0;
    video.playbackRate = 1;
    video.buffered.end = () => total/1000;
    let i = 0, changes = 0;
    for (now = 0; now < 12000; now++) {
        video.currentTime = Math.min(total/1000, video.currentTime + video.playbackRate/1000);
        if (now >= i*1000/fps) {
            stream.feed(packet(Math.round(i*1e6/fps),i ? 0 : 32));
            i++;
        }
        if (now%40 === 0) {
            const previous = video.playbackRate;
            tick();
            if (previous !== video.playbackRate) changes++;
        }
    }
    assert.ok(changes <= 4, fps + ' FPS: ' + changes + ' rate switches');
    assert.equal(video.playbackRate,1);
    stream.stop();
}

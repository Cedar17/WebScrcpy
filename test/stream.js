'use strict';

// Run from out/ after extracting JMuxer. Requires FFmpeg with libx264 and libx265.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const {execFileSync} = require('node:child_process');
const Mux = require('../out/assets/mux.js');
function ffmpeg(args,input) {
    return execFileSync('ffmpeg',['-v','error',...args],{input,maxBuffer:32<<20});
}
for (const codec of ['h265','h264']) for (const [size,fps] of [
    ['640x360',60], ['1080x2400',60], ['1280x720',120], ['720x1280',30]
]) {
    const hevc = codec === 'h265';
    const encoder = hevc ? 'x265' : 'x264';
    const data = ffmpeg(['-f','lavfi','-i',`testsrc2=size=${size}:rate=${fps}`,'-frames:v','120',
        '-c:v','lib'+encoder,'-preset','ultrafast','-tune','zerolatency','-b:v','4M',
        '-'+encoder+'-params','aud=1:keyint=60'+(hevc?':pools=1:log-level=error':''),
        '-f',hevc?'hevc':'h264','pipe:1']);
    const aud = Buffer.from([0,0,0,1,hevc?70:9]);
    const frames = [];
    for (let i=data.indexOf(aud); i>=0;) {
        const next = data.indexOf(aud,i+5);
        frames.push(data.subarray(i,next<0?data.length:next));
        i = next;
    }
    console.log(codec,size,fps,'frames',frames.length);
    assert.equal(frames.length,120);
    const chunks = [];
    let ready;
    const context = {performance, setInterval, clearInterval, $:()=>null,
        video:{play:async()=>{},replaceChildren(){},removeAttribute(){},load(){}},
        JMuxer:class extends Mux {
            constructor(opts) {
                super({...opts,onData:data=>chunks.push(Buffer.from(data))});
                ready = opts.onReady;
            }
        }};
    vm.runInNewContext(fs.readFileSync('../web/player.js','utf8'),context);
    const player = context.player({codec,fps:120},assert.fail);
    ready();
    for (const [i,frame] of frames.entries()) {
        const raw = new Uint8Array(9+frame.length);
        raw[0] = 1;
        new DataView(raw.buffer).setBigUint64(1,BigInt(Math.round(i*1e6/fps) + (i>=45 ? 3000000 : 0)) | (i%60?0n:1n<<61n));
        raw.set(frame,9);
        const before = chunks.length;
        player.feed(raw.buffer);
        assert.ok(chunks.length > before, codec + ' stalled on frame ' + i);
    }
    player.stop();
    const mp4 = Buffer.concat(chunks);
    console.log(codec,'MP4 bytes',mp4.length);
    const decoded = ffmpeg(['-i','pipe:0','-vsync','0','-f','framemd5','pipe:1'],mp4);
    const hashes = output => output.toString().split('\n').filter(line=>line.startsWith('0,'))
        .map(line=>line.split(',').pop().trim());
    const original = ffmpeg(['-i','pipe:0','-vsync','0','-f','framemd5','pipe:1'],data);
    assert.deepEqual(hashes(decoded),hashes(original));
    const count = hashes(decoded).length;
    console.log(codec,'decoded',count);
    assert.equal(count,120);
}
// Remux actual Opus packets including small silence packets, then decode the WebM.
const ogg = ffmpeg(['-f','lavfi','-i','anullsrc=r=48000:cl=stereo','-t','1','-c:a','libopus','-f','ogg','pipe:1']);
const packets = [];
for (let i=0; i<ogg.length;) {
    const sizes = ogg.subarray(i+27,i+27+ogg[i+26]);
    i += 27+sizes.length;
    for (const size of sizes) {
        assert.ok(size < 255);
        packets.push(ogg.subarray(i,i+size));
        i += size;
    }
}
const audio = {};
vm.runInNewContext(fs.readFileSync('../web/player.js','utf8'),audio);
const webm = Buffer.concat([audio.opusHeader(packets[0]),
    ...packets.slice(2).map((p,i)=>audio.opusPacket(p,i*20))]);
const pcm = ffmpeg(['-xerror','-i','pipe:0','-f','s16le','pipe:1'],webm);
console.log('Opus decoded samples',pcm.length/4);
const preSkip = packets[0].readUInt16LE(10);
assert.equal(pcm.length/4,(packets.length-2)*960-preSkip);

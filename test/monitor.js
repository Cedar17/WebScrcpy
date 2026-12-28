'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const app = fs.readFileSync(__dirname+'/../web/app.js','utf8');
let tick, frame, now=0, interruptions=0;
const video = {readyState:4, buffered:{length:1,start:()=>0,end:()=>2},
    requestVideoFrameCallback(fn){frame=fn;return 1;}, cancelVideoFrameCallback(){frame=null;}};
const stats = {hidden:true};
const context = {video, document:{hidden:false}, $:()=>stats, performance:{now:()=>now},
    setInterval(fn){tick=fn;}, clearInterval(){tick=null;}, WebSocket:{OPEN:1}, failures:0};
vm.runInNewContext(app.slice(app.indexOf('function monitor('),app.indexOf('function start(')),context);
const current = {ws:{readyState:1,send(){}},interrupt(){interruptions++;}};
const stop = context.monitor(current,{});
function advance(seconds,packets,reply=true) {
    for(let i=0;i<seconds;i++) {
        now+=1000;
        current.packets=packets;
        tick();
        if(reply) current.pong();
    }
}
frame();
advance(30,0);
context.document.hidden=true;
advance(10,30);
context.document.hidden=false;
advance(3,30);
assert.equal(video.currentTime,1.96);
frame();
advance(6,30);
assert.equal(interruptions,0);
advance(1,30);
assert.equal(interruptions,1);
stop();
assert.equal(frame,null);
assert.equal(tick,null);
current.nextPing=0;
const disconnect = context.monitor(current,{});
advance(22,0,false);
assert.equal(interruptions,2);
disconnect();

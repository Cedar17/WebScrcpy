const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

test('pointer input preserves distinct contacts and never sends MOVE after UP', () => {
    const listeners = new Map(), windowEvents = new Map(), frames = new Map(), packets = [];
    let sequence = 0;
    const remoteVideo = {
        videoWidth: 1080, videoHeight: 2400,
        addEventListener: (type, fn) => listeners.set(type, fn),
        setPointerCapture() {}, hasPointerCapture: () => false, releasePointerCapture() {}
    };
    const window = {isUHIDMouseEnabled: false, addEventListener: (type, fn) => windowEvents.set(type, fn)};
    vm.runInNewContext(fs.readFileSync('public/static/capabilities/touch.js', 'utf8'), {
        remoteVideo, window, document: {}, controlReady: () => true,
        updateVideoCache() {}, getScreenCoordinates: (x, y) => ({x, y}),
        sendControlMessage: packet => { packets.push(new DataView(packet)); return true; },
        requestAnimationFrame: fn => { frames.set(++sequence, fn); return sequence; },
        cancelAnimationFrame: id => frames.delete(id)
    });
    const emit = (type, id, pointerType = 'touch', x = 100) =>
        listeners.get(type)({type, pointerId: id, pointerType, clientX: x, clientY: 200,
            pressure: 0.5, button: 0, buttons: 1, preventDefault() {}});
    const flush = () => { for (const fn of frames.values()) fn(); frames.clear(); };
    emit('pointerdown', 11);
    emit('pointerdown', 21);
    emit('pointermove', 11, 'touch', 300);
    emit('pointerup', 11);
    emit('pointermove', 21, 'touch', 400);
    flush();
    emit('pointercancel', 21);
    assert.deepEqual(packets.map(p => [p.getUint8(1), Number(p.getBigUint64(2))]),
        [[0, 11], [0, 21], [1, 11], [2, 21], [1, 21]]);
    assert.equal(packets[3].getUint32(10), 400);
    window.isUHIDMouseEnabled = true;
    emit('pointerdown', 1, 'mouse');
    assert.equal(packets.length, 5);
    emit('pointerdown', 31);
    emit('pointermove', 31);
    windowEvents.get('webscrcpy-control-closed')();
    flush();
    assert.equal(packets.length, 6);
});

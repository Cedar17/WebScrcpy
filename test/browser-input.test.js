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

test('UHID keyboard shares the HID mapping and releases virtual keys on lost capture', () => {
    const windowEvents = new Map(), reports = [];
    function element() {
        const classes = new Set();
        const listeners = new Map();
        return {
            children: [], style: {},
            classList: {
                add: name => classes.add(name),
                remove: (...names) => names.forEach(name => classes.delete(name)),
                contains: name => classes.has(name)
            },
            addEventListener: (type, fn) => listeners.set(type, fn),
            emit: type => listeners.get(type)({pointerId: 1, preventDefault() {}}),
            appendChild(child) { this.children.push(child); },
            setPointerCapture() {},
            querySelectorAll: () => []
        };
    }
    const toggle = element(), body = element();
    const window = {addEventListener: (type, fn) => windowEvents.set(type, fn)};
    vm.runInNewContext(fs.readFileSync('public/static/capabilities/uhid_keyboard.js', 'utf8'), {
        window, document: {body, getElementById: () => toggle, createElement: element},
        createUHIDDevice: () => true, destroyUHIDDevice() {},
        uhidInput: (id, report) => { assert.equal(id, 1); return Array.from(report); },
        sendControlMessage: report => reports.push(report)
    });
    toggle.emit('click');
    const rows = body.children[0].children[1];
    const key = rows.children[2].children.find(button => button.textContent === 'a');
    key.emit('pointerdown');
    key.emit('lostpointercapture');
    for (const type of ['keydown', 'keyup']) {
        windowEvents.get(type)({type, code: 'KeyA', preventDefault() {}});
    }
    assert.deepEqual(reports.map(report => report[2]), [4, 0, 4, 0]);
    windowEvents.get('webscrcpy-control-closed')();
    assert.equal(toggle.classList.contains('active'), false);
});

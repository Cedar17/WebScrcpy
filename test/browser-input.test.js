const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

async function runModule(path, globals, imports, dependencies = {}) {
    const context = vm.createContext(globals);
    const module = new vm.SourceTextModule(fs.readFileSync(path, 'utf8'), {context});
    await module.link((specifier) => {
        if (specifier === '../control.js' && !imports[specifier]) {
            return new vm.SourceTextModule(fs.readFileSync('public/static/control.js', 'utf8'), {
                context,
            });
        }
        const bindings = imports[specifier];
        assert.ok(bindings, specifier);
        const dependency = new vm.SyntheticModule(
            Object.keys(bindings),
            function () {
                for (const [name, value] of Object.entries(bindings)) this.setExport(name, value);
            },
            {context},
        );
        dependencies[specifier] = dependency;
        return dependency;
    });
    await module.evaluate();
    return module.namespace;
}

test('PIN keypad and keyboard can retry after failure', async () => {
    const listeners = new Map(),
        requests = [];
    const controls = {};
    const pin = {value: '', focus() {}, setAttribute() {}};
    const button = {dataset: {}, classList: {toggle() {}}};
    let submission, finishRequest, destination;
    const form = {
        requestSubmit() {
            submission = listeners.get('unlockForm:submit')({preventDefault() {}});
        },
    };
    const elements = {
        unlockForm: form,
        pin,
        pinControls: controls,
        pinKeypad: {},
        unlockButton: button,
    };
    for (const [id, element] of Object.entries(elements)) {
        element.addEventListener = (type, listener) => listeners.set(id + ':' + type, listener);
    }
    await runModule(
        'public/static/unlock.js',
        {
            document: {getElementById: (id) => elements[id]},
            fetch: (_, options) => {
                requests.push(JSON.parse(options.body).pin);
                return new Promise((resolve) => {
                    finishRequest = resolve;
                });
            },
            location: {
                replace: (url) => {
                    destination = url;
                },
            },
        },
        {'./i18n.js': {i18n: {t: (key) => key}}},
    );

    const tap = (key) =>
        listeners.get('pinKeypad:click')({
            detail: 1,
            target: {closest: () => ({dataset: {key}})},
        });
    tap('1');
    tap('backspace');
    for (const digit of '012345') tap(digit);
    assert.deepEqual(requests, ['012345']);
    assert.equal(controls.disabled, true);
    tap('6');
    finishRequest({ok: true, json: () => ({result: 'failed'})});
    await submission;
    assert.equal(button.textContent, 'unlock_failed');
    assert.equal(controls.disabled, false);
    assert.equal(pin.value, '');

    pin.value = '1a23456';
    listeners.get('pin:input')();
    assert.deepEqual(requests, ['012345', '123456']);
    finishRequest({ok: true, json: () => ({result: 'success'})});
    await submission;
    assert.equal(destination, '/');
});

test('pointer input preserves distinct contacts and never sends MOVE after UP', async () => {
    const listeners = new Map(),
        windowEvents = new Map(),
        frames = new Map(),
        packets = [];
    let sequence = 0;
    const remoteVideo = {
        videoWidth: 1080,
        videoHeight: 2400,
        addEventListener: (type, fn) => listeners.set(type, fn),
        setPointerCapture() {},
        hasPointerCapture: () => false,
        releasePointerCapture() {},
    };
    const window = {addEventListener: (type, fn) => windowEvents.set(type, fn)};
    const dependencies = {};
    await runModule(
        'public/static/capabilities/touch.js',
        {
            window,
            document: {},
            requestAnimationFrame: (fn) => {
                frames.set(++sequence, fn);
                return sequence;
            },
            cancelAnimationFrame: (id) => frames.delete(id),
        },
        {
            '../viewport.js': {
                remoteVideo,
                getScreenCoordinates: (x, y) => ({x, y}),
                videoGeometry: () => ({}),
            },
            '../connect.js': {
                controlReady: () => true,
                sendControlMessage: (packet) => {
                    packets.push(new DataView(packet.buffer));
                    return true;
                },
            },
            './uhid_mouse.js': {isUHIDMouseEnabled: false},
        },
        dependencies,
    );
    const emit = (type, id, pointerType = 'touch', x = 100) =>
        listeners.get(type)({
            type,
            pointerId: id,
            pointerType,
            clientX: x,
            clientY: 200,
            pressure: 0.5,
            button: 0,
            buttons: 1,
            preventDefault() {},
        });
    const flush = () => {
        for (const fn of frames.values()) fn();
        frames.clear();
    };
    emit('pointerdown', 11);
    emit('pointerdown', 21);
    emit('pointermove', 11, 'touch', 300);
    emit('pointerup', 11);
    emit('pointermove', 21, 'touch', 400);
    flush();
    emit('pointercancel', 21);
    assert.deepEqual(
        packets.map((p) => [p.getUint8(1), Number(p.getBigUint64(2))]),
        [
            [0, 11],
            [0, 21],
            [1, 11],
            [2, 21],
            [1, 21],
        ],
    );
    assert.equal(packets[3].getUint32(10), 400);
    dependencies['./uhid_mouse.js'].setExport('isUHIDMouseEnabled', true);
    emit('pointerdown', 1, 'mouse');
    assert.equal(packets.length, 5);
    emit('pointerdown', 31);
    emit('pointermove', 31);
    windowEvents.get('webscrcpy-control-closed')();
    flush();
    assert.equal(packets.length, 6);
});

test('UHID keyboard shares the HID mapping and releases virtual keys on lost capture', async () => {
    const windowEvents = new Map(),
        reports = [];
    function element() {
        const classes = new Set();
        const listeners = new Map();
        return {
            children: [],
            style: {},
            dataset: {},
            classList: {
                add: (name) => classes.add(name),
                remove: (...names) => names.forEach((name) => classes.delete(name)),
                contains: (name) => classes.has(name),
                toggle: (name, on) => (on ? classes.add(name) : classes.delete(name)),
            },
            addEventListener: (type, fn) => listeners.set(type, fn),
            emit: (type) => listeners.get(type)({pointerId: 1, preventDefault() {}}),
            appendChild(child) {
                this.children.push(child);
            },
            setPointerCapture() {},
            querySelectorAll(selector) {
                return this.children.flatMap((child) => {
                    const matches =
                        selector === `[data-modifier="${child.dataset.modifier}"]` ||
                        (selector === '.vk-locked, .vk-down' &&
                            (child.classList.contains('vk-locked') ||
                                child.classList.contains('vk-down')));
                    return [...(matches ? [child] : []), ...child.querySelectorAll(selector)];
                });
            },
        };
    }
    const toggle = element(),
        body = element();
    const window = {addEventListener: (type, fn) => windowEvents.set(type, fn), dispatchEvent() {}};
    const keyboard = await runModule(
        'public/static/capabilities/uhid_keyboard.js',
        {
            window,
            Event: class {},
            document: {body, getElementById: () => toggle, createElement: element},
        },
        {
            '../connect.js': {
                createUHIDDevice: () => true,
                destroyUHIDDevice() {},
                sendControlMessage: (report) => reports.push(report),
            },
            '../viewport.js': {videoContainer: body},
            '../control.js': {
                uhidInput: (id, report) => {
                    assert.equal(id, 1);
                    return Array.from(report);
                },
            },
        },
    );
    toggle.emit('click');
    const rows = body.children[0].children[1];
    const key = rows.children[2].children.find((button) => button.textContent === 'a');
    key.emit('pointerdown');
    key.emit('lostpointercapture');
    for (const type of ['keydown', 'keyup']) {
        keyboard.handleUHIDKey({type, code: 'KeyA', preventDefault() {}});
    }
    assert.deepEqual(
        reports.map((report) => report[2]),
        [4, 0, 4, 0],
    );
    const shifts = rows.children[3].children.filter((key) => key.dataset.modifier === 2);
    assert.equal(shifts.length, 2);
    shifts[0].emit('pointerdown');
    assert.ok(shifts.every((key) => key.classList.contains('vk-locked')));
    shifts[1].emit('pointerdown');
    assert.ok(shifts.every((key) => !key.classList.contains('vk-locked')));
    windowEvents.get('webscrcpy-control-closed')();
    assert.equal(toggle.classList.contains('active'), false);
});

test('UHID mouse preserves excess movement and releases on pointer-lock loss', async () => {
    const videoEvents = new Map(),
        documentEvents = new Map(),
        frames = new Map(),
        reports = [];
    const buttonEvents = new Map();
    let id = 0,
        destroyed = 0;
    const remoteVideo = {addEventListener: (type, fn) => videoEvents.set(type, fn)};
    const toggle = {
        classList: {add() {}, remove() {}},
        setAttribute() {},
        addEventListener: (type, fn) => buttonEvents.set(type, fn),
    };
    const document = {
        getElementById: () => toggle,
        addEventListener: (type, fn) => documentEvents.set(type, fn),
    };
    const mouse = await runModule(
        'public/static/capabilities/uhid_mouse.js',
        {
            document,
            window: {addEventListener() {}},
            requestAnimationFrame: (fn) => {
                frames.set(++id, fn);
                return id;
            },
            cancelAnimationFrame: (id) => frames.delete(id),
        },
        {
            '../connect.js': {
                createUHIDDevice: () => true,
                destroyUHIDDevice: () => {
                    destroyed++;
                },
                sendControlMessage: (report) => {
                    reports.push(Array.from(report));
                    return true;
                },
            },
            '../control.js': {uhidInput: (_, report) => report},
            '../viewport.js': {
                remoteVideo,
                requestPointerLock: async () => {
                    document.pointerLockElement = remoteVideo;
                },
                exitPointerLock: () => {
                    document.pointerLockElement = null;
                },
            },
        },
    );
    buttonEvents.get('click')();
    assert.equal(mouse.isUHIDMouseEnabled, true);
    videoEvents.get('mousemove')({movementX: 300, movementY: 0});
    while (frames.size) {
        const [key, fn] = frames.entries().next().value;
        frames.delete(key);
        fn();
    }
    assert.deepEqual(
        reports.map((report) => report[1]),
        [127, 127, 46],
    );
    document.pointerLockElement = null;
    documentEvents.get('pointerlockchange')();
    assert.equal(mouse.isUHIDMouseEnabled, false);
    assert.equal(destroyed, 1);
    assert.deepEqual(reports.at(-1), [0, 0, 0, 0, 0]);
});

test('UHID volume taps are serialized instead of overlapping releases', async () => {
    const reports = [],
        channel = {};
    let deviceCreated = false;
    const volume = await runModule(
        'public/static/capabilities/uhid_volume.js',
        {
            setTimeout: (fn) => setTimeout(fn, 0),
        },
        {
            '../connect.js': {
                controlReady: () => true,
                controlSocket: () => channel,
                createUHIDDevice: () => {
                    if (deviceCreated) return 'existing';
                    deviceCreated = true;
                    return 'created';
                },
                sendControlMessage: (report) => {
                    reports.push(report[0]);
                    return true;
                },
            },
            '../control.js': {uhidInput: (_, report) => report},
        },
    );
    assert.equal(volume.uhidVolumePress('up'), true);
    assert.equal(volume.uhidVolumePress('down'), true);
    await new Promise((resolve) => setTimeout(resolve, 50));
    assert.deepEqual(reports, [1, 0, 2, 0]);
});

test('invalid persisted settings cannot override typed capture defaults', async () => {
    const config = await runModule(
        'public/static/stream-config.js',
        {
            localStorage: {
                getItem: () =>
                    JSON.stringify({
                        av_sync: 'true',
                        capture: {
                            audio: 'false',
                            control: false,
                            video_codec: 'bad',
                            max_fps: -2,
                            max_size: 1920,
                        },
                    }),
            },
        },
        {},
    );
    const value = config.loadStreamConfig();
    assert.equal(value.av_sync, false);
    assert.equal(value.capture.audio, undefined);
    assert.equal(value.capture.control, false);
    assert.equal(value.capture.video_codec, undefined);
    assert.equal(value.capture.max_fps, undefined);
    assert.equal(value.capture.max_size, 1920);
});

test('native control packets preserve exact lengths and zero pressure', async () => {
    const control = await runModule('public/static/control.js', {TextEncoder}, {});
    const touch = new DataView(
        control.touchPacket(0, 7, {x: 9, y: 10, pressure: 0}, 1080, 2400).buffer,
    );
    assert.equal(touch.byteLength, 32);
    assert.equal(touch.getUint16(22), 0);
    assert.equal(touch.getBigUint64(2), 7n);
    const scroll = new DataView(
        control.scrollPacket({x: 1, y: 2, h: -50000, v: 50000}, 1080, 2400).buffer,
    );
    assert.equal(scroll.byteLength, 21);
    assert.equal(scroll.getInt16(13), -32768);
    assert.equal(scroll.getInt16(15), 32767);
    const clip = control.clipboardPacket('中文');
    assert.equal(clip.length, 20);
    assert.equal(new DataView(clip.buffer).getUint32(10), 6);
});

test('shared live-buffer controller seeks only inside the available range', async () => {
    const playback = await runModule('public/static/playback.js', {}, {});
    const media = {
        seeking: false,
        currentTime: 1,
        playbackRate: 1,
        buffered: {length: 1, start: () => 3, end: () => 4},
    };
    playback.catchUp(media, playback.latencyPolicy(false));
    assert.equal(media.currentTime, 3.92);
    media.seeking = true;
    media.currentTime = 1;
    playback.catchUp(media, playback.latencyPolicy(false));
    assert.equal(media.currentTime, 1);
});

test('device settings use server defaults and save one typed capture form', async () => {
    function input(name, type) {
        let value = '';
        return {
            name,
            type,
            checked: false,
            get value() {
                return value;
            },
            set value(next) {
                value = String(next);
            },
            get valueAsNumber() {
                return Number(value);
            },
            addEventListener(type, fn) {
                this[type] = fn;
            },
            replaceChildren() {},
        };
    }
    const fields = [
        input('video_codec', 'select-one'),
        input('video_encoder', 'select-one'),
        input('video_bit_rate_kbps', 'number'),
        input('new_display', 'checkbox'),
        input('resolution', 'text'),
    ];
    const capture = Object.assign(
        fields,
        Object.fromEntries(fields.map((field) => [field.name, field])),
    );
    const elements = {
        configModal: {showModal() {}, close() {}, querySelectorAll: () => []},
        captureSettings: {elements: capture},
        playbackSettings: {elements: [input('av_sync', 'checkbox')]},
        deviceName: {dataset: {}},
        settingsButton: {},
        startStream: {},
        configError: {},
        configForm: {},
        resolutionSetting: {},
        badges: {replaceChildren() {}},
    };
    let saved;
    await runModule(
        'public/static/console.js',
        {
            document: {
                getElementById: (id) => elements[id],
                querySelectorAll: () => [],
                createElement: () => ({dataset: {}, classList: {toggle() {}}}),
            },
            Option: class {},
            fetch: async () => ({
                ok: true,
                json: async () => ({
                    name: 'Android',
                    encoders: [],
                    defaults: {video_codec: 'h264', video_bit_rate_kbps: 4000, new_display: false},
                }),
            }),
        },
        {
            './i18n.js': {i18n: {t: (key) => key}},
            './stream-config.js': {
                loadStreamConfig: () => ({capture: {}, av_sync: false}),
                saveStreamConfig: (config) => {
                    saved = config;
                    return true;
                },
            },
        },
    );
    await new Promise(setImmediate);
    assert.equal(elements.settingsButton.disabled, false);
    elements.settingsButton.onclick();
    assert.equal(capture.video_bit_rate_kbps.valueAsNumber, 4000);
    assert.equal(elements.resolutionSetting.hidden, true);
    capture.new_display.checked = true;
    capture.new_display.change();
    assert.equal(elements.resolutionSetting.hidden, false);
    elements.configForm.onsubmit({preventDefault() {}});
    assert.equal(saved.capture.video_bit_rate_kbps, 4000);
    assert.equal(saved.capture.new_display, true);
});

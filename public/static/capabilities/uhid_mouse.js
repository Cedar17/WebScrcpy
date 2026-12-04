import {createUHIDDevice, destroyUHIDDevice, sendControlMessage, uhidInput} from '../connect.js';
import {remoteVideo, requestPointerLock, exitPointerLock} from '../viewport.js';

const deviceID = 2;
const toggle = document.getElementById('uhidToggleBtn');
export let isUHIDMouseEnabled = false;
let buttons = 0;
let motion = [0, 0, 0, 0];
let raf = 0;
const buttonBits = [1, 4, 2, 8, 16];

const MOUSE_REPORT_DESCRIPTOR = new Uint8Array([
    // Usage Page (Generic Desktop)
    0x05, 0x01,
    // Usage (Mouse)
    0x09, 0x02,

    // Collection (Application)
    0xA1, 0x01,

    // Usage (Pointer)
    0x09, 0x01,

    // Collection (Physical)
    0xA1, 0x00,

    // Usage Page (Buttons)
    0x05, 0x09,

    // Usage Minimum (1)
    0x19, 0x01,
    // Usage Maximum (5)
    0x29, 0x05,
    // Logical Minimum (0)
    0x15, 0x00,
    // Logical Maximum (1)
    0x25, 0x01,
    // Report Count (5)
    0x95, 0x05,
    // Report Size (1)
    0x75, 0x01,
    // Input (Data, Variable, Absolute): 5 buttons bits
    0x81, 0x02,

    // Report Count (1)
    0x95, 0x01,
    // Report Size (3)
    0x75, 0x03,
    // Input (Constant): 3 bits padding
    0x81, 0x01,

    // Usage Page (Generic Desktop)
    0x05, 0x01,
    // Usage (X)
    0x09, 0x30,
    // Usage (Y)
    0x09, 0x31,
    // Usage (Wheel)
    0x09, 0x38,
    // Logical Minimum (-127)
    0x15, 0x81,
    // Logical Maximum (127)
    0x25, 0x7F,
    // Report Size (8)
    0x75, 0x08,
    // Report Count (3)
    0x95, 0x03,
    // Input (Data, Variable, Relative): 3 position bytes (X, Y, Wheel)
    0x81, 0x06,

    // Usage Page (Consumer Page)
    0x05, 0x0C,
    // Usage(AC Pan)
    0x0A, 0x38, 0x02,
    // Logical Minimum (-127)
    0x15, 0x81,
    // Logical Maximum (127)
    0x25, 0x7F,
    // Report Size (8)
    0x75, 0x08,
    // Report Count (1)
    0x95, 0x01,
    // Input (Data, Variable, Relative): 1 byte (AC Pan)
    0x81, 0x06,

    // End Collection
    0xC0,

    // End Collection
    0xC0,
]);

function locked() {
    return (document.pointerLockElement || document.webkitPointerLockElement) === remoteVideo;
}

function report(values = [0, 0, 0, 0]) {
    return sendControlMessage(uhidInput(deviceID, Uint8Array.of(buttons, ...values)));
}

function stop() {
    if (raf) cancelAnimationFrame(raf);
    raf = 0;
    motion = [0, 0, 0, 0];
    buttons = 0;
    if (isUHIDMouseEnabled) report();
    destroyUHIDDevice(deviceID);
    isUHIDMouseEnabled = false;
    toggle.classList.remove('active');
    toggle.setAttribute('aria-pressed', 'false');
    if (locked()) exitPointerLock();
}

toggle.addEventListener('click', () => {
    if (isUHIDMouseEnabled) return stop();
    if (!createUHIDDevice(deviceID, 'Virtual Mouse', MOUSE_REPORT_DESCRIPTOR)) return;
    isUHIDMouseEnabled = true;
    toggle.classList.add('active');
    toggle.setAttribute('aria-pressed', 'true');
    requestPointerLock().catch(stop);
});

function flush() {
    raf = 0;
    if (!isUHIDMouseEnabled || !locked()) return;
    // Preserve excess motion instead of clipping it away.
    const values = motion.map(value => Math.max(-127, Math.min(127, Math.trunc(value))));
    if (!values.some(Boolean)) return;
    if (!report(values)) return stop();
    motion = motion.map((value, i) => value - values[i]);
    if (motion.some(value => Math.abs(value) >= 1)) schedule();
}

function schedule() {
    if (!raf) raf = requestAnimationFrame(flush);
}

for (const type of ['mousedown', 'mouseup']) {
    remoteVideo.addEventListener(type, event => {
        if (!isUHIDMouseEnabled || !locked()) return;
        event.preventDefault();
        const bit = buttonBits[event.button];
        if (!bit) return;
        buttons = type === 'mousedown' ? buttons | bit : buttons & ~bit;
        report();
    });
}

remoteVideo.addEventListener('mousemove', event => {
    if (!isUHIDMouseEnabled || !locked()) return;
    motion[0] += event.movementX || 0;
    motion[1] += event.movementY || 0;
    schedule();
});
remoteVideo.addEventListener('wheel', event => {
    if (!isUHIDMouseEnabled || !locked()) return;
    event.preventDefault();
    const scale = event.deltaMode === 1 ? 1 : event.deltaMode === 2 ? 10 : 0.1;
    motion[2] -= event.deltaY * scale;
    motion[3] -= event.deltaX * scale;
    schedule();
}, {passive: false});
remoteVideo.addEventListener('contextmenu', event => {
    if (isUHIDMouseEnabled) event.preventDefault();
});

for (const type of ['pointerlockchange', 'webkitpointerlockchange']) {
    document.addEventListener(type, () => {
        if (isUHIDMouseEnabled && !locked()) stop();
    });
}
document.addEventListener('pointerlockerror', stop);
window.addEventListener('blur', stop);
window.addEventListener('webscrcpy-control-closed', stop);

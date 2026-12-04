import {createUHIDDevice, destroyUHIDDevice, sendControlMessage} from '../connect.js';
import {uhidInput} from '../control.js';
import {remoteVideo, requestPointerLock, exitPointerLock} from '../viewport.js';

const deviceID = 2;
const toggle = document.getElementById('uhidToggleBtn');
export let isUHIDMouseEnabled = false;
let buttons = 0;
let motion = [0, 0, 0, 0];
let raf = 0;
const buttonBits = [1, 4, 2, 8, 16];

// HID report: five buttons, X/Y motion, vertical wheel and horizontal pan.
const MOUSE_REPORT_DESCRIPTOR = new Uint8Array([
    0x05, 0x01, 0x09, 0x02, 0xa1, 0x01, 0x09, 0x01, 0xa1, 0x00, 0x05, 0x09, 0x19, 0x01, 0x29, 0x05,
    0x15, 0x00, 0x25, 0x01, 0x95, 0x05, 0x75, 0x01, 0x81, 0x02, 0x95, 0x01, 0x75, 0x03, 0x81, 0x01,
    0x05, 0x01, 0x09, 0x30, 0x09, 0x31, 0x09, 0x38, 0x15, 0x81, 0x25, 0x7f, 0x75, 0x08, 0x95, 0x03,
    0x81, 0x06, 0x05, 0x0c, 0x0a, 0x38, 0x02, 0x15, 0x81, 0x25, 0x7f, 0x75, 0x08, 0x95, 0x01, 0x81,
    0x06, 0xc0, 0xc0,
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
    const wasEnabled = isUHIDMouseEnabled;
    isUHIDMouseEnabled = false;
    if (wasEnabled) report();
    destroyUHIDDevice(deviceID);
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
    const values = motion.map((value) => Math.max(-127, Math.min(127, Math.trunc(value))));
    if (!values.some(Boolean)) return;
    if (!report(values)) return stop();
    motion = motion.map((value, i) => value - values[i]);
    if (motion.some((value) => Math.abs(value) >= 1)) schedule();
}

function schedule() {
    if (!raf) raf = requestAnimationFrame(flush);
}

for (const type of ['mousedown', 'mouseup']) {
    remoteVideo.addEventListener(type, (event) => {
        if (!isUHIDMouseEnabled || !locked()) return;
        event.preventDefault();
        const bit = buttonBits[event.button];
        if (!bit) return;
        buttons = type === 'mousedown' ? buttons | bit : buttons & ~bit;
        report();
    });
}

remoteVideo.addEventListener('mousemove', (event) => {
    if (!isUHIDMouseEnabled || !locked()) return;
    motion[0] += event.movementX || 0;
    motion[1] += event.movementY || 0;
    schedule();
});
remoteVideo.addEventListener(
    'wheel',
    (event) => {
        if (!isUHIDMouseEnabled || !locked()) return;
        event.preventDefault();
        const scale = event.deltaMode === 1 ? 1 : event.deltaMode === 2 ? 10 : 0.1;
        motion[2] -= event.deltaY * scale;
        motion[3] -= event.deltaX * scale;
        schedule();
    },
    {passive: false},
);
remoteVideo.addEventListener('contextmenu', (event) => {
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

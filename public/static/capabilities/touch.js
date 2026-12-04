import {controlReady, sendControlMessage} from '../connect.js';
import {touchPacket} from '../control.js';
import {remoteVideo, getScreenCoordinates, videoGeometry} from '../viewport.js';
import {isUHIDMouseEnabled} from './uhid_mouse.js';
// Pointer Events cover absolute mouse, touch and pen; relative UHID mouse is separate.
const active = new Map();
const pending = new Map();
let raf = 0;

function point(event, geometry) {
    const coords = getScreenCoordinates(event.clientX, event.clientY, geometry);
    if (!coords) return null;
    const pressure = event.pointerType === 'mouse' ? 1 : event.pressure;
    return {...coords, pressure: Math.round(Math.max(0, Math.min(1, pressure)) * 65535)};
}

function send(action, id, p) {
    return sendControlMessage(
        touchPacket(action, id, p, remoteVideo.videoWidth, remoteVideo.videoHeight),
    );
}

remoteVideo.addEventListener('pointerdown', (event) => {
    if (!controlReady() || active.size >= 10 || active.has(event.pointerId)) return;
    if (
        event.pointerType === 'mouse' &&
        (event.button !== 0 || isUHIDMouseEnabled || document.pointerLockElement === remoteVideo)
    )
        return;
    const p = point(event);
    if (!p || !send(0, event.pointerId, p)) return;
    event.preventDefault();
    active.set(event.pointerId, p);
    try {
        remoteVideo.setPointerCapture(event.pointerId);
    } catch (_) {}
});

remoteVideo.addEventListener('pointermove', (event) => {
    if (!controlReady() || !active.has(event.pointerId)) return;
    if (event.pointerType === 'mouse' && !(event.buttons & 1)) {
        finish(event);
        return;
    }
    pending.set(event.pointerId, event);
    if (!raf)
        raf = requestAnimationFrame(() => {
            raf = 0;
            const geometry = videoGeometry();
            for (const [id, motion] of pending) {
                if (!active.has(id)) continue;
                const p = point(motion, geometry);
                if (p && send(2, id, p)) active.set(id, p);
            }
            pending.clear();
        });
});

function finish(event) {
    const id = event.pointerId;
    const last = active.get(id);
    if (!last) return;
    active.delete(id);
    pending.delete(id); // never send a queued MOVE after UP
    const p = event.type === 'pointerup' ? point(event) || last : last;
    send(1, id, p);
    try {
        if (remoteVideo.hasPointerCapture(id)) remoteVideo.releasePointerCapture(id);
    } catch (_) {}
}

for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
    remoteVideo.addEventListener(type, finish);
}
window.addEventListener('blur', () => {
    for (const [pointerId] of active) finish({pointerId, type: 'pointercancel'});
});
window.addEventListener('webscrcpy-control-closed', () => {
    if (raf) cancelAnimationFrame(raf);
    raf = 0;
    for (const id of active.keys()) {
        try {
            remoteVideo.releasePointerCapture(id);
        } catch (_) {}
    }
    active.clear();
    pending.clear();
});

import {controlReady, sendControlMessage} from '../connect.js';
import {remoteVideo, getScreenCoordinates} from '../viewport.js';
import {isUHIDMouseEnabled} from './uhid_mouse.js';
const scale = 30;
let pending = null,
    raf = 0;
const clamp = (n) => Math.max(-32768, Math.min(32767, n));

remoteVideo.addEventListener(
    'wheel',
    (event) => {
        if (!controlReady() || isUHIDMouseEnabled) return;
        event.preventDefault();
        const coords = getScreenCoordinates(event.clientX, event.clientY);
        if (!coords) return;
        const unit =
            event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? remoteVideo.clientHeight : 1;
        pending = {
            ...coords,
            h: (pending?.h || 0) + Math.round(event.deltaX * unit * scale),
            v: (pending?.v || 0) - Math.round(event.deltaY * unit * scale),
        };
        if (raf) return;
        raf = requestAnimationFrame(() => {
            raf = 0;
            const p = pending;
            pending = null;
            if (!p || !controlReady() || isUHIDMouseEnabled || !(p.h || p.v)) return;
            const packet = new DataView(new ArrayBuffer(21));
            packet.setUint8(0, 3);
            packet.setUint32(1, p.x);
            packet.setUint32(5, p.y);
            packet.setUint16(9, remoteVideo.videoWidth);
            packet.setUint16(11, remoteVideo.videoHeight);
            packet.setInt16(13, clamp(p.h));
            packet.setInt16(15, clamp(p.v));
            sendControlMessage(packet.buffer);
        });
    },
    {passive: false},
);

window.addEventListener('webscrcpy-control-closed', () => {
    if (raf) cancelAnimationFrame(raf);
    raf = 0;
    pending = null;
});

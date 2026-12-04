import {controlReady, sendControlMessage} from '../connect.js';
import {scrollPacket} from '../control.js';
import {remoteVideo, getScreenCoordinates} from '../viewport.js';
import {isUHIDMouseEnabled} from './uhid_mouse.js';
const scale = 30;
let pending = null,
    raf = 0;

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
            sendControlMessage(scrollPacket(p, remoteVideo.videoWidth, remoteVideo.videoHeight));
        });
    },
    {passive: false},
);

window.addEventListener('webscrcpy-control-closed', () => {
    if (raf) cancelAnimationFrame(raf);
    raf = 0;
    pending = null;
});

(function () {
    // Pointer Events cover absolute mouse, touch and pen; relative UHID mouse is separate.
    const active = new Map();
    const pending = new Map();
    let raf = 0;

    function point(event) {
        const coords = getScreenCoordinates(event.clientX, event.clientY);
        if (!coords) return null;
        const pressure = event.pointerType === 'mouse' ? 1 : event.pressure;
        return {...coords, pressure: Math.round(Math.max(0, Math.min(1, pressure || 1)) * 65535)};
    }

    function send(action, id, p) {
        const packet = new DataView(new ArrayBuffer(32));
        packet.setUint8(0, 2);
        packet.setUint8(1, action);
        packet.setBigUint64(2, BigInt(id));
        packet.setUint32(10, p.x);
        packet.setUint32(14, p.y);
        packet.setUint16(18, remoteVideo.videoWidth);
        packet.setUint16(20, remoteVideo.videoHeight);
        packet.setUint16(22, action === 1 ? 0 : p.pressure);
        packet.setUint32(24, 1);
        packet.setUint32(28, action === 1 ? 0 : 1);
        return sendControlMessage(packet.buffer);
    }

    remoteVideo.addEventListener('pointerdown', event => {
        if (!controlReady() || active.size >= 10 || active.has(event.pointerId)) return;
        if (event.pointerType === 'mouse' && (event.button !== 0 || window.isUHIDMouseEnabled ||
            document.pointerLockElement === remoteVideo)) return;
        updateVideoCache();
        const p = point(event);
        if (!p || !send(0, event.pointerId, p)) return;
        event.preventDefault();
        active.set(event.pointerId, p);
        try { remoteVideo.setPointerCapture(event.pointerId); } catch (_) {}
    });

    remoteVideo.addEventListener('pointermove', event => {
        if (!controlReady() || !active.has(event.pointerId)) return;
        if (event.pointerType === 'mouse' && !(event.buttons & 1)) {
            finish(event);
            return;
        }
        const p = point(event);
        if (!p) return;
        active.set(event.pointerId, p);
        pending.set(event.pointerId, p);
        if (!raf) raf = requestAnimationFrame(() => {
            raf = 0;
            for (const [id, p] of pending) if (active.has(id)) send(2, id, p);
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
    window.addEventListener('webscrcpy-control-closed', () => {
        if (raf) cancelAnimationFrame(raf);
        raf = 0;
        for (const id of active.keys()) {
            try { remoteVideo.releasePointerCapture(id); } catch (_) {}
        }
        active.clear();
        pending.clear();
    });
})();

(function () {
    function key(action, code) {
        sendControlMessage(createKeyPacket(action, code));
    }
    function tap(code) {
        key(0, code);
        key(1, code);
    }
    for (const [id, code] of Object.entries({homeButton: 3, backButton: 4, menuButton: 187})) {
        document.getElementById(id).addEventListener('click', () => tap(code));
    }
    for (const [direction, id, code] of [['up', 'volumeUpButton', 24], ['down', 'volumeDownButton', 25]]) {
        document.getElementById(id).addEventListener('click', () => {
            if (!window.uhidVolumePress?.(direction)) tap(code);
        });
    }
    const power = document.getElementById('powerButton');
    let pressed = false;
    power.addEventListener('pointerdown', event => {
        if (event.button !== 0 || pressed) return;
        pressed = true;
        power.setPointerCapture(event.pointerId);
        key(0, 26);
    });
    function release() {
        if (!pressed) return;
        pressed = false;
        key(1, 26);
    }
    for (const event of ['pointerup', 'pointercancel', 'lostpointercapture']) {
        power.addEventListener(event, release);
    }
    power.addEventListener('click', event => { if (event.detail === 0) tap(26); });
    window.addEventListener('webscrcpy-control-closed', () => { pressed = false; });
    document.getElementById('rotateButton').addEventListener('click', () => {
        sendControlMessage(Uint8Array.of(11));
        setTimeout(updateVideoCache, 500);
    });
})();

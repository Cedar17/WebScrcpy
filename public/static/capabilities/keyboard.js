(function() {
// Native scrcpy keycodes; UHID handles physical keyboard mode.
const ANDROID_KEYCODES = {
    "Enter": 66,
    "Backspace": 67,
    "Delete": 112,
    "Escape": 111,
    "Home": 3,
    "ArrowUp": 19,
    "ArrowDown": 20,
    "ArrowLeft": 21,
    "ArrowRight": 22,
    "Space": 62,
    "Tab": 61,
    "ShiftLeft": 59,
    "ShiftRight": 60,
    "ControlLeft": 113,
    "ControlRight": 114,
    "AltLeft": 57,
    "AltRight": 58,
    "MetaLeft": 117,
    "MetaRight": 118,
    "CapsLock": 115,
    "PageUp": 92,
    "PageDown": 93,
    "End": 123,
    "Insert": 124,
    // 映射符号键
    "Minus": 69,
    "Equal": 70,
    "BracketLeft": 71,
    "BracketRight": 72,
    "Backslash": 73,
    "Semicolon": 74,
    "Quote": 75,
    "Backquote": 68,
    "Comma": 55,
    "Period": 56,
    "Slash": 76,
};

// Map A-Z
for (let i = 0; i < 26; i++) {
    const char = String.fromCharCode(65 + i); // A-Z
    const code = "Key" + char;
    ANDROID_KEYCODES[code] = 29 + i; // AKEYCODE_A starts at 29
}

// Map 0-9
for (let i = 0; i < 10; i++) {
    const code = "Digit" + i;
    ANDROID_KEYCODES[code] = 7 + i; // AKEYCODE_0 starts at 7
}

function handleKey(event) {
    if (!controlReady() || window.uhidKeyboardEnabled) return;
    if (['INPUT', 'TEXTAREA'].includes(event.target.tagName)) return;
    const code = ANDROID_KEYCODES[event.code];
    if (code === undefined) return;
    if (event.type === 'keydown' && ["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Space", "Tab", "Backspace"].includes(event.code)) {
        event.preventDefault();
    }
    sendControlMessage(createKeyPacket(event.type === 'keydown' ? 0 : 1, code));
}

document.addEventListener('keydown', handleKey);
document.addEventListener('keyup', handleKey);
})();
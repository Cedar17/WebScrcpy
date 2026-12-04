import {createUHIDDevice, destroyUHIDDevice, sendControlMessage} from '../connect.js';
import {uhidInput} from '../control.js';
import {videoContainer} from '../viewport.js';

const UHID_KEYBOARD_ID = 1;
const UHID_KEYBOARD_NAME = 'Virtual Keyboard';

export let uhidKeyboardEnabled = false;

// Keep physical and virtual keys independent when they overlap.
const physicalKeys = new Set();
const virtualKeys = new Set();
let physicalModifiers = 0;
let virtualModifiers = 0;

// Standard 8-byte boot keyboard report, including LED output.
// prettier-ignore
const KEYBOARD_REPORT_DESCRIPTOR = new Uint8Array([
    0x05, 0x01, 0x09, 0x06, 0xa1, 0x01, 0x05, 0x07, 0x19, 0xe0, 0x29, 0xe7,
    0x15, 0x00, 0x25, 0x01, 0x75, 0x01, 0x95, 0x08, 0x81, 0x02,
    0x95, 0x01, 0x75, 0x08, 0x81, 0x01, 0x95, 0x05, 0x75, 0x01,
    0x05, 0x08, 0x19, 0x01, 0x29, 0x05, 0x91, 0x02, 0x95, 0x01,
    0x75, 0x03, 0x91, 0x01, 0x95, 0x06, 0x75, 0x08, 0x15, 0x00,
    0x25, 0x65, 0x05, 0x07, 0x19, 0x00, 0x29, 0x65, 0x81, 0x00, 0xc0,
]);

// HID usage IDs are contiguous within these groups.
const KEY_MAP = {ContextMenu: 0x65};
function mapKeys(start, codes) {
    codes.forEach((code, index) => {
        KEY_MAP[code] = start + index;
    });
}
const letters = [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'];
const digits = [...'1234567890'];
mapKeys(
    0x04,
    letters.map((letter) => 'Key' + letter),
);
mapKeys(
    0x1e,
    digits.map((digit) => 'Digit' + digit),
);
mapKeys(0x28, 'Enter Escape Backspace Tab Space Minus Equal'.split(' '));
mapKeys(0x2f, 'BracketLeft BracketRight Backslash'.split(' '));
mapKeys(0x33, 'Semicolon Quote Backquote Comma Period Slash CapsLock'.split(' '));
mapKeys(
    0x3a,
    Array.from({length: 12}, (_, i) => 'F' + (i + 1)),
);
mapKeys(0x46, 'PrintScreen ScrollLock Pause Insert Home PageUp Delete End PageDown'.split(' '));
mapKeys(0x4f, 'ArrowRight ArrowLeft ArrowDown ArrowUp NumLock'.split(' '));
mapKeys(0x54, 'NumpadDivide NumpadMultiply NumpadSubtract NumpadAdd NumpadEnter'.split(' '));
mapKeys(
    0x59,
    digits.map((digit) => 'Numpad' + digit),
);
KEY_MAP.NumpadDecimal = 0x63;

const MODIFIER_MAP = {
    ControlLeft: 0x01,
    ShiftLeft: 0x02,
    AltLeft: 0x04,
    MetaLeft: 0x08,
    ControlRight: 0x10,
    ShiftRight: 0x20,
    AltRight: 0x40,
    MetaRight: 0x80,
};

const toggle = document.getElementById('uhidKeyboardToggleBtn');

function sendKeyboardReport() {
    if (!uhidKeyboardEnabled) return;
    const report = new Uint8Array(8);
    report[0] = physicalModifiers | virtualModifiers;
    report.set(Array.from(new Set([...physicalKeys, ...virtualKeys])).slice(0, 6), 2);
    sendControlMessage(uhidInput(UHID_KEYBOARD_ID, report));
}

function setKey(keys, hid, down) {
    if (down === keys.has(hid)) return;
    if (down) keys.add(hid);
    else keys.delete(hid);
    sendKeyboardReport();
}

export function handleUHIDKey(event) {
    if (!uhidKeyboardEnabled) return false;
    if (!Object.hasOwn(MODIFIER_MAP, event.code) && !Object.hasOwn(KEY_MAP, event.code))
        return false;
    event.preventDefault();
    const down = event.type === 'keydown';
    const modifier = MODIFIER_MAP[event.code];
    if (modifier) {
        const next = down ? physicalModifiers | modifier : physicalModifiers & ~modifier;
        if (next === physicalModifiers) return true;
        physicalModifiers = next;
        sendKeyboardReport();
    } else if (KEY_MAP[event.code]) {
        setKey(physicalKeys, KEY_MAP[event.code], down);
    }
    return true;
}

function clearKeys() {
    physicalKeys.clear();
    virtualKeys.clear();
    physicalModifiers = virtualModifiers = 0;
    vkRoot
        ?.querySelectorAll('.vk-locked, .vk-down')
        .forEach((key) => key.classList.remove('vk-locked', 'vk-down'));
}

window.addEventListener('blur', () => {
    clearKeys();
    sendKeyboardReport();
});

// Virtual keyboard layout shares the physical key mapping.
const letterKeys = (row) => [...row].map((t) => ({t, k: 'Key' + t.toUpperCase()}));
const VK_ROWS = [
    [
        {t: 'Esc', k: 'Escape', w: 1.2},
        ...digits.map((t) => ({t, k: 'Digit' + t})),
        {t: '-', k: 'Minus'},
        {t: '⌫', k: 'Backspace', w: 1.4},
    ],
    [
        {t: 'Tab', k: 'Tab', w: 1.2},
        ...letterKeys('qwertyuiop'),
        {t: '[', k: 'BracketLeft'},
        {t: ']', k: 'BracketRight'},
        {t: '\\', k: 'Backslash'},
    ],
    [
        {t: 'Ctrl', m: MODIFIER_MAP.ControlLeft, w: 1.3},
        ...letterKeys('asdfghjkl'),
        {t: ';', k: 'Semicolon'},
        {t: "'", k: 'Quote'},
        {t: 'Enter', k: 'Enter', w: 1.6, tone: 'accent'},
    ],
    [
        {t: 'Shift', m: MODIFIER_MAP.ShiftLeft, w: 1.6},
        ...letterKeys('zxcvbnm'),
        {t: ',', k: 'Comma'},
        {t: '.', k: 'Period'},
        {t: '/', k: 'Slash'},
        {t: '↑', k: 'ArrowUp', w: 1.1},
        {t: '⇧', m: MODIFIER_MAP.ShiftLeft, w: 1.1},
    ],
    [
        {t: 'Alt', m: MODIFIER_MAP.AltLeft, w: 1.2},
        {t: '‹', k: 'ArrowLeft', w: 1.1},
        {t: '↓', k: 'ArrowDown', w: 1.1},
        {t: '›', k: 'ArrowRight', w: 1.1},
        {t: 'Space', k: 'Space', w: 5.4},
        {t: 'Del', k: 'Delete', w: 1.2},
    ],
];

let vkRoot = null;
function vkKeyElement(item) {
    const el = document.createElement('button');
    el.type = 'button';
    el.className =
        'vk-key' + (item.m ? ' vk-mod' : '') + (item.tone === 'accent' ? ' vk-accent' : '');
    el.textContent = item.t;
    if (item.m) el.dataset.modifier = item.m;
    if (item.w && item.w > 1) el.style.flexGrow = String(item.w);
    el.addEventListener('pointerdown', (event) => {
        event.preventDefault();
        if (item.m) {
            virtualModifiers ^= item.m;
            vkRoot.querySelectorAll(`[data-modifier="${item.m}"]`).forEach((key) => {
                key.classList.toggle('vk-locked', Boolean(virtualModifiers & item.m));
            });
            sendKeyboardReport();
            return;
        }
        el.setPointerCapture(event.pointerId);
        el.classList.add('vk-down');
        setKey(virtualKeys, KEY_MAP[item.k], true);
    });
    const release = (event) => {
        if (!el.classList.contains('vk-down')) return;
        event.preventDefault();
        el.classList.remove('vk-down');
        setKey(virtualKeys, KEY_MAP[item.k], false);
    };
    el.addEventListener('pointerup', release);
    el.addEventListener('pointercancel', release);
    el.addEventListener('pointerleave', release);
    el.addEventListener('lostpointercapture', release);
    el.addEventListener('contextmenu', (event) => event.preventDefault());
    return el;
}

function buildVirtualKeyboard() {
    vkRoot = document.createElement('div');
    vkRoot.id = 'virtual-keyboard';

    const handle = document.createElement('div');
    handle.id = 'vk-drag';
    handle.textContent = '⋯⋯';
    vkRoot.appendChild(handle);

    const rows = document.createElement('div');
    rows.id = 'vk-rows';
    VK_ROWS.forEach((row) => {
        const rowEl = document.createElement('div');
        rowEl.className = 'vk-row';
        row.forEach((item) => rowEl.appendChild(vkKeyElement(item)));
        rows.appendChild(rowEl);
    });
    vkRoot.appendChild(rows);

    videoContainer.appendChild(vkRoot);
    vkSetupDrag(handle);
}

function vkSetupDrag(handle) {
    let drag;
    handle.addEventListener('pointerdown', (event) => {
        const rect = vkRoot.getBoundingClientRect();
        drag = {x: event.clientX - rect.left, y: event.clientY - rect.top};
        handle.setPointerCapture(event.pointerId);
    });
    const position = (offset, available) =>
        available > 0 ? Math.max(0, Math.min(100, (100 * offset) / available)) + '%' : '0%';
    handle.addEventListener('pointermove', (event) => {
        if (!drag) return;
        const {width, height} = vkRoot.getBoundingClientRect();
        vkRoot.style.setProperty(
            '--keyboard-x',
            position(event.clientX - drag.x, window.innerWidth - width),
        );
        vkRoot.style.setProperty(
            '--keyboard-y',
            position(event.clientY - drag.y, window.innerHeight - height),
        );
        vkRoot.classList.add('vk-positioned');
    });
    handle.addEventListener('lostpointercapture', () => {
        drag = null;
    });
}

function closeKeyboard() {
    destroyUHIDDevice(UHID_KEYBOARD_ID);
    uhidKeyboardEnabled = false;
    toggle.classList.remove('active');
    vkRoot?.classList.remove('vk-visible');
    clearKeys();
}

toggle.addEventListener('click', () => {
    if (uhidKeyboardEnabled) {
        closeKeyboard();
    } else if (createUHIDDevice(UHID_KEYBOARD_ID, UHID_KEYBOARD_NAME, KEYBOARD_REPORT_DESCRIPTOR)) {
        uhidKeyboardEnabled = true;
        window.dispatchEvent(new Event('webscrcpy-keyboard-mode'));
        toggle.classList.add('active');
        if (!vkRoot) buildVirtualKeyboard();
        vkRoot.classList.add('vk-visible');
    }
});
window.addEventListener('webscrcpy-control-closed', closeKeyboard);

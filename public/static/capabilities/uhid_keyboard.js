import {createUHIDDevice, destroyUHIDDevice, sendControlMessage} from '../connect.js';
import {uhidInput} from '../control.js';

const UHID_KEYBOARD_ID = 1;
const UHID_KEYBOARD_NAME = 'Virtual Keyboard';

export let uhidKeyboardEnabled = false;

// 记录当前按下的键 (HID Usage IDs)
const physicalKeys = new Set();
const virtualKeys = new Set();
let physicalModifiers = 0;
let virtualModifiers = 0;

// 键盘 HID 描述符 (Standard Keyboard)
const KEYBOARD_REPORT_DESCRIPTOR = new Uint8Array([
    0x05,
    0x01, // Usage Page (Generic Desktop)
    0x09,
    0x06, // Usage (Keyboard)
    0xa1,
    0x01, // Collection (Application)
    0x05,
    0x07, //   Usage Page (Key Codes)
    0x19,
    0xe0, //   Usage Minimum (224)
    0x29,
    0xe7, //   Usage Maximum (231)
    0x15,
    0x00, //   Logical Minimum (0)
    0x25,
    0x01, //   Logical Maximum (1)
    0x75,
    0x01, //   Report Size (1)
    0x95,
    0x08, //   Report Count (8)
    0x81,
    0x02, //   Input (Data, Variable, Absolute) ; Modifier byte
    0x95,
    0x01, //   Report Count (1)
    0x75,
    0x08, //   Report Size (8)
    0x81,
    0x01, //   Input (Constant) ; Reserved byte
    0x95,
    0x05, //   Report Count (5)
    0x75,
    0x01, //   Report Size (1)
    0x05,
    0x08, //   Usage Page (LEDs)
    0x19,
    0x01, //   Usage Minimum (1)
    0x29,
    0x05, //   Usage Maximum (5)
    0x91,
    0x02, //   Output (Data, Variable, Absolute) ; LED report
    0x95,
    0x01, //   Report Count (1)
    0x75,
    0x03, //   Report Size (3)
    0x91,
    0x01, //   Output (Constant) ; LED report padding
    0x95,
    0x06, //   Report Count (6)
    0x75,
    0x08, //   Report Size (8)
    0x15,
    0x00, //   Logical Minimum (0)
    0x25,
    0x65, //   Logical Maximum (101)
    0x05,
    0x07, //   Usage Page (Key Codes)
    0x19,
    0x00, //   Usage Minimum (0)
    0x29,
    0x65, //   Usage Maximum (101)
    0x81,
    0x00, //   Input (Data, Array) ; Key arrays (6 bytes)
    0xc0, // End Collection
]);

// JS Code -> HID Usage ID 映射
const KEY_MAP = {
    KeyA: 0x04,
    KeyB: 0x05,
    KeyC: 0x06,
    KeyD: 0x07,
    KeyE: 0x08,
    KeyF: 0x09,
    KeyG: 0x0a,
    KeyH: 0x0b,
    KeyI: 0x0c,
    KeyJ: 0x0d,
    KeyK: 0x0e,
    KeyL: 0x0f,
    KeyM: 0x10,
    KeyN: 0x11,
    KeyO: 0x12,
    KeyP: 0x13,
    KeyQ: 0x14,
    KeyR: 0x15,
    KeyS: 0x16,
    KeyT: 0x17,
    KeyU: 0x18,
    KeyV: 0x19,
    KeyW: 0x1a,
    KeyX: 0x1b,
    KeyY: 0x1c,
    KeyZ: 0x1d,
    Digit1: 0x1e,
    Digit2: 0x1f,
    Digit3: 0x20,
    Digit4: 0x21,
    Digit5: 0x22,
    Digit6: 0x23,
    Digit7: 0x24,
    Digit8: 0x25,
    Digit9: 0x26,
    Digit0: 0x27,
    Enter: 0x28,
    Escape: 0x29,
    Backspace: 0x2a,
    Tab: 0x2b,
    Space: 0x2c,
    Minus: 0x2d,
    Equal: 0x2e,
    BracketLeft: 0x2f,
    BracketRight: 0x30,
    Backslash: 0x31,
    Semicolon: 0x33,
    Quote: 0x34,
    Backquote: 0x35,
    Comma: 0x36,
    Period: 0x37,
    Slash: 0x38,
    CapsLock: 0x39,
    F1: 0x3a,
    F2: 0x3b,
    F3: 0x3c,
    F4: 0x3d,
    F5: 0x3e,
    F6: 0x3f,
    F7: 0x40,
    F8: 0x41,
    F9: 0x42,
    F10: 0x43,
    F11: 0x44,
    F12: 0x45,
    PrintScreen: 0x46,
    ScrollLock: 0x47,
    Pause: 0x48,
    Insert: 0x49,
    Home: 0x4a,
    PageUp: 0x4b,
    Delete: 0x4c,
    End: 0x4d,
    PageDown: 0x4e,
    ArrowRight: 0x4f,
    ArrowLeft: 0x50,
    ArrowDown: 0x51,
    ArrowUp: 0x52,
    NumLock: 0x53,
    NumpadDivide: 0x54,
    NumpadMultiply: 0x55,
    NumpadSubtract: 0x56,
    NumpadAdd: 0x57,
    NumpadEnter: 0x58,
    Numpad1: 0x59,
    Numpad2: 0x5a,
    Numpad3: 0x5b,
    Numpad4: 0x5c,
    Numpad5: 0x5d,
    Numpad6: 0x5e,
    Numpad7: 0x5f,
    Numpad8: 0x60,
    Numpad9: 0x61,
    Numpad0: 0x62,
    NumpadDecimal: 0x63,
    ContextMenu: 0x65,
};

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

// 布局：{ t: 显示文字, k: 键值, m: modifier 位, w: 宽度倍数 }
const VK_ROWS = [
    [
        {t: 'Esc', k: 'Escape', w: 1.2},
        {t: '1', k: 'Digit1'},
        {t: '2', k: 'Digit2'},
        {t: '3', k: 'Digit3'},
        {t: '4', k: 'Digit4'},
        {t: '5', k: 'Digit5'},
        {t: '6', k: 'Digit6'},
        {t: '7', k: 'Digit7'},
        {t: '8', k: 'Digit8'},
        {t: '9', k: 'Digit9'},
        {t: '0', k: 'Digit0'},
        {t: '-', k: 'Minus'},
        {t: '⌫', k: 'Backspace', w: 1.4},
    ],
    [
        {t: 'Tab', k: 'Tab', w: 1.2},
        {t: 'q', k: 'KeyQ'},
        {t: 'w', k: 'KeyW'},
        {t: 'e', k: 'KeyE'},
        {t: 'r', k: 'KeyR'},
        {t: 't', k: 'KeyT'},
        {t: 'y', k: 'KeyY'},
        {t: 'u', k: 'KeyU'},
        {t: 'i', k: 'KeyI'},
        {t: 'o', k: 'KeyO'},
        {t: 'p', k: 'KeyP'},
        {t: '[', k: 'BracketLeft'},
        {t: ']', k: 'BracketRight'},
        {t: '\\', k: 'Backslash'},
    ],
    [
        {t: 'Ctrl', m: MODIFIER_MAP.ControlLeft, w: 1.3},
        {t: 'a', k: 'KeyA'},
        {t: 's', k: 'KeyS'},
        {t: 'd', k: 'KeyD'},
        {t: 'f', k: 'KeyF'},
        {t: 'g', k: 'KeyG'},
        {t: 'h', k: 'KeyH'},
        {t: 'j', k: 'KeyJ'},
        {t: 'k', k: 'KeyK'},
        {t: 'l', k: 'KeyL'},
        {t: ';', k: 'Semicolon'},
        {t: "'", k: 'Quote'},
        {t: 'Enter', k: 'Enter', w: 1.6, tone: 'accent'},
    ],
    [
        {t: 'Shift', m: MODIFIER_MAP.ShiftLeft, w: 1.6},
        {t: 'z', k: 'KeyZ'},
        {t: 'x', k: 'KeyX'},
        {t: 'c', k: 'KeyC'},
        {t: 'v', k: 'KeyV'},
        {t: 'b', k: 'KeyB'},
        {t: 'n', k: 'KeyN'},
        {t: 'm', k: 'KeyM'},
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
    if (item.w && item.w > 1) el.style.flexGrow = String(item.w);
    el.addEventListener('pointerdown', (event) => {
        event.preventDefault();
        if (item.m) {
            virtualModifiers ^= item.m;
            el.classList.toggle('vk-locked', Boolean(virtualModifiers & item.m));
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

    // 拖动把手：整块面板可拖到不挡画面的位置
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

    document.body.appendChild(vkRoot);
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

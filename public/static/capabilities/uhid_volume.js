import {
    controlReady,
    controlSocket,
    createUHIDDevice,
    sendControlMessage,
    uhidInput,
} from '../connect.js';
/* UHID 音量键 —— 内核级虚拟 Consumer Control 设备
 *
 * 为什么不用 scrcpy 的按键注入（TYPE_INJECT_KEYCODE）：
 *   注入走的是 Android 系统输入管道（InputManager.injectInputEvent），
 *   部分系统级界面会过滤这类"注入"事件，表现为点了没反应。
 *   UHID 则是内核虚拟 HID 设备，对系统而言与插了一个真实外接键盘无异，
 *   兼容性最强 —— 与虚拟键盘/鼠标同一机制（已在真机验证可用）。
 *
 * 协议：原生 scrcpy UHID 控制报文
 *   12 = UHID_CREATE, 13 = UHID_INPUT, 14 = UHID_DESTROY
 *   设备号：1=键盘(uhid_keyboard.js) 2=鼠标(uhid_mouse.js)
 *          → 本设备固定用 3
 *
 * report（1 字节）：bit0 = Volume Increment，bit1 = Volume Decrement
 *   Consumer Usage 0xE9/0xEA 由内核 HID 驱动映射为 KEY_VOLUMEUP/DOWN(115/114)，
 *   Android 再映射为 KEYCODE_VOLUME_UP/DOWN(24/25) —— 与物理音量键完全同源。
 */

const UHID_VOLUME_ID = 3;
const UHID_VOLUME_NAME = 'Virtual Volume Keys';
const UHID_VOLUME_VENDOR = 0x18d1;
const UHID_VOLUME_PRODUCT = 0x0003;

const VOLUME_BIT_UP = 0x01;
const VOLUME_BIT_DOWN = 0x02;

// Consumer Control 报告描述符
const VOLUME_REPORT_DESCRIPTOR = new Uint8Array([
    0x05,
    0x0c, // Usage Page (Consumer)
    0x09,
    0x01, // Usage (Consumer Control)
    0xa1,
    0x01, // Collection (Application)
    0x15,
    0x00, //   Logical Minimum (0)
    0x25,
    0x01, //   Logical Maximum (1)
    0x75,
    0x01, //   Report Size (1)
    0x95,
    0x02, //   Report Count (2)
    0x09,
    0xe9, //   Usage (Volume Increment)
    0x09,
    0xea, //   Usage (Volume Decrement)
    0x81,
    0x02, //   Input (Data,Var,Abs)
    0x95,
    0x06, //   Report Count (6)   ← 补齐到 1 字节
    0x81,
    0x01, //   Input (Const,Array,Abs)
    0xc0, // End Collection
]);

let boundChannel = null;
let tail = Promise.resolve();

export function uhidVolumePress(direction) {
    if (!controlReady()) return false;
    const channel = controlSocket();
    const fresh = boundChannel !== channel;
    if (fresh) {
        if (
            !createUHIDDevice(
                UHID_VOLUME_ID,
                UHID_VOLUME_NAME,
                VOLUME_REPORT_DESCRIPTOR,
                UHID_VOLUME_VENDOR,
                UHID_VOLUME_PRODUCT,
            )
        )
            return false;
        boundChannel = channel;
        tail = Promise.resolve();
    }
    const bit = direction === 'down' ? VOLUME_BIT_DOWN : VOLUME_BIT_UP;
    const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
    const current = () => controlSocket() === channel && controlReady();
    tail = tail.then(async () => {
        if (fresh) await wait(150);
        if (!current()) return;
        sendControlMessage(uhidInput(UHID_VOLUME_ID, Uint8Array.of(bit)));
        await wait(100);
        if (current()) sendControlMessage(uhidInput(UHID_VOLUME_ID, Uint8Array.of(0)));
    });
    return true;
}

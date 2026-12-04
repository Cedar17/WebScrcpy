import {controlSocket, createUHIDDevice, sendControlMessage} from '../connect.js';
import {uhidInput} from '../control.js';

// Native Consumer Control UHID works where Android injected volume keys do not.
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
    const channel = controlSocket();
    if (!channel) return false;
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
    const current = () => controlSocket() === channel;
    tail = tail.catch(() => {}).then(async () => {
        if (fresh) await wait(150);
        if (!current()) return;
        sendControlMessage(uhidInput(UHID_VOLUME_ID, Uint8Array.of(bit)));
        await wait(100);
        if (current()) sendControlMessage(uhidInput(UHID_VOLUME_ID, Uint8Array.of(0)));
    });
    return true;
}

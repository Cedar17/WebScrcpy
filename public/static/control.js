export function uhidCreate(id, name, descriptor, vendor = 0x18d1, product = 1) {
    const encoded = new TextEncoder().encode('WebScrcpy ' + name).subarray(0, 255);
    const packet = new Uint8Array(10 + encoded.length + descriptor.length);
    const view = new DataView(packet.buffer);
    packet[0] = 12;
    view.setUint16(1, id);
    view.setUint16(3, vendor);
    view.setUint16(5, product);
    packet[7] = encoded.length;
    packet.set(encoded, 8);
    view.setUint16(8 + encoded.length, descriptor.length);
    packet.set(descriptor, 10 + encoded.length);
    return packet;
}

export function uhidInput(id, report) {
    const packet = new Uint8Array(5 + report.length);
    const view = new DataView(packet.buffer);
    packet[0] = 13;
    view.setUint16(1, id);
    view.setUint16(3, report.length);
    packet.set(report, 5);
    return packet;
}

export function uhidDestroy(id) {
    return Uint8Array.of(14, id >> 8, id);
}

// Native scrcpy inject-keycode packet (repeat and metastate default to zero).
export function createKeyPacket(action, keyCode) {
    const packet = new Uint8Array(14);
    const view = new DataView(packet.buffer);
    packet[1] = action;
    view.setUint32(2, keyCode);
    return packet;
}

export function touchPacket(action, id, point, width, height) {
    const packet = new DataView(new ArrayBuffer(32));
    packet.setUint8(0, 2);
    packet.setUint8(1, action);
    packet.setBigUint64(2, BigInt(id));
    packet.setUint32(10, point.x);
    packet.setUint32(14, point.y);
    packet.setUint16(18, width);
    packet.setUint16(20, height);
    packet.setUint16(22, action === 1 ? 0 : point.pressure);
    packet.setUint32(24, 1);
    packet.setUint32(28, action === 1 ? 0 : 1);
    return new Uint8Array(packet.buffer);
}

export function scrollPacket(point, width, height) {
    const clamp = (value) => Math.max(-32768, Math.min(32767, value));
    const packet = new DataView(new ArrayBuffer(21));
    packet.setUint8(0, 3);
    packet.setUint32(1, point.x);
    packet.setUint32(5, point.y);
    packet.setUint16(9, width);
    packet.setUint16(11, height);
    packet.setInt16(13, clamp(point.h));
    packet.setInt16(15, clamp(point.v));
    return new Uint8Array(packet.buffer);
}

export function clipboardPacket(text) {
    const data = new TextEncoder().encode(text);
    if (data.length > 1024 * 1024 - 14) return null;
    const packet = new Uint8Array(14 + data.length);
    const view = new DataView(packet.buffer);
    packet[0] = 9;
    packet[9] = 1;
    view.setUint32(10, data.length);
    packet.set(data, 14);
    return packet;
}

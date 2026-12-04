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


import {controlReady, sendControlMessage} from '../connect.js';
import {i18n} from '../i18n.js';
import {showToast} from '../viewport.js';
function setClipboard(text) {
    if (!controlReady() || text === null) return;
    const data = new TextEncoder().encode(text);
    if (data.length > 1024 * 1024 - 14) {
        showToast(i18n.t('clipboard_too_large'), 3000);
        return;
    }
    const packet = new Uint8Array(14 + data.length);
    const view = new DataView(packet.buffer);
    packet[0] = 9;
    packet[9] = 1;
    view.setUint32(10, data.length);
    packet.set(data, 14);
    sendControlMessage(packet);
}
document.getElementById('setClipboardButton').addEventListener('click', async () => {
    let text;
    try {
        text = await navigator.clipboard.readText();
    } catch (_) {
        // Plain HTTP origins cannot use the browser clipboard API.
        text = window.prompt(i18n.t('clipboard_prompt'));
    }
    setClipboard(text);
});
window.addEventListener('webscrcpy-control-open', () => sendControlMessage(Uint8Array.of(8, 0)));

function copyDeviceClipboard(message) {
    if (navigator.clipboard)
        navigator.clipboard.writeText(message).catch(() => copyFallback(message));
    else copyFallback(message);
}
function copyFallback(message) {
    const field = document.createElement('textarea');
    field.value = message;
    field.style.position = 'fixed';
    field.style.opacity = '0';
    document.body.appendChild(field);
    field.select();
    let copied = false;
    try {
        copied = document.execCommand('copy');
    } catch (_) {}
    field.remove();
    if (!copied) window.prompt(i18n.t('copy_from_device'), message);
}

window.addEventListener('webscrcpy-clipboard', (event) => copyDeviceClipboard(event.detail));

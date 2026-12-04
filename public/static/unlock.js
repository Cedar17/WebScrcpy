import {i18n} from './i18n.js';

const form = document.getElementById('unlockForm');
const pin = document.getElementById('pin');
const controls = document.getElementById('pinControls');
const keypad = document.getElementById('pinKeypad');
const button = document.getElementById('unlockButton');

function feedback(key, error = false) {
    button.dataset.i18n = key;
    button.textContent = i18n.t(key);
    button.classList.toggle('error', error);
    pin.setAttribute('aria-invalid', String(error));
}

form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (controls.disabled || !/^[0-9]{6}$/.test(pin.value)) return;
    controls.disabled = true;
    feedback('unlock_now_verifying');
    let result = 'unlock_network_error';
    try {
        const response = await fetch('/api/unlock', {
            method: 'POST',
            headers: {'Content-Type': 'application/json'},
            body: JSON.stringify({pin: pin.value}),
        });
        const data = await response.json();
        if (response.ok && data.result === 'success') {
            location.replace('/');
            return;
        }
        if (data.result === 'failed') result = 'unlock_failed';
    } catch (_) {}
    controls.disabled = false;
    pin.value = '';
    feedback(result, true);
    pin.focus();
});

function updatePin(value) {
    if (controls.disabled) return;
    feedback('unlock_submit');
    pin.value = value.replace(/[^0-9]/g, '').slice(0, 6);
    if (pin.value.length === 6) form.requestSubmit();
}

pin.addEventListener('input', () => updatePin(pin.value));
keypad.addEventListener('click', (event) => {
    const key = event.target.closest('button[data-key]')?.dataset.key;
    if (!key) return;
    updatePin(key === 'backspace' ? pin.value.slice(0, -1) : pin.value + key);
    if (event.detail && !controls.disabled) pin.focus();
});

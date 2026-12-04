import {i18n} from './i18n.js';

const form = document.getElementById('unlockForm');
const pin = document.getElementById('pin');
const controls = document.getElementById('pinControls');
const keypad = document.getElementById('pinKeypad');
const statusText = document.getElementById('status-text');
const forgotPin = document.getElementById('forgotPin');

function status(key, params = {}, error = false) {
    delete statusText.dataset.i18n;
    statusText.textContent = i18n.t(key, params);
    statusText.classList.toggle('error', error);
}

function setBusy(value) {
    controls.disabled = forgotPin.disabled = value;
}

function reset() {
    setBusy(false);
    pin.value = '';
    pin.focus();
}

function lock(duration) {
    const deadline = performance.now() + duration;
    function tick() {
        const seconds = Math.max(0, Math.ceil((deadline - performance.now()) / 1000));
        if (seconds) {
            status('unlock_retry_seconds', {seconds}, true);
        } else {
            clearInterval(timer);
            reset();
            status('unlock_enter_6_digits');
        }
    }
    const timer = setInterval(tick, 250);
    tick();
}

form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (controls.disabled || !/^[0-9]{6}$/.test(pin.value)) return;
    setBusy(true);
    status('unlock_now_verifying');
    try {
        const response = await fetch('/api/unlock', {
            method: 'POST',
            headers: {'Content-Type': 'application/json'},
            body: JSON.stringify({pin: pin.value}),
        });
        const data = await response.json();
        if (data.result === 'success') {
            location.replace('/');
            return;
        }
        if (data.result === 'failed') {
            if (data.leftTries <= 0) {
                const serverNow = Date.parse(response.headers.get('Date')) || Date.now();
                lock(Math.max(0, Date.parse(data.lockUntil) - serverNow) || 0);
                return;
            }
            status('unlock_wrong_password', {leftTries: data.leftTries}, true);
        } else {
            status('unlock_network_error', {}, true);
        }
    } catch (_) {
        status('unlock_network_error', {}, true);
    }
    reset();
});

function updatePin(value) {
    if (controls.disabled) return;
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
forgotPin.addEventListener('click', () => {
    status('unlock_reset_pin');
});

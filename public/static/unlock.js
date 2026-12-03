import {i18n} from './common.js';
const form = document.getElementById('unlockForm');
const pin = document.getElementById('pin');
const submit = document.getElementById('submitPin');
const statusText = document.getElementById('status-text');
let busy = false;

function status(key, params = {}, error = false) {
    delete statusText.dataset.i18n;
    statusText.textContent = i18n.t(key, params);
    statusText.classList.toggle('error', error);
}

function setBusy(value) {
    busy = value;
    pin.disabled = submit.disabled = value;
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

form.addEventListener('submit', async event => {
    event.preventDefault();
    if (busy || !/^[0-9]{6}$/.test(pin.value)) return;
    setBusy(true);
    status('unlock_now_verifying');
    try {
        const response = await fetch('/api/unlock', {
            method: 'POST',
            headers: {'Content-Type': 'application/json'},
            body: JSON.stringify({pin: pin.value})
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

pin.addEventListener('input', () => {
    pin.value = pin.value.replace(/[^0-9]/g, '').slice(0, 6);
    if (pin.value.length === 6 && !busy) form.requestSubmit();
});
document.getElementById('forgotPin').addEventListener('click', () => {
    if (!busy) status('unlock_reset_pin');
});

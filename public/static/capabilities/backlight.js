import {sendControlMessage} from '../connect.js';
import {i18n} from '../i18n.js';
import {showToast} from '../viewport.js';
/**
 * 受控端黑屏（隐私保护）
 *
 * 只关背光、不锁屏：设备保持唤醒，触摸/按键/串流照常，屏幕对外是黑的。
 * 通过当前 WebSocket 会话调用本机 root 背光控制。
 */
const btn = document.getElementById('backlightToggleBtn');

let screenOff = false;
let recoveryPending = false;

function updateButton() {
    const restore = screenOff || recoveryPending;
    btn.classList.toggle('active', restore);
    btn.setAttribute('aria-pressed', String(restore));
    btn.dataset.i18nTitle = restore ? 'screen_restore' : 'screen_off';
    const label = i18n.t(btn.dataset.i18nTitle);
    btn.title = label;
    btn.setAttribute('aria-label', label);
}

updateButton();
btn.addEventListener('click', () => {
    if (sendControlMessage(JSON.stringify({backlight_off: !screenOff && !recoveryPending}))) {
        btn.disabled = true;
    }
});
window.addEventListener('webscrcpy-backlight', ({detail}) => {
    btn.disabled = false;
    screenOff = detail.backlight_off === true;
    recoveryPending = detail.backlight_pending === true;
    updateButton();
    if (detail.backlight_error) {
        showToast(i18n.t('screen_toggle_error', {message: detail.backlight_error}), 4000);
        return;
    }
    showToast(i18n.t(screenOff ? 'screen_off_done' : 'screen_on_done'), 3000);
});
window.addEventListener('webscrcpy-control-closed', () => {
    btn.disabled = false;
    screenOff = recoveryPending = false;
    updateButton();
});

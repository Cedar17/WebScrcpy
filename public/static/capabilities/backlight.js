/**
 * 受控端黑屏（隐私保护）
 *
 * 只关背光、不锁屏：设备保持唤醒，触摸/按键/串流照常，屏幕对外是黑的。
 * 通过 HTTP API 调用本机 root 背光控制，不依赖 UHID。
 */
(function () {
    const btn = document.getElementById('backlightToggleBtn');
    if (!btn) return;

    let screenOff = false;

    function updateButton() {
        btn.classList.toggle('active', screenOff);
        btn.setAttribute('aria-pressed', String(screenOff));
        btn.dataset.i18nTitle = screenOff ? 'screen_restore' : 'screen_off';
        const label = i18n.t(btn.dataset.i18nTitle);
        btn.title = label;
        btn.setAttribute('aria-label', label);
    }

    updateButton();
    btn.addEventListener('click', () => {
        if (sendControlMessage(JSON.stringify({backlight_off: !screenOff}))) {
            btn.disabled = true;
        }
    });
    window.addEventListener('webscrcpy-backlight', ({detail}) => {
        btn.disabled = false;
        if (detail.backlight_error) {
            showToast(i18n.t('screen_toggle_error', {message: detail.backlight_error}), 4000);
            return;
        }
        screenOff = detail.backlight_off;
        updateButton();
        showToast(i18n.t(screenOff ? 'screen_off_done' : 'screen_on_done'), 3000);
    });
    window.addEventListener('webscrcpy-control-closed', () => {
        btn.disabled = false;
        screenOff = false;
        updateButton();
    });
})();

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

    async function setBacklight(off) {
        if (btn.disabled) return;
        btn.disabled = true;
        showToast(i18n.t(off ? 'screen_turning_off' : 'screen_restoring'), 3000);
        try {
            const res = await fetch('/api/screen/backlight', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ off: !!off })
            });
            const data = await res.json().catch(() => ({}));
            if (!res.ok || data.result !== 'success') {
                throw new Error(data.message || ('HTTP ' + res.status));
            }
            screenOff = !!off;
            updateButton();
            showToast(i18n.t(screenOff ? 'screen_off_done' : 'screen_on_done'), 3000);
        } catch (e) {
            console.error('[backlight] 切换失败:', e);
            showToast(i18n.t('screen_toggle_error', {message: e.message || String(e)}), 4000);
        } finally {
            btn.disabled = false;
        }
    }

    updateButton();
    btn.addEventListener('click', () => setBacklight(!screenOff));

    // 离开页面时恢复背光，避免把手机留在黑屏状态
    window.addEventListener('beforeunload', () => {
        if (!screenOff) return;
        const body = JSON.stringify({ off: false });
        try {
            if (navigator.sendBeacon) {
                navigator.sendBeacon('/api/screen/backlight', new Blob([body], { type: 'application/json' }));
            } else {
                fetch('/api/screen/backlight', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body, keepalive: true });
            }
        } catch (e) { /* ignore */ }
    });

})();

const translations = {
    en: {
        invalid_config: 'Invalid capture settings',
        capture_failed: 'Capture could not start; check device logs',
        session_busy: 'Another browser owns the session. Reconnect manually to take over.',
        stream_congested: 'Stream congested; reconnecting',
        stream_failed: 'Stream failed; reconnecting',
        video_codec_unavailable: 'Video codec unavailable',
        storage_error: 'Could not save settings',
        copy_from_device: 'Copy from device:',
        clipboard_too_large: 'Clipboard text too large',
        control_congested: 'Control connection congested',
        h264_unavailable: 'H.264 playback unavailable',
        h265_fallback: 'H.265 unavailable; using H.264',
        video_start_failed: 'Video player did not start',
        audio_unavailable: 'Audio codec unavailable',
        local_device: 'This device',
        local_device_subtitle: 'Mirror and control this device from the browser',
        settings: 'Settings',
        cancel: 'Cancel',
        configure_device: 'Configure Device',
        configure_subtitle: 'Set streaming parameters',
        audio: 'Audio',
        control: 'Control',
        video_encoder: 'Video Encoder',
        video_bit_rate: 'Video Bitrate',
        av_sync: 'Match audio/video latency',
        use_local_timestamp: 'Use Local Timestamp',
        max_fps: 'Max FPS',
        resolution: 'Resolution',
        max_size: 'Max Size',
        video_codec: 'Video Codec',
        new_display: 'New Display',
        save_settings: 'Save Settings',
        start_stream: 'Start Stream',
        device_manager: 'Device Manager',
        reconnect: 'Connect (Reconnect)',
        fullscreen: 'Fullscreen',
        volume_up: 'Volume +',
        volume_down: 'Volume -',
        power: 'Power',
        back: 'Back',
        home: 'Home',
        menu: 'Menu',
        rotate: 'Rotate',
        set_clipboard: 'Set Clipboard (Browser -> Device)',
        clipboard_prompt: 'Paste text to send to the device:',
        uhid_mouse: 'UHID Mouse',
        uhid_keyboard: 'UHID Keyboard',
        screen_off: 'Turn screen off (privacy)',
        screen_restore: 'Restore screen',
        screen_off_done: 'Screen off. Streaming and touch remain available.',
        screen_on_done: 'Screen restored.',
        screen_toggle_error: 'Screen control failed: {message}',
        video_codec_options: 'Codec options',
        call_api_failed: 'Could not load device. Tap to retry.',
        loading_device: 'Loading device…',
        connection_disconnected: 'Connection lost. Reconnecting…',
        session_replaced: 'Another browser took over. Use Reconnect to take control.',

        unlock_submit: 'Unlock',
        unlock_delete: 'Delete last digit',
        unlock_now_verifying: 'Verifying...',
        unlock_please_enter_pin: 'Enter the 6-digit PIN to unlock',
        unlock_failed: 'Unlock failed',
        unlock_network_error: 'Network error, please try again',
    },
    zh: {
        invalid_config: '串流参数无效',
        capture_failed: '捕获启动失败，请检查设备日志',
        session_busy: '其他浏览器正在控制设备，请手动重连接管',
        stream_congested: '串流拥塞，正在重连',
        stream_failed: '串流异常，正在重连',
        video_codec_unavailable: '浏览器不支持视频编码',
        storage_error: '无法保存设置',
        copy_from_device: '从设备复制：',
        clipboard_too_large: '剪贴板文本过长',
        control_congested: '控制连接拥塞',
        h264_unavailable: '浏览器不支持 H.264 播放',
        h265_fallback: '不支持 H.265，已改用 H.264',
        video_start_failed: '视频播放器未启动',
        audio_unavailable: '浏览器不支持音频编码',
        local_device: '本机',
        local_device_subtitle: '在浏览器中投屏并操控本机',
        settings: '设置',
        cancel: '取消',
        configure_device: '配置设备',
        configure_subtitle: '设置流传输参数',
        audio: '音频',
        control: '控制',
        av_sync: '音画延迟对齐',
        use_local_timestamp: '使用本地时间戳',
        max_fps: '最大 FPS',
        resolution: '分辨率',
        max_size: '最大尺寸',
        video_codec: '视频编码',
        video_encoder: '视频编码器',
        video_bit_rate: '视频比特率',
        new_display: '新显示器',
        save_settings: '保存设置',
        start_stream: '开始串流',
        device_manager: '设备管理',
        reconnect: '连接(重新连接)',
        fullscreen: '全屏',
        volume_up: '音量+',
        volume_down: '音量-',
        power: '电源',
        back: '返回',
        home: '主页',
        menu: '菜单',
        rotate: '旋转',
        set_clipboard: '设置剪贴板（浏览器 → 设备）',
        clipboard_prompt: '粘贴要发送到手机的文本：',
        uhid_mouse: 'UHID鼠标',
        uhid_keyboard: 'UHID键盘',
        screen_off: '黑屏（隐私保护）',
        screen_restore: '恢复屏幕显示',
        screen_off_done: '屏幕已关闭，串流与触控照常。',
        screen_on_done: '屏幕已恢复显示。',
        screen_toggle_error: '屏幕控制失败：{message}',
        video_codec_options: '编码器选项',
        call_api_failed: '无法获取设备信息，点击重试。',
        loading_device: '正在获取设备信息…',
        connection_disconnected: '连接已断开，正在重连…',
        session_replaced: '另一浏览器已接管，点击重连可重新接管。',

        unlock_submit: '解锁',
        unlock_delete: '删除上一位数字',
        unlock_now_verifying: '正在验证...',
        unlock_please_enter_pin: '请输入 6 位 PIN 码以解锁',
        unlock_failed: '解锁失败',
        unlock_network_error: '网络错误，请重试',
    },
};

let lang;
try {
    lang = localStorage.getItem('webscrcpy_lang');
} catch (_) {}
lang ||= navigator.language.slice(0, 2);
if (!Object.hasOwn(translations, lang)) lang = 'en';

function t(key, params = {}) {
    let text = translations[lang]?.[key] || translations.en[key] || key;
    for (const [name, value] of Object.entries(params))
        text = text.replace('{' + name + '}', () => String(value));
    return text;
}

function apply() {
    document.documentElement.lang = lang;
    for (const el of document.querySelectorAll('[data-i18n]')) {
        const value = t(el.dataset.i18n);
        if (el.tagName === 'INPUT' && el.hasAttribute('placeholder')) el.placeholder = value;
        else el.textContent = value;
    }
    for (const el of document.querySelectorAll('[data-i18n-title]')) {
        const value = t(el.dataset.i18nTitle);
        el.title = value;
        el.setAttribute('aria-label', value);
    }
    for (const button of document.querySelectorAll('.lang-btn')) {
        button.setAttribute('aria-pressed', String(button.dataset.lang === lang));
    }
}

function setLang(value) {
    if (!Object.hasOwn(translations, value)) return;
    lang = value;
    try {
        localStorage.setItem('webscrcpy_lang', value);
    } catch (_) {}
    apply();
}

export const i18n = {t, apply, setLang};
document.addEventListener('DOMContentLoaded', apply);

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
        unlock_please_enter_pin: 'Please enter the PIN to unlock',
        unlock_enter_6_digits: 'Please enter 6-digit PIN code',
        unlock_wrong_password: 'Wrong PIN, {leftTries} attempts remaining',
        unlock_forgot_password: 'Forgot PIN?',
        unlock_reset_pin: 'Stop WebScrcpy on your phone, change the PIN, then start it again.',
        unlock_retry_seconds: 'Try again in {seconds}s',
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
        unlock_please_enter_pin: '请输入 PIN 码以解锁',
        unlock_enter_6_digits: '请输入 6 位 PIN 码',
        unlock_wrong_password: '密码错误，还剩 {leftTries} 次尝试',
        unlock_forgot_password: '忘记密码?',
        unlock_reset_pin: '请在手机上停止 WebScrcpy，修改 PIN 后重新启动。',
        unlock_retry_seconds: '{seconds} 秒后重试',
        unlock_network_error: '网络错误，请重试',
    },
    ja: {
        invalid_config: 'キャプチャ設定が無効です',
        capture_failed: 'キャプチャを開始できません。端末ログを確認してください',
        session_busy: '別のブラウザーが操作中です。手動で再接続してください',
        stream_congested: '配信が混雑しています。再接続中',
        stream_failed: '配信エラー。再接続中',
        video_codec_unavailable: '映像コーデック非対応',
        storage_error: '設定を保存できません',
        copy_from_device: '端末からコピー：',
        clipboard_too_large: 'クリップボードが長すぎます',
        control_congested: '操作接続が混雑しています',
        h264_unavailable: 'H.264 を再生できません',
        h265_fallback: 'H.265 非対応、H.264 を使用します',
        video_start_failed: '映像を開始できません',
        audio_unavailable: '音声コーデック非対応',
        local_device: 'この端末',
        local_device_subtitle: 'ブラウザーでこの端末を表示・操作',
        settings: '設定',
        cancel: 'キャンセル',
        configure_device: 'デバイス設定',
        configure_subtitle: 'ストリーミングパラメータの設定',
        audio: '音声',
        control: '操作',
        av_sync: '音声・映像の遅延を揃える',
        use_local_timestamp: 'ローカルタイムスタンプを使用',
        max_fps: '最大 FPS',
        resolution: '解像度',
        max_size: '最大サイズ',
        video_codec: 'ビデオコーデック',
        video_encoder: 'ビデオエンコーダ',
        video_bit_rate: 'ビデオビットレート',
        new_display: '新しいディスプレイ',
        save_settings: '設定を保存',
        start_stream: 'ストリーミング開始',
        device_manager: 'デバイス管理',
        reconnect: '接続 (再接続)',
        fullscreen: '全画面',
        volume_up: '音量 +',
        volume_down: '音量 -',
        power: '電源',
        back: '戻る',
        home: 'ホーム',
        menu: 'メニュー',
        rotate: '回転',
        set_clipboard: 'クリップボード設定 (Browser -> Device)',
        clipboard_prompt: '端末に送るテキストを貼り付けてください：',
        uhid_mouse: 'UHIDマウスモード',
        uhid_keyboard: 'UHIDキーボードモード',
        screen_off: '画面オフ（プライバシー）',
        screen_restore: '画面を復元',
        screen_off_done: '画面オフ。映像配信とタッチ操作は継続します。',
        screen_on_done: '画面を復元しました。',
        screen_toggle_error: '画面操作に失敗しました：{message}',
        video_codec_options: 'コーデックオプション',
        call_api_failed: '端末情報を取得できません。タップして再試行。',
        loading_device: '端末情報を取得中…',
        connection_disconnected: '接続が切断されました。再接続中…',
        session_replaced: '別のブラウザーが接続しました。再接続で操作を取り戻せます。',

        unlock_submit: 'ロック解除',
        unlock_delete: '最後の数字を削除',
        unlock_now_verifying: '検証中...',
        unlock_please_enter_pin: 'ロック解除するにはPINを入力してください',
        unlock_enter_6_digits: '6桁のPINコードを入力してください',
        unlock_wrong_password: 'PINが間違っています。残り {leftTries} 回の試行があります',
        unlock_forgot_password: 'PINを忘れた方',
        unlock_reset_pin: 'スマートフォンで WebScrcpy を停止し、PIN を変更して再起動してください。',
        unlock_retry_seconds: '{seconds} 秒後に再試行',
        unlock_network_error: 'ネットワークエラー。もう一度お試しください',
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

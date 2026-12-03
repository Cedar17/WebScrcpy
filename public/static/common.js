const translations = {
    en: {
        local_device: "This device",
        local_device_subtitle: "Mirror and control this device from the browser",
        settings: "Settings",
        cancel: "Cancel",
        configure_device: "Configure Device",
        configure_subtitle: "Set streaming parameters",
        audio: "Audio",
        control: "Control",
        video_encoder: "Video Encoder",
        video_bit_rate: "Video Bitrate",
        av_sync: "AV Sync",
        use_local_timestamp: "Use Local Timestamp",
        max_fps: "Max FPS",
        resolution: "Resolution",
        max_size: "Max Size",
        video_codec: "Video Codec",
        new_display: "New Display",
        save_settings: "Save Settings",
        start_stream: "Start Stream",
        device_manager: "Device Manager",
        reconnect: "Connect (Reconnect)",
        fullscreen: "Fullscreen",
        volume_up: "Volume +",
        volume_down: "Volume -",
        power: "Power",
        back: "Back",
        home: "Home",
        menu: "Menu",
        rotate: "Rotate",
        set_clipboard: "Set Clipboard (Browser -> Device)",
        clipboard_prompt: "Paste text to send to the device:",
        uhid_mouse: "UHID Mouse",
        uhid_keyboard: "UHID Keyboard",
        screen_off: "Turn screen off (privacy)",
        screen_restore: "Restore screen",
        screen_turning_off: "Turning screen off…",
        screen_restoring: "Restoring screen…",
        screen_off_done: "Screen off. Streaming and touch remain available.",
        screen_on_done: "Screen restored.",
        screen_toggle_error: "Screen control failed: {message}",
        video_codec_options: "Codec options",
        call_api_failed: "Could not load device. Tap to retry.",
        loading_device: "Loading device…",
        connection_disconnected: "Connection lost. Reconnecting…",
        session_replaced: "Another browser took over. Use Reconnect to take control.",

        unlock_submit: "Unlock",
        unlock_now_verifying: "Verifying...",
        unlock_please_enter_pin: "Please enter the PIN to unlock",
        unlock_enter_6_digits: "Please enter 6-digit PIN code",
        unlock_wrong_password: "Wrong PIN, {leftTries} attempts remaining",
        unlock_forgot_password: "Forgot PIN?",
        unlock_reset_pin: "Stop WebScrcpy on your phone, change the PIN, then start it again.",
        unlock_retry_seconds: "Try again in {seconds}s",
        unlock_network_error: "Network error, please try again",

    },
    zh: {
        local_device: "本机",
        local_device_subtitle: "在浏览器中投屏并操控本机",
        settings: "设置",
        cancel: "取消",
        configure_device: "配置设备",
        configure_subtitle: "设置流传输参数",
        audio: "音频",
        control: "控制",
        av_sync: "音画同步",
        use_local_timestamp: "使用本地时间戳",
        max_fps: "最大 FPS",
        resolution: "分辨率",
        max_size: "最大尺寸",
        video_codec: "视频编码",
        video_encoder: "视频编码器",
        video_bit_rate: "视频比特率",
        new_display: "新显示器",
        save_settings: "保存设置",
        start_stream: "开始串流",
        device_manager: "设备管理",
        reconnect: "连接(重新连接)",
        fullscreen: "全屏",
        volume_up: "音量+",
        volume_down: "音量-",
        power: "电源",
        back: "返回",
        home: "主页",
        menu: "菜单",
        rotate: "旋转",
        set_clipboard: "设置剪贴板（浏览器 → 设备）",
        clipboard_prompt: "粘贴要发送到手机的文本：",
        uhid_mouse: "UHID鼠标",
        uhid_keyboard: "UHID键盘",
        screen_off: "黑屏（隐私保护）",
        screen_restore: "恢复屏幕显示",
        screen_turning_off: "正在关闭屏幕…",
        screen_restoring: "正在恢复屏幕…",
        screen_off_done: "屏幕已关闭，串流与触控照常。",
        screen_on_done: "屏幕已恢复显示。",
        screen_toggle_error: "屏幕控制失败：{message}",
        video_codec_options: "编码器选项",
        call_api_failed: "无法获取设备信息，点击重试。",
        loading_device: "正在获取设备信息…",
        connection_disconnected: "连接已断开，正在重连…",
        session_replaced: "另一浏览器已接管，点击重连可重新接管。",

        unlock_submit: "解锁",
        unlock_now_verifying: "正在验证...",
        unlock_please_enter_pin: "请输入 PIN 码以解锁",
        unlock_enter_6_digits: "请输入 6 位 PIN 码",
        unlock_wrong_password: "密码错误，还剩 {leftTries} 次尝试",
        unlock_forgot_password: "忘记密码?",
        unlock_reset_pin: "请在手机上停止 WebScrcpy，修改 PIN 后重新启动。",
        unlock_retry_seconds: "{seconds} 秒后重试",
        unlock_network_error: "网络错误，请重试",

    },
    ja: {
        local_device: "この端末",
        local_device_subtitle: "ブラウザーでこの端末を表示・操作",
        settings: "設定",
        cancel: "キャンセル",
        configure_device: "デバイス設定",
        configure_subtitle: "ストリーミングパラメータの設定",
        audio: "音声",
        control: "操作",
        av_sync: "AV同期",
        use_local_timestamp: "ローカルタイムスタンプを使用",
        max_fps: "最大 FPS",
        resolution: "解像度",
        max_size: "最大サイズ",
        video_codec: "ビデオコーデック",
        video_encoder: "ビデオエンコーダ",
        video_bit_rate: "ビデオビットレート",
        new_display: "新しいディスプレイ",
        save_settings: "設定を保存",
        start_stream: "ストリーミング開始",
        device_manager: "デバイス管理",
        reconnect: "接続 (再接続)",
        fullscreen: "全画面",
        volume_up: "音量 +",
        volume_down: "音量 -",
        power: "電源",
        back: "戻る",
        home: "ホーム",
        menu: "メニュー",
        rotate: "回転",
        set_clipboard: "クリップボード設定 (Browser -> Device)",
        clipboard_prompt: "端末に送るテキストを貼り付けてください：",
        uhid_mouse: "UHIDマウスモード",
        uhid_keyboard: "UHIDキーボードモード",
        screen_off: "画面オフ（プライバシー）",
        screen_restore: "画面を復元",
        screen_turning_off: "画面をオフにしています…",
        screen_restoring: "画面を復元しています…",
        screen_off_done: "画面オフ。映像配信とタッチ操作は継続します。",
        screen_on_done: "画面を復元しました。",
        screen_toggle_error: "画面操作に失敗しました：{message}",
        video_codec_options: "コーデックオプション",
        call_api_failed: "端末情報を取得できません。タップして再試行。",
        loading_device: "端末情報を取得中…",
        connection_disconnected: "接続が切断されました。再接続中…",
        session_replaced: "別のブラウザーが接続しました。再接続で操作を取り戻せます。",

        unlock_submit: "ロック解除",
        unlock_now_verifying: "検証中...",
        unlock_please_enter_pin: "ロック解除するにはPINを入力してください",
        unlock_enter_6_digits: "6桁のPINコードを入力してください",
        unlock_wrong_password: "PINが間違っています。残り {leftTries} 回の試行があります",
        unlock_forgot_password: "PINを忘れた方",
        unlock_reset_pin: "スマートフォンで WebScrcpy を停止し、PIN を変更して再起動してください。",
        unlock_retry_seconds: "{seconds} 秒後に再試行",
        unlock_network_error: "ネットワークエラー。もう一度お試しください",

    }
};

class I18n {
    constructor() {
        this.lang = localStorage.getItem('webscrcpy_lang') || navigator.language.slice(0, 2);
        if (!['en', 'zh', 'ja'].includes(this.lang)) {
            this.lang = 'en';
        }
        // Initial apply will be called manually or on DOMContentLoaded
    }

    setLang(lang) {
        if (!translations[lang]) return;
        this.lang = lang;
        localStorage.setItem('webscrcpy_lang', lang);
        this.apply();
    }

    t(key, params = {}) {
        let str = translations[this.lang]?.[key] || translations['en']?.[key] || key;
        Object.keys(params).forEach(k => {
            str = str.replace(`{${k}}`, params[k]);
        });
        return str;
    }

    apply() {
        document.documentElement.lang = this.lang;
        document.querySelectorAll('[data-i18n]').forEach(el => {
            const key = el.getAttribute('data-i18n');
            if (el.tagName === 'INPUT' && el.getAttribute('placeholder')) {
                 el.setAttribute('placeholder', this.t(key));
            } else {
                 el.textContent = this.t(key);
            }
        });

        document.querySelectorAll('[data-i18n-title]').forEach(el => {
            const key = el.getAttribute('data-i18n-title');
            el.setAttribute('title', this.t(key));
            el.setAttribute('aria-label', this.t(key));
        });

        // Update active state of language buttons if they exist
        document.querySelectorAll('.lang-btn').forEach(btn => {
            btn.setAttribute('aria-pressed', String(btn.dataset.lang === this.lang));
        });
    }
}

export const i18n = new I18n();

// Auto-apply on load
document.addEventListener('DOMContentLoaded', () => {
    i18n.apply();
});

// Each origin has one local device configuration.
export function loadStreamConfig() {
    try {
        const saved = JSON.parse(localStorage.getItem('webscrcpy_settings'));
        return {
            av_sync: saved?.av_sync ?? false,
            use_local_timestamp: saved?.use_local_timestamp ?? false,
            capture: saved?.capture ?? {}
        };
    } catch (_) {
        return {capture: {}};
    }
}

export function showToast(message, duration = 1000) {
    let toast = document.getElementById('webscrcpy-toast');
    if (!toast) {
        toast = document.createElement('div');
        toast.id = 'webscrcpy-toast';
        toast.setAttribute('role', 'status');
        document.body.appendChild(toast);
    }
    toast.textContent = message;
    toast.classList.add('visible');
    clearTimeout(toast.timeoutId);
    toast.timeoutId = setTimeout(() => toast.classList.remove('visible'), duration);
}

for (const button of document.querySelectorAll('.lang-btn')) {
    button.addEventListener('click', () => i18n.setLang(button.dataset.lang));
}

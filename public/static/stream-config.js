const settingsKey = 'webscrcpy_settings';

const defaults = () => ({av_sync: false, capture: {}});

function validatedCapture(value) {
    const capture = {};
    for (const [key, item] of Object.entries(value || {})) {
        if (['audio', 'control', 'new_display'].includes(key) && typeof item === 'boolean')
            capture[key] = item;
        if (
            ['video_encoder', 'video_codec_options', 'resolution'].includes(key) &&
            typeof item === 'string'
        )
            capture[key] = item;
        if (key === 'video_codec' && ['h264', 'h265'].includes(item)) capture[key] = item;
        if (
            ['max_size', 'max_fps', 'video_bit_rate_kbps'].includes(key) &&
            Number.isSafeInteger(item) &&
            item >= (key === 'video_bit_rate_kbps' ? 1 : 0)
        )
            capture[key] = item;
    }
    return capture;
}

export function loadStreamConfig() {
    try {
        const saved = JSON.parse(localStorage.getItem(settingsKey));
        const capture = saved?.capture;
        return {
            av_sync: saved?.av_sync === true,
            capture:
                capture && typeof capture === 'object' && !Array.isArray(capture)
                    ? validatedCapture(capture)
                    : {},
        };
    } catch (_) {
        return defaults();
    }
}

export function saveStreamConfig(config) {
    try {
        localStorage.setItem(settingsKey, JSON.stringify(config));
        return true;
    } catch (_) {
        return false;
    }
}

const settingsKey = 'webscrcpy_settings';

const defaults = () => ({av_sync: false, use_local_timestamp: false, capture: {}});

export function loadStreamConfig() {
    try {
        const saved = JSON.parse(localStorage.getItem(settingsKey));
        const capture = saved?.capture;
        return {
            av_sync: saved?.av_sync === true,
            use_local_timestamp: saved?.use_local_timestamp === true,
            capture: capture && typeof capture === 'object' && !Array.isArray(capture) ? capture : {}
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

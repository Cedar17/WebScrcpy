const settingsKey = 'webscrcpy_settings';

export function loadStreamConfig() {
    try {
        const saved = JSON.parse(localStorage.getItem(settingsKey));
        return {
            av_sync: saved?.av_sync ?? false,
            use_local_timestamp: saved?.use_local_timestamp ?? false,
            capture: saved?.capture ?? {}
        };
    } catch (_) {
        return {av_sync: false, use_local_timestamp: false, capture: {}};
    }
}

export function saveStreamConfig(config) {
    localStorage.setItem(settingsKey, JSON.stringify(config));
}

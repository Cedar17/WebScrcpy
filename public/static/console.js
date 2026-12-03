const dialog = document.getElementById('configModal');
const deviceName = document.getElementById('deviceName');
const settings = document.getElementById('settingsButton');
const stream = document.getElementById('startStream');
const configError = document.getElementById('configError');

stream.addEventListener('click', () => location.assign('/screen'));
configError.addEventListener('click', loadLocalDevice);
const playbackFields = [
    {name: 'av_sync', type: 'boolean', default: false, description: 'Enable A/V sync for video playback.'},
    {name: 'use_local_timestamp', type: 'boolean', default: false, description: 'Use browser arrival timestamps instead of device timestamps.'}
];
let schema;
let config;

function renderBadges() {
    document.getElementById('badges').replaceChildren(...schema.driver.flatMap(field => {
        const value = config.driver_config[field.name] ?? field.default;
        if (!field.badge || value === undefined || value === '') return [];
        const badge = document.createElement('span');
        badge.className = 'badge';
        if (field.type === 'boolean') {
            badge.dataset.i18n = field.name;
            badge.textContent = i18n.t(field.name);
            if (String(value) !== 'true') badge.classList.add('inactive');
        } else {
            badge.textContent = field.name === 'video_codec' ? String(value).toUpperCase() : value;
        }
        return [badge];
    }));
}

function renderSettings(fields, values, container, prefix) {
    const panel = document.createElement('div');
    panel.className = 'settings-panel';
    for (const field of fields) {
        const id = prefix + field.name;
        const value = values[field.name] ?? field.default ?? '';
        const label = document.createElement('label');
        label.htmlFor = id;
        label.dataset.i18n = field.name;
        label.textContent = i18n.t(field.name);
        label.className = 'setting-label';
        const row = document.createElement('div');
        row.className = 'setting-row';
        row.append(label);

        let input;
        if (field.options?.length) {
            input = document.createElement('select');
            if (!field.required) input.add(new Option('—', ''));
            for (const option of field.options) input.add(new Option(option, option));
            if (value !== '' && !field.options.includes(value)) input.add(new Option(value, value));
            input.value = value;
        } else {
            input = document.createElement('input');
            input.type = {boolean: 'checkbox', integer: 'number'}[field.type] ?? 'text';
            if (field.type === 'boolean') input.checked = String(value) === 'true';
            else input.value = value;
        }
        input.id = id;
        if (field.type === 'boolean') {
            const toggle = document.createElement('div');
            toggle.className = 'setting-toggle';
            input.className = 'md-switch';
            toggle.append(label, input);
            row.append(toggle);
        } else {
            input.className = 'md-input';
            row.append(input);
        }
        if (field.description) {
            const hint = document.createElement('p');
            hint.className = 'setting-hint';
            hint.textContent = field.description;
            row.append(hint);
        }
        panel.append(row);
    }
    document.getElementById(container).replaceChildren(panel);
}

settings.addEventListener('click', () => {
    renderSettings(schema.driver, config.driver_config, 'dynamicSettings', 'driver-');
    renderSettings(playbackFields, config, 'universalSettings', 'playback-');
    dialog.showModal();
});

function readSettings(fields, prefix) {
    return Object.fromEntries(fields.flatMap(field => {
        const input = document.getElementById(prefix + field.name);
        if (field.type === 'boolean') return [[field.name, input.checked]];
        return input.value.trim() ? [[field.name, input.value.trim()]] : [];
    }));
}

document.getElementById('saveSettings').addEventListener('click', () => {
    const driver = readSettings(schema.driver, 'driver-');
    config = {
        ...readSettings(playbackFields, 'playback-'),
        driver_config: Object.fromEntries(Object.entries(driver).map(([key, value]) => [key, String(value)]))
    };
    localStorage.setItem('webscrcpy_config', JSON.stringify(config));
    renderBadges();
    dialog.close();
});

async function loadLocalDevice() {
    configError.hidden = true;
    settings.disabled = stream.disabled = true;
    deviceName.dataset.i18n = 'loading_device';
    deviceName.textContent = i18n.t('loading_device');
    try {
        const response = await fetch('/api/local');
        if (response.status === 401) {
            location.replace('/unlock');
            return;
        }
        if (!response.ok) throw new Error(response.status);
        schema = await response.json();
        delete deviceName.dataset.i18n;
        deviceName.textContent = deviceName.title = schema.name;
        config = loadStreamConfig();
        renderBadges();
        settings.disabled = stream.disabled = false;
    } catch (error) {
        console.error('Local device settings:', error);
        delete deviceName.dataset.i18n;
        deviceName.textContent = 'Android';
        configError.hidden = false;
    }
}

loadLocalDevice();

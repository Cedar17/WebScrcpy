const dialog = document.getElementById('configModal');
const deviceName = document.getElementById('deviceName');
const settings = document.getElementById('settingsButton');
const stream = document.getElementById('startStream');
const configError = document.getElementById('configError');

stream.addEventListener('click', () => location.assign('/screen'));
configError.addEventListener('click', loadLocalDevice);
let schema;
let config;

function renderBadges() {
    document.getElementById('badges').replaceChildren(...schema.driver.flatMap(field => {
        const value = config.driver_config[field.name] ?? field.default;
        if (!field.badge || value === undefined || value === '') return [];
        const badge = document.createElement('span');
        badge.className = 'px-2 py-0.5 rounded-md bg-[#333] text-xs text-gray-300 font-mono';
        if (field.type === 'boolean') {
            badge.dataset.i18n = field.name;
            badge.textContent = i18n.t(field.name);
            if (String(value) !== 'true') badge.classList.add('line-through', 'opacity-70');
        } else {
            badge.textContent = field.name === 'video_codec' ? String(value).toUpperCase() : value;
        }
        return [badge];
    }));
}

function renderSettings(fields, values, container, prefix) {
    const panel = document.createElement('div');
    panel.className = 'bg-[#2a2b2c] p-4 rounded-2xl space-y-4';
    for (const field of fields) {
        const id = prefix + field.name;
        const value = values[field.name] ?? field.default ?? '';
        const label = document.createElement('label');
        label.htmlFor = id;
        label.dataset.i18n = field.name;
        label.textContent = i18n.t(field.name);
        label.className = 'block text-xs font-medium text-gray-400';
        const row = document.createElement('div');
        row.className = 'space-y-1';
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
            toggle.className = 'flex justify-between items-center';
            input.className = 'md-switch';
            toggle.append(label, input);
            row.append(toggle);
        } else {
            input.className = 'md-input w-full px-3 py-2 rounded-lg text-white text-sm';
            row.append(input);
        }
        if (field.description) {
            const hint = document.createElement('p');
            hint.className = 'text-[10px] text-gray-500';
            hint.textContent = field.description;
            row.append(hint);
        }
        panel.append(row);
    }
    document.getElementById(container).replaceChildren(panel);
}

settings.addEventListener('click', () => {
    renderSettings(schema.driver, config.driver_config, 'dynamicSettings', 'driver-');
    renderSettings(schema.playback, config, 'universalSettings', 'playback-');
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
        ...readSettings(schema.playback, 'playback-'),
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
        config = loadStreamConfig(schema.name);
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

import {i18n} from './i18n.js';
import {loadStreamConfig, saveStreamConfig} from './stream-config.js';

for (const button of document.querySelectorAll('.lang-btn')) {
    button.addEventListener('click', () => i18n.setLang(button.dataset.lang));
}

const dialog = document.getElementById('configModal');
const deviceName = document.getElementById('deviceName');
const settings = document.getElementById('settingsButton');
const stream = document.getElementById('startStream');
const configError = document.getElementById('configError');
const captureForm = document.getElementById('captureSettings');
const playbackForm = document.getElementById('playbackSettings');
let device, config;
const codecInput = captureForm.elements.video_codec;
const encoderInput = captureForm.elements.video_encoder;

function filterEncoders(selected = encoderInput.value) {
    const names = device.encoders
        .filter((encoder) => encoder.codec === codecInput.value)
        .map((encoder) => encoder.name);
    encoderInput.replaceChildren(
        new Option('—', ''),
        ...names.map((name) => new Option(name, name)),
    );
    encoderInput.value = names.includes(selected) ? selected : '';
}
codecInput.addEventListener('change', () => filterEncoders());
function updateResolution() {
    document.getElementById('resolutionSetting').hidden = !captureForm.elements.new_display.checked;
}
captureForm.elements.new_display.addEventListener('change', updateResolution);

stream.onclick = () => location.assign('/screen');
configError.onclick = loadLocalDevice;

function renderBadges() {
    const values = {...device.defaults, ...config.capture};
    const badges = ['audio', 'control', 'video_codec', 'video_encoder', 'video_bit_rate_kbps'].flatMap(
        (name) => {
            const value = values[name];
            if (value === undefined || value === '') return [];
            const badge = document.createElement('span');
            badge.className = 'badge';
            if (typeof value === 'boolean') {
                badge.dataset.i18n = name;
                badge.textContent = i18n.t(name);
                badge.classList.toggle('inactive', !value);
            } else if (name === 'video_bit_rate_kbps') badge.textContent = `${value / 1000} Mbps`;
            else badge.textContent = name === 'video_codec' ? value.toUpperCase() : value;
            return [badge];
        },
    );
    document.getElementById('badges').replaceChildren(...badges);
}

function fillForm(form, values) {
    for (const input of form.elements) {
        const value = values[input.name];
        if (input.type === 'checkbox') input.checked = value === true;
        else {
            input.value = value ?? '';
        }
    }
}

function readForm(form) {
    const values = {};
    for (const input of form.elements) {
        if (input.type === 'checkbox') values[input.name] = input.checked;
        else if (input.value.trim() !== '')
            values[input.name] = input.type === 'number' ? input.valueAsNumber : input.value.trim();
    }
    return values;
}

settings.onclick = () => {
    fillForm(captureForm, {...defaults, ...config.capture});
    filterEncoders(config.capture.video_encoder);
    fillForm(playbackForm, config);
    updateResolution();
    dialog.showModal();
};
document.getElementById('configForm').onsubmit = (event) => {
    event.preventDefault();
    const next = {...readForm(playbackForm), capture: readForm(captureForm)};
    if (!saveStreamConfig(next)) {
        alert(i18n.t('storage_error'));
        return;
    }
    config = next;
    renderBadges();
    dialog.close();
};

async function loadLocalDevice() {
    configError.hidden = true;
    settings.disabled = stream.disabled = true;
    deviceName.dataset.i18n = 'loading_device';
    deviceName.textContent = i18n.t('loading_device');
    try {
        const response = await fetch('/api/local');
        if (response.status === 401) return location.replace('/unlock');
        if (!response.ok) throw new Error(response.status);
        device = await response.json();
        delete deviceName.dataset.i18n;
        deviceName.textContent = deviceName.title = device.name;
        config = loadStreamConfig();
        const codec = config.capture.video_codec || device.defaults.video_codec;
        if (
            config.capture.video_encoder &&
            device.encoders.length &&
            !device.encoders.some(
                (encoder) =>
                    encoder.codec === codec && encoder.name === config.capture.video_encoder,
            )
        ) {
            delete config.capture.video_encoder;
            saveStreamConfig(config);
        }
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

for (const button of dialog.querySelectorAll('[data-close-dialog]')) {
    button.addEventListener('click', () => dialog.close());
}

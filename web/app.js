'use strict';

const $ = selector => document.querySelector(selector);
const zh = navigator.language.startsWith('zh');
const t = (cn,en) => zh ? cn : en;
document.documentElement.lang = t('zh','en');
if (!zh) for (const el of document.querySelectorAll('[data-en]')) el.textContent = el.dataset.en;
let toast;
function notice(message, ms=3200) {
    clearTimeout(toast);
    $('#message').hidden = !message;
    $('#message').textContent = message;
    if (ms) toast = setTimeout(() => $('#message').hidden = true,ms);
}

const form = $('#config'), fields = form.elements;
let device, settings = {}, digits = '', checking = false;
try { settings = JSON.parse(localStorage.getItem('capture2') || '{}') || {}; } catch {}
function encoders() {
    const list = fields.video_encoder;
    list.replaceChildren(new Option(t('自动','Auto'),''));
    for (const name of device[fields.codec.value]) list.add(new Option(name,name));
}
function render() {
    for (const input of form.elements) {
        if (!(input.name in settings) || input.name === 'video_encoder') continue;
        if (input.type === 'checkbox') input.checked = settings[input.name];
        else input.value = settings[input.name];
    }
    encoders();
    if (device[fields.codec.value].includes(settings.video_encoder)) fields.video_encoder.value = settings.video_encoder;
    $('#resolution').hidden = !fields.virtual.checked;
    fields.new_display.disabled = !fields.virtual.checked;
    const labels = [fields.audio.checked && t('音频','Audio'), fields.control.checked && t('控制','Control'),
        fields.codec.selectedOptions[0].text, fields.rate.value/1000 + ' Mbps'];
    $('#chips').replaceChildren(...labels.filter(Boolean).map(text => {
        const chip = document.createElement('span');
        chip.textContent = text;
        return chip;
    }));
}
fields.codec.onchange = encoders;
fields.virtual.onchange = () => $('#resolution').hidden = fields.new_display.disabled = !fields.virtual.checked;
$('#settings').onclick = () => { render(); $('dialog').showModal(); };
$('#cancel').onclick = () => $('dialog').close();
function read() {
    const p = Object.fromEntries(new FormData(form));
    for (const name of ['audio','control','sync']) p[name] = +fields[name].checked;
    return p;
}
form.onsubmit = e => {
    e.preventDefault();
    settings = read();
    try { localStorage.setItem('capture2',JSON.stringify(settings)); }
    catch { notice(t('无法保存设置','Settings cannot be saved')); }
    $('dialog').close();
};
$('dialog').onclose = render;

async function load() {
    const response = await fetch('/info',{cache:'no-store'});
    if (!response.ok) throw Error(response.status);
    device = await response.json();
    const root = document.documentElement;
    ['bg','card','accent','fg','ink','dark'].forEach((name,i) =>
        root.style.setProperty('--'+name,device.colors[Math.min(i,4)]));
    root.classList.toggle('locked',device.locked);
    $('#lock').hidden = !device.locked;
    $('#device').hidden = device.locked;
    if (!device.locked) render();
    return !device.locked;
}
function dots() { $('#dots').textContent = '●'.repeat(digits.length) + '○'.repeat(6-digits.length); }
async function enter(key) {
    if (checking || $('#lock').hidden) return;
    if (key === 'Backspace') digits = digits.slice(0,-1);
    else if (/^[0-9]$/.test(key)) digits += key;
    dots();
    if (digits.length !== 6) return;
    checking = true;
    try {
        const r = await fetch('/unlock',{method:'POST',headers:{'X-Pin':digits}});
        if (!r.ok || !await load()) notice(t('解锁失败','Unlock failed'));
        else notice('');
    } catch { notice(t('网络错误，请重试','Network error, retry')); }
    finally { checking = false; digits = ''; dots(); }
}
dots();
for (const digit of '123456789 0⌫') {
    const button = document.createElement(digit === ' ' ? 'div' : 'button');
    button.textContent = digit;
    button.onclick = () => enter(digit === '⌫' ? 'Backspace' : digit);
    $('#pad').append(button);
}
window.addEventListener('keydown',e => { if (!e.repeat) enter(e.key); });

let session, retryTimer, failures = 0;
function dispose() {
    clearTimeout(retryTimer);
    const old = session;
    session = null;
    if (!old) return;
    $('video').onerror = $('video').onloadeddata = null;
    clearTimeout(old.deadline);
    clearInterval(old.ping);
    old.release?.();
    $('aside').replaceChildren();
    old.ws.close();
    old.playback.stop();
}
function leave() {
    dispose();
    $('aside').replaceChildren();
    $('#stage').hidden = true;
    $('#home').hidden = false;
    if (document.fullscreenElement) document.exitFullscreen();
    notice('');
}
function start(retry=false, fallback=false) {
    dispose();
    const options = read();
    const Media = window.MediaSource || window.ManagedMediaSource;
    if (!Media) return notice(t('浏览器不支持 MSE','MSE unavailable'));
    if (options.codec === 'h265' && (fallback || !device.h265.length || !Media.isTypeSupported('video/mp4; codecs="hvc1.1.6.L93.B0"'))) {
        options.codec = 'h264';
        options.video_encoder = '';
        notice(t('已回退至 H.264','Using H.264'));
    } else notice(t('正在连接…','Connecting…'));
    if (options.audio && (!device.opus || !Media.isTypeSupported(opusMime))) {
        options.audio = 0;
        notice(t('音频不可用','Audio unavailable'));
    }
    if (!retry) failures = 0;
    const query = new URLSearchParams({...options,retry:+retry});
    const ws = new WebSocket('ws://' + location.host + '/live?' + query);
    const current = session = {ws};
    ws.binaryType = 'arraybuffer';
    $('#home').hidden = true;
    $('#stage').hidden = false;
    function failed() {
        if (current !== session) return;
        if (options.codec === 'h265') return start(true,true);
        leave();
        notice(t('串流启动失败，请检查日志和设置','Start failed. Check logs and settings.'));
    }
    try { current.playback = player(options,failed); }
    catch { current.playback = {stop(){}}; failed(); return; }
    current.deadline = setTimeout(failed,18000);
    $('video').onloadeddata = () => {
        clearTimeout(current.deadline);
        failures = 0;
        if ($('#message').textContent === t('正在连接…','Connecting…')) notice('');
    };
    $('video').onerror = failed;
    let active = false;
    current.release = controls(data => {
        if (active && ws.readyState === WebSocket.OPEN) ws.send(data);
    },options.control,leave,() => start());
    ws.onopen = () => {
        if (current !== session) return;
        current.ping = setInterval(() => { if (ws.readyState === 1) ws.send('ping'); },10000);
    };
    ws.onmessage = event => {
        if (current !== session) return;
        if (typeof event.data === 'string') {
            if (event.data === 'ready') active = true;
            return;
        }
        if (new Uint8Array(event.data)[0] === 3)
            return prompt(t('从设备复制','Copy from device'),new TextDecoder().decode(new Uint8Array(event.data,1)));
        try { current.playback.feed(event.data); } catch { failed(); }
    };
    ws.onclose = event => {
        if (current !== session) return;
        const displaced = ['busy','replaced'].includes(event.reason);
        if (!displaced && (['failed','timeout'].includes(event.reason) || ++failures > 4)) return failed();
        dispose();
        controls(null,false,leave,() => start());
        if (displaced) {
            notice(t('其他浏览器已接管，点击重连可接管','Another browser took over. Reconnect manually.'),0);
            return;
        }
        notice(t('连接中断，正在重连…','Reconnecting…'));
        retryTimer = setTimeout(async () => {
            try {
                const ok = await load();
                if (session || $('#stage').hidden) return;
                if (!ok) return leave();
            } catch {}
            if (!session && !$('#stage').hidden) start(true,fallback);
        },1000*failures);
    };
}
$('#start').onclick = () => start();
window.addEventListener('pagehide',leave);
load().catch(() => {
    notice(t('加载失败，点击重试','Tap to retry'),0);
    $('#home').onclick = () => location.reload();
});

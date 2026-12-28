'use strict';

const $ = selector => document.querySelector(selector);
const zh = navigator.language.startsWith('zh');
const t = (cn,en) => zh ? cn : en;
document.documentElement.lang = t('zh','en');
if (!zh) for (const el of document.querySelectorAll('[data-en]')) el.textContent = el.dataset.en;
// Some touch browsers defer :active until the tap ends. Never intercept the click.
let pressed;
function releasePress() {
    pressed?.classList.remove('pressed');
    pressed = null;
}
document.addEventListener('pointerdown',e => {
    if (e.pointerType === 'mouse' || !e.isPrimary) return;
    releasePress();
    const target = e.target.closest('button,summary,input,select,label');
    pressed = target?.control || target;
    pressed?.classList.add('pressed');
});
for (const type of ['pointerup','pointercancel','lostpointercapture'])
    document.addEventListener(type,e => { if (e.isPrimary) releasePress(); },true);
window.addEventListener('blur',releasePress);

let toast;
function notice(message, ms=3200) {
    clearTimeout(toast);
    $('#message').hidden = !message;
    $('#message').textContent = message;
    if (ms) toast = setTimeout(() => $('#message').hidden = true,ms);
}

const form = $('#config'), fields = form.elements, dialog = $('dialog'), video = $('video');
$('#host').textContent = location.host;
let device, settings = {}, digits = '', checking = false;
try { settings = JSON.parse(localStorage.getItem('capture2') || '{}') || {}; } catch {}
function encoders() {
    const list = fields.video_encoder;
    list.replaceChildren(new Option(t('自动','Auto'),''));
    for (const name of device[fields.codec.value]) list.add(new Option(name,name));
}
function render() {
    form.reset();
    for (const input of form.elements) {
        if (!(input.name in settings) || input.name === 'video_encoder') continue;
        if (input.type === 'checkbox') input.checked = settings[input.name];
        else input.value = settings[input.name];
    }
    encoders();
    if (device[fields.codec.value].includes(settings.video_encoder)) fields.video_encoder.value = settings.video_encoder;
    fields.virtual.onchange();
    const labels = [fields.audio.checked && t('音频','Audio'), fields.control.checked && t('控制','Control'),
        fields.codec.selectedOptions[0].text, fields.rate.value/1000 + ' Mbps'];
    $('#chips').replaceChildren(...labels.filter(Boolean).map(text => {
        const chip = document.createElement('span');
        chip.textContent = text;
        return chip;
    }));
}
fields.codec.onchange = encoders;
fields.virtual.onchange = () => {
    $('#resolution').hidden = fields.new_display.disabled = !fields.virtual.checked;
    if (dialog.open && fields.virtual.checked) $('#resolution').scrollIntoView({block:'nearest'});
};
$('#settings').onclick = () => {
    $('details').open = fields.virtual.checked || !!fields.video_encoder.value || !!fields.video_codec_options.value;
    dialog.showModal();
    $('.options').scrollTop = 0;
};
$('#cancel').onclick = () => dialog.close();
function read() {
    const p = Object.fromEntries(new FormData(form));
    for (const name of ['audio','control','sync','virtual','stats']) p[name] = +fields[name].checked;
    return p;
}
form.onsubmit = e => {
    e.preventDefault();
    settings = read();
    try { localStorage.setItem('capture2',JSON.stringify(settings)); }
    catch { notice(t('无法保存设置','Settings cannot be saved')); }
    dialog.close();
};
dialog.onclose = render;

async function load(pin) {
    const response = pin ? await fetch('/unlock',{method:'POST',headers:{'X-Pin':pin}}) : await fetch('/info');
    if (response.status === 403) return false;
    if (!response.ok) throw Error(response.status);
    device = await response.json();
    const root = document.documentElement;
    ['bg','card','accent','fg','ink'].forEach((name,i) =>
        root.style.setProperty('--theme-'+name,device.colors[i]));
    showLock(device.locked);
    if (!device.locked) render();
    return !device.locked;
}
function showLock(locked) {
    document.documentElement.classList.toggle('locked',locked);
    $('#lock').hidden = !locked;
    $('#device').hidden = locked;
}
function dots() {
    const output = $('#dots');
    output.setAttribute('aria-label',t('已输入 ','Digits entered ') + digits.length + ' / 6');
    output.replaceChildren(...Array.from({length:6},(_,i) => document.createElement(i < digits.length ? 'b' : 'i')));
}
async function enter(key) {
    if (checking || $('#lock').hidden) return;
    if (key === 'Backspace') digits = digits.slice(0,-1);
    else if (/^[0-9]$/.test(key)) digits += key;
    dots();
    if (digits.length !== 6) return;
    checking = true;
    try {
        notice(await load(digits) ? '' : t('解锁失败','Unlock failed'));
    } catch { notice(t('网络错误，请重试','Network error, retry')); }
    finally { checking = false; digits = ''; dots(); }
}
dots();
for (const digit of '1234567890⌫') {
    const button = document.createElement('button');
    if (digit === '⌫') {
        button.setAttribute('aria-label',t('删除','Delete'));
        button.innerHTML = '<svg viewBox="0 0 24 24"><path d="M9 5H21V19H9L2 12ZM11 9L17 15M17 9L11 15"/></svg>';
    } else button.textContent = digit;
    button.onclick = () => enter(digit === '⌫' ? 'Backspace' : digit);
    $('#pad').append(button);
}
window.addEventListener('keydown',e => {
    if (!$('#lock').hidden && !e.repeat && (/^[0-9]$/.test(e.key) || e.key === 'Backspace')) {
        e.preventDefault();
        enter(e.key);
    }
});

let session, retryTimer, failures = 0;
function dispose() {
    clearTimeout(retryTimer);
    if (!session) return;
    video.onerror = video.onloadeddata = null;
    clearTimeout(session.deadline);
    session.stopMonitor?.();
    session.release?.();
    session.ws.close();
    session.playback?.stop();
    session = null;
}
function leave() {
    dispose();
    $('aside').replaceChildren();
    $('#stage').hidden = true;
    $('#home').hidden = false;
    if (document.fullscreenElement) document.exitFullscreen();
    notice('');
}
function supportsHEVC(media) {
    return ['hvc1.1.6.L93.B0','hvc1.1.6.L153.B0','hev1.1.6.L93.B0'].some(codec =>
        media.isTypeSupported('video/mp4; codecs="' + codec + '"'));
}
// Polling stays independent of the media clock. A static Android screen may send no frames.
function monitor(current, options) {
    const {ws} = current, stats = $('#stats');
    const started = performance.now();
    const gaps = [];
    let lastFrame, quality;
    function ahead(node) {
        const b = node.buffered, time = node.currentTime;
        for (let i=0;i<b.length;i++)
            if (b.start(i) <= time && time <= b.end(i)) return Math.round((b.end(i)-time)*1000);
        return 0;
    }
    let sample = started, ping = 0, rtt, frames = 0, previous = 0, stalled = 0, callback;
    function presented(now) {
        if (!stats.hidden) {
            if (lastFrame != null && now > lastFrame) gaps.push(now-lastFrame);
            lastFrame = now;
        }
        frames++;
        callback = video.requestVideoFrameCallback(presented);
    }
    callback = video.requestVideoFrameCallback?.(presented);
    current.pong = () => {
        if (ping) rtt = Math.round(performance.now()-ping);
        ping = 0;
    };
    const timer = setInterval(() => {
        if (ws.readyState !== WebSocket.OPEN) return;
        const now = performance.now(), elapsed = now-sample;
        const count = frames-previous;
        if ((count || callback == null && video.readyState >= 2) && now-started >= 10000) failures = 0;
        previous = frames;
        sample = now;
        if (!document.hidden && elapsed < 2500) {
            if (ping && now-ping > 20000) return current.interrupt();
            if (callback != null && video.readyState >= 2 && !count && current.packets >= 3 && !video.paused) {
                if (++stalled === 3 && video.buffered.length) {
                    const b = video.buffered;
                    video.currentTime = Math.max(b.start(b.length-1),b.end(b.length-1)-.04);
                }
                if (stalled >= 6) return current.interrupt();
            } else stalled = 0;
        } else {
            stalled = 0;
            ping = 0;
        }
        if (!ping && (!stats.hidden || !current.nextPing || now >= current.nextPing)) {
            ping = now;
            current.nextPing = now+10000;
            ws.send('ping');
        }
        if (!stats.hidden && !document.hidden && elapsed < 2500) {
            const audio = $('audio'), q = video.getVideoPlaybackQuality?.();
            const total = q && quality ? q.totalVideoFrames-quality.totalVideoFrames : 0;
            const dropped = total > 0 ? q.droppedVideoFrames-quality.droppedVideoFrames : -1;
            quality = q;
            const loss = dropped >= 0 && dropped <= total ? (100*dropped/total).toFixed(2)+'%' : '–';
            const fps = n => (1000*n/elapsed).toFixed(1);
            const p95 = gaps.length >= 10 ? gaps.sort((a,b)=>a-b)[Math.ceil(gaps.length*.95)-1].toFixed(1) : '–';
            const idle = !current.received && !count;
            stats.textContent = [
                options.codec.toUpperCase()+' · '+video.videoWidth+'×'+video.videoHeight+' · '+(current.bytes*.008/elapsed).toFixed(2)+' Mbps',
                idle ? t('暂无新帧','No new frames') : t('接收 ','In ')+fps(current.received)+' · '+t('呈现 ','Shown ')+(callback == null ? '–' : fps(count))+' FPS',
                'RTT '+(rtt ?? '–')+' ms · '+t('帧间隔 ','Gap ')+'P95 '+p95+' ms',
                t('视频缓冲 ','Video ')+ahead(video)+' ms'+(audio.src ? t(' · 音频缓冲 ',' · Audio ')+ahead(audio)+' ms' : ''),
                t('丢帧率 ','Dropped ')+loss
            ].join('\n');
            if (idle) lastFrame = null;
        } else {
            lastFrame = quality = null;
        }
        gaps.length = current.received = current.bytes = current.packets = 0;
    },1000);
    return () => {
        clearInterval(timer);
        if (callback != null) video.cancelVideoFrameCallback?.(callback);
        stats.hidden = true;
        stats.textContent = '';
    };
}
function start(retry=false, fallback=false) {
    dispose();
    const options = read();
    const Media = window.MediaSource || window.ManagedMediaSource;
    if (!Media) return notice(t('浏览器不支持 MSE','MSE unavailable'));
    if (options.codec === 'h265' && (fallback || !device.h265.length || !supportsHEVC(Media))) {
        options.codec = 'h264';
        options.video_encoder = options.video_codec_options = '';
        notice(t('已回退至 H.264','Using H.264'));
    } else notice(t('正在连接…','Connecting…'));
    if (options.audio && (!device.opus || !Media.isTypeSupported(opusMime))) {
        options.audio = 0;
        notice(t('音频不可用','Audio unavailable'));
    }
    if (!retry) failures = 0;
    delete options.stats;
    const query = new URLSearchParams({...options,retry:+retry});
    const ws = new WebSocket('ws://' + location.host + '/live?' + query);
    const current = session = {ws,bytes:0,packets:0,received:0};
    current.stopMonitor = monitor(current,options);
    ws.binaryType = 'arraybuffer';
    $('#home').hidden = true;
    $('#stage').hidden = false;
    controls();
    function failed() {
        if (current !== session) return;
        if (options.codec === 'h265' && failures <= 4) {
            if (ws.readyState === WebSocket.CLOSED) return start(true,true);
            current.downgrade = true;
            ws.close();
            return;
        }
        leave();
        notice(t('串流启动失败，请检查日志和设置','Start failed. Check logs and settings.'));
    }
    current.deadline = setTimeout(failed,18000);
    video.onloadeddata = () => {
        clearTimeout(current.deadline);
        if ($('#message').textContent === t('正在连接…','Connecting…')) notice('');
    };
    video.onerror = failed;
    ws.onmessage = ({data}) => {
        if (current !== session) return;
        if (data === 'pong') return current.pong();
        if (data === 'ready') {
            current.release = controls(inputSender(ws),options.control);
            $('#stats').hidden = !fields.stats.checked;
        } else if (new Uint8Array(data)[0] === 3) {
            prompt(t('从设备复制','Copy from device'),new TextDecoder().decode(new Uint8Array(data,1)));
        } else try {
            if (new Uint8Array(data)[0] === 1) {
                current.bytes += data.byteLength-9;
                current.packets++;
                if (!(new Uint8Array(data)[1] & 64)) current.received++;
            }
            current.playback.feed(data);
        } catch { failed(); }
    };
    current.interrupt = () => disconnected('stalled');
    ws.onclose = event => disconnected(event.reason);
    function disconnected(reason) {
        if (current !== session) return;
        if (reason === 'locked') { leave(); showLock(true); return; }
        const displaced = ['busy','replaced'].includes(reason);
        if (!displaced && (current.downgrade || ['failed','timeout'].includes(reason) || ++failures > 4)) return failed();
        dispose();
        controls();
        if (displaced) return notice(t('其他浏览器已接管，点击重连可接管','Another browser took over. Reconnect manually.'),0);
        notice(t('连接中断，正在重连…','Reconnecting…'));
        retryTimer = setTimeout(() => start(true,fallback),1000*failures);
    }
    try { current.playback = player(options,failed); } catch { failed(); }
}
$('#start').onclick = () => start();
window.addEventListener('pagehide',leave);
load().catch(() => {
    notice(t('加载失败，点击重试','Tap to retry'),0);
    $('#home').onclick = () => location.reload();
});

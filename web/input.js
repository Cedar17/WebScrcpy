'use strict';

// Only absolute moves supersede earlier positions. Keep relative HID deltas intact.
function inputSender(ws) {
    const moves = new Map();
    let timer;
    function flush() {
        clearTimeout(timer);
        timer = null;
        if (ws.readyState === WebSocket.OPEN) for (const packet of moves.values()) ws.send(packet);
        moves.clear();
    }
    function drain() {
        if (ws.bufferedAmount && ws.readyState === WebSocket.OPEN) timer = setTimeout(drain,8);
        else flush();
    }
    return packet => {
        if (ws.readyState !== WebSocket.OPEN) return;
        if (packet[0] === 2 && packet[1] === 2 && ws.bufferedAmount > 1024) {
            const id = new DataView(packet.buffer,packet.byteOffset).getUint32(6);
            moves.delete(id);
            moves.set(id,packet);
            timer ??= setTimeout(drain,8);
            return;
        }
        if (moves.size) flush();
        ws.send(packet);
    };
}

function controls(send, enabled) {
    const bar = $('aside');
    const events = new AbortController();
    const listen = (node, type, fn) => node.addEventListener(type, fn, {signal: events.signal, passive:false});
    function button(label, path, fn) {
        const b = document.createElement('button');
        b.title = label;
        b.setAttribute('aria-label', label);
        b.innerHTML = '<svg viewBox="0 0 24 24"><path d="' + path + '"/></svg>';
        b.onclick = fn;
        bar.append(b);
        return b;
    }
    bar.replaceChildren();
    button(t('退出','Exit'),'M5 5L19 19M19 5L5 19',leave);
    button(t('重新连接','Reconnect'),'M4 11a8 8 0 1 1 2 7M4 4v7h7',() => start());
    button(t('全屏','Fullscreen'),'M4 9V4H9M15 4H20V9M20 15V20H15M9 20H4V15',() => {
        if (document.fullscreenElement) document.exitFullscreen();
        else document.documentElement.requestFullscreen?.();
    });
    if (!send) return;
    listen(video,'pointerdown',() => {
        video.focus({preventScroll:true});
        const sound = $('audio');
        if (sound.src && sound.paused) sound.play().catch(() => {});
    });
    if (!enabled) return () => events.abort();
    const divider = () => bar.append(document.createElement('hr'));

    const emit = (...data) => send(Uint8Array.from(data));
    const u16 = n => [n >> 8,n & 255];
    const u32 = n => [...u16(n >>> 16),...u16(n)];
    const key = (code,up,meta=0) => emit(0,+up,...u32(code),...u32(0),...u32(meta));
    function tap(code) { key(code,false); key(code,true); }
    function hid(id,descriptor) {
        const name = new TextEncoder().encode('WebScrcpy ' + id);
        const report = hex(descriptor);
        emit(12,...u16(id),0x18,0xd1,...u16(id),name.length,...name,...u16(report.length),...report);
    }
    function report(id,...data) { emit(13,...u16(id),...u16(data.length),...data); }
    function toggle(id,descriptor,button) {
        const active = button.classList.toggle('active');
        if (active) hid(id,descriptor); else emit(14,...u16(id));
        button.setAttribute('aria-pressed',active);
        return active;
    }
    let dark = false, mouse = false, keyboard = false, nextVolume = 0;
    const pressed = new Set(), touches = new Map();
    divider();
    button(t('返回','Back'),'M17 4L6 12L17 20Z',() => tap(4));
    button(t('主页','Home'),'M20 12a8 8 0 1 1-16 0a8 8 0 1 1 16 0',() => tap(3));
    button(t('最近任务','Recents'),'M5 5H19V19H5Z',() => tap(187));
    divider();
    // A swipe may begin on Power. Let the browser distinguish taps from scrolling.
    let holdTimer, held = false, longPress = false;
    const power = button(t('电源','Power'),'M12 2V11M7 5a9 9 0 1 0 10 0',e => {
        if (!e.detail || !longPress) tap(26);
    });
    listen(power,'pointerdown',e => {
        if (!e.isPrimary || e.button !== 0) return;
        longPress = false;
        power.setPointerCapture(e.pointerId);
        holdTimer = setTimeout(() => {
            held = longPress = true;
            key(26,false);
        },350);
    });
    function releasePower() {
        clearTimeout(holdTimer);
        if (held) key(26,true);
        held = false;
    }
    listen(power,'lostpointercapture',e => { if (e.isPrimary) releasePower(); });
    listen(power,'contextmenu',e => e.preventDefault());
    function adjust(bit) {
        const now = performance.now();
        if (!nextVolume) hid(3,'050c0901a101150025017501950209e909ea8102750695018103c0');
        const delay = nextVolume ? Math.max(0,nextVolume-now) : 180;
        nextVolume = now + delay + 110;
        setTimeout(() => report(3,bit),delay);
        setTimeout(() => report(3,0),delay + 80);
    }
    const speaker = 'M3 9H7L12 5V19L7 15H3ZM15 12H22';
    button(t('音量加','Volume up'),speaker+'M18.5 8.5V15.5',() => adjust(1));
    button(t('音量减','Volume down'),speaker,() => adjust(2));
    button(t('旋转','Rotate'),'M3 9L9 3L21 15L15 21ZM15 3H21V9M9 21H3V15',() => emit(11));
    const shade = button(t('黑屏 / 恢复','Display off / on'),'M3 3L21 21M9 5Q17 4 22 12L19 15M5 7L2 12Q8 21 17 18M10 10A3 3 0 0 0 14 14',() => {
        dark = !dark;
        shade.classList.toggle('active',dark);
        shade.setAttribute('aria-pressed',dark);
        emit(10,+!dark);
    });
    divider();
    function paste(text) {
        if (!text) return;
        const data = new TextEncoder().encode(text);
        if (data.length > 262130) return notice(t('文本过长','Text too long'));
        send(bytes([9],new Uint8Array(8),[1],u32(data.length),data));
    }
    button(t('发送剪贴板','Paste to device'),'M8 5H4V21H20V5H16M8 3H16V7H8ZM12 18V10M9 13L12 10L15 13',
        () => paste(prompt(t('粘贴到设备','Paste to device'))));
    button(t('读取剪贴板','Read clipboard'),'M8 5H4V21H20V5H16M8 3H16V7H8ZM12 10V18M9 15L12 18L15 15',() => emit(8,0));
    listen(document,'paste',e => { e.preventDefault(); paste(e.clipboardData.getData('text')); });
    const kb = button(t('UHID 键盘','UHID keyboard'),'M2 5H22V19H2ZM6 10H7M11 10H12M16 10H17M8 15H16',() => {
        release();
        keyboard = toggle(1,'05010906a101050719e029e71500250175019508810295017508810395067508150025650507190029658100c0',kb);
    });
    const pointer = button(t('UHID 鼠标','UHID mouse'),'M5 10a7 7 0 0 1 14 0v4a7 7 0 0 1-14 0ZM12 4V10',() => {
        if (mouse) document.exitPointerLock?.();
        mouse = toggle(2,'05010902a1010901a1000509190129031500250195037501810295017505810305010930093109381581257f750895038106c0c0',pointer);
    });
    for (const b of [kb,pointer,shade]) b.setAttribute('aria-pressed','false');
    const keys = {
        Enter:[40,66], Escape:[41,111], Backspace:[42,67], Tab:[43,61], Space:[44,62],
        Minus:[45,69], Equal:[46,70], BracketLeft:[47,71], BracketRight:[48,72],
        Backslash:[49,73], Semicolon:[51,74], Quote:[52,75], Backquote:[53,68],
        Comma:[54,55], Period:[55,56], Slash:[56,76], CapsLock:[57,115],
        Insert:[73,124], Home:[74,3], PageUp:[75,92], Delete:[76,112], End:[77,123],
        PageDown:[78,93], ArrowRight:[79,22], ArrowLeft:[80,21], ArrowDown:[81,20], ArrowUp:[82,19],
        ControlLeft:[224,113],ShiftLeft:[225,59],AltLeft:[226,57],MetaLeft:[227,117],
        ControlRight:[228,114],ShiftRight:[229,60],AltRight:[230,58],MetaRight:[231,118]
    };
    for (let i=0;i<26;i++) keys['Key'+String.fromCharCode(65+i)] = [4+i,29+i];
    for (let i=0;i<10;i++) keys['Digit'+i] = [i ? 29+i : 39,7+i];
    for (let i=1;i<=12;i++) keys['F'+i] = [57+i,130+i];
    function keyboardReport() {
        const data = new Uint8Array(8);
        let slot = 2;
        for (const name of pressed) {
            const usage = keys[name][0];
            if (usage >= 224) data[0] |= 1 << (usage-224);
            else if (slot < data.length) data[slot++] = usage;
        }
        report(1,...data);
    }
    function keyboardEvent(e) {
        if (!keys[e.code]) return;
        if (!keyboard && (e.ctrlKey || e.metaKey) && e.code === 'KeyV') return;
        const up = e.type === 'keyup';
        if (up && !pressed.has(e.code)) return;
        if (!up && (e.code === 'Tab' && e.target !== video ||
                bar.contains(e.target) && (e.code === 'Enter' || e.code === 'Space'))) return;
        e.preventDefault();
        if (up) pressed.delete(e.code); else pressed.add(e.code);
        if (keyboard) keyboardReport();
        else key(keys[e.code][1],up,+e.shiftKey + 2*e.altKey + 4096*e.ctrlKey + 65536*e.metaKey);
    }
    listen(window,'keydown',keyboardEvent);
    listen(window,'keyup',keyboardEvent);
    const clamp = (x,max) => Math.max(0,Math.min(max-1,Math.floor(x)));
    function position(e) {
        const rect = video.getBoundingClientRect(), w = video.videoWidth, h = video.videoHeight;
        return [...u32(clamp((e.clientX-rect.left)*w/rect.width,w)),
            ...u32(clamp((e.clientY-rect.top)*h/rect.height,h)),...u16(w),...u16(h)];
    }
    const delta = n => Math.max(-127,Math.min(127,Math.round(n)));
    function touch(action,id,point) {
        const down = action === 0 || action === 2;
        emit(2,action,0,0,0,0,...u32(id),...point,...u16(down ? 65535 : 0),...u32(1),...u32(+down));
    }
    for (const [action,event] of ['pointerdown','pointerup','pointermove','pointercancel'].entries()) {
        listen(video,event,e => {
            if (!video.videoWidth) return;
            e.preventDefault();
            if (action === 0) video.setPointerCapture(e.pointerId);
            if (mouse && e.pointerType === 'mouse') {
                if (!action && !document.pointerLockElement) video.requestPointerLock?.()?.catch(() => {});
                report(2,e.buttons & 7,delta(e.movementX),delta(e.movementY),0);
                return;
            }
            if (!action && e.button !== 0) return tap(e.button === 2 ? 4 : 3);
            if (action && !touches.has(e.pointerId)) return;
            const point = position(e);
            touch(action,e.pointerId,point);
            if (action === 0 || action === 2) touches.set(e.pointerId,point);
            else touches.delete(e.pointerId);
        });
    }
    listen(video,'lostpointercapture',e => {
        const point = touches.get(e.pointerId);
        if (point) touch(1,e.pointerId,point);
        touches.delete(e.pointerId);
    });
    listen(video,'contextmenu',e => e.preventDefault());
    listen(video,'wheel',e => {
        e.preventDefault();
        if (mouse) report(2,0,0,0,-Math.sign(e.deltaY));
        else emit(3,...position(e),...u16(-Math.sign(e.deltaX)*2048),...u16(-Math.sign(e.deltaY)*2048),0,0,0,0);
    });
    function release() {
        releasePower();
        if (!keyboard) for (const name of pressed) key(keys[name][1],true);
        pressed.clear();
        if (keyboard) keyboardReport();
        if (mouse) report(2,0,0,0,0);
        for (const [id,point] of touches) touch(1,id,point);
        touches.clear();
    }
    listen(window,'blur',release);
    return () => {
        release();
        if (dark) emit(10,1);
        if (document.pointerLockElement) document.exitPointerLock();
        events.abort();
    };
}

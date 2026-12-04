export const remoteVideo = document.getElementById('remoteVideo');
const videoContainer = document.querySelector('.video-container');
const toast = document.getElementById('webscrcpy-toast');
let toastTimer;

export function showToast(message, duration) {
    toast.textContent = message;
    toast.classList.add('visible');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toast.classList.remove('visible'), duration);
}

for (const event of ['click', 'dblclick']) {
    remoteVideo.addEventListener(event, e => {
        e.preventDefault();
        e.stopPropagation();
    });
}

export function fullscreenPlayer() {
    if (document.fullscreenElement || document.webkitFullscreenElement) {
        const exit = document.exitFullscreen || document.webkitExitFullscreen;
        exit?.call(document);
    } else {
        const request = videoContainer.requestFullscreen || videoContainer.webkitRequestFullscreen;
        Promise.resolve(request?.call(videoContainer)).catch(console.error);
    }
}

function handleFullscreenChange() {
    videoContainer.classList.toggle('fullscreen', !!(document.fullscreenElement || document.webkitFullscreenElement));
    updateVideoCache();
}
document.addEventListener('fullscreenchange', handleFullscreenChange);
document.addEventListener('webkitfullscreenchange', handleFullscreenChange);

let videoRect = null;

export function updateVideoCache() {
    const {videoWidth: width, videoHeight: height} = remoteVideo;
    const rect = remoteVideo.getBoundingClientRect();
    videoRect = null;
    if (!width || !height || !rect.width || !rect.height) return false;
    const scale = Math.min(rect.width / width, rect.height / height);
    videoRect = {
        left: rect.left + (rect.width - width * scale) / 2,
        top: rect.top + (rect.height - height * scale) / 2,
        scale
    };
    return true;
}

new ResizeObserver(updateVideoCache).observe(remoteVideo);
remoteVideo.addEventListener('loadedmetadata', updateVideoCache);
remoteVideo.addEventListener('resize', updateVideoCache);
window.addEventListener('resize', updateVideoCache);

export function requestPointerLock() {
    const request = remoteVideo.requestPointerLock || remoteVideo.webkitRequestPointerLock;
    if (!request) return Promise.reject(new Error('Pointer Lock unavailable'));
    try { return Promise.resolve(request.call(remoteVideo)); }
    catch (error) { return Promise.reject(error); }
}

export function exitPointerLock() {
    const exit = document.exitPointerLock || document.webkitExitPointerLock;
    exit?.call(document);
}

export function getScreenCoordinates(clientX, clientY) {
    if (!updateVideoCache()) return null;
    return {
        x: Math.max(0, Math.min(Math.round((clientX - videoRect.left) / videoRect.scale), remoteVideo.videoWidth - 1)),
        y: Math.max(0, Math.min(Math.round((clientY - videoRect.top) / videoRect.scale), remoteVideo.videoHeight - 1))
    };
}

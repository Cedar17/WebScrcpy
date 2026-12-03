import {start, reconnect} from './connect.js';
import {fullscreenPlayer} from './viewport.js';
import './capabilities/keyboard.js';
import './capabilities/touch.js';
import './capabilities/scroll.js';
import './capabilities/clipboard.js';
import './capabilities/backlight.js';
import './capabilities/buttons.js';

document.getElementById('reconnectButton').addEventListener('click', reconnect);
document.getElementById('fullscreenButton').addEventListener('click', fullscreenPlayer);
window.addEventListener('DOMContentLoaded', () => start());

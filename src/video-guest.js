// Sandboxed preload, isolated from the page. There is no bridge to desktop APIs.
const { ipcRenderer, webFrame } = require('electron');

// The native video view has its own document. Apply this before the first paint
// on every Bilibili navigation, retaining wheel, keyboard and touch scrolling.
if (/(^|\.)bilibili\.com$/i.test(location.hostname)) {
  webFrame.insertCSS(
    `* { scrollbar-width: none !important; scrollbar-gutter: auto !important; }
     *::-webkit-scrollbar { display: none !important; width: 0 !important; height: 0 !important; }`,
    { cssOrigin: 'user' }
  );
}

let fit = false,
  suspended = false,
  current,
  restore,
  latest,
  last = '';
const report = () => {
  const state = {
    width: current?.videoWidth || 0,
    height: current?.videoHeight || 0,
    fitted: !!restore,
    paused: !current || current.paused,
    muted: !!current?.muted,
  };
  const signature = JSON.stringify(state);
  if (signature !== last) {
    last = signature;
    ipcRenderer.send('player:media', state);
  }
};

// Put the site's own playing element in the document top layer. Keep its parent,
// media source, playback position and events. Restore the page on mode changes.
function focusVideo(video) {
  if (!video.showPopover || video.hasAttribute('popover') || document.fullscreenElement) return;
  const original = new Map();
  const controls = video.controls;
  restore = () => {
    restore = null;
    if (video.matches(':popover-open')) video.hidePopover();
    video.removeAttribute('popover');
    video.controls = controls;
    for (const [key, [value, priority]] of original) video.style.setProperty(key, value, priority);
  };
  try {
    video.setAttribute('popover', 'manual');
    for (const [key, value] of Object.entries({
      position: 'fixed',
      inset: '0',
      width: '100vw',
      height: '100vh',
      'max-width': 'none',
      'max-height': 'none',
      'min-width': '0',
      'min-height': '0',
      'object-fit': 'contain',
      'object-position': 'center',
      padding: '0',
      margin: '0',
      border: '0',
      'border-radius': '0',
      background: '#080912',
      transform: 'none',
    })) {
      original.set(key, [video.style.getPropertyValue(key), video.style.getPropertyPriority(key)]);
      video.style.setProperty(key, value, 'important');
    }
    video.controls = true;
    video.showPopover();
  } catch {
    restore();
  }
}

function scan() {
  const videos = Array.from(document.querySelectorAll('video'));
  let best,
    score = 0;
  for (const video of videos) {
    if (suspended && !video.paused) video.pause();
    if (video.paused || video.ended || !video.videoWidth || !video.videoHeight) continue;
    const r = video.getBoundingClientRect();
    const visible =
      Math.max(0, Math.min(r.right, innerWidth) - Math.max(0, r.left)) *
      Math.max(0, Math.min(r.bottom, innerHeight) - Math.max(0, r.top));
    if (
      !visible ||
      (video !== latest && visible <= score) ||
      !video.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })
    )
      continue;
    best = video;
    score = visible;
    if (video === latest) break;
  }
  latest = null;
  // A paused focused video keeps its controls so it can be resumed.
  if (!best && current?.isConnected && current.videoWidth && current.paused) best = current;
  if (current !== best || !fit || suspended || !current?.matches(':popover-open')) restore?.();
  current = best;
  if (current && fit && !restore && !suspended) focusVideo(current);
  report();
}

let pending;
function schedule(event) {
  if (event?.type === 'playing') latest = event.target;
  if (pending) return;
  pending = setTimeout(() => {
    pending = undefined;
    scan();
  }, 80);
}
for (const name of ['playing', 'play', 'pause', 'ended', 'volumechange', 'loadedmetadata', 'emptied', 'resize']) {
  document.addEventListener(name, schedule, true);
}
window.addEventListener('resize', schedule);
window.addEventListener('scroll', schedule, true);
setInterval(() => {
  if (current || !document.hidden) scan();
}, 1000);
ipcRenderer.on('player:options', (_event, options) => {
  fit = options.fit;
  suspended = options.suspended;
  last = '';
  scan();
});
ipcRenderer.on('player:command', (_event, cmd) => {
  if (!current) return;
  if(cmd==='pause'){current.pause();return;}
  if(suspended)return;
  if (cmd === 'mute') current.muted = !current.muted;
  if (cmd === 'play') {
    if (current.paused) current.play().catch(() => {});
    else current.pause();
  }
});

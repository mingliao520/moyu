// Real file:// decoding in Electron. The fixture bytes below contain only
// two solid GIF colors and a silent one-second solid purple VP8 clip.
const { app, dialog } = require('electron');
const fs = require('node:fs'),
  path = require('node:path'),
  os = require('node:os');
const assert = require('node:assert/strict');
const { pathToFileURL } = require('node:url');
const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'moyu-wallpaper-')));
app.setPath('userData', dir);
app.disableHardwareAcceleration();
const config = path.join(dir, 'desktop-config.json');
const gif = path.join(dir, '动图 #1 20%.GIF');
const video = path.join(dir, '星空 #2 100%.webm');
const image = path.join(dir, '图片.png');
const invalid = path.join(dir, 'broken.mp4');
fs.writeFileSync(
  gif,
  Buffer.from(
    'R0lGODlhBAAEAPAAAIE98QAAACH/C05FVFNDQVBFMi4wAwEAAAAh+QQAFgAAACwAAAAABAAEAAACBISPCQUAIfkEABYAAAAsAAAAAAQABACA4X5JAAAAAgSEjwkFADs=',
    'base64'
  )
);
fs.writeFileSync(
  video,
  Buffer.from(
    'GkXfo59ChoEBQveBAULygQRC84EIQoKEd2VibUKHgQJChYECGFOAZwEAAAAAAAIHEU2bdLpNu4tTq4QVSalmU6yBoU27i1OrhBZUrmtTrIHGTbuMU6uEElTDZ1OsggETTbuMU6uEHFO7a1OsggHx7AEAAAAAAABZAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAVSalmoCrXsYMPQkBNgIRMYXZmV0GETGF2ZkSJiECPQAAAAAAAFlSua8iuAQAAAAAAAD/XgQFzxYgAAAAAAAAAAZyBACK1nIN1bmSIgQCGhVZfVlA4g4EBI+ODhA7msoDgkLCBILqBEpqBAlWwhFW5gQESVMNn0HNzzWPAi2PFiAAAAAAAAAABZ8iYRaOHRU5DT0RFUkSHi0xhdmMgbGlidnB4Z8ihRaOIRFVSQVRJT05Eh5MwMDowMDowMS4wMDAwMDAwMDAAH0O2dUCD54EAo7mBAACAkAIAnQEqIAASAABHCIWFiIWEiAICAnWqAgf5Ikwg/v5YKX/yA//yA//yA//kB/8OVPp22ACjlYEA+gCxAQABEBAAGAAYWC/0AAhwAKOVgQH0ALEBAAEQEAAYABhYL/QACHAAo5WBAu4AsQEAARAQABgAGFgv9AAIcAAcU7trkbuPs4EAt4r3gQHxggFo8IED',
    'base64'
  )
);
fs.writeFileSync(invalid, 'not a video');
fs.writeFileSync(config, JSON.stringify({ background: { type: 'image', image: gif } }));
const readBg = () => JSON.parse(fs.readFileSync(config, 'utf8')).background;
let pick, filters;
dialog.showOpenDialog = async (_win, options) => {
  filters = options.filters;
  return { canceled: !pick, filePaths: pick ? [pick] : [] };
};
const wait = (time = 75) => new Promise((resolve) => setTimeout(resolve, time));
const timeout = setTimeout(() => {
  console.error('wallpaper test timed out');
  app.exit(1);
}, 45000);
app.on('quit', () => {
  clearTimeout(timeout);
  fs.rmSync(dir, { recursive: true, force: true });
});
async function check(win) {
  const wc = win.webContents;
  const run = (s) => wc.executeJavaScript(s);
  const get = (selector) => 'document.querySelector(' + JSON.stringify(selector) + ')';
  const click = async (selector) => {
    await run(get(selector) + '.click();true');
    await wait();
  };
  const set = async (selector, value, event = 'change') => {
    await run(
      `(()=>{const field=${get(selector)};field.value=${JSON.stringify(value)};field.dispatchEvent(new Event('${event}',{bubbles:true}));return true})()`
    );
    await wait();
  };
  const until = async (label, check) => {
    for (let i = 0; i < 100; i++) {
      if (await check()) return;
      await wait(45);
    }
    throw Error('Timeout: ' + label + ' ' + (await run(get('#toast') + '.textContent')));
  };
  const select = async (file) => {
    pick = file;
    await click('#chooseBg');
  };
  const activeVideo = () =>
    run(
      '!!document.querySelector("#wallpaper video") && !document.querySelector("#wallpaper video").paused && document.querySelector("#wallpaper video").currentTime>0'
    );
  const reload = async () => {
    await new Promise((r) => {
      wc.once('did-finish-load', r);
      wc.reload();
    });
    await until('reload', () => run('!!document.getElementById("settingsButton")'));
  };
  win.setContentSize(1366, 768);
  await until('legacy GIF', () =>
    run('document.querySelector("#wallpaper img")?.naturalWidth===4 && innerWidth===1366')
  );
  const pixel = async () =>
    (await win.capturePage({ x: 1250, y: 580, width: 2, height: 2 })).toBitmap().subarray(0, 3);
  const first = await pixel();
  await until('GIF frame changes', async () => (await pixel()).some((v, i) => Math.abs(v - first[i]) > 45));
  fs.writeFileSync(image, (await win.capturePage({ x: 1150, y: 610, width: 20, height: 12 })).toPNG());
  await click('#settingsButton');
  assert.equal(await run(get('#bgType') + '.value'), 'gif');
  assert.equal(await run(get('#bgImage') + '.value'), gif);
  await set('#bgType', 'video');
  await select(null);
  assert.ok(filters[0].extensions.includes('mp4') && filters[0].extensions.includes('webm'));
  assert.equal(await run(get('#wallpaper img') + '.src'), pathToFileURL(gif).href);
  await select(video);
  await until('WebM playback', activeVideo);
  const info = await run(`(()=>{
    const v=window.firstWallpaper=document.querySelector('#wallpaper video');
    return [v.src,v.muted,v.loop,v.controls,v.videoWidth,getComputedStyle(v).objectFit,getComputedStyle(v).pointerEvents];
  })()`);
  assert.deepEqual(info, [pathToFileURL(video).href, true, true, false, 32, 'cover', 'none']);
  let time = await run('firstWallpaper.currentTime');
  await until('video loops', async () => {
    const next = await run('firstWallpaper.currentTime');
    const looped = next < time;
    time = next;
    return looped;
  });
  await set('#bgFit', 'contain');
  await set('#bgOverlay', '0.35', 'input');
  await set('#bgBlur', '5', 'input');
  assert.deepEqual(
    await run(
      `[firstWallpaper===document.querySelector('#wallpaper video'),getComputedStyle(firstWallpaper).objectFit,getComputedStyle(document.querySelector('#wallpaper')).filter,document.querySelectorAll('video').length]`
    ),
    [true, 'contain', 'blur(5px)', 1]
  );
  await click('#clearWallpaperEffects');
  assert.deepEqual(await run(`[firstWallpaper===document.querySelector('#wallpaper video'),
    getComputedStyle(document.querySelector('#wallpaper')).filter,
    document.getElementById('app').classList.contains('has-wallpaper-overlay'),
    firstWallpaper.videoWidth,firstWallpaper.videoHeight,getComputedStyle(firstWallpaper).objectFit]`),
    [true,'none',false,32,18,'contain']);
  assert.ok(await run("document.querySelector('#wallpaperResolution').textContent.includes('原始分辨率 32 × 18')"));
  await select(invalid);
  await until('unreadable video', () => run(get('#toast') + '.textContent.includes("无法读取视频")'));
  assert.equal(await run('firstWallpaper===document.querySelector("#wallpaper video")'), true);
  assert.equal(await run(get('#bgImage') + '.value'), video);
  await click('.modal-foot .primary-button');
  await until('saved', () => readBg().video === video);
  assert.equal(readBg().type, 'video');
  assert.equal(readBg().gif, gif);
  assert.equal(readBg().fit, 'contain');
  await reload();
  await until('restored video', activeVideo);
  win.hide();
  await until('pause on hide', () => run('document.querySelector("#wallpaper video").paused'));
  win.show();
  await until('resume on show', activeVideo);
  assert.equal(
    await run('window.previous=document.querySelector("#wallpaper video"); previous.src'),
    pathToFileURL(video).href
  );
  await click('#settingsButton');
  await set('#bgType', 'gif');
  await until('restored GIF', () => run('document.querySelector("#wallpaper img")?.naturalWidth===4'));
  assert.equal(await run('!previous.isConnected && previous.paused && !previous.hasAttribute("src")'), true);
  await set('#bgType', 'image');
  await select(image);
  await until('static image', () => run('document.querySelector("#wallpaper img")?.naturalWidth===20'));
  // Populate a real native File so that the drag path exercises webUtils.
  wc.debugger.attach();
  try {
    await run(
      "const filePick=document.createElement('input');filePick.type='file';filePick.id='testFile';document.body.append(filePick);true"
    );
    const { root } = await wc.debugger.sendCommand('DOM.getDocument');
    const { nodeId } = await wc.debugger.sendCommand('DOM.querySelector', {
      nodeId: root.nodeId,
      selector: '#testFile',
    });
    await wc.debugger.sendCommand('DOM.setFileInputFiles', { nodeId, files: [gif] });
    await run(`const dt=new DataTransfer();
      dt.items.add(document.getElementById('testFile').files[0]);
      document.querySelector('#wallpaperFiles').dispatchEvent(new DragEvent('drop',{bubbles:true,cancelable:true,dataTransfer:dt}));true`);
  } finally {
    wc.debugger.detach();
  }
  await until('GIF drop', () => run(get('#bgType') + '.value==="gif"'));
  assert.equal(await run(get('#bgImage') + '.value'), gif);
  assert.equal(await run('window.moyu.wallpaperURL("https://example.test/file.mp4")'), '');
  await set('#bgType', 'video');
  await until('resume', activeVideo);
  await set('#bgType', 'gradient');
  assert.equal(await run('document.querySelector("#wallpaper").childElementCount'), 0);
  assert.ok(await run('document.getElementById("wallpaper").style.background.includes("gradient")'));
  const setType = (type) =>
    `document.querySelector('#bgType').value='${type}';document.querySelector('#bgType').dispatchEvent(new Event('change',{bubbles:true}));`;
  await run(setType('video') + setType('color') + 'true');
  await wait(250);
  assert.equal(await run('document.querySelector("#wallpaper").childElementCount'), 0);
  await run(setType('video') + `document.querySelector('.modal-foot .primary-button').click();true`);
  await until('immediate save', () => readBg().type === 'video' && readBg().video === video);
  await until('video before reset', activeVideo);
  await click('#settingsButton');
  await click('#resetBg');
  assert.equal(await run(get('#bgType') + '.value'), 'twilight');
  assert.equal(await run('document.querySelector("#wallpaper").childElementCount'), 0);
  await click('.modal-foot .primary-button');
  await until('reset saved', () => readBg().type === 'twilight' && !readBg().video && !readBg().gif);
  const data = JSON.parse(fs.readFileSync(config, 'utf8'));
  data.background = { type: 'video', video: path.join(dir, 'missing.mp4') };
  fs.writeFileSync(config, JSON.stringify(data));
  await reload();
  await until('missing video falls back', () =>
    run('document.querySelector("#wallpaper").style.background.includes("twilight.svg")')
  );
  assert.equal(await run('document.querySelector("#wallpaper").childElementCount'), 0);
  console.log(
    'PASS animated GIF, muted WebM looping, preview, effects, switching, GIF drop, immediate save, reload, cleanup and fallback'
  );
}
app.once('browser-window-created', (_e, win) => {
  win.webContents.once('did-finish-load', () =>
    check(win)
      .then(() => app.exit(0))
      .catch((err) => {
        console.error(err);
        app.exit(1);
      })
  );
});
require('../main.js');

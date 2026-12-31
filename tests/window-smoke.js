const { app, screen } = require('electron');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'moyu-window-'));
const file = path.join(dir, 'desktop-config.json');
app.setPath('userData', dir);
app.disableHardwareAcceleration();
fs.writeFileSync(path.join(dir,'desktop-config.json'),JSON.stringify({version:3,items:[],desktop:{},widgets:[{id:'note',type:'note',visible:false}]}));
// The real BrowserWindow receives pointer input. Supply a predictable work area
// and global cursor even when running without an interactive display.
let area = { x: 0, y: 0, width: 1366, height: 728 };
let cursor = { x: 960, y: 300 };
const display = () => ({ id: 1, workArea: area, bounds: area });
app.whenReady().then(() => {
  screen.getDisplayNearestPoint = display;
  screen.getCursorScreenPoint = () => cursor;
  screen.getAllDisplays = () => [display()];
  screen.getDisplayMatching = display;
});
const sleep = (ms = 100) => new Promise((resolve) => setTimeout(resolve, ms));
async function until(test, description) {
  for (let n = 0; n < 100; n++) {
    if (await test()) return;
    await sleep(30);
  }
  throw Error('Timeout: ' + description);
}
async function verify(win) {
  const wc = win.webContents;
  const run = (code) => wc.executeJavaScript(code);
  const click = async (selector) => {
    await run(`document.querySelector('${selector}').click(); true`);
    await sleep();
  };
  const settings = async () => {
    await click('#settingsButton');
    await click('[data-tab="layout"]');
  };
  const save = () => click('.modal-foot .primary-button');
  const read = () => JSON.parse(fs.readFileSync(file, 'utf8')).desktop;
  const moving = () => run("document.getElementById('app').classList.contains('moving-window')");
  const start = { x: 580, y: 510 };
  const down = async (point = start) => {
    const bounds = win.getBounds();
    cursor = { x: bounds.x + point.x, y: bounds.y + point.y };
    wc.sendInputEvent({ type: 'mouseMove', ...point });
    wc.sendInputEvent({
      type: 'mouseDown',
      button: 'left',
      modifiers: ['leftButtonDown'],
      ...point,
      clickCount: 1,
    });
    await sleep(55);
  };
  const move = async (dx, dy) => {
    cursor = { x: cursor.x + dx, y: cursor.y + dy };
    const { x, y } = win.getBounds();
    wc.sendInputEvent({
      type: 'mouseMove',
      button: 'left',
      modifiers: ['leftButtonDown'],
      x: cursor.x - x,
      y: cursor.y - y,
    });
    await sleep();
  };
  const up = async () => {
    const { x, y } = win.getBounds();
    wc.sendInputEvent({ type: 'mouseUp', button: 'left', x: cursor.x - x, y: cursor.y - y, clickCount: 1 });
    await sleep();
  };
  await until(() => run('!!document.querySelector("#settingsButton")'), 'desktop ready');
  assert.deepEqual(win.getBounds(), area);
  assert.equal(await run('document.getElementById("windowEdges").offsetWidth'), 0);
  await settings();
  assert.ok(
    await run('document.querySelector("[value=full]").checked && document.querySelector("#windowLocked").checked')
  );
  await click('[value="half"]');
  const half = { ...area, width: 683, x: 683 };
  assert.deepEqual(win.getBounds(), half);
  await save();
  assert.equal(await run(`document.elementFromPoint(${start.x},${start.y}).id`), 'desktopItems');
  await down();
  await sleep(460);
  assert.equal(await moving(), false);
  await move(-75, 30);
  await up();
  assert.deepEqual(win.getBounds(), half);

  await settings();
  await click('#windowLocked');
  await click('#locked');
  await save();
  assert.equal(read().window.locked, false);
  assert.equal(read().locked, true);
  // A quick click, a premature drag or a hold over a widget must not move the desktop.
  await down();
  await up();
  await down();
  await move(-25, 0);
  await sleep(410);
  assert.equal(await moving(), false);
  await up();
  await down({ x: 80, y: 60 });
  await sleep(440);
  assert.equal(await moving(), false);
  await up();
  assert.deepEqual(win.getBounds(), half);
  await down();
  await until(moving, 'long press started');
  await move(-125, 18);
  assert.deepEqual(win.getBounds(), { ...half, x: 558, y: 18 });
  await run("document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape'}))");
  await up();
  assert.deepEqual(win.getBounds(), half);
  await down();
  await until(moving, 'second long press');
  await move(-125, 18);
  await move(-25, 7);
  await up();
  const moved = { ...half, x: 533, y: 25 };
  assert.deepEqual(win.getBounds(), moved);
  await until(() => read().window.position, 'position persisted');
  assert.deepEqual(read().window.position, { x: 533 / 1366, y: 25 / 728, displayId: 1 });
  await settings();
  await click('#windowLocked');
  await save();
  assert.deepEqual(win.getBounds(), moved);
  const loaded = new Promise((resolve) => wc.once('did-finish-load', resolve));
  wc.reload();
  await loaded;
  await until(() => run('!!document.querySelector("#settingsButton")'), 'reload');
  await settings();
  assert.ok(
    await run('document.querySelector("[value=half]").checked && document.querySelector("#windowLocked").checked')
  );
  await save();
  await run("document.dispatchEvent(new KeyboardEvent('keydown',{key:'Home',ctrlKey:true,shiftKey:true}))");
  await until(() => win.getBounds().x === 683, 'reset shortcut');
  assert.deepEqual(win.getBounds(), half);
  for (const [width, height] of [
    [1920, 1040],
    [1280, 660],
    [1024, 600],
    [768, 704],
  ]) {
    area = { ...area, width, height };
    screen.emit('display-metrics-changed', {}, display(), ['workArea']);
    await until(() => run(`innerWidth===${width / 2} && innerHeight===${height}`), 'monitor changed');
    assert.deepEqual(win.getBounds(), { ...area, width: width / 2, x: width / 2 });
    await settings();
    assert.equal(
      await run(
        `(()=>{const m=document.querySelector('.modal-body');return m.scrollWidth>m.clientWidth || m.scrollHeight>m.clientHeight})()`
      ),
      false
    );
    await save();
  }
  await settings();
  await click('[value="full"]');
  await save();
  assert.deepEqual(win.getBounds(), area);
  assert.deepEqual(read().window, { width: 'full', locked: true, position: null });
  await settings();
  await click('#windowLocked');
  await save();
  assert.equal(win.isResizable(), true);
  // Move only the OS cursor. The native window must follow even if no
  // pointermove reaches Chromium after the initial hold.
  const wallpaper = await run(`(()=>{for(let x=innerWidth-20;x>10;x-=10){
    if(document.elementFromPoint(x,180).id==='desktopItems')return {x,y:180};
  }})()`);
  assert.ok(wallpaper);
  await down(wallpaper);
  await until(moving, 'hold on full desktop');
  assert.deepEqual(win.getBounds(), area);
  cursor = { x: cursor.x - 75, y: cursor.y + 38 };
  await until(() => win.getBounds().width === 614, 'native window restored on Windows desktop');
  const floating = win.getBounds();
  assert.equal(floating.height, 563);
  cursor = { x: cursor.x - 28, y: cursor.y + 21 };
  await until(() => win.getBounds().x === floating.x - 28, 'global cursor movement');
  assert.equal(win.getBounds().y, floating.y + 21);
  await run("document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape'}))");
  await up();
  assert.deepEqual(win.getBounds(), area);
  await down(wallpaper);
  await until(moving, 'hold to detach');
  cursor = { x: cursor.x - 25, y: cursor.y + 24 };
  await until(() => win.getBounds().height === 563, 'floating height');
  await up();
  const restored = win.getBounds();
  await until(() => read().window.width === 'custom', 'floating state saved');
  cursor = { x: 200, y: 200 };
  await sleep(90);
  assert.deepEqual(win.getBounds(), restored);
  await settings();
  await click('[value="full"]');
  await save();
  assert.deepEqual(win.getBounds(), area);
  const size = (width, height) => ({ width, height });
  const corner = { x: 5, y: 5 };
  const edgeAt = (point) => run(`document.elementFromPoint(${point.x},${point.y}).dataset.edge`);
  assert.equal(await edgeAt(corner), 'nw');
  await down(corner);
  await move(100, 55);
  assert.deepEqual(win.getBounds(), { x: 100, y: 55, width: 668, height: 649 });
  await move(43, 36);
  assert.deepEqual(win.getBounds(), { x: 143, y: 91, width: 625, height: 613 });
  await run("document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape'}))");
  await up();
  assert.deepEqual(win.getBounds(), area);
  assert.equal(read().window.width, 'full');
  await down(corner);
  await move(143, 91);
  await up();
  const custom = { x: 143, y: 91, width: 625, height: 613 };
  assert.deepEqual(win.getBounds(), custom);
  await until(() => read().window.width === 'custom', 'corner drag saved');
  assert.deepEqual(read().window.size, size(625, 613));
  assert.equal(await edgeAt({ x: 620, y: 330 }), 'e');
  await down({ x: 620, y: 330 });
  await move(-34, 11);
  await up();
  assert.deepEqual(win.getBounds(), { ...custom, width: 591 });
  await down({ x: 275, y: 608 });
  await move(18, -58);
  await up();
  assert.deepEqual(win.getBounds(), { ...custom, width: 591, height: 555 });
  const blank = await run(`(()=>{
    for (let x=innerWidth-12; x>12; x-=10) for(let y=14;y<innerHeight-12;y+=10) {
      if(document.elementFromPoint(x,y).id==='desktopItems')return {x,y};
    }
  })()`);
  assert.ok(blank);
  await down(blank);
  await until(moving, 'custom desktop starts moving');
  await move(-95, -66);
  await up();
  const free = { x: 48, y: 25, width: 591, height: 555 };
  assert.deepEqual(win.getBounds(), free);
  await settings();
  assert.equal(await run('document.querySelector("input[name=windowWidth]:checked")'), null);
  assert.equal(await run('document.querySelector("#sizeReadout").textContent'), '591 × 555');
  await click('#windowLocked');
  await save();
  assert.deepEqual(win.getBounds(), free);
  assert.equal(await edgeAt(corner), undefined);
  assert.equal(win.isResizable(), false);
  assert.equal(read().window.locked, true);
  assert.deepEqual(read().window.size, size(591, 555));
  const ready = new Promise((resolve) => wc.once('did-finish-load', resolve));
  wc.reload();
  await ready;
  await until(() => run('!!document.querySelector("#settingsButton")'), 'custom desktop reload');
  assert.deepEqual(win.getBounds(), free);
  await settings();
  await click('#windowLocked');
  const enterSize = (width, height) =>
    run(`(()=>{
    const w=document.querySelector("#desktopWidth"), h=document.querySelector("#desktopHeight");
    w.value=${width}; h.value=${height}; w.dispatchEvent(new Event('input',{bubbles:true}));
  })()`);
  await enterSize(200, 20);
  await click('#customSize button');
  assert.deepEqual(win.getBounds(), free);
  await enterSize(541, 478);
  await click('#customSize button');
  assert.deepEqual(win.getBounds(), { ...free, width: 541, height: 478 });
  await enterSize(517, 492);
  await save();
  assert.deepEqual(win.getBounds(), { ...free, width: 517, height: 492 });
  assert.deepEqual(read().window.size, size(517, 492));
  await settings();
  await click('#resetWindow');
  assert.deepEqual(win.getBounds(), { x: 126, y: 106, width: 517, height: 492 });
  await click('[value="half"]');
  await save();
  assert.deepEqual(win.getBounds(), { x: 384, y: 0, width: 384, height: 704 });
  assert.deepEqual(read().window, { width: 'half', position: null, locked: false });
  console.log(
    'Window smoke passed: presets, free resize and drag, locks, cancellation, custom dimensions, reload and reset'
  );
}
app.once('browser-window-created', (_e, win) => {
  win.webContents.once('did-finish-load', () => {
    verify(win).then(
      () => app.exit(0),
      (error) => {
        console.error(error);
        app.exit(1);
      }
    );
  });
});
app.on('quit', () => fs.rmSync(dir, { recursive: true, force: true }));
require('../main.js');

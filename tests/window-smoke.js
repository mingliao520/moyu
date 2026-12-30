const { app, screen } = require('electron');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'moyu-window-'));
const file = path.join(dir, 'desktop-config.json');
app.setPath('userData', dir);
app.disableHardwareAcceleration();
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
  console.log(
    'Window smoke passed: width, independent locks, gestures, cancellation, restore and display changes'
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

// Run via Electron so that the preload, config IPC and real app quit path are all exercised.
const { app, BrowserWindow } = require('electron');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'moyu-smoke-'));
app.setPath('userData', dir);
app.disableHardwareAcceleration();
const file = path.join(dir, 'desktop-config.json');
fs.writeFileSync(
  file,
  JSON.stringify({
    version: 1,
    note: '原有内容',
    widgets: [{ type: 'calendar', id: 'calendar', x: 580, y: 26, w: 245, h: 175, visible: true }],
    background: { type: 'color', color: '#102030' },
    dock: { visible: false },
  })
);
const timeout = setTimeout(() => {
  console.error('App did not exit');
  app.exit(1);
}, 20000);
app.on('web-contents-created', (_event, contents) => {
  contents.once('did-finish-load', async () => {
    try {
      // Headless environments can initially report a 1x1 work area.
      BrowserWindow.fromWebContents(contents).setContentSize(1366, 768);
      await contents.executeJavaScript(`new Promise(resolve => {
        const ready = () => innerWidth >= 760 && document.querySelector('.note-area')?.clientWidth > 120 ? resolve(true) : setTimeout(ready, 30);
        ready();
      })`);
      const result = await contents.executeJavaScript(`(() => {
        const days = document.querySelectorAll('.calendar-grid b');
        const grid = document.querySelector('.calendar-grid');
        const note = document.querySelector('.note-area');
        return [days.length, grid.scrollHeight <= grid.clientHeight, note.scrollHeight <= note.clientHeight, note.value];
      })()`);
      assert.ok(result[0] >= 28 && result[0] <= 31);
      assert.deepEqual(result.slice(1), [true, true, '原有内容']);
      await contents.executeJavaScript(`(() => {
        const note = document.querySelector('.note-area');
        note.value += '，退出前输入';
        note.dispatchEvent(new Event('input'));
        document.getElementById('settingsButton').click();
        document.querySelector('.quit-button').click();
      })()`);
    } catch (error) {
      console.error(error);
      app.exit(1);
    }
  });
});
app.once('will-quit', () => {
  clearTimeout(timeout);
  const config = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (
    config.note !== '原有内容，退出前输入' ||
    config.background.color !== '#102030' ||
    config.dock.visible !== false
  ) {
    console.error('Config not saved correctly');
    app.exit(1);
    return;
  }
  console.log('PASS: legacy config, setting visibility, calendar, note, save and quit');
});
process.once('exit', () => fs.rmSync(dir, { recursive: true, force: true }));
require('../main.js');

// Use the real desktop, IPC and disk copies. Replace native pickers and OS launches with test doubles.
const { app, dialog, shell } = require('electron');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'moyu-files-')));
app.setPath('userData', dir);
app.disableHardwareAcceleration();
const configPath = path.join(dir, 'desktop-config.json');
const read = () => JSON.parse(fs.readFileSync(configPath, 'utf8'));
const saveTo = path.join(dir, '我的收纳');
const other = path.join(dir, '新目录');
fs.mkdirSync(saveTo);
fs.mkdirSync(other);
function fixture(name) {
  const file = path.join(dir, name);
  fs.writeFileSync(file, 'test ' + name);
  return file;
}
const exe = fixture('Tool.exe'),
  image = fixture('相册.png'),
  doc = fixture('文档.txt');
fs.writeFileSync(
  configPath,
  JSON.stringify({
    version: 3,
    settings: { confirmDelete: false },
    folders: [{ id: 'work', name: '工作' }],
    items: [
      { id: 'app', name: 'Tool', type: 'exe', target: exe },
      { id: 'pic', name: '旧照片', type: 'image', target: image },
      { id: 'folder', name: '工作', type: 'folder', target: 'work' },
    ],
    recent: [{ id: 'app' }],
    pinnedIds: ['app'],
  })
);
let picks = [],
  opened;
dialog.showOpenDialog = async () => ({ canceled: !picks.length, filePaths: picks });
shell.openPath = async (target) => {
  opened = target;
  return '';
};
const delay = (ms = 80) => new Promise((r) => setTimeout(r, ms));
const timeout = setTimeout(() => {
  console.error('Desktop files test timeout');
  app.exit(2);
}, 45000);
app.on('quit', () => {
  clearTimeout(timeout);
  fs.rmSync(dir, { recursive: true, force: true });
});
app.once('browser-window-created', (_event, win) => {
  const wc = win.webContents;
  const run = (code) => wc.executeJavaScript(code);
  const click = async (selector) => {
    await run(`document.querySelector(${JSON.stringify(selector)}).click(); true`);
    await delay();
  };
  const until = async (predicate) => {
    for (let i = 0; i < 100; i++) {
      if (await predicate()) return;
      await delay(40);
    }
    throw Error('Timeout: ' + predicate + ' ' + (await run('document.querySelector("#toast").textContent')));
  };
  const ready = () =>
    until(() => run("!!document.querySelector('#settingsButton') && !document.querySelector('#app').inert"));
  const menu = async (selector, label) => {
    await run(`document.querySelector('${selector}').dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,cancelable:true,clientX:460,clientY:150}));
     [...document.querySelectorAll('#contextMenu button')].find(b=>b.textContent==='${label}').click();true`);
    await delay();
  };
  const key = async (key) => {
    await run(
      `document.activeElement.dispatchEvent(new KeyboardEvent('keydown',{key:'${key}',bubbles:true,cancelable:true}))`
    );
    await delay();
  };
  const rename = async (name) => {
    await run(`document.querySelector('#renameName').value=${JSON.stringify(name)}`);
    await key('Enter');
  };
  const dataTab = async () => {
    await click('#settingsButton');
    await click('[data-tab="data"]');
  };
  const submit = '.modal-foot .primary-button';
  const tool = '.desktop-item[data-id="app"]',
    pic = '.desktop-item[data-id="pic"]',
    folder = '.desktop-item[data-id="folder"]';
  const resize = async (w, h) => {
    win.setContentSize(w, h);
    await delay(250);
  };
  const fits = async () =>
    assert.ok(
      await run(
        `(()=>{const el=document.querySelector('.modal-body');return el.scrollHeight<=el.clientHeight+1&&el.scrollWidth<=el.clientWidth+1})()`
      ),
      'modal content overflow'
    );
  wc.once('did-finish-load', async () => {
    try {
      await resize(1366, 768);
      await ready();
      await menu(tool, '重命名快捷方式');
      assert.deepEqual(await run('[document.activeElement.id,document.activeElement.selectionEnd]'), [
        'renameName',
        4,
      ]);
      await rename('   ');
      await rename('  剪辑 <A>  ');
      assert.equal(read().items[0].name, '剪辑 <A>');
      assert.equal(read().items[0].target, exe);
      assert.equal(await run("document.querySelector('[data-recent=app]').title"), '剪辑 <A>');
      assert.equal(await run("document.querySelector('[data-pin=app]').title"), '剪辑 <A>');
      await key('F2');
      await key('Escape');
      assert.equal(await run("document.querySelector('#renameName')"), null);
      await run(`document.querySelector('${tool}').focus();document.querySelector('${tool}').click();true`);
      await key('F2');
      await rename('剪辑工具');
      await menu(tool, '打开');
      assert.equal(opened, exe);
      await menu('#desktopItems', '设置收纳目录');
      await click('#chooseStorage');
      assert.equal(fs.existsSync(path.join(dir, 'storage.json')), false);
      picks = [saveTo];
      await click('#chooseStorage');
      assert.equal(await run('document.querySelector(".storage-path").textContent'), saveTo);
      assert.deepEqual(fs.readdirSync(saveTo), []);
      await fits();
      await resize(760, 520);
      await fits();
      await resize(1366, 768);
      await click('#openStorage');
      assert.equal(opened, saveTo);
      await click(submit);
      await menu(pic, '复制到收纳目录');
      const copy = path.join(saveTo, '相册.png');
      await until(() => read().items[1].target === copy);
      assert.equal(fs.readFileSync(copy, 'utf8'), fs.readFileSync(image, 'utf8'));
      await click('[data-modal-action="0"]');
      assert.equal(read().items[1].sourcePath,image);
      picks = [doc];
      await click('#addButton');
      await click('#chooseTarget');
      await run('document.querySelector("#newName").value="资料";document.querySelector("#newNote").value="说明"');
      await click(submit);
      await until(() => read().items.length === 4);
      const added = read().items.at(-1);
      assert.equal(added.target, path.join(saveTo, '文档.txt'));
      assert.equal(added.name, '资料');
      assert.equal(added.note, '说明');
      picks = [image, exe, path.join(dir, 'missing.jpg')];
      await click('#addButton');
      await click('#chooseTarget');
      await until(() => read().items.length === 6);
      assert.equal(read().items.at(-1).target, exe);
      assert.equal(read().items.at(-2).target, path.join(saveTo, '相册 (2).png'));
      assert.match(await run('document.querySelector("#modalTitle").textContent'), /收纳失败 1 项/);
      await click('[data-modal-action="0"]');
      await menu(folder, '重命名快捷方式');
      await rename('收藏');
      await click(folder);
      assert.equal(await run('document.querySelector("#explorerTitle").textContent'), '收藏');
      picks = [doc];
      await click('#folderAdd');
      await until(() => read().items.length === 7);
      await run("document.querySelector('.folder-entry').focus();true");
      await key('F2');
      await rename('会议');
      assert.equal(read().items.at(-1).name, '会议');
      assert.equal(read().items.at(-1).parentId, 'work');
      assert.equal(read().items.at(-1).target, path.join(saveTo, '文档 (2).txt'));
      await click('#folderClose');
      // A native Chromium File object is needed for Electron's webUtils.getPathForFile.
      const dragged = fixture('拖入.jpg');
      wc.debugger.attach();
      try {
        await run(
          "const picker=document.createElement('input');picker.type='file';picker.id='testPicker';document.body.append(picker);true"
        );
        const { root } = await wc.debugger.sendCommand('DOM.getDocument');
        const { nodeId } = await wc.debugger.sendCommand('DOM.querySelector', {
          nodeId: root.nodeId,
          selector: '#testPicker',
        });
        await wc.debugger.sendCommand('DOM.setFileInputFiles', { nodeId, files: [dragged] });
        await run(`const dataTransfer=new DataTransfer();
        dataTransfer.items.add(document.getElementById('testPicker').files[0]);
        document.getElementById('desktopItems').dispatchEvent(new DragEvent('drop',{bubbles:true,cancelable:true,dataTransfer,clientX:910,clientY:410}));true`);
      } finally {
        wc.debugger.detach();
      }
      await until(() => read().items.length === 8);
      assert.equal(read().items.at(-1).target, path.join(saveTo, '拖入.jpg'));
      assert.equal(fs.readFileSync(dragged, 'utf8'), 'test 拖入.jpg');
      fs.unlinkSync(image);
      await new Promise((resolve) => {
        wc.once('did-finish-load', resolve);
        wc.reload();
      });
      await ready();
      assert.equal(await run(`document.querySelector('${tool}').title`), '剪辑工具');
      await menu(pic, '打开');
      assert.equal(opened, copy);
      assert.equal(await run('(async()=> (await window.moyu.storageInfo()).directory)()'), saveTo);
      assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dir, 'storage.json'), 'utf8')), { directory: saveTo });
      await menu('#desktopItems', '打开收纳目录');
      assert.equal(opened, saveTo);
      await dataTab();
      picks = [other];
      await click('#chooseStorage');
      await click(submit);
      assert.equal(read().items[1].target, copy);
      fs.rmdirSync(other);
      picks = [doc];
      await click('#addButton');
      await click('#chooseTarget');
      await click(submit);
      assert.match(await run('document.querySelector("#toast").textContent'), /收纳失败/);
      assert.equal(read().items.length, 8);
      await click('#modalClose');
      await dataTab();
      await click('#disableStorage');
      await click(submit);
      await click('#addButton');
      await click('#chooseTarget');
      await click(submit);
      await until(() => read().items.length === 9);
      assert.equal(read().items.at(-1).target, doc);
      await menu(pic, '移除快捷方式');
      await until(() => read().items.length === 8);
      assert.ok(fs.existsSync(copy));
      assert.equal(fs.readFileSync(exe, 'utf8'), 'test Tool.exe');
      console.log(
        'PASS: menu and F2 rename, collections, configured storage, multi-file imports, file drop, copies, reload, path changes, missing disk, disable and remove'
      );
      app.exit(0);
    } catch (error) {
      console.error(error);
      app.exit(1);
    }
  });
});
require('../main.js');

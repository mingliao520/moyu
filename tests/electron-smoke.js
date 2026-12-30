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
    folders: [{ id: 'work', name: '工作目录', color: '#3377dd' }],
    items: [
      { id: 'virtual', type: 'folder', target: 'work', name: '工作目录' },
      { id: 'link', type: 'internal', target: 'note', name: '快速笔记', parentId: 'work' },
    ],
    note: '原有内容',
    widgets: [{ type: 'calendar', id: 'calendar', x: 580, y: 26, w: 245, h: 175, visible: true }],
    background: { type: 'color', color: '#102030' },
    dock: { visible: true, position: 'bottom', pinned: ['link', 'virtual', 'missing', 'link'] },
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
      const edges = await contents.executeJavaScript(`(() => {
        const find=s=>document.querySelector(s);
        const bounds=find('#desktop').getBoundingClientRect();
        const result=[bounds.left,innerWidth-bounds.right,find('.clock').getBoundingClientRect().left,find('.clock').getBoundingClientRect().top];
        // Move the clock and other panels out of the way of the leftmost cell.
        find('#settingsButton').click();
        find('[data-tab="widgets"]').click();
        const active=Array.from(document.querySelectorAll('[data-widget]:checked'),input=>input.dataset.widget);
        for(const type of active)find('[data-widget="'+type+'"]').click();
        find('#modalClose').click();
        for (const x of [1,innerWidth-1]) {
          const dataTransfer=new DataTransfer();
          dataTransfer.setData('text/moyu-item','virtual');
          document.elementFromPoint(x,180).dispatchEvent(new DragEvent('drop',{clientX:x,clientY:180,dataTransfer,bubbles:true,cancelable:true}));
          const icon=find('.desktop-item').getBoundingClientRect();
          result.push(x===1?icon.left===8:icon.right===innerWidth-8);
        }
        document.dispatchEvent(new KeyboardEvent('keydown',{key:',',ctrlKey:true}));
        find('[data-tab="widgets"]').click();
        for(const type of active)find('[data-widget="'+type+'"]').click();
        find('#modalClose').click();
        return result;
      })()`);
      assert.deepEqual(edges, [8, 8, 8, 8, true, true]);
      const shortcuts = await contents.executeJavaScript(`(() => {
        const find=selector=>document.querySelector(selector);
        const pins=()=>Array.from(document.querySelectorAll('.favorites [data-pin]'),button=>button.dataset.pin);
        const result=[!find('#dock'),find('#desktop').getBoundingClientRect().bottom===innerHeight-8,pins()];
        const transfer=new DataTransfer();
        transfer.setData('text/moyu-pin','link');
        find('[data-pin="virtual"]').dispatchEvent(new DragEvent('drop',{dataTransfer:transfer,bubbles:true,cancelable:true}));
        result.push(pins());
        find('#newFolderButton').click();
        result.push(!!find('#folderName'));
        find('#modalClose').click();
        find('.todo .widget-hide').click();
        find('#todoLauncherButton').click();
        result.push(document.activeElement.className);
        find('.note .widget-collapse').click();
        find('#noteLauncherButton').click();
        result.push(document.activeElement.className,find('.note-area').value);
        const dataTransfer=new DataTransfer();
        dataTransfer.setData('text/moyu-item','virtual');
        find('#desktopItems').dispatchEvent(new DragEvent('drop',{clientX:1150,clientY:innerHeight-1,dataTransfer,bubbles:true,cancelable:true}));
        result.push(find('.desktop-item').getBoundingClientRect().bottom===innerHeight-8);
        return result;
      })()`);
      assert.deepEqual(shortcuts, [
        true,
        true,
        ['link', 'virtual'],
        ['virtual', 'link'],
        true,
        'todo-input',
        'note-area',
        '原有内容',
        true,
      ]);
      const utilities = await contents.executeJavaScript(`(() => {
        const find = selector => document.querySelector(selector);
        const shortcut = key => document.dispatchEvent(new KeyboardEvent('keydown',{key, ctrlKey:true}));
        const hide = selector => {
          find(selector).dispatchEvent(new MouseEvent('contextmenu',{clientX:500,clientY:400,bubbles:true,cancelable:true}));
          Array.from(document.querySelectorAll('#contextMenu button')).find(b=>b.textContent==='隐藏组件').click();
        };
        const values = [find('#desktop').getBoundingClientRect().top,document.querySelectorAll('.widget.utility').length];
        const dataTransfer = new DataTransfer();
        dataTransfer.setData('text/moyu-item','virtual');
        find('#desktopItems').dispatchEvent(new DragEvent('drop',{clientX:960,clientY:1,dataTransfer,bubbles:true,cancelable:true}));
        values.push(find('.desktop-item').getBoundingClientRect().top);
        const input = find('#searchInput');
        input.value = '快速';
        input.dispatchEvent(new Event('input'));
        values.push(find('.desktop-item').dataset.id);
        hide('#searchInput');
        values.push(!find('#searchInput'),find('.desktop-item').dataset.id);
        shortcut('k');
        values.push(document.activeElement.id,find('#searchInput').value);
        hide('#settingsButton');
        shortcut(',');
        values.push(!!find('#username'));
        find('[data-tab="widgets"]').click();
        find('[data-widget="settings"]').click();
        find('#modalClose').click();
        values.push(!!find('#settingsButton'));
        return values;
      })()`);
      assert.deepEqual(utilities, [8, 7, 8, 'link', true, 'virtual', 'searchInput', '', true, true]);
      const profile = await contents.executeJavaScript(`(() => {
        const find = s => document.querySelector(s);
        const key = (el,key) => el.dispatchEvent(new KeyboardEvent('keydown',{key,bubbles:true,cancelable:true}));
        const grip = find('.profile .widget-grip');
        for(let n=0;n<14;n++) key(grip,'ArrowLeft');
        const profile=find('.widget.profile'),popup=find('#profileSearch'),input=find('#profileQuery');
        const search=()=>find('#profileButton').dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,cancelable:true}));
        const type=q=>{input.value=q;input.dispatchEvent(new Event('input'))};
        const values=[profile.offsetWidth,!!find('.brand-mark').offsetWidth,!find('#displayName').offsetWidth,!find('#modeName').offsetWidth];
        search();
        values.push(find('#contextMenu').classList.contains('hidden'),document.activeElement===input,
          popup.getBoundingClientRect().bottom<profile.getBoundingClientRect().top);
        type('快速');
        values.push(find('.match-name').textContent,find('#searchInput').value,find('.desktop-item').dataset.id);
        key(input,'Enter');
        values.push(popup.classList.contains('hidden'),document.activeElement.className);
        search();
        type('nothing found');
        values.push(!!find('.profile-no-match'));
        key(input,'Escape');
        values.push(popup.classList.contains('hidden'),document.activeElement.id);
        for(let n=0;n<5;n++) key(grip,'ArrowRight');
        values.push(!!find('#displayName').offsetWidth,!!find('#modeName').offsetWidth);
        return values;
      })()`);
      assert.deepEqual(profile, [
        44,
        true,
        true,
        true,
        true,
        true,
        true,
        '快速笔记',
        '',
        'virtual',
        true,
        'note-area',
        true,
        true,
        'profileButton',
        true,
        true,
      ]);
      const explorer = await contents.executeJavaScript(`(() => {
        const find = selector=>document.querySelector(selector);
        find('.desktop-item[data-id="virtual"]').click();
        const numbers = [find('#explorerTitle').textContent, document.querySelectorAll('.folder-entry').length];
        find('#folderIcons').click();
        numbers.push(find('#explorer').classList.contains('icons'));
        const filter=find('#folderFilter');
        filter.value='no match';
        filter.dispatchEvent(new Event('input'));
        numbers.push(document.querySelectorAll('.folder-entry').length);
        find('#folderUp').click();
        numbers.push(find('#explorerTitle').textContent);
        find('#folderBack').click();
        find('#folderDetails').click();
        find('#folderMin').click();
        find('#restoreExplorer').click();
        numbers.push(find('#explorerTitle').textContent,find('.folder-entry').dataset.id);
        find('#folderClose').click();
        return numbers;
      })()`);
      assert.deepEqual(explorer, ['工作目录', 1, true, 0, '我的桌面', '工作目录', 'link']);
      const date = await contents.executeJavaScript(`(() => {
        const find=selector=>document.querySelector(selector);
        const add = () => {
          find('#desktopItems').dispatchEvent(new MouseEvent('contextmenu',{clientX:890,clientY:300,bubbles:true,cancelable:true}));
          Array.from(document.querySelectorAll('#contextMenu button')).find(b=>b.textContent==='添加组件').click();
          find('[data-add-widget=date]').click();
        };
        const checks=[!find('.date')];
        add();
        const width=find('.date').offsetWidth;
        find('.date .widget-grip').dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowRight'}));
        checks.push(find('.date').offsetWidth-width);
        find('.date .widget-collapse').click();
        checks.push(find('.date').offsetHeight);
        find('.date .widget-hide').click();
        checks.push(!find('.date'));
        add();
        checks.push(find('.date').offsetHeight>42,find('.date').offsetWidth-width);
        return checks;
      })()`);
      assert.deepEqual(date, [true, 16, 42, true, true, 16]);
      const popups = await contents.executeJavaScript(`(() => {
        const find = s => document.querySelector(s);
        const choose = name => find('[name="popupStyle"][value="' + name + '"]').click();
        const selectValue = (id, value) => {
          const slider = find(id);
          slider.value = value;
          slider.dispatchEvent(new Event('input', { bubbles: true }));
        };
        const surface = () => find('#modalLayer').dataset.surface;
        const panel = () => getComputedStyle(find('.modal'));
        const transparent = color => color.startsWith('rgba(') && color.endsWith(', 0)');
        find('#settingsButton').click();
        const field = find('#username');
        const result = { initial: [surface(), find('[name="popupStyle"]:checked').value] };
        selectValue('#popup-transparency', 81);
        selectValue('#popup-blur', 27);
        result.liquid = [panel().backdropFilter.includes('blur(27px)'),find('output[for="popup-transparency"]').value];
        choose('frosted');
        selectValue('#popup-blur', 12);
        find('#resetPopup').click();
        result.frosted = [surface(), find('#popup-blur').value, find('#resetPopup').disabled];
        choose('dark');
        result.dark = [surface(), panel().backdropFilter, !find('#popup-blur')];
        choose('liquid');
        result.preserved = [find('#popup-transparency').value, find('#popup-blur').value, field === find('#username')];
        choose('clear');
        selectValue('#popup-dim', 0);
        result.clear = [
          transparent(panel().backgroundColor), panel().backgroundImage, panel().backdropFilter,
          transparent(getComputedStyle(find('#modalLayer')).backgroundColor)
        ];
        find('[data-tab="widgets"]').click();
        find('[data-tab="appearance"]').click();
        result.reopened = [find('[name="popupStyle"]:checked').value,find('#popup-dim').value];
        find('#modalClose').click();
        find('#newFolderButton').click();
        result.folder = [surface(), transparent(panel().backgroundColor), !!find('#folderName')];
        find('#modalClose').click();
        return result;
      })()`);
      assert.deepEqual(popups, {
        initial: ['liquid', 'liquid'],
        liquid: [true, '81%'],
        frosted: ['frosted', '36', true],
        dark: ['dark', 'none', true],
        preserved: ['81', '27', true],
        clear: [true, 'none', 'none', true],
        reopened: ['clear', '0'],
        folder: ['clear', true, true],
      });
      const names = await contents.executeJavaScript(`(() => {
        const label = document.getElementById('displayName');
        const values = [label.textContent];
        document.getElementById('settingsButton').click();
        const field = document.getElementById('username');
        for (const name of ['海风', '  ', '  小鱼 <OK>  ']) {
          field.value = name;
          field.dispatchEvent(new Event('input', { bubbles: true }));
          values.push(label.textContent);
        }
        document.querySelector('[data-tab="layout"]').click();
        document.querySelector('[data-tab="appearance"]').click();
        values.push(document.getElementById('username').value);
        document.getElementById('modalClose').click();
        return values;
      })()`);
      assert.deepEqual(names, ['用户', '海风', '用户', '小鱼 <OK>', '小鱼 <OK>']);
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
    !config.widgets.some((w) => w.type === 'date' && w.visible && !w.collapsed && w.size?.w > 0) ||
    config.items.find((item) => item.id === 'virtual')?.y !== 0 ||
    !['profile', 'search', 'add', 'settings'].every((type) =>
      config.widgets.some((w) => w.type === type && w.visible)
    ) ||
    config.settings.username !== '小鱼 <OK>' ||
    config.settings.popupStyle !== 'clear' ||
    config.settings.popupEffects?.clear?.dim !== 0 ||
    config.settings.popupEffects?.liquid?.blur !== 27 ||
    config.note !== '原有内容，退出前输入' ||
    config.background.color !== '#102030' ||
    config.dock !== undefined ||
    config.pinnedIds.join(',') !== 'virtual,link'
  ) {
    console.error('Config not saved correctly');
    app.exit(1);
    return;
  }
  console.log(
    'PASS: edge drops, launcher widgets, pin migration and reordering, profile resize and quick search, legacy config, popup styles and persistence, username, collection browser, widget gallery, resize, collapse, restore, calendar, note, save and quit'
  );
});
process.once('exit', () => fs.rmSync(dir, { recursive: true, force: true }));
require('../main.js');

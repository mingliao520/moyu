(() => {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const desktop = $('desktop');
  const desktopItems = $('desktopItems');
  const widgets = $('widgets');
  const dock = $('dock');
  const menu = $('contextMenu');
  const modalLayer = $('modalLayer');
  const toast = $('toast');
  let config;
  let searchQuery = '';
  let currentFolderId = null;
  let selectedId = null;
  let toastTimer;
  let saveTimer;

  const uid = (prefix = 'item') =>
    `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  const clone = (value) => JSON.parse(JSON.stringify(value));
  const escapeHtml = (value) =>
    String(value ?? '').replace(
      /[&<>'"]/g,
      (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' })[c]
    );
  const escAttr = escapeHtml;
  const notify = (message) => {
    clearTimeout(toastTimer);
    toast.textContent = message;
    toast.classList.add('show');
    toastTimer = setTimeout(() => toast.classList.remove('show'), 2600);
  };
  const { clamp, intersects, widgetLayout, itemLayout } = desktopLayout;
  const titles = {
    clock: '时间与日期',
    todo: '待办事项',
    calendar: '日历',
    note: '快速笔记',
    recent: '最近打开',
    system: '系统信息',
  };
  const appRoot = $('app');
  const indicator = $('pageIndicator');
  const iconCache = new Map();
  let boxes = [];
  let pageIndex = 0;
  let busy = false;
  let monthOffset = 0;
  let saveQueue = Promise.resolve();
  document.querySelectorAll('[data-glyph]').forEach((el) => {
    el.innerHTML = glyph(el.dataset.glyph);
  });

  function saveNow() {
    clearTimeout(saveTimer);
    const snapshot = clone(config);
    saveQueue = saveQueue.then(async () => {
      try {
        const result = await window.moyu.saveConfig(snapshot);
        if (!result.ok) notify('保存失败：' + result.error);
        return result.ok;
      } catch (error) {
        notify('保存失败：' + error.message);
        return false;
      }
    });
    return saveQueue;
  }
  function debounceSave() {
    if (busy) return;
    clearTimeout(saveTimer);
    saveTimer = setTimeout(saveNow, 260);
  }
  async function leave(action) {
    if (busy) return;
    busy = true;
    appRoot.inert = modalLayer.inert = true;
    try {
      if (await saveNow()) await window.moyu[action]();
    } catch (error) {
      notify('操作失败：' + error.message);
    } finally {
      busy = false;
      appRoot.inert = !modalLayer.classList.contains('hidden');
      modalLayer.inert = false;
    }
  }
  const quitApp = () => leave('quit');
  const reloadApp = () => leave('reload');

  function iconFor(item) {
    if (item.icon) return `<img src="${escAttr(item.icon)}" alt="" draggable="false">`;
    if (['exe', 'file', 'image'].includes(item.type) && !item.missing && window.moyu.fileIcon) {
      return `<span class="native-icon" data-native="${escAttr(item.id)}">${glyph(item.type)}</span>`;
    }
    if (item.type === 'directory') return glyph('folder');
    return glyph(item.type === 'internal' ? item.internal : item.type);
  }
  function loadIcons(root) {
    root.querySelectorAll('[data-native]').forEach(async (el) => {
      const path = itemById(el.dataset.native)?.target;
      if (!path) return;
      if (!iconCache.has(path))
        iconCache.set(
          path,
          window.moyu.fileIcon(path).catch(() => '')
        );
      const src = await iconCache.get(path);
      if (!src || !el.isConnected) return;
      const img = new Image();
      img.alt = '';
      img.draggable = false;
      img.src = src;
      el.replaceChildren(img);
    });
  }
  const fileType = (target) => {
    const ext = String(target || '')
      .split('.')
      .pop()
      .toLowerCase();
    return ['exe', 'msi'].includes(ext)
      ? 'exe'
      : ['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp'].includes(ext)
        ? 'image'
        : 'file';
  };
  const itemName = (target) =>
    String(target || '')
      .split(/[\\/]/)
      .pop() || '未命名项目';
  const allFolders = () => config.folders || [];
  const getFolder = (id) => allFolders().find((folder) => folder.id === id);
  const itemById = (id) => (config.items || []).find((item) => item.id === id);
  const itemInFolder = (item, folderId) => (item.parentId || null) === (folderId || null);
  function ensureWidgets() {
    if (!Array.isArray(config.widgets)) config.widgets = [];
    config.widgets = Object.keys(titles).map(
      (type) =>
        config.widgets.find((w) => w?.type === type) || {
          id: type,
          type,
          visible: type !== 'system',
          opacity: 0.86,
        }
    );
    const bg = config.background;
    // Upgrade the untouched v1 wallpaper only. Keep custom images and colors.
    if (
      config.version === 1 &&
      bg.type === 'gradient' &&
      bg.color === '#111827' &&
      bg.color2 === '#312e81' &&
      bg.themeName === '夜幕紫' &&
      !bg.image &&
      Number(bg.blur) === 0 &&
      Number(bg.overlay) === 0.12
    ) {
      Object.assign(bg, { type: 'twilight', themeName: '暮色山湖' });
    }
    config.version = 2;
  }
  function applyBackground() {
    const bg = config.background;
    appRoot.style.setProperty('--bg-blur', Number(bg.blur || 0) + 'px');
    appRoot.style.setProperty('--bg-overlay', Number(bg.overlay ?? 0.12));
    if (bg.type === 'color') appRoot.style.background = bg.color;
    else if (bg.type === 'image' && bg.image) {
      const path = String(bg.image).replace(/\\/g, '/').replace(/"/g, '%22').replace(/#/g, '%23');
      appRoot.style.background = `url("file://${path}") center / ${bg.fit || 'cover'} no-repeat`;
    } else if (bg.type === 'gradient')
      appRoot.style.background = `linear-gradient(135deg,${bg.color},${bg.color2})`;
    else appRoot.style.background = 'url("twilight.svg") center 68% / cover no-repeat #121930';
  }

  function setRect(el, { x, y, w, h }) {
    Object.assign(el.style, { left: x + 'px', top: y + 'px', width: w + 'px', height: h + 'px' });
  }
  function layoutDesktop() {
    if (!config) return;
    const width = desktop.clientWidth,
      height = desktop.clientHeight;
    if (!width || !height) return;
    boxes = widgetLayout(config.widgets, width, height, config.desktop.mode);
    widgets.querySelectorAll('.widget').forEach((el) => {
      const box = boxes.find((b) => b.type === el.dataset.type);
      if (box) setRect(el, box);
    });
    $('modeName').textContent = config.desktop.mode === 'workbench' ? '工作台' : '我的桌面';
    renderDesktop();
  }

  function renderDesktop() {
    if (!config) return;
    const q = searchQuery.trim().toLowerCase();
    const items = config.items.filter((item) =>
      q
        ? `${item.name} ${item.note || ''} ${item.target || ''}`.toLowerCase().includes(q)
        : itemInFolder(item, currentFolderId)
    );
    const width = desktop.clientWidth,
      height = desktop.clientHeight;
    let layout = itemLayout(items, config.desktop, width, height, boxes);
    if (!layout) {
      // Dispersed custom placements can consume every cell on smaller screens.
      boxes = widgetLayout(
        config.widgets.map(({ type, visible }) => ({ type, visible })),
        width,
        height,
        config.desktop.mode
      );
      for (const box of boxes) setRect(widgets.querySelector('[data-type="' + box.type + '"]'), box);
      layout = itemLayout(items, config.desktop, width, height, boxes);
      if (!layout) return;
    }
    const { pages, size } = layout;
    pageIndex = clamp(pageIndex, 0, pages.length - 1);
    desktopItems.replaceChildren();
    desktopItems.style.setProperty('--icon-size', size + 'px');
    for (const slot of pages[pageIndex]) {
      const { item } = slot;
      const el = document.createElement('div');
      el.className = 'desktop-item' + (selectedId === item.id ? ' selected' : '');
      el.dataset.id = item.id;
      el.setAttribute('aria-label', item.name);
      el.tabIndex = 0;
      el.setAttribute('role', 'button');
      el.title = item.name;
      el.draggable = !config.desktop.locked;
      setRect(el, slot);
      el.innerHTML = `<div class="item-icon" data-kind="${escAttr(item.type)}">${iconFor(item)}</div>
        ${config.desktop.showLabels ? '<div class="item-name">' + escapeHtml(item.name) + '</div>' : ''}
        ${item.missing ? '<span class="item-badge">!</span>' : ''}`;
      el.addEventListener('click', () => {
        selectedId = item.id;
        desktopItems.querySelector('.selected')?.classList.remove('selected');
        el.classList.add('selected');
      });
      el.addEventListener('dblclick', () => openItem(item));
      el.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') openItem(item);
      });
      el.addEventListener('contextmenu', (e) => {
        e.preventDefault();
        showItemMenu(e.clientX, e.clientY, item);
      });
      el.addEventListener('dragstart', (e) => {
        e.dataTransfer.setData('text/moyu-item', item.id);
        el.classList.add('dragging');
      });
      el.addEventListener('dragend', () => el.classList.remove('dragging'));
      desktopItems.appendChild(el);
    }
    loadIcons(desktopItems);
    const empty = $('emptyState');
    const start = Math.max(0, ...boxes.map((b) => b.x + b.w));
    empty.classList.toggle('hidden', !!items.length || (width - start < 128 && !q));
    empty.classList.toggle('compact', width - start < 258);
    empty.style.left = (width + start) / 2 + 'px';
    empty.querySelector('strong').textContent = q ? '清除搜索' : '添加项目';
    empty.querySelector('p').textContent = q ? '没有匹配的项目' : '也可以将应用、文件或文件夹拖到桌面';
    if (!items.length && q && width - start < 258) empty.style.left = width - 70 + 'px';
    indicator.classList.toggle('hidden', pages.length === 1);
    indicator.innerHTML = `<button aria-label="上一页" ${pageIndex ? '' : 'disabled'}>${glyph('left')}</button>
      <span>${pageIndex + 1} / ${pages.length}</span>
      <button aria-label="下一页" ${pageIndex + 1 < pages.length ? '' : 'disabled'}>${glyph('right')}</button>`;
    indicator.firstElementChild.onclick = () => {
      pageIndex--;
      renderDesktop();
    };
    indicator.lastElementChild.onclick = () => {
      pageIndex++;
      renderDesktop();
    };
  }

  function itemsChanged() {
    renderDesktop();
    if (config.dock.pinned.length) renderDock();
    updateRecent();
    debounceSave();
  }
  function toggleMode() {
    config.desktop.mode = config.desktop.mode === 'desktop' ? 'workbench' : 'desktop';
    layoutDesktop();
    debounceSave();
  }
  async function openItem(item) {
    if (!item) return;
    if (item.type === 'folder') return openFolder(getFolder(item.target) || item);
    if (item.type === 'internal') {
      openInternal(item.internal || item.target);
      return;
    }
    const result = await window.moyu.openItem(item);
    if (!result.ok) {
      item.missing = Boolean(result.missing);
      debounceSave();
      renderDesktop();
      notify(result.error || '打开失败');
      return;
    }
    if (item.missing) {
      item.missing = false;
      renderDesktop();
    }
    config.recent = [
      { id: item.id, at: Date.now() },
      ...(config.recent || []).filter((entry) => entry.id !== item.id),
    ].slice(0, 12);
    updateRecent();
    debounceSave();
  }

  function showMenu(x, y, actions) {
    menu.innerHTML = actions
      .map((action, index) =>
        action === 'divider'
          ? '<div style="height:1px;background:#ffffff14;margin:4px 5px"></div>'
          : `<button data-action="${index}" class="${action.danger ? 'danger' : ''}">${action.label}</button>`
      )
      .join('');
    menu.classList.remove('hidden');
    menu.style.left = `${clamp(x, 6, innerWidth - menu.offsetWidth - 6)}px`;
    menu.style.top = `${clamp(y, 6, innerHeight - menu.offsetHeight - 6)}px`;
    menu.querySelectorAll('button').forEach((button) =>
      button.addEventListener('click', () => {
        const action = actions[Number(button.dataset.action)];
        hideMenu();
        action.run();
      })
    );
  }
  const hideMenu = () => menu.classList.add('hidden');
  function showItemMenu(x, y, item) {
    showMenu(x, y, [
      { label: '打开', run: () => openItem(item) },
      {
        label: (config.dock.pinned || []).includes(item.id) ? '取消固定到菜单栏' : '固定到菜单栏',
        run: () => {
          config.dock.pinned = config.dock.pinned || [];
          if (config.dock.pinned.includes(item.id))
            config.dock.pinned = config.dock.pinned.filter((id) => id !== item.id);
          else config.dock.pinned.push(item.id);
          renderDock();
          debounceSave();
          notify(config.dock.pinned.includes(item.id) ? '已固定到菜单栏' : '已取消固定');
        },
      },
      { label: '编辑项目', run: () => openEditItem(item) },
      { label: '移动到文件夹', run: () => moveItem(item) },
      {
        label: '创建副本',
        run: () => {
          const copy = clone(item);
          copy.id = uid();
          copy.name = `${item.name} 副本`;
          copy.x = (item.x || 20) + 24;
          copy.y = (item.y || 20) + 24;
          config.items.push(copy);
          itemsChanged();
          notify('已创建副本');
        },
      },
      {
        label: '打开文件位置',
        run: async () => {
          if (['url', 'internal', 'folder'].includes(item.type)) return notify('该项目没有本地文件位置');
          const result = await window.moyu.revealItem(item.target);
          if (!result.ok) notify(result.error);
        },
      },
      'divider',
      { label: '删除项目', danger: true, run: () => removeItem(item) },
    ]);
  }
  function showDesktopMenu(x, y) {
    showMenu(x, y, [
      { label: '添加项目', run: openAddItem },
      { label: '新建文件夹', run: openNewFolder },
      { label: '打开设置', run: openSettings },
      { label: config.desktop.mode === 'desktop' ? '切换工作台模式' : '切换桌面模式', run: toggleMode },
      {
        label: config.desktop.locked ? '解锁布局' : '锁定布局',
        run: () => {
          config.desktop.locked = !config.desktop.locked;
          itemsChanged();
          notify(config.desktop.locked ? '布局已锁定' : '布局已解锁');
        },
      },
      { label: '重载桌面', run: reloadApp },
      { label: '退出软件', danger: true, run: quitApp },
    ]);
  }
  function removeItem(item) {
    const actuallyRemove = () => {
      config.items = config.items.filter((entry) => entry.id !== item.id);
      if (
        item.type === 'folder' &&
        !config.items.some((entry) => entry.type === 'folder' && entry.target === item.target)
      ) {
        config.folders = config.folders.filter((f) => f.id !== item.target);
        config.items.forEach((entry) => {
          if (entry.parentId === item.target) entry.parentId = null;
        });
      }
      config.dock.pinned = config.dock.pinned.filter((id) => id !== item.id);
      itemsChanged();
      renderDock();
      notify('项目已删除');
    };
    if (
      !config.settings.confirmDelete ||
      confirm(`确定删除“${item.name}”吗？\n只会移除桌面快捷方式，不会删除原文件。`)
    )
      actuallyRemove();
  }
  function moveItem(item) {
    if (item.type === 'folder') return notify('收纳文件夹不能嵌套');
    const folders = allFolders();
    if (!folders.length) return notify('请先新建文件夹');
    openModal(
      '移动到文件夹',
      `<div class="form-row"><label>选择目标文件夹</label><select id="moveFolder">${folders.map((folder) => `<option value="${escAttr(folder.id)}">${escapeHtml(folder.name)}</option>`).join('')}</select></div>`,
      [
        { label: '取消', className: 'secondary-button' },
        {
          label: '移动',
          className: 'primary-button',
          run: () => {
            item.parentId = $('moveFolder').value;
            closeModal();
            itemsChanged();
            notify('项目已移动');
          },
        },
      ]
    );
  }

  function openFolder(folder) {
    const entries = config.items.filter((item) => item.parentId === folder.id);
    const content = `<div class="form-help" style="margin-bottom:12px">${entries.length ? `文件夹中有 ${entries.length} 个项目` : '这个文件夹还是空的，可以从桌面拖入项目。'}</div><div style="display:grid;grid-template-columns:repeat(4,1fr);gap:8px">${entries.map((item) => `<button class="secondary-button folder-entry" data-id="${escAttr(item.id)}" style="display:flex;flex-direction:column;align-items:center;gap:5px;padding:11px 4px"><span style="font-size:24px">${iconFor(item)}</span><span style="max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:11px">${escapeHtml(item.name)}</span></button>`).join('')}</div>`;
    openModal(`文件夹 · ${folder.name}`, content, [
      { label: '关闭', className: 'secondary-button' },
      { label: '编辑文件夹', className: 'primary-button', run: () => openEditFolder(folder) },
    ]);
    document.querySelectorAll('.folder-entry').forEach((button) =>
      button.addEventListener('dblclick', () => {
        closeModal();
        openItem(itemById(button.dataset.id));
      })
    );
  }

  function openModal(title, body, actions = [], options = {}) {
    modalLayer.innerHTML = `<div class="modal ${options.small ? 'small' : ''}"><div class="modal-head"><h2>${escapeHtml(title)}</h2><button class="modal-close" id="modalClose">×</button></div>${options.tabs || ''}<div class="modal-body">${body}</div><div class="modal-foot">${actions.map((action, index) => `<button class="${action.className || 'secondary-button'}" data-modal-action="${index}">${action.label}</button>`).join('')}</div></div>`;
    appRoot.inert = true;
    modalLayer.classList.remove('hidden');
    modalLayer.querySelector('.modal').setAttribute('role', 'dialog');
    modalLayer.querySelector('.modal').setAttribute('aria-label', title);
    $('modalClose').setAttribute('aria-label', '关闭面板');
    loadIcons(modalLayer);
    $('modalClose').addEventListener('click', closeModal);
    modalLayer.querySelector('.modal').addEventListener('click', (event) => event.stopPropagation());
    modalLayer.querySelectorAll('[data-modal-action]').forEach((button) =>
      button.addEventListener('click', () => {
        const action = actions[Number(button.dataset.modalAction)];
        if (action.run) action.run();
        else closeModal();
      })
    );
    modalLayer.onclick = closeModal;
  }
  const closeModal = () => {
    appRoot.inert = false;
    modalLayer.classList.add('hidden');
    modalLayer.innerHTML = '';
  };

  function openAddItem() {
    if (searchQuery) clearSearch();
    let selectedPath = '';
    const body = `<div class="form-row"><label>项目类型</label><select id="newType"><option value="file">文件或 EXE</option><option value="folder">文件夹</option><option value="url">网页网址</option><option value="internal">软件功能</option></select></div><div class="form-row" id="targetRow"><label>路径或网址</label><div style="display:flex;gap:7px"><input id="newTarget" placeholder="选择文件，或输入 https://…"/><button class="secondary-button" id="chooseTarget">选择</button></div></div><div class="form-row"><label>显示名称</label><input id="newName" placeholder="留空则自动使用文件名" /></div><div class="form-row"><label>备注</label><textarea id="newNote" placeholder="可选，例如启动参数或用途"></textarea></div>`;
    openModal('添加项目', body, [
      { label: '取消', className: 'secondary-button' },
      {
        label: '添加到桌面',
        className: 'primary-button',
        run: () => {
          const type = $('newType').value;
          const target = $('newTarget').value.trim();
          if (!target) return notify('请先选择路径或填写网址');
          if (type === 'url') {
            try {
              const url = new URL(target);
              if (!['http:', 'https:'].includes(url.protocol)) throw new Error();
            } catch {
              return notify('只允许使用 http 或 https 网址');
            }
          }
          const item = {
            id: uid(),
            name:
              $('newName').value.trim() ||
              (type === 'url' ? target.replace(/^https?:\/\//, '').split('/')[0] : itemName(target)),
            type: type === 'file' ? fileType(target) : type === 'folder' ? 'directory' : type,
            target,
            note: $('newNote').value.trim(),
            parentId: currentFolderId,
          };
          config.items.push(item);
          closeModal();
          itemsChanged();
          notify('项目已添加');
        },
      },
    ]);
    $('newType').addEventListener('change', async () => {
      const type = $('newType').value;
      $('targetRow').querySelector('label').textContent =
        type === 'url'
          ? '网页网址'
          : type === 'folder'
            ? '文件夹路径'
            : type === 'internal'
              ? '功能标识'
              : '路径或网址';
      $('newTarget').placeholder =
        type === 'internal' ? 'note、calendar、todo 或 recent' : type === 'url' ? 'https://…' : '选择路径';
    });
    $('chooseTarget').addEventListener('click', async () => {
      const type = $('newType').value;
      if (type === 'folder') selectedPath = await window.moyu.chooseFolder();
      else if (type === 'file') {
        const paths = await window.moyu.chooseFiles({ multiple: true });
        if (paths.length > 1) {
          paths.forEach((target) =>
            config.items.push({
              id: uid(),
              name: itemName(target),
              type: fileType(target),
              target,
              parentId: currentFolderId,
            })
          );
          closeModal();
          itemsChanged();
          notify(`已批量添加 ${paths.length} 个项目`);
          return;
        }
        selectedPath = paths[0];
      }
      if (selectedPath) {
        $('newTarget').value = selectedPath;
        if (!$('newName').value) $('newName').value = itemName(selectedPath);
      }
    });
  }
  function openNewFolder() {
    openModal(
      '新建文件夹',
      `<div class="form-row"><label>文件夹名称</label><input id="folderName" placeholder="例如：开发工具" autofocus /></div><div class="form-row"><label>颜色</label><input id="folderColor" type="color" value="#818cf8" /></div>`,
      [
        { label: '取消', className: 'secondary-button' },
        {
          label: '创建文件夹',
          className: 'primary-button',
          run: () => {
            const name = $('folderName').value.trim();
            if (!name) return notify('请输入文件夹名称');
            const folder = { id: uid('folder'), name, color: $('folderColor').value, icon: '▣' };
            config.folders.push(folder);
            config.items.push({ id: uid(), name, type: 'folder', target: folder.id, folderId: folder.id });
            closeModal();
            itemsChanged();
            notify('文件夹已创建');
          },
        },
      ]
    );
  }
  function openEditFolder(folder) {
    openModal(
      '编辑文件夹',
      `<div class="form-row"><label>文件夹名称</label><input id="folderName" value="${escAttr(folder.name)}" /></div><div class="form-row"><label>颜色</label><input id="folderColor" type="color" value="${escAttr(folder.color || '#818cf8')}" /></div>`,
      [
        { label: '取消', className: 'secondary-button' },
        {
          label: '保存',
          className: 'primary-button',
          run: () => {
            folder.name = $('folderName').value.trim() || folder.name;
            folder.color = $('folderColor').value;
            const shortcut = config.items.find((item) => item.type === 'folder' && item.target === folder.id);
            if (shortcut) shortcut.name = folder.name;
            closeModal();
            itemsChanged();
            notify('文件夹已更新');
          },
        },
      ]
    );
  }
  function openEditItem(item) {
    openModal(
      '编辑项目',
      `<div class="form-row"><label>显示名称</label><input id="editName" value="${escAttr(item.name)}" /></div><div class="form-row"><label>备注</label><textarea id="editNote">${escapeHtml(item.note || '')}</textarea></div><div class="form-row"><label>目标路径或网址</label><input id="editTarget" value="${escAttr(item.target || '')}" ${item.type === 'folder' || item.type === 'internal' ? 'disabled' : ''} /></div>`,
      [
        { label: '取消', className: 'secondary-button' },
        {
          label: '保存修改',
          className: 'primary-button',
          run: () => {
            item.name = $('editName').value.trim() || item.name;
            item.note = $('editNote').value;
            if (!$('editTarget').disabled) item.target = $('editTarget').value.trim();
            closeModal();
            itemsChanged();
            notify('项目已更新');
          },
        },
      ]
    );
  }

  function renderWidgets() {
    const draft = widgets.querySelector('.todo-input')?.value || '';
    widgets.replaceChildren();
    for (const widget of config.widgets.filter((w) => w.visible !== false)) {
      const type = widget.type;
      const el = document.createElement('section');
      el.className = 'widget ' + type;
      el.dataset.type = type;
      el.dataset.id = widget.id;
      el.style.setProperty('--widget-opacity', widget.opacity ?? 0.86);
      el.setAttribute('aria-label', titles[type]);
      el.innerHTML = `<div class="widget-header">
        <span class="widget-title">${glyph(type)}<span>${titles[type]}</span></span>
        <span class="widget-tools"></span>
        <button class="widget-hide" title="隐藏${titles[type]}" aria-label="隐藏${titles[type]}">${glyph('hide')}</button>
        </div><div class="widget-body"></div>`;
      const body = el.querySelector('.widget-body');
      const tools = el.querySelector('.widget-tools');
      if (type === 'clock') {
        body.innerHTML = '<div class="clock-time"></div><div class="clock-date"></div>';
      } else if (type === 'todo') {
        body.innerHTML = `<form class="todo-form"><button aria-label="添加待办" title="添加待办">${glyph('add')}</button>
          <input class="todo-input" placeholder="添加待办，回车确认" aria-label="添加待办内容" maxlength="500"></form>
          <div class="todo-list" tabindex="0"></div>`;
        const input = body.querySelector('.todo-input');
        input.value = draft;
        body.querySelector('form').onsubmit = (e) => {
          e.preventDefault();
          if (!input.value.trim()) return input.focus();
          config.todos.unshift({ id: uid('todo'), text: input.value.trim(), done: false });
          input.value = '';
          renderTodoList();
          body.querySelector('.todo-list').scrollTop = 0;
          input.focus();
          debounceSave();
        };
      } else if (type === 'note') {
        body.innerHTML =
          '<textarea class="note-area" aria-label="快速笔记" placeholder="记下此刻的想法…" spellcheck="false"></textarea>';
        const area = body.querySelector('textarea');
        area.value = config.note || '';
        area.oninput = () => {
          config.note = area.value;
          debounceSave();
        };
      } else if (type === 'calendar') {
        tools.innerHTML = `<button class="today" title="回到本月">今</button>
          <button title="上个月" aria-label="上个月">${glyph('left')}</button>
          <button title="下个月" aria-label="下个月">${glyph('right')}</button>`;
        tools.querySelectorAll('button').forEach((button, i) => {
          button.onclick = () => {
            monthOffset = i === 0 ? 0 : monthOffset + (i === 1 ? -1 : 1);
            renderCalendar();
          };
        });
      } else if (type === 'system') {
        window.moyu.systemInfo().then((info) => {
          body.textContent = `v${info.version} · ${info.platform} / ${info.arch}`;
        });
      }
      el.querySelector('.widget-hide').onclick = () => {
        widget.visible = false;
        renderWidgets();
        debounceSave();
        notify('已隐藏，可在设置的「组件」中恢复');
      };
      widgets.appendChild(el);
      makeWidgetDraggable(el, widget);
    }
    renderTodoList();
    renderCalendar();
    updateClock();
    updateRecent();
    layoutDesktop();
  }
  let currentDay;
  function updateClock() {
    const now = new Date();
    if (currentDay !== now.toDateString()) {
      currentDay = now.toDateString();
      renderCalendar();
    }
    const clock = widgets.querySelector('.clock-time');
    if (!clock) return;
    clock.textContent = now.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
    widgets.querySelector('.clock-date').textContent = now
      .toLocaleDateString('zh-CN', { month: 'long', day: 'numeric', weekday: 'long' })
      .replace('星期', '　星期');
  }
  function renderCalendar() {
    const cal = widgets.querySelector('.calendar');
    if (!cal) return;
    const now = new Date();
    const month = new Date(now.getFullYear(), now.getMonth() + monthOffset, 1);
    const year = month.getFullYear(),
      m = month.getMonth();
    const days = new Date(year, m + 1, 0).getDate();
    const first = month.getDay();
    const rows = Math.ceil((days + first) / 7);
    const dates = Array.from({ length: rows * 7 }, (_, index) => {
      const day = index - first + 1;
      if (day < 1 || day > days) return '<span></span>';
      const today = monthOffset === 0 && day === now.getDate();
      return today ? `<b class="active" aria-current="date">${day}</b>` : `<b>${day}</b>`;
    });
    cal.querySelector('.widget-title span').textContent = year + '年 ' + (m + 1) + '月';
    cal.querySelector('.today').classList.toggle('hidden', monthOffset === 0);
    cal.querySelector('.widget-body').innerHTML = `<div class="calendar-grid" style="--rows:${rows}">
      ${Array.from('日一二三四五六', (d) => '<span>' + d + '</span>').join('')}${dates.join('')}</div>`;
  }
  function updateRecent() {
    const container = widgets.querySelector('.recent .widget-body');
    if (!container) return;
    const entries = config.recent.map((e) => itemById(e.id)).filter(Boolean);
    container.innerHTML = entries.length
      ? entries
          .map(
            (item) => `
      <button class="recent-row" data-recent="${escAttr(item.id)}" title="${escAttr(item.name)}">
        ${iconFor(item)}<span class="recent-name">${escapeHtml(item.name)}</span></button>`
          )
          .join('')
      : '<span class="muted">暂无打开记录</span>';
    container.querySelectorAll('button').forEach((button) => {
      button.onclick = () => openItem(itemById(button.dataset.recent));
    });
    container.onwheel = horizontalWheel;
    loadIcons(container);
  }
  function renderTodoList() {
    const container = widgets.querySelector('.todo-list');
    if (!container) return;
    const done = config.todos.filter((t) => t.done).length;
    widgets.querySelector('.todo .widget-tools').textContent = done + ' / ' + config.todos.length;
    container.innerHTML =
      config.todos
        .map(
          (todo) => `
      <div class="todo-row ${todo.done ? 'done' : ''}">
        <label><input type="checkbox" ${todo.done ? 'checked' : ''}><span>${escapeHtml(todo.text)}</span></label>
        <button aria-label="删除待办" title="删除待办">${glyph('close')}</button>
      </div>`
        )
        .join('') || `<div class="done-empty"><span>${glyph('check')}</span>暂无待办事项</div>`;
    container.querySelectorAll('.todo-row').forEach((row, i) => {
      row.querySelector('input').onchange = (e) => {
        config.todos[i].done = e.target.checked;
        renderTodoList();
        debounceSave();
      };
      row.querySelector('button').onclick = () => {
        config.todos.splice(i, 1);
        renderTodoList();
        debounceSave();
      };
    });
  }
  function makeWidgetDraggable(el, widget) {
    const header = el.querySelector('.widget-header');
    let start;
    header.onpointerdown = (e) => {
      if (e.button !== 0 || e.target.closest('button') || config.desktop.locked) return;
      start = { x: e.clientX, y: e.clientY, left: el.offsetLeft, top: el.offsetTop };
      header.setPointerCapture(e.pointerId);
    };
    header.onpointermove = (e) => {
      if (!start) return;
      el.classList.add('dragging');
      el.style.left = clamp(start.left + e.clientX - start.x, 0, desktop.clientWidth - el.offsetWidth) + 'px';
      el.style.top = clamp(start.top + e.clientY - start.y, 0, desktop.clientHeight - el.offsetHeight) + 'px';
    };
    header.onlostpointercapture = (e) => {
      if (!start) return;
      start = null;
      if (!el.classList.contains('dragging')) return;
      el.classList.remove('dragging');
      const target = { x: el.offsetLeft, y: el.offsetTop, w: el.offsetWidth, h: el.offsetHeight };
      if (boxes.some((b) => b.type !== widget.type && intersects(b, target, 6))) {
        notify('请拖到桌面空白处');
      } else {
        widget.anchor = {
          x: target.x / (desktop.clientWidth - target.w),
          y: target.y / (desktop.clientHeight - target.h),
        };
        debounceSave();
      }
      layoutDesktop();
    };
  }
  function horizontalWheel(e) {
    if (e.deltaY && this.scrollWidth > this.clientWidth) {
      e.preventDefault();
      this.scrollLeft += e.deltaY;
    }
  }
  function renderDock() {
    const d = config.dock;
    const side = ['left', 'right'].includes(d.position);
    dock.className = 'dock ' + (side ? d.position : 'bottom');
    dock.classList.toggle('hidden', !d.visible);
    const thickness = clamp(Number(d.height), 48, 110);
    appRoot.dataset.dock = d.visible ? d.position : 'hidden';
    appRoot.style.setProperty('--dock-size', thickness + 'px');
    dock.style.setProperty('--dock-icon', Math.min(64, thickness - 20) + 'px');
    dock.style.setProperty('--dock-radius', Number(d.radius) + 'px');
    dock.style.backgroundColor =
      (d.color || '#111827') +
      Math.round(d.opacity * 255)
        .toString(16)
        .padStart(2, '0');
    const pinned = (d.pinned || []).map(itemById).filter(Boolean);
    const actions = [
      ['add', '添加项目', openAddItem],
      ['newFolder', '新建文件夹', openNewFolder],
      ['todo', '待办事项', () => openInternal('todo')],
      ['note', '快速笔记', () => openInternal('note')],
      ['settings', '打开设置', openSettings],
    ];
    const pinnedHtml = pinned
      .map(
        (item) => `<button class="dock-item" draggable="true" data-id="${escAttr(item.id)}"
      title="${escAttr(item.name)}">${iconFor(item)}</button>`
      )
      .join('');
    dock.innerHTML =
      (pinned.length ? pinnedHtml + '<span class="dock-divider"></span>' : '') +
      actions
        .map(
          ([action, title]) => `<button class="dock-item" data-action="${action}"
        title="${title}" aria-label="${title}">${glyph(action)}</button>`
        )
        .join('');
    dock.querySelectorAll('button').forEach((button) => {
      const id = button.dataset.id;
      button.onclick = id ? () => openItem(itemById(id)) : actions.find((a) => a[0] === button.dataset.action)[2];
      if (!id) return;
      button.ondragstart = (e) => e.dataTransfer.setData('text/moyu-dock', id);
      button.ondragover = (e) => e.preventDefault();
      button.ondrop = (e) => {
        e.preventDefault();
        const from = d.pinned.indexOf(e.dataTransfer.getData('text/moyu-dock'));
        const to = d.pinned.indexOf(id);
        if (from < 0 || to < 0 || from === to) return;
        d.pinned.splice(to, 0, ...d.pinned.splice(from, 1));
        renderDock();
        debounceSave();
      };
    });
    dock.onwheel = side ? null : horizontalWheel;
    dock.oncontextmenu = (e) => {
      e.preventDefault();
      showDesktopMenu(e.clientX, e.clientY);
    };
    loadIcons(dock);
    layoutDesktop();
  }

  function openSettings() {
    const tabs = ['appearance', 'dock', 'layout', 'widgets', 'data'];
    const names = ['外观', '菜单栏', '布局', '组件', '数据'];
    const tabbar =
      '<div class="tabbar">' +
      tabs.map((tab, i) => `<button data-tab="${tab}">${names[i]}</button>`).join('') +
      '</div>';
    openModal(
      '桌面设置',
      '<div id="settingsContent"></div>',
      [
        { label: glyph('power') + '关闭软件', className: 'danger-button quit-button', run: quitApp },
        {
          label: '保存设置',
          className: 'primary-button',
          run: async () => {
            if (await saveNow()) {
              closeModal();
              notify('设置已保存');
            }
          },
        },
      ],
      { tabs: tabbar }
    );
    const content = $('settingsContent');
    const showTab = (tab) => {
      modalLayer
        .querySelectorAll('[data-tab]')
        .forEach((btn) => btn.classList.toggle('active', btn.dataset.tab === tab));
      content.innerHTML = {
        appearance: appearanceSettings,
        dock: dockSettings,
        layout: layoutSettings,
        widgets: widgetSettings,
        data: dataSettings,
      }[tab]();
      content.parentElement.scrollTop = 0;
      wireSettings(tab);
    };
    modalLayer.querySelectorAll('[data-tab]').forEach((btn) => {
      btn.onclick = () => showTab(btn.dataset.tab);
    });
    content.oninput = content.onchange = debounceSave;
    showTab('appearance');
  }
  function widgetSettings() {
    return (
      '<div class="settings-grid">' +
      config.widgets
        .map(
          (w) =>
            `<label class="switch-row">${titles[w.type]}<input type="checkbox" data-widget="${w.type}" ${w.visible !== false ? 'checked' : ''}></label>`
        )
        .join('') +
      '<button class="secondary-button wide" id="restoreLayout">恢复自动布局</button>' +
      '<span class="form-help wide">仅恢复组件位置，保留显示状态、笔记、待办和快捷方式。</span></div>'
    );
  }
  function renderUsername() {
    const label = $('displayName');
    const name = config.settings.username || '用户';
    label.textContent = name;
    label.title = name;
  }

  function appearanceSettings() {
    const bg = config.background;
    return `<div class="settings-grid">
      <div id="preview" class="background-preview wide"></div>
      <div class="appearance-fields wide">
        <div class="form-row">
          <label for="username">用户名</label>
          <input id="username" type="text" placeholder="用户" autocomplete="off" spellcheck="false" dir="auto" />
        </div>
        <div class="form-row"><label for="bgType">背景类型</label><select id="bgType"><option value="twilight" ${bg.type === 'twilight' ? 'selected' : ''}>暮色山湖</option><option value="gradient" ${bg.type === 'gradient' ? 'selected' : ''}>渐变</option><option value="color" ${bg.type === 'color' ? 'selected' : ''}>纯色</option><option value="image" ${bg.type === 'image' ? 'selected' : ''}>本地图片</option></select></div>
        <div class="form-row"><label for="themeName">主题名称</label><input id="themeName" value="${escAttr(bg.themeName || '')}" /></div>
      </div>
      <div class="form-row main-color"><label>主色</label><input id="bgColor" type="color" value="${escAttr(bg.color || '#111827')}" /></div><div class="form-row secondary-color"><label>第二渐变色</label><input id="bgColor2" type="color" value="${escAttr(bg.color2 || '#312e81')}" /></div><div class="form-row"><label>背景模糊（0-30）</label><input id="bgBlur" type="range" min="0" max="30" value="${Number(bg.blur || 0)}" /></div><div class="form-row"><label>暗色遮罩</label><input id="bgOverlay" type="range" min="0" max="0.8" step="0.01" value="${Number(bg.overlay ?? 0.12)}" /></div><div class="form-row wide"><label>本地图片</label><div style="display:flex;gap:8px"><input id="bgImage" value="${escAttr(bg.image || '')}" placeholder="选择图片后自动填充" /><button class="secondary-button" id="chooseBg">选择图片</button></div></div><div class="form-row wide"><button class="secondary-button" id="resetBg">恢复默认背景</button></div></div>`;
  }
  function dockSettings() {
    const d = config.dock;
    return `<div class="settings-grid"><div class="form-row"><label>菜单栏位置</label><select id="dockPosition"><option value="bottom" ${d.position === 'bottom' ? 'selected' : ''}>底部</option><option value="left" ${d.position === 'left' ? 'selected' : ''}>左侧</option><option value="right" ${d.position === 'right' ? 'selected' : ''}>右侧</option></select></div><div class="form-row"><label>高度</label><input id="dockHeight" type="range" min="48" max="110" value="${d.height || 68}" /></div><div class="form-row"><label>透明度</label><input id="dockOpacity" type="range" min="0.35" max="1" step="0.01" value="${d.opacity ?? 0.86}" /></div><div class="form-row"><label>圆角</label><input id="dockRadius" type="range" min="0" max="35" value="${d.radius ?? 20}" /></div><div class="switch-row wide"><span>显示菜单栏</span><input id="dockVisible" type="checkbox" ${d.visible ? 'checked' : ''} /></div><div class="form-help wide">右键菜单栏可以添加项目、锁定布局、重载桌面和退出软件。</div></div>`;
  }
  function layoutSettings() {
    const d = config.desktop;
    return `<div class="settings-grid"><div class="form-row"><label>布局方式</label><select id="layoutType"><option value="grid" ${d.layout === 'grid' ? 'selected' : ''}>网格吸附</option><option value="free" ${d.layout === 'free' ? 'selected' : ''}>自由布局</option></select></div><div class="form-row"><label>图标大小</label><input id="iconSize" type="range" min="50" max="110" value="${d.iconSize || 74}" /></div><div class="switch-row wide"><span>显示图标名称</span><input id="showLabels" type="checkbox" ${d.showLabels ? 'checked' : ''} /></div><div class="switch-row wide"><span>锁定桌面布局</span><input id="locked" type="checkbox" ${d.locked ? 'checked' : ''} /></div></div>`;
  }
  function dataSettings() {
    return `<div class="form-help" style="margin-bottom:15px">配置保存在 Electron userData 目录，不会上传用户文件。导出文件只包含路径和桌面设置，不会复制原始文件。</div><div style="display:flex;gap:9px;flex-wrap:wrap"><button class="secondary-button" id="exportConfig">导出桌面配置</button><button class="secondary-button" id="importConfig">导入桌面配置</button><button class="secondary-button" id="backupConfig">立即保存备份</button></div><p id="systemInfo" class="form-help" style="margin-top:17px"></p>`;
  }
  function wireSettings(tab) {
    const on = (id, event, fn) => {
      const el = $(id);
      if (el) el.addEventListener(event, fn);
    };
    if (tab === 'widgets') {
      modalLayer.querySelectorAll('[data-widget]').forEach((input) => {
        input.onchange = () => {
          config.widgets.find((w) => w.type === input.dataset.widget).visible = input.checked;
          renderWidgets();
        };
      });
      $('restoreLayout').onclick = () => {
        for (const w of config.widgets) {
          delete w.anchor;
          delete w.x;
          delete w.y;
        }
        layoutDesktop();
        debounceSave();
        notify('已恢复自动布局');
      };
    }
    if (tab === 'appearance') {
      $('username').value = config.settings.username || '';
      on('username', 'input', (e) => {
        config.settings.username = e.target.value.trim();
        renderUsername();
      });
      const updatePreview = () => {
        applyBackground();
        $('bgType').dataset.type = config.background.type;
        $('preview').style.background = appRoot.style.background;
      };
      updatePreview();
      on('bgImage', 'input', (e) => {
        config.background.image = e.target.value;
        if (e.target.value) config.background.type = $('bgType').value = 'image';
        updatePreview();
      });
      on('bgType', 'change', (e) => {
        config.background.type = e.target.value;
        updatePreview();
      });
      on('themeName', 'input', (e) => (config.background.themeName = e.target.value));
      on('bgColor', 'input', (e) => {
        config.background.color = e.target.value;
        updatePreview();
      });
      on('bgColor2', 'input', (e) => {
        config.background.color2 = e.target.value;
        updatePreview();
      });
      on('bgBlur', 'input', (e) => {
        config.background.blur = e.target.value;
        updatePreview();
      });
      on('bgOverlay', 'input', (e) => {
        config.background.overlay = e.target.value;
        updatePreview();
      });
      on('chooseBg', 'click', async () => {
        const image = await window.moyu.chooseImage();
        if (image) {
          config.background.image = image;
          config.background.type = 'image';
          $('bgImage').value = image;
          $('bgType').value = 'image';
          updatePreview();
          debounceSave();
        }
      });
      on('resetBg', 'click', () => {
        config.background = {
          type: 'twilight',
          color: '#111827',
          color2: '#312e81',
          image: '',
          fit: 'cover',
          blur: 0,
          opacity: 1,
          overlay: 0.12,
          themeName: '暮色山湖',
        };
        applyBackground();
        debounceSave();
        openSettings();
      });
    }
    if (tab === 'dock') {
      on('dockPosition', 'change', (e) => {
        config.dock.position = e.target.value;
        renderDock();
      });
      on('dockHeight', 'input', (e) => {
        config.dock.height = e.target.value;
        renderDock();
      });
      on('dockOpacity', 'input', (e) => {
        config.dock.opacity = e.target.value;
        renderDock();
      });
      on('dockRadius', 'input', (e) => {
        config.dock.radius = e.target.value;
        renderDock();
      });
      on('dockVisible', 'change', (e) => {
        config.dock.visible = e.target.checked;
        renderDock();
      });
    }
    if (tab === 'layout') {
      on('layoutType', 'change', (e) => {
        config.desktop.layout = e.target.value;
        renderDesktop();
      });
      on('iconSize', 'input', (e) => {
        config.desktop.iconSize = e.target.value;
        renderDesktop();
      });
      on('showLabels', 'change', (e) => {
        config.desktop.showLabels = e.target.checked;
        renderDesktop();
      });
      on('locked', 'change', (e) => {
        config.desktop.locked = e.target.checked;
        renderDesktop();
      });
    }
    if (tab === 'data') {
      on('exportConfig', 'click', async () => {
        const result = await window.moyu.exportConfig(config);
        if (result.ok) notify('桌面配置已导出');
      });
      on('importConfig', 'click', async () => {
        const result = await window.moyu.importConfig();
        if (result.ok) {
          config = result.config;
          closeModal();
          renderAll();
          debounceSave();
          notify('桌面配置已导入');
        } else if (result.error) notify(result.error);
      });
      on('backupConfig', 'click', async () => {
        if (await saveNow()) notify('配置备份已更新');
      });
      window.moyu.systemInfo().then((info) => {
        if ($('systemInfo'))
          $('systemInfo').textContent =
            `版本 ${info.version} · ${info.platform}/${info.arch} · 数据目录 ${info.userData}`;
      });
    }
  }

  function renderAll() {
    renderUsername();
    ensureWidgets();
    applyBackground();
    renderWidgets();
    renderDock();
  }
  function clearSearch() {
    $('searchInput').value = searchQuery = '';
    $('clearSearch').classList.add('hidden');
    pageIndex = 0;
    renderDesktop();
  }
  desktop.addEventListener('contextmenu', (e) => {
    if (e.target.closest('.widget, .desktop-item')) return;
    e.preventDefault();
    showDesktopMenu(e.clientX, e.clientY);
  });
  desktop.addEventListener('click', (event) => {
    if (event.target.closest('.desktop-item')) return;
    selectedId = null;
    desktopItems.querySelector('.selected')?.classList.remove('selected');
  });
  desktop.addEventListener('dragover', (e) => e.preventDefault());
  desktop.addEventListener('drop', async (e) => {
    e.preventDefault();
    const rect = desktopItems.getBoundingClientRect();
    const id = e.dataTransfer.getData('text/moyu-item');
    const item = itemById(id);
    const target = itemById(e.target.closest('.desktop-item')?.dataset.id);
    const folder = target?.type === 'folder' && target.id !== id ? target : null;
    const x = Math.round(e.clientX - rect.left - 46);
    const y = Math.round(e.clientY - rect.top - 42);
    if (item && !config.desktop.locked) {
      if (folder && item.type !== 'folder') {
        item.parentId = folder.target;
        notify('已移动到文件夹“' + folder.name + '”');
      } else {
        Object.assign(item, { x, y });
      }
      itemsChanged();
      return;
    }
    const paths = Array.from(e.dataTransfer.files, (f) => window.moyu.filePath(f)).filter(Boolean);
    if (paths.length) {
      for (const path of paths) {
        const kind = await window.moyu.pathKind(path);
        config.items.push({
          id: uid(),
          name: itemName(path),
          type: kind.kind === 'folder' ? 'directory' : fileType(path),
          target: path,
          parentId: folder?.target || currentFolderId,
          x,
          y,
        });
      }
      clearSearch();
      itemsChanged();
      notify('已添加 ' + paths.length + ' 个项目');
    }
  });
  $('searchInput').oninput = (e) => {
    searchQuery = e.target.value;
    pageIndex = 0;
    $('clearSearch').classList.toggle('hidden', !searchQuery);
    renderDesktop();
  };
  $('clearSearch').onclick = clearSearch;
  $('addButton').onclick = openAddItem;
  $('emptyAdd').onclick = () => (searchQuery.trim() ? clearSearch() : openAddItem());
  $('settingsButton').onclick = openSettings;
  document.addEventListener('click', (e) => {
    if (!e.target.closest('.context-menu')) hideMenu();
  });
  document.addEventListener('keydown', (e) => {
    if (busy) return;
    if (e.key === 'Escape') {
      if (!menu.classList.contains('hidden')) hideMenu();
      else if (!modalLayer.classList.contains('hidden')) closeModal();
      else {
        clearSearch();
        $('searchInput').blur();
      }
    }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k' && modalLayer.classList.contains('hidden')) {
      e.preventDefault();
      $('searchInput').select();
    }
  });
  window.moyu.onNotice(notify);
  window.moyu.onRequestSave(async () => {
    if (config && (await saveNow())) notify('已保存布局。请从右上角设置中关闭软件');
  });
  window.moyu.onInternalOpen(openInternal);
  function openInternal(id) {
    const widget = config.widgets.find((w) => w.type === id);
    if (!widget) return notify('没有找到此组件');
    if (!widget.visible) {
      widget.visible = true;
      renderWidgets();
      debounceSave();
    }
    const el = widgets.querySelector('[data-type="' + id + '"]');
    el.querySelector('textarea, input')?.focus();
    el.animate([{ borderColor: '#bbb7ff' }, { borderColor: 'rgba(255,255,255,.15)' }], 700);
  }
  let frame;
  window.addEventListener('resize', () => {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(() => {
      hideMenu();
      layoutDesktop();
    });
  });
  (async () => {
    appRoot.inert = true;
    config = await window.moyu.loadConfig();
    renderAll();
    appRoot.inert = false;
    setInterval(updateClock, 1000);
    const checks = config.items.filter((item) => ['file', 'exe', 'image', 'directory'].includes(item.type));
    await Promise.all(
      checks.map(async (item) => {
        item.missing = !(await window.moyu.pathExists(item.target));
      })
    );
    if (checks.length) renderDesktop();
  })();
})();

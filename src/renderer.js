(() => {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const desktop = $('desktop');
  const desktopItems = $('desktopItems');
  const widgets = $('widgets');
  const menu = $('contextMenu');
  const modalLayer = $('modalLayer');
  const toast = $('toast');
  let config;
  let storage;
  let searchQuery = '';
  let selectedId = null;
  let cancelWindowGesture;
  let toastTimer;
  let saveTimer;
  let pendingWallpaper;

  const uid = (prefix = 'item') =>
    `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  const clone = (value) => JSON.parse(JSON.stringify(value));
  const escapeHtml = (value) =>
    String(value ?? '').replace(
      /[&<>'"]/g,
      (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' })[c]
    );
  const escAttr = escapeHtml;
  const notify = (message, duration = 2600) => {
    clearTimeout(toastTimer);
    toast.textContent = message;
    toast.classList.add('show');
    if (duration) toastTimer = setTimeout(() => toast.classList.remove('show'), duration);
  };
  const { clamp, widgetLayout, desktopItemsLayout, moveWidget, resizeWidget } = desktopLayout;
  const titles = {
    clock: '时间',
    date: '日期',
    todo: '待办事项',
    calendar: '日历',
    note: '快速笔记',
    recent: '最近打开',
    system: '系统信息',
    profile: '个人名片',
    search: '搜索框',
    add: '添加项目',
    settings: '设置',
    favorites: '常用项目',
    video: '视频小窗',
    newFolder: '新建文件夹',
    todoLauncher: '待办入口',
    noteLauncher: '笔记入口',
  };
  const appRoot = $('app');
  const windowEdges = $('windowEdges');
  const indicator = $('pageIndicator');
  const iconCache = new Map();
  let boxes = [];
  let pageIndex = 0;
  let busy = false;
  let monthOffset = 0;
  let saveQueue = Promise.resolve();
  function fillGlyphs(root) {
    root.querySelectorAll('[data-glyph]').forEach((el) => {
      el.innerHTML = glyph(el.dataset.glyph);
    });
  }
  fillGlyphs(document);

  function saveNow() {
    clearTimeout(saveTimer);
    // Saving immediately after picking a large video must include the decoded selection.
    if (pendingWallpaper) return pendingWallpaper.then(saveNow);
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
    if (item.type === 'folder') return collectionIcon(getFolder(item.target));
    if (item.type === 'directory') return folderIcon;
    return glyph(item.type === 'internal' ? item.internal || item.target : item.type);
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
  function upgradeAppearance() {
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
    config.version = 3;
  }
  const wallpaper = createWallpaper($('wallpaper'), notify);

  function setRect(el, { x, y, w, h }) {
    Object.assign(el.style, { left: x + 'px', top: y + 'px', width: w + 'px', height: h + 'px' });
  }
  function layoutDesktop() {
    if (!config) return;
    const width = desktop.clientWidth,
      height = desktop.clientHeight;
    if (!width || !height) return;
    widgets.classList.toggle('locked', config.desktop.locked);
    boxes = widgetLayout(config.widgets, width, height, config.desktop.mode);
    widgets.querySelectorAll('.widget').forEach((el) => {
      const box = boxes.find((b) => b.type === el.dataset.type);
      if (box) setRect(el, box);
    });
    if ($('modeName')) $('modeName').textContent = config.desktop.mode === 'workbench' ? '工作台' : '我的桌面';
    renderDesktop();
  }

  function matchesSearch(item, query) {
    return `${item.name} ${item.note || ''} ${item.target || ''}`.toLowerCase().includes(query);
  }
  function renderDesktop() {
    if (!config) return;
    const q = searchQuery.trim().toLowerCase();
    const items = config.items.filter((item) => (q ? matchesSearch(item, q) : !item.parentId));
    const width = desktop.clientWidth,
      height = desktop.clientHeight;
    const restoreVisible = !$('restoreExplorer').classList.contains('hidden');
    const arrange = () => desktopItemsLayout(items, config.desktop, width, height, boxes, restoreVisible);
    let layout = arrange();
    if (!layout) {
      // Dispersed custom placements can consume every cell on smaller screens.
      boxes = widgetLayout(
        config.widgets.map((w) => (w.type === 'video' ? w : { type: w.type, visible: w.visible })),
        width,
        height,
        config.desktop.mode
      );
      for (const box of boxes) setRect(widgets.querySelector('[data-type="' + box.type + '"]'), box);
      layout = arrange();
      if (!layout) return;
    }
    const { pages, size, navigation } = layout;
    $('desktopNavigation').classList.toggle('hidden', !navigation);
    if (navigation) setRect($('desktopNavigation'), navigation);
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
      const isFolder = ['folder', 'directory'].includes(item.type);
      function select() {
        selectedId = item.id;
        desktopItems.querySelector('.selected')?.classList.remove('selected');
        el.classList.add('selected');
      }
      el.addEventListener('click', (event) => {
        select();
        if (isFolder && event.detail <= 1) openItem(item);
      });
      if (!isFolder) el.addEventListener('dblclick', () => openItem(item));
      el.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') openItem(item);
      });
      el.addEventListener('contextmenu', (e) => {
        e.preventDefault();
        select();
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
    const bottom = Math.max(0, ...boxes.map((b) => b.y + b.h));
    const below = width - start < 128 && height - bottom >= 88;
    empty.classList.toggle('hidden', !!items.length || (width - start < 128 && !below && !q));
    empty.classList.toggle('compact', width - start < 258);
    empty.style.left = (below ? (navigation?.x ?? width) / 2 : (width + start) / 2) + 'px';
    empty.style.top = below ? (height + bottom) / 2 + 'px' : '';
    empty.querySelector('strong').textContent = q ? '清除搜索' : '添加项目';
    empty.querySelector('p').textContent = q ? '没有匹配的项目' : '也可以将应用、文件或文件夹拖到桌面';
    if (!items.length && q && !below && width - start < 258) empty.style.left = width - 70 + 'px';
    indicator.classList.toggle('hidden', pages.length === 1);
    indicator.innerHTML = `<button aria-label="上一页" ${pageIndex ? '' : 'disabled'}>${glyph('left')}</button>
      <span aria-label="第 ${pageIndex + 1} 页，共 ${pages.length} 页">${pageIndex + 1}<span>${pages.length}</span></span>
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
    explorer.refresh();
    widgets.classList.toggle('locked', config.desktop.locked);
    renderDesktop();
    updateFavorites();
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
    if (item.type === 'folder') {
      const folder = getFolder(item.target);
      if (folder) return explorer.open(folder.id);
      // Some imports identify a physical directory with the old 'folder' type.
      if (!item.target || !/^(?:[A-Za-z]:[\\/]|[\\/])/.test(item.target)) return notify('找不到该收纳文件夹');
    }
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
    closeProfileSearch();
    menu.innerHTML = actions
      .map((action, index) =>
        action === 'divider'
          ? '<div style="height:1px;background:#ffffff14;margin:4px 5px"></div>'
          : `<button data-action="${index}" data-shortcut="${action.shortcut || ''}" class="${action.danger ? 'danger' : ''}">${action.label}</button>`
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
  function setFolderName(folder, name) {
    folder.name = name;
    for (const entry of config.items) {
      if (entry.type === 'folder' && entry.target === folder.id) entry.name = name;
    }
  }
  function renameItem(item) {
    const folder = item.type === 'folder' && getFolder(item.target);
    function submit() {
      const input = $('renameName');
      const name = input.value.trim();
      if (!name) {
        input.focus();
        return notify('请输入显示名称');
      }
      if (folder) setFolderName(folder, name);
      else item.name = name;
      closeModal();
      itemsChanged();
      const row = [...document.querySelectorAll(explorer.visible() ? '.folder-entry' : '.desktop-item')].find(
        (el) => el.dataset.id === item.id
      );
      row?.focus({ preventScroll: true });
      saveNow().then((ok) => {
        if (ok) notify('已重命名');
      });
    }
    openModal(
      '重命名',
      `<div class="form-row"><label for="renameName">显示名称</label>
        <input id="renameName" autocomplete="off" spellcheck="false" aria-describedby="renameHint">
        <span id="renameHint" class="form-help">${folder ? '同步更新这个收纳文件夹的名称。' : '仅修改显示名称，保留原文件名和打开路径。'}</span></div>`,
      [{ label: '取消' }, { label: '确定', className: 'primary-button', run: submit }],
      { small: true, icon: folder ? 'folder' : 'file' }
    );
    const input = $('renameName');
    input.value = item.name;
    input.focus();
    input.select();
    input.onkeydown = (e) => {
      if (e.key === 'Enter' && !e.isComposing) {
        e.preventDefault();
        submit();
      }
    };
  }
  function showItemMenu(x, y, item) {
    const canCollect =
      storage.directory &&
      ['image', 'file'].includes(item.type) &&
      window.moyu.canCollect(item.target, storage.directory);
    showMenu(x, y, [
      { label: '打开', run: () => openItem(item) },
      { label: '重命名', shortcut: 'F2', run: () => renameItem(item) },
      ...(canCollect ? [{ label: '复制到收纳目录', run: () => collectExisting(item) }] : []),
      {
        label: config.pinnedIds.includes(item.id) ? '从常用项目移除' : '固定到常用项目',
        run: () => toggleFavorite(item),
      },
      item.type === 'folder' && getFolder(item.target)
        ? { label: '编辑文件夹', run: () => openEditFolder(getFolder(item.target)) }
        : { label: '编辑项目', run: () => openEditItem(item) },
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
      storage.directory
        ? { label: '打开收纳目录', run: openStorage }
        : { label: '设置收纳目录', run: () => openSettings('data') },
      { label: '添加组件', run: () => widgetGallery(x, y) },
      { label: '搜索项目', run: focusSearch },
      { label: '打开设置', run: openSettings },
      ...(config.desktop.window.position ? [{ label: '桌面归位', run: resetWindow }] : []),
      { label: config.desktop.mode === 'desktop' ? '切换工作台模式' : '切换桌面模式', run: toggleMode },
      {
        label: config.desktop.locked ? '解锁图标和组件' : '锁定图标和组件',
        run: () => {
          config.desktop.locked = !config.desktop.locked;
          itemsChanged();
          notify(config.desktop.locked ? '图标和组件已锁定' : '图标和组件已解锁');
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
      config.pinnedIds = config.pinnedIds.filter((id) => id !== item.id);
      itemsChanged();
      notify('项目已删除');
    };
    if (
      !config.settings.confirmDelete ||
      confirm(`确定删除“${item.name}”吗？\n仅移除桌面快捷方式，原文件和收纳目录中的文件都会保留。`)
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

  async function openStorage() {
    const target = storage.directory;
    if ((await window.moyu.pathKind(target)).kind === 'folder') {
      const result = await window.moyu.openItem({ type: 'directory', target });
      if (result.ok) return;
    }
    notify('无法打开收纳目录，请检查设备或在设置中更换目录');
  }
  // Serialize disk copies, including when several files have the same name.
  // Do not allow a reload, a second submit or a config swap mid-import.
  async function prepareFiles(paths) {
    const ready = [],
      failures = [];
    busy = true;
    appRoot.inert = modalLayer.inert = true;
    let index = 0;
    const progress = () =>
      notify('正在添加 ' + (index + 1) + ' / ' + paths.length + '　' + itemName(paths[index]), 0);
    let showProgress = false;
    const timer = setTimeout(() => {
      showProgress = true;
      progress();
    }, 350);
    try {
      for (const source of paths) {
        try {
          const file = await window.moyu.preparePath(source);
          if (file.error) failures.push(itemName(source) + '：' + file.error);
          else ready.push(file);
        } catch (error) {
          failures.push(itemName(source) + '：' + error.message);
        }
        index++;
        if (showProgress && index < paths.length) progress();
      }
    } finally {
      clearTimeout(timer);
      busy = false;
      appRoot.inert = !modalLayer.classList.contains('hidden');
      modalLayer.inert = false;
    }
    if (failures.length)
      notify(
        (paths.length > 1 ? '已添加 ' + ready.length + ' 个，失败 ' + failures.length + ' 个。' : '') +
          failures[0],
        6000
      );
    return { ready, failed: failures.length > 0 };
  }
  async function collectExisting(item) {
    if (busy) return;
    const {
      ready: [file],
    } = await prepareFiles([item.target]);
    if (!file) return;
    if (!file.copied) return notify('此项目无需重复收纳');
    item.target = file.target;
    item.missing = false;
    itemsChanged();
    if (await saveNow()) notify('已改用收纳目录中的副本，原文件已保留');
  }
  async function addPaths(paths, parentId = null, position = {}, details = {}) {
    if (!paths.length || busy) return;
    if (parentId && !getFolder(parentId)) return notify('目标收纳文件夹已移除');
    const { ready, failed } = await prepareFiles(paths);
    if (!ready.length) return;
    for (const { target, kind } of ready) {
      config.items.push({
        id: uid(),
        name: details.name || itemName(target),
        note: details.note || '',
        type: kind === 'folder' ? 'directory' : fileType(target),
        target,
        parentId,
        ...position,
      });
    }
    if ($('newTarget')) closeModal();
    if (searchQuery) clearSearch();
    itemsChanged();
    const copies = ready.filter((file) => file.copied).length;
    if ((await saveNow()) && !failed)
      notify('已添加 ' + ready.length + ' 个项目' + (copies ? '，已收纳 ' + copies + ' 个文件' : ''));
  }

  const explorer = createExplorer({
    getConfig: () => config,
    iconFor,
    loadIcons,
    openItem,
    editFolder: openEditFolder,
    menuFor: showItemMenu,
    addPaths,
    changed: itemsChanged,
    onRestoreChange: layoutDesktop,
    notify,
    escapeHtml,
  });

  function applyPopupStyle() {
    const { popupStyle, popupEffects } = config.settings;
    const { transparency, blur, dim } = popupEffects[popupStyle];
    modalLayer.dataset.surface = popupStyle;
    modalLayer.style.setProperty('--panel-tint', transparency == null ? '' : (100 - transparency) / 100);
    modalLayer.style.setProperty('--panel-blur', blur == null ? '' : blur + 'px');
    modalLayer.style.setProperty('--panel-dim', dim == null ? '' : dim / 100);
  }

  function openModal(title, body, actions = [], options = {}) {
    cancelWindowGesture?.();
    closeProfileSearch();
    applyPopupStyle();
    modalLayer.innerHTML = `<div class="modal ${options.small ? 'small' : ''}" role="dialog" aria-modal="true" aria-labelledby="modalTitle">
      <span class="glass-light" aria-hidden="true"></span>
      <div class="modal-head">
        <h2 id="modalTitle">${options.icon ? glyph(options.icon) : ''}${escapeHtml(title)}</h2>
        <button class="modal-close" id="modalClose" aria-label="关闭面板">${glyph('close')}</button>
      </div>
      ${options.tabs || ''}
      <div class="modal-body">${body}</div>
      <div class="modal-foot">${actions.map((action, index) => `<button class="${action.className || 'secondary-button'}" data-modal-action="${index}">${action.label}</button>`).join('')}</div>
    </div>`;
    appRoot.inert = true;
    modalLayer.classList.remove('hidden');
    loadIcons(modalLayer);
    $('modalClose').addEventListener('click', closeModal);
    const panel = modalLayer.querySelector('.modal');
    panel.addEventListener('click', (event) => event.stopPropagation());
    // Move only the highlight, keeping the backdrop filter and controls stationary.
    const light = panel.querySelector('.glass-light');
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
    panel.onpointermove = (event) => {
      if (modalLayer.dataset.surface !== 'liquid' || reducedMotion.matches) return;
      light.style.transform = `translateX(${event.clientX - innerWidth / 2}px)`;
    };
    panel.onpointerleave = () => light.style.removeProperty('transform');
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
    const hint = storage.directory
      ? '图片、文档等会复制到收纳目录，应用仍从原位置打开。'
      : '当前仅保存快捷方式，可在“设置 → 数据”中开启文件收纳。';
    const body = `<div class="form-row"><label for="newType">项目类型</label>
        <select id="newType"><option value="file">文件或 EXE</option><option value="folder">文件夹</option><option value="url">网页网址</option><option value="internal">软件功能</option></select>
      </div>
      <div class="form-row" id="targetRow">
        <label for="newTarget">文件路径</label>
        <div style="display:flex;gap:7px"><input id="newTarget" placeholder="选择文件或输入完整路径"/><button class="secondary-button" id="chooseTarget">选择</button></div>
        <div class="form-help" id="storageHint" title="${escAttr(storage.directory)}">${hint}</div>
      </div>
      <div class="form-row"><label for="newName">显示名称</label><input id="newName" placeholder="留空则自动使用文件名" /></div>
      <div class="form-row"><label for="newNote">备注</label><textarea id="newNote" placeholder="可选，例如文件用途"></textarea></div>`;
    openModal('添加项目', body, [
      { label: '取消', className: 'secondary-button' },
      {
        label: '添加到桌面',
        className: 'primary-button',
        run: async () => {
          const type = $('newType').value;
          const target = $('newTarget').value.trim();
          if (!target) return notify('请先选择路径或填写网址');
          if (type === 'file' || type === 'folder') {
            if (type === 'folder' && (await window.moyu.pathKind(target)).kind !== 'folder')
              return notify('请选择有效的文件夹');
            return addPaths(
              [target],
              null,
              {},
              { name: $('newName').value.trim(), note: $('newNote').value.trim() }
            );
          }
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
            type,
            target,
            note: $('newNote').value.trim(),
            parentId: null,
          };
          config.items.push(item);
          closeModal();
          itemsChanged();
          notify('项目已添加');
        },
      },
    ]);
    $('newType').addEventListener('change', () => {
      const type = $('newType').value;
      $('newName').placeholder = '留空则自动生成名称';
      $('storageHint').classList.toggle('hidden', type !== 'file');
      $('chooseTarget').classList.toggle('hidden', !['file', 'folder'].includes(type));
      $('targetRow').querySelector('label').textContent =
        type === 'url'
          ? '网页网址'
          : type === 'folder'
            ? '文件夹路径'
            : type === 'internal'
              ? '功能标识'
              : '文件路径';
      $('newTarget').placeholder =
        type === 'internal' ? '例如 search、note、calendar 或 todo' : type === 'url' ? 'https://…' : '选择路径';
    });
    $('chooseTarget').addEventListener('click', async () => {
      const type = $('newType').value;
      let selectedPath;
      if (type === 'folder') selectedPath = await window.moyu.chooseFolder();
      else if (type === 'file') {
        const paths = await window.moyu.chooseFiles({ multiple: true });
        if (paths.length > 1) return addPaths(paths);
        selectedPath = paths[0];
      }
      if (selectedPath) {
        $('newTarget').value = selectedPath;
        $('newName').placeholder = itemName(selectedPath);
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
            setFolderName(folder, $('folderName').value.trim() || folder.name);
            folder.color = $('folderColor').value;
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

  const quickSearch = $('profileSearch');
  const quickInput = $('profileQuery');
  const quickResults = $('profileResults');
  let matches = [],
    activeMatch = -1;

  function closeProfileSearch(restoreFocus = false) {
    if (quickSearch.classList.contains('hidden')) return;
    quickSearch.classList.add('hidden');
    quickInput.value = '';
    quickInput.setAttribute('aria-expanded', 'false');
    quickInput.removeAttribute('aria-activedescendant');
    quickResults.replaceChildren();
    matches = [];
    activeMatch = -1;
    $('profileButton')?.setAttribute('aria-expanded', 'false');
    if (restoreFocus) $('profileButton')?.focus({ preventScroll: true });
  }

  function showProfileSearch(owner) {
    hideMenu();
    closeProfileSearch();
    quickSearch.classList.remove('hidden');
    const anchor = owner.getBoundingClientRect();
    const above = anchor.top - 16;
    const below = innerHeight - anchor.bottom - 16;
    const up = above >= 94 || above >= below;
    const available = up ? above : below;
    const left = clamp(
      anchor.left + (anchor.width - quickSearch.offsetWidth) / 2,
      6,
      innerWidth - quickSearch.offsetWidth - 6
    );
    quickSearch.classList.toggle('opens-up', up);
    Object.assign(quickSearch.style, {
      left: Math.round(left) + 'px',
      top: up ? 'auto' : anchor.bottom + 10 + 'px',
      bottom: up ? innerHeight - anchor.top + 10 + 'px' : 'auto',
    });
    quickSearch.style.setProperty('--result-space', Math.max(0, available - 52) + 'px');
    quickSearch.style.setProperty('--arrow-x', anchor.left + anchor.width / 2 - left + 'px');
    $('profileButton')?.setAttribute('aria-expanded', 'true');
    quickInput.focus({ preventScroll: true });
  }

  function selectMatch(index) {
    const buttons = quickResults.children;
    buttons[activeMatch]?.setAttribute('aria-selected', 'false');
    activeMatch = index;
    const active = buttons[index];
    if (!active) return;
    active.setAttribute('aria-selected', 'true');
    quickInput.setAttribute('aria-activedescendant', active.id);
    active.scrollIntoView({ block: 'nearest' });
  }

  function launchMatch(index) {
    const item = matches[index];
    if (!item) return;
    closeProfileSearch();
    openItem(item);
  }

  quickInput.oninput = () => {
    const q = quickInput.value.trim().toLowerCase();
    matches = q ? config.items.filter((item) => matchesSearch(item, q)) : [];
    activeMatch = -1;
    quickInput.removeAttribute('aria-activedescendant');
    quickInput.setAttribute('aria-expanded', String(!!q));
    quickResults.replaceChildren();
    if (!q) return;
    if (!matches.length) {
      quickResults.innerHTML = '<div class="profile-no-match" role="status">没有匹配的项目</div>';
      return;
    }
    matches.forEach((item, index) => {
      const row = document.createElement('button');
      row.id = 'profileMatch' + index;
      row.tabIndex = -1;
      row.setAttribute('role', 'option');
      row.title = item.name;
      row.innerHTML = `<span class="match-icon">${iconFor(item)}</span><span class="match-name">${escapeHtml(item.name)}</span>${glyph('forward')}`;
      row.onmousedown = (e) => e.preventDefault();
      row.onclick = () => launchMatch(index);
      quickResults.appendChild(row);
    });
    selectMatch(0);
    loadIcons(quickResults);
  };
  quickInput.onkeydown = (e) => {
    if (e.isComposing || !matches.length) return;
    if (e.key === 'Enter') {
      e.preventDefault();
      launchMatch(activeMatch);
    } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      e.preventDefault();
      selectMatch((activeMatch + (e.key === 'ArrowUp' ? -1 : 1) + matches.length) % matches.length);
    }
  };
  $('closeProfileSearch').onclick = () => closeProfileSearch(true);
  document.addEventListener(
    'pointerdown',
    (e) => {
      if (!quickSearch.classList.contains('hidden') && !quickSearch.contains(e.target)) closeProfileSearch();
    },
    true
  );
  document.addEventListener('focusin', (e) => {
    if (!quickSearch.classList.contains('hidden') && !quickSearch.contains(e.target)) closeProfileSearch();
  });
  window.addEventListener('blur', () => closeProfileSearch());
  quickSearch.oncontextmenu = (e) => e.stopPropagation();

  function focusSearch() {
    hideMenu();
    if (explorer.visible()) explorer.minimize();
    openInternal('search');
    $('searchInput').select();
  }
  function setQuery(value) {
    searchQuery = value;
    pageIndex = 0;
    const input = $('searchInput');
    if (input) {
      if (input.value !== value) input.value = value;
      $('clearSearch').classList.toggle('hidden', !value);
    }
    renderDesktop();
  }
  function renderUtility(body, type, template) {
    body.append(template.content.cloneNode(true));
    fillGlyphs(body);
    const action = body.querySelector('.utility-handle');
    if (type === 'search') {
      const input = body.querySelector('input');
      input.value = searchQuery;
      input.oninput = () => setQuery(input.value);
      action.onclick = () => input.select();
      const clear = body.querySelector('#clearSearch');
      clear.classList.toggle('hidden', !searchQuery);
      clear.onclick = () => {
        clearSearch();
        input.focus();
      };
    } else if (type === 'profile') {
      action.onclick = () => {
        openSettings();
        $('username').select();
      };
    } else {
      action.onclick = {
        settings: openSettings,
        add: openAddItem,
        newFolder: openNewFolder,
        todoLauncher: () => openInternal('todo'),
        noteLauncher: () => openInternal('note'),
      }[type];
    }
  }

  const player = createVideoWidget({
    notify,
    debounceSave,
    fit(ratio) {
      const video = config.widgets.find((w) => w.type === 'video');
      if (video.visible === false || video.collapsed || cancelWidgetGesture) return;
      const next = desktopLayout.fitVideo(boxes, ratio, desktop.clientWidth, desktop.clientHeight);
      if (next !== boxes) saveBoxes(next, 'video');
    },
  });

  let todoDraft = '';
  function renderWidgets() {
    cancelWidgetGesture?.();
    closeProfileSearch();
    const search = config.widgets.find((w) => w.type === 'search');
    // A hidden search field must never leave the desktop silently filtered.
    if (searchQuery && (search.visible === false || search.collapsed)) {
      searchQuery = '';
      pageIndex = 0;
    }
    todoDraft = widgets.querySelector('.todo-input')?.value ?? todoDraft;
    widgets.replaceChildren();
    for (const widget of config.widgets.filter((w) => w.visible !== false)) {
      const type = widget.type;
      const el = document.createElement('section');
      el.className = 'widget ' + type;
      el.classList.toggle('collapsed', Boolean(widget.collapsed));
      el.dataset.type = type;
      el.dataset.id = widget.id;
      el.style.setProperty('--widget-opacity', widget.opacity ?? 0.86);
      el.setAttribute('aria-label', titles[type]);
      el.innerHTML = `<div class="widget-header">
        <span class="widget-title">${glyph(type)}<span>${titles[type]}</span></span>
        <span class="widget-tools"></span>
        <span class="widget-controls">
          <button class="widget-collapse" title="${widget.collapsed ? '展开' : '收起'}${titles[type]}" aria-expanded="${!widget.collapsed}">${glyph(widget.collapsed ? 'down' : 'hide')}</button>
          <button class="widget-hide" title="隐藏${titles[type]}" aria-label="隐藏${titles[type]}">${glyph('close')}</button>
        </span>
        </div><div class="widget-body"></div>
        <span class="widget-grip" role="button" tabindex="0" aria-label="调整${titles[type]}大小" title="拖动调整大小，或使用方向键"></span>`;
      const body = el.querySelector('.widget-body');
      const tools = el.querySelector('.widget-tools');
      const template = $(type + 'Template');
      if (template) {
        el.classList.add('utility');
        renderUtility(body, type, template);
      } else if (type === 'clock') {
        body.innerHTML = '<div class="clock-time"></div><div class="clock-date"></div>';
      } else if (type === 'date') {
        body.innerHTML =
          '<strong class="date-day"></strong><div><div class="date-week"></div><div class="date-month"></div></div>';
      } else if (type === 'todo') {
        body.innerHTML = `<form class="todo-form"><button aria-label="添加待办" title="添加待办">${glyph('add')}</button>
          <input class="todo-input" placeholder="添加待办，回车确认" aria-label="添加待办内容" maxlength="500"></form>
          <div class="todo-list" tabindex="0"></div>`;
        const input = body.querySelector('.todo-input');
        input.value = todoDraft;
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
      el.querySelector('.widget-collapse').onclick = () => collapseWidget(widget);
      el.querySelector('.widget-hide').onclick = () => hideWidget(widget);
      widgets.appendChild(el);
      makeWidgetDraggable(el, widget);
    }
    player.mount(
      widgets.querySelector('.widget.video'),
      config.widgets.find((w) => w.type === 'video')
    );
    renderUsername();
    renderTodoList();
    renderCalendar();
    updateClock();
    updateRecent();
    updateFavorites();
    layoutDesktop();
  }
  let currentDay;
  function updateClock() {
    const now = new Date();
    if (currentDay !== now.toDateString()) {
      currentDay = now.toDateString();
      renderCalendar();
    }
    const date = widgets.querySelector('.date');
    if (date) {
      const weekday = now.toLocaleDateString('zh-CN', { weekday: 'long' });
      date.querySelector('.date-day').textContent = now.getDate();
      date.querySelector('.date-week').textContent = weekday;
      date.querySelector('.date-month').textContent = now.getFullYear() + '年' + (now.getMonth() + 1) + '月';
      date.querySelector('.widget-title span').textContent = now.getMonth() + 1 + '月' + now.getDate() + '日';
    }
    const clock = widgets.querySelector('.clock-time');
    if (!clock) return;
    clock.textContent = now.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
    widgets.querySelector('.clock .widget-title span').textContent = clock.textContent;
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
  function updateWidgetState(widget, changes) {
    Object.assign(widget, changes);
    renderWidgets();
    debounceSave();
  }
  function hideWidget(widget) {
    updateWidgetState(widget, { visible: false });
    notify('已隐藏，可右键桌面选择“添加组件”恢复');
  }
  function collapseWidget(widget) {
    updateWidgetState(widget, { collapsed: !widget.collapsed });
  }
  function widgetGallery(clientX, clientY) {
    const descriptions = {
      clock: '实时显示本地时间',
      date: '年月、日期和星期',
      calendar: '浏览整月与切换月份',
      todo: '记录任务和完成进度',
      note: '随手记录，自动保存',
      recent: '快速访问最近的项目',
      system: '版本与系统信息',
      profile: '用户名与桌面模式',
      search: '搜索项目 · Ctrl K',
      add: '添加文件、目录或网址',
      settings: '外观、布局与退出',
      favorites: '固定常用快捷方式',
      video: '抖音、哔哩哔哩',
      newFolder: '创建收纳文件夹',
      todoLauncher: '一键打开待办事项',
      noteLauncher: '一键打开快速笔记',
    };
    const cards = config.widgets
      .map((w) => {
        const state = w.visible === false ? '添加' : w.collapsed ? '展开' : '定位';
        return `<div class="widget-card">
        <span class="widget-symbol symbol-${w.type}">${glyph(w.type)}</span>
        <div><strong>${titles[w.type]}</strong><small>${descriptions[w.type]}</small></div>
        <button data-add-widget="${w.type}" class="${w.visible !== false ? 'secondary-button' : 'primary-button'}">${state}</button>
      </div>`;
      })
      .join('');
    openModal('添加组件', '<div class="widget-gallery">' + cards + '</div>', [
      {
        label: '管理组件',
        run: () => {
          openSettings();
          modalLayer.querySelector('[data-tab="widgets"]').click();
        },
      },
      { label: '完成', className: 'primary-button' },
    ]);
    for (const btn of modalLayer.querySelectorAll('[data-add-widget]')) {
      btn.onclick = () => {
        const w = config.widgets.find((v) => v.type === btn.dataset.addWidget);
        const fresh = w.visible === false && !w.position && !w.anchor && !w.size && !config.desktop.locked;
        if (fresh && w.type !== 'video') {
          const area = desktop.getBoundingClientRect();
          const sizes = {
            date: [235, 120],
            clock: [264, 143],
            recent: [320, 105],
            system: [245, 103],
            calendar: [278, 258],
            note: [270, 190],
            todo: [268, 230],
            profile: [192, 56],
            search: [274, 56],
            add: [56, 56],
            settings: [56, 56],
            favorites: [314, 110],
            newFolder: [56, 56],
            todoLauncher: [56, 56],
            noteLauncher: [56, 56],
          };
          const [width, height] = sizes[w.type];
          w.size = { w: width, h: height };
          w.position = {
            x: clamp((clientX - area.left - width / 2) / area.width, 0, 1),
            y: clamp((clientY - area.top - 22) / area.height, 0, 1),
          };
        }
        closeModal();
        openInternal(w.type);
      };
    }
  }
  function saveBoxes(next, resized) {
    const width = desktop.clientWidth,
      height = desktop.clientHeight;
    for (const box of next) {
      const old = boxes.find((b) => b.type === box.type);
      if (old.x === box.x && old.y === box.y && old.w === box.w && old.h === box.h) continue;
      const w = config.widgets.find((w) => w.type === box.type);
      w.position = { x: box.x / width, y: box.y / height };
      if (box.type === resized || (!w.collapsed && $(box.type + 'Template'))) w.size = { w: box.w, h: box.h };
      if (box.type === 'video') {
        // A floating move or resize never needs a desktop reflow.
        Object.assign(old, box);
        setRect(widgets.querySelector('.video'), box);
        debounceSave();
        return;
      }
    }
    // A smaller display can temporarily substitute responsive sizes. If a user
    // edits that layout, keep the previewed positions even after the next render.
    const replay = widgetLayout(config.widgets, width, height, config.desktop.mode);
    const mismatch = next.some((box) => {
      const actual = replay.find((b) => b.type === box.type);
      return actual.x !== box.x || actual.y !== box.y || actual.w !== box.w || actual.h !== box.h;
    });
    if (mismatch) {
      for (const box of next) {
        if (box.type === 'video') continue;
        const w = config.widgets.find((w) => w.type === box.type);
        w.position = { x: box.x / width, y: box.y / height };
        if (!w.collapsed && w.size) w.size = { w: box.w, h: box.h };
      }
    }
    layoutDesktop();
    debounceSave();
  }
  function showWidgetMenu(e, widget) {
    if (widget.type === 'profile') {
      e.preventDefault();
      showProfileSearch(e.currentTarget);
      return;
    }
    if (widget.type !== 'search' && e.target.closest('textarea,input')) return;
    e.preventDefault();
    const size = (factor) => {
      const box = boxes.find((b) => b.type === widget.type);
      saveBoxes(
        resizeWidget(
          boxes,
          widget.type,
          box.w * factor,
          box.h * factor,
          desktop.clientWidth,
          desktop.clientHeight,
          true
        ),
        widget.type
      );
    };
    const actions = [{ label: widget.collapsed ? '展开组件' : '收起组件', run: () => collapseWidget(widget) }];
    if (widget.type === 'video' && !widget.collapsed) {
      actions.push({ label: player.maximized() ? '还原窗口' : '最大化', run: player.toggleMaximize });
    }
    if (widget.type === 'video' ? !player.maximized() : !config.desktop.locked) {
      if (!widget.collapsed)
        actions.push({ label: '放大组件', run: () => size(1.2) }, { label: '缩小组件', run: () => size(0.8) });
      actions.push({
        label: '恢复默认大小',
        run: () => {
          delete widget.size;
          updateWidgetState(widget, { collapsed: false });
        },
      });
    }
    actions.push({ label: '隐藏组件', run: () => hideWidget(widget) }, 'divider', {
      label: '添加组件',
      run: () => widgetGallery(e.clientX, e.clientY),
    });
    showMenu(e.clientX, e.clientY, actions);
  }

  // Preview the final legal placement before releasing the pointer. Commit once,
  // so cancel, lost capture and window resize never leave a half-saved layout.
  let cancelWidgetGesture;
  function makeWidgetDraggable(el, widget) {
    el.oncontextmenu = (e) => showWidgetMenu(e, widget);
    const grip = el.querySelector('.widget-grip');
    const header = el.querySelector('.widget-header');
    const action = el.querySelector('.utility-handle');
    const floating = widget.type === 'video';
    const locked = () => (floating ? player.maximized() : config.desktop.locked);
    // A drag starting on a launcher must not also click it on release.
    let dragged = false;
    if (action) {
      action.onpointerdown = begin;
      action.addEventListener(
        'click',
        (e) => {
          if (dragged && e.detail > 0) {
            e.preventDefault();
            e.stopImmediatePropagation();
          }
          dragged = false;
        },
        true
      );
    }
    function begin(e) {
      dragged = false;
      const sizing = e.currentTarget === grip;
      if (e.button !== 0 || !e.isPrimary || locked() || (e.currentTarget === header && e.target.closest('button')))
        return;
      e.preventDefault();
      hideMenu();
      cancelWidgetGesture?.();
      const handle = e.currentTarget;
      const original = boxes.find((b) => b.type === widget.type);
      const width = desktop.clientWidth,
        height = desktop.clientHeight;
      let next = boxes;
      const preview = document.createElement('div');
      preview.className = 'widget-preview';
      const showLayout = (list) => {
        for (const b of list) setRect(widgets.querySelector('[data-type="' + b.type + '"]'), b);
      };
      function finish(commit) {
        handle.onpointermove = handle.onpointerup = handle.onpointercancel = handle.onlostpointercapture = null;
        cancelWidgetGesture = null;
        el.classList.remove('dragging');
        preview.remove();
        if (handle.hasPointerCapture(e.pointerId)) handle.releasePointerCapture(e.pointerId);
        if (commit && next !== boxes) saveBoxes(next, sizing ? widget.type : null);
        else showLayout(boxes);
      }
      cancelWidgetGesture = () => finish(false);
      handle.setPointerCapture(e.pointerId);
      handle.onpointermove = (event) => {
        const dx = event.clientX - e.clientX,
          dy = event.clientY - e.clientY;
        if (Math.abs(dx) + Math.abs(dy) < 3 && !dragged) return;
        if (!dragged) {
          dragged = true;
          if (!floating) widgets.appendChild(preview);
          el.classList.add('dragging');
        }
        next = sizing
          ? resizeWidget(boxes, widget.type, original.w + dx, original.h + dy, width, height)
          : moveWidget(boxes, widget.type, original.x + dx, original.y + dy, width, height);
        const target = next.find((b) => b.type === widget.type);
        if (floating) return setRect(el, target);
        setRect(preview, target);
        preview.textContent = sizing ? target.w + ' × ' + target.h : '';
        if (sizing) showLayout(next);
        else
          setRect(el, {
            ...original,
            x: clamp(original.x + dx, 0, width - original.w),
            y: clamp(original.y + dy, 0, height - original.h),
          });
      };
      handle.onpointerup = () => finish(true);
      handle.onpointercancel = handle.onlostpointercapture = cancelWidgetGesture;
    }
    header.onpointerdown = grip.onpointerdown = begin;
    grip.onkeydown = (e) => {
      if (locked() || !['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) return;
      e.preventDefault();
      const b = boxes.find((b) => b.type === widget.type);
      const dx = e.key === 'ArrowLeft' ? -16 : e.key === 'ArrowRight' ? 16 : 0;
      const dy = e.key === 'ArrowUp' ? -16 : e.key === 'ArrowDown' ? 16 : 0;
      saveBoxes(
        resizeWidget(boxes, b.type, b.w + dx, b.h + dy, desktop.clientWidth, desktop.clientHeight),
        b.type
      );
    };
  }
  function horizontalWheel(e) {
    if (e.deltaY && this.scrollWidth > this.clientWidth) {
      e.preventDefault();
      this.scrollLeft += e.deltaY;
    }
  }
  function toggleFavorite(item) {
    const index = config.pinnedIds.indexOf(item.id);
    if (index < 0) {
      config.pinnedIds.push(item.id);
      openInternal('favorites');
      notify('已固定到常用项目');
    } else {
      config.pinnedIds.splice(index, 1);
      notify('已从常用项目移除');
    }
    updateFavorites();
    if (index < 0) {
      const list = widgets.querySelector('.favorites .widget-body');
      list.scrollLeft = list.scrollWidth;
    }
    debounceSave();
  }

  // Favorites reference the same items as the desktop and collection windows.
  function updateFavorites() {
    const list = widgets.querySelector('.favorites .widget-body');
    if (!list) return;
    const entries = config.pinnedIds.map(itemById).filter(Boolean);
    const hint = '拖入项目，或右键项目选择固定';
    list.innerHTML =
      entries
        .map(
          (item) =>
            `<button class="recent-row" data-pin="${escAttr(item.id)}" draggable="${!config.desktop.locked}" title="${escAttr(item.name)}">
      ${iconFor(item)}<span class="recent-name">${escapeHtml(item.name)}</span></button>`
        )
        .join('') || `<span class="muted" title="${hint}">${hint}</span>`;
    for (const button of list.querySelectorAll('[data-pin]')) {
      const id = button.dataset.pin;
      button.onclick = () => openItem(itemById(id));
      button.oncontextmenu = (e) => {
        e.preventDefault();
        e.stopPropagation();
        showItemMenu(e.clientX, e.clientY, itemById(id));
      };
      button.ondragstart = (e) => {
        if (config.desktop.locked) return e.preventDefault();
        e.dataTransfer.setData('text/moyu-pin', id);
      };
    }
    list.onwheel = horizontalWheel;
    list.ondragover = (e) => e.preventDefault();
    list.ondrop = (e) => {
      const id = e.dataTransfer.getData('text/moyu-pin') || e.dataTransfer.getData('text/moyu-item');
      if (!id) return;
      e.stopPropagation();
      e.preventDefault();
      if (config.desktop.locked || !itemById(id)) return;
      const pins = config.pinnedIds;
      const before = pins.indexOf(id);
      const target = pins.indexOf(e.target.closest('[data-pin]')?.dataset.pin);
      if (before >= 0 && before === target) return;
      if (before >= 0) pins.splice(before, 1);
      pins.splice(target < 0 ? pins.length : target, 0, id);
      updateFavorites();
      debounceSave();
    };
    loadIcons(list);
  }

  function openSettings(initialTab) {
    const tabs = [
      ['appearance', 'palette', '外观'],
      ['layout', 'layout', '布局'],
      ['widgets', 'grid', '组件'],
      ['data', 'database', '数据'],
    ];
    const tabbar =
      '<div class="tabbar" role="group" aria-label="设置分类">' +
      tabs.map(([tab, icon, name]) => `<button data-tab="${tab}">${glyph(icon)}${name}</button>`).join('') +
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
            if (!(await applyWindowSize())) return;
            if (await saveNow()) {
              closeModal();
              notify('设置已保存');
            }
          },
        },
      ],
      { tabs: tabbar, icon: 'settings' }
    );
    const content = $('settingsContent');
    const showTab = (tab) => {
      modalLayer
        .querySelectorAll('[data-tab]')
        .forEach((btn) => btn.setAttribute('aria-pressed', String(btn.dataset.tab === tab)));
      content.innerHTML = {
        appearance: appearanceSettings,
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
    showTab(initialTab === 'data' ? 'data' : 'appearance');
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
      '<span class="form-help wide">恢复组件的位置和大小，保留隐藏状态、笔记、待办和快捷方式。</span></div>'
    );
  }
  function renderUsername() {
    const label = $('displayName');
    if (!label) return;
    const name = config.settings.username || '用户';
    label.textContent = name;
    label.title = name;
    $('profileButton').setAttribute('aria-label', name + '，个人名片，右键搜索桌面项目');
    $('profileButton').title = name + ' · 单击更改用户名，右键搜索';
  }

  function rangeControl(id, label, min, max, value, step = 1) {
    return `<div class="range-control">
      <label for="${id}">${label}</label>
      <input type="range" id="${id}" min="${min}" max="${max}" step="${step}" value="${value}" />
      <output for="${id}"></output>
    </div>`;
  }

  function refreshRange(input, unit, multiplier = 1) {
    const value = input.valueAsNumber;
    const text = Math.round(value * multiplier) + unit;
    input.nextElementSibling.textContent = text;
    input.setAttribute('aria-valuetext', text);
    input.style.setProperty('--fill', ((value - input.min) / (input.max - input.min)) * 100 + '%');
  }

  function popupChoices() {
    return Object.entries(popupStyles.names)
      .map(
        ([style, name]) =>
          `<label class="surface-choice" data-preview="${style}">
        <input type="radio" name="popupStyle" value="${style}" ${config.settings.popupStyle === style ? 'checked' : ''} />
        <span class="surface-sample" aria-hidden="true"><span class="sample-panel"></span></span>
        <span class="surface-label"><span class="choice-mark">${glyph('check')}</span>${name}</span>
      </label>`
      )
      .join('');
  }

  function renderPopupControls() {
    const { popupStyle, popupEffects } = config.settings;
    const effects = popupEffects[popupStyle];
    const keys = Object.keys(popupStyles.presets[popupStyle]);
    const controls = $('popupControls');
    const reset = $('resetPopup');
    const updateReset = () => {
      reset.disabled = keys.every((key) => effects[key] === popupStyles.presets[popupStyle][key]);
    };
    controls.innerHTML = keys
      .map((key) => {
        const { label, min, max } = popupStyles.limits[key];
        return rangeControl('popup-' + key, label, min, max, effects[key]);
      })
      .join('');
    if (popupStyle === 'clear')
      controls.insertAdjacentHTML(
        'beforeend',
        '<span class="form-help">面板完全透明，压暗桌面可让文字更清晰。</span>'
      );
    if (popupStyle === 'dark')
      controls.innerHTML =
        '<span class="form-help wide">使用不透明的深色面板，适合在明亮或图案复杂的壁纸上阅读。</span>';
    for (const key of keys) {
      const slider = $('popup-' + key);
      const unit = popupStyles.limits[key].unit;
      refreshRange(slider, unit);
      slider.oninput = () => {
        effects[key] = slider.valueAsNumber;
        refreshRange(slider, unit);
        applyPopupStyle();
        updateReset();
      };
    }
    reset.hidden = !keys.length;
    updateReset();
    reset.onclick = () => {
      Object.assign(effects, popupStyles.presets[popupStyle]);
      renderPopupControls();
      applyPopupStyle();
      debounceSave();
    };
  }

  function appearanceSettings() {
    const bg = config.background;
    return `<section class="appearance-group">
      <div class="group-heading">
        <h3 id="popupLabel">弹窗样式</h3>
        <button class="reset-link" id="resetPopup">${glyph('reset')}重置参数</button>
      </div>
      <div class="surface-choices" role="radiogroup" aria-labelledby="popupLabel">${popupChoices()}</div>
      <div class="adjustments" id="popupControls"></div>
    </section>
    <section class="appearance-group">
      <div class="group-heading">
        <h3>桌面外观</h3>
        <button class="reset-link" id="resetBg">${glyph('reset')}恢复默认背景</button>
      </div>
      <div class="appearance-fields">
        <div class="form-row">
          <label for="username">用户名</label>
          <input id="username" type="text" placeholder="用户" autocomplete="off" spellcheck="false" dir="auto" />
        </div>
        <div class="form-row"><label for="bgType">桌面背景</label>
          <div class="background-select">
            <canvas id="preview" width="68" height="44" aria-hidden="true"></canvas>
            <select id="bgType">
              <option value="twilight">暮色山湖</option>
              <option value="gradient">渐变</option>
              <option value="color">纯色</option>
              <option value="image">本地图片</option>
              <option value="gif">GIF 动图</option>
              <option value="video">本地视频</option>
            </select>
          </div>
        </div>
        <div class="form-row"><label for="themeName">主题名称</label><input id="themeName" value="${escAttr(bg.themeName || '')}" /></div>
      </div>
      <div class="background-options">
        <div class="color-option main-color"><label for="bgColor">主色</label><input id="bgColor" type="color" value="${escAttr(bg.color || '#111827')}" /></div>
        <div class="color-option secondary-color"><label for="bgColor2">第二渐变色</label><input id="bgColor2" type="color" value="${escAttr(bg.color2 || '#312e81')}" /></div>
        <div id="wallpaperFiles" class="form-row image-path">
          <label for="bgImage">壁纸文件</label>
          <input id="bgImage" autocomplete="off" spellcheck="false" />
          <button class="secondary-button" id="chooseBg">选择文件</button>
          <select id="bgFit" aria-label="壁纸显示方式">
            <option value="cover">铺满</option>
            <option value="contain">适应</option>
          </select>
        </div>
      </div>
      <div class="adjustments">
        ${rangeControl('bgBlur', '背景模糊', 0, 30, Number(bg.blur || 0))}
        ${rangeControl('bgOverlay', '暗色遮罩', 0, 0.8, Number(bg.overlay ?? 0.12), 0.01)}
      </div>
    </section>`;
  }
  function layoutSettings() {
    const d = config.desktop;
    return `<div class="preference-list layout-settings">
      <section class="window-settings">
        <div class="width-row">
          <div class="window-title">桌面大小<span id="sizeReadout"></span><button class="reset-link" id="resetWindow" title="桌面归位（Ctrl+Shift+Home）">${glyph('reset')}归位</button></div>
          <div class="width-choices" role="radiogroup" aria-label="桌面大小预设">
            <label><input type="radio" name="windowWidth" value="full" ${d.window.width === 'full' ? 'checked' : ''}><span>全宽 100%</span></label>
            <label><input type="radio" name="windowWidth" value="half" ${d.window.width === 'half' ? 'checked' : ''}><span>半宽 50%</span></label>
          </div>
        </div>
        <label class="switch-row window-lock">
          <span>锁定大小和位置<small>解锁后拖动边角缩放，长按空白处 0.4 秒移动。</small></span>
          <input type="checkbox" role="switch" id="windowLocked" ${d.window.locked ? 'checked' : ''} />
        </label>
        <form id="customSize" class="custom-size" novalidate>
          <span>自定义<span>尺寸</span></span>
          <input id="desktopWidth" type="number" aria-label="桌面宽度" min="320" required>
          <span>×</span>
          <input id="desktopHeight" type="number" aria-label="桌面高度" min="420" required>
          <span>px</span>
          <button type="submit">应用</button>
        </form>
      </section>
      <div class="preference-row">
        <div><label for="layoutType">布局方式</label><small>拖动桌面项目时对齐网格，或自由放置。</small></div>
        <div class="form-row"><select id="layoutType"><option value="grid" ${d.layout === 'grid' ? 'selected' : ''}>网格吸附</option><option value="free" ${d.layout === 'free' ? 'selected' : ''}>自由布局</option></select></div>
      </div>
      <div class="preference-row">
        ${rangeControl('iconSize', '图标大小', 50, 110, Number(d.iconSize) || 74)}
      </div>
      <label class="preference-row switch-row">
        <span>显示图标名称<small>在图标下方显示文件、文件夹和快捷方式的名称。</small></span>
        <input type="checkbox" id="showLabels" ${d.showLabels ? 'checked' : ''} />
      </label>
      <label class="preference-row switch-row">
        <span>锁定图标和组件<small>固定图标和普通组件，视频小窗仍可移动和缩放。</small></span>
        <input type="checkbox" id="locked" ${d.locked ? 'checked' : ''} />
      </label>
    </div>`;
  }
  function dataSettings() {
    const enabled = Boolean(storage.directory);
    const path = storage.directory || storage.error || '未设置 · 当前仅保存快捷方式';
    return `<div class="preference-list data-settings">
      <div class="storage-panel">
        <div class="storage-heading">
          <div>${glyph('folder')}本地收纳目录</div>
          <div class="storage-actions">
            ${enabled ? '<button class="secondary-button" id="openStorage">打开目录</button>' : ''}
            ${enabled || storage.error ? '<button class="secondary-button" id="disableStorage">停用</button>' : ''}
            <button class="primary-button" id="chooseStorage">${enabled ? '更换目录' : '选择文件夹'}</button>
          </div>
        </div>
        <div class="storage-path" title="${escAttr(path)}">${escapeHtml(path)}</div>
        <div class="form-help">启用后，新添加的图片、文档等会自动复制，原件保留。应用、快捷方式和文件夹仍从原位置打开。</div>
      </div>
      <div class="preference-row">
        <div>导出桌面配置<small>保存桌面布局、弹窗样式、笔记和项目路径，不复制原文件。</small></div>
        <button class="secondary-button" id="exportConfig" aria-label="导出桌面配置">导出配置</button>
      </div>
      <div class="preference-row">
        <div>导入桌面配置<small>使用所选配置文件替换当前桌面设置和内容。</small></div>
        <button class="secondary-button" id="importConfig" aria-label="导入桌面配置">导入配置</button>
      </div>
      <div class="preference-row">
        <div>本地备份<small>保存当前桌面，并将上次保存的配置留作备份。</small></div>
        <button class="secondary-button" id="backupConfig">立即保存备份</button>
      </div>
      <p id="systemInfo" class="form-help"></p>
    </div>`;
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
          delete w.position;
          delete w.size;
          delete w.collapsed;
          delete w.x;
          delete w.y;
        }
        renderWidgets();
        debounceSave();
        notify('已恢复自动布局');
      };
    }
    if (tab === 'appearance') {
      renderPopupControls();
      modalLayer.querySelectorAll('input[name="popupStyle"]').forEach((radio) => {
        radio.onchange = () => {
          config.settings.popupStyle = radio.value;
          applyPopupStyle();
          renderPopupControls();
        };
      });
      $('username').value = config.settings.username || '';
      on('username', 'input', (e) => {
        config.settings.username = e.target.value.trim();
        renderUsername();
      });
      const bg = config.background;
      const typeSelect = $('bgType');
      const fileInput = $('bgImage');
      const files = $('wallpaperFiles');
      function display(type) {
        const format = wallpaper.format(type);
        typeSelect.value = type;
        typeSelect.dataset.type = type;
        typeSelect.toggleAttribute('data-media', Boolean(format));
        fileInput.value = format ? bg[type] || '' : '';
        fileInput.title = fileInput.value || '支持拖入壁纸文件';
        if (format) {
          fileInput.placeholder = format.hint;
          $('chooseBg').textContent = '选择' + format.name;
          $('chooseBg').title = format.hint;
        }
        wallpaper.preview();
      }
      function adjust() {
        wallpaper.adjust(bg);
        refreshRange($('bgBlur'), 'px');
        refreshRange($('bgOverlay'), '%', 100);
      }
      // Commit a file only after the image or the first video frame has loaded.
      async function selectFile(file) {
        const type = wallpaper.typeOf(file);
        if (!type) {
          wallpaper.cancel();
          notify('请选择图片、GIF、MP4 或 WebM 等本地壁纸文件');
          display(typeSelect.value);
          return;
        }
        fileInput.value = file;
        $('chooseBg').textContent = '加载中…';
        const loading = Promise.resolve(wallpaper.show({ ...bg, type, [type]: file }));
        pendingWallpaper = loading;
        const ok = await loading;
        if (pendingWallpaper !== loading) return;
        pendingWallpaper = null;
        if (ok === null || bg !== config.background) return;
        if (ok) {
          bg.type = type;
          bg[type] = file;
          debounceSave();
        }
        if (typeSelect.isConnected) display(ok ? type : typeSelect.value);
      }
      display(bg.type);
      adjust();
      $('bgFit').value = bg.fit === 'contain' ? 'contain' : 'cover';
      on('bgType', 'change', () => {
        const type = typeSelect.value;
        wallpaper.cancel();
        display(type);
        if (wallpaper.format(type)) {
          if (bg[type]) selectFile(bg[type]);
          return;
        }
        bg.type = type;
        wallpaper.show(bg);
      });
      on('chooseBg', 'click', async () => {
        const [file] = await window.moyu.chooseFiles({ filters: wallpaper.filters(typeSelect.value) });
        if (file && typeSelect.isConnected) selectFile(file);
      });
      on('bgImage', 'change', () => {
        const path = fileInput.value.trim().replace(/^"(.+)"$/, '$1');
        if (path) selectFile(path);
        else display(typeSelect.value);
      });
      on('bgImage', 'keydown', (event) => {
        if (event.key === 'Enter' && !event.isComposing) fileInput.blur();
      });
      files.ondragover = (event) => {
        event.preventDefault();
        files.classList.add('drag-over');
      };
      files.ondragleave = (event) => {
        if (!files.contains(event.relatedTarget)) files.classList.remove('drag-over');
      };
      files.ondrop = (event) => {
        event.preventDefault();
        files.classList.remove('drag-over');
        const [file] = event.dataTransfer.files;
        if (file) selectFile(window.moyu.filePath(file));
      };
      on('bgFit', 'change', (e) => {
        bg.fit = e.target.value;
        adjust();
      });
      on('themeName', 'input', (e) => (bg.themeName = e.target.value));
      on('bgColor', 'input', (e) => {
        bg.color = e.target.value;
        wallpaper.show(bg);
      });
      on('bgColor2', 'input', (e) => {
        bg.color2 = e.target.value;
        wallpaper.show(bg);
      });
      on('bgBlur', 'input', (e) => {
        bg.blur = e.target.value;
        adjust();
      });
      on('bgOverlay', 'input', (e) => {
        bg.overlay = e.target.value;
        adjust();
      });
      on('resetBg', 'click', () => {
        config.background = {
          type: 'twilight',
          color: '#111827',
          color2: '#312e81',
          image: '',
          gif: '',
          video: '',
          fit: 'cover',
          blur: 0,
          opacity: 1,
          overlay: 0.12,
          themeName: '暮色山湖',
        };
        wallpaper.show(config.background);
        debounceSave();
        openSettings();
      });
    }
    if (tab === 'layout') {
      syncWindowControls();
      on('customSize', 'submit', (event) => {
        event.preventDefault();
        applyWindowSize();
      });
      on('customSize', 'input', (event) => {
        event.stopPropagation();
        $('customSize').dataset.edited = 'true';
      });
      for (const choice of modalLayer.querySelectorAll('input[name="windowWidth"]')) {
        choice.onchange = () => configureWindow({ width: choice.value, position: null });
      }
      on('windowLocked', 'change', async (e) => {
        const locked = e.target.checked;
        if (locked && !(await applyWindowSize())) {
          e.target.checked = false;
          return;
        }
        configureWindow({ locked });
      });
      on('resetWindow', 'click', resetWindow);
      refreshRange($('iconSize'), 'px');
      on('layoutType', 'change', (e) => {
        config.desktop.layout = e.target.value;
        renderDesktop();
      });
      on('iconSize', 'input', (e) => {
        config.desktop.iconSize = e.target.value;
        refreshRange(e.target, 'px');
        renderDesktop();
      });
      on('showLabels', 'change', (e) => {
        config.desktop.showLabels = e.target.checked;
        renderDesktop();
      });
      on('locked', 'change', (e) => {
        config.desktop.locked = e.target.checked;
        updateFavorites();
        layoutDesktop();
      });
    }
    if (tab === 'data') {
      const changeStorage = async (disable) => {
        const result = await (disable ? window.moyu.disableStorage() : window.moyu.chooseStorage());
        if (result.canceled) return;
        if (result.error) return notify(result.error);
        const wasEnabled = Boolean(storage.directory);
        storage = result;
        if ($('chooseStorage')) {
          $('settingsContent').innerHTML = dataSettings();
          wireSettings('data');
        }
        notify(
          disable
            ? '已停用自动收纳，已有文件保留在原处'
            : wasEnabled
              ? '已更换目录，已有文件保留在原处'
              : '已启用自动收纳，可右键已有文件进行复制'
        );
      };
      on('chooseStorage', 'click', () => changeStorage(false));
      on('disableStorage', 'click', () => changeStorage(true));
      on('openStorage', 'click', openStorage);
      on('exportConfig', 'click', async () => {
        const result = await window.moyu.exportConfig(config);
        if (result.ok) notify('桌面配置已导出');
      });
      on('importConfig', 'click', async () => {
        const result = await window.moyu.importConfig();
        if (result.ok) {
          player.reset();
          config = result.config;
          await window.moyu.configureWindow(config.desktop.window);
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

  // The window and the desktop's contents have independent locks.
  function syncWindowControls() {
    const options = config.desktop.window;
    windowEdges.classList.toggle('hidden', options.locked);
    if (!$('customSize')) return;
    $('windowLocked').checked = options.locked;
    $('customSize').classList.toggle('hidden', options.locked);
    delete $('customSize').dataset.edited;
    for (const choice of modalLayer.querySelectorAll('input[name="windowWidth"]')) {
      choice.checked = choice.value === options.width;
    }
    showWindowSize();
  }
  function showWindowSize() {
    const dimensions = innerWidth + ' × ' + innerHeight;
    windowEdges.dataset.dimensions = dimensions;
    if (!$('customSize')) return;
    $('sizeReadout').textContent = dimensions;
    if (!$('customSize').dataset.edited) {
      $('desktopWidth').value = innerWidth;
      $('desktopHeight').value = innerHeight;
    }
  }
  async function applyWindowSize() {
    if (!$('customSize')?.dataset.edited || config.desktop.window.locked) return true;
    const w = $('desktopWidth'),
      h = $('desktopHeight');
    if (!w.checkValidity() || !h.checkValidity()) {
      notify('请输入整数，宽度至少 320，高度至少 420');
      (!w.checkValidity() ? w : h).select();
      return false;
    }
    const size = { width: w.valueAsNumber, height: h.valueAsNumber };
    await configureWindow({ width: 'custom', size });
    return true;
  }
  async function configureWindow(changes) {
    cancelWindowGesture?.();
    const next = { ...config.desktop.window, ...changes };
    config.desktop.window = next;
    const actual = await window.moyu.configureWindow(next);
    if (config.desktop.window !== next) return;
    config.desktop.window = actual;
    syncWindowControls();
    debounceSave();
  }
  window.moyu.onWindowChanged((options) => {
    if (!config) return;
    config.desktop.window = options;
    syncWindowControls();
    debounceSave();
  });
  function resetWindow() {
    configureWindow({ position: null });
    notify('桌面已归位');
  }

  // Drag the border immediately. Only the bare wallpaper needs a long press.
  // Use pointer capture so dragging faster than the window can follow is safe.
  appRoot.addEventListener('pointerdown', beginWindowGesture);
  windowEdges.addEventListener('pointerdown', beginWindowGesture);
  function beginWindowGesture(event) {
    const edge = event.target.dataset.edge;
    if (
      busy ||
      !config ||
      config.desktop.window.locked ||
      cancelWindowGesture ||
      event.button !== 0 ||
      !event.isPrimary ||
      !menu.classList.contains('hidden') ||
      (!edge && ![appRoot, desktop, desktopItems].includes(event.target))
    )
      return;
    const target = edge ? event.target : appRoot;
    const { pointerId, clientX, clientY } = event;
    const controller = new AbortController();
    const options = { signal: controller.signal };
    let moving = false,
      frame = 0,
      timer;
    function start() {
      moving = true;
      if (edge) {
        showWindowSize();
        windowEdges.classList.add('sizing');
      } else appRoot.classList.add('moving-window');
      window.moyu.dragWindow('start', edge);
    }
    function finish(commit) {
      clearTimeout(timer);
      cancelAnimationFrame(frame);
      controller.abort();
      cancelWindowGesture = null;
      appRoot.classList.remove('moving-window');
      windowEdges.classList.remove('sizing');
      if (target.hasPointerCapture(pointerId)) target.releasePointerCapture(pointerId);
      if (moving) window.moyu.dragWindow(commit ? 'end' : 'cancel');
    }
    cancelWindowGesture = () => finish(false);
    target.setPointerCapture(pointerId);
    if (edge) {
      event.preventDefault();
      start();
    } else timer = setTimeout(start, 400);
    target.addEventListener(
      'pointermove',
      (e) => {
        if (e.pointerId !== pointerId) return;
        if (!(e.buttons & 1)) return finish(false);
        if (!moving) {
          if (Math.hypot(e.clientX - clientX, e.clientY - clientY) > 6) finish(false);
          return;
        }
        if (!frame)
          frame = requestAnimationFrame(() => {
            frame = 0;
            window.moyu.dragWindow('move');
          });
      },
      options
    );
    for (const name of ['pointerup', 'pointercancel', 'lostpointercapture']) {
      target.addEventListener(
        name,
        (e) => {
          if (e.pointerId === pointerId) finish(name === 'pointerup');
        },
        options
      );
    }
    window.addEventListener('blur', cancelWindowGesture, options);
    if (!edge) window.addEventListener('resize', cancelWindowGesture, options);
    target.addEventListener('contextmenu', cancelWindowGesture, options);
  }
  function renderAll() {
    syncWindowControls();
    explorer.close();
    searchQuery = '';
    pageIndex = 0;
    upgradeAppearance();
    wallpaper.restore(config.background);
    renderWidgets();
  }
  function clearSearch() {
    setQuery('');
  }
  document.addEventListener('contextmenu', (e) => {
    if (appRoot.inert || (!appRoot.contains(e.target) && !windowEdges.contains(e.target))) return;
    if (e.defaultPrevented || e.target.closest('.widget,.desktop-item,.explorer,.context-menu,.desktop-edge'))
      return;
    e.preventDefault();
    showDesktopMenu(e.clientX, e.clientY);
  });
  // The wallpaper outside the inset grid also accepts clicks and drops.
  const isDesktopTarget = (target) =>
    !appRoot.inert && (target === appRoot || desktop.contains(target) || windowEdges.contains(target));
  appRoot.addEventListener('click', (event) => {
    if (!isDesktopTarget(event.target) || event.target.closest('.desktop-item,.desktop-edge')) return;
    selectedId = null;
    desktopItems.querySelector('.selected')?.classList.remove('selected');
  });
  document.addEventListener('dragover', (e) => {
    if (isDesktopTarget(e.target)) e.preventDefault();
  });
  document.addEventListener('drop', async (e) => {
    if (!isDesktopTarget(e.target)) return;
    e.preventDefault();
    const rect = desktopItems.getBoundingClientRect();
    const id = e.dataTransfer.getData('text/moyu-item');
    const item = itemById(id);
    const target = itemById(e.target.closest('.desktop-item')?.dataset.id);
    const folder = target?.type === 'folder' && target.id !== id ? target : null;
    const { w, h } = desktopLayout.iconDimensions(config.desktop);
    const x = clamp(Math.round(e.clientX - rect.left - w / 2), 0, desktop.clientWidth - w);
    const y = clamp(Math.round(e.clientY - rect.top - h / 2), 0, desktop.clientHeight - h);
    const position = { x, y, placedAt: Date.now() };
    if (item && !config.desktop.locked) {
      if (folder && item.type !== 'folder') {
        item.parentId = folder.target;
        notify('已移动到文件夹“' + folder.name + '”');
      } else {
        Object.assign(item, position);
      }
      itemsChanged();
      return;
    }
    const paths = Array.from(e.dataTransfer.files, (f) => window.moyu.filePath(f)).filter(Boolean);
    await addPaths(paths, folder?.target || null, position);
  });
  $('emptyAdd').onclick = () => (searchQuery.trim() ? clearSearch() : openAddItem());
  document.addEventListener('click', (e) => {
    if (!e.target.closest('.context-menu')) hideMenu();
  });
  document.addEventListener('keydown', (e) => {
    if (busy) return;
    if (
      e.key === 'F2' &&
      !e.isComposing &&
      !e.altKey &&
      !e.ctrlKey &&
      !e.metaKey &&
      modalLayer.classList.contains('hidden') &&
      quickSearch.classList.contains('hidden') &&
      menu.classList.contains('hidden')
    ) {
      const focus = e.target === document ? document.activeElement : e.target;
      const target = focus.closest('.desktop-item,.folder-entry,[data-pin],[data-recent]');
      const selected =
        focus === document.body || focus === desktop
          ? document.querySelector(explorer.visible() ? '.folder-entry.selected' : '.desktop-item.selected')
          : null;
      const row = target || selected;
      if (!row) return;
      const item = itemById(row.dataset.id || row.dataset.pin || row.dataset.recent);
      if (!item) return;
      e.preventDefault();
      return renameItem(item);
    }
    if (e.key === 'Escape') {
      if (e.isComposing) return;
      if (!quickSearch.classList.contains('hidden')) return closeProfileSearch(true);
      if (cancelWindowGesture) return cancelWindowGesture();
      if (cancelWidgetGesture) return cancelWidgetGesture();
      if (!menu.classList.contains('hidden')) hideMenu();
      else if (!modalLayer.classList.contains('hidden')) closeModal();
      else if (explorer.visible()) explorer.close();
      else if (player.maximized()) player.toggleMaximize();
      else {
        clearSearch();
        $('searchInput')?.blur();
      }
    }
    if (
      config &&
      e.ctrlKey &&
      e.shiftKey &&
      e.key === 'Home' &&
      !e.target.closest?.('textarea,input,[contenteditable]')
    ) {
      e.preventDefault();
      hideMenu();
      return resetWindow();
    }
    if ((e.ctrlKey || e.metaKey) && modalLayer.classList.contains('hidden') && config) {
      if (e.key.toLowerCase() === 'k') {
        e.preventDefault();
        focusSearch();
      } else if (e.key === ',') {
        e.preventDefault();
        hideMenu();
        openSettings();
      }
    }
  });
  window.moyu.onNotice(notify);
  window.moyu.onRequestSave(async () => {
    if (config && (await saveNow())) notify('已保存布局。可右键桌面选择“退出软件”');
  });
  window.moyu.onInternalOpen(openInternal);
  function openInternal(id) {
    const widget = config.widgets.find((w) => w.type === id);
    if (!widget) return notify('没有找到此组件');
    if (widget.visible === false || widget.collapsed) {
      widget.visible = true;
      widget.collapsed = false;
      renderWidgets();
      debounceSave();
    }
    const el = widgets.querySelector('[data-type="' + id + '"]');
    el.querySelector('textarea, input')?.focus();
    el.animate([{ borderColor: '#bbb7ff' }, { borderColor: 'rgba(255,255,255,.15)' }], 700);
  }
  let frame;
  window.addEventListener('resize', () => {
    showWindowSize();
    cancelWidgetGesture?.();
    closeProfileSearch();
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(() => {
      hideMenu();
      layoutDesktop();
    });
  });
  (async () => {
    appRoot.inert = true;
    [config, storage] = await Promise.all([window.moyu.loadConfig(), window.moyu.storageInfo()]);
    if (storage.error) notify(storage.error);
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

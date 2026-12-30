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

  const uid = (prefix = 'item') => `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  const clone = (value) => JSON.parse(JSON.stringify(value));
  const escapeHtml = (value) => String(value ?? '').replace(/[&<>'"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' }[c]));
  const escAttr = escapeHtml;
  const notify = (message) => { clearTimeout(toastTimer); toast.textContent = message; toast.classList.add('show'); toastTimer = setTimeout(() => toast.classList.remove('show'), 2600); };
  const debounceSave = () => { clearTimeout(saveTimer); saveTimer = setTimeout(async () => { const result = await window.moyu.saveConfig(config); if (!result.ok) notify(`保存失败：${result.error}`); }, 260); };
  const iconFor = (item) => {
    if (item.icon) return `<img src="${escAttr(item.icon)}" alt="" />`;
    if (item.type === 'folder') return '▣';
    if (item.type === 'url') return '↗';
    if (item.type === 'internal') return item.internal === 'calendar' ? '▦' : item.internal === 'note' ? '✎' : item.internal === 'todo' ? '✓' : '✦';
    const ext = String(item.target || '').split('.').pop().toLowerCase();
    if (['exe', 'msi'].includes(ext)) return '▰';
    if (['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp'].includes(ext)) return '▧';
    if (['doc', 'docx', 'txt', 'md', 'pdf'].includes(ext)) return '▤';
    if (['zip', 'rar', '7z'].includes(ext)) return '▱';
    return '◻';
  };
  const fileType = (target) => {
    const ext = String(target || '').split('.').pop().toLowerCase();
    return ['exe', 'msi'].includes(ext) ? 'exe' : ['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp'].includes(ext) ? 'image' : 'file';
  };
  const itemName = (target) => String(target || '').split(/[\\/]/).pop() || '未命名项目';
  const allFolders = () => config.folders || [];
  const getFolder = (id) => allFolders().find((folder) => folder.id === id);
  const itemById = (id) => (config.items || []).find((item) => item.id === id);
  const itemInFolder = (item, folderId) => (item.parentId || null) === (folderId || null);
  function ensureWidgets() {
    const defaults = [
      { id: 'clock', type: 'clock', x: 28, y: 26, w: 260, h: 116, visible: true, opacity: .86 },
      { id: 'todo', type: 'todo', x: 28, y: 158, w: 260, h: 235, visible: true, opacity: .86 },
      { id: 'note', type: 'note', x: 304, y: 26, w: 260, h: 205, visible: true, opacity: .86 },
      { id: 'calendar', type: 'calendar', x: 580, y: 26, w: 245, h: 175, visible: true, opacity: .86 },
      { id: 'recent', type: 'recent', x: 580, y: 215, w: 245, h: 210, visible: true, opacity: .86 },
      { id: 'system', type: 'system', x: 850, y: 26, w: 245, h: 175, visible: false, opacity: .86 }
    ];
    config.widgets = config.widgets || [];
    defaults.forEach((widget) => { if (!config.widgets.some((entry) => entry.type === widget.type)) config.widgets.push(widget); });
  }

  function applyBackground() {
    const bg = config.background || {};
    const app = $('app');
    app.style.setProperty('--bg-blur', `${Number(bg.blur || 0)}px`);
    app.style.setProperty('--bg-overlay', Number(bg.overlay ?? .12));
    if (bg.type === 'color') app.style.background = bg.color || '#111827';
    else if (bg.type === 'image' && bg.image) app.style.background = `url("file://${String(bg.image).replace(/\\/g, '/').replace(/"/g, '%22')}") center / ${bg.fit || 'cover'} no-repeat`;
    else app.style.background = `linear-gradient(135deg, ${bg.color || '#111827'}, ${bg.color2 || '#312e81'})`;
  }

  function renderDesktop() {
    const q = searchQuery.trim().toLowerCase();
    let items = (config.items || []).filter((item) => itemInFolder(item, currentFolderId));
    if (q) items = (config.items || []).filter((item) => `${item.name} ${item.note || ''} ${item.target || ''}`.toLowerCase().includes(q));
    desktopItems.innerHTML = '';
    const columns = Math.max(1, Math.floor((desktopItems.clientWidth || window.innerWidth) / (config.desktop.iconSize + 31)));
    items.forEach((item, index) => {
      if (item.x == null || item.y == null) { item.x = 20 + (index % columns) * (config.desktop.iconSize + 31); item.y = 12 + Math.floor(index / columns) * 116; }
      const el = document.createElement('div');
      el.className = `desktop-item${selectedId === item.id ? ' selected' : ''}`;
      el.dataset.id = item.id;
      el.draggable = !config.desktop.locked;
      el.style.left = `${item.x}px`; el.style.top = `${item.y}px`;
      el.style.width = `${Math.max(76, Number(config.desktop.iconSize || 74) + 18)}px`;
      el.innerHTML = `<div class="item-icon">${iconFor(item)}</div><div class="item-name" ${config.desktop.showLabels ? '' : 'style="visibility:hidden"'}>${escapeHtml(item.name)}</div>${item.missing ? '<span class="item-badge">!</span>' : ''}`;
      el.addEventListener('click', () => { selectedId = item.id; renderDesktop(); });
      el.addEventListener('dblclick', () => openItem(item));
      el.addEventListener('contextmenu', (event) => { event.preventDefault(); showItemMenu(event.clientX, event.clientY, item); });
      el.addEventListener('dragstart', (event) => { event.dataTransfer.setData('text/moyu-item', item.id); el.classList.add('dragging'); });
      el.addEventListener('dragend', () => el.classList.remove('dragging'));
      desktopItems.appendChild(el);
    });
    const has = items.length > 0;
    $('emptyState').classList.toggle('hidden', has || Boolean(q));
    renderPageIndicator();
    debounceSave();
  }
  function renderPageIndicator() { const pages = Math.max(1, Number(config.desktop.pages || 1)); $('pageIndicator').innerHTML = pages > 1 ? Array.from({ length: pages }, (_, i) => `<span class="page-dot ${i === Number(config.desktop.page || 0) ? 'active' : ''}"></span>`).join('') : ''; }

  async function openItem(item) {
    if (item.type === 'folder') return openFolder(getFolder(item.target) || item);
    if (item.type === 'internal') { openInternal(item.internal); return; }
    const result = await window.moyu.openItem(item);
    if (!result.ok) { item.missing = Boolean(result.missing); debounceSave(); renderDesktop(); notify(result.error || '打开失败'); return; }
    item.missing = false;
    config.recent = [{ id: item.id, at: Date.now() }, ...(config.recent || []).filter((entry) => entry.id !== item.id)].slice(0, 12);
    debounceSave();
  }

  function showMenu(x, y, actions) {
    menu.innerHTML = actions.map((action, index) => action === 'divider' ? '<div style="height:1px;background:#ffffff14;margin:4px 5px"></div>' : `<button data-action="${index}" class="${action.danger ? 'danger' : ''}">${action.label}</button>`).join('');
    menu.style.left = `${Math.min(x, window.innerWidth - 210)}px`; menu.style.top = `${Math.min(y, window.innerHeight - 270)}px`; menu.classList.remove('hidden');
    menu.querySelectorAll('button').forEach((button) => button.addEventListener('click', () => { const action = actions[Number(button.dataset.action)]; hideMenu(); action.run(); }));
  }
  const hideMenu = () => menu.classList.add('hidden');
  function showItemMenu(x, y, item) {
    showMenu(x, y, [
      { label: '打开', run: () => openItem(item) },
      { label: (config.dock.pinned || []).includes(item.id) ? '取消固定到菜单栏' : '固定到菜单栏', run: () => { config.dock.pinned = config.dock.pinned || []; if (config.dock.pinned.includes(item.id)) config.dock.pinned = config.dock.pinned.filter((id) => id !== item.id); else config.dock.pinned.push(item.id); renderDock(); notify(config.dock.pinned.includes(item.id) ? '已固定到菜单栏' : '已取消固定'); } },
      { label: '编辑项目', run: () => openEditItem(item) },
      { label: '移动到文件夹', run: () => moveItem(item) },
      { label: '创建副本', run: () => { const copy = clone(item); copy.id = uid(); copy.name = `${item.name} 副本`; copy.x = (item.x || 20) + 24; copy.y = (item.y || 20) + 24; config.items.push(copy); renderDesktop(); notify('已创建副本'); } },
      { label: '打开文件位置', run: async () => { if (item.type === 'url' || item.type === 'internal') return notify('该项目没有本地文件位置'); const result = await window.moyu.revealItem(item.target); if (!result.ok) notify(result.error); } },
      'divider',
      { label: '删除项目', danger: true, run: () => removeItem(item) }
    ]);
  }
  function showDesktopMenu(x, y) {
    showMenu(x, y, [
      { label: '添加项目', run: openAddItem },
      { label: '新建文件夹', run: openNewFolder },
      { label: '打开设置', run: openSettings },
      { label: config.desktop.mode === 'desktop' ? '切换工作台模式' : '切换桌面模式', run: () => { config.desktop.mode = config.desktop.mode === 'desktop' ? 'workbench' : 'desktop'; renderDesktop(); notify(`已切换到${config.desktop.mode === 'desktop' ? '桌面' : '工作台'}模式`); } },
      { label: config.desktop.locked ? '解锁布局' : '锁定布局', run: () => { config.desktop.locked = !config.desktop.locked; renderDesktop(); notify(config.desktop.locked ? '布局已锁定' : '布局已解锁'); } },
      { label: '重载桌面', run: () => window.moyu.reload() },
      { label: '退出软件', danger: true, run: () => window.moyu.quit() }
    ]);
  }
  function removeItem(item) {
    const actuallyRemove = () => { config.items = config.items.filter((entry) => entry.id !== item.id); config.dock.pinned = (config.dock.pinned || []).filter((id) => id !== item.id); renderDesktop(); renderDock(); notify('项目已删除'); };
    if (!config.settings.confirmDelete || confirm(`确定删除“${item.name}”吗？\n只会移除桌面快捷方式，不会删除原文件。`)) actuallyRemove();
  }
  function moveItem(item) {
    const folders = allFolders();
    if (!folders.length) return notify('请先新建文件夹');
    openModal('移动到文件夹', `<div class="form-row"><label>选择目标文件夹</label><select id="moveFolder">${folders.map((folder) => `<option value="${escAttr(folder.id)}">${escapeHtml(folder.name)}</option>`).join('')}</select></div>`, [{ label: '取消', className: 'secondary-button' }, { label: '移动', className: 'primary-button', run: () => { item.parentId = $('moveFolder').value; closeModal(); renderDesktop(); notify('项目已移动'); } }]);
  }

  function openFolder(folder) {
    const entries = config.items.filter((item) => item.parentId === folder.id);
    const content = `<div class="form-help" style="margin-bottom:12px">${entries.length ? `文件夹中有 ${entries.length} 个项目` : '这个文件夹还是空的，可以从桌面拖入项目。'}</div><div style="display:grid;grid-template-columns:repeat(4,1fr);gap:8px">${entries.map((item) => `<button class="secondary-button folder-entry" data-id="${escAttr(item.id)}" style="display:flex;flex-direction:column;align-items:center;gap:5px;padding:11px 4px"><span style="font-size:24px">${iconFor(item)}</span><span style="max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:11px">${escapeHtml(item.name)}</span></button>`).join('')}</div>`;
    openModal(`文件夹 · ${folder.name}`, content, [{ label: '关闭', className: 'secondary-button' }, { label: '编辑文件夹', className: 'primary-button', run: () => openEditFolder(folder) }]);
    document.querySelectorAll('.folder-entry').forEach((button) => button.addEventListener('dblclick', () => { closeModal(); openItem(itemById(button.dataset.id)); }));
  }

  function openModal(title, body, actions = [], options = {}) {
    modalLayer.innerHTML = `<div class="modal ${options.small ? 'small' : ''}"><div class="modal-head"><h2>${escapeHtml(title)}</h2><button class="modal-close" id="modalClose">×</button></div>${options.tabs || ''}<div class="modal-body">${body}</div><div class="modal-foot">${actions.map((action, index) => `<button class="${action.className || 'secondary-button'}" data-modal-action="${index}">${action.label}</button>`).join('')}</div></div>`;
    modalLayer.classList.remove('hidden');
    $('modalClose').addEventListener('click', closeModal);
    modalLayer.querySelector('.modal').addEventListener('click', (event) => event.stopPropagation());
    modalLayer.querySelectorAll('[data-modal-action]').forEach((button) => button.addEventListener('click', () => { const action = actions[Number(button.dataset.modalAction)]; if (action.run) action.run(); else closeModal(); }));
    modalLayer.onclick = closeModal;
  }
  const closeModal = () => { modalLayer.classList.add('hidden'); modalLayer.innerHTML = ''; };

  function openAddItem() {
    let selectedPath = '';
    const body = `<div class="form-row"><label>项目类型</label><select id="newType"><option value="file">文件或 EXE</option><option value="folder">文件夹</option><option value="url">网页网址</option><option value="internal">软件功能</option></select></div><div class="form-row" id="targetRow"><label>路径或网址</label><div style="display:flex;gap:7px"><input id="newTarget" placeholder="选择文件，或输入 https://…"/><button class="secondary-button" id="chooseTarget">选择</button></div></div><div class="form-row"><label>显示名称</label><input id="newName" placeholder="留空则自动使用文件名" /></div><div class="form-row"><label>备注</label><textarea id="newNote" placeholder="可选，例如启动参数或用途"></textarea></div>`;
    openModal('添加项目', body, [{ label: '取消', className: 'secondary-button' }, { label: '添加到桌面', className: 'primary-button', run: () => { const type = $('newType').value; const target = $('newTarget').value.trim(); if (!target) return notify('请先选择路径或填写网址'); if (type === 'url') { try { const url = new URL(target); if (!['http:', 'https:'].includes(url.protocol)) throw new Error(); } catch { return notify('只允许使用 http 或 https 网址'); } } const folder = type === 'folder' ? { id: uid('folder'), name: $('newName').value.trim() || itemName(target), color: '#818cf8', icon: '▣' } : null; if (folder) config.folders.push(folder); const item = { id: uid(), name: $('newName').value.trim() || (type === 'url' ? target.replace(/^https?:\/\//, '').split('/')[0] : itemName(target)), type: type === 'file' ? fileType(target) : type, target: folder ? folder.id : target, note: $('newNote').value.trim(), parentId: currentFolderId, x: 20, y: 20 }; config.items.push(item); closeModal(); renderDesktop(); notify('项目已添加'); } }]);
    $('newType').addEventListener('change', async () => { const type = $('newType').value; $('targetRow').querySelector('label').textContent = type === 'url' ? '网页网址' : type === 'folder' ? '文件夹路径' : type === 'internal' ? '功能标识' : '路径或网址'; $('newTarget').placeholder = type === 'internal' ? 'note、calendar、todo 或 file-manager' : type === 'url' ? 'https://…' : '选择路径'; });
    $('chooseTarget').addEventListener('click', async () => { const type = $('newType').value; if (type === 'folder') selectedPath = await window.moyu.chooseFolder(); else if (type === 'file') { const paths = await window.moyu.chooseFiles({ multiple: true }); if (paths.length > 1) { const first = paths[0]; paths.forEach((target, index) => config.items.push({ id: uid(), name: itemName(target), type: fileType(target), target, parentId: currentFolderId, x: 20 + index * 105, y: 20 })); closeModal(); renderDesktop(); notify(`已批量添加 ${paths.length} 个项目`); return; } selectedPath = paths[0]; } if (selectedPath) { $('newTarget').value = selectedPath; if (!$('newName').value) $('newName').value = itemName(selectedPath); } });
  }
  function openNewFolder() {
    openModal('新建文件夹', `<div class="form-row"><label>文件夹名称</label><input id="folderName" placeholder="例如：开发工具" autofocus /></div><div class="form-row"><label>颜色</label><input id="folderColor" type="color" value="#818cf8" /></div>`, [{ label: '取消', className: 'secondary-button' }, { label: '创建文件夹', className: 'primary-button', run: () => { const name = $('folderName').value.trim(); if (!name) return notify('请输入文件夹名称'); const folder = { id: uid('folder'), name, color: $('folderColor').value, icon: '▣' }; config.folders.push(folder); config.items.push({ id: uid(), name, type: 'folder', target: folder.id, folderId: folder.id, x: 20, y: 20 }); closeModal(); renderDesktop(); notify('文件夹已创建'); } }]);
  }
  function openEditFolder(folder) {
    openModal('编辑文件夹', `<div class="form-row"><label>文件夹名称</label><input id="folderName" value="${escAttr(folder.name)}" /></div><div class="form-row"><label>颜色</label><input id="folderColor" type="color" value="${escAttr(folder.color || '#818cf8')}" /></div>`, [{ label: '取消', className: 'secondary-button' }, { label: '保存', className: 'primary-button', run: () => { folder.name = $('folderName').value.trim() || folder.name; folder.color = $('folderColor').value; const shortcut = config.items.find((item) => item.type === 'folder' && item.target === folder.id); if (shortcut) shortcut.name = folder.name; closeModal(); renderDesktop(); notify('文件夹已更新'); } }]);
  }
  function openEditItem(item) {
    openModal('编辑项目', `<div class="form-row"><label>显示名称</label><input id="editName" value="${escAttr(item.name)}" /></div><div class="form-row"><label>备注</label><textarea id="editNote">${escapeHtml(item.note || '')}</textarea></div><div class="form-row"><label>目标路径或网址</label><input id="editTarget" value="${escAttr(item.target || '')}" ${item.type === 'folder' || item.type === 'internal' ? 'disabled' : ''} /></div>`, [{ label: '取消', className: 'secondary-button' }, { label: '保存修改', className: 'primary-button', run: () => { item.name = $('editName').value.trim() || item.name; item.note = $('editNote').value; if (!$('editTarget').disabled) item.target = $('editTarget').value.trim(); closeModal(); renderDesktop(); notify('项目已更新'); } }]);
  }

  function renderWidgets() {
    widgets.innerHTML = '';
    (config.widgets || []).filter((widget) => widget.visible !== false).forEach((widget) => {
      const el = document.createElement('section'); el.className = 'widget'; el.dataset.id = widget.id; el.style.left = `${widget.x}px`; el.style.top = `${widget.y}px`; el.style.width = `${widget.w}px`; el.style.height = `${widget.h}px`; el.style.setProperty('--widget-opacity', widget.opacity ?? .86);
      const title = widget.type === 'clock' ? '时间与日期' : widget.type === 'todo' ? '待办事项' : widget.type === 'note' ? '快速笔记' : widget.type === 'calendar' ? '日历' : widget.type === 'recent' ? '最近打开' : widget.type === 'system' ? '系统信息' : widget.type;
      el.innerHTML = `<div class="widget-header"><span>${title}</span><span class="widget-actions"><button class="widget-hide" title="隐藏">−</button></span></div><div class="widget-body"></div>`;
      const body = el.querySelector('.widget-body');
      if (widget.type === 'clock') body.innerHTML = '<div class="clock-time"></div><div class="clock-date"></div>';
      if (widget.type === 'todo') body.innerHTML = '<input class="todo-input" placeholder="输入待办，回车添加" /><div class="todo-list"></div>';
      if (widget.type === 'note') body.innerHTML = '<textarea class="note-area" placeholder="记下此刻的想法…"></textarea>';
      if (widget.type === 'calendar') body.innerHTML = renderCalendar();
      if (widget.type === 'recent') body.innerHTML = renderRecent();
      if (widget.type === 'system') body.innerHTML = '<div class="form-help" id="systemWidget">正在读取系统信息…</div>';
      el.querySelector('.widget-hide').addEventListener('click', () => { widget.visible = false; renderWidgets(); debounceSave(); });
      if (widget.type === 'todo') { const input = body.querySelector('.todo-input'); input.addEventListener('keydown', (event) => { if (event.key === 'Enter' && input.value.trim()) { config.todos.push({ id: uid('todo'), text: input.value.trim(), done: false }); input.value = ''; renderWidgets(); debounceSave(); } }); renderTodoList(body.querySelector('.todo-list')); }
      if (widget.type === 'note') { const area = body.querySelector('.note-area'); area.value = config.note || ''; area.addEventListener('input', () => { config.note = area.value; debounceSave(); }); }
      if (widget.type === 'system') window.moyu.systemInfo().then((info) => { const target = body.querySelector('#systemWidget'); if (target) target.innerHTML = `版本 ${escapeHtml(info.version)}<br>平台 ${escapeHtml(info.platform)} / ${escapeHtml(info.arch)}<br>数据保存在 userData 目录`; });
      if (widget.type === 'recent') body.querySelectorAll('[data-recent]').forEach((button) => button.addEventListener('dblclick', () => openItem(itemById(button.dataset.recent))));
      widgets.appendChild(el); makeWidgetDraggable(el, widget);
    });
    const clock = widgets.querySelector('.clock-time'); const date = widgets.querySelector('.clock-date');
    if (clock && date) { const update = () => { const now = new Date(); clock.textContent = now.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' }); date.textContent = now.toLocaleDateString('zh-CN', { year: 'numeric', month: 'long', day: 'numeric', weekday: 'long' }); }; update(); clearInterval(renderWidgets.clockTimer); renderWidgets.clockTimer = setInterval(update, 1000); }
  }
  function renderCalendar() { const now = new Date(); const year = now.getFullYear(); const month = now.getMonth(); const first = new Date(year, month, 1).getDay(); const days = new Date(year, month + 1, 0).getDate(); const today = now.getDate(); const cells = Array.from({ length: first }, () => '<span></span>'); for (let day = 1; day <= days; day += 1) cells.push(`<b class="${day === today ? 'active' : ''}">${day}</b>`); return `<div class="form-help" style="margin-bottom:8px">${year} 年 ${month + 1} 月</div><div class="calendar-grid"><span>日</span><span>一</span><span>二</span><span>三</span><span>四</span><span>五</span><span>六</span>${cells.join('')}</div>`; }
  function renderRecent() { const entries = (config.recent || []).map((entry) => itemById(entry.id)).filter(Boolean); return entries.length ? entries.map((item) => `<button class="recent-row" data-recent="${escAttr(item.id)}"><span>${iconFor(item)}</span><span>${escapeHtml(item.name)}</span></button>`).join('') : '<div class="form-help">还没有最近打开的项目</div>'; }
  function renderTodoList(container) { container.innerHTML = (config.todos || []).map((todo) => `<label class="todo-row ${todo.done ? 'done' : ''}"><input type="checkbox" data-todo="${escAttr(todo.id)}" ${todo.done ? 'checked' : ''}/><span>${escapeHtml(todo.text)}</span></label>`).join(''); container.querySelectorAll('input').forEach((input) => input.addEventListener('change', () => { const todo = config.todos.find((entry) => entry.id === input.dataset.todo); if (todo) todo.done = input.checked; renderWidgets(); debounceSave(); })); }
  function makeWidgetDraggable(el, widget) { const header = el.querySelector('.widget-header'); let start; header.addEventListener('pointerdown', (event) => { if (event.target.closest('button')) return; start = { x: event.clientX, y: event.clientY, ox: widget.x, oy: widget.y }; header.setPointerCapture(event.pointerId); }); header.addEventListener('pointermove', (event) => { if (!start) return; widget.x = Math.max(0, start.ox + event.clientX - start.x); widget.y = Math.max(58, start.oy + event.clientY - start.y); el.style.left = `${widget.x}px`; el.style.top = `${widget.y}px`; }); header.addEventListener('pointerup', () => { start = null; debounceSave(); }); }

  function renderDock() {
    dock.className = `dock ${config.dock.position === 'left' ? 'left' : config.dock.position === 'right' ? 'right' : ''} ${config.dock.visible ? '' : 'hidden-dock'}`;
    dock.style.height = `${config.dock.height || 68}px`; dock.style.opacity = config.dock.opacity ?? .86; dock.style.borderRadius = `${config.dock.radius || 20}px`; dock.style.background = `${config.dock.color || '#111827'}${Math.round((config.dock.opacity ?? .86) * 255).toString(16).padStart(2, '0')}`;
    const pinned = (config.dock.pinned || []).map(itemById).filter(Boolean);
    dock.innerHTML = `${pinned.map((item) => `<button class="dock-item" data-id="${escAttr(item.id)}" title="${escAttr(item.name)}">${iconFor(item)}</button>`).join('')}<span class="dock-divider"></span><button class="dock-item" data-action="add" title="添加项目">＋</button><button class="dock-item" data-action="settings" title="设置">⚙</button><button class="dock-item" data-action="trash" title="回收站">⌑</button>`;
    dock.querySelectorAll('.dock-item').forEach((button) => {
      button.draggable = Boolean(button.dataset.id);
      button.addEventListener('click', () => button.dataset.id ? openItem(itemById(button.dataset.id)) : button.dataset.action === 'add' ? openAddItem() : button.dataset.action === 'settings' ? openSettings() : notify('回收站功能将在后续版本接入 Windows 回收站'));
      button.addEventListener('dragstart', (event) => { event.dataTransfer.setData('text/moyu-dock', button.dataset.id); });
      button.addEventListener('dragover', (event) => event.preventDefault());
      button.addEventListener('drop', (event) => { event.preventDefault(); const from = event.dataTransfer.getData('text/moyu-dock'); if (!from || !button.dataset.id || from === button.dataset.id) return; const pinned = config.dock.pinned || []; const fromIndex = pinned.indexOf(from); const toIndex = pinned.indexOf(button.dataset.id); if (fromIndex < 0 || toIndex < 0) return; pinned.splice(fromIndex, 1); pinned.splice(toIndex, 0, from); renderDock(); debounceSave(); });
    });
    dock.oncontextmenu = (event) => { event.preventDefault(); showDockMenu(event.clientX, event.clientY); };
  }
  function showDockMenu(x, y) { showMenu(x, y, [{ label: '添加项目', run: openAddItem }, { label: '新建文件夹', run: openNewFolder }, { label: '打开设置', run: openSettings }, { label: config.desktop.mode === 'desktop' ? '切换工作台模式' : '切换桌面模式', run: () => { config.desktop.mode = config.desktop.mode === 'desktop' ? 'workbench' : 'desktop'; debounceSave(); } }, { label: config.desktop.locked ? '解锁布局' : '锁定布局', run: () => { config.desktop.locked = !config.desktop.locked; renderDesktop(); } }, { label: '重载桌面', run: () => window.moyu.reload() }, { label: '退出软件', danger: true, run: () => window.moyu.quit() }]); }

  function openSettings() {
    const body = `<div class="tabbar"><button class="active" data-tab="appearance">外观</button><button data-tab="dock">菜单栏</button><button data-tab="layout">布局</button><button data-tab="data">数据</button></div><div id="settingsContent"></div>`;
    openModal('桌面设置', body, [{ label: '关闭', className: 'secondary-button' }, { label: '保存设置', className: 'primary-button', run: () => { closeModal(); renderAll(); notify('设置已保存'); } }]);
    const tabs = modalLayer.querySelectorAll('[data-tab]'); const content = $('settingsContent');
    const showTab = (tab) => { tabs.forEach((button) => button.classList.toggle('active', button.dataset.tab === tab)); if (tab === 'appearance') content.innerHTML = appearanceSettings(); if (tab === 'dock') content.innerHTML = dockSettings(); if (tab === 'layout') content.innerHTML = layoutSettings(); if (tab === 'data') content.innerHTML = dataSettings(); wireSettings(tab); };
    tabs.forEach((button) => button.addEventListener('click', () => showTab(button.dataset.tab))); showTab('appearance');
  }
  function appearanceSettings() { const bg = config.background; return `<div class="settings-grid"><div class="form-row"><label>背景类型</label><select id="bgType"><option value="gradient" ${bg.type === 'gradient' ? 'selected' : ''}>渐变</option><option value="color" ${bg.type === 'color' ? 'selected' : ''}>纯色</option><option value="image" ${bg.type === 'image' ? 'selected' : ''}>本地图片</option></select></div><div class="form-row"><label>主题名称</label><input id="themeName" value="${escAttr(bg.themeName || '')}" /></div><div class="form-row"><label>主色</label><input id="bgColor" type="color" value="${escAttr(bg.color || '#111827')}" /></div><div class="form-row"><label>第二渐变色</label><input id="bgColor2" type="color" value="${escAttr(bg.color2 || '#312e81')}" /></div><div class="form-row"><label>背景模糊（0-30）</label><input id="bgBlur" type="range" min="0" max="30" value="${Number(bg.blur || 0)}" /></div><div class="form-row"><label>暗色遮罩</label><input id="bgOverlay" type="range" min="0" max="0.8" step="0.01" value="${Number(bg.overlay ?? .12)}" /></div><div class="form-row wide"><label>本地图片</label><div style="display:flex;gap:8px"><input id="bgImage" value="${escAttr(bg.image || '')}" placeholder="选择图片后自动填充" /><button class="secondary-button" id="chooseBg">选择图片</button></div></div><div class="form-row wide"><button class="secondary-button" id="resetBg">恢复默认背景</button></div></div>`; }
  function dockSettings() { const d = config.dock; return `<div class="settings-grid"><div class="form-row"><label>菜单栏位置</label><select id="dockPosition"><option value="bottom" ${d.position === 'bottom' ? 'selected' : ''}>底部</option><option value="left" ${d.position === 'left' ? 'selected' : ''}>左侧</option><option value="right" ${d.position === 'right' ? 'selected' : ''}>右侧</option></select></div><div class="form-row"><label>高度</label><input id="dockHeight" type="range" min="48" max="110" value="${d.height || 68}" /></div><div class="form-row"><label>透明度</label><input id="dockOpacity" type="range" min="0.35" max="1" step="0.01" value="${d.opacity ?? .86}" /></div><div class="form-row"><label>圆角</label><input id="dockRadius" type="range" min="0" max="35" value="${d.radius || 20}" /></div><div class="switch-row wide"><span>显示菜单栏</span><input id="dockVisible" type="checkbox" ${d.visible ? 'checked' : ''} /></div><div class="form-help wide">右键菜单栏可以添加项目、锁定布局、重载桌面和退出软件。</div></div>`; }
  function layoutSettings() { const d = config.desktop; return `<div class="settings-grid"><div class="form-row"><label>布局方式</label><select id="layoutType"><option value="grid" ${d.layout === 'grid' ? 'selected' : ''}>网格吸附</option><option value="free" ${d.layout === 'free' ? 'selected' : ''}>自由布局</option></select></div><div class="form-row"><label>图标大小</label><input id="iconSize" type="range" min="50" max="110" value="${d.iconSize || 74}" /></div><div class="switch-row wide"><span>显示图标名称</span><input id="showLabels" type="checkbox" ${d.showLabels ? 'checked' : ''} /></div><div class="switch-row wide"><span>锁定桌面布局</span><input id="locked" type="checkbox" ${d.locked ? 'checked' : ''} /></div></div>`; }
  function dataSettings() { return `<div class="form-help" style="margin-bottom:15px">配置保存在 Electron userData 目录，不会上传用户文件。导出文件只包含路径和桌面设置，不会复制原始文件。</div><div style="display:flex;gap:9px;flex-wrap:wrap"><button class="secondary-button" id="exportConfig">导出桌面配置</button><button class="secondary-button" id="importConfig">导入桌面配置</button><button class="secondary-button" id="backupConfig">立即保存备份</button></div><p id="systemInfo" class="form-help" style="margin-top:17px"></p>`; }
  function wireSettings(tab) {
    const on = (id, event, fn) => { const el = $(id); if (el) el.addEventListener(event, fn); };
    if (tab === 'appearance') { on('bgType', 'change', (e) => { config.background.type = e.target.value; applyBackground(); }); on('themeName', 'input', (e) => config.background.themeName = e.target.value); on('bgColor', 'input', (e) => { config.background.color = e.target.value; applyBackground(); }); on('bgColor2', 'input', (e) => { config.background.color2 = e.target.value; applyBackground(); }); on('bgBlur', 'input', (e) => { config.background.blur = e.target.value; applyBackground(); }); on('bgOverlay', 'input', (e) => { config.background.overlay = e.target.value; applyBackground(); }); on('chooseBg', 'click', async () => { const image = await window.moyu.chooseImage(); if (image) { config.background.image = image; config.background.type = 'image'; $('bgImage').value = image; applyBackground(); } }); on('resetBg', 'click', () => { config.background = { type: 'gradient', color: '#111827', color2: '#312e81', image: '', fit: 'cover', blur: 0, opacity: 1, overlay: .12, themeName: '夜幕紫' }; applyBackground(); openSettings(); }); }
    if (tab === 'dock') { on('dockPosition', 'change', (e) => { config.dock.position = e.target.value; renderDock(); }); on('dockHeight', 'input', (e) => { config.dock.height = e.target.value; renderDock(); }); on('dockOpacity', 'input', (e) => { config.dock.opacity = e.target.value; renderDock(); }); on('dockRadius', 'input', (e) => { config.dock.radius = e.target.value; renderDock(); }); on('dockVisible', 'change', (e) => { config.dock.visible = e.target.checked; renderDock(); }); }
    if (tab === 'layout') { on('layoutType', 'change', (e) => config.desktop.layout = e.target.value); on('iconSize', 'input', (e) => { config.desktop.iconSize = e.target.value; renderDesktop(); }); on('showLabels', 'change', (e) => { config.desktop.showLabels = e.target.checked; renderDesktop(); }); on('locked', 'change', (e) => { config.desktop.locked = e.target.checked; renderDesktop(); }); }
    if (tab === 'data') { on('exportConfig', 'click', async () => { const result = await window.moyu.exportConfig(config); if (result.ok) notify('桌面配置已导出'); }); on('importConfig', 'click', async () => { const result = await window.moyu.importConfig(); if (result.ok) { config = result.config; closeModal(); renderAll(); notify('桌面配置已导入'); } else if (result.error) notify(result.error); }); on('backupConfig', 'click', async () => { const result = await window.moyu.saveConfig(config); notify(result.ok ? '配置备份已更新' : result.error); }); window.moyu.systemInfo().then((info) => { if ($('systemInfo')) $('systemInfo').textContent = `版本 ${info.version} · ${info.platform}/${info.arch} · 数据目录 ${info.userData}`; }); }
    debounceSave();
  }

  function renderAll() { ensureWidgets(); applyBackground(); renderDesktop(); renderWidgets(); renderDock(); }
  desktop.addEventListener('contextmenu', (event) => { if (event.target === desktop || event.target === desktopItems) { event.preventDefault(); showDesktopMenu(event.clientX, event.clientY); } });
  desktop.addEventListener('dragover', (event) => event.preventDefault());
  desktop.addEventListener('drop', async (event) => {
    event.preventDefault();
    const itemId = event.dataTransfer.getData('text/moyu-item');
    if (itemId) {
      const item = itemById(itemId);
      if (item && !config.desktop.locked) {
        const targetElement = document.elementFromPoint(event.clientX, event.clientY)?.closest('.desktop-item');
        const targetItem = targetElement ? itemById(targetElement.dataset.id) : null;
        if (targetItem && targetItem.type === 'folder' && targetItem.id !== item.id) {
          item.parentId = targetItem.target;
          notify(`已移动到文件夹“${targetItem.name}”`);
        } else {
          const rect = desktopItems.getBoundingClientRect();
          const rawX = Math.max(0, event.clientX - rect.left - 35);
          const rawY = Math.max(0, event.clientY - rect.top - 35);
          const step = Number(config.desktop.iconSize || 74) + 31;
          item.x = config.desktop.layout === 'grid' ? Math.round(rawX / step) * step + 20 : rawX;
          item.y = config.desktop.layout === 'grid' ? Math.round(rawY / 116) * 116 + 12 : rawY;
        }
        renderDesktop();
      }
      return;
    }
    const paths = [...event.dataTransfer.files].map((file) => file.path).filter(Boolean);
    if (paths.length) {
      for (const [index, target] of paths.entries()) {
        const kind = await window.moyu.pathKind(target);
        const type = kind.kind === 'folder' ? 'folder' : fileType(target);
        const folder = type === 'folder' ? { id: uid('folder'), name: itemName(target), color: '#818cf8', icon: '▣' } : null;
        if (folder) config.folders.push(folder);
        config.items.push({ id: uid(), name: itemName(target), type, target: folder ? folder.id : target, parentId: currentFolderId, x: Math.max(10, event.clientX - 35 + index * 8), y: Math.max(10, event.clientY - 35 + index * 8) });
      }
      renderDesktop(); notify(`已添加 ${paths.length} 个项目`);
    }
  });
  $('searchToggle').addEventListener('click', () => { $('searchBar').classList.toggle('hidden'); if (!$('searchBar').classList.contains('hidden')) $('searchInput').focus(); });
  $('searchInput').addEventListener('input', (event) => { searchQuery = event.target.value; renderDesktop(); });
  $('clearSearch').addEventListener('click', () => { $('searchInput').value = ''; searchQuery = ''; renderDesktop(); });
  $('addButton').addEventListener('click', openAddItem); $('emptyAdd').addEventListener('click', openAddItem); $('settingsButton').addEventListener('click', openSettings);
  document.addEventListener('click', (event) => { if (!event.target.closest('.context-menu')) hideMenu(); });
  document.addEventListener('keydown', (event) => { if (event.key === 'Escape') { hideMenu(); closeModal(); } if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') { event.preventDefault(); $('searchBar').classList.remove('hidden'); $('searchInput').focus(); } });
  window.moyu.onNotice(notify); window.moyu.onRequestSave(() => { window.moyu.saveConfig(config); notify('已保存当前布局'); });
  window.moyu.onInternalOpen((id) => openInternal(id));
  function openInternal(id) { if (id === 'note') { const widget = config.widgets.find((entry) => entry.type === 'note'); if (widget) widget.visible = true; renderWidgets(); } else if (id === 'todo') { const widget = config.widgets.find((entry) => entry.type === 'todo'); if (widget) widget.visible = true; renderWidgets(); } else if (id === 'calendar') notify(new Date().toLocaleDateString('zh-CN', { year: 'numeric', month: 'long', day: 'numeric', weekday: 'long' })); else notify('内部功能入口已打开'); }
  window.addEventListener('resize', renderDesktop);
  (async () => { config = await window.moyu.loadConfig(); ensureWidgets(); for (const item of config.items || []) { if (['file', 'exe', 'image'].includes(item.type)) item.missing = !(await window.moyu.pathExists(item.target)); } renderAll(); })();
})();

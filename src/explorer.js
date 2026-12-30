// A Windows-style browser for collections of shortcuts. Physical directories
// always go through the system shell, never through this virtual hierarchy.
function createExplorer({
  getConfig,
  iconFor,
  loadIcons,
  openItem,
  editFolder,
  menuFor,
  addPaths,
  changed,
  onRestoreChange,
  notify,
  escapeHtml: esc,
}) {
  const pane = document.getElementById('explorer');
  const restore = document.getElementById('restoreExplorer');
  const get = (id) => pane.querySelector('#' + id);
  const types = {
    folder: '收纳文件夹',
    directory: '本地文件夹',
    url: '网站',
    exe: '应用程序',
    file: '文件',
    image: '图片',
    internal: '桌面组件',
  };
  const button = (id, icon, title) =>
    `<button id="${id}" aria-label="${title}" title="${title}">${glyph(icon)}</button>`;
  pane.innerHTML = `
    <header class="explorer-caption">
      <div class="explorer-tab"><span id="explorerIcon"></span><span id="explorerTitle"></span></div>
      ${button('folderMin', 'hide', '最小化')}${button('folderMax', 'expand', '最大化')}${button('folderClose', 'close', '关闭文件夹')}
    </header>
    <div class="explorer-nav">
      ${button('folderBack', 'back', '后退')}${button('folderForward', 'forward', '前进')}${button('folderUp', 'up', '上一级')}
      <div class="address">${glyph('system')}<button id="folderHome">我的桌面</button><span id="folderCrumb"></span></div>
      <label class="folder-search">${glyph('search')}<input id="folderFilter" type="search" aria-label="搜索当前文件夹" autocomplete="off" /></label>
    </div>
    <div class="explorer-actions">
      <button id="folderAdd">${glyph('add')}添加文件</button>
      <button id="folderEdit">${glyph('note')}编辑文件夹</button>
      <button id="folderReturn">${glyph('system')}移回桌面</button>
      <span class="spacer"></span>
      ${button('folderDetails', 'list', '详细信息')}${button('folderIcons', 'grid', '大图标')}
    </div>
    <div class="explorer-content">
      <nav id="folderSide" aria-label="文件夹导航"></nav>
      <div class="explorer-main">
        <div class="folder-columns"><button data-sort="name">名称</button><button data-sort="type">类型</button><span>位置</span></div>
        <div id="folderFiles" tabindex="0" aria-label="文件夹内容"></div>
      </div>
    </div>
    <footer id="folderStatus" role="status"></footer>`;
  const filter = get('folderFilter'),
    files = get('folderFiles');
  let current = null,
    selected = null,
    history = [],
    cursor = -1;
  let sort = 'name',
    ascending = true,
    icons = false;
  const folderById = (id) => getConfig().folders.find((folder) => folder.id === id);
  const visible = () => !pane.classList.contains('hidden');
  function showRestore(show) {
    if (restore.classList.contains('hidden') === !show) return;
    restore.classList.toggle('hidden', !show);
    onRestoreChange();
  }
  function close() {
    pane.classList.add('hidden');
    showRestore(false);
    current = selected = null;
    history = [];
    cursor = -1;
    files.replaceChildren();
  }
  function minimize() {
    pane.classList.add('hidden');
    showRestore(true);
    restore.title = '还原 · ' + get('explorerTitle').textContent;
  }
  function navigate(id, record = true) {
    if (id && !folderById(id)) id = null;
    if (record && (cursor < 0 || history[cursor] !== id)) {
      history.splice(++cursor);
      history.push(id);
    }
    selected = null;
    current = id;
    filter.value = '';
    files.scrollTop = 0;
    pane.classList.remove('hidden');
    showRestore(false);
    render();
    files.focus();
  }
  function render() {
    if (!visible()) return;
    if (current && !folderById(current)) current = null;
    const folder = folderById(current);
    const title = folder?.name || '我的桌面';
    get('explorerTitle').textContent = title;
    get('explorerIcon').innerHTML = collectionIcon(folder);
    get('folderBack').disabled = cursor <= 0;
    get('folderForward').disabled = cursor >= history.length - 1;
    get('folderUp').disabled = get('folderEdit').disabled = !current;
    get('folderCrumb').innerHTML = folder ? glyph('right') + '<span>' + esc(title) + '</span>' : '';
    filter.placeholder = '搜索 ' + title;
    const side = get('folderSide');
    side.innerHTML =
      `<button class="${!current ? 'active' : ''}">${glyph('system')}我的桌面</button>
      <div class="side-label">收纳文件夹</div>` +
      getConfig()
        .folders.map(
          (f) =>
            `<button class="${f.id === current ? 'active' : ''}" data-id="${esc(f.id)}" title="${esc(f.name)}">${collectionIcon(f)}<span>${esc(f.name)}</span></button>`
        )
        .join('');
    for (const btn of side.querySelectorAll('button')) btn.onclick = () => navigate(btn.dataset.id || null);
    showFiles();
  }
  const location = (item) =>
    item.type === 'folder' ? '我的桌面' : item.type === 'internal' ? '桌面组件' : item.target || '';
  const label = (item) => types[item.type] || '文件';
  function showFiles() {
    const q = filter.value.trim().toLocaleLowerCase();
    const items = getConfig().items.filter(
      (item) =>
        (item.parentId || null) === current &&
        [item.name, label(item), item.note, location(item)].some((s) =>
          String(s || '')
            .toLocaleLowerCase()
            .includes(q)
        )
    );
    const byName = new Intl.Collator('zh-CN', { numeric: true, sensitivity: 'base' });
    items.sort((a, b) => {
      const order =
        Number(['folder', 'directory'].includes(b.type)) - Number(['folder', 'directory'].includes(a.type));
      const column = sort === 'type' ? byName.compare(label(a), label(b)) : 0;
      return order || (ascending ? 1 : -1) * (column || byName.compare(a.name, b.name));
    });
    pane.classList.toggle('icons', icons);
    get('folderDetails').setAttribute('aria-pressed', String(!icons));
    get('folderIcons').setAttribute('aria-pressed', String(icons));
    for (const b of pane.querySelectorAll('[data-sort]')) {
      b.textContent =
        (b.dataset.sort === 'name' ? '名称' : '类型') +
        (sort === b.dataset.sort ? (ascending ? '  ↑' : '  ↓') : '');
    }
    files.innerHTML =
      items
        .map((item) => {
          const icon = iconFor(item);
          return `<button class="folder-entry" data-id="${esc(item.id)}" title="${esc(item.name)}">
        <span class="entry-title"><span class="entry-icon">${icon}</span><span>${esc(item.name)}</span></span>
        <span>${esc(label(item))}</span><span dir="auto" title="${esc(location(item))}">${esc(location(item))}</span></button>`;
        })
        .join('') ||
      `<div class="folder-empty">${folderIcon}<strong>${q ? '未找到匹配的项目' : '此文件夹为空'}</strong>
       <span>${q ? '请尝试其他名称' : '拖入文件或点击“添加文件”，原文件将留在原处。'}</span></div>`;
    loadIcons(files);
    function select(item) {
      selected = item?.id || null;
      for (const row of files.querySelectorAll('.folder-entry'))
        row.classList.toggle('selected', row.dataset.id === selected);
      get('folderReturn').disabled = !selected || !current;
      get('folderStatus').textContent =
        items.length + ' 个项目' + (item ? '　|　已选择 1 个项目　·　' + item.name : '');
    }
    select(items.find((i) => i.id === selected));
    files.querySelectorAll('.folder-entry').forEach((row, index) => {
      const item = items[index];
      const open = () => {
        if (item.type === 'internal') minimize();
        openItem(item);
      };
      row.onclick = (e) => {
        select(item);
        if (e.detail === 0) open();
      };
      row.ondblclick = open;
      row.oncontextmenu = (e) => {
        e.preventDefault();
        select(item);
        menuFor(e.clientX, e.clientY, item);
      };
      row.onkeydown = (e) => {
        if (e.altKey || !['ArrowDown', 'ArrowUp', 'ArrowLeft', 'ArrowRight'].includes(e.key)) return;
        e.preventDefault();
        const cols = icons ? Math.max(1, Math.floor((files.clientWidth - 16) / 116)) : 1;
        const step = { ArrowLeft: -1, ArrowRight: 1, ArrowDown: cols, ArrowUp: -cols }[e.key];
        const next = files.children[index + step];
        if (next) {
          select(items[index + step]);
          next.focus();
        }
      };
    });
    files.onclick = (e) => {
      if (e.target === files) select(null);
    };
  }
  function maximize() {
    const full = pane.classList.toggle('maximized');
    const btn = get('folderMax');
    btn.title = full ? '还原' : '最大化';
    btn.setAttribute('aria-label', btn.title);
    btn.innerHTML = glyph(full ? 'restore' : 'expand');
    fit();
  }
  function position(x, y) {
    pane.style.left = Math.round(desktopLayout.clamp(x, 0, innerWidth - pane.offsetWidth)) + 'px';
    pane.style.top = Math.round(desktopLayout.clamp(y, 0, innerHeight - pane.offsetHeight)) + 'px';
  }
  const caption = pane.querySelector('.explorer-caption');
  caption.onpointerdown = (e) => {
    if (e.button !== 0 || e.target.closest('button') || pane.classList.contains('maximized')) return;
    const dx = e.clientX - pane.offsetLeft,
      dy = e.clientY - pane.offsetTop;
    caption.setPointerCapture(e.pointerId);
    caption.onpointermove = (ev) => position(ev.clientX - dx, ev.clientY - dy);
    caption.onlostpointercapture = () => {
      caption.onpointermove = null;
    };
  };
  caption.ondblclick = (e) => {
    if (!e.target.closest('button')) maximize();
  };
  get('folderMax').onclick = maximize;
  get('folderMin').onclick = minimize;
  get('folderClose').onclick = close;
  get('folderBack').onclick = () => navigate(history[--cursor], false);
  get('folderForward').onclick = () => navigate(history[++cursor], false);
  get('folderUp').onclick = get('folderHome').onclick = () => navigate(null);
  get('folderIcons').onclick = () => {
    icons = true;
    showFiles();
  };
  get('folderDetails').onclick = () => {
    icons = false;
    showFiles();
  };
  get('folderEdit').onclick = () => editFolder(folderById(current));
  get('folderReturn').onclick = () => {
    const item = getConfig().items.find((i) => i.id === selected);
    if (!item || !current) return;
    item.parentId = null;
    changed();
    notify('已移回桌面');
  };
  function add(paths, id) {
    if (!paths.length || (id && !folderById(id))) return;
    filter.value = '';
    return addPaths(paths, id);
  }
  get('folderAdd').onclick = async () => {
    const id = current;
    const paths = await window.moyu.chooseFiles({ multiple: true });
    await add(paths, id);
  };
  files.ondragover = (e) => e.preventDefault();
  files.ondrop = (e) => {
    e.preventDefault();
    const id = e.dataTransfer.getData('text/moyu-item');
    if (id) {
      const item = getConfig().items.find((i) => i.id === id);
      if (item && item.type !== 'folder' && !getConfig().desktop.locked) {
        item.parentId = current;
        changed();
      }
      return;
    }
    add(Array.from(e.dataTransfer.files, (file) => window.moyu.filePath(file)).filter(Boolean), current);
  };
  for (const btn of pane.querySelectorAll('[data-sort]'))
    btn.onclick = () => {
      ascending = sort === btn.dataset.sort ? !ascending : true;
      sort = btn.dataset.sort;
      showFiles();
    };
  filter.oninput = () => {
    files.scrollTop = 0;
    showFiles();
  };
  pane.onkeydown = (e) => {
    if (e.key === 'Escape' && filter.value) {
      filter.value = '';
      showFiles();
      e.stopPropagation();
    }
    if (e.altKey && ['ArrowLeft', 'ArrowRight', 'ArrowUp'].includes(e.key)) {
      e.preventDefault();
      get({ ArrowLeft: 'folderBack', ArrowRight: 'folderForward', ArrowUp: 'folderUp' }[e.key]).click();
    }
    if (e.ctrlKey && e.key.toLowerCase() === 'f') {
      e.preventDefault();
      filter.select();
    }
  };
  function fit() {
    if (pane.style.left && visible() && !pane.classList.contains('maximized'))
      position(pane.offsetLeft, pane.offsetTop);
  }
  window.addEventListener('resize', fit);
  restore.onclick = () => {
    pane.classList.remove('hidden');
    showRestore(false);
    fit();
    render();
    files.focus();
  };
  return {
    open: (id) => {
      navigate(id);
      fit();
    },
    close,
    minimize,
    visible,
    refresh: render,
  };
}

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
  organize,
  moveMany,
  undoOrganize,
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
      <button id="folderMove">移动所选</button><button id="folderUndo">撤销整理</button>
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
    selected = new Set(),
    anchor = -1,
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
    current = null; selected.clear(); anchor=-1;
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
    selected.clear(); anchor=-1;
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
    item.type === 'folder' ? '我的桌面' : item.type === 'internal' ? '桌面组件' : (item.collected?'收纳副本 · ':'')+(item.target||'')+(!item.sourcePath?' · 原位置未知':'');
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
    const refreshSelection=()=>{
      for(const row of files.querySelectorAll('.folder-entry')){
        row.classList.toggle('selected',selected.has(row.dataset.id));
        row.setAttribute('aria-selected',String(selected.has(row.dataset.id)));
      }
      get('folderReturn').disabled=!selected.size||!current||getConfig().desktop.locked;
      get('folderMove').disabled=!selected.size||getConfig().desktop.locked;
      get('folderStatus').textContent=items.length+' 个项目'+(selected.size?'　|　已选择 '+selected.size+' 个项目':'');
    };
    for(const id of selected) if(!items.some(i=>i.id===id)) selected.delete(id);
    function select(item,event,index) {
      if(event?.shiftKey && anchor>=0 && item){
        if(!event.ctrlKey&&!event.metaKey) selected.clear();
        for(let i=Math.min(anchor,index);i<=Math.max(anchor,index);i++)selected.add(items[i].id);
      } else if((event?.ctrlKey||event?.metaKey)&&item) {
        if(selected.has(item.id))selected.delete(item.id);else selected.add(item.id);anchor=index;
      } else {
        selected.clear();if(item)selected.add(item.id);anchor=item?index:-1;
      }
      refreshSelection();
    }
    refreshSelection();
    files.querySelectorAll('.folder-entry').forEach((row, index) => {
      const item = items[index];
      const open = () => {
        if (item.type === 'internal') minimize();
        openItem(item);
      };
      row.onclick = (e) => {
        select(item,e,index);
        if (e.detail === 0 && !e.ctrlKey && !e.shiftKey) open();
      };
      row.ondblclick = open;
      row.draggable=!getConfig().desktop.locked;
      row.ondragstart=e=>{
        if(!selected.has(item.id))select(item,null,index);
        e.dataTransfer.setData('text/moyu-items',JSON.stringify([...selected]));
        e.dataTransfer.setData('text/moyu-item',item.id);
      };
      row.oncontextmenu = (e) => {
        e.preventDefault();
        if(!selected.has(item.id))select(item,null,index);
        if(selected.size>1)moveMany([...selected]);else menuFor(e.clientX,e.clientY,item);
      };
      row.onkeydown = (e) => {
        if (e.altKey || !['ArrowDown', 'ArrowUp', 'ArrowLeft', 'ArrowRight'].includes(e.key)) return;
        e.preventDefault();
        const cols = icons ? Math.max(1, Math.floor((files.clientWidth - 16) / 116)) : 1;
        const step = { ArrowLeft: -1, ArrowRight: 1, ArrowDown: cols, ArrowUp: -cols }[e.key];
        const next = files.children[index + step];
        if (next) {
          select(items[index + step],e,index+step);
          next.focus();
        }
      };
    });
    let rubber=null, suppressClick=false;
    files.onpointerdown=e=>{
      if(e.button!==0||e.target!==files||!icons)return;
      const start={x:e.clientX,y:e.clientY}, prior=(e.ctrlKey||e.metaKey)?new Set(selected):new Set();
      rubber=document.createElement('div');rubber.className='selection-box';document.body.appendChild(rubber);
      files.setPointerCapture(e.pointerId);
      files.onpointermove=ev=>{
        const x=Math.min(start.x,ev.clientX),y=Math.min(start.y,ev.clientY),w=Math.abs(start.x-ev.clientX),h=Math.abs(start.y-ev.clientY);
        if(w+h>4)suppressClick=true;
        Object.assign(rubber.style,{left:x+'px',top:y+'px',width:w+'px',height:h+'px'});
        selected=new Set(prior);
        for(const row of files.querySelectorAll('.folder-entry')){const r=row.getBoundingClientRect();if(r.left<x+w&&r.right>x&&r.top<y+h&&r.bottom>y)selected.add(row.dataset.id);}
        refreshSelection();
      };
      files.onlostpointercapture=()=>{rubber?.remove();rubber=null;files.onpointermove=null;};
    };
    files.onclick=e=>{if(e.target===files&&!suppressClick)select(null);suppressClick=false;};
    files.onkeydown=e=>{if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='a'){e.preventDefault();selected=new Set(items.map(i=>i.id));refreshSelection();}};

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
    if(!selected.size||!current)return;
    organize([...selected],null);selected.clear();notify('已移回桌面，可撤销');
  };
  get('folderMove').onclick=()=>moveMany([...selected]);
  get('folderUndo').onclick=undoOrganize;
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
  files.ondragover = (e) => {e.preventDefault();if(e.dataTransfer.types.includes('Files') && e.dataTransfer.effectAllowed!=='move')e.dataTransfer.dropEffect='copy';};
  files.ondrop = (e) => {
    e.preventDefault();e.stopPropagation();
    const multi=e.dataTransfer.getData('text/moyu-items');
    if(multi){try{organize(JSON.parse(multi),current);}catch{}return;}
    const id = e.dataTransfer.getData('text/moyu-item');
    if (id) {
      const item = getConfig().items.find((i) => i.id === id);
      if (item && item.type !== 'folder' && !getConfig().desktop.locked) {
        organize([id],current);
      }
      return;
    }
    const paths=Array.from(e.dataTransfer.files, (file) => window.moyu.filePath(file)).filter(Boolean);
    if(!paths.length)return notify('未识别到真实文件路径，请拖入普通文件或 Windows 快捷方式');
    add(paths,current);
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

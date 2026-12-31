// The native web view sits above HTML, so report only the unobstructed stage
// rectangle. A desktop re-render must not recreate the remote page.
function createVideoWidget({ notify, debounceSave, fit }) {
  const api = window.moyu;
  let expanded = false;
  let manualPause = false;
  let panel,
    widget,
    stage,
    state,
    draft = '',
    lastRect,
    aspect = 0,
    frame;
  const find = (s) => panel.querySelector(s);
  const button = (action, icon, title) =>
    `<button type="button" data-video="${action}" title="${title}" aria-label="${title}">${glyph(icon)}</button>`;
  const control = (command, data) => api.videoControl(command, data).catch(() => false);
  const schedule = () => {
    if (!frame) frame = requestAnimationFrame(sync);
  };
  const overlays = ['modalLayer', 'contextMenu', 'profileSearch', 'explorer', 'toast', 'batchProgress'].map((id) =>
    document.getElementById(id)
  );
  const layers = new MutationObserver(schedule);
  const overlaySize = new ResizeObserver(schedule);
  for (const el of overlays) {
    layers.observe(el, { attributes: true, attributeFilter: ['class', 'style'] });
    overlaySize.observe(el);
  }
  const geometry = new MutationObserver(schedule);
  const resize = new ResizeObserver(schedule);
  window.addEventListener('resize', schedule);

  function sync() {
    frame = null;
    if (!state) return;
    if (!panel || !stage) {control('bounds',{rect:null,suspended:true});return;}
    const r = stage.getBoundingClientRect();
    const suspended = !!widget.collapsed;
    const blocked =
      suspended || panel.classList.contains('hidden') ||
      overlays.some((el) => {
        if (el.classList.contains('hidden') || (el.id === 'toast' && !el.classList.contains('show'))) return false;
        const b = el.getBoundingClientRect();
        return r.left < b.right && r.right > b.left && r.top < b.bottom && r.bottom > b.top;
      });
    const rect = blocked
      ? null
      : {
          x: Math.round(r.left),
          y: Math.round(r.top),
          width: Math.round(r.width),
          height: Math.round(r.height),
        };
    const next = JSON.stringify({ rect, suspended });
    if (next !== lastRect) {
      lastRect = next;
      control('bounds', { rect, suspended });
    }
  }

  function updateWindowButton() {
    panel.classList.toggle('video-maximized', expanded);
    const button = find('.video-maximize');
    button.title = expanded ? '还原窗口' : '最大化';
    button.setAttribute('aria-label', button.title);
    button.innerHTML = glyph(expanded ? 'restore' : 'expand');
  }

  function toggleMaximize() {
    if (!panel || widget.collapsed) return;
    expanded = !expanded;
    updateWindowButton();
  }

  function reset() {
    if (state) control('close');
    manualPause=false;
    state = lastRect = null;
    aspect = 0;
    draft = '';
  }

  function open(link) {
    manualPause=false;
    state = { status: 'loading', name: link.name };
    aspect = 0;
    lastRect = null;
    update();
    control('open', { url: link.url, fit: widget.autoFit !== false }).then((ok) => {
      if (!ok && state) {
        state.status = 'error';
        update();
      }
    });
  }

  function update() {
    if (!panel) return;
    find('.video-home').classList.toggle('hidden', !!state);
    find('.video-player').classList.toggle('hidden', !state);
    find('.widget-tools').classList.toggle('hidden', !state);
    find('.widget-title span').textContent = state?.name || '视频小窗';
    if (!state) return;
    const { status, paused, muted, ratio } = state;
    const ready = status === 'ready';
    stage.dataset.status = status;
    find('.video-message').textContent =
      status === 'error' ? '网页加载失败，请检查网络' : ready ? '视频小窗' : '正在打开' + state.name + '…';
    find('.video-recovery').classList.toggle('hidden', status !== 'error');
    find('[data-video="back"]').disabled = !state.back;
    for (const [cmd, icon, title] of [
      ['play', paused ? 'play' : 'pause', paused ? '继续播放' : '暂停'],
      ['mute', muted ? 'muted' : 'volume', muted ? '取消静音' : '静音'],
    ]) {
      const b = find('[data-video="' + cmd + '"]');
      b.disabled = !ready || !ratio;
      b.innerHTML = glyph(icon);
      b.title = title;
      b.setAttribute('aria-label', title);
    }
    find('[data-video="auto"]').setAttribute('aria-pressed', String(widget.autoFit !== false));
    find('[data-video="page"]').setAttribute('aria-pressed', String(widget.autoFit === false));
    if (state.fitted && widget.autoFit !== false && ratio && Math.abs(ratio - aspect) > 0.01) {
      aspect = ratio;
      if (!expanded) fit(ratio);
    }
    schedule();
  }

  api.onVideoState((next) => {
    if (!state) return;
    if (next.settings) {
      document.dispatchEvent(new KeyboardEvent('keydown', { ctrlKey: true, key: ',' }));
      return;
    }
    if (next.notice) notify(next.notice);
    state = next;
    if(manualPause&&state.status==='ready'&&!state.paused)control('pause');
    update();
  });

  function mount(el, config, preserve = false) {
    geometry.disconnect();
    resize.disconnect();
    panel = el;
    widget = config;
    if (!panel) {
      if(preserve){control('bounds',{rect:null,suspended:true}); lastRect=null;return;}
      expanded = false;
      reset();
      return;
    }
    if (widget.collapsed) expanded = false;
    const maximize = document.createElement('button');
    maximize.className = 'video-maximize';
    maximize.onclick = toggleMaximize;
    find('.widget-hide').before(maximize);
    find('.widget-header').ondblclick = (e) => {
      if (!e.target.closest('button')) toggleMaximize();
    };
    updateWindowButton();
    find('.widget-tools').innerHTML =
      button('refresh', 'reset', '重新加载') + button('external', 'external', '在浏览器中打开');
    find('.widget-body').innerHTML = `
      <div class="video-home">
        <button class="video-art" type="button" title="打开抖音" aria-label="打开抖音">${glyph('play')}</button>
        <div class="video-sources">
          ${videoLinks.sites.map((site, i) => `<button type="button" data-site="${i}">${glyph(i ? 'tv' : 'feed')}${site.name}</button>`).join('')}
        </div>
        <form class="video-link">
          <input type="text" aria-label="视频分享链接" autocomplete="off" spellcheck="false" maxlength="8192" placeholder="粘贴链接或分享文案">
          <button type="submit" title="打开视频" aria-label="打开视频">${glyph('forward')}</button>
        </form>
      </div>
      <div class="video-player hidden">
        <div class="video-stage">
          <span class="video-message" role="status"></span>
          <div class="video-recovery hidden">
            <button type="button" data-video="retry">重新加载</button>
            <button type="button" data-video="external">用浏览器打开</button>
          </div>
        </div>
        <div class="video-bar">
          ${button('home', 'home', '关闭网页，返回平台选择')}
          ${button('back', 'back', '上一页')}
          ${button('play', 'play', '播放')}
          ${button('mute', 'volume', '静音')}
          <div class="video-modes">
            <button data-video="auto" title="播放后按视频比例调整小窗">自适应</button>
            <button data-video="page" title="使用完整网页，可登录、搜索和查看评论">网页</button>
          </div>
        </div>
      </div>`;
    stage = find('.video-stage');
    const input = find('.video-link input');
    input.value = draft;
    const playButton = find('.video-art');
    const updateTitle = () => {
      playButton.title = input.value.trim() ? '打开分享链接' : '打开抖音';
      playButton.setAttribute('aria-label', playButton.title);
    };
    updateTitle();
    input.oninput = () => {
      draft = input.value;
      updateTitle();
    };
    playButton.onclick = () => {
      if (input.value.trim()) find('form').requestSubmit();
      else find('[data-site="0"]').click();
    };
    find('form').onsubmit = (event) => {
      event.preventDefault();
      const link = videoLinks.fromText(input.value);
      if (!link) {
        input.select();
        notify('请粘贴抖音或哔哩哔哩的 HTTPS 链接或分享文案');
        return;
      }
      draft = '';
      input.value = '';
      updateTitle();
      open(link);
    };
    panel.querySelectorAll('[data-site]').forEach(
      (b) =>
        (b.onclick = () =>
          open({
            url: videoLinks.sites[b.dataset.site].home,
            name: videoLinks.sites[b.dataset.site].name,
          }))
    );
    panel.querySelectorAll('[data-video]').forEach(
      (b) =>
        (b.onclick = () => {
          const cmd = b.dataset.video;
          if (cmd === 'home') {
            reset();
            update();
          } else if (cmd === 'auto' || cmd === 'page') {
            widget.autoFit = cmd === 'auto';
            aspect = 0;
            control('fit', widget.autoFit);
            update();
            debounceSave();
          } else {
            if(cmd==='play')manualPause=false;
            control(cmd === 'retry' ? 'refresh' : cmd).then((ok) => {
              if (!ok) notify('操作失败，请重新打开网页');
            });
          }
        })
    );
    geometry.observe(panel, { attributes: true, attributeFilter: ['class', 'style'] });
    geometry.observe(panel.parentElement, { childList: true });
    resize.observe(stage);
    update();
  }
  return { mount, reset, pause:()=>{manualPause=true;control('pause');}, maximized: () => expanded, toggleMaximize };
}

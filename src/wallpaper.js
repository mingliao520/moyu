// One local media surface, independent of the remote video widget. Never put
// media bytes in the desktop JSON or create a second player for a thumbnail.
function createWallpaper(layer, notify) {
  const formats = {
    image: {
      name: '图片',
      extensions: ['png', 'jpg', 'jpeg', 'webp', 'bmp', 'avif'],
      hint: '选择图片或输入本地路径',
    },
    gif: { name: 'GIF', extensions: ['gif'], hint: '选择 GIF 动图或输入本地路径' },
    video: { name: '视频', extensions: ['mp4', 'webm', 'm4v', 'ogv'], hint: 'MP4、WebM 等 · 静音循环播放' },
  };
  const format = (type) => (Object.hasOwn(formats, type) ? formats[type] : null);
  const typeOf = (file) => {
    if (typeof file !== 'string') return;
    const ext = file.split('.').pop().toLowerCase();
    return Object.keys(formats).find((key) => formats[key].extensions.includes(ext));
  };
  const twilight = 'url("twilight.svg") center 68% / cover no-repeat #121930';
  let current, cancelPending;
  let manuallyPaused=false;

  function adjust(bg) {
    const root = layer.parentElement;
    const limit = (value, max) => Math.min(max, Math.max(0, Number(value) || 0));
    root.style.setProperty('--bg-blur', limit(bg.blur, 30) + 'px');
    root.style.setProperty('--bg-overlay', limit(bg.overlay ?? 0.12, 0.8));
    layer.style.setProperty('--wallpaper-fit', bg.fit === 'contain' ? 'contain' : 'cover');
  }
  function preview() {
    const canvas = document.getElementById('preview');
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    const { width, height } = canvas;
    ctx.clearRect(0, 0, width, height);
    canvas.style.background = layer.style.background;
    if (!current) return;
    const w = current.videoWidth || current.naturalWidth;
    const h = current.videoHeight || current.naturalHeight;
    if (!w || !h || (current instanceof HTMLVideoElement && current.readyState < 2)) return;
    const scale = Math.max(width / w, height / h);
    ctx.drawImage(current, (width - w * scale) / 2, (height - h * scale) / 2, w * scale, h * scale);
  }
  function release(media) {
    if (!media) return;
    media.onload = media.onloadeddata = media.onerror = null;
    const video = media instanceof HTMLVideoElement;
    if (video) media.pause();
    media.removeAttribute('src');
    if (video) media.load();
    media.remove();
  }
  function paint(background, media) {
    release(current);
    current = media;
    layer.style.background = background;
    if (media) layer.append(media);
    preview();
  }
  function syncPlayback() {
    const video = current;
    if (!(video instanceof HTMLVideoElement)) return;
    if (document.hidden || manuallyPaused) video.pause();
    else
      video.play().catch((error) => {
        if (video === current && error.name !== 'AbortError') notify('视频壁纸无法播放，请更换文件或编码格式');
      });
  }
  document.addEventListener('visibilitychange', syncPlayback);

  // Load offscreen before replacing the last usable background. Each new
  // selection cancels any unfinished load, including a pending config restore.
  function show(bg,force=false) {
    cancelPending?.();
    adjust(bg);
    if (!format(bg.type)) {
      const color = (s, fallback) => (/^#[\da-f]{6}$/i.test(s) ? s : fallback);
      const first = color(bg.color, '#111827');
      const second = color(bg.color2, '#312e81');
      paint(
        bg.type === 'color'
          ? first
          : bg.type === 'gradient'
            ? 'linear-gradient(135deg,' + first + ',' + second + ')'
            : twilight
      );
      return true;
    }
    const file = bg[bg.type];
    const url = typeOf(file) === bg.type && window.moyu.wallpaperURL(file);
    if (!url) {
      notify('请选择支持的本地图片、GIF 或视频文件');
      return false;
    }
    if (manuallyPaused && bg.type==='gif') {paint(twilight);return true;}
    if (!force && current?.src === url) return true;
    const isVideo = bg.type === 'video';
    const media = document.createElement(isVideo ? 'video' : 'img');
    media.draggable = false;
    if (isVideo) {
      media.muted = media.defaultMuted = true;
      media.loop = media.playsInline = true;
      media.disablePictureInPicture = media.disableRemotePlayback = true;
      media.preload = 'auto';
    } else media.alt = '';
    return new Promise((resolve) => {
      function finish(success) {
        clearTimeout(timeout);
        cancelPending = null;
        media.onload = media.onloadeddata = media.onerror = null;
        if (success) {
          if(manuallyPaused&&bg.type==='gif'){release(media);paint(twilight);resolve(true);return;}
          paint('#101426', media);
          if (isVideo) {
            media.onerror = () => {
              paint(twilight);
              notify('视频播放中断，已显示默认壁纸');
            };
            // loadeddata may precede the first drawable frame on Windows.
            media.requestVideoFrameCallback(() => {
              if (media === current) preview();
            });
            syncPlayback();
          }
        } else {
          release(media);
          if (success === false)
            notify(
              isVideo
                ? '无法读取视频，请检查文件或尝试 H.264 编码的 MP4、WebM'
                : '无法读取壁纸，请检查文件是否已移动或损坏'
            );
        }
        resolve(success);
      }
      const timeout = setTimeout(() => finish(false), 15000);
      cancelPending = () => finish(null);
      media.onerror = () => finish(false);
      if (isVideo) media.onloadeddata = () => finish(media.videoWidth > 0 && media.videoHeight > 0);
      else media.onload = () => finish(media.naturalWidth > 0);
      media.src = url;
    });
  }

  async function restore(bg,force=false) {
    // Older configurations stored animated GIFs as ordinary image files.
    if (bg.type === 'image' && typeOf(bg.image) === 'gif') {
      bg.gif = bg.image;
      bg.image = '';
      bg.type = 'gif';
    }
    if ((await show(bg,force)) === false) paint(twilight);
  }

  return {
    adjust,
    resetPause:()=>{manuallyPaused=false;},
    pause:()=>{manuallyPaused=true;if(current instanceof HTMLVideoElement)current.pause();else if(current&&typeOf(current.src)==='gif')paint(twilight);},
    resume:bg=>{manuallyPaused=false;show(bg);syncPlayback();},
    show,
    restore,
    preview,
    format,
    typeOf,
    cancel: () => cancelPending?.(),
    filters: (type) =>
      [
        type === 'image'
          ? { name: '图片和 GIF', extensions: [...formats.image.extensions, 'gif'] }
          : formats[type],
        { name: '所有壁纸', extensions: Object.values(formats).flatMap((item) => item.extensions) },
      ].map(({ name, extensions }) => ({ name, extensions })),
  };
}

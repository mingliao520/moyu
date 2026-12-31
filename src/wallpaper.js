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
    const blur=limit(bg.blur,30),overlay=limit(bg.overlay??0,0.8);
    // blur(0px) still creates a filtered compositing surface. The sharp path
    // uses the original decoded image/video without an extra filter or inset.
    layer.style.setProperty('--wallpaper-filter',blur?'blur('+blur+'px)':'none');
    layer.style.setProperty('--wallpaper-inset',blur?(-1.5*blur)+'px':'0px');
    root.style.setProperty('--bg-overlay',overlay);
    root.classList.toggle('has-wallpaper-overlay',overlay>0);
    layer.style.setProperty('--wallpaper-fit', bg.fit === 'contain' ? 'contain' : 'cover');
    preview();
  }
  function preview() {
    const canvas=document.getElementById('preview'),resolution=document.getElementById('wallpaperResolution');
    if(!canvas&&!resolution)return;
    const w=current?.videoWidth||current?.naturalWidth||0;
    const h=current?.videoHeight||current?.naturalHeight||0;
    const contain=layer.style.getPropertyValue('--wallpaper-fit')==='contain';
    if(resolution){
      const dpr=window.devicePixelRatio||1;
      const viewportWidth=Math.round(layer.parentElement.clientWidth*dpr);
      const viewportHeight=Math.round(layer.parentElement.clientHeight*dpr);
      const scale=w&&h?(contain?Math.min(viewportWidth/w,viewportHeight/h):Math.max(viewportWidth/w,viewportHeight/h)):0;
      resolution.textContent=w&&h?('原始分辨率 '+w+' × '+h+' · '+(scale>1.02?'当前显示需要放大，建议使用更高清的源文件':'原图尺寸满足当前桌面')):'';
      resolution.hidden=!w||!h;
    }
    if(!canvas)return;
    // The canvas is a settings-only thumbnail. Scale it for the physical
    // display, never use it as the actual wallpaper.
    const rect=canvas.getBoundingClientRect(),dpr=Math.max(1,window.devicePixelRatio||1);
    const width=Math.max(1,Math.round((rect.width||68)*dpr)),height=Math.max(1,Math.round((rect.height||44)*dpr));
    if(canvas.width!==width)canvas.width=width;
    if(canvas.height!==height)canvas.height=height;
    const ctx=canvas.getContext('2d');
    ctx.clearRect(0,0,width,height);
    ctx.imageSmoothingEnabled=true;
    ctx.imageSmoothingQuality='high';
    canvas.style.background=layer.style.background;
    if(!current||!w||!h||(current instanceof HTMLVideoElement&&current.readyState<2))return;
    const scale=contain?Math.min(width/w,height/h):Math.max(width/w,height/h);
    ctx.drawImage(current,(width-w*scale)/2,(height-h*scale)/2,w*scale,h*scale);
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
  window.addEventListener('resize',preview);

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

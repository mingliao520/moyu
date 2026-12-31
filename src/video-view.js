// Remote pages get their own sandboxed renderer and a temporary browser session.
// Only a desktop button can open a validated site address in the system browser.
const { WebContentsView, ipcMain, session, shell } = require('electron');
const path = require('node:path');
const { parse } = require('./video-links');

function createVideoView(win) {
  const desktop = win.webContents;
  let view, browser, bounds, page, timer;
  let fit = true,
    suspended = false,
    status = 'idle';
  let media = {};
  let videoSession;

  function publish(extra = {}) {
    if (!desktop.isDestroyed())
      desktop.send('video:state', {
        status,
        name: page?.name,
        back: !!browser?.navigationHistory.canGoBack(),
        ...media,
        ...extra,
      });
  }

  function dispose() {
    clearTimeout(timer);
    if (view) {
      const old = browser;
      if (!win.isDestroyed()) win.contentView.removeChildView(view);
      view = browser = undefined;
      if (!old.isDestroyed()) {
        old.setAudioMuted(true);
        // A load failure may arrive inside a Chromium navigation callback.
        setImmediate(() => {
          if (!old.isDestroyed()) old.close({ waitForBeforeUnload: false });
        });
      }
    }
    media = {};
    status = 'idle';
  }

  function fail() {
    dispose();
    status = 'error';
    publish();
  }

  function position() {
    if (!view) return;
    if (!bounds || status !== 'ready' || suspended) {
      view.setVisible(false);
      if (browser.isFocused()) desktop.focus();
      return;
    }
    const [w, h] = win.getContentSize();
    const { x, y, width, height } = bounds;
    if (
      ![x, y, width, height].every(Number.isInteger) ||
      x < 0 ||
      y < 0 ||
      width < 1 ||
      height < 1 ||
      x + width > w ||
      y + height > h
    ) {
      view.setVisible(false);
      return;
    }
    view.setBounds({ x, y, width, height });
    // Keep the desktop site usable until an active player can take over.
    const zoom = Math.min(1, Math.max(0.25, width / 1180));
    if (Math.abs(browser.getZoomFactor() - zoom) > 0.005) browser.setZoomFactor(zoom);
    view.setVisible(true);
  }

  function prepareSession() {
    if (videoSession) return videoSession;
    videoSession = session.fromPartition('moyu-video');
    videoSession.setPermissionCheckHandler(() => false);
    videoSession.setPermissionRequestHandler((_wc, _permission, reply) => reply(false));
    videoSession.on('will-download', (event) => event.preventDefault());
    return videoSession;
  }

  function loading() {
    clearTimeout(timer);
    status = 'loading';
    media = {};
    position();
    publish();
    timer = setTimeout(fail, 25000);
  }

  function create() {
    view = new WebContentsView({
      webPreferences: {
        session: prepareSession(),
        sandbox: true,
        nodeIntegration: false,
        contextIsolation: true,
        webSecurity: true,
        webviewTag: false,
        disableDialogs: true,
        navigateOnDragDrop: false,
        disableHtmlFullscreenWindowResize: true,
        preload: path.join(__dirname, 'video-guest.js'),
      },
    });
    const wc = (browser = view.webContents);
    wc.setAudioMuted(suspended);
    view.setVisible(false);
    view.setBorderRadius(10);
    win.contentView.addChildView(view);
    wc.setWindowOpenHandler(({ url }) => {
      const target = parse(url);
      if (target)
        setImmediate(() => {
          if (wc === browser) navigate(target);
        });
      return { action: 'deny' };
    });
    function checkNavigation(event) {
      if (!event.isMainFrame) return;
      const target = parse(event.url);
      if (!target) {
        event.preventDefault();
        if (wc === browser) publish({ notice: '小窗仅支持抖音和哔哩哔哩站内网页' });
      } else if (target.url !== event.url && /\/share\/video\//.test(event.url)) {
        event.preventDefault();
        setImmediate(() => {
          if (wc === browser) navigate(target);
        });
      }
    }
    wc.on('will-frame-navigate', checkNavigation);
    wc.on('will-redirect', checkNavigation);
    wc.on('will-prevent-unload', (e) => e.preventDefault());
    wc.on('did-start-navigation', (_event, url, inPlace, main) => {
      if (wc !== browser || !main || inPlace) return;
      const target = parse(url);
      if (target) page = target;
      loading();
    });
    wc.on('dom-ready', () => {
      if (wc !== browser) return;
      const current = parse(wc.getURL());
      if (!current) return fail();
      clearTimeout(timer);
      page = current;
      status = 'ready';
      wc.send('player:options', { fit, suspended });
      position();
      publish();
    });
    wc.on('did-navigate', (_event, _url, code) => {
      if (wc === browser && code >= 400) fail();
    });
    wc.on('did-navigate-in-page', (_event, url, main) => {
      if (main && wc === browser && parse(url)) {
        page = parse(url);
        publish();
      }
    });
    wc.on('did-fail-load', (_event, code, _reason, _url, main) => {
      if (main && code !== -3 && wc === browser) fail();
    });
    wc.on('render-process-gone', () => {
      if (wc === browser) fail();
    });
    wc.on('before-input-event', (event, key) => {
      if (key.type === 'keyDown' && key.control && key.key === ',') {
        event.preventDefault();
        desktop.focus();
        publish({ settings: true });
      }
    });
  }

  function navigate(target) {
    if (!browser) create();
    page = target;
    const wc = browser;
    loading();
    wc.loadURL(target.url).catch((error) => {
      if (wc === browser && error.code !== 'ERR_ABORTED') fail();
    });
  }

  function onMedia(event, data) {
    if (
      !browser ||
      event.sender !== browser ||
      event.senderFrame !== browser.mainFrame ||
      status !== 'ready' ||
      !data
    )
      return;
    const { width, height } = data;
    const valid =
      Number.isInteger(width) &&
      Number.isInteger(height) &&
      width > 0 &&
      height > 0 &&
      width <= 32768 &&
      height <= 32768;
    media = {
      fitted: valid && fit && data.fitted === true,
      ratio: valid ? width / height : 0,
      paused: data.paused === true,
      muted: data.muted === true,
    };
    publish();
  }
  ipcMain.on('player:media', onMedia);

  function control(command, data) {
    switch (command) {
      case 'open': {
        const target = parse(data?.url);
        if (!target) return false;
        fit = data.fit !== false;
        suspended = false;
        navigate(target);
        break;
      }
      case 'bounds':
        bounds = data?.rect;
        if (suspended !== !!data?.suspended) {
          suspended = !!data?.suspended;
          if (browser) {
            browser.setAudioMuted(suspended);
            if (status === 'ready') browser.send('player:options', { fit, suspended });
          }
        }
        position();
        break;
      case 'fit':
        fit = data === true;
        if (status === 'ready') browser.send('player:options', { fit, suspended });
        break;
      case 'pause':
        if(status==='ready')browser.send('player:command','pause');
        break;
      case 'play':
      case 'mute':
        if (status === 'ready' && !suspended) browser.send('player:command', command);
        break;
      case 'back':
        if (browser?.navigationHistory.canGoBack()) browser.navigationHistory.goBack();
        break;
      case 'refresh':
        if (page) navigate(page);
        break;
      case 'external':
        if (!page) return false;
        return shell.openExternal(page.url).then(
          () => true,
          () => false
        );
      case 'close':
        dispose();
        page = bounds = undefined;
        suspended = false;
        break;
      default:
        return false;
    }
    return true;
  }

  desktop.on('did-start-navigation', (_event, _url, inPlace, main) => {
    if (main && !inPlace) control('close');
  });
  win.on('close', () => {
    if (win.__allowClose) dispose();
  });
  win.once('closed', () => {
    ipcMain.removeListener('player:media', onMedia);
    dispose();
  });
  return { control };
}

module.exports = { createVideoView };

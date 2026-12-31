const { app, BrowserWindow, ipcMain, dialog, shell, screen, Tray, Menu, nativeImage } = require('electron');
const path = require('path');
const fs = require('fs');
const { createConfigStore, validateConfig, atomicWrite } = require('./src/config-store');
const popupStyles = require('./src/popup');
const { checkDirectory, preparePath, storageError, repairCandidates } = require('./src/storage');
const { pathToFileURL } = require('node:url');
const { createVideoView } = require('./src/video-view');
const { minimumSize, windowOptions, createDesktopWindow } = require('./src/desktop-window');
const desktopURL = pathToFileURL(path.join(__dirname, 'src/index.html')).href;

let mainWindow;
let videoView;
let desktopWindow;
const isDev = process.argv.includes('--dev');
const launcherTypes = ['newFolder', 'todoLauncher', 'noteLauncher'];
const defaultConfig = {
  version: 3,
  items: [],
  folders: [],
  pinnedIds: [],
  desktop: { window: windowOptions(), mode: 'desktop', layout: 'grid', iconSize: 74, showLabels: true, locked: false, page: 0, pages: 1 },
  background: { type: 'twilight', color: '#111827', color2: '#312e81', image: '', gif: '', video: '', fit: 'cover', blur: 0, opacity: 1, overlay: 0.12, themeName: '暮色山湖' },
  widgets: ['clock', 'todo', 'note', 'calendar', 'recent', 'system', 'date', 'profile', 'search', 'add', ...launcherTypes, 'settings', 'favorites', 'video'].map(type => ({
    id: type, type, visible: !['date', 'system', 'favorites', 'video'].includes(type), opacity: .86
  })),
  todos: [],
  note: '',
  recent: [],
  settings: { theme: 'dark', confirmDelete: true, trayEnabled: true, username: '', ...popupStyles.normalize() }
};

function clone(value) { return JSON.parse(JSON.stringify(value)); }
function mergeConfig(input) {
  const source = input && typeof input === 'object' ? input : {};
  const result = clone(defaultConfig);
  for (const [key, fallback] of Object.entries(result)) {
    const value = source[key];
    if (Array.isArray(fallback)) {
      if (Array.isArray(value)) result[key] = value.filter(entry => entry && typeof entry === 'object');
    } else if (typeof fallback === 'object') {
      if (value && typeof value === 'object' && !Array.isArray(value)) result[key] = { ...fallback, ...value };
    } else if (typeof value === typeof fallback) result[key] = value;
  }
  result.desktop.window = windowOptions(result.desktop.window);
  Object.assign(result.settings, popupStyles.normalize(result.settings));
  const name = result.settings.username;
  result.settings.username = typeof name === 'string' ? name.replace(/[\r\n]+/g, ' ').trim() : '';
  // v1.5 and earlier stored the ordered shortcut IDs inside the fixed Dock.
  const pins = Array.isArray(source.pinnedIds) ? source.pinnedIds : source.dock?.pinned;
  const itemIds = new Set(result.items.map(item => item.id));
  result.pinnedIds = [...new Set(Array.isArray(pins) ? pins : [])].filter(id =>
    typeof id === 'string' && itemIds.has(id)
  );
  const showLaunchers = source.dock?.visible !== false;
  result.widgets = defaultConfig.widgets.map(defaults => {
    const widget = Array.isArray(source.widgets) && result.widgets.find(entry => entry.type === defaults.type);
    if (widget) return { ...defaults, ...widget };
    if (defaults.type === 'favorites') return { ...defaults, visible: showLaunchers && result.pinnedIds.length > 0 };
    if (launcherTypes.includes(defaults.type)) return { ...defaults, visible: showLaunchers };
    return { ...defaults };
  });
  return result;
}
const safeWrite = atomicWrite;
// Only the local directory picker can set a copy destination. Imported
// desktop layouts must never change where future files will be written.
const storageFile = () => path.join(app.getPath('userData'), 'storage.json');
function readStorage() {
  try {
    const { directory } = JSON.parse(fs.readFileSync(storageFile(), 'utf8'));
    if (typeof directory === 'string' && (!directory || path.isAbsolute(directory))) return { directory };
    throw new Error();
  } catch (error) {
    if (error.code === 'ENOENT') return { directory: '' };
    return { directory: '', error: '无法读取收纳设置，请在设置中重新选择目录或停用收纳' };
  }
}
let storage;
let configStore, tray, initialConfig;
function readConfig() { return configStore.recover(); }
function saveConfig(value) {
  try { configStore.save(value); setTray(value.settings?.trayEnabled !== false); return { ok: true }; }
  catch (error) { return { ok: false, error: error.message }; }
}
function summon() {
  if (!mainWindow) return;
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show(); mainWindow.focus();
}
function setTray(enabled) {
  if (!enabled) { tray?.destroy(); tray = null; return; }
  if (tray) return;
  try {
    tray = new Tray(nativeImage.createFromPath(path.join(__dirname,'build/icon.ico')));
    tray.setToolTip('桌面摸鱼');
    tray.on('click', summon);
    tray.setContextMenu(Menu.buildFromTemplate([
      {label:'唤回桌面',click:summon},
      {label:'居中归位',click:()=>{summon(); mainWindow?.webContents.send('tray:action','center');}},
      {label:'暂停媒体',click:()=>mainWindow?.webContents.send('tray:action','pause')},
      {label:'退出软件',click:()=>mainWindow?.webContents.send('tray:action','quit')}
    ]));
  } catch { tray = null; }
}
function createWindow() {
  const initial = initialConfig.desktop.window;
  desktopWindow = createDesktopWindow(screen, initial, options => {
    mainWindow.webContents.send('window:changed', options);
  });
  const workArea = desktopWindow.bounds();
  mainWindow = new BrowserWindow({
    x: workArea.x, y: workArea.y, width: workArea.width, height: workArea.height,
    minWidth: minimumSize.width, minHeight: minimumSize.height, resizable: !initial.locked,
    maximizable: false, frame: false, titleBarStyle: 'hidden',
    autoHideMenuBar: true, skipTaskbar: true, show: false, backgroundColor: '#111827',
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: false }
  });
  desktopWindow.attach(mainWindow);
  mainWindow.setMenu(null);
  mainWindow.webContents.on('will-navigate', event => event.preventDefault());
  mainWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  videoView = createVideoView(mainWindow);
  mainWindow.loadURL(desktopURL);
  mainWindow.once('ready-to-show', () => mainWindow.show());
  mainWindow.webContents.on('before-input-event', (event, input) => {
    if ((input.key === 'F4' && input.alt) || (input.key === 'w' && (input.control || input.meta))) {
      event.preventDefault();
      mainWindow.webContents.send('app:notice', '请在设置中选择“关闭软件”，或右键桌面选择“退出软件”');
    }
  });
  mainWindow.on('close', (event) => {
    if (!mainWindow.__allowClose) { event.preventDefault(); mainWindow.webContents.send('app:request-save'); }
  });
  mainWindow.on('closed', () => { mainWindow = null; });
  if (isDev) mainWindow.webContents.openDevTools({ mode: 'detach' });
}

const primary = app.requestSingleInstanceLock();
if (!primary) app.quit();
else {
app.on('second-instance', summon);
app.whenReady().then(() => {
  configStore = createConfigStore(app.getPath('userData'), defaultConfig, mergeConfig);
  initialConfig = readConfig();
  storage = readStorage();
  createWindow();
  setTray(initialConfig.settings.trayEnabled !== false);
  const fitWindow = () => desktopWindow.fit();
  screen.on('display-metrics-changed', fitWindow);
  screen.on('display-removed', fitWindow);
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
});
}
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });

// OS and config access belongs only to our own local top-level document.
function handleDesktop(channel, handler) {
  ipcMain.handle(channel, (event, ...args) => {
    if (!mainWindow || event.sender !== mainWindow.webContents ||
        event.senderFrame !== event.sender.mainFrame || event.senderFrame.url !== desktopURL) {
      throw new Error('仅桌面主窗口可调用此操作');
    }
    return handler(event, ...args);
  });
}
handleDesktop('window:configure', (_event, options) => desktopWindow.configure(options));
handleDesktop('window:drag', (_event, command, edge) => desktopWindow.move(command, edge));
handleDesktop('video:control', (_event, command, data) => videoView.control(command, data));
handleDesktop('config:load', () => readConfig());
handleDesktop('config:notice', () => configStore.notice());
handleDesktop('config:save', (_event, value) => saveConfig(value));
handleDesktop('system:info', () => ({ platform: process.platform, arch: process.arch, version: app.getVersion(), userData: app.getPath('userData') }));
handleDesktop('dialog:files', async (_event, options = {}) => {
  const result = await dialog.showOpenDialog(mainWindow, { properties: ['openFile', ...(options.multiple ? ['multiSelections'] : [])], filters: options.filters || [] });
  return result.canceled ? [] : result.filePaths;
});
handleDesktop('dialog:folder', async () => {
  const result = await dialog.showOpenDialog(mainWindow, { properties: ['openDirectory', 'createDirectory'] });
  return result.canceled ? null : result.filePaths[0];
});
handleDesktop('storage:info', () => storage);
handleDesktop('storage:choose', async (_event, disable) => {
  try {
    let directory = '';
    if (disable !== true) {
      const result = await dialog.showOpenDialog(mainWindow, {
        title: '选择本地收纳目录', buttonLabel: '使用此文件夹', properties: ['openDirectory', 'createDirectory']
      });
      if (result.canceled || !result.filePaths[0]) return { canceled: true };
      directory = await checkDirectory(result.filePaths[0]);
    }
    safeWrite(storageFile(), { directory });
    storage = { directory };
    return storage;
  } catch (error) { return { error: '无法设置收纳目录，' + storageError(error) }; }
});
handleDesktop('storage:prepare', async (_event, source) => {
  if (storage.error) return { error: storage.error };
  try { return await preparePath(source, storage.directory); }
  catch (error) { return { error: storageError(error) }; }
});
handleDesktop('storage:repair', async (_event, oldRoot,newRoot,items)=>{
  try {return {ok:true,rows:await repairCandidates(oldRoot,newRoot,items)};}catch(e){return {ok:false,error:e.message};}
});
handleDesktop('item:icon', async (_event, target) => {
  if (typeof target !== 'string' || !path.isAbsolute(target) || target.startsWith('\\\\')) return '';
  try {
    const icon = await app.getFileIcon(target, { size: 'large' });
    return icon.isEmpty() ? '' : icon.toDataURL();
  } catch { return ''; }
});
handleDesktop('item:open', async (_event, item) => {
  if (!item || typeof item !== 'object') return { ok: false, error: '项目数据无效' };
  if (item.type === 'url') {
    try { const url = new URL(item.target); if (!['http:', 'https:'].includes(url.protocol)) return { ok: false, error: '仅允许打开 http 或 https 网址' }; await shell.openExternal(url.toString()); return { ok: true }; } catch { return { ok: false, error: '网址格式无效' }; }
  }
  if (item.type === 'internal') { if (mainWindow) mainWindow.webContents.send('internal:open', item.internal || item.id); return { ok: true }; }
  const target = path.resolve(String(item.target || ''));
  if (!target || !fs.existsSync(target)) return { ok: false, missing: true, error: '路径不存在或已移动' };
  const result = await shell.openPath(target);
  return result ? { ok: false, error: result } : { ok: true };
});
handleDesktop('item:reveal', async (_event, target) => {
  const resolved = path.resolve(String(target || ''));
  if (!fs.existsSync(resolved)) return { ok: false, error: '路径不存在' };
  shell.showItemInFolder(resolved); return { ok: true };
});
handleDesktop('path:exists', async (_event, target) => { if (typeof target !== 'string' || !path.isAbsolute(target)) return false; try { await fs.promises.access(target); return true; } catch { return false; } });
handleDesktop('path:kind', (_event, target) => {
  try {
    const resolved = path.resolve(String(target || ''));
    if (!resolved || !fs.existsSync(resolved)) return { exists: false, kind: 'missing' };
    return { exists: true, kind: fs.statSync(resolved).isDirectory() ? 'folder' : 'file' };
  } catch { return { exists: false, kind: 'missing' }; }
});
handleDesktop('config:export', async (_event, config) => {
  const result = await dialog.showSaveDialog(mainWindow, { defaultPath: '摸鱼神器-桌面配置.json', filters: [{ name: '桌面配置', extensions: ['json'] }] });
  if (result.canceled || !result.filePath) return { ok: false, canceled: true };
  try { safeWrite(result.filePath, mergeConfig(config)); return { ok: true, path: result.filePath }; } catch (error) { return { ok: false, error: error.message }; }
});
handleDesktop('config:import', async () => {
  const result = await dialog.showOpenDialog(mainWindow, { properties: ['openFile'], filters: [{ name: '桌面配置', extensions: ['json'] }] });
  if (result.canceled || !result.filePaths[0]) return { ok: false, canceled: true };
  try { const value = validateConfig(JSON.parse(fs.readFileSync(result.filePaths[0], 'utf8')), true); return { ok: true, config: mergeConfig(value) }; } catch (error) { return { ok: false, error: '拒绝导入：' + error.message }; }
});
handleDesktop('config:snapshot', (_event, value) => {
  try { return {ok:true, id:configStore.snapshot(mergeConfig(validateConfig(value)))}; } catch(e) { return {ok:false,error:e.message}; }
});
handleDesktop('config:list', () => configStore.list());
handleDesktop('config:preview', (_event,id) => {
  try { return {ok:true,config:configStore.preview(id)}; } catch(e) { return {ok:false,error:e.message}; }
});
handleDesktop('config:replace', (_event,current,next) => {
  try { const config=configStore.replace(current,next); setTray(config.settings.trayEnabled!==false); return {ok:true,config}; } catch(e) { return {ok:false,error:e.message}; }
});
handleDesktop('app:reload', () => { if (mainWindow) mainWindow.reload(); return { ok: true }; });
handleDesktop('app:quit', () => { if (mainWindow) { mainWindow.__allowClose = true; mainWindow.close(); } app.quit(); return { ok: true }; });
handleDesktop('window:toggle-fullscreen', () => { if (mainWindow) mainWindow.setFullScreen(!mainWindow.isFullScreen()); return mainWindow ? mainWindow.isFullScreen() : false; });

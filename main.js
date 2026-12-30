const { app, BrowserWindow, ipcMain, dialog, shell, screen } = require('electron');
const path = require('path');
const fs = require('fs');

let mainWindow;
const isDev = process.argv.includes('--dev');
const defaultConfig = {
  version: 1,
  items: [],
  folders: [],
  dock: { visible: true, position: 'bottom', height: 68, opacity: 0.86, radius: 20, blur: 22, color: '#111827', pinned: [] },
  desktop: { mode: 'desktop', layout: 'grid', iconSize: 74, showLabels: true, locked: false, page: 0, pages: 1 },
  background: { type: 'gradient', color: '#111827', color2: '#312e81', image: '', fit: 'cover', blur: 0, opacity: 1, overlay: 0.12, themeName: '夜幕紫' },
  widgets: [
    { id: 'clock', type: 'clock', x: 28, y: 26, w: 260, h: 116, visible: true, opacity: 0.86 },
    { id: 'todo', type: 'todo', x: 28, y: 158, w: 260, h: 235, visible: true, opacity: 0.86 },
    { id: 'note', type: 'note', x: 304, y: 26, w: 260, h: 205, visible: true, opacity: 0.86 },
    { id: 'calendar', type: 'calendar', x: 580, y: 26, w: 245, h: 175, visible: true, opacity: 0.86 },
    { id: 'recent', type: 'recent', x: 580, y: 215, w: 245, h: 210, visible: true, opacity: 0.86 },
    { id: 'system', type: 'system', x: 850, y: 26, w: 245, h: 175, visible: false, opacity: 0.86 }
  ],
  todos: [],
  note: '',
  recent: [],
  settings: { theme: 'dark', confirmDelete: true }
};

function dataFile() { return path.join(app.getPath('userData'), 'desktop-config.json'); }
function backupFile() { return path.join(app.getPath('userData'), 'desktop-config.backup.json'); }
function clone(value) { return JSON.parse(JSON.stringify(value)); }
function mergeConfig(input) {
  const source = input && typeof input === 'object' ? input : {};
  const result = clone(defaultConfig);
  for (const key of Object.keys(result)) {
    if (source[key] !== undefined) {
      if (result[key] && typeof result[key] === 'object' && !Array.isArray(result[key]) && source[key] && typeof source[key] === 'object' && !Array.isArray(source[key])) {
        result[key] = { ...result[key], ...source[key] };
      } else result[key] = source[key];
    }
  }
  return result;
}
function safeWrite(file, value) {
  const dir = path.dirname(file);
  fs.mkdirSync(dir, { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(value, null, 2), 'utf8');
  try { fs.renameSync(tmp, file); } catch { fs.copyFileSync(tmp, file); fs.unlinkSync(tmp); }
}
function readConfig() {
  try {
    if (!fs.existsSync(dataFile())) { safeWrite(dataFile(), defaultConfig); return clone(defaultConfig); }
    const value = JSON.parse(fs.readFileSync(dataFile(), 'utf8'));
    return mergeConfig(value);
  } catch (error) {
    try { if (fs.existsSync(dataFile())) fs.copyFileSync(dataFile(), backupFile()); } catch {}
    safeWrite(dataFile(), defaultConfig);
    return clone(defaultConfig);
  }
}
function saveConfig(value) {
  const safe = mergeConfig(value);
  try {
    if (fs.existsSync(dataFile())) fs.copyFileSync(dataFile(), backupFile());
    safeWrite(dataFile(), safe);
    return { ok: true };
  } catch (error) { return { ok: false, error: error.message }; }
}
function displayBounds() {
  const display = screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
  return display.workArea;
}
function createWindow() {
  const workArea = displayBounds();
  mainWindow = new BrowserWindow({
    x: workArea.x, y: workArea.y, width: workArea.width, height: workArea.height,
    minWidth: 760, minHeight: 520, frame: false, titleBarStyle: 'hidden',
    autoHideMenuBar: true, skipTaskbar: true, show: false, backgroundColor: '#111827',
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: false }
  });
  mainWindow.setMenu(null);
  mainWindow.loadFile(path.join(__dirname, 'src/index.html'));
  mainWindow.once('ready-to-show', () => mainWindow.show());
  mainWindow.webContents.on('before-input-event', (event, input) => {
    if ((input.key === 'F4' && input.alt) || (input.key === 'w' && (input.control || input.meta))) {
      event.preventDefault();
      mainWindow.webContents.send('app:notice', '已拦截关闭快捷键，请从底部菜单栏右键选择“退出软件”');
    }
  });
  mainWindow.on('close', (event) => {
    if (!mainWindow.__allowClose) { event.preventDefault(); mainWindow.webContents.send('app:request-save'); }
  });
  mainWindow.on('closed', () => { mainWindow = null; });
  if (isDev) mainWindow.webContents.openDevTools({ mode: 'detach' });
}

app.whenReady().then(() => {
  createWindow();
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
});
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });

ipcMain.handle('config:load', () => readConfig());
ipcMain.handle('config:save', (_event, value) => saveConfig(value));
ipcMain.handle('system:info', () => ({ platform: process.platform, arch: process.arch, version: app.getVersion(), userData: app.getPath('userData') }));
ipcMain.handle('dialog:files', async (_event, options = {}) => {
  const result = await dialog.showOpenDialog(mainWindow, { properties: ['openFile', ...(options.multiple ? ['multiSelections'] : [])], filters: options.filters || [] });
  return result.canceled ? [] : result.filePaths;
});
ipcMain.handle('dialog:folder', async () => {
  const result = await dialog.showOpenDialog(mainWindow, { properties: ['openDirectory', 'createDirectory'] });
  return result.canceled ? null : result.filePaths[0];
});
ipcMain.handle('dialog:image', async () => {
  const result = await dialog.showOpenDialog(mainWindow, { properties: ['openFile'], filters: [{ name: '图片', extensions: ['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp'] }] });
  return result.canceled ? null : result.filePaths[0];
});
ipcMain.handle('item:open', async (_event, item) => {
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
ipcMain.handle('item:reveal', async (_event, target) => {
  const resolved = path.resolve(String(target || ''));
  if (!fs.existsSync(resolved)) return { ok: false, error: '路径不存在' };
  shell.showItemInFolder(resolved); return { ok: true };
});
ipcMain.handle('path:exists', (_event, target) => Boolean(target && fs.existsSync(path.resolve(String(target)))));
ipcMain.handle('path:kind', (_event, target) => {
  try {
    const resolved = path.resolve(String(target || ''));
    if (!resolved || !fs.existsSync(resolved)) return { exists: false, kind: 'missing' };
    return { exists: true, kind: fs.statSync(resolved).isDirectory() ? 'folder' : 'file' };
  } catch { return { exists: false, kind: 'missing' }; }
});
ipcMain.handle('config:export', async (_event, config) => {
  const result = await dialog.showSaveDialog(mainWindow, { defaultPath: '摸鱼神器-桌面配置.json', filters: [{ name: '桌面配置', extensions: ['json'] }] });
  if (result.canceled || !result.filePath) return { ok: false, canceled: true };
  try { safeWrite(result.filePath, mergeConfig(config)); return { ok: true, path: result.filePath }; } catch (error) { return { ok: false, error: error.message }; }
});
ipcMain.handle('config:import', async () => {
  const result = await dialog.showOpenDialog(mainWindow, { properties: ['openFile'], filters: [{ name: '桌面配置', extensions: ['json'] }] });
  if (result.canceled || !result.filePaths[0]) return { ok: false, canceled: true };
  try { const value = JSON.parse(fs.readFileSync(result.filePaths[0], 'utf8')); return { ok: true, config: mergeConfig(value) }; } catch (error) { return { ok: false, error: '配置文件无法读取' }; }
});
ipcMain.handle('app:reload', () => { if (mainWindow) mainWindow.reload(); return { ok: true }; });
ipcMain.handle('app:quit', () => { if (mainWindow) { mainWindow.__allowClose = true; mainWindow.close(); } app.quit(); return { ok: true }; });
ipcMain.handle('window:toggle-fullscreen', () => { if (mainWindow) mainWindow.setFullScreen(!mainWindow.isFullScreen()); return mainWindow ? mainWindow.isFullScreen() : false; });

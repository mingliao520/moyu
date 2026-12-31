const { app, BrowserWindow, ipcMain, dialog, shell, screen, Tray, Menu, nativeImage } = require('electron');
const path = require('path');
const fs = require('fs');
const { createConfigStore, validateConfig, atomicWrite } = require('./src/config-store');
const { createSceneService, safeName } = require('./src/scenes');
const { createShellMetadata, openLocalItem } = require('./src/windows-shell');
const shellMetadata=createShellMetadata({app});
const popupStyles = require('./src/popup');
const { checkDirectory, preparePath, storageError, repairCandidates } = require('./src/storage');
const { pathToFileURL } = require('node:url');
const {normalizeNotes,applyNotes}=require('./src/notes-model');
const {createNoteWindows}=require('./src/note-windows');
const { createNativeAppView } = require('./src/native-app-view');
const { createVideoView } = require('./src/video-view');
const { minimumSize, windowOptions, createDesktopWindow } = require('./src/desktop-window');
const desktopURL = pathToFileURL(path.join(__dirname, 'src/index.html')).href;

let mainWindow;
let videoView;
let nativeAppView;
let noteWindows;
let nativeTransition=false;
let desktopWindow;
const isDev = process.argv.includes('--dev');
const launcherTypes = ['newFolder', 'todoLauncher', 'noteLauncher'];
const defaultConfig = {
  version: 3,
  items: [],
  folders: [],
  pinnedIds: [],
  desktop: { window: windowOptions(), mode: 'desktop', layout: 'grid', iconSize: 74, showLabels: true, locked: false, page: 0, pages: 1 },
  background: { type: 'twilight', color: '#111827', color2: '#312e81', image: '', gif: '', video: '', fit: 'cover', blur: 0, opacity: 1, overlay: 0, themeName: '暮色山湖' },
  widgets: ['clock', 'todo', 'note', 'calendar', 'recent', 'system', 'date', 'profile', 'search', 'add', ...launcherTypes, 'settings', 'favorites', 'video', 'customApp'].map(type => ({
    id: type, type, visible: !['date', 'system', 'favorites', 'video', 'customApp'].includes(type), opacity: .86
  })),
  todos: [],
  note: '',
  notes: [],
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
  return applyNotes(result,normalizeNotes(source.notes,result.note,result.widgets.find(w=>w.type==='note')));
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
let configStore, legacyStore, sceneService, activeScene=null, tray, initialConfig, sceneNotice='';
const sceneId=()=>activeScene?.id||'legacy';
function assertScene(id) {
  if(id!==undefined && id!==sceneId())throw Error('场景已切换，拒绝写入其他桌面');
  if(activeScene)sceneService.validate(storage.directory,activeScene);
}
function storageInfo() {
  return {...storage, activeDirectory:activeScene?.folder||storage.directory, sceneId:sceneId()};
}
function sceneInfo() {
  try {return {ok:true,root:storage.directory,active:activeScene,scenes:sceneService.list(storage.directory)};}
  catch(e){return {ok:false,root:storage.directory,active:activeScene,scenes:[],error:e.message};}
}
function readConfig() {
  if(activeScene) {
    const opened=sceneService.open(storage.directory,activeScene);
    configStore=opened.store;activeScene=opened.scene;sceneNotice=sceneNotice||opened.store.notice();
    return opened.config;
  }
  return legacyStore.recover();
}
async function activateScene(id) {
  if(id===sceneId())return {ok:true,config:noteWindows.merge(readConfig()),scene:sceneInfo(),storage:storageInfo(),notice:sceneNotice};
  let opened;
  if(id==='legacy') opened={scene:null,store:legacyStore,config:legacyStore.recover()};
  else {
    const next=sceneService.list(storage.directory).find(s=>s.id===id);
    if(!next)throw Error('场景不存在或目录未连接');
    opened=sceneService.open(storage.directory,next);
  }
  // Do not change the active writer until the target is readable and the
  // selection is persisted successfully.
  nativeTransition=true;
  try{await nativeAppView?.release();await noteWindows?.suspend();sceneService.select(storage.directory,opened.scene);}
  catch(e){noteWindows?.resume();throw e;}finally{nativeTransition=false;}
  configStore=opened.store;activeScene=opened.scene;sceneNotice=opened.store.notice();
  noteWindows?.reset(opened.config,id);
  setTray(opened.config.settings?.trayEnabled!==false);
  return {ok:true,config:opened.config,scene:sceneInfo(),storage:storageInfo(),notice:sceneNotice};
}
function saveConfig(value,id) {
  try {assertScene(id);configStore.save(noteWindows?.merge(value)||value);setTray(value.settings?.trayEnabled!==false);return {ok:true};}
  catch(error){return {ok:false,error:error.message};}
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
      {label:'新建快速笔记',click:()=>{summon();mainWindow?.webContents.send('tray:action','new-note');}},
      {label:'管理快速笔记',click:()=>{summon();mainWindow?.webContents.send('tray:action','notes');}},
      {label:'切换桌面场景',click:()=>{summon();mainWindow?.webContents.send('tray:action','scenes');}},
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
  nativeAppView = createNativeAppView(mainWindow);
  noteWindows ||= createNoteWindows({BrowserWindow,screen,ipcMain,dialog,shell,
    getDesktop:()=>mainWindow,assertScene,
    notify:message=>mainWindow?.webContents.send('app:notice',message),
    send:state=>mainWindow?.webContents.send('notes:state',state),
    persist:(id,rows,enabled)=>{assertScene(id);const c=configStore.recover();c.widgets.find(w=>w.type==='note').visible=enabled;configStore.save(applyNotes(c,rows));}
  });
  noteWindows.reset(initialConfig,sceneId());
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
  legacyStore=createConfigStore(app.getPath('userData'),defaultConfig,mergeConfig);
  configStore=legacyStore;
  sceneService=createSceneService(app.getPath('userData'),defaultConfig,mergeConfig);
  storage=readStorage();
  try {
    const selected=sceneService.selected(storage.directory);
    if(selected) {const opened=sceneService.open(storage.directory,selected);configStore=opened.store;activeScene=opened.scene;sceneNotice=opened.store.notice();}
  } catch(e){sceneNotice='场景目录暂不可用，已打开兼容桌面，原场景文件没有修改：'+e.message;}
  try{initialConfig=readConfig();}catch(e){activeScene=null;configStore=legacyStore;sceneNotice='场景配置无法读取，已打开兼容桌面：'+e.message;initialConfig=legacyStore.recover();}
  createWindow();
  setTray(initialConfig.settings.trayEnabled !== false);
  const fitWindow = () => {desktopWindow.fit();noteWindows?.fitAll();};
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
handleDesktop('native-app:control', async (_event,command,data,id)=>{try{assertScene(id);if(nativeTransition&&['attach','list'].includes(command))throw Error('正在切换或退出桌面');return await nativeAppView.control(command,data);}catch(e){return {ok:false,error:e.message};}});
handleDesktop('video:control', (_event, command, data) => videoView.control(command, data));
handleDesktop('notes:control', async (_event,command,data,id)=>{try{return await noteWindows.desktop(command,data,id);}catch(e){return {ok:false,error:e.message};}});
handleDesktop('config:load', () => noteWindows?.merge(readConfig())||readConfig());
handleDesktop('config:notice', () => sceneNotice||configStore.notice());
handleDesktop('config:save', (_event,value,id) => saveConfig(value,id));
handleDesktop('scene:info',()=>sceneInfo());
handleDesktop('scene:switch',async (_event,id,from)=>{try{assertScene(from);return await activateScene(id);}catch(e){return {ok:false,error:e.message};}});
handleDesktop('scene:create',async (_event,options,from,current)=>{
  try {assertScene(from);if(!storage.directory)throw Error('请先设置本地收纳目录');
    const name=safeName(options?.name);
    let existingFolder;
    if(options?.attach){const p=await dialog.showOpenDialog(mainWindow,{title:'选择收纳目录中的现有子文件夹',defaultPath:storage.directory,properties:['openDirectory']});if(p.canceled||!p.filePaths[0])return {ok:false,canceled:true};existingFolder=p.filePaths[0];}
    assertScene(from);
    sceneService.ensureDefault(storage.directory,mergeConfig(validateConfig(noteWindows?.merge(current)||current)),name);
    const created=sceneService.create(storage.directory,name,options?.template,current.desktop?.window,existingFolder);
    return await activateScene(created.id);
  }catch(e){return {ok:false,error:e.message};}
});
handleDesktop('scene:rename',(_event,id,name)=>{try{const target=sceneService.list(storage.directory).find(s=>s.id===id);if(!target)throw Error('场景不存在');const renamed=sceneService.rename(storage.directory,target,name);if(activeScene?.id===id)activeScene=renamed;return sceneInfo();}catch(e){return {ok:false,error:e.message};}});
handleDesktop('scene:open-folder',async (_event,id)=>{try{const target=sceneService.list(storage.directory).find(s=>s.id===id);if(!target)throw Error('场景不存在');sceneService.validate(storage.directory,target);const error=await shell.openPath(target.folder);return error?{ok:false,error}:{ok:true};}catch(e){return {ok:false,error:e.message};}});
handleDesktop('scene:scan',async (_event,id)=>{try{assertScene(id);if(!activeScene)return {ok:true,scan:null};return {ok:true,scan:await sceneService.scan(storage.directory,activeScene)};}catch(e){return {ok:false,error:e.message};}});
handleDesktop('scene:wallpaper',async (_event,source,id)=>{try{assertScene(id);if(!activeScene)return {ok:true,target:source};return {ok:true,...await sceneService.collectWallpaper(storage.directory,activeScene,source)};}catch(e){return {ok:false,error:e.message};}});
handleDesktop('system:info', () => ({ platform: process.platform, arch: process.arch, version: app.getVersion(), userData: app.getPath('userData') }));
handleDesktop('dialog:files', async (_event, options = {}) => {
  const result = await dialog.showOpenDialog(mainWindow, { properties: ['openFile', ...(options.multiple ? ['multiSelections'] : [])], filters: options.filters || [] });
  return result.canceled ? [] : result.filePaths;
});
handleDesktop('dialog:folder', async () => {
  const result = await dialog.showOpenDialog(mainWindow, { properties: ['openDirectory', 'createDirectory'] });
  return result.canceled ? null : result.filePaths[0];
});
handleDesktop('storage:info', () => storageInfo());
handleDesktop('storage:choose', async (_event, disable) => {
  try {
    if(activeScene)throw Error('请先保存并返回兼容桌面，再更换或停用本地收纳根目录');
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
    return storageInfo();
  } catch (error) { return { error: '无法设置收纳目录，' + storageError(error) }; }
});
handleDesktop('storage:prepare', async (_event, source, id) => {
  if (storage.error) return { error: storage.error };
  try {assertScene(id);const result=await preparePath(source,activeScene?.folder||storage.directory);if(activeScene&&path.relative(activeScene.folder,path.dirname(result.target))==='')result.sceneFile=path.basename(result.target);return result;}
  catch (error) { return { error: storageError(error) }; }
});
handleDesktop('storage:repair', async (_event, oldRoot,newRoot,items)=>{
  try {return {ok:true,rows:await repairCandidates(oldRoot,newRoot,items)};}catch(e){return {ok:false,error:e.message};}
});
handleDesktop('item:metadata', (_event,target)=>shellMetadata.describe(target));
handleDesktop('item:icon', async (_event,target)=>(await shellMetadata.describe(target)).icon);
handleDesktop('item:open', async (_event, item) => {
  if (!item || typeof item !== 'object') return { ok: false, error: '项目数据无效' };
  if (item.type === 'url') {
    try { const url = new URL(item.target); if (!['http:', 'https:'].includes(url.protocol)) return { ok: false, error: '仅允许打开 http 或 https 网址' }; await shell.openExternal(url.toString()); return { ok: true }; } catch { return { ok: false, error: '网址格式无效' }; }
  }
  if (item.type === 'internal') { if (mainWindow) mainWindow.webContents.send('internal:open', item.internal || item.id); return { ok: true }; }
  return openLocalItem(item.target,shell);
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
  const snapshot=mergeConfig(noteWindows?.merge(config)||config);
  const result = await dialog.showSaveDialog(mainWindow, { defaultPath: '摸鱼神器-桌面配置.json', filters: [{ name: '桌面配置', extensions: ['json'] }] });
  if (result.canceled || !result.filePath) return { ok: false, canceled: true };
  try { safeWrite(result.filePath,snapshot); return { ok: true, path: result.filePath }; } catch (error) { return { ok: false, error: error.message }; }
});
handleDesktop('config:import', async () => {
  const result = await dialog.showOpenDialog(mainWindow, { properties: ['openFile'], filters: [{ name: '桌面配置', extensions: ['json'] }] });
  if (result.canceled || !result.filePaths[0]) return { ok: false, canceled: true };
  try { const value = validateConfig(JSON.parse(fs.readFileSync(result.filePaths[0], 'utf8')), true); return { ok: true, config: mergeConfig(value) }; } catch (error) { return { ok: false, error: '拒绝导入：' + error.message }; }
});
handleDesktop('config:snapshot', (_event, value) => {
  try { assertScene();return {ok:true, id:configStore.snapshot(mergeConfig(validateConfig(noteWindows?.merge(value)||value)))}; } catch(e) { return {ok:false,error:e.message}; }
});
handleDesktop('config:list', () => {assertScene();return configStore.list();});
handleDesktop('config:preview', (_event,id) => {
  try { assertScene();return {ok:true,config:configStore.preview(id)}; } catch(e) { return {ok:false,error:e.message}; }
});
handleDesktop('config:replace', async (_event,current,next) => {
  try { assertScene();nativeTransition=true;await nativeAppView?.release();await noteWindows.suspend();const config=configStore.replace(noteWindows.merge(current),next);noteWindows.reset(config,sceneId());setTray(config.settings.trayEnabled!==false);return {ok:true,config}; } catch(e) {noteWindows?.resume();return {ok:false,error:e.message};}finally{nativeTransition=false;}
});
handleDesktop('app:reload', async () => { try{nativeTransition=true;await nativeAppView?.release();await noteWindows.suspend();noteWindows.reset(readConfig(),sceneId());if (mainWindow) mainWindow.reload();return {ok:true};}catch(e){noteWindows?.resume();return {ok:false,error:e.message};}finally{nativeTransition=false;} });
handleDesktop('app:quit', async () => { try{nativeTransition=true;await noteWindows.suspend();await nativeAppView?.dispose();if (mainWindow) { mainWindow.__allowClose = true; mainWindow.close(); } app.quit();return {ok:true};}catch(e){noteWindows?.resume();return {ok:false,error:e.message};}finally{nativeTransition=false;} });
handleDesktop('window:toggle-fullscreen', () => { if (mainWindow) mainWindow.setFullScreen(!mainWindow.isFullScreen()); return mainWindow ? mainWindow.isFullScreen() : false; });

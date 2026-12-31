const { contextBridge, ipcRenderer, webUtils } = require('electron');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { canCollect, withinFolder } = require('./src/storage');
contextBridge.exposeInMainWorld('moyu', {
  configureWindow: (options) => ipcRenderer.invoke('window:configure', options),
  dragWindow: (command, edge) => ipcRenderer.invoke('window:drag', command, edge),
  onWindowChanged: (callback) => ipcRenderer.on('window:changed', (_event, options) => callback(options)),
  videoControl: (command, data) => ipcRenderer.invoke('video:control', command, data),
  onVideoState: (callback) => ipcRenderer.on('video:state', (_event, state) => callback(state)),
  configNotice: () => ipcRenderer.invoke('config:notice'),
  snapshotConfig: config => ipcRenderer.invoke('config:snapshot', config),
  listBackups: () => ipcRenderer.invoke('config:list'),
  previewBackup: id => ipcRenderer.invoke('config:preview', id),
  replaceConfig: (current,next) => ipcRenderer.invoke('config:replace',current,next),
  onTrayAction: callback => ipcRenderer.on('tray:action',(_event, action)=>callback(action)),
  loadConfig: () => ipcRenderer.invoke('config:load'),
  saveConfig: (config,id) => ipcRenderer.invoke('config:save',config,id),
  sceneInfo:()=>ipcRenderer.invoke('scene:info'),
  switchScene:(id,from)=>ipcRenderer.invoke('scene:switch',id,from),
  createScene:(options,from,current)=>ipcRenderer.invoke('scene:create',options,from,current),
  renameScene:(id,name)=>ipcRenderer.invoke('scene:rename',id,name),
  openSceneFolder:id=>ipcRenderer.invoke('scene:open-folder',id),
  scanScene:id=>ipcRenderer.invoke('scene:scan',id),
  sceneWallpaper:(source,id)=>ipcRenderer.invoke('scene:wallpaper',source,id),
  systemInfo: () => ipcRenderer.invoke('system:info'),
  chooseFiles: (options) => ipcRenderer.invoke('dialog:files', options),
  storageInfo: () => ipcRenderer.invoke('storage:info'),
  chooseStorage: () => ipcRenderer.invoke('storage:choose', false),
  disableStorage: () => ipcRenderer.invoke('storage:choose', true),
  canCollect: (source, directory) => canCollect(source) && !withinFolder(directory, source),
  repairCandidates:(oldRoot,newRoot,items)=>ipcRenderer.invoke('storage:repair',oldRoot,newRoot,items),
  preparePath: (source,id) => ipcRenderer.invoke('storage:prepare',source,id),
  chooseFolder: () => ipcRenderer.invoke('dialog:folder'),
  wallpaperURL: (file) => {
    if (typeof file !== 'string' || !path.isAbsolute(file) || /^[\\/]{2}/.test(file)) return '';
    return pathToFileURL(file).href;
  },
  filePath: (file) => webUtils.getPathForFile(file),
  fileMetadata: (target) => ipcRenderer.invoke('item:metadata', target),
  fileIcon: (target) => ipcRenderer.invoke('item:icon', target),
  openItem: (item) => ipcRenderer.invoke('item:open', item),
  revealItem: (target) => ipcRenderer.invoke('item:reveal', target),
  pathExists: (target) => ipcRenderer.invoke('path:exists', target),
  pathKind: (target) => ipcRenderer.invoke('path:kind', target),
  exportConfig: (config) => ipcRenderer.invoke('config:export', config),
  importConfig: () => ipcRenderer.invoke('config:import'),
  reload: () => ipcRenderer.invoke('app:reload'),
  quit: () => ipcRenderer.invoke('app:quit'),
  toggleFullscreen: () => ipcRenderer.invoke('window:toggle-fullscreen'),
  onNotice: (callback) => ipcRenderer.on('app:notice', (_event, message) => callback(message)),
  onRequestSave: (callback) => ipcRenderer.on('app:request-save', callback),
  onInternalOpen: (callback) => ipcRenderer.on('internal:open', (_event, id) => callback(id))
});

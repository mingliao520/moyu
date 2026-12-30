const { contextBridge, ipcRenderer, webUtils } = require('electron');
contextBridge.exposeInMainWorld('moyu', {
  loadConfig: () => ipcRenderer.invoke('config:load'),
  saveConfig: (config) => ipcRenderer.invoke('config:save', config),
  systemInfo: () => ipcRenderer.invoke('system:info'),
  chooseFiles: (options) => ipcRenderer.invoke('dialog:files', options),
  chooseFolder: () => ipcRenderer.invoke('dialog:folder'),
  chooseImage: () => ipcRenderer.invoke('dialog:image'),
  filePath: (file) => webUtils.getPathForFile(file),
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

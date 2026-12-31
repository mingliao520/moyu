const {contextBridge,ipcRenderer}=require('electron');
contextBridge.exposeInMainWorld('noteAPI',{
  control:(command,data)=>ipcRenderer.invoke('note:control',command,data),
  onSaveError:callback=>ipcRenderer.on('note:save-error',(_e,message)=>callback(message)),
  onState:callback=>ipcRenderer.on('note:state',(_e,state)=>callback(state)),
  onNativeState:callback=>ipcRenderer.on('native-app:state',(_e,state)=>callback(state))
});

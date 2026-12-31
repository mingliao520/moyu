// Independent top-level windows: no parent HWND or shared always-on-top state.
const path=require('node:path');
const fs=require('node:fs');
const {pathToFileURL}=require('node:url');
const {randomUUID}=require('node:crypto');
const {PRIMARY,normalizeNotes,applyNotes,fitBounds,isOneNote}=require('./notes-model');
const {createNativeAppView}=require('./native-app-view');
const noteURL=pathToFileURL(path.join(__dirname,'note.html')).href;
function createNoteWindows({BrowserWindow,screen,ipcMain,dialog,shell,notify,persist,send,getDesktop,assertScene}){
  let notes=[],scene=null,enabled=false,theme='dark',suspended=true,timer,queue=Promise.resolve();
  const windows=new Map();
  const copy=()=>applyNotes({},notes).notes;
  function publish(){send({scene,notes:copy(),enabled});}
  function flush(){
    clearTimeout(timer);timer=null;
    if(scene===null)return;
    try{assertScene(scene);persist(scene,copy(),enabled);for(const r of windows.values())if(!r.win.isDestroyed())r.win.webContents.send('note:save-error','');}
    catch(e){for(const r of windows.values())if(!r.win.isDestroyed())r.win.webContents.send('note:save-error','笔记保存失败：'+e.message);throw e;}
  }
  function changed(immediate=false){
    publish();
    clearTimeout(timer);
    if(immediate)flush();
    else timer=setTimeout(()=>{try{flush();}catch(e){notify('笔记保存失败：'+e.message);}},180);
  }
  function serialize(fn){
    const next=queue.then(fn);queue=next.catch(()=>{});
    return next;
  }
  function check(id){assertScene(id);if(suspended||id!==scene)throw Error('场景正在切换');}
  function sendNote(record){
    if(!record.win.isDestroyed())record.win.webContents.send('note:state',{note:{...record.note},theme,supported:process.platform==='win32'});
  }
  function fit(note,index){
    const b=note.bounds;
    const area=b?screen.getDisplayMatching(b).workArea:screen.getDisplayMatching(getDesktop().getBounds()).workArea;
    return fitBounds(b,area,index,note.kind);
  }
  function openWindow(note,focus=false){
    const old=windows.get(note.id);
    if(old&&!old.win.isDestroyed()){
      if(focus){if(old.win.isMinimized())old.win.restore();old.win.show();old.win.focus();}
      return;
    }
    const b=fit(note,notes.indexOf(note));
    note.bounds=b;
    const win=new BrowserWindow({...b,minWidth:Math.min(220,b.width),minHeight:Math.min(140,b.height),
      frame:false,show:false,skipTaskbar:true,resizable:true,maximizable:false,minimizable:false,
      alwaysOnTop:note.pinned,backgroundColor:theme==='light'?'#f7f7f7':'#20232a',
      webPreferences:{preload:path.join(__dirname,'note-preload.js'),contextIsolation:true,nodeIntegration:false,sandbox:true}});
    const record={win,note,scene,closing:false,native:note.kind==='onenote'?createNativeAppView(win,{allowWindow:isOneNote}):null};
    windows.set(note.id,record);
    win.setMenu(null);
    win.webContents.on('will-navigate',e=>e.preventDefault());
    win.webContents.setWindowOpenHandler(()=>({action:'deny'}));
    win.webContents.on('did-finish-load',()=>sendNote(record));
    win.once('ready-to-show',()=>{if(!record.closing&&windows.get(note.id)===record){if(focus)win.show();else win.showInactive();}});
    const updateBounds=()=>{if(!record.closing&&scene===record.scene){note.bounds=win.getBounds();changed();}};
    win.on('move',updateBounds);win.on('resize',updateBounds);
    win.on('close',e=>{if(record.closing)return;e.preventDefault();serialize(()=>closeNote(record)).catch(e=>notify('关闭笔记失败：'+e.message));});
    win.on('closed',()=>{if(windows.get(note.id)===record)windows.delete(note.id);});
    win.loadURL(noteURL);
  }
  async function destroyRecord(record){
    record.closing=true;
    try{
      if(record.native)await record.native.dispose();
      if(!record.win.isDestroyed())record.win.destroy();
    }catch(e){record.closing=false;throw e;}
  }
  async function closeNote(record){
    check(record.scene);
    if(windows.get(record.note.id)!==record)return;
    flush(); // Never close an unsaved note if the scene directory is unavailable.
    await destroyRecord(record);
    record.note.open=false;changed(true);
  }
  async function closeAll(){for(const record of [...windows.values()])await destroyRecord(record);}
  function reset(config,id){
    scene=id;notes=normalizeNotes(config.notes,config.note,config.widgets.find(w=>w.type==='note'));
    enabled=config.widgets.find(w=>w.type==='note')?.visible!==false;theme=config.settings?.theme||'dark';suspended=false;publish();
  }
  async function suspend(){
    return serialize(async()=>{
      suspended=true;
      try{flush();await closeAll();}catch(e){suspended=false;if(enabled)for(const note of notes.filter(n=>n.open))openWindow(note);throw e;}
    });
  }
  function resume(){suspended=false;if(enabled)for(const note of notes.filter(n=>n.open))openWindow(note);}
  function merge(config){
    if(scene===null)return config;
    const next=applyNotes(config,notes);
    if(Array.isArray(next.widgets))next.widgets=next.widgets.map(w=>w.type==='note'?{...w,visible:enabled}:w);
    return next;
  }
  async function desktop(command,data,id){
    return serialize(async()=>{
      check(id);
      if(command==='sync'){
        const requested=data?.enabled===true,visibilityChanged=requested!==enabled;
        if(!requested&&enabled)await closeAll();
        if(requested&&!enabled&&!notes.some(n=>n.open))notes.find(n=>n.id===PRIMARY).open=true;
        enabled=requested;theme=data?.theme==='light'?'light':'dark';
        if(enabled)for(const note of notes.filter(n=>n.open))openWindow(note);
        for(const record of windows.values())sendNote(record);
        if(visibilityChanged)changed(true);else publish();return {ok:true,notes:copy(),enabled};
      }
      if(command==='list')return {ok:true,notes:copy(),enabled};
      let note;
      if(command==='primary')note=notes.find(n=>n.id===PRIMARY);
      if(command==='open')note=notes.find(n=>n.id===data?.id);
      if(command==='launch')note=notes.find(n=>n.kind==='text'&&!n.open);
      if(command==='onenote')note=notes.find(n=>n.kind==='onenote');
      if(command==='delete'){
        note=notes.find(n=>n.id===data?.id);
        if(!note||note.id===PRIMARY)throw Error('原有笔记不可删除，请关闭或清空内容');
        if(windows.has(note.id))await destroyRecord(windows.get(note.id));
        notes=notes.filter(n=>n!==note);changed(true);return {ok:true,notes:copy(),enabled};
      }
      if(!['primary','open','launch','new','onenote'].includes(command))throw Error('未知笔记操作');
      if(command==='open'&&!note)throw Error('笔记不存在');
      if(!note){note={id:randomUUID(),kind:command==='onenote'?'onenote':'text',text:'',open:true,pinned:false};notes.push(note);}
      enabled=true;note.open=true;openWindow(note,true);changed(true);return {ok:true,notes:copy(),enabled};
    });
  }
  function authorized(event){
    const record=[...windows.values()].find(r=>!r.closing&&!r.win.isDestroyed()&&r.win.webContents===event.sender);
    if(!record||event.senderFrame!==event.sender.mainFrame||event.senderFrame.url!==noteURL)throw Error('仅本地笔记窗口可调用');
    check(record.scene);return record;
  }
  ipcMain.handle('note:control',async(event,command,data)=>{
    try{
      const record=authorized(event),note=record.note;
      if(command==='get')return {ok:true,note:{...note},theme,supported:process.platform==='win32'};
      if(command==='text'){
        if(note.kind!=='text'||typeof data!=='string')throw Error('笔记内容无效');
        note.text=data;changed();return {ok:true};
      }
      if(command==='pin'){
        const pinned=!note.pinned;record.win.setAlwaysOnTop(pinned);note.pinned=pinned;changed(true);sendNote(record);return {ok:true,pinned:note.pinned};
      }
      if(command==='close'){await serialize(()=>closeNote(record));return {ok:true};}
      if(!record.native)throw Error('不是 OneNote 窗口');
      if(command==='launch'){
        if(process.platform!=='win32')throw Error('仅支持 Windows 桌面版 OneNote');
        const roots=[process.env.ProgramFiles,process.env['ProgramFiles(x86)'],process.env.ProgramW6432].filter(Boolean);
        let file=roots.flatMap(root=>['Microsoft Office/root/Office16/ONENOTE.EXE','Microsoft Office/Office16/ONENOTE.EXE'].map(rel=>path.join(root,rel))).find(candidate=>fs.existsSync(candidate));
        if(!file){
          const selected=await dialog.showOpenDialog(record.win,{title:'选择已安装的桌面版 ONENOTE.EXE',properties:['openFile'],filters:[{name:'OneNote 应用',extensions:['exe']}]});
          if(selected.canceled||!selected.filePaths[0])return {ok:true,canceled:true};
          file=selected.filePaths[0];
        }
        authorized(event);
        if(!isOneNote({path:file}))throw Error('请选择桌面版 ONENOTE.EXE');
        const error=await shell.openPath(file);return error?{ok:false,error}:{ok:true};
      }
      if(['status','list','attach','detach','bounds'].includes(command))return await record.native.control(command,data);
      throw Error('未知笔记操作');
    }catch(e){return {ok:false,error:e.message};}
  });
  function fitAll(){for(const record of windows.values())if(!record.closing)record.win.setBounds(fit(record.note,notes.indexOf(record.note)));}
  return {reset,suspend,resume,merge,flush,desktop,fitAll};
}
module.exports={createNoteWindows};

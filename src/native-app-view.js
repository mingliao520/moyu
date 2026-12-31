// Main-process bridge for one explicitly selected native Windows application.
// A dedicated helper owns the clipping HWND, never kills the selected app.
const fs=require('node:fs');
const path=require('node:path');
const {spawn}=require('node:child_process');
const readline=require('node:readline');
const validSelection=d=>d && typeof d.handle==='string' && /^\d{1,19}$/.test(d.handle) && Number.isSafeInteger(d.pid) && d.pid>0;
function nativeBounds(rect,clientWidth,clientHeight) {
  const hidden={visible:false,x:0,y:0,width:0,height:0,clientWidth,clientHeight};
  if(!rect||![clientWidth,clientHeight,rect.x,rect.y,rect.width,rect.height].every(Number.isSafeInteger)||
    rect.x<0||rect.y<0||rect.width<1||rect.height<1||rect.x+rect.width>clientWidth||rect.y+rect.height>clientHeight)return hidden;
  return {visible:true,x:rect.x,y:rect.y,width:rect.width,height:rect.height,clientWidth,clientHeight};
}
function createNativeAppView(win,{platform=process.platform,spawnHelper=spawn,readScript=()=>fs.readFileSync(path.join(__dirname,'native-app-host.ps1'),'utf8'),allowWindow=()=>true}={}) {
  let proc,ready,resolveReady,rejectReady,serial=0,attached=false,releasing=false,attaching=false,windowInfo=null,selected=new Map(),rect=null,inFlight=false,boundsVersion=0;
  const pending=new Map();
  const tell=(error)=>{if(!win.isDestroyed()&&!win.webContents.isDestroyed())win.webContents.send('native-app:state',{attached,window:windowInfo,error});};
  function stopPending(error) {
    rejectReady?.(error);resolveReady=rejectReady=null;
    for(const p of pending.values()){clearTimeout(p.timer);p.reject(error);}
    pending.clear();
  }
  async function ensure() {
    if(platform!=='win32')throw Error('自定义应用组件仅支持 Windows');
    if(proc)return ready;
    const handle=win.getNativeWindowHandle();
    const hwnd=(handle.length===8?handle.readBigUInt64LE():BigInt(handle.readUInt32LE())).toString();
    // Fixed bootstrap and bundled source; selected names/paths never become code.
    const bootstrap=String.raw`& ([ScriptBlock]::Create([Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($env:MOYU_HOST_SCRIPT))))`;
    const executable=path.join(process.env.SystemRoot||'C:\\Windows','System32','WindowsPowerShell','v1.0','powershell.exe');
    const child=spawnHelper(executable,['-NoLogo','-NoProfile','-NonInteractive','-STA','-EncodedCommand',Buffer.from(bootstrap,'utf16le').toString('base64')],{
      windowsHide:true,stdio:['pipe','pipe','pipe'],
      env:{...process.env,MOYU_OWNER_HWND:hwnd,MOYU_OWNER_PID:String(process.pid),MOYU_HOST_SCRIPT:Buffer.from(readScript(),'utf8').toString('base64')}
    });
    proc=child;
    ready=new Promise((resolve,reject)=>{resolveReady=resolve;rejectReady=reject;});
    const startup=setTimeout(()=>{rejectReady?.(Error('Windows 窗口组件初始化超时'));child.stdin.end();},12000);
    const output=readline.createInterface({input:child.stdout,crlfDelay:Infinity});
    output.on('line',line=>{
      let m;try{m=JSON.parse(line.replace(/^\uFEFF/,''));}catch{return;}
      if(m.type==='ready'){clearTimeout(startup);resolveReady?.();resolveReady=rejectReady=null;}
      if(m.type==='state'){attached=!!m.attached;windowInfo=attached?m.window:null;tell(m.error||undefined);if(attached)updateBounds();}
      if(m.type==='response'){
        const p=pending.get(m.id);if(!p)return;pending.delete(m.id);clearTimeout(p.timer);
        if(m.ok)p.resolve(m.data);else p.reject(Error(m.error||'Windows 窗口操作失败'));
      }
    });
    // Drain stderr without logging application titles or environment data.
    child.stderr.on('data',()=>{});
    child.stdin.on('error',()=>{});
    function ended(error){
      if(proc!==child)return;clearTimeout(startup);output.close();proc=ready=null;
      stopPending(error);selected.clear();attached=false;windowInfo=null;tell(error.message);
    }
    child.once('error',error=>ended(error));
    child.once('close',()=>ended(Error('Windows 窗口组件已退出')));
    return ready;
  }
  async function request(cmd,data={}) {
    await ensure();
    if(!proc||!proc.stdin.writable)throw Error('Windows 窗口组件不可用');
    const id=++serial;
    return new Promise((resolve,reject)=>{
      const timer=setTimeout(()=>{pending.delete(id);reject(Error('Windows 窗口操作超时，请重试释放窗口'));},10000);
      pending.set(id,{resolve,reject,timer});
      proc.stdin.write(JSON.stringify({id,cmd,...data})+'\n',error=>{
        if(error&&pending.has(id)){pending.delete(id);clearTimeout(timer);reject(error);}
      });
    });
  }
  function updateBounds(){
    if(!attached||!proc||inFlight||win.isDestroyed())return;
    inFlight=true;
    const version=boundsVersion,[w,h]=win.getContentSize();
    const visible=win.isVisible()&&!win.isMinimized();
    request('bounds',nativeBounds(visible?rect:null,w,h)).catch(error=>tell(error.message)).finally(()=>{
      inFlight=false;if(version!==boundsVersion)updateBounds();
    });
  }
  const refresh=()=>{boundsVersion++;updateBounds();};
  for(const event of ['resize','show','hide','minimize','restore','move'])win.on(event,refresh);
  async function release() {
    // Wait for any in-flight attach, even when state has not arrived yet.
    if(!proc)return;
    releasing=true;
    try{await request('detach');attached=false;windowInfo=null;rect=null;refresh();}
    finally{releasing=false;}
  }
  async function dispose() {
    if(!proc)return;
    await release();
    await request('quit');
    proc?.stdin.end();
  }
  async function control(command,data) {
    try{
      if(command==='status')return {ok:true,attached,window:windowInfo,supported:platform==='win32'};
      if(command==='list'){
        const list=await request('list');selected=new Map(list.filter(w=>validSelection(w)&&allowWindow(w)).map(x=>[x.handle,x]));
        return {ok:true,windows:[...selected.values()]};
      }
      if(command==='attach'){
        if(!validSelection(data)||selected.get(data.handle)?.pid!==data.pid)throw Error('请刷新应用窗口列表并重新选择');
        if(attached||attaching||releasing)throw Error('请先释放当前应用或等待窗口操作完成');
        // The worker also verifies the same HWND/PID and eligibility at attach.
        attaching=true;
        try{
          const info=await request('attach',{handle:data.handle,pid:data.pid});
          attached=true;windowInfo=info;refresh();return {ok:true,window:info};
        }finally{attaching=false;}
      }
      if(command==='bounds'){rect=data?.rect||null;refresh();return {ok:true};}
      if(command==='detach'){await release();return {ok:true};}
      throw Error('未知的窗口组件操作');
    }catch(error){return {ok:false,error:error.message};}
  }
  // Child must be restored before the desktop closes. EOF is a backup on crash.
  win.on('closed',()=>{proc?.stdin.end();});
  win.webContents.on('render-process-gone',()=>{release().catch(()=>{});});
  return {control,release,dispose};
}
module.exports={nativeBounds,validSelection,createNativeAppView};

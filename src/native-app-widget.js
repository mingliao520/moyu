// A native HWND is above web content; hide its container while an overlay
// covers the stage, and never give it bounds beyond the desktop viewport.
function createNativeAppWidget({notify,escapeHtml,openModal,closeModal,getSceneId,debounceSave}) {
  const api=window.moyu;
  let panel,widget,stage,frame,lastBounds,active={attached:false},pending=false,epoch=0;
  const overlayIds=['modalLayer','contextMenu','profileSearch','explorer','toast','batchProgress'];
  const overlays=overlayIds.map(id=>document.getElementById(id)).filter(Boolean);
  const control=(cmd,data,id=getSceneId())=>api.nativeAppControl(cmd,data,id).catch(e=>({ok:false,error:e.message}));
  const schedule=()=>{if(!frame)frame=requestAnimationFrame(sync);};
  const observer=new MutationObserver(schedule);
  const sizing=new ResizeObserver(schedule);
  for(const el of overlays){observer.observe(el,{attributes:true,attributeFilter:['class','style']});sizing.observe(el);}
  const app=document.getElementById('app');observer.observe(app,{attributes:true,attributeFilter:['inert','class']});
  window.addEventListener('resize',schedule);
  document.addEventListener('visibilitychange',schedule);
  function sync(){
    frame=null;
    if(!active.attached&&!pending)return;
    let rect=null;
    if(panel?.isConnected&&stage&&widget?.visible!==false&&!widget?.collapsed&&!document.hidden&&!app.inert&&!panel.classList.contains('hidden')&&!panel.classList.contains('dragging')){
      const r=stage.getBoundingClientRect();
      const d=document.getElementById('desktop').getBoundingClientRect();
      const covers=el=>{
        if(el.classList.contains('hidden')||(el.id==='toast'&&!el.classList.contains('show')))return false;
        const b=el.getBoundingClientRect();
        return r.left<b.right&&r.right>b.left&&r.top<b.bottom&&r.bottom>b.top;
      };
      // The video uses another native view; keep either surface from obscuring
      // the other's controls. Moving the custom component away restores it.
      const video=document.querySelector('.widget.video:not(.collapsed):not(.hidden)');
      if(r.width>0&&r.height>0&&r.left>=d.left-1&&r.top>=d.top-1&&r.right<=d.right+1&&r.bottom<=d.bottom+1&&
        !overlays.some(covers)&&!(video&&covers(video))){
        const x=Math.ceil(r.left),y=Math.ceil(r.top),right=Math.floor(r.right),bottom=Math.floor(r.bottom);
        rect={x,y,width:right-x,height:bottom-y};
      }
    }
    const id=getSceneId(),key=JSON.stringify({rect,id});
    if(key!==lastBounds){lastBounds=key;control('bounds',{rect},id);}
  }
  function update(){
    if(!panel?.isConnected)return;
    const attached=active.attached;
    const title=panel.querySelector('.widget-title span');
    if(title)title.textContent=attached?(active.window?.name||'自定义组件'):'自定义组件';
    panel.querySelector('.native-app-home').classList.toggle('hidden',attached);
    stage.classList.toggle('hidden',!attached);
    panel.querySelector('[data-native-app="release"]').classList.toggle('hidden',!attached);
    panel.querySelector('[data-native-app="choose"]').disabled=pending;
    panel.querySelector('[data-native-app="launch"]').disabled=pending;
    const last=panel.querySelector('.native-app-last');
    last.textContent=widget.lastAppName?'上次应用：'+widget.lastAppName:'选择一个正在运行的 Windows 应用窗口';
    stage.textContent='应用窗口已嵌入。若被弹窗遮挡或组件收起，窗口暂时隐藏。';
    schedule();
  }
  api.onNativeAppState(state=>{
    active=state;
    if(!state.attached)lastBounds=null;
    if(state.error&&state.attached)notify('应用窗口：'+state.error);
    update();
  });
  async function release(){
    if(!active.attached&&!pending)return true;
    if(pending){notify('请等待窗口操作完成');return false;}
    pending=true;
    const r=await control('detach');pending=false;
    if(!r.ok){notify('释放窗口失败：'+r.error);update();return false;}
    active={attached:false};lastBounds=null;update();return true;
  }
  async function choose(){
    if(pending||active.attached)return;
    const id=getSceneId(),generation=++epoch;
    pending=true;update();
    const r=await control('list',null,id);
    pending=false;update();
    if(id!==getSceneId()||generation!==epoch||!panel?.isConnected)return;
    if(!r.ok)return notify('读取应用窗口失败：'+r.error);
    const rows=r.windows||[];
    openModal('选择要嵌入的应用',`<p class="form-help">选择已打开的普通 Windows 应用主窗口。嵌入后可在组件内操作；释放后恢复为独立窗口。</p>
      <div class="native-app-picker">${rows.length?rows.map((w,i)=>`<button class="native-window-choice" data-native-window="${i}"><strong>${escapeHtml(w.title)}</strong><small>${escapeHtml(w.name)} · PID ${Number(w.pid)}</small></button>`).join(''):'<p class="form-help">没有可嵌入的窗口。请先打开应用，再刷新列表。</p>'}</div>`,
      [{label:'取消'},{label:'刷新列表',run:()=>{closeModal();choose();}}]);
    for(const btn of document.querySelectorAll('[data-native-window]'))btn.onclick=async()=>{
      const selected=rows[Number(btn.dataset.nativeWindow)];
      if(!selected||id!==getSceneId()||pending)return;
      closeModal();pending=true;lastBounds=null;schedule();update();
      const result=await control('attach',{handle:selected.handle,pid:selected.pid},id);
      pending=false;
      if(id!==getSceneId())return;
      if(!result.ok){notify('无法嵌入该窗口：'+result.error,6000);update();return;}
      active={attached:true,window:result.window};
      widget.lastAppName=result.window?.name||selected.name;
      debounceSave();lastBounds=null;update();
      notify('应用已嵌入，拖动组件标题栏移动，右下角调整大小');
    };
  }
  async function launch(){
    if(pending)return;
    const id=getSceneId();
    const paths=await api.chooseFiles({multiple:false,filters:[{name:'应用程序及 Windows 快捷方式',extensions:['exe','lnk']}]});
    if(!paths[0]||id!==getSceneId())return;
    if(!/\.(exe|lnk)$/i.test(paths[0]))return notify('请选择 EXE 或 LNK 快捷方式');
    const r=await api.openItem({type:'exe',target:paths[0]});
    if(!r.ok)return notify('打开应用失败：'+r.error);
    notify('应用启动后，返回摸鱼桌面并点击“选择应用窗口”');
  }
  function mount(el,value){
    observer.disconnect();sizing.disconnect();
    for(const overlay of overlays){observer.observe(overlay,{attributes:true,attributeFilter:['class','style']});sizing.observe(overlay);}
    observer.observe(app,{attributes:true,attributeFilter:['inert','class']});
    panel=el;widget=value;stage=null;lastBounds=null;
    if(!panel){schedule();if(value?.visible===false&&active.attached)release();return;}
    stage=panel.querySelector('.native-app-stage');
    observer.observe(panel,{attributes:true,attributeFilter:['class','style']});sizing.observe(panel);sizing.observe(stage);
    const video=document.querySelector('.widget.video');
    if(video){observer.observe(video,{attributes:true,attributeFilter:['class','style']});sizing.observe(video);}
    panel.querySelector('[data-native-app="choose"]').onclick=choose;
    panel.querySelector('[data-native-app="launch"]').onclick=launch;
    panel.querySelector('[data-native-app="release"]').onclick=release;
    update();
  }
  return {mount,release,choose,schedule};
}

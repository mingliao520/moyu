'use strict';
const $=id=>document.getElementById(id),api=window.noteAPI;
let current,attached=false,pending=false,last=null,frame;
const call=(cmd,data)=>api.control(cmd,data).catch(e=>({ok:false,error:e.message}));
function error(message){$('error').hidden=!message;$('error').textContent=message||'';}
function state(s){
  if(!s?.note)return;
  if(!current){$('text').value=s.note.text;$('text').hidden=s.note.kind!=='text';$('onenote').hidden=s.note.kind!=='onenote';}
  current=s.note;document.body.classList.toggle('light',s.theme==='light');
  $('pin').setAttribute('aria-pressed',String(current.pinned));$('pin').title=current.pinned?'取消置顶':'置顶';$('pin').setAttribute('aria-label',$('pin').title);
  if(!s.supported){$('list').disabled=$('launch').disabled=true;$('message').textContent='真实应用窗口嵌入仅支持 Windows。';}
}
api.onState(state);
api.onSaveError(error);
call('get').then(s=>s.ok?state(s):error(s.error));
$('text').addEventListener('input',()=>{call('text',$('text').value).then(r=>{if(!r.ok)error(r.error);});});
$('pin').onclick=async()=>{const r=await call('pin');if(!r.ok)error(r.error);};
$('close').onclick=async()=>{const r=await call('close');if(!r.ok)error(r.error);};
function bounds(){
  frame=null;if(!attached&&!pending)return;
  const b=$('stage').getBoundingClientRect();
  const rect=!document.hidden&&!$('stage').hidden?{x:Math.ceil(b.left),y:Math.ceil(b.top),width:Math.floor(b.right)-Math.ceil(b.left),height:Math.floor(b.bottom)-Math.ceil(b.top)}:null;
  const next=JSON.stringify(rect);if(next!==last){last=next;call('bounds',{rect});}
}
function schedule(){if(!frame)frame=requestAnimationFrame(bounds);}
function nativeState(s){
  attached=!!s.attached;$('setup').hidden=attached;$('stage').hidden=!attached;
  if(!attached)last=null;if(s.error)$('message').textContent=s.error;
  schedule();
}
api.onNativeState(nativeState);
new ResizeObserver(schedule).observe($('stage'));document.addEventListener('visibilitychange',schedule);
$('list').onclick=async()=>{
  if(pending)return;pending=true;$('list').disabled=true;$('choices').replaceChildren();$('message').textContent='正在读取 OneNote 窗口…';
  const result=await call('list');pending=false;$('list').disabled=false;
  if(!result.ok){$('message').textContent=result.error;return;}
  $('message').textContent=result.windows.length?'选择要嵌入的窗口。关闭笔记时会释放 OneNote，不会退出应用。':'没有找到正在运行的桌面版 OneNote，请先启动再刷新。';
  for(const w of result.windows){
    const b=document.createElement('button');b.textContent=w.title||'OneNote';$('choices').appendChild(b);
    b.onclick=async()=>{
      if(pending)return;pending=true;$('list').disabled=true;
      const r=await call('attach',{handle:w.handle,pid:w.pid});pending=false;$('list').disabled=false;
      if(!r.ok){$('message').textContent=r.error;return;}nativeState({attached:true});schedule();
    };
  }
};
$('launch').onclick=async()=>{const r=await call('launch');$('message').textContent=r.canceled?'已取消选择。':r.ok?'打开 OneNote 后，点击选择运行中的 OneNote。':r.error;};

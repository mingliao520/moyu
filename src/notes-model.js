// Scene-local note records. Legacy single-note layouts migrate without losing text.
const PRIMARY='note-primary';
function bounds(value){
  if(!value||!['x','y','width','height'].every(k=>Number.isFinite(value[k])))return undefined;
  return {x:Math.max(-1000000,Math.min(1000000,Math.round(value.x))),y:Math.max(-1000000,Math.min(1000000,Math.round(value.y))),width:Math.max(160,Math.min(100000,Math.round(value.width))),height:Math.max(100,Math.min(100000,Math.round(value.height)))};
}
function normalizeNotes(rows,legacy='',widget={}){
  const result=[],ids=new Set();let hasOneNote=false;
  for(const row of Array.isArray(rows)?rows:[]){
    if(!row||typeof row.id!=='string'||!row.id||ids.has(row.id))continue;
    const kind=row.id===PRIMARY?'text':row.kind==='onenote'?'onenote':'text';
    if(kind==='onenote'&&hasOneNote)continue;
    if(kind==='onenote')hasOneNote=true;
    ids.add(row.id);
    const b=bounds(row.bounds);
    result.push({id:row.id,kind,text:typeof row.text==='string'?row.text:'',open:row.open!==false,pinned:row.pinned===true,...(b?{bounds:b}:{})});
  }
  if(!ids.has(PRIMARY))result.unshift({id:PRIMARY,kind:'text',text:typeof legacy==='string'?legacy:'',open:widget.visible!==false&&!widget.collapsed,pinned:false});
  return result;
}
function applyNotes(config,rows){
  return {...config,notes:rows.map(n=>({...n,...(n.bounds?{bounds:{...n.bounds}}:{})})),note:rows.find(n=>n.id===PRIMARY)?.text||''};
}
function fitBounds(request,area,index=0,kind='text'){
  const initial=kind==='onenote'?{width:790,height:560}:{width:310,height:220};
  const b=bounds(request)||{...initial,x:area.x+area.width-initial.width-40-(index%6)*26,y:area.y+64+(index%6)*30};
  const width=Math.min(area.width,Math.max(Math.min(220,area.width),b.width));
  const height=Math.min(area.height,Math.max(Math.min(140,area.height),b.height));
  return {width,height,x:Math.max(area.x,Math.min(area.x+area.width-width,b.x)),y:Math.max(area.y,Math.min(area.y+area.height-height,b.y))};
}
function isOneNote(w){
  return typeof w?.path==='string'&&/(?:^|[\\/])onenote\.exe$/i.test(w.path);
}
module.exports={PRIMARY,bounds,normalizeNotes,applyNotes,fitBounds,isOneNote};

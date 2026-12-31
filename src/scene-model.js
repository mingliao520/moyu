// Reconcile disk facts with shortcut metadata without deleting any data.
// Managed items missing from the folder are hidden until they return.
const sceneModel=(()=>{
  const key=v=>String(v||'').replace(/\\/g,'/').toLowerCase();
  function reconcile(items,scan) {
    const disk=new Map(scan.entries.map(e=>[key(e.name),e]));
    const paths=new Map(scan.entries.map(e=>[key(e.target),e]));
    const seen=new Set();
    const output=items.map(item=>{
      const local=paths.get(key(item.target));
      const entry=item.sceneFile?disk.get(key(item.sceneFile)):local;
      if (!entry) return item.sceneFile ? {...item,sceneAbsent:true,missing:true} : item;
      seen.add(key(entry.name));
      return {...item,sceneFile:entry.name,target:entry.target,sourcePath:key(item.sourcePath)===key(item.target)?entry.target:item.sourcePath,type:entry.type,sceneAbsent:false,missing:false};
    });
    const ids=new Set(items.map(i=>i.id));
    for(const e of scan.entries) {
      if(seen.has(key(e.name)))continue;
      let id=e.id;
      for(let n=2;ids.has(id);n++)id=e.id+'-'+n;
      ids.add(id);
      output.push({id,name:e.name,target:e.target,type:e.type,sourcePath:e.target,sceneFile:e.name,sceneAbsent:false,missing:false,parentId:null,note:''});
    }
    return output;
  }
  const visible=items=>items.filter(i=>!i.sceneAbsent&&!i.sceneHidden);
  function effectiveBackground(background,wallpaper) {
    return wallpaper&&background.useFolderWallpaper!==false ? {...background,type:wallpaper.type,[wallpaper.type]:wallpaper.target} : background;
  }
  return {reconcile,visible,effectiveBackground};
})();
if(typeof module!=='undefined')module.exports=sceneModel;

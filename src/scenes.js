// Each physical scene has a self-contained layout, recovery history and wallpaper
// assets. The original userData desktop is never moved or overwritten.
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');
const { randomUUID, createHash } = require('node:crypto');
const { atomicWrite, createConfigStore } = require('./config-store');
const META = '.moyu';
const MARKER = 'scene.json';
const types = {
  image: new Set(['.png','.jpg','.jpeg','.webp','.bmp','.avif']),
  gif: new Set(['.gif']),
  video: new Set(['.mp4','.webm','.m4v','.ogv'])
};
const clone = value => JSON.parse(JSON.stringify(value));
function safeName(name) {
  const value = typeof name === 'string' ? name.trim() : '';
  if (!value || value.length > 80 || /[<>:"/\\|?*\x00-\x1f]/.test(value) || /[. ]$/.test(value) ||
      /^\./.test(value) || /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(value)) {
    throw Error('请输入有效的场景名称（不含路径、特殊字符或 Windows 保留名称）');
  }
  return value;
}
function segment(name) {
  return typeof name === 'string' && name && name !== '.' && name !== '..' && !/[\\/\x00]/.test(name);
}
function mediaType(file) {
  const extension = path.extname(file).toLowerCase();
  return Object.keys(types).find(type => types[type].has(extension));
}
function kindFor(name, isDirectory) {
  if (isDirectory) return 'directory';
  if (/\.(exe|msi|lnk|bat|cmd|com|appref-ms)$/i.test(name)) return 'exe';
  return mediaType(name) === 'image' || mediaType(name) === 'gif' ? 'image' : 'file';
}
function realDirectory(dir) {
  const stat = fs.lstatSync(dir);
  if (!stat.isDirectory() || stat.isSymbolicLink() || path.relative(dir,fs.realpathSync(dir)) !== '') {
    throw Error('场景目录已改变、不是普通文件夹或不可用');
  }
  return dir;
}
function markerFor(folder) {
  realDirectory(folder);
  realDirectory(path.join(folder,META));
  const file = path.join(folder,META,MARKER);
  if (!fs.lstatSync(file).isFile() || fs.lstatSync(file).isSymbolicLink()) throw Error('场景标识不可靠');
  const marker = JSON.parse(fs.readFileSync(file,'utf8'));
  if (marker.version !== 1 || !/^[\w-]{8,80}$/.test(marker.id) || typeof marker.name !== 'string') throw Error('场景标识无效');
  safeName(marker.name);
  return {id:marker.id,name:marker.name,template:marker.template||'desktop',folder,folderName:path.basename(folder)};
}
function initialConfig(defaults, template, windowOptions) {
  const config = clone(defaults);
  const mode = template === 'office' ? 'workbench' : 'desktop';
  config.desktop.mode = mode;
  if (windowOptions) config.desktop.window = clone(windowOptions);
  const preferred = {
    office:['clock','todo','note','calendar','profile','recent','search','add','newFolder','todoLauncher','noteLauncher','settings','favorites'],
    demo:['clock','calendar','profile','search','add','settings'],
    rest:['clock','profile','video','search','add','settings'],
  }[template];
  if (preferred) for (const widget of config.widgets) widget.visible = preferred.includes(widget.type);
  config.background.useFolderWallpaper = true;
  return config;
}
function createSceneService(userData, defaults, merge) {
  const selectionFile = path.join(userData,'active-scene.json');
  const readSelection = () => {
    try { const v=JSON.parse(fs.readFileSync(selectionFile,'utf8'));return v&&typeof v==='object'?v:{}; }
    catch {return {};}
  };
  function list(root) {
    if (!root) return [];
    realDirectory(root);
    const scenes=[];
    for (const entry of fs.readdirSync(root,{withFileTypes:true})) {
      if (!entry.isDirectory() || entry.isSymbolicLink() || entry.name.startsWith('.')) continue;
      try { const marker=markerFor(path.join(root,entry.name));
        scenes.push(marker);
      } catch {}
    }
    if(new Set(scenes.map(s=>s.id)).size!==scenes.length)throw Error('收纳目录中存在重复场景标识，请将复制的同标识文件夹移出根目录再试');
    return scenes.sort((a,b)=>a.name.localeCompare(b.name,'zh-CN')||a.id.localeCompare(b.id));
  }
  function validate(root, scene) {
    if (!root || !scene || !segment(scene.folderName)) throw Error('没有有效的场景文件夹');
    realDirectory(root);
    const folder=path.join(root,scene.folderName);
    if (path.relative(folder,scene.folder)!=='') throw Error('场景目录不属于当前收纳目录');
    const current=markerFor(folder);
    if (current.id!==scene.id) throw Error('场景文件夹标识已变更，请重新选择');
    return current;
  }
  function make(root, name, template, config, existingFolder) {
    realDirectory(root);
    name=safeName(name);
    if (list(root).some(s=>s.name.toLocaleLowerCase()===name.toLocaleLowerCase())) throw Error('场景名称已存在');
    let folder;
    if(existingFolder) {
      folder=path.resolve(existingFolder);
      if(path.relative(root,path.dirname(folder))!==''||!segment(path.basename(folder))) throw Error('只能关联本地收纳目录的直接子文件夹');
      realDirectory(folder);
    } else {
      folder=path.join(root,name);
      try{fs.mkdirSync(folder);}catch(e){if(e.code==='EEXIST')throw Error('同名文件夹已存在，请改名或选择关联已有文件夹');throw e;} // exclusive
    }
    const meta=path.join(folder,META);
    let madeMeta=false;
    try {
      fs.mkdirSync(meta);
      madeMeta=true;
      const id=randomUUID();
      const store=createConfigStore(meta,config,merge);
      store.save(config);
      atomicWrite(path.join(meta,MARKER),{version:1,id,name,template});
      return markerFor(folder);
    } catch(error) {
      // Preserve any partial metadata for diagnosis instead of recursively deleting a directory.
      if(madeMeta){try{fs.renameSync(meta,path.join(folder,'.moyu-failed-'+randomUUID()));}catch{}}
      if(!existingFolder){try{fs.rmdirSync(folder);}catch{}}
      throw error;
    }
  }
  function ensureDefault(root,legacyConfig,avoidName='') {
    const found=list(root);
    if(found.length)return found[0];
    let name='默认桌面';
    for(let i=2;name.toLowerCase()===avoidName.toLowerCase()||fs.existsSync(path.join(root,name));i++) name='默认桌面 ('+i+')';
    const config=clone(legacyConfig);
    // The old layout and external paths are preserved; existing disk files are not moved.
    config.background.useFolderWallpaper=!(config.background.type && config.background.type!=='twilight');
    delete config.background.sceneAssets;
    for(const item of config.items||[])delete item.sceneFile;
    return make(root,name,'legacy',config);
  }
  function create(root, name, template, windowOptions, existingFolder) {
    if(!['desktop','office','demo','rest'].includes(template))template='desktop';
    return make(root,name,template,initialConfig(defaults,template,windowOptions),existingFolder);
  }
  function open(root,scene) {
    const verified=validate(root,scene),meta=path.join(verified.folder,META);
    const store=createConfigStore(meta,defaults,merge);
    const config=store.recover();
    // Rebase wallpaper assets when an entire scene directory is relocated.
    for(const [type,name] of Object.entries(config.background.sceneAssets||{})) {
      if(Object.hasOwn(types,type)&&segment(name)&&mediaType(name)===type) config.background[type]=path.join(meta,'wallpapers',name);
    }
    return {scene:verified,store,config};
  }
  function selected(root) {
    const value=readSelection();
    if(!root || typeof value.root!=='string'||path.relative(root,value.root)!=='' || !value.id)return null;
    const found=list(root).find(s=>s.id===value.id);
    if(!found)throw Error('上次使用的场景文件夹不存在或不可读取');
    return found;
  }
  function select(root,scene) {
    if(scene)validate(root,scene);
    atomicWrite(selectionFile,{root:root||'',id:scene?.id||''});
  }
  function rename(root,scene,name) {
    name=safeName(name);
    const current=validate(root,scene);
    if(list(root).some(s=>s.id!==current.id&&s.name.toLowerCase()===name.toLowerCase()))throw Error('场景名称已存在');
    atomicWrite(path.join(current.folder,META,MARKER),{version:1,id:current.id,name,template:current.template});
    return markerFor(current.folder);
  }
  async function scan(root,scene) {
    const current=validate(root,scene);
    const dirents=await fsp.readdir(current.folder,{withFileTypes:true});
    const entries=[],wallpapers=[];
    for(const entry of dirents) {
      if(entry.name.startsWith('.')||/^(?:desktop\.ini|thumbs\.db)$/i.test(entry.name)||entry.isSymbolicLink())continue;
      if(!entry.isDirectory()&&!entry.isFile())continue;
      const target=path.join(current.folder,entry.name);
      const media=entry.isFile()&&mediaType(entry.name);
      if(media && /^(wallpaper|壁纸)$/i.test(path.parse(entry.name).name)) {
        try{const stat=await fsp.stat(target);wallpapers.push({name:entry.name,type:media,target,mtime:stat.mtimeMs,size:stat.size});}catch(e){if(e.code!=='ENOENT')throw e;}continue;
      }
      entries.push({name:entry.name,target,type:kindFor(entry.name,entry.isDirectory()),
        id:'scene-file-'+createHash('sha256').update(current.id+'\0'+entry.name.toLowerCase()).digest('hex').slice(0,24)});
    }
    // A failed or interrupted scan must not be published as an empty scene.
    validate(root,current);
    wallpapers.sort((a,b)=>a.name.localeCompare(b.name,'zh-CN'));
    entries.sort((a,b)=>a.name.localeCompare(b.name,'zh-CN',{numeric:true}));
    return {sceneId:current.id,folder:current.folder,entries,wallpaper:wallpapers[0]||null};
  }
  async function collectWallpaper(root,scene,source) {
    const current=validate(root,scene);
    if(typeof source!=='string'||!path.isAbsolute(source)||!mediaType(source))throw Error('请选择支持的本地壁纸文件');
    const stat=await fsp.stat(source);
    if(!stat.isFile())throw Error('壁纸必须为普通文件');
    const dir=path.join(current.folder,META,'wallpapers');
    try { await fsp.mkdir(dir); } catch(e) {if(e.code!=='EEXIST')throw e;}
    realDirectory(dir);
    const real=await fsp.realpath(source);
    if(path.relative(dir,path.dirname(real))===''&&mediaType(real))return {target:real,name:path.basename(real),type:mediaType(real)};
    const name=randomUUID()+path.extname(source).toLowerCase(),target=path.join(dir,name);
    await fsp.copyFile(source,target,fs.constants.COPYFILE_EXCL);
    validate(root,current);
    return {target,name,type:mediaType(source)};
  }
  return {list,validate,ensureDefault,create,open,selected,select,rename,scan,collectWallpaper};
}
module.exports={createSceneService,safeName,initialConfig,mediaType};

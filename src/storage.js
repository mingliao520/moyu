const fs = require('node:fs/promises');
const { COPYFILE_EXCL } = require('node:fs').constants;
const path = require('node:path');

// Programs and launchers can depend on the files next to them.
function canCollect(source) {
  return (
    typeof source === 'string' &&
    path.isAbsolute(source) &&
    !/\.(?:exe|msi|msp|msix|msixbundle|appx|appxbundle|lnk|url|appref-ms|com|bat|cmd|scr|ps1|vbs|wsf|hta)$/i.test(
      source
    )
  );
}

function withinFolder(root, file) {
  if (!root || !file) return false;
  const relative = path.relative(root, file);
  return relative !== '..' && !relative.startsWith('..' + path.sep) && !path.isAbsolute(relative);
}

async function checkDirectory(directory) {
  const resolved = await fs.realpath(directory);
  if (!(await fs.stat(resolved)).isDirectory()) throw new Error('请选择一个文件夹');
  await fs.access(resolved, fs.constants.W_OK);
  return resolved;
}

async function copyUnique(source, directory) {
  const { name, ext } = path.parse(source);
  for (let i = 1; i <= 10000; i++) {
    const filename = i === 1 ? name + ext : name + ' (' + i + ')' + ext;
    const target = path.join(directory, filename);
    try {
      await fs.copyFile(source, target, COPYFILE_EXCL);
      return target;
    } catch (error) {
      if (error.code !== 'EEXIST' && error.code !== 'EISDIR') throw error;
    }
  }
  throw new Error('同名文件过多，请更换收纳目录');
}

function storageError(error) {
  const hints = {
    ENOENT: '路径不存在或设备未连接',
    ENOTDIR: '文件夹路径已失效',
    EACCES: '没有读写权限',
    EPERM: '没有读写权限',
    EROFS: '目录为只读',
    ENOSPC: '磁盘空间不足',
    EBUSY: '文件正被占用',
    ENAMETOOLONG: '文件路径过长',
  };
  return hints[error.code] || error.message;
}

async function preparePath(source, directory) {
  if (typeof source !== 'string' || !path.isAbsolute(source)) throw new Error('请选择文件或输入完整路径');
  const stat = await fs.stat(source);
  if (stat.isDirectory()) return { target: source, kind: 'folder', copied: false };
  if (!stat.isFile()) throw new Error('仅支持普通文件和文件夹');
  const link = { target: source, kind: 'file', copied: false };
  if (!directory || !canCollect(source)) return link;
  const realSource = await fs.realpath(source);
  if (!canCollect(realSource) || withinFolder(directory, realSource)) return link;

  // The destination is the canonical path chosen in the native picker. Never
  // follow a replacement junction to a different destination on later imports.
  try {
    if (path.relative(directory, await fs.realpath(directory)) !== '') throw new Error('路径已改变，请重新选择');
    const target = await copyUnique(source, directory);
    return { target, kind: 'file', copied: true };
  } catch (error) {
    throw new Error('收纳失败，' + storageError(error));
  }
}

// Preserve hierarchy when a directory is relocated. Only exact relative paths
// and bounded basename matches inside the chosen new root are eligible.
async function repairCandidates(oldRoot,newRoot,items) {
  if(typeof oldRoot!=='string'||typeof newRoot!=='string'||!path.isAbsolute(oldRoot)||!path.isAbsolute(newRoot)||!Array.isArray(items))throw Error('请选择完整的新旧目录');
  const root=await fs.realpath(newRoot);
  const wanted=new Set(items.map(i=>path.basename(i.target).toLowerCase()));
  const matches=new Map(); let inspected=0;
  async function visit(dir,depth) {
    if(depth>12||inspected>=10000)return;
    let entries;try{entries=await fs.readdir(dir,{withFileTypes:true});}catch{return;}
    for(const e of entries){
      if(++inspected>10000)break;
      if(e.isSymbolicLink())continue;
      const file=path.join(dir,e.name), key=e.name.toLowerCase();
      if(wanted.has(key)){if(!matches.has(key))matches.set(key,[]);matches.get(key).push({file,folder:e.isDirectory()});}
      if(e.isDirectory())await visit(file,depth+1);
    }
  }
  await visit(root,0);
  return Promise.all(items.map(async i=>{
    const rel=path.relative(oldRoot,i.target), candidates=[];
    if(rel&&!rel.startsWith('..'+path.sep)&&rel!=='..'&&!path.isAbsolute(rel)){
      try{const target=await fs.realpath(path.join(root,rel));if(withinFolder(root,target)&&(await fs.stat(target)).isDirectory()===(i.type==='directory'))candidates.push(target);}catch{}
    }
    for(const m of matches.get(path.basename(i.target).toLowerCase())||[])if(m.folder===(i.type==='directory')&&!candidates.includes(m.file))candidates.push(m.file);
    return {id:i.id,candidates};
  }));
}
module.exports = { repairCandidates, canCollect, withinFolder, checkDirectory, preparePath, storageError };

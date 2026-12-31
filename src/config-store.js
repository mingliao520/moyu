// Validated, atomic configuration persistence. Recovery points never overwrite each other.
const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const object = v => v && typeof v === 'object' && !Array.isArray(v);
const keys = ['items','folders','desktop','background','widgets','todos','note','notes','recent','settings','pinnedIds'];
function validateConfig(v, strict = true) {
  if (!object(v) || !keys.some(k => Object.hasOwn(v,k))) throw Error('不是桌面配置文件');
  if (v.version !== undefined && (!Number.isInteger(v.version) || v.version < 1 || v.version > 3)) throw Error('不支持的配置版本');
  if (strict && (!Number.isInteger(v.version) || !Array.isArray(v.items) || !object(v.desktop) || !Array.isArray(v.widgets))) throw Error('配置缺少必要字段');
  for (const k of ['items','folders','widgets','todos','notes','recent']) {
    if (k in v && (!Array.isArray(v[k]) || !v[k].every(object))) throw Error(k + ' 字段无效');
  }
  for (const k of ['desktop','background','settings']) if (k in v && !object(v[k])) throw Error(k + ' 字段无效');
  if ('note' in v && typeof v.note !== 'string') throw Error('笔记格式无效');
  if ('pinnedIds' in v && (!Array.isArray(v.pinnedIds) || !v.pinnedIds.every(x => typeof x === 'string'))) throw Error('固定项目格式无效');
  const unique = (rows, check) => {
    const ids = new Set();
    for (const row of rows || []) {
      if (typeof row.id !== 'string' || !row.id || ids.has(row.id) || !check(row)) throw Error('项目数据不完整或 ID 重复');
      ids.add(row.id);
    }
    return ids;
  };
  const folders = unique(v.folders, f => typeof f.name === 'string');
  unique(v.items, i => typeof i.name === 'string' && typeof i.target === 'string' &&
    ['folder','directory','url','exe','file','image','internal'].includes(i.type) && (!i.parentId || folders.has(i.parentId)));
  unique(v.notes, n => typeof n.text === 'string' && ['text','onenote'].includes(n.kind));
  unique(v.todos, t => typeof t.text === 'string' && typeof t.done === 'boolean');
  if ((v.widgets || []).some(w => typeof w.type !== 'string')) throw Error('组件格式无效');
  return v;
}
function atomicWrite(file, value) {
  fs.mkdirSync(path.dirname(file), {recursive:true});
  const tmp = file + '.' + randomUUID() + '.tmp';
  try {
    fs.writeFileSync(tmp, JSON.stringify(value, null, 2), {encoding:'utf8', flag:'wx'});
    fs.renameSync(tmp, file);
  } finally { try { fs.unlinkSync(tmp); } catch {} }
}
function createConfigStore(dir, defaults, merge, io = fs) {
  const main = path.join(dir,'desktop-config.json');
  const legacy = path.join(dir,'desktop-config.backup.json');
  const backups = path.join(dir,'config-history');
  let notice = '';
  const read = (file, strict = false) => validateConfig(JSON.parse(io.readFileSync(file,'utf8')), strict);
  const write = (file,value) => atomicWrite(file,value);
  const all = () => {
    try { return io.readdirSync(backups).filter(n => /^(auto|manual|before)-[\w.-]+\.json$/.test(n))
      .map(name => ({name, file:path.join(backups,name), at:io.statSync(path.join(backups,name)).mtimeMs}))
      .sort((a,b) => b.at - a.at || b.name.localeCompare(a.name)); } catch(e) { if(e.code==='ENOENT') return []; throw e; }
  };
  const snapshot = (value, kind = 'manual') => {
    validateConfig(value);
    const name = kind + '-' + new Date().toISOString().replace(/[:]/g,'-') + '-' + randomUUID() + '.json';
    write(path.join(backups,name), value);
    return name;
  };
  function recover() {
    try { return merge(read(main)); } catch(error) {
      if (error.code === 'ENOENT' && !io.existsSync(legacy) && !all().length) {
        write(main,defaults); return merge(defaults);
      }
      if (io.existsSync(main)) io.renameSync(main, main + '.corrupt-' + Date.now() + '-' + randomUUID());
      const candidates = [...all(), ...(io.existsSync(legacy) ? [{file:legacy, at:io.statSync(legacy).mtimeMs}] : [])].sort((a,b)=>b.at-a.at);
      for (const entry of candidates) {
        let good; try { good = merge(read(entry.file)); } catch { continue; }
        write(main,good);
        notice = '已恢复配置：' + new Date(entry.at).toLocaleString() + '，损坏文件已保留';
        return good;
      }
      notice = '所有配置均无法读取。已保留坏文件，请在设置中导入备份；当前为空桌面';
      write(main,defaults); return merge(defaults);
    }
  }
  function save(value) {
    validateConfig(value);
    const next = merge(value);
    if (io.existsSync(main)) {
      // Never copy a corrupted main file over a usable recovery point.
      const old = read(main);
      if (JSON.stringify(old) === JSON.stringify(next)) return;
      const last = all().find(x => x.name.startsWith('auto-'));
      if (!last || Date.now()-last.at >= 60000) snapshot(old,'auto');
      // Keep a rolling latest valid predecessor, separately from manual snapshots.
      write(legacy,old);
    }
    write(main,next);
    // Retention is best-effort and only removes automatic history.
    try { for (const x of all().filter(x=>x.name.startsWith('auto-')).slice(20)) io.unlinkSync(x.file); } catch {}
  }
  function replace(current, incoming) {
    validateConfig(incoming, true);
    validateConfig(current);
    const next = merge(incoming);
    // If creating a recovery point fails, the primary file is untouched.
    snapshot(merge(current),'before');
    write(main,next);
    return next;
  }
  function list() {
    const result = [];
    for (const entry of all()) {
      try { const v=read(entry.file); result.push({id:entry.name, at:entry.at, kind:entry.name.split('-')[0], count:v.items?.length||0}); } catch {}
    }
    if (io.existsSync(legacy)) try { const v=read(legacy); result.push({id:'legacy',at:io.statSync(legacy).mtimeMs,kind:'auto',count:v.items?.length||0}); } catch {}
    return result.sort((a,b)=>b.at-a.at);
  }
  function preview(id) {
    const entry = list().find(x=>x.id===id);
    if (!entry) throw Error('备份不存在或已损坏');
    return merge(read(id==='legacy'?legacy:path.join(backups,id)));
  }
  return {recover,save,replace,list,preview,snapshot,notice:()=>notice};
}
module.exports={validateConfig,atomicWrite,createConfigStore};

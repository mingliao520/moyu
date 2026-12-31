// Synchronous ranking over lightweight records; DOM materialization is handled in batches.
const desktopSearch = (() => {
  // Collation boundaries give common mainland Chinese pinyin initials, without a large dictionary.
  const collator = new Intl.Collator('zh-CN-u-co-pinyin');
  const initials = 'abcdefghjklmnopqrstwxyz';
  const boundaries = '阿八嚓哒妸发旮哈击喀垃痳拿噢妑七呥仨他挖昔丫匝';
  function pinyinInitials(value) {
    return [...String(value)].map(c => {
      if (!/\p{Script=Han}/u.test(c)) return c.toLowerCase();
      for (let i=boundaries.length-1;i>=0;i--) if(collator.compare(c,boundaries[i])>=0) return initials[i];
      return 'a';
    }).join('');
  }
  const normalize = s => String(s||'').trim().toLocaleLowerCase();
  function rank(items, folders, pins, recent, query) {
    const q=normalize(query);
    if(!q) return [];
    const folderMap=new Map(folders.map(f=>[f.id,f.name]));
    const pinned=new Set(pins);
    const times=new Map(recent.map(r=>[r.id,r.at||0]));
    const result=[];
    for(const item of items) {
      const name=normalize(item.name), note=normalize(item.note), target=normalize(item.target);
      const parent=normalize(folderMap.get(item.parentId));
      const score=name===q?0:name.startsWith(q)?1:name.includes(q)?2:note.includes(q)?3:target.includes(q)?4:parent.includes(q)?5:/^[a-z]+$/.test(q)&&pinyinInitials(name).includes(q)?6:-1;
      if(score>=0) result.push({item,score});
    }
    return result.sort((a,b)=>a.score-b.score || Number(pinned.has(b.item.id))-Number(pinned.has(a.item.id)) || (times.get(b.item.id)||0)-(times.get(a.item.id)||0)).map(x=>x.item);
  }
  function source(item,folders) {
    const folder=folders.find(f=>f.id===item.parentId)?.name || '我的桌面';
    let target='';
    if(item.type==='url') {try {target=new URL(item.target).hostname;} catch {}}
    else if(!['folder','internal'].includes(item.type)) target=String(item.target||'').replace(/[\\/][^\\/]*$/,'');
    return folder+(target?' · '+target:'');
  }
  return {rank,source,pinyinInitials};
})();
if(typeof module!=='undefined') module.exports=desktopSearch;

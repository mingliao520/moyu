const test=require('node:test');
const assert=require('node:assert/strict');
const {rank,source,pinyinInitials}=require('../src/search');
const {compactWidgetLayout,desktopItemsLayout,intersects}=require('../src/layout');
const {repairCandidates}=require('../src/storage');
const fs=require('node:fs/promises');
const path=require('node:path');
const os=require('node:os');
test('rank prioritizes exact, prefix, note, path; pinned then recently used; distinguish same names',()=>{
  const list=[
    {id:'1',name:'会议纪要',type:'url',target:'https://example.com/a',parentId:'a'},
    {id:'2',name:'会议纪要',type:'url',target:'https://other.com/a',parentId:'b'},
    {id:'3',name:'会议纪要模板',target:'https://example.com'},
    {id:'4',name:'分析',note:'会议纪要'},
    {id:'5',name:'资料',target:'/会议纪要'}];
  const folders=[{id:'a',name:'设计'},{id:'b',name:'投标'}];
  assert.deepEqual(rank(list,folders,['2'],[{id:'1',at:100}],'会议纪要').map(i=>i.id),['2','1','3','4','5']);
  assert.equal(source(list[0],folders),'设计 · example.com');
  assert.equal(source(list[1],folders),'投标 · other.com');
  assert.equal(pinyinInitials('会议纪要'),'hyjy');
  assert.equal(rank(list,folders,[],[],'hyjy').length,3);
});
test('compact view stays in bounds, reserves icon slots and does not mutate manual layout',()=>{
  const entries=['profile','search','add','settings','todo','calendar','note','recent'].map(type=>({type,visible:true,size:{w:300,h:300},position:{x:.4,y:.3}}));
  const original=JSON.stringify(entries);
  const items=Array.from({length:12},(_,i)=>({id:String(i),type:'folder',name:'文件夹'+i}));
  for(const [width,height] of [[304,404],[496,504]]) {
    for(let i=0;i<10;i++){
      const boxes=compactWidgetLayout(entries,width,height);
      assert.ok(boxes.some(b=>b.type==='calendar'));assert.ok(boxes.some(b=>b.type==='todo'));
      for(const box of boxes){assert.ok(box.x>=0&&box.y>=0&&box.x+box.w<=width&&box.y+box.h<=height);assert.ok(!boxes.some(b=>b!==box&&intersects(b,box)));}
      const slots=desktopItemsLayout(items,{iconSize:74,showLabels:true,layout:'grid'},width,height,boxes,false);
      assert.ok(slots);assert.equal(slots.pages.flat().length,12);
    }
  }
  assert.equal(JSON.stringify(entries),original);
});
test('repair candidates retain relative hierarchy and present duplicate alternatives',async t=>{
  const dir=await fs.mkdtemp(path.join(os.tmpdir(),'moyu-repair-'));t.after(()=>fs.rm(dir,{recursive:true,force:true}));
  const old=path.join(dir,'old'),next=path.join(dir,'next');
  await fs.mkdir(path.join(next,'设计'),{recursive:true});await fs.mkdir(path.join(next,'投标'),{recursive:true});
  const a=path.join(next,'设计','会议.txt'),b=path.join(next,'投标','会议.txt');
  await fs.writeFile(a,'A');await fs.writeFile(b,'B');
  const items=[{id:'1',type:'file',target:path.join(old,'设计','会议.txt')},{id:'2',type:'file',target:path.join(old,'丢失.txt')}];
  const baseline=JSON.stringify(items);
  const result=await repairCandidates(old,next,items);
  assert.equal(result[0].candidates[0],a);assert.ok(result[0].candidates.includes(b));assert.deepEqual(result[1].candidates,[]);
  assert.equal(JSON.stringify(items),baseline);
});

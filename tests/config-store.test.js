const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const {createConfigStore,validateConfig}=require('../src/config-store');
const base={version:3,items:[{id:'a',name:'文档',type:'file',target:'/old/a.txt',parentId:'f',x:5,y:10}],folders:[{id:'f',name:'资料'}],desktop:{window:{width:'custom'}},widgets:[{type:'note',id:'note',position:{x:.1,y:.2}}],todos:[{id:'t',text:'待办',done:false}],note:'原始笔记',recent:[],pinnedIds:['a'],settings:{},background:{}};
const copy=v=>JSON.parse(JSON.stringify(v));
function fixture(t) {
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'moyu-config-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const defaults={...copy(base),items:[],folders:[],note:'',todos:[],pinnedIds:[]};
  const file=path.join(dir,'desktop-config.json');
  const store=createConfigStore(dir,defaults,v=>({...copy(defaults),...copy(v)}));
  return {file,dir,store,defaults};
}
test('truncated primary is quarantined and the last good configuration restored',t=>{
  const {file,dir,store}=fixture(t);
  store.recover();store.save(base);store.save({...base,note:'最新'});
  fs.writeFileSync(file,'{"broken":');
  const restored=store.recover();
  assert.deepEqual(restored,base);
  assert.match(store.notice(),/已恢复/);
  assert.equal(fs.readFileSync(path.join(dir,fs.readdirSync(dir).find(f=>f.includes('.corrupt-'))),'utf8'),'{"broken":');
  assert.deepEqual(JSON.parse(fs.readFileSync(file)),base);
});
test('manual history is independent of repeated saves; recovery creates undo point',t=>{
  const {store,file}=fixture(t);store.recover();store.save(base);
  const id=store.snapshot(base);
  store.save({...base,note:'修改一'});store.save({...base,note:'修改二'});
  assert.deepEqual(store.preview(id),base);
  const current=store.recover();
  assert.equal(current.note,'修改二');
  store.replace(current,store.preview(id));
  assert.equal(store.recover().note,'原始笔记');
  const before=store.list().find(x=>x.kind==='before');
  assert.equal(store.preview(before.id).note,'修改二');
  assert.equal(JSON.parse(fs.readFileSync(file)).note,'原始笔记');
});
test('strict import rejects unrelated JSON and invalid records, leaves primary byte identical',t=>{
  const {store,file}=fixture(t);store.recover();store.save(base);
  const original=fs.readFileSync(file);
  for(const value of [{hello:1},{version:3,note:'foo'},{...base,version:99},{...base,items:[{id:'oops'}]},{...base,items:[base.items[0],base.items[0]]},{...base,folders:[]}]) {
    assert.throws(()=>store.replace(base,value));assert.deepEqual(fs.readFileSync(file),original);
  }
  assert.doesNotThrow(()=>validateConfig({...base,items:[],pinnedIds:[]}));
});
test('a failed recovery-point write cannot replace the primary configuration',t=>{
  const {store,dir,file,defaults}=fixture(t);store.recover();
  fs.writeFileSync(path.join(dir,'config-history'),'not a directory');
  const original=fs.readFileSync(file);
  assert.throws(()=>store.replace(defaults,base));
  assert.deepEqual(fs.readFileSync(file),original);
});
test('manual and automatic damaged entries are skipped during recovery',t=>{
  const {store,file,dir}=fixture(t);store.recover();store.save(base);
  const good=store.snapshot(base);const bad=store.snapshot({...base,note:'bad'});
  fs.writeFileSync(path.join(dir,'config-history',bad),'{}');fs.writeFileSync(file,'null');
  assert.equal(store.recover().note,'原始笔记');assert.ok(store.list().some(b=>b.id===good));
  assert.ok(!store.list().some(b=>b.id===bad));
});

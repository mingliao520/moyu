const test=require('node:test');
const assert=require('node:assert/strict');
const {EventEmitter}=require('node:events');
const {PassThrough}=require('node:stream');
const readline=require('node:readline');
const {nativeBounds,validSelection,createNativeAppView}=require('../src/native-app-view');
const {widgetLayout,moveWidget,resizeWidget,desktopItemsLayout}=require('../src/layout');
const tick=()=>new Promise(r=>setTimeout(r,20));

test('embedded window bounds reject any partial overflow, missing stage or fractional geometry',()=>{
  const good={x:10,y:20,width:300,height:200};
  assert.deepEqual(nativeBounds(good,800,600),{visible:true,...good,clientWidth:800,clientHeight:600});
  for(const r of [null,{...good,x:-1},{...good,y:-1},{...good,width:800},{...good,height:600},{...good,x:0.5},{...good,width:0}]){
    assert.equal(nativeBounds(r,800,600).visible,false);
  }
  assert.equal(nativeBounds(good,300,200).visible,false);
});
test('custom component can float and resize only within each desktop, independently of normal widgets',()=>{
  const entries=[{type:'todo',visible:true},{type:'customApp',visible:true},{type:'video',visible:true}];
  for(const [width,height] of [[1366,768],[600,740],[320,600]]){
    let boxes=widgetLayout(entries,width,height);
    const normal=boxes.find(b=>b.type==='todo');
    const get=()=>boxes.find(b=>b.type==='customApp');
    const inside=()=>{let b=get();assert.ok(b.x>=0&&b.y>=0&&b.x+b.w<=width&&b.y+b.h<=height);};
    inside();
    boxes=moveWidget(boxes,'customApp',-500,-300,width,height);inside();assert.equal(get().x,0);assert.equal(get().y,0);
    boxes=moveWidget(boxes,'customApp',99999,99999,width,height);inside();
    boxes=resizeWidget(boxes,'customApp',99999,99999,width,height,true);inside();
    boxes=resizeWidget(boxes,'customApp',1,1,width,height);inside();
    assert.deepEqual(boxes.find(b=>b.type==='todo'),normal);
    const layout=desktopItemsLayout([{id:'x',type:'exe'}],{iconSize:74,showLabels:true,layout:'grid'},width,height,boxes,false);
    assert.ok(layout);
  }
});
function fakeWindow(){
  const win=new EventEmitter(),wc=new EventEmitter();
  Object.assign(win,{getNativeWindowHandle:()=>Buffer.alloc(8,1),getContentSize:()=>[800,600],isMinimized:()=>false,isVisible:()=>true,isDestroyed:()=>false,webContents:wc});
  wc.isDestroyed=()=>false;wc.send=()=>{};
  return win;
}
test('native app bridge only attaches an explicitly listed HWND/PID and releases it before shutting down',async()=>{
  const win=fakeWindow(),commands=[];
  const fixture={handle:'1234',pid:700,name:'fixture',title:'窗口',path:'C:/test.exe'};
  let worker;
  const spawnHelper=()=>{
    const p=worker=new EventEmitter();p.stdin=new PassThrough();p.stdout=new PassThrough();p.stderr=new PassThrough();
    function send(x){p.stdout.write(JSON.stringify(x)+'\n');}
    readline.createInterface({input:p.stdin}).on('line',line=>{
      const d=JSON.parse(line);commands.push(d);
      let data=null;
      if(d.cmd==='list')data=[fixture];
      if(d.cmd==='attach'){data=fixture;send({type:'state',attached:true,window:fixture});}
      if(d.cmd==='detach'||d.cmd==='quit')send({type:'state',attached:false,window:null});
      send({type:'response',id:d.id,ok:true,data});
      if(d.cmd==='quit'){p.stdout.end();p.stderr.end();setImmediate(()=>p.emit('close'));}
    });
    setImmediate(()=>send({type:'ready'}));return p;
  };
  const host=createNativeAppView(win,{platform:'win32',spawnHelper,readScript:()=>''});
  assert.equal(validSelection({handle:'abc',pid:5}),false);
  assert.equal((await host.control('attach',fixture)).ok,false);
  assert.deepEqual((await host.control('list')).windows,[fixture]);
  assert.equal((await host.control('attach',{...fixture,pid:701})).ok,false);
  await host.control('bounds',{rect:{x:100,y:70,width:300,height:200}});
  assert.equal((await host.control('attach',fixture)).ok,true);
  await tick();
  assert.ok(commands.some(c=>c.cmd==='bounds'&&c.visible&&c.x===100));
  await host.control('bounds',{rect:{x:700,y:70,width:300,height:200}});
  await tick();
  assert.ok(commands.some(c=>c.cmd==='bounds'&&!c.visible));
  assert.equal((await host.control('status')).attached,true);
  await host.dispose();
  assert.deepEqual(commands.filter(c=>['attach','detach','quit'].includes(c.cmd)).map(c=>c.cmd),['attach','detach','quit']);
  assert.equal((await host.control('status')).attached,false);
  assert.ok(worker);
});
test('native component is unavailable on non-Windows without spawning a process',async()=>{
  const host=createNativeAppView(fakeWindow(),{platform:'linux',spawnHelper:()=>{throw Error('must not launch');}});
  assert.equal((await host.control('status')).supported,false);
  assert.match((await host.control('list')).error,/Windows/);
  await host.dispose();
});

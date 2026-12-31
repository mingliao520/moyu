// Windows-only: real cross-process HWND embedding/releasing. The only program
// launched and terminated here is a disposable test fixture, never a user app.
const {app,BrowserWindow}=require('electron');
const {spawn}=require('node:child_process');
const assert=require('node:assert/strict');
const path=require('node:path');
const {createNativeAppView}=require('../src/native-app-view');
const delay=ms=>new Promise(r=>setTimeout(r,ms));
app.whenReady().then(async()=>{
  if(process.platform!=='win32'){console.log('SKIP: requires Windows');app.exit(0);return;}
  const win=new BrowserWindow({width:800,height:600,show:true,title:'Moyu Native Host Test'});
  await win.loadURL('data:text/html,<h1>Native host test</h1>');
  const fixture=spawn(process.execPath,[path.join(__dirname,'native-app-fixture.js')],{stdio:'ignore',windowsHide:false});
  const bridge=createNativeAppView(win);
  try{
    let selected;
    for(let i=0;i<30&&!selected;i++){
      const list=await bridge.control('list');
      assert.ok(list.ok,list.error);
      selected=list.windows.find(w=>w.pid===fixture.pid&&w.title==='Moyu Native App Fixture');
      if(!selected)await delay(400);
    }
    assert.ok(selected,'fixture window must be listed');
    await bridge.control('bounds',{rect:{x:80,y:60,width:420,height:300}});
    const attached=await bridge.control('attach',selected);assert.ok(attached.ok,attached.error);
    await delay(400);
    assert.equal((await bridge.control('status')).attached,true);
    await bridge.control('bounds',{rect:{x:100,y:90,width:280,height:220}});
    await delay(250);
    await bridge.control('bounds',{rect:null});
    await delay(250);
    await bridge.release();
    assert.equal((await bridge.control('status')).attached,false);
    assert.equal(fixture.exitCode,null,'releasing must not terminate the fixture');
    const listed=await bridge.control('list');
    assert.ok(listed.windows.some(w=>w.pid===fixture.pid),'fixture must be a top-level window again');
    console.log('Windows native component smoke passed');
  }finally{
    try{await bridge.dispose();}finally{fixture.kill();win.destroy();}
  }
  app.exit(0);
}).catch(e=>{console.error(e);app.exit(1);});

// Run on graphical Electron / Windows: true independent note windows.
const {app,BrowserWindow}=require('electron');
const assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {primaryNote,noteText,writeNote}=require('./note-test-helpers');
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'moyu-notes-'));
app.setPath('userData',dir);app.disableHardwareAcceleration();
fs.writeFileSync(path.join(dir,'desktop-config.json'),JSON.stringify({version:3,items:[],note:'原有笔记',settings:{trayEnabled:false}}));
const delay=ms=>new Promise(r=>setTimeout(r,ms));
const timeout=setTimeout(()=>{console.error('Notes smoke timed out');app.exit(1);},30000);
app.on('web-contents-created',(_,wc)=>wc.once('did-finish-load',async()=>{
  if(!wc.getURL().endsWith('/src/index.html'))return;
  try{
    const run=code=>wc.executeJavaScript(code);
    const control=(command,data)=>run(`window.moyu.notesControl(${JSON.stringify(command)},${JSON.stringify(data||null)},'legacy')`);
    assert.equal(await noteText(),'原有笔记');
    const first=await primaryNote(),firstWin=BrowserWindow.fromWebContents(first);
    await writeNote('原有笔记更新');
    await run('document.querySelector("#noteLauncherButton").click()');
    let created;for(let i=0;i<80;i++){created=await control('list');if(created.notes.length>1)break;await delay(50);}
    const id=created.notes.find(n=>n.id!=='note-primary').id;
    let second;
    for(let i=0;i<100&&!second;i++){
      second=BrowserWindow.getAllWindows().find(w=>w!==firstWin&&w.webContents.getURL().endsWith('/src/note.html')&&!w.webContents.isLoading());if(!second)await delay(50);
    }
    assert.ok(second);assert.equal(second.getParentWindow(),null);
    assert.equal(await second.webContents.executeJavaScript('document.querySelectorAll("header button").length'),2);
    await second.webContents.executeJavaScript('window.noteAPI.control("text","第二条内容")');
    assert.equal((await second.webContents.executeJavaScript('window.noteAPI.control("pin")')).ok,true);
    assert.ok(second.isAlwaysOnTop());assert.ok(!firstWin.isAlwaysOnTop());
    await second.webContents.executeJavaScript('document.querySelector("#close").click()').catch(()=>{});
    for(let i=0;i<80&&!second.isDestroyed();i++)await delay(50);
    assert.ok(second.isDestroyed());
    assert.equal((await control('list')).notes.find(n=>n.id===id).text,'第二条内容');
    assert.equal((await control('open',{id})).ok,true);
    assert.equal((await control('list')).notes.find(n=>n.id===id).pinned,true);
    assert.equal((await run('window.moyu.loadConfig()')).note,'原有笔记更新');
    const one=await control('onenote');assert.equal(one.notes.filter(n=>n.kind==='onenote').length,1);
    const again=await control('onenote');assert.equal(again.notes.filter(n=>n.kind==='onenote').length,1);
    clearTimeout(timeout);console.log('PASS: independent note windows, pin, close/reopen, data persistence, single OneNote panel');await run('window.moyu.quit()').catch(()=>{});
  }catch(e){clearTimeout(timeout);console.error(e);app.exit(1);}
}));
require('../main');

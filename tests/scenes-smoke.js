// Run with npm run test:scenes on a machine with Electron and a graphical display.
// Tests UI, IPC and on-disk scenes without launching the dummy .exe files.
const {app,BrowserWindow}=require('electron');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const assert=require('node:assert/strict');
const dir=fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(),'moyu-multidesktop-')));
const root=path.join(dir,'collection');fs.mkdirSync(root);
app.setPath('userData',dir);app.disableHardwareAcceleration();
fs.writeFileSync(path.join(dir,'storage.json'),JSON.stringify({directory:root}));
fs.writeFileSync(path.join(dir,'desktop-config.json'),JSON.stringify({version:3,items:[],note:'原桌面笔记',settings:{trayEnabled:false}}));
const delay=ms=>new Promise(r=>setTimeout(r,ms));
const timeout=setTimeout(()=>{console.error('Scene smoke timed out');app.exit(1);},45000);
const image=Buffer.from('R0lGODlhBAAEAPAAAIE98QAAACH/C05FVFNDQVBFMi4wAwEAAAAh+QQAFgAAACwAAAAABAAEAAACBISPCQUAIfkEABYAAAAsAAAAAAQABACA4X5JAAAAAgSEjwkFADs=','base64');
app.on('web-contents-created',(_,wc)=>wc.once('did-finish-load',async()=>{
  try {
    const win=BrowserWindow.fromWebContents(wc);win.setContentSize(1366,768);
    const run=code=>wc.executeJavaScript(code);
    async function until(check,description){for(let i=0;i<140;i++){if(await check())return;await delay(50);}throw Error('Timeout: '+description);}
    async function menu(){await run(`document.dispatchEvent(new KeyboardEvent('keydown',{ctrlKey:true,shiftKey:true,key:'S',bubbles:true}))`);await until(()=>run('!!document.querySelector(".scene-list")'),'scene menu');}
    async function create(name,template){
      await menu();
      await run(`document.querySelector('[data-modal-action="2"]').click()`);
      await run(`document.querySelector('#sceneName').value=${JSON.stringify(name)};document.querySelector('#sceneTemplate').value=${JSON.stringify(template)};document.querySelector('[data-modal-action="1"]').click()`);
      await until(()=>run(`!document.querySelector('#app').inert&&document.querySelector('#modeName')?.textContent===${JSON.stringify(name)}`),'scene '+name);
    }
    await until(()=>run('!document.querySelector("#app").inert&&!!document.querySelector("#profileButton")'),'initial desktop');
    await create('场景1','office');
    const a=path.join(root,'场景1');
    fs.writeFileSync(path.join(a,'1.exe'),'dummy');
    fs.writeFileSync(path.join(a,'wallpaper.gif'),image);
    await until(()=>run(`!![...document.querySelectorAll('.desktop-item')].find(e=>e.title==='1.exe')`),'scene file 1');
    await until(()=>run(`decodeURIComponent(document.querySelector('#wallpaper img')?.src||'').includes('场景1/wallpaper.gif')`),'scene 1 wallpaper');
    await run(`const n=document.querySelector('.note-area');n.value='场景一笔记';n.dispatchEvent(new Event('input',{bubbles:true}));`);
    await create('场景2','desktop');
    const b=path.join(root,'场景2');
    fs.writeFileSync(path.join(b,'2.exe'),'dummy');
    fs.writeFileSync(path.join(b,'壁纸.gif'),image);
    await until(()=>run(`!![...document.querySelectorAll('.desktop-item')].find(e=>e.title==='2.exe')`),'scene file 2');
    await until(()=>run(`decodeURIComponent(document.querySelector('#wallpaper img')?.src||'').includes('场景2/壁纸.gif')`),'scene 2 wallpaper');
    assert.equal(await run(`[...document.querySelectorAll('.desktop-item')].some(e=>e.title==='1.exe')`),false);
    assert.equal(await run('document.querySelector(".note-area").value'),'');
    const info=await run('window.moyu.sceneInfo()');
    assert.ok(info.scenes.some(s=>s.name==='默认桌面'));
    const target=info.scenes.find(s=>s.name==='场景1');
    await menu();
    await run(`[...document.querySelectorAll('[data-switch-scene]')].find(b=>b.dataset.switchScene===${JSON.stringify(target.id)}).click()`);
    await until(()=>run(`!document.querySelector('#app').inert&&document.querySelector('#modeName')?.textContent==='场景1'`),'back to scene 1');
    assert.equal(await run('document.querySelector(".note-area").value'),'场景一笔记');
    await until(()=>run(`decodeURIComponent(document.querySelector('#wallpaper img')?.src||'').includes('场景1/wallpaper.gif')`),'restored wallpaper');
    assert.ok(await run(`[...document.querySelectorAll('.desktop-item')].some(e=>e.title==='1.exe')`));
    assert.equal(await run(`[...document.querySelectorAll('.desktop-item')].some(e=>e.title==='2.exe')`),false);
    const stale=await run('window.moyu.loadConfig().then(c=>window.moyu.saveConfig(c,"legacy"))');
    assert.equal(stale.ok,false);
    assert.equal(JSON.parse(fs.readFileSync(path.join(dir,'desktop-config.json'))).note,'原桌面笔记');
    assert.equal(JSON.parse(fs.readFileSync(path.join(a,'.moyu','desktop-config.json'))).note,'场景一笔记');
    assert.equal(JSON.parse(fs.readFileSync(path.join(b,'.moyu','desktop-config.json'))).note,'');
    clearTimeout(timeout);console.log('PASS: multi-scene UI, actual disk isolation, scene-local notes, and stale save rejection');app.exit(0);
  }catch(e){clearTimeout(timeout);console.error(e);app.exit(1);}
}));
require('../main');

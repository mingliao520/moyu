// Run with npm run test:upgrade on a graphical Electron environment.
const {app,BrowserWindow,dialog}=require('electron');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const assert=require('node:assert/strict');
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'moyu-upgrade-'));
app.setPath('userData',dir);app.disableHardwareAcceleration();
const primary=path.join(dir,'desktop-config.json');
const unrelated=path.join(dir,'unrelated.json');
fs.writeFileSync(unrelated,'{"unrelated":true}');
fs.writeFileSync(primary,JSON.stringify({
  version:3,folders:[{id:'a',name:'设计'},{id:'b',name:'投标'}],
  items:Array.from({length:1000},(_,i)=>({id:'item'+i,name:'资料'+(i<2?'会议纪要':i),type:'url',target:'https://example.com/'+i,parentId:i%2?'b':'a'})),
  note:'必须保留的笔记',todos:[{id:'t1',text:'今日安排',done:false}],
  settings:{trayEnabled:false},desktop:{window:{width:'custom',size:{width:720,height:600},locked:false}}
}));
dialog.showOpenDialog=async()=>({canceled:false,filePaths:[unrelated]});
const delay=ms=>new Promise(r=>setTimeout(r,ms));
const timeout=setTimeout(()=>{console.error('Upgrade smoke timed out');app.exit(1);},30000);
app.on('web-contents-created',(_,wc)=>{
  wc.once('did-finish-load',async()=>{
    try{
      const win=BrowserWindow.fromWebContents(wc);win.setContentSize(720,600);
      const run=code=>wc.executeJavaScript(code);
      for(let i=0;i<80&&!await run('!!document.querySelector("#profileButton")');i++)await delay(50);
      await run(`document.querySelector('#profileButton').closest('.widget').dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,clientX:20,clientY:20}));`);
      const times=await run(`(()=>{const q=document.querySelector('#profileQuery'),out=[];for(let i=0;i<24;i++){q.value='资料';const t=performance.now();q.dispatchEvent(new Event('input'));void document.querySelector('#profileResults').offsetHeight;out.push(performance.now()-t);}return out.slice(3).sort((a,b)=>a-b);})()`);
      assert.equal(await run('document.querySelectorAll("#profileResults [role=option]").length'),20);
      const p95=times[Math.ceil(times.length*.95)-1];console.log('Search p95:',p95.toFixed(2),'ms');
      assert.ok(p95<50,'1000 matches p95 exceeds target');
      await run(`document.querySelector('#profileQuery').dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowDown',bubbles:true}));document.querySelector('#closeProfileSearch').click();`);
      win.setContentSize(320,420);await delay(300);
      assert.ok(await run('document.querySelector(".calendar [aria-current=date]")!==null'));
      assert.match(await run('document.querySelector(".compact-todo").textContent'),/今日安排/);
      await run('document.querySelector(".note-area").click()');
      assert.equal(await run('document.querySelector("#compactNote").value'),'必须保留的笔记');
      await run(`document.querySelector('[data-modal-action="0"]').click()`);
      win.setContentSize(720,600);await delay(300);
      await run(`document.dispatchEvent(new KeyboardEvent('keydown',{ctrlKey:true,key:',',bubbles:true}));document.querySelector('[data-tab=layout]').click();const w=document.querySelector('#desktopWidth');w.value=631;w.dispatchEvent(new Event('input',{bubbles:true}));document.querySelector('[data-tab=widgets]').click();document.querySelector('[data-tab=layout]').click();`);
      assert.equal(await run('document.querySelector("#desktopWidth").value'),'631');
      await run('document.querySelector("[data-tab=data]").click();document.querySelector("#importConfig").click()');
      await delay(200);
      assert.match(await run('document.querySelector("#toast").textContent'),/拒绝导入/);
      assert.equal(JSON.parse(fs.readFileSync(primary)).items.length,1000);
      clearTimeout(timeout);console.log('PASS: upgrade search, compact widgets, size draft, invalid import');app.exit(0);
    }catch(e){clearTimeout(timeout);console.error(e);app.exit(1);}
  });
});
require('../main');

// Separate test process: a disposable, ordinary Windows application.
const {app,BrowserWindow}=require('electron');
app.whenReady().then(()=>{
  const win=new BrowserWindow({width:480,height:320,title:'Moyu Native App Fixture',show:true});
  win.loadURL('data:text/html;charset=utf-8,'+encodeURIComponent('<title>Moyu Native App Fixture</title><h1>Fixture</h1><input placeholder="type here"><button onclick="this.textContent=\'clicked\'">Click</button>'));
});
app.on('window-all-closed',()=>app.quit());

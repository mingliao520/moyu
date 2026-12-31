const {BrowserWindow}=require('electron');
const delay=ms=>new Promise(r=>setTimeout(r,ms));
async function primaryNote(){
  for(let i=0;i<160;i++){
    for(const win of BrowserWindow.getAllWindows()){
      const wc=win.webContents;
      if(wc.isDestroyed()||!wc.getURL().endsWith('/src/note.html'))continue;
      try{const r=await wc.executeJavaScript('window.noteAPI.control("get")');if(r.ok&&r.note.id==='note-primary'&&await wc.executeJavaScript('!document.querySelector(".note-area").hidden'))return wc;}catch{}
    }
    await delay(50);
  }
  throw Error('未找到主快速笔记窗口');
}
async function noteText(){return (await primaryNote()).executeJavaScript('document.querySelector(".note-area").value');}
async function writeNote(text){return (await primaryNote()).executeJavaScript(`(()=>{const n=document.querySelector('.note-area');n.value=${JSON.stringify(text)};n.dispatchEvent(new Event('input'));return window.noteAPI.control('text',n.value)})()`);}
module.exports={primaryNote,noteText,writeNote};

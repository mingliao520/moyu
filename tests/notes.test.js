const test=require('node:test');
const assert=require('node:assert/strict');
const {EventEmitter}=require('node:events');
const {normalizeNotes,applyNotes,fitBounds,isOneNote,PRIMARY}=require('../src/notes-model');
const {validateConfig}=require('../src/config-store');
const {createNoteWindows}=require('../src/note-windows');
test('legacy note migrates and multiple independent notes round trip without replacing primary text',()=>{
  const migrated=normalizeNotes(undefined,'原有内容',{visible:true});
  assert.deepEqual(migrated,[{id:PRIMARY,kind:'text',text:'原有内容',open:true,pinned:false}]);
  const rows=normalizeNotes([...migrated,{id:'b',kind:'text',text:'第二条',open:false,pinned:true,bounds:{x:-1000,y:25,width:280,height:160}},
    {id:'one',kind:'onenote',text:'',open:true,pinned:true}], 'stale');
  const config=applyNotes({version:3,items:[],desktop:{},widgets:[]},rows);
  assert.equal(validateConfig(config).note,'原有内容');
  assert.deepEqual(normalizeNotes(config.notes,config.note),rows);
  assert.equal(normalizeNotes(undefined,'保留',{visible:false})[0].open,false);
  assert.equal(normalizeNotes(undefined,'保留',{collapsed:true})[0].text,'保留');
  assert.throws(()=>validateConfig({...config,notes:[rows[0],rows[0]]}),/重复/);
});
test('restore note Windows bounds on current monitor and only accept actual OneNote executable',()=>{
  const area={x:-1200,y:0,width:1200,height:800};
  assert.deepEqual(fitBounds({x:7000,y:-90,width:5000,height:2000},area),area);
  const a=fitBounds(undefined,area,0),b=fitBounds(undefined,area,1);
  assert.notDeepEqual(a,b);
  assert.ok(isOneNote({path:'C:\\Program Files\\Microsoft Office\\root\\Office16\\ONENOTE.EXE'}));
  assert.ok(!isOneNote({name:'OneNote',path:'C:/notepad.exe'}));
});
function fixture(){
  const windows=[],handlers=new Map(),writes=[],events=[];
  class Win extends EventEmitter{
    constructor(options){super();this.options=options;this.b={x:options.x,y:options.y,width:options.width,height:options.height};this.pin=options.alwaysOnTop;this.webContents=new EventEmitter();
      Object.assign(this.webContents,{send:()=>{},setWindowOpenHandler:()=>{},isDestroyed:()=>this.dead});windows.push(this);}
    getBounds(){return this.b;}setBounds(b){this.b=b;this.emit('move');}isDestroyed(){return !!this.dead;}setMenu(){}loadURL(url){this.url=url;this.webContents.mainFrame={url};}
    isMinimized(){return false;}show(){}showInactive(){}focus(){}setAlwaysOnTop(p){this.pin=p;}
    destroy(){this.dead=true;this.emit('closed');}
  }
  let scene='a';
  const control=createNoteWindows({BrowserWindow:Win,screen:{getDisplayMatching:()=>({workArea:{x:0,y:0,width:1280,height:800}})},ipcMain:{handle:(c,f)=>handlers.set(c,f)},
    getDesktop:()=>({getBounds:()=>({x:0,y:0,width:900,height:600})}),assertScene:id=>{if(id!==scene)throw Error('scene changed');},
    persist:(id,rows,enabled)=>writes.push({id,rows,enabled}),send:s=>events.push(s),notify:()=>{}});
  const call=(win,cmd,data)=>handlers.get('note:control')({sender:win.webContents,senderFrame:win.webContents.mainFrame},cmd,data);
  return {control,windows,writes,events,call,setScene:id=>scene=id};
}
test('each note is a separate top-level window, pin is independent, close/reopen preserves content, stale scene denied',async()=>{
  const f=fixture(),c=f.control,config={note:'旧笔记',widgets:[{type:'note',visible:true}],settings:{}};
  c.reset(config,'a');await c.desktop('sync',{enabled:true},'a');
  const a=f.windows[0];
  assert.equal(a.options.parent,undefined);assert.equal(a.pin,false);
  const r=await c.desktop('new',null,'a'),b=f.windows[1],bid=r.notes[1].id;
  await f.call(a,'text','一');await f.call(b,'text','二');
  assert.equal((await f.call(b,'pin')).ok,true);assert.equal(a.pin,false);assert.equal(b.pin,true);
  assert.equal(c.merge({...config,note:'过期'}).note,'一');
  assert.equal((await f.call(b,'close')).ok,true);assert.ok(b.dead);
  assert.equal(c.merge(config).notes[1].text,'二');assert.equal(c.merge(config).notes[1].open,false);
  await c.desktop('open',{id:bid},'a');assert.equal(f.windows.at(-1).pin,true);
  // Hide toggles windows, but does not erase data or change each note's open flag.
  await c.desktop('sync',{enabled:false},'a');assert.ok(f.windows.every(w=>w.dead));assert.equal(c.merge(config).notes[1].open,true);
  await c.desktop('sync',{enabled:true},'a');assert.equal(f.windows.filter(w=>!w.dead).length,2);
  await c.suspend();f.setScene('b');c.reset({...config,note:''},'b');await c.desktop('sync',{enabled:true},'b');
  assert.equal(c.merge(config).note,'');assert.equal(c.merge(config).notes.length,1);
  assert.equal((await f.call(a,'text','非法')).ok,false);
  assert.ok(f.writes.some(w=>w.id==='a'&&w.rows[1]?.text==='二'&&w.rows[1].pinned));
  await c.suspend();
});

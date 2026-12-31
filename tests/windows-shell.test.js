const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const path=require('node:path');
const os=require('node:os');
const {createShellMetadata,internetShortcutURL,openLocalItem}=require('../src/windows-shell');
const {fallbackName,canAutoName,reconcile}=require('../src/scene-model');
const {preparePath}=require('../src/storage');
const png='data:image/png;base64,aGVsbG8=';
async function fixture(t) {
  const root=await fs.mkdtemp(path.join(os.tmpdir(),'moyu-native-'));
  t.after(()=>fs.rm(root,{recursive:true,force:true}));
  return root;
}
test('Windows display names and native icon metadata are batched and cached',async t=>{
  const root=await fixture(t);
  const link=path.join(root,'办公 & 资料.lnk'),folder=path.join(root,'项目');
  await fs.writeFile(link,'test');await fs.mkdir(folder);
  const queried=[];
  const svc=createShellMetadata({platform:'win32',query:async paths=>{
    queried.push(paths);
    return paths.map(p=>({name:p===link?'办公 & 资料':'项目（本地化）',icon:png}));
  }});
  const [a,b]=await Promise.all([svc.describe(link),svc.describe(folder)]);
  assert.deepEqual(a,{name:'办公 & 资料',icon:png,exists:true,nativeName:true,nativeIcon:true});
  assert.equal(b.name,'项目（本地化）');
  assert.equal(b.icon,png);
  assert.equal(queried.length,1);
  assert.deepEqual(queried[0].slice().sort(),[link,folder].sort());
  assert.equal(await svc.describe(link),a);
  assert.equal(queried.length,1);
});
test('native shell failure falls back to associated Electron icon and shortcut name; missing path does not query',async t=>{
  const root=await fixture(t),link=path.join(root,'工具.lnk'),dir=path.join(root,'测试.lnk');
  await fs.writeFile(link,'test');await fs.mkdir(dir);
  let fallbackCalls=0;
  const svc=createShellMetadata({platform:'win32',query:async()=>{throw Error('blocked');},
    app:{getFileIcon:async()=>{fallbackCalls++;return {isEmpty:()=>false,toDataURL:()=>png};}}});
  assert.deepEqual(await svc.describe(link),{name:'工具',icon:png,exists:true,nativeName:false,nativeIcon:false});
  assert.equal((await svc.describe(dir)).name,'测试.lnk');
  assert.equal((await svc.describe(path.join(root,'missing.lnk'))).exists,false);
  assert.equal((await svc.describe('not-absolute')).exists,false);
  assert.equal(fallbackCalls,2);
});
test('shortcut display names hide only link suffix; manual names and scene identity are preserved',()=>{
  assert.equal(fallbackName('C:\\Users\\桌面\\软件.LNK'),'软件');
  assert.equal(fallbackName('D:/web.url'),'web');
  assert.equal(fallbackName('报告.pdf'),'报告.pdf');
  const target='C:\\桌面\\软件.lnk';
  assert.ok(canAutoName({name:'软件.lnk',target}));
  assert.ok(canAutoName({name:'软件',target}));
  assert.equal(canAutoName({name:'我的工具',target}),false);
  assert.equal(canAutoName({name:'软件.lnk',target,autoName:false}),false);
  const scan={entries:[{name:'软件.lnk',target,type:'exe',id:'scene-1'}]};
  const [added]=reconcile([],scan);
  assert.equal(added.name,'软件');
  assert.equal(added.sceneFile,'软件.lnk');
  assert.equal(added.target,target);
  const [renamed]=reconcile([{...added,name:'自定义',autoName:false}],scan);
  assert.equal(renamed.name,'自定义');
  assert.equal(renamed.autoName,false);
});
test('InternetShortcut files support UTF-8 and UTF-16 and refuse non-web protocols',()=>{
  const ini='[InternetShortcut]\r\nURL=https://example.com/文档?a=1&b=2\r\n';
  const value=new URL('https://example.com/文档?a=1&b=2').toString();
  assert.equal(internetShortcutURL(Buffer.from(ini)),value);
  const le=Buffer.from(ini,'utf16le');
  assert.equal(internetShortcutURL(Buffer.concat([Buffer.from([0xff,0xfe]),le])),value);
  assert.equal(internetShortcutURL(Buffer.concat([Buffer.from([0xfe,0xff]),Buffer.from(le).swap16()])),value);
  for(const scheme of ['file:///C:/Windows','javascript:alert(1)','ms-settings:']){
    assert.throws(()=>internetShortcutURL(Buffer.from('[InternetShortcut]\nURL='+scheme)));
  }
  assert.throws(()=>internetShortcutURL(Buffer.from('[Other]\nURL=https://example.com')));
});
test('opens original .lnk without reinterpreting target or args; URL links open through browser; missing file fails',async t=>{
  const root=await fixture(t),link=path.join(root,'工具 & 空格.lnk'),url=path.join(root,'官网.url'),dir=path.join(root,'文件夹.url');
  await fs.writeFile(link,'test');await fs.writeFile(url,'[InternetShortcut]\nURL=https://example.com/a');
  await fs.mkdir(dir);
  const launches=[];
  const shell={openPath:async target=>{launches.push(['path',target]);return '';},openExternal:async target=>{launches.push(['url',target]);}};
  assert.deepEqual(await openLocalItem(link,shell),{ok:true});
  assert.deepEqual(await openLocalItem(url,shell),{ok:true});
  assert.deepEqual(await openLocalItem(dir,shell),{ok:true});
  assert.equal((await openLocalItem(path.join(root,'missing.lnk'),shell)).missing,true);
  assert.deepEqual(launches,[['path',link],['url','https://example.com/a'],['path',dir]]);
  const collected=path.join(root,'场景1');await fs.mkdir(collected);
  assert.deepEqual(await preparePath(link,collected),{target:link,kind:'file',copied:false});
  assert.deepEqual(await preparePath(url,collected),{target:url,kind:'file',copied:false});
  assert.deepEqual(await fs.readdir(collected),[]);
});

test('Electron fallback chooses the highest real icon scale representation without manufactured pixels',async t=>{
  const root=await fixture(t),target=path.join(root,'legacy.exe');
  await fs.writeFile(target,'test');
  let options;
  const svc=createShellMetadata({platform:'win32',query:async()=>[],app:{getFileIcon:async()=>({
    isEmpty:()=>false,getScaleFactors:()=>[1,1.5,2],toDataURL:o=>{options=o;return png;}
  })}});
  assert.equal((await svc.describe(target)).icon,png);
  assert.deepEqual(options,{scaleFactor:2});
});

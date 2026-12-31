// Windows-only: create genuine shell shortcuts with parameters/custom icon.
// Does not launch programs, modify the Windows desktop, or require administrator.
const {app,shell,nativeImage}=require('electron');
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const path=require('node:path');
const os=require('node:os');
const {createShellMetadata,openLocalItem}=require('../src/windows-shell');
const {preparePath}=require('../src/storage');
app.whenReady().then(async()=>{
  if(process.platform!=='win32'){console.log('SKIP: requires Windows');app.exit(0);return;}
  const root=await fs.mkdtemp(path.join(os.tmpdir(),'moyu-windows-shell-'));
  try {
    const target=process.execPath, shortcut=path.join(root,'测试 软件 & 图标.lnk');
    const options={target,cwd:root,args:'--example "带 空格"',icon:path.resolve(__dirname,'../build/icon.ico'),iconIndex:0};
    assert.ok(shell.writeShortcutLink(shortcut,'create',options));
    const stored=shell.readShortcutLink(shortcut);
    assert.equal(stored.args,options.args);
    assert.equal(stored.cwd,root);
    const service=createShellMetadata({app});
    const metadata=await service.describe(shortcut);
    assert.equal(metadata.name,'测试 软件 & 图标');
    assert.ok(metadata.nativeName && metadata.nativeIcon,'Windows Shell metadata must succeed without fallback');
    assert.match(metadata.icon,/^data:image\/png;base64,/);
    const image=nativeImage.createFromDataURL(metadata.icon);
    const dimensions=image.getSize();
    assert.ok(dimensions.width>=128&&dimensions.height>=128,'Known 256px shortcut icon must not be reduced to a 32px source: '+JSON.stringify(dimensions));
    const folder=path.join(root,'真实文件夹');await fs.mkdir(folder);
    const folderInfo=await service.describe(folder);
    assert.equal(folderInfo.name,'真实文件夹');
    assert.ok(folderInfo.nativeName && folderInfo.nativeIcon);
    assert.match(folderInfo.icon,/^data:image\/png;base64,/);
    const prepared=await preparePath(shortcut,folder);
    assert.equal(prepared.target,shortcut);
    assert.equal(prepared.copied,false);
    const launches=[];
    const fakeShell={openPath:async p=>{launches.push(p);return '';},openExternal:async p=>{launches.push(p);}};
    assert.deepEqual(await openLocalItem(prepared.target,fakeShell),{ok:true});
    const url=path.join(root,'官网.url');
    await fs.writeFile(url,'[InternetShortcut]\r\nURL=https://example.com/');
    assert.equal((await service.describe(url)).name,'官网');
    assert.deepEqual(await openLocalItem(url,fakeShell),{ok:true});
    assert.deepEqual(launches,[shortcut,'https://example.com/']);
    console.log('Windows shortcuts smoke passed');
  } finally {await fs.rm(root,{recursive:true,force:true});}
  app.exit(0);
}).catch(error=>{console.error(error);app.exit(1);});

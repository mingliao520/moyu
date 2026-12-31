// Native Windows shell metadata. Never execute/open a shortcut to read its icon.
const path = require('node:path');
const fs = require('node:fs/promises');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const { fallbackName, basename } = require('./scene-model');
const exec = promisify(execFile);
const localPath = target => typeof target === 'string' && path.isAbsolute(target) &&
  !/^[\\/]{2}/.test(target) && !target.includes('\0') && target.length <= 4096;

// Constant script; paths are data in a base64 JSON environment variable, never code.
// SHGetFileInfo resolves localized display names, associated icons and .lnk icon
// locations/indices using Explorer's shell, including folder customizations.
const SCRIPT = String.raw`
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)
Add-Type -ReferencedAssemblies System.Drawing -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
using System.Drawing;
using System.Drawing.Imaging;
using System.IO;
public static class MoyuShellInfo {
  [StructLayout(LayoutKind.Sequential, CharSet=CharSet.Unicode)]
  public struct Info {
    public IntPtr hIcon;
    public int iIcon;
    public uint dwAttributes;
    [MarshalAs(UnmanagedType.ByValTStr, SizeConst=260)] public string displayName;
    [MarshalAs(UnmanagedType.ByValTStr, SizeConst=80)] public string typeName;
  }
  [DllImport("shell32.dll", CharSet=CharSet.Unicode, EntryPoint="SHGetFileInfoW", ExactSpelling=true)]
  private static extern IntPtr SHGetFileInfo(string path, uint attr, out Info info, uint size, uint flags);
  [DllImport("user32.dll")] private static extern bool DestroyIcon(IntPtr icon);
  public static string[] Describe(string path) {
    Info info;
    IntPtr ok = SHGetFileInfo(path, 0, out info, (uint)Marshal.SizeOf(typeof(Info)), 0x100 | 0x200 | 0x20);
    string name = ok == IntPtr.Zero ? "" : info.displayName;
    string png = "";
    if (info.hIcon != IntPtr.Zero) {
      try {
        using (Icon icon = Icon.FromHandle(info.hIcon))
        using (Bitmap bitmap = icon.ToBitmap())
        using (MemoryStream stream = new MemoryStream()) {
          bitmap.Save(stream, ImageFormat.Png);
          png = "data:image/png;base64," + Convert.ToBase64String(stream.ToArray());
        }
      } catch {} finally { DestroyIcon(info.hIcon); }
    }
    return new string[] { name ?? "", png };
  }
}
'@
$paths = ConvertFrom-Json ([Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($env:MOYU_SHELL_PATHS)))
$rows = foreach ($p in $paths) {
  try {
    $data = [MoyuShellInfo]::Describe([string]$p)
    @{name=$data[0]; icon=$data[1]}
  } catch { @{name=''; icon=''} }
}
ConvertTo-Json -InputObject @($rows) -Compress
`;
const encodedScript = Buffer.from(SCRIPT, 'utf16le').toString('base64');
async function queryWindows(paths) {
  const powershell = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  const { stdout } = await exec(powershell, ['-NoLogo','-NoProfile','-NonInteractive','-STA','-EncodedCommand',encodedScript], {
    windowsHide:true, timeout:8000, maxBuffer:2*1024*1024, encoding:'utf8',
    env:{...process.env, MOYU_SHELL_PATHS:Buffer.from(JSON.stringify(paths),'utf8').toString('base64')}
  });
  const rows=JSON.parse(stdout.replace(/^\uFEFF/,'').trim());
  return Array.isArray(rows) && rows.length===paths.length ? rows : [];
}

function createShellMetadata({app, platform=process.platform, query=queryWindows, stat=fs.stat}={}) {
  const cache=new Map(), waiting=[];
  let running=false, timer;
  async function describeBatch() {
    if(running)return;
    running=true;
    try {
      while(waiting.length) {
        const batch=waiting.splice(0,8);
        let native=[];
        if(platform==='win32')try {native=await query(batch.map(x=>x.target));}catch{}
        await Promise.all(batch.map(async ({target,resolve,isDirectory},i)=>{
          const row=native[i]||{};
          const nativeName=typeof row.name==='string' && !!row.name;
          const name=nativeName ? row.name : (isDirectory?basename(target):fallbackName(target));
          let icon=typeof row.icon==='string' && /^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(row.icon) ? row.icon : '';
          const nativeIcon=!!icon;
          if(!icon)try {
            const image=await app.getFileIcon(target,{size:'large'});
            if(!image.isEmpty())icon=image.toDataURL();
          }catch{}
          resolve({name,icon,exists:true,nativeName,nativeIcon});
        }));
      }
    } finally {running=false;}
  }
  async function describe(target) {
    const empty={name:fallbackName(target),icon:'',exists:false,nativeName:false,nativeIcon:false};
    if(!localPath(target))return empty;
    const previous=cache.get(target);
    if(previous && Date.now()-previous.at<5*60*1000)return previous.promise;
    const promise=(async()=>{
      let info;try {info=await stat(target);}catch{return empty;}
      return new Promise(resolve=>{
        waiting.push({target,resolve,isDirectory:info.isDirectory()});
        if(!running){clearTimeout(timer);timer=setTimeout(describeBatch,15);}
      });
    })();
    cache.set(target,{at:Date.now(),promise});
    if(cache.size>512)cache.delete(cache.keys().next().value);
    return promise;
  }
  return {describe};
}

// Internet shortcuts are text-based INI files, commonly UTF-8 or UTF-16.
function internetShortcutURL(buffer) {
  if(!Buffer.isBuffer(buffer) || buffer.length>64*1024)throw Error('网址快捷方式过大或无效');
  let text;
  if(buffer[0]===0xff && buffer[1]===0xfe)text=buffer.subarray(2).toString('utf16le');
  else if(buffer[0]===0xfe && buffer[1]===0xff)text=Buffer.from(buffer.subarray(2)).swap16().toString('utf16le');
  else text=buffer.toString('utf8').replace(/^\uFEFF/,'');
  let inSection=false;
  for(const line of text.split(/\r?\n/)) {
    const section=line.trim().match(/^\[([^\]]+)\]$/);
    if(section){inSection=section[1].toLowerCase()==='internetshortcut';continue;}
    const match=inSection && line.match(/^\s*URL\s*=\s*(.*?)\s*$/i);
    if(match){
      const url=new URL(match[1]);
      if(!['http:','https:'].includes(url.protocol))throw Error('仅允许打开 http 或 https 网址快捷方式');
      return url.toString();
    }
  }
  throw Error('网址快捷方式没有有效的 URL');
}
async function openLocalItem(target,shell,{stat=fs.stat,open=fs.open}={}) {
  if(typeof target!=='string'||!path.isAbsolute(target))return {ok:false,missing:true,error:'路径无效'};
  let info;
  try{info=await stat(target);}catch{return {ok:false,missing:true,error:'路径不存在或已移动'};}
  try {
    if(info.isFile() && /\.url$/i.test(target)) {
      // Bounded read even if the file changes after stat.
      if(info.size>64*1024)throw Error('网址快捷方式过大或无效');
      const handle=await open(target,'r');
      try {
        const data=Buffer.alloc(64*1024+1);
        const {bytesRead}=await handle.read(data,0,data.length,0);
        await shell.openExternal(internetShortcutURL(data.subarray(0,bytesRead)));
      } finally {await handle.close();}
      return {ok:true};
    }
    // Pass the original .lnk to Windows, retaining arguments, start-in folder,
    // custom icon, advertised/MSI and packaged-app shortcut semantics.
    const error=await shell.openPath(target);
    return error?{ok:false,error}:{ok:true};
  }catch(error){return {ok:false,error:error.message||'无法打开项目'};}
}
module.exports={createShellMetadata,internetShortcutURL,openLocalItem};

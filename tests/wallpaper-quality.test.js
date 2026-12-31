const test=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm');
const fs=require('node:fs');
const path=require('node:path');
function fixture(){
  const style=()=>({setProperty(k,v){this[k]=String(v)},getPropertyValue(k){return this[k]||''}});
  const classes=new Set(),root={style:style(),classList:{toggle(k,on){if(on)classes.add(k);else classes.delete(k)}},clientWidth:1920,clientHeight:1080};
  const layer={style:style(),parentElement:root,append(media){this.media=media}};
  const canvas={width:0,height:0,style:{},getBoundingClientRect:()=>({width:34,height:22})};
  const draws=[],ctx={clearRect(){},drawImage(...args){draws.push(args)}};
  canvas.getContext=()=>ctx;
  const resolution={textContent:'',hidden:true};
  class FakeVideo{}
  const document={hidden:false,getElementById:id=>id==='preview'?canvas:id==='wallpaperResolution'?resolution:null,
    addEventListener(){},createElement(){
      const img={naturalWidth:3840,naturalHeight:2160,removeAttribute(){},remove(){}};
      Object.defineProperty(img,'src',{get(){return this.url},set(value){this.url=value;queueMicrotask(()=>this.onload?.())}});
      return img;
    }};
  const window={devicePixelRatio:2,addEventListener(){},moyu:{wallpaperURL:file=>'file:///'+file}};
  const context={document,window,HTMLVideoElement:FakeVideo,setTimeout,clearTimeout};
  const source=fs.readFileSync(path.join(__dirname,'../src/wallpaper.js'),'utf8');
  const create=vm.runInNewContext(source+'\ncreateWallpaper',context);
  return {wallpaper:create(layer,()=>{}),layer,root,classes,canvas,resolution,draws,ctx};
}
test('sharp wallpaper uses no filter or enlarged surface; custom blur and overlay still work',()=>{
  const {wallpaper,layer,root,classes}=fixture();
  wallpaper.adjust({blur:0,overlay:0,fit:'cover'});
  assert.equal(layer.style['--wallpaper-filter'],'none');
  assert.equal(layer.style['--wallpaper-inset'],'0px');
  assert.equal(classes.has('has-wallpaper-overlay'),false);
  wallpaper.adjust({blur:5,overlay:.4,fit:'contain'});
  assert.equal(layer.style['--wallpaper-filter'],'blur(5px)');
  assert.equal(layer.style['--wallpaper-inset'],'-7.5px');
  assert.equal(root.style['--bg-overlay'],'0.4');
  assert.equal(classes.has('has-wallpaper-overlay'),true);
  wallpaper.adjust({blur:0,overlay:0,fit:'contain'});
  assert.equal(layer.style['--wallpaper-filter'],'none');
  assert.equal(classes.has('has-wallpaper-overlay'),false);
});
test('wallpaper displays original file, reports natural dimensions and uses high-DPI settings-only preview',async()=>{
  const {wallpaper,layer,canvas,resolution,draws,ctx}=fixture();
  const original='D:/wallpaper #1.png';
  assert.equal(await wallpaper.show({type:'image',image:original,blur:0,overlay:0,fit:'contain'}),true);
  assert.equal(layer.media.src,'file:///'+original);
  assert.equal(layer.media.naturalWidth,3840);
  assert.equal(canvas.width,68);assert.equal(canvas.height,44);
  assert.equal(ctx.imageSmoothingQuality,'high');
  assert.ok(draws.length>0);
  assert.match(resolution.textContent,/3840 × 2160.*满足/);
  assert.equal(resolution.hidden,false);
  // A quality reset never reloads or replaces the original media.
  const before=layer.media;
  wallpaper.adjust({blur:0,overlay:0,fit:'cover'});
  assert.equal(layer.media,before);
});

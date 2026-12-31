// Offline Electron integration test. Only the isolated test partition is routed
// to these synthetic pages. No requests or accounts on the real sites are used.
const { app, session } = require('electron');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'moyu-video-'));
app.setPath('userData', dir);
app.disableHardwareAcceleration();
fs.writeFileSync(path.join(dir,'desktop-config.json'),JSON.stringify({version:3,items:[],desktop:{},widgets:[{id:'note',type:'note',visible:false}]}));

const fixture = `<!doctype html><meta charset="utf-8">
<style>body{margin:0;background:#123;color:white}video{width:400px;height:500px;object-fit:cover}</style>
<video muted autoplay playsinline></video>
<script>
const v = document.querySelector('video');
const canvas = document.createElement('canvas'), ctx=canvas.getContext('2d');
function frame() {
  const {width:w,height:h} = canvas;
  ctx.fillStyle='#252c63';ctx.fillRect(0,0,w,h);
  ctx.fillStyle='#8977ec';ctx.fillRect(0,0,w,h*.18);
  ctx.fillStyle='#97c5ff';ctx.fillRect(0,h*.82,w,h*.18);
  ctx.strokeStyle='white';ctx.lineWidth=6;ctx.strokeRect(3,3,w-6,h-6);
  ctx.fillStyle='white';ctx.font='32px sans-serif';ctx.textAlign='center';
  ctx.fillText(w + ' × ' + h,w/2,h/2);
}
function resize(w,h) {canvas.width=w;canvas.height=h;frame()}
resize(360,640);
v.srcObject = canvas.captureStream(15);
setInterval(frame,100);
v.play();
</script>`;

const sleep = (ms = 80) => new Promise((resolve) => setTimeout(resolve, ms));
async function until(label, check) {
  const end = Date.now() + 6000;
  while (Date.now() < end) {
    if (await check()) return;
    await sleep();
  }
  throw Error('Timeout: ' + label);
}

async function run(win) {
  const wc = win.webContents;
  const run = (s) => wc.executeJavaScript(s);
  const query = (s) => 'document.querySelector(' + JSON.stringify(s) + ')';
  const click = async (s) => {
    await run(query(s) + '.click();true');
    await sleep();
  };
  const rect = () =>
    run(
      `(()=>{const {x,y,width,height}=document.querySelector('.video-stage').getBoundingClientRect();return {x,y,width,height}})()`
    );
  const view = () => win.contentView.children.find((item) => item.webContents && item.webContents !== wc);
  const inPage = (s) => view().webContents.executeJavaScript(s);
  const fitted = () => view() && inPage('!!document.querySelector("video:popover-open")');
  const add = async () => {
    await run(
      `document.getElementById('desktopItems').dispatchEvent(new MouseEvent('contextmenu',{clientX:890,clientY:300,bubbles:true,cancelable:true}));Array.from(document.querySelectorAll('#contextMenu button')).find(b=>b.textContent==='添加组件').click();true`
    );
    await click('[data-add-widget="video"]');
  };
  const measure = async (label, ratio) => {
    await until(label, async () => {
      const r = await rect();
      return (
        Math.abs(r.width / r.height - ratio) < 0.01 && (await fitted()) && view().getBounds().width === r.width
      );
    });
    const stage = await rect();
    assert.deepEqual(view().getBounds(), stage);
    const css = await inPage(
      `(()=>{const v=document.querySelector('video');const r=v.getBoundingClientRect();return [getComputedStyle(v).objectFit, Math.abs(r.width-innerWidth)<2, Math.abs(r.height-innerHeight)<2]})()`
    );
    assert.deepEqual(css, ['contain', true, true]);
    console.log(label, stage);
  };
  win.setContentSize(1366, 768);
  await until('desktop', () => run('!!document.querySelector("#settingsButton") && innerWidth === 1366'));
  assert.equal(await run('!!document.querySelector(".widget.video")'), false);
  const desktopRects = () =>
    run(`Array.from(document.querySelectorAll('.widget:not(.video),.desktop-item'),el=>{
    const {x,y,width,height}=el.getBoundingClientRect();
    return [x,y,width,height];
  })`);
  const originalDesktop = await desktopRects();
  assert.ok(originalDesktop.every(([x, y, w, h]) => x >= 8 && y >= 8 && x + w <= 1366 - 8 && y + h <= 768 - 8));
  await add();
  assert.equal(view(), undefined);
  const dragVideo = async (x, y) => {
    const start = await run(
      `(()=>{const {left,top}=document.querySelector('.video').getBoundingClientRect();return {x:left+40,y:top+18}})()`
    );
    wc.sendInputEvent({ type: 'mouseMove', ...start });
    wc.sendInputEvent({
      type: 'mouseDown',
      button: 'left',
      modifiers: ['leftButtonDown'],
      ...start,
      clickCount: 1,
    });
    await sleep();
    wc.sendInputEvent({ type: 'mouseMove', button: 'left', modifiers: ['leftButtonDown'], x: x + 40, y: y + 18 });
    await sleep();
    wc.sendInputEvent({ type: 'mouseUp', button: 'left', x: x + 40, y: y + 18, clickCount: 1 });
    await sleep();
  };
  await dragVideo(0, 0);
  assert.deepEqual(
    await run(
      "const videoRect=document.querySelector('.video').getBoundingClientRect();[videoRect.left,videoRect.top]"
    ),
    [8, 8]
  );
  await dragVideo(64, 70);
  assert.equal(await run("document.querySelector('.video').getBoundingClientRect().left"), 64);
  assert.equal(await run("!!document.elementFromPoint(100,130).closest('.video')"), true);
  assert.deepEqual(await desktopRects(), originalDesktop);
  await click('.video-link button');
  assert.equal(view(), undefined);
  await run(`document.querySelector('.video-link input').value='分享视频 https://v.douyin.com/test/ 复制链接'`);
  await click('.video-link button');
  await until('video page visible', () => view()?.getVisible());
  assert.deepEqual(await inPage('[typeof require,typeof window.moyu,typeof process]'), [
    'undefined',
    'undefined',
    'undefined',
  ]);
  assert.equal(await inPage('getComputedStyle(document.documentElement).scrollbarWidth'), 'auto');
  await measure('portrait', 9 / 16);
  await inPage('resize(640,360)');
  await measure('landscape', 16 / 9);
  await dragVideo(120, 330);
  await until('live player over widgets', () => view().getVisible() && view().getBounds().x === 131);
  const beforeMax = await rect();
  await run(
    `document.querySelector('#profileButton').dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,cancelable:true}));true`
  );
  await run(
    `document.querySelector('#profileQuery').value='test';document.querySelector('#profileQuery').dispatchEvent(new Event('input'));true`
  );
  await until('profile search stays above video', () => !view().getVisible());
  await click('#closeProfileSearch');
  await until('search closed', () => view().getVisible());
  assert.deepEqual(await desktopRects(), originalDesktop);
  await click('.video-maximize');
  await until('maximize', () => view().getBounds().width === 1366 - 22);
  assert.deepEqual(await desktopRects(), originalDesktop);
  await run(
    `document.querySelector('.video .widget-header').dispatchEvent(new MouseEvent('dblclick',{bubbles:true}));true`
  );
  await until('restore', () => view().getBounds().width === beforeMax.width);
  assert.deepEqual(await rect(), beforeMax);
  assert.deepEqual(view().getBounds(), beforeMax);
  await click('[data-video="page"]');
  await until('original site', async () => !(await fitted()));
  assert.equal(await inPage('getComputedStyle(document.querySelector("video")).objectFit'), 'cover');
  await click('[data-video="auto"]');
  await until('return to player', fitted);
  await click('[data-video="play"]');
  await until('pause', () => inPage('document.querySelector("video").paused'));
  await click('[data-video="play"]');
  await until('play', () => inPage('!document.querySelector("video").paused'));
  await click('[data-video="mute"]');
  await until('unmute', () => inPage('!document.querySelector("video").muted'));
  const current = view();
  await run(
    `document.querySelector('.video .widget-grip').dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowLeft'}))`
  );
  await until('manual resize', async () => view().getBounds().width === (await rect()).width);
  const manual = await rect();
  assert.ok(manual.width / manual.height < 16 / 9);
  assert.equal(await inPage('getComputedStyle(document.querySelector("video")).objectFit'), 'contain');
  await click('#settingsButton');
  await until('no view over dialog', () => !view().getVisible());
  await click('[data-tab="widgets"]');
  await click('[data-widget="date"]');
  await click('#modalClose');
  await until('resume view', () => view().getVisible());
  assert.equal(current, view());
  await click('.video .widget-collapse');
  await until(
    'silent collapsed view',
    async () =>
      !view().getVisible() &&
      view().webContents.isAudioMuted() &&
      (await inPage('document.querySelector("video").paused'))
  );
  await click('.video .widget-collapse');
  await until('restore view', () => view().getVisible());
  await click('.video .widget-hide');
  await until('release hidden view', () => !view());
  await add();
  await click('[data-site="1"]');
  await until('second platform', () => view()?.getVisible());
  assert.ok(view().webContents.getURL().startsWith('https://www.bilibili.com/'));
  const verifyScroll = async () => {
    const css = await inPage(`[document.documentElement,document.querySelector('main')].map(el=>{
      const style=getComputedStyle(el);
      return [style.scrollbarWidth,style.scrollbarGutter,el.clientWidth===el.offsetWidth,el.scrollHeight>el.clientHeight];
    })`);
    assert.deepEqual(css, [
      ['none', 'auto', true, true],
      ['none', 'auto', true, true],
    ]);
    assert.equal(await inPage('document.documentElement.clientWidth===innerWidth'), true);
  };
  await until('Bilibili fitted player', fitted);
  await verifyScroll();
  await click('[data-video="page"]');
  await until('Bilibili page mode', async () => !(await fitted()));
  await verifyScroll();
  view().webContents.sendInputEvent({
    type: 'mouseWheel',
    x: 180,
    y: 60,
    deltaX: 0,
    deltaY: -100,
    canScroll: true,
  });
  await until('page wheel scroll', () => inPage('window.scrollY>0'));
  await inPage("location.href='https://www.bilibili.com/video/BV11111/';true");
  await until(
    'Bilibili video navigation',
    () => view()?.getVisible() && view().webContents.getURL().includes('/video/')
  );
  await verifyScroll();
  await click('[data-video="auto"]');
  await until('Bilibili video refit', fitted);
  await verifyScroll();
  await inPage("location.href='https://unrelated.invalid/';true");
  await sleep(200);
  assert.ok(view().webContents.getURL().startsWith('https://www.bilibili.com/'));
  await click('[data-video="home"]');
  await until('return home', () => !view());
  await run(`document.querySelector('.video-link input').value='https://www.douyin.com/offline'`);
  await click('.video-link button');
  await until('recoverable load error', () =>
    run(`!!document.querySelector('.video-stage[data-status="error"]')`)
  );
  assert.equal(view(), undefined);
  await click('[data-video="retry"]');
  await until('retry', () => view()?.getVisible());
  await click('[data-video="home"]');
  await until('stop after retry', () => !view());
  await click('#settingsButton');
  await click('.primary-button');
  await sleep(300);
  const data = JSON.parse(fs.readFileSync(path.join(dir, 'desktop-config.json')));
  assert.ok(data.widgets.some((w) => w.type === 'video' && w.visible && w.autoFit === true && w.size));
  assert.ok(!JSON.stringify(data).includes('douyin.com'));
  console.log(
    'PASS Bilibili scrollbar hiding and wheel scrolling, video floating drag, maximize and restore, lifecycle, controls, native bounds and sandbox'
  );
}

app.once('browser-window-created', (_e, win) => {
  const ses = session.fromPartition('moyu-video');
  let failed = false;
  ses.protocol.handle('https', (request) => {
    if (request.url.endsWith('/offline') && !failed) {
      failed = true;
      return new Response('Unavailable', { status: 503 });
    }
    const scrollbars = `<style>
      html,main { overflow-y:scroll; scrollbar-width:auto!important; scrollbar-gutter:stable!important }
      ::-webkit-scrollbar { display:block!important; width:22px!important }
      body { min-height:300vh } main {width:160px;height:55px}
    </style><main><div style="height:500px">评论区</div></main>`;
    const page = request.url.startsWith('https://www.bilibili.com/') ? fixture + scrollbars : fixture;
    return new Response(page, { headers: { 'Content-Type': 'text/html; charset=UTF-8' } });
  });
  win.webContents.once('did-finish-load', () => {
    run(win)
      .then(() => app.exit(0))
      .catch((e) => {
        console.error(e);
        app.exit(1);
      });
  });
});
setTimeout(() => {
  console.error('video test timeout');
  app.exit(1);
}, 40000);
app.on('quit', () => fs.rmSync(dir, { recursive: true, force: true }));
require('../main.js');

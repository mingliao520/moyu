const test = require('node:test');
const assert = require('node:assert/strict');
const { parse, fromText } = require('../src/video-links');
const { fitVideo, widgetLayout, intersects, itemLayout } = require('../src/layout');

test('URLs and pasted share messages keep a supported secure destination', () => {
  assert.deepEqual(fromText('6.12 复制打开抖音，看看这段视频 https://v.douyin.com/abc/ 8/31'), {
    name: '抖音',
    url: 'https://v.douyin.com/abc/',
  });
  assert.equal(
    fromText('https://www.iesdouyin.com/share/video/12345/?source=share').url,
    'https://www.douyin.com/video/12345'
  );
  assert.equal(fromText('【教程】https://b23.tv/aBc。，').url, 'https://b23.tv/aBc');
  assert.equal(parse('https://www.bilibili.com/video/BV11111/?p=2').name, '哔哩哔哩');
});

test('unrecognized websites and unsafe URL shapes are never opened', () => {
  for (const candidate of [
    null,
    '',
    'http://www.douyin.com',
    'https:douyin.com',
    'file:///tmp/1',
    'javascript:alert(1)',
    'https://example.com/?q=douyin.com',
    'https://notdouyin.com',
    'https://douyin.com.example.org/',
    'https://bilibili.com@unknown.test/',
    'https://me:pw@douyin.com/',
    'https://douyin.com:8080/',
    'https://b23.tv/\\a',
  ]) {
    assert.equal(parse(candidate), null, String(candidate));
    assert.equal(fromText(candidate), null, String(candidate));
  }
});

test('video rotation keeps other widgets fixed, retains a shortcut and preserves the frame ratio', () => {
  const w = 1440,
    h = 900;
  const start = widgetLayout(
    ['clock', 'calendar', 'todo', 'note', 'video'].map((type) => ({ type })),
    w,
    h
  );
  const rest = start.filter((b) => b.type !== 'video');
  let boxes = start;
  for (const ratio of [16 / 9, 1, 9 / 16, 4 / 3]) {
    boxes = fitVideo(boxes, ratio, w, h);
    const box = boxes.find((b) => b.type === 'video');
    assert.ok(Math.abs((box.w - 22) / (box.h - 84) - ratio) < 0.01);
    assert.deepEqual(
      boxes.filter((b) => b !== box),
      rest
    );
    assert.ok(rest.every((other) => !intersects(box, other, 8)));
    assert.ok(itemLayout([{ id: 1 }], { iconSize: 110, showLabels: true }, w, h, boxes));
  }
});

test('a compact or collapsed player stays put when the requested aspect cannot fit', () => {
  const boxes = [{ type: 'video', x: 400, y: 0, w: 280, h: 270 }];
  assert.equal(fitVideo(boxes, 1 / 10, 680, 520), boxes);
  for (const r of [0, NaN, Infinity, -1]) assert.equal(fitVideo(boxes, r, 680, 520), boxes);
  boxes[0].h = 42;
  assert.equal(fitVideo(boxes, 16 / 9, 680, 520), boxes);
});

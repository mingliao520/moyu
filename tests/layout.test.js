const test = require('node:test');
const assert = require('node:assert/strict');
const { widgetLayout, itemLayout, intersects } = require('../src/layout');

const widgets = ['clock', 'calendar', 'todo', 'note', 'recent', 'system'].map((type) => ({ type }));
function assertVisible(boxes, width, height) {
  for (const [i, box] of boxes.entries()) {
    assert.ok(box.w > 0 && box.h > 0 && box.x >= 0 && box.y >= 0);
    assert.ok(box.x + box.w <= width && box.y + box.h <= height, JSON.stringify(box));
    assert.ok(!boxes.slice(i + 1).some((other) => intersects(box, other)), JSON.stringify(box));
  }
}
test('all visibility combinations fit inside the area left by a side or bottom Dock', () => {
  for (const [width, height] of [
    [610, 452],
    [714, 337],
    [962, 446],
    [1284, 580],
    [1920, 990],
    [3300, 1200],
  ]) {
    for (let mask = 0; mask < 64; mask++) {
      const shown = widgets.filter((w, i) => mask & (1 << i));
      const boxes = widgetLayout(shown, width, height);
      assert.equal(boxes.length, shown.length);
      assertVisible(boxes, width, height);
      const result = itemLayout([{ id: 1 }], { iconSize: 110, showLabels: true }, width, height, boxes);
      assert.ok(result);
      assertVisible([...boxes, ...result.pages[0]], width, height);
    }
  }
});
test('legacy defaults adapt without altering imported positions or data', () => {
  const previous = [
    { type: 'clock', x: 28, y: 26, w: 260, h: 116 },
    { type: 'calendar', x: 580, y: 26, w: 245, h: 175 },
    { type: 'note', x: 304, y: 26, w: 260, h: 205 },
  ];
  const saved = JSON.stringify(previous);
  const boxes = widgetLayout(previous, 1350, 730);
  assert.ok(boxes.find((b) => b.type === 'calendar').h > 260);
  assert.deepEqual(
    boxes,
    widgetLayout(
      previous.map(({ type }) => ({ type })),
      1350,
      730
    )
  );
  assert.equal(JSON.stringify(previous), saved);
});
test('custom anchors and conflicting off-screen positions do not obstruct other widgets', () => {
  const anchored = widgets.map((widget, i) => ({ ...widget, anchor: { x: i % 2 ? 5 : -1, y: 7 } }));
  for (const [width, height] of [
    [610, 452],
    [1100, 555],
    [1930, 1100],
  ]) {
    assertVisible(widgetLayout(anchored, width, height), width, height);
  }
});
test('duplicate or off-screen icons stay accessible across pages in both placement modes', () => {
  const items = Array.from({ length: 90 }, (_, i) => ({ id: i, x: i % 2 ? -1 : 6000, y: 20 }));
  for (const layout of ['free', 'grid']) {
    const boxes = widgetLayout(widgets, 714, 337);
    const { pages } = itemLayout(items, { layout, iconSize: '110', showLabels: true }, 714, 337, boxes);
    assert.ok(pages.length > 1);
    for (const page of pages) assertVisible([...boxes, ...page], 714, 337);
    assert.deepEqual(
      pages.flat().map((b) => b.item),
      items
    );
  }
});

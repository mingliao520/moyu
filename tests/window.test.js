const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { windowOptions, windowBounds, createDesktopWindow } = require('../src/desktop-window');
const { widgetLayout, desktopItemsLayout, minimum, intersects } = require('../src/layout');

const main = { id: 5, workArea: { x: 0, y: 0, width: 1366, height: 728 } };
const left = { id: 7, workArea: { x: -1601, y: -30, width: 1601, height: 860 } };

test('legacy and invalid preferences start full-width and locked', () => {
  for (const input of [
    null,
    undefined,
    {},
    { width: '50%', locked: 'false', position: { x: 1, y: Infinity, displayId: 1 } },
  ]) {
    assert.deepEqual(windowOptions(input), { width: 'full', locked: true, position: null });
  }
  assert.deepEqual(windowBounds(left.workArea, windowOptions()), left.workArea);
  assert.deepEqual(windowBounds(left.workArea, windowOptions({ width: 'half' })), {
    x: -801,
    y: -30,
    width: 801,
    height: 860,
  });
  const position = { x: 1e5, y: -1e5, displayId: 5 };
  const safe = windowBounds(main.workArea, windowOptions({ width: 'half', position }));
  assert.ok(safe.x + safe.width * 0.65 <= 1366 && safe.y + safe.height * 0.35 >= 0);
});

function simulatedWindow(initial) {
  const screen = {
    cursor: { x: 1000, y: 350 },
    displays: [main, left],
    getCursorScreenPoint() {
      return this.cursor;
    },
    getDisplayNearestPoint(point) {
      return point.x < 0 ? left : main;
    },
    getAllDisplays() {
      return this.displays;
    },
    getDisplayMatching() {
      return main;
    },
  };
  const controller = createDesktopWindow(screen, initial);
  let rect = controller.bounds();
  const win = Object.assign(new EventEmitter(), {
    isDestroyed: () => false,
    isFullScreen: () => false,
    webContents: new EventEmitter(),
    getBounds: () => ({ ...rect }),
    setBounds: (next) => {
      rect = { ...next };
    },
    setPosition: (x, y) => {
      rect = { ...rect, x, y };
    },
  });
  controller.attach(win);
  return { controller, screen, win };
}

test('drag offsets are stable and saved relative to the destination work area', () => {
  const options = { width: 'half', locked: false };
  const { controller, screen, win } = simulatedWindow(options);
  const start = win.getBounds();
  controller.move('start');
  screen.cursor = { x: 950, y: 385 };
  controller.move('move');
  controller.move('move');
  assert.deepEqual(win.getBounds(), { ...start, x: 633, y: 35 });
  controller.move('cancel');
  assert.deepEqual(win.getBounds(), start);
  controller.move('start');
  assert.equal(controller.move('end'), null);
  controller.move('start');
  screen.cursor = { x: -1150, y: 420 };
  controller.move('move');
  assert.equal(win.getBounds().width, 683);
  const position = controller.move('end');
  assert.equal(position.displayId, left.id);
  const actual = win.getBounds();
  assert.equal(actual.width, 801);
  assert.equal(actual.height, 860);
  const restored = simulatedWindow({ ...options, position });
  assert.deepEqual(restored.win.getBounds(), actual);
  restored.screen.displays = [main];
  restored.controller.fit();
  assert.deepEqual(restored.win.getBounds(), windowBounds(main.workArea, { ...options, position }));
});

test('the main process rejects locked movement and interrupts a gesture when locked', () => {
  const { controller, screen, win } = simulatedWindow();
  for (const locked of [true, false]) {
    controller.configure({ locked });
    let blocked = false;
    win.emit('will-move', {
      preventDefault: () => {
        blocked = true;
      },
    });
    assert.equal(blocked, locked);
    controller.move('start');
    screen.cursor = { x: screen.cursor.x - 100, y: screen.cursor.y + 45 };
    controller.move('move');
    assert.deepEqual(win.getBounds(), locked ? main.workArea : { ...main.workArea, x: -100, y: 45 });
    controller.configure({ locked: true });
    assert.equal(controller.move('end'), null);
    assert.deepEqual(win.getBounds(), main.workArea);
  }
});

test('half-width workspaces retain a shortcut row and reachable pagination', () => {
  const widgets = Object.keys(minimum)
    .filter((type) => type !== 'video')
    .map((type) => ({ type }));
  const items = Array.from({ length: 35 }, (_, id) => ({ id }));
  for (const width of [304, 368, 496, 560, 569, 570, 624, 667, 944]) {
    for (const height of [404, 464, 584, 644, 688, 712, 1024]) {
      const boxes = widgetLayout(widgets, width, height);
      for (const [index, box] of boxes.entries()) {
        assert.ok(
          box.x >= 0 && box.y >= 0 && box.w > 0 && box.h > 0 && box.x + box.w <= width && box.y + box.h <= height
        );
        assert.ok(!boxes.slice(index + 1).some((other) => intersects(other, box)));
      }
      for (const iconSize of [50, 74, 110]) {
        const layout = desktopItemsLayout(items, { iconSize, showLabels: true }, width, height, boxes, true);
        assert.ok(layout?.navigation, `${width}x${height}, icons ${iconSize}`);
        assert.equal(layout.pages.flat().length, items.length);
        for (const slot of layout.pages.flat()) {
          assert.ok(!intersects(slot, layout.navigation) && !boxes.some((b) => intersects(b, slot)));
        }
      }
    }
  }
});

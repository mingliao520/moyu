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

function simulatedWindow(initial, onChange) {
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
  const controller = createDesktopWindow(screen, initial, onChange);
  let rect = controller.bounds();
  const win = Object.assign(new EventEmitter(), {
    isDestroyed: () => false,
    isFullScreen: () => false,
    setResizable(value) {
      this.resizable = value;
    },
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
    assert.deepEqual(win.getBounds(), locked ? main.workArea : { x: 80, y: 124, width: 1093, height: 582 });
    controller.configure({ locked: true });
    assert.equal(controller.move('end'), null);
    assert.deepEqual(win.getBounds(), main.workArea);
  }
});

test('all eight resize handles anchor the opposite edges without preset snapping', () => {
  const initial = { width: 'custom', size: { width: 777, height: 595 }, locked: false };
  for (const edge of ['n', 'ne', 'e', 'se', 's', 'sw', 'w', 'nw']) {
    const saved = [];
    const { controller, win, screen } = simulatedWindow(initial, (next) => saved.push(next));
    const original = win.getBounds();
    const left = edge.includes('w'),
      right = edge.includes('e'),
      top = edge.includes('n'),
      bottom = edge.includes('s');
    const expected = {
      x: original.x + (left ? 43 : 0),
      y: original.y + (top ? 27 : 0),
      width: 777 + (right ? 43 : left ? -43 : 0),
      height: 595 + (bottom ? 27 : top ? -27 : 0),
    };
    controller.move('start', edge);
    screen.cursor = { x: 1043, y: 377 };
    controller.move('move');
    controller.move('move');
    assert.deepEqual(win.getBounds(), expected, edge);
    assert.equal(saved.length, 0);
    controller.move('end');
    assert.equal(saved.length, 1);
    assert.equal(saved[0].width, 'custom');
    assert.deepEqual(simulatedWindow(saved[0]).win.getBounds(), expected);
    controller.configure({ ...saved[0], locked: true });
    assert.equal(win.resizable, false);
    controller.move('start', edge);
    screen.cursor = { x: 700, y: 310 };
    controller.move('end');
    assert.deepEqual(win.getBounds(), expected);
  }
});

test('resizing from a preset can be cancelled or clamped at the fixed opposite corner', () => {
  const { controller, screen, win } = simulatedWindow({ locked: false });
  controller.move('start', 'invalid');
  screen.cursor = { x: 0, y: 0 };
  controller.move('move');
  assert.deepEqual(win.getBounds(), main.workArea);
  controller.move('start', 'nw');
  screen.cursor = { x: 1320, y: 699 };
  controller.move('move');
  assert.deepEqual(win.getBounds(), { x: 1046, y: 308, width: 320, height: 420 });
  controller.move('cancel');
  assert.deepEqual(win.getBounds(), main.workArea);
  controller.move('start', 'se');
  screen.cursor = { x: 1301, y: 622 };
  controller.move('end');
  assert.deepEqual(controller.bounds(), { x: 0, y: 0, width: 1347, height: 651 });
});

test('native frame events save the final rectangle only when unlocked', () => {
  const saved = [];
  const { controller, win } = simulatedWindow({}, (value) => saved.push(value));
  let rejected = false;
  const event = {
    preventDefault() {
      rejected = true;
    },
  };
  win.emit('will-resize', event);
  assert.ok(rejected);
  rejected = false;
  controller.configure({ width: 'half', locked: false });
  win.emit('resized');
  assert.deepEqual(saved, []);
  win.emit('will-resize', event);
  assert.equal(rejected, false);
  const target = { x: 106, y: 58, width: 856, height: 501 };
  win.setBounds(target);
  win.emit('resized');
  win.emit('moved');
  assert.equal(saved.length, 1);
  assert.deepEqual(saved[0].size, { width: 856, height: 501 });
  controller.fit();
  assert.deepEqual(win.getBounds(), target);
  assert.deepEqual(simulatedWindow(saved[0]).win.getBounds(), target);
});

test('free movement preserves custom dimensions and can leave a recoverable strip on screen', () => {
  let last;
  const { controller, screen, win } = simulatedWindow(
    { width: 'custom', size: { width: 588, height: 510 }, locked: false },
    (next) => {
      last = next;
    }
  );
  screen.cursor = { x: 941, y: 554 };
  controller.move('start');
  screen.cursor = { x: 4, y: 6 };
  controller.move('end');
  const moved = win.getBounds();
  assert.deepEqual(moved, { x: -492, y: -414, width: 588, height: 510 });
  assert.deepEqual(simulatedWindow(last).win.getBounds(), moved);
  controller.configure({ ...last, position: null });
  assert.deepEqual(win.getBounds(), { x: 389, y: 109, width: 588, height: 510 });
  controller.move('start');
  screen.cursor = { x: -825, y: 165 };
  controller.move('end');
  assert.deepEqual(last.size, { width: 588, height: 510 });
  assert.equal(last.position.displayId, left.id);
  screen.displays = [main];
  controller.fit();
  assert.deepEqual(win.getBounds(), { x: 389, y: 109, width: 588, height: 510 });
});

test('custom dimensions are validated for saved and typed values', () => {
  const { controller, win } = simulatedWindow({ locked: false });
  for (const size of [
    null,
    {},
    { width: 0, height: 555 },
    { width: Infinity, height: 740 },
    { width: 900, height: '420' },
  ]) {
    assert.equal(windowOptions({ width: 'custom', size }).width, 'full');
  }
  const small = controller.configure({ width: 'custom', size: { width: 40, height: 220 } });
  assert.deepEqual(small.size, { width: 320, height: 420 });
  const big = controller.configure({
    width: 'custom',
    size: { width: 1e6, height: 1e6 },
    position: { x: 0.4, y: 0.5, displayId: main.id },
  });
  assert.deepEqual(big.size, { width: 1366, height: 728 });
  assert.deepEqual(win.getBounds(), main.workArea);
});

test('half-width workspaces retain a shortcut row and reachable pagination', () => {
  const widgets = Object.keys(minimum)
    .filter((type) => !['video','customApp'].includes(type))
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

test('full desktop detaches only after movement and remembers its actual OS bounds', () => {
  const saved = [];
  const { controller, win, screen } = simulatedWindow({ locked: false }, (state) => saved.push(state));
  controller.move('start');
  screen.cursor = { x: 1002, y: 350 };
  controller.move('end');
  assert.deepEqual(win.getBounds(), main.workArea);
  assert.equal(saved.length, 0);
  controller.move('start');
  screen.cursor = { x: 888, y: 382 };
  controller.move('move');
  assert.equal(win.getBounds().width, 1093);
  controller.move('cancel');
  assert.deepEqual(win.getBounds(), main.workArea);
  controller.move('start');
  screen.cursor = { x: 870, y: 388 };
  controller.move('end');
  assert.equal(saved[0].width, 'custom');
  assert.deepEqual(simulatedWindow(saved[0]).win.getBounds(), win.getBounds());
});
test('a full-width window moved in an older version can still detach', () => {
  const { controller, win, screen } = simulatedWindow({
    width: 'full',
    locked: false,
    position: { displayId: main.id, x: 0.05, y: -0.1 },
  });
  const original = win.getBounds();
  assert.notEqual(original.x, 0);
  controller.move('start');
  screen.cursor = { x: 960, y: 350 };
  controller.move('move');
  assert.equal(win.getBounds().width, 1093);
  win.emit('blur');
  assert.deepEqual(win.getBounds(), original);
  assert.equal(controller.move('end'), null);
});
test('dragging out of full width restores the previous floating dimensions', () => {
  const { controller, win, screen } = simulatedWindow({
    width: 'custom',
    locked: false,
    size: { width: 650, height: 515 },
  });
  const full = controller.configure({ width: 'full', locked: false });
  assert.deepEqual(full.restoreSize, { width: 650, height: 515 });
  assert.deepEqual(win.getBounds(), main.workArea);
  controller.move('start');
  screen.cursor = { x: 920, y: 320 };
  controller.move('end');
  assert.deepEqual(win.getBounds(), { x: 444, y: 72, width: 650, height: 515 });
});

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  widgetLayout,
  itemLayout,
  iconDimensions,
  desktopItemsLayout,
  intersects,
  moveWidget,
  resizeWidget,
  minimum,
} = require('../src/layout');

const widgets = [
  'clock',
  'calendar',
  'todo',
  'note',
  'recent',
  'system',
  'profile',
  'search',
  'add',
  'settings',
  'newFolder',
  'todoLauncher',
  'noteLauncher',
  'favorites',
  'date',
].map((type) => ({ type }));
function assertVisible(boxes, width, height) {
  for (const [i, box] of boxes.entries()) {
    assert.ok(box.w > 0 && box.h > 0 && box.x >= 0 && box.y >= 0);
    assert.ok(box.x + box.w <= width && box.y + box.h <= height, JSON.stringify(box));
    // Only the floating player is allowed to overlap another item.
    if (box.type !== 'video') {
      assert.ok(
        !boxes.slice(i + 1).some((other) => other.type !== 'video' && intersects(box, other)),
        JSON.stringify(box)
      );
    }
  }
}
test('all visibility combinations leave at least one usable desktop slot', () => {
  const all = [...widgets, { type: 'video' }];
  for (const [width, height] of [
    [680, 520],
    [714, 337],
    [962, 446],
    [1284, 580],
    [1920, 990],
    [3300, 1200],
  ]) {
    for (let mask = 0; mask < 1 << all.length; mask++) {
      const shown = all.filter((w, i) => mask & (1 << i));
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
    [680, 520],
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

test('drag snaps to a screen edge, a peer, or the nearest free space without mutating input', () => {
  const a = { type: 'note', x: 0, y: 0, w: 200, h: 170 };
  const b = { type: 'todo', x: 440, y: 100, w: 200, h: 170 };
  const move = (x, y) => moveWidget([a, b], 'note', x, y, 1100, 600);
  assert.deepEqual(move(894, 422)[0], { ...a, x: 900, y: 430 });
  assert.deepEqual(move(653, 106)[0], { ...a, x: 646, y: 100 });
  assert.deepEqual(move(311, 120)[0], { ...a, x: 234, y: 120 });
  assert.deepEqual(move(440, 100), [
    { ...b, type: 'note' },
    { ...a, type: 'todo' },
  ]);
  assert.deepEqual([a.x, a.y, b.x, b.y], [0, 0, 440, 100]);
});
test('clamping, automatic rearrangement and resizing at screen edges leave room for a shortcut', () => {
  for (const [width, height] of [
    [680, 520],
    [714, 337],
    [1366, 700],
    [2200, 1200],
  ]) {
    let boxes = widgetLayout(widgets, width, height);
    for (const { type } of widgets) {
      for (const [x, y] of [
        [width / 2, height / 3],
        [-120, -100],
        [width, height],
      ]) {
        boxes = moveWidget(boxes, type, x, y, width, height);
        assertVisible(boxes, width, height);
      }
      for (const size of [3000, 0]) {
        boxes = resizeWidget(boxes, type, size, size, width, height, true);
        const result = itemLayout([{ id: 1 }], { iconSize: 110, showLabels: true }, width, height, boxes);
        assert.ok(result);
        assertVisible([...boxes, ...result.pages[0]], width, height);
      }
    }
  }
  const edge = [{ type: 'date', x: 820, y: 500, w: 180, h: 100 }];
  assert.deepEqual(resizeWidget(edge, 'date', 265, 180, 1000, 600, true)[0], {
    type: 'date',
    x: 735,
    y: 420,
    w: 265,
    h: 180,
  });
  const shrunk = resizeWidget(edge, 'date', -1, -1, 1000, 600)[0];
  assert.deepEqual([shrunk.w, shrunk.h], minimum.date);
});
test('a collapsed or hidden date retains its custom size after restore, including across display changes', () => {
  const date = { type: 'date', size: { w: 350, h: 205 }, position: { x: 0.6, y: 0.25 } };
  const config = [...widgets.slice(0, -1), date, { type: 'video' }];
  const layout = () => widgetLayout(config, 1500, 800);
  const find = () => layout().find((b) => b.type === 'date');
  const full = find();
  assert.deepEqual(full, { type: 'date', x: 900, y: 200, w: 350, h: 205 });
  date.collapsed = true;
  assert.equal(find().h, 42);
  date.visible = false;
  assert.equal(find(), undefined);
  date.visible = true;
  date.collapsed = false;
  assertVisible(widgetLayout(config, 610, 452), 610, 452);
  assert.deepEqual(find(), full);
});

test('top-row drops win over automatic and older positions, without changing the source or page order', () => {
  for (const layout of ['free', 'grid']) {
    const settings = { layout, showLabels: true, iconSize: 74 };
    const { w, h } = iconDimensions(settings);
    const width = 3 * w + 4,
      height = 2 * h + 2;
    const items = Array.from({ length: 12 }, (_, id) => ({ id }));
    Object.assign(items[0], { x: width - w, y: 0, placedAt: 1000 });
    Object.assign(items[5], { x: width - w, y: 0, placedAt: 1001 });
    Object.assign(items[11], { x: 0, y: 0, placedAt: 1002 });
    const before = JSON.stringify(items);
    const result = itemLayout(items, settings, width, height, []);
    assert.equal(result.pages.length, 2);
    for (const page of result.pages) {
      assertVisible(page, width, height);
      assert.deepEqual([page.at(-1).x, page.at(-1).y], [page === result.pages[0] ? width - w : 0, 0]);
    }
    assert.deepEqual(
      result.pages.flat().map((p) => p.item.id),
      items.map((i) => i.id)
    );
    assert.equal(JSON.stringify(items), before);
  }
});

test('each utility can be dragged, resized, collapsed or hidden without reserving a toolbar', () => {
  const [width, height] = [1366, 700];
  for (const type of ['profile', 'search', 'add', 'newFolder', 'todoLauncher', 'noteLauncher', 'settings']) {
    const initial = widgetLayout([{ type }], width, height);
    const moved = moveWidget(initial, type, 480, 200, width, height);
    const resized = resizeWidget(moved, type, moved[0].w + 50, moved[0].h + 20, width, height);
    const { x, y, w, h } = resized[0];
    const saved = { type, position: { x: x / width, y: y / height }, size: { w, h } };
    assert.deepEqual(widgetLayout([saved], width, height), resized);
    assert.equal(widgetLayout([{ ...saved, collapsed: true }], width, height)[0].h, 42);
    assert.deepEqual(widgetLayout([{ ...saved, visible: false }], width, height), []);
    assert.equal(itemLayout([{ id: 'top' }], { iconSize: 70 }, width, height, resized).pages[0][0].y, 0);
  }
});

test('both edges accept shortcuts in grid and free layouts at different scales', () => {
  for (const [width, height] of [
    [680, 520],
    [1284, 768],
    [1360, 885],
    [1910, 1173],
  ]) {
    const boxes = widgetLayout(widgets, width, height);
    const entries = [
      { id: 'top', x: width, y: 0 },
      { id: 'bottom', x: width, y: height },
    ];
    for (const layout of ['free', 'grid'])
      for (const iconSize of [50, 74, 110])
        for (const showLabels of [true, false]) {
          const { pages } = itemLayout(entries, { layout, iconSize, showLabels }, width, height, boxes);
          const [top, bottom] = pages[0];
          assert.equal(top.y, 0);
          assert.equal(bottom.y + bottom.h, height);
          assertVisible([...pages[0], ...boxes], width, height);
        }
  }
});

test('grid and free placements reach all four corners even with fractional column spacing', () => {
  for (const [width, height] of [
    [760, 520],
    [1366, 768],
    [1537, 865],
    [1919, 1079],
  ]) {
    for (const layout of ['grid', 'free'])
      for (const iconSize of [50, 74, 110])
        for (const showLabels of [true, false]) {
          const settings = { layout, iconSize, showLabels };
          const items = [
            { x: 0, y: 0 },
            { x: width, y: 0 },
            { x: 0, y: height },
            { x: width, y: height },
          ];
          const { navigation, pages } = desktopItemsLayout(items, settings, width, height, [], false);
          assert.equal(navigation, undefined);
          const [tl, tr, bl, br] = pages[0];
          assert.deepEqual(
            [tl.x, tl.y, tr.x + tr.w, tr.y, bl.x, bl.y + bl.h, br.x + br.w, br.y + br.h],
            [0, 0, width, 0, 0, height, width, height]
          );
          assertVisible(pages[0], width, height);
        }
  }
});

test('navigation occupies only a free cell or displaces an automatic icon on crowded desktops', () => {
  const width = 865,
    height = 577;
  const widgets = [{ type: 'note', x: 0, y: 0, w: 251, h: 204 }];
  for (const layout of ['free', 'grid']) {
    const settings = { layout, iconSize: 74, showLabels: true };
    const { slots } = itemLayout([], settings, width, height, widgets);
    const distance = (s) => Math.abs(s.y + s.h / 2 - height / 2);
    const target = slots.filter((s) => s.x + s.w === width).sort((a, b) => distance(a) - distance(b))[0];
    const placed = { id: 'manual', x: target.x, y: target.y, placedAt: 1 };
    for (const count of [1, slots.length, slots.length + 20]) {
      const items = [placed, ...Array.from({ length: count - 1 }, (_, id) => ({ id }))];
      for (const restore of [false, true]) {
        const { pages, navigation } = desktopItemsLayout(items, settings, width, height, widgets, restore);
        assert.equal(!!navigation, restore || count > slots.length);
        assert.deepEqual([pages[0][0].x, pages[0][0].y], [target.x, target.y]);
        assert.deepEqual(
          pages.flat().map((b) => b.item),
          items
        );
        for (const page of pages)
          assertVisible([...widgets, ...page, ...(navigation ? [navigation] : [])], width, height);
      }
    }
  }
});

test('floating video never changes widget or icon layout, including during overlap and resize', () => {
  const [w, h] = [1366, 768];
  const base = widgetLayout(widgets, w, h);
  const settings = { iconSize: 74, showLabels: true, layout: 'free' };
  const icons = [{ id: 'test', x: 700, y: 10 }];
  const reference = desktopItemsLayout(icons, settings, w, h, base, false);
  const video = { type: 'video', position: { x: 0, y: 0 }, size: { w: 340, h: 550 } };
  const first = widgetLayout([...widgets, video], w, h);
  const sameBackground = (boxes) => {
    assert.deepEqual(
      boxes.filter((b) => b.type !== 'video'),
      base
    );
    assert.deepEqual(desktopItemsLayout(icons, settings, w, h, boxes, false), reference);
  };
  sameBackground(first);
  const moved = moveWidget(first, 'video', 23, 65, w, h);
  sameBackground(moved);
  assert.deepEqual(moved.at(-1), { type: 'video', x: 23, y: 65, w: 340, h: 550 });
  const resized = resizeWidget(moved, 'video', 850, 650, w, h);
  assert.equal(resized.at(-1).w, 850);
  assert.ok(intersects(resized.at(-1), base[0]));
  sameBackground(resized);
  const onTop = moveWidget(resized, 'video', 0, 0, w, h);
  sameBackground(onTop);
  assert.deepEqual(moveWidget(onTop, 'note', 72, 68, w, h).slice(0, -1), moveWidget(base, 'note', 72, 68, w, h));
  assert.deepEqual(
    resizeWidget(onTop, 'calendar', 350, 300, w, h).slice(0, -1),
    resizeWidget(base, 'calendar', 350, 300, w, h)
  );
  assert.deepEqual(moveWidget(onTop, 'video', 5000, -4, w, h).at(-1), {
    type: 'video',
    x: w - 850,
    y: 0,
    w: 850,
    h: 650,
  });
});

test('a compact profile can shrink to 44 pixels and grow again', () => {
  const initial = widgetLayout([{ type: 'profile' }], 1200, 800);
  const compact = resizeWidget(initial, 'profile', 0, 0, 1200, 800);
  assert.deepEqual([compact[0].w, compact[0].h], [44, 44]);
  assert.equal(resizeWidget(compact, 'profile', 144, 50, 1200, 800)[0].w, 144);
});

test('compact columns make use of space directly beside widgets in desktop and workbench modes', () => {
  for (const mode of ['desktop', 'workbench']) {
    for (const [width, height] of [
      [744, 504],
      [1350, 752],
      [1904, 1064],
      [2544, 1424],
    ]) {
      const boxes = widgetLayout(widgets, width, height, mode);
      const clock = boxes.find((b) => b.type === 'clock');
      const calendar = boxes.find((b) => b.type === 'calendar');
      assert.deepEqual([clock.x, clock.y, calendar.y], [0, 0, 0]);
      assert.equal(calendar.x - clock.w, 8);
      const edge = calendar.x + calendar.w;
      for (const iconSize of [50, 74, 110]) {
        const { slots } = itemLayout([], { iconSize, showLabels: true }, width, height, boxes);
        const first = slots.filter((s) => s.y === 0);
        assert.equal(first[0].x + first[0].w, width);
        const last = first.at(-1);
        assert.ok(last.x >= edge + 2 && last.x - (edge + 2) < last.w + 2);
        for (let i = 1; i < first.length; i++) assert.equal(first[i - 1].x - first[i].x, first[i].w + 2);
        assertVisible([...boxes, ...slots], width, height);
      }
    }
  }
});

test('a row crossing stacked widgets respects the widest edge, independent of widget order', () => {
  const a = { type: 'note', x: 0, y: 0, w: 402, h: 122 };
  const b = { type: 'search', x: 68, y: 130, w: 153, h: 62 };
  const layout = (boxes) => itemLayout([], { iconSize: 74, showLabels: true }, 1000, 392, boxes).slots;
  const slots = layout([a, b]);
  assert.deepEqual(slots, layout([b, a]));
  assert.ok(slots.some((s) => s.y > 0 && s.y < 122 && s.x >= 406 && s.x < 406 + s.w + 2));
  assert.ok(slots.every((s) => ![a, b].some((widget) => intersects(s, widget, 2))));
});

test('compact icon pitches stay constant across window sizes without shrinking artwork', () => {
  const items = Array.from({ length: 30 }, (_, id) => ({ id }));
  for (const width of [320, 541, 691, 843, 1366, 1920]) {
    for (const showLabels of [true, false]) {
      const settings = { iconSize: 74, showLabels };
      const {
        size,
        pages: [page],
      } = itemLayout(items, settings, width, 560, []);
      assert.equal(size, 58);
      assert.equal(page[0].x - page[1].x, showLabels ? 70 : 68);
      assert.equal(page.find((b) => b.y > 0).y, showLabels ? 86 : 66);
      assertVisible(page, width, 560);
    }
  }
});
test('fixed pitch keeps two automatic icons close even when a widget leaves spare width', () => {
  const boxes = [{ type: 'note', x: 0, y: 0, w: 444, h: 275 }];
  const {
    pages: [[first, second]],
  } = itemLayout([{ id: 'a' }, { id: 'b' }], { iconSize: 74, showLabels: true }, 648, 400, boxes);
  assert.equal(first.x - second.x, 70);
  assert.equal(first.x + first.w, 648);
  assert.equal(second.y, 0);
  assert.ok(!intersects(second, boxes[0], 2));
});


test('icons start exactly one normal icon gap below a widget, even between global rows',()=>{
  for(const size of [50,74,110])for(const labels of [true,false]){
    const settings={iconSize:size,showLabels:labels,layout:'grid'};
    const {w,h}=iconDimensions(settings);
    const widget={type:'note',x:0,y:0,w:w*4+12,h:h+Math.floor(h/2)};
    const width=w*10+31,height=widget.h+h*4+31;
    const {slots}=itemLayout([],settings,width,height,[widget]);
    const underneath=slots.filter(s=>s.x+s.w<=widget.w&&s.y>=widget.h);
    assert.ok(underneath.length>3);
    const firstY=Math.min(...underneath.map(s=>s.y));
    assert.equal(firstY,widget.h+2);
    assert.ok(underneath.some(s=>s.y===firstY+h+2));
    assert.ok(slots.some(s=>s.y===0&&s.x>=widget.w+2));
    assert.ok(slots.every((s,i)=>!intersects(widget,s,2)&&!slots.slice(i+1).some(b=>intersects(b,s,2))));
    const item={id:'drop',x:0,y:widget.h};
    assert.equal(itemLayout([item],settings,width,height,[widget]).pages[0][0].y,widget.h+2);
  }
});

test('staggered rows pack around narrow stacked widgets and preserve navigation and page order',()=>{
  const widgets=[{type:'note',x:0,y:0,w:310,h:143},{type:'clock',x:0,y:151,w:144,h:111},{type:'calendar',x:420,y:90,w:232,h:181}];
  const settings={iconSize:74,showLabels:true,layout:'grid'};
  const width=1000,height=620;
  const {slots}=itemLayout([],settings,width,height,widgets);
  assert.deepEqual(slots,itemLayout([],settings,width,height,widgets.slice().reverse()).slots);
  assert.ok(slots.some(s=>s.y===145&&s.x>=146&&s.x+s.w<=310));
  assert.ok(slots.some(s=>s.y===264&&s.x+s.w<=144));
  const items=Array.from({length:slots.length+12},(_,i)=>({id:i}));
  const {pages,navigation}=desktopItemsLayout(items,settings,width,height,widgets,true);
  assert.ok(navigation&&pages.length>1);
  assert.deepEqual(pages.flat().map(s=>s.item.id),items.map(i=>i.id));
  for(const page of pages)assertVisible([...widgets,...page,navigation],width,height);
});

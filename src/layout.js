// Coordinates are local to the work area, excluding the toolbar and Dock.
const desktopLayout = (() => {
  const clamp = (n, low, high) => Math.max(low, Math.min(high, n));
  function intersects(a, b, gap = 0) {
    return a.x < b.x + b.w + gap && b.x < a.x + a.w + gap && a.y < b.y + b.h + gap && b.y < a.y + a.h + gap;
  }

  // The v1 anchors were relative to the entire window and included the toolbar.
  const legacy = {
    clock: [28, 26],
    todo: [28, 158],
    note: [304, 26],
    calendar: [580, 26],
    recent: [580, 215],
    system: [850, 26],
  };
  function widgetLayout(entries, width, height, mode = 'desktop') {
    const visible = entries.filter((w) => w.visible !== false && legacy[w.type]);
    const gap = Math.round(clamp(Math.min(width / 77, height / 40), 9, 20));
    const col = Math.floor(clamp(width * (mode === 'workbench' ? 0.29 : 0.227), 218, 374));
    const panelWidth = Math.min(2 * col + gap, width - 144);
    const half = Math.floor((panelWidth - gap) / 2);
    const innerHeight = Math.min(height, Math.round(clamp(width * 0.5, 540, 770)));
    const top = Math.round((height - innerHeight) * 0.32);
    const rows = [
      ['clock', 'todo'],
      ['calendar', 'note'],
      ['recent', 'system'],
    ].map((group) => group.filter((t) => visible.some((w) => w.type === t)));
    const footer = rows[2].length ? Math.round(clamp(innerHeight * 0.153, 66, 114)) : 0;
    const main = innerHeight - (footer ? footer + gap : 0);
    const boxes = {};
    const put = (type, x, y, w, h) => {
      boxes[type] = { type, x, y, w, h };
    };
    for (const [i, group] of rows.slice(0, 2).entries()) {
      const x = rows[0].length ? i * (half + gap) : 0;
      const high = Math.round(i === 0 ? main * 0.37 : main * 0.56);
      if (group.length === 2) {
        put(group[0], x, top, half, high);
        put(group[1], x, top + high + gap, half, main - high - gap);
      } else if (group.length) {
        const single = group[0];
        put(single, x, top, half, single === 'clock' ? high : Math.round(main * 0.64));
      }
    }
    const bottom = Math.max(top, ...Object.values(boxes).map((b) => b.y + b.h));
    const footerY = bottom > top ? bottom + gap : top;
    rows[2].forEach((type, i) =>
      put(type, i * (half + gap), footerY, rows[2].length === 2 ? half : panelWidth, footer)
    );

    // Preserve custom positions whenever they fit. Never overwrite saved anchors on resize.
    const placed = Object.values(boxes);
    for (const widget of visible) {
      const box = boxes[widget.type];
      let { anchor } = widget;
      const [x, y] = legacy[widget.type];
      if (
        !anchor &&
        Number.isFinite(widget.x) &&
        Number.isFinite(widget.y) &&
        (widget.x !== x || widget.y !== y)
      ) {
        anchor = { x: (widget.x - 28) / (width - box.w), y: (widget.y - 76) / (height - box.h) };
      }
      if (!anchor || !Number.isFinite(anchor.x) || !Number.isFinite(anchor.y)) continue;
      const target = {
        ...box,
        x: Math.round(clamp(anchor.x, 0, 1) * (width - box.w)),
        y: Math.round(clamp(anchor.y, 0, 1) * (height - box.h)),
      };
      if (!placed.some((b) => b !== box && intersects(b, target, 6))) Object.assign(box, target);
    }
    return placed;
  }
  function itemLayout(items, settings, width, height, widgets) {
    const size = Math.round(clamp(Number(settings.iconSize) || 74, 50, 110) * 0.78);
    const w = Math.max(96, size + 32);
    const h = size + (settings.showLabels ? 42 : 18);
    const slots = [];
    for (let y = 0; y + h <= height; y += h + 10) {
      for (let x = width - w; x >= 0; x -= w + 12) {
        const slot = { x, y, w, h };
        if (!widgets.some((b) => intersects(slot, b, 8))) slots.push(slot);
      }
    }
    // The caller can retry using the responsive default arrangement.
    if (!slots.length) return null;
    const pages = [[]];
    const occupied = (box, page) => page.some((b) => intersects(b, box, 2));
    for (const item of items) {
      const page = pages[pages.length - 1];
      const positioned = Number.isFinite(item.x) && Number.isFinite(item.y);
      const target = positioned ? { x: clamp(item.x, 0, width - w), y: clamp(item.y, 0, height - h), w, h } : null;
      let slot;
      if (
        target &&
        settings.layout === 'free' &&
        !occupied(target, page) &&
        !widgets.some((b) => intersects(target, b, 6))
      )
        slot = target;
      if (!slot) {
        let distance = Infinity;
        for (const b of slots) {
          const d = target ? (b.x - target.x) ** 2 + (b.y - target.y) ** 2 : 0;
          if (d >= distance || occupied(b, page)) continue;
          distance = d;
          slot = b;
          if (d === 0) break;
        }
      }
      if (!slot) {
        pages.push([]);
        slot = slots[0];
      }
      pages[pages.length - 1].push({ ...slot, item });
    }
    return { size, pages };
  }
  return { clamp, intersects, widgetLayout, itemLayout };
})();
if (typeof module !== 'undefined') module.exports = desktopLayout;

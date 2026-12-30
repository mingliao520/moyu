// Coordinates are local to the work area, starting at the top edge and excluding the Dock.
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
  function defaultBoxes(visible, width, height, mode) {
    const gap = Math.round(clamp(Math.min(width / 77, height / 40), 9, 20));
    const col = Math.floor(clamp(width * (mode === 'workbench' ? 0.29 : 0.227), 218, 374));
    const panelWidth = Math.min(2 * col + gap, width - 144);
    const half = Math.floor((panelWidth - gap) / 2);
    // These are independent widgets. Only their initial positions share a row.
    const utilities = ['profile', 'search', 'add', 'settings'].filter((type) =>
      visible.some((w) => w.type === type)
    );
    const actionSize = Math.round(clamp(Math.min(width * 0.044, height / 11), 46, 64));
    const extra = utilities.length ? actionSize + gap : 0;
    const margin = Math.round(clamp((height - 390) / 8, 0, 20));
    const innerHeight = Math.min(height - extra - margin, Math.round(clamp(width * 0.5, 540, 770)));
    const top = Math.max(margin, Math.round((height - innerHeight - extra) * 0.32));
    const rows = [
      ['clock', 'todo'],
      ['calendar', 'note'],
      ['recent', 'system', 'date'],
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
    const footerWidth = Math.min(
      width - 144,
      Math.max(panelWidth, 150 * rows[2].length + (rows[2].length - 1) * gap)
    );
    const cell = Math.floor((footerWidth + gap) / Math.max(1, rows[2].length)) - gap;
    rows[2].forEach((type, i) => put(type, i * (cell + gap), footerY, cell, footer));
    // Fit both text fields and both square actions even on a narrow display.
    const contentBottom = Math.max(top, ...Object.values(boxes).map((b) => b.y + b.h));
    const toolY = contentBottom > top ? contentBottom + gap : top;
    const available =
      panelWidth -
      (utilities.length - 1) * gap -
      utilities.filter((t) => t === 'add' || t === 'settings').length * actionSize;
    const profileWidth = Math.min(240, Math.round(available * (utilities.includes('search') ? 0.4 : 0.65)));
    const searchWidth = Math.min(380, available - (utilities.includes('profile') ? profileWidth : 0));
    let toolX = 0;
    for (const type of utilities) {
      const w = type === 'profile' ? profileWidth : type === 'search' ? searchWidth : actionSize;
      put(type, toolX, toolY, w, actionSize);
      toolX += w + gap;
    }
    return boxes;
  }

  const minimum = {
    clock: [176, 90],
    date: [154, 66],
    calendar: [212, 150],
    todo: [178, 130],
    note: [176, 98],
    recent: [150, 66],
    system: [150, 66],
    profile: [108, 44],
    search: [152, 44],
    add: [44, 44],
    settings: [44, 44],
  };
  const spacing = 8;
  const magnets = 12;
  // Candidate positions include the projection of the pointer, the screen limits and
  // every neighbouring edge. The nearest legal position can lie between grid lines.
  function placeBox(box, others, width, height, snap = false) {
    const choices = (axis, size, limit) => {
      const max = limit - box[size];
      const edges = [0, max];
      for (const b of others) {
        edges.push(
          b[axis],
          b[axis] + b[size] - box[size],
          b[axis] - box[size] - spacing,
          b[axis] + b[size] + spacing
        );
      }
      const raw = clamp(Math.round(box[axis]), 0, max);
      const candidates = Array.from(new Set(edges.filter((x) => x >= 0 && x <= max)));
      let preferred = raw;
      if (snap) {
        const near = candidates.filter((x) => Math.abs(x - raw) <= magnets);
        near.sort((a, b) => Math.abs(a - raw) - Math.abs(b - raw));
        preferred = near[0] ?? clamp(Math.round(raw / 8) * 8, 0, max);
      }
      return { preferred, values: [preferred, raw, ...candidates] };
    };
    if (box.w > width || box.h > height) return null;
    const xs = choices('x', 'w', width),
      ys = choices('y', 'h', height);
    let best = null,
      score = Infinity;
    for (const x of xs.values)
      for (const y of ys.values) {
        const distance = (x - xs.preferred) ** 2 + (y - ys.preferred) ** 2;
        if (distance >= score) continue;
        const candidate = { ...box, x, y };
        if (others.some((b) => intersects(candidate, b, spacing))) continue;
        if (!distance) return candidate;
        best = candidate;
        score = distance;
      }
    return best;
  }

  function fitBoxes(requested, width, height) {
    const placed = [],
      displaced = [];
    for (const b of requested) {
      if (b.x < 0 || b.y < 0 || b.x + b.w > width || b.y + b.h > height) return null;
      if (placed.some((p) => intersects(p, b, spacing))) displaced.push(b);
      else placed.push(b);
    }
    for (const b of displaced) {
      const free = placeBox(b, placed, width, height);
      if (!free) return null;
      placed.push(free);
    }
    // Keep at least one shortcut accessible, even at maximum icon scale.
    if (!itemLayout([], { iconSize: 110, showLabels: true }, width, height, placed)) return null;
    return placed;
  }

  function widgetLayout(entries, width, height, mode = 'desktop') {
    const visible = entries.filter((w) => w.visible !== false && Object.hasOwn(minimum, w.type));
    const defaults = defaultBoxes(visible, width, height, mode);
    const planned = visible.map((widget) => {
      const box = { ...defaults[widget.type] };
      const [minW, minH] = minimum[widget.type];
      if (Number.isFinite(widget.size?.w) && Number.isFinite(widget.size?.h)) {
        box.w = clamp(Math.round(widget.size.w), minW, width);
        box.h = clamp(Math.round(widget.size.h), minH, height);
      }
      const anchor = widget.anchor;
      if (Number.isFinite(widget.position?.x) && Number.isFinite(widget.position?.y)) {
        box.x = Math.round(width * widget.position.x);
        box.y = Math.round(height * widget.position.y);
      } else if (Number.isFinite(anchor?.x) && Number.isFinite(anchor?.y)) {
        box.x = Math.round(anchor.x * (width - box.w));
        box.y = Math.round(anchor.y * (height - box.h));
      } else if (
        legacy[widget.type] &&
        Number.isFinite(widget.x) &&
        Number.isFinite(widget.y) &&
        (widget.x !== legacy[widget.type][0] || widget.y !== legacy[widget.type][1])
      ) {
        box.x = Math.round(widget.x - 28);
        box.y = Math.round(widget.y - 76);
      }
      if (widget.collapsed) box.h = 42;
      box.x = clamp(box.x, 0, width - box.w);
      box.y = clamp(box.y, 0, height - box.h);
      return box;
    });
    // User anchors take precedence over responsive defaults. Never erase a large
    // screen layout when temporarily switching to a smaller display.
    const pinned = (type) => visible.some((w) => w.type === type && (w.position || w.size || w.anchor));
    planned.sort((a, b) => Number(pinned(b.type)) - Number(pinned(a.type)));
    return (
      fitBoxes(planned, width, height) ||
      visible.map((w) => ({
        ...defaults[w.type],
        ...(w.collapsed ? { h: 42 } : {}),
      }))
    );
  }

  function moveWidget(boxes, type, x, y, width, height) {
    const box = boxes.find((b) => b.type === type);
    const rest = boxes.filter((b) => b !== box);
    const snapped = placeBox({ ...box, x, y }, rest, width, height, true);
    if (!snapped) return boxes;
    // Dropping onto the middle of a neighbour can exchange two occupied slots.
    const hit = rest.find(
      (b) =>
        Math.abs(x + box.w / 2 - b.x - b.w / 2) < b.w * 0.3 && Math.abs(y + box.h / 2 - b.y - b.h / 2) < b.h * 0.3
    );
    if (hit) {
      const swap = fitBoxes(
        [
          { ...box, x: clamp(hit.x, 0, width - box.w), y: clamp(hit.y, 0, height - box.h) },
          { ...hit, x: clamp(box.x, 0, width - hit.w), y: clamp(box.y, 0, height - hit.h) },
          ...rest.filter((b) => b !== hit),
        ],
        width,
        height
      );
      if (swap && swap[1].type === hit.type) return swap;
    }
    return fitBoxes([snapped, ...rest], width, height) || boxes;
  }

  function resizeWidget(boxes, type, w, h, width, height, allowReposition = false) {
    const current = boxes.find((b) => b.type === type);
    const rest = boxes.filter((b) => b !== current);
    const [minW, minH] = minimum[type];
    const targetW = clamp(Math.round(w), minW, allowReposition ? width : width - current.x);
    const targetH = clamp(Math.round(h), minH, allowReposition ? height : height - current.y);
    // Grow towards the pointer. When the requested size cannot fit, use the
    // nearest smaller step instead of discarding the whole resize gesture.
    for (let i = 0; i < 16; i++) {
      const next = {
        ...current,
        w: Math.round(targetW + ((current.w - targetW) * i) / 16),
        h: Math.round(targetH + ((current.h - targetH) * i) / 16),
      };
      next.x = Math.min(next.x, width - next.w);
      next.y = Math.min(next.y, height - next.h);
      const fitted = fitBoxes([next, ...rest], width, height);
      if (fitted) return fitted;
    }
    return boxes;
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
    function chooseSlot(item, page) {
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
      return slot;
    }
    // Resolve intentional drops before automatically filled cells. Only reorder
    // within a page so dragging an icon on a later page cannot send it to page 1.
    const priority = (item) =>
      Number.isFinite(item.x) && Number.isFinite(item.y)
        ? Number.isFinite(item.placedAt)
          ? item.placedAt
          : 0
        : -1;
    const order = new Map(items.map((item, index) => [item, index]));
    for (let start = 0; start < items.length; start += slots.length) {
      const batch = items.slice(start, start + slots.length);
      batch.sort((a, b) => priority(b) - priority(a));
      for (const item of batch) {
        const page = pages[pages.length - 1];
        let slot = chooseSlot(item, page);
        if (!slot) {
          pages.push([]);
          slot = chooseSlot(item, pages[pages.length - 1]);
        }
        pages[pages.length - 1].push({ ...slot, item });
      }
    }
    // Preserve the tab order used by keyboard navigation.
    for (const page of pages) page.sort((a, b) => order.get(a.item) - order.get(b.item));
    return { size, pages };
  }
  return { clamp, intersects, widgetLayout, itemLayout, moveWidget, resizeWidget, minimum };
})();
if (typeof module !== 'undefined') module.exports = desktopLayout;

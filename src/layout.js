// All coordinates are local to the inset desktop. CSS supplies the outer margin once.
const desktopLayout = (() => {
  const spacing = 6;
  const iconGap = 2;
  const widgetGap = iconGap;
  const magnets = 12;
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
    const gap = 8;
    const col = Math.floor(clamp(width * (mode === 'workbench' ? 0.29 : 0.227), 218, 374));
    // In narrow half-width windows keep a row below the widgets for shortcuts
    // and pagination. A side column would leave too little room for the calendar.
    const narrow = width < 570;
    const panelLimit = narrow ? width : width - 144;
    const panelWidth = narrow ? width : Math.min(2 * col + gap, panelLimit);
    const panelHeight = narrow ? height - iconDimensions({ iconSize: 110, showLabels: true }).h - gap : height;
    const half = Math.floor((panelWidth - gap) / 2);
    const shown = new Set(visible.map((w) => w.type));
    const active = (types) => types.filter((type) => shown.has(type));
    const fields = active(['profile', 'search']);
    const actions = active(['add', 'newFolder', 'todoLauncher', 'noteLauncher', 'settings']);
    const toolGap = spacing;
    const toolCount = fields.length + actions.length;
    const textWidth = (shown.has('profile') ? 116 : 0) + (shown.has('search') ? 166 : 0);
    const available = panelWidth - Math.max(0, toolCount - 1) * toolGap;
    const wrap = textWidth + actions.length * 44 > available;
    const preferred = Math.round(clamp(Math.min(width * 0.044, height / 11), 46, 64));
    const actionSize =
      wrap || !actions.length
        ? preferred
        : Math.min(preferred, Math.floor((available - textWidth) / actions.length));
    const toolHeight = (wrap ? actionSize + toolGap : 0) + (toolCount ? actionSize + gap : 0);

    const rows = [active(['clock', 'todo']), active(['calendar', 'note'])];
    const cards = active(['recent', 'favorites', 'system', 'date']);
    const split = cards.length === 4 && panelWidth < 630 && panelHeight >= 450;
    const footerRows = split ? [cards.slice(0, 2), cards.slice(2)] : cards.length ? [cards] : [];
    const innerHeight = Math.min(panelHeight - toolHeight, Math.round(clamp(width * 0.5, 540, 770)));
    const footer = Math.round(clamp(innerHeight * (split ? 0.13 : 0.153), 66, 114));
    const main = innerHeight - footerRows.length * (footer + gap);
    const boxes = {};
    const put = (type, x, y, w, h) => {
      boxes[type] = { type, x, y, w, h };
    };
    for (const [i, group] of rows.entries()) {
      const x = rows[0].length ? i * (half + gap) : 0;
      const high = i === 0 ? Math.round(main * 0.37) : Math.max(Math.round(main * 0.56), Math.min(106, main - 50));
      if (group.length === 2) {
        put(group[0], x, 0, half, high);
        put(group[1], x, high + gap, half, main - high - gap);
      } else if (group.length) {
        const single = group[0];
        put(single, x, 0, half, single === 'clock' ? high : Math.round(main * 0.64));
      }
    }
    // The lower cards and launchers only share initial coordinates. They never
    // reserve a strip across the desktop and can all move independently.
    const below = () =>
      Object.keys(boxes).length ? Math.max(...Object.values(boxes).map((b) => b.y + b.h)) + gap : 0;
    for (const row of footerRows) {
      const y = below();
      const span = Math.min(panelLimit, Math.max(panelWidth, row.length * 150 + (row.length - 1) * gap));
      const cell = Math.floor((span + gap) / row.length) - gap;
      row.forEach((type, i) => put(type, i * (cell + gap), y, cell, footer));
    }
    let y = below(),
      x = 0;
    const fieldSpace = wrap ? panelWidth - (fields.length - 1) * toolGap : available - actions.length * actionSize;
    for (const type of fields) {
      const w =
        type === 'profile'
          ? Math.min(240, Math.round(fieldSpace * (fields.length === 2 ? 0.41 : 1)))
          : Math.min(380, fieldSpace - (boxes.profile?.w || 0));
      put(type, x, y, w, actionSize);
      x += w + toolGap;
    }
    if (wrap) {
      y += actionSize + toolGap;
      x = Math.floor((panelWidth - actions.length * actionSize - (actions.length - 1) * toolGap) / 2);
    }
    for (const type of actions) {
      put(type, x, y, actionSize, actionSize);
      x += actionSize + toolGap;
    }
    if (shown.has('video')) {
      const w = Math.min(width, Math.round(clamp(((height * 0.74 - 84) * 9) / 16 + 22, 238, 354)));
      const h = Math.min(height, Math.round(((w - 22) * 16) / 9) + 84);
      // Leave the outermost icon column reachable when there is room.
      const inset = Math.min(136, Math.max(0, width - panelWidth - w - spacing));
      put('video', width - w - inset, 0, w, h);
    }
    if(shown.has('customApp')){
      const w=Math.min(width,Math.max(280,Math.round(width*.47)));
      const h=Math.min(height,Math.max(220,Math.round(height*.62)));
      put('customApp',Math.max(0,width-w-16),Math.max(0,Math.round((height-h)*.25)),w,h);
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
    profile: [44, 44],
    search: [152, 44],
    add: [44, 44],
    settings: [44, 44],
    newFolder: [44, 44],
    todoLauncher: [44, 44],
    noteLauncher: [44, 44],
    favorites: [150, 66],
    video: [218, 176],
    customApp: [260, 180],
  };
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

  // Compact widgets reserve the lower area for shortcut grid/pagination.
  // All coordinates are transient and never written into the configuration.
  function compactWidgetLayout(entries,width,height,mode='desktop',showVideo=false) {
    const shown=new Set(entries.filter(w=>w.visible!==false).map(w=>w.type));
    const boxes=[], put=(type,x,y,w,h)=>{if(shown.has(type))boxes.push({type,x,y,w,h});};
    const gap=6, tools=['profile','search','add','settings'].filter(x=>shown.has(x));
    const buttonSize=44;
    const searchWidth=shown.has('search')?Math.max(44,width-(tools.length-1)*(buttonSize+gap)):0;
    let left=0;
    for(const type of tools){const w=type==='search'?searchWidth:buttonSize;put(type,left,0,w,44);left+=w+gap;}
    let y=tools.length?50:0;
    const half=Math.floor((width-gap)/2);
    put('todo',0,y,shown.has('calendar')?half:width,100);
    put('calendar',shown.has('todo')?half+gap:0,y,shown.has('todo')?width-half-gap:width,100);
    if(shown.has('todo')||shown.has('calendar'))y+=106;
    put('note',0,y,width,55);
    if(showVideo&&shown.has('video')) {
      const v=entries.find(w=>w.type==='video');
      const b=widgetLayout([v],width,height,mode)[0];if(b)boxes.push(b);
    }
    return boxes;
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
    // Floating windows have saved coordinates, but never occupy desktop cells.
    return arrangeDesktop(
      planned,
      (tiles) =>
        fitBoxes(tiles, width, height) ||
        tiles.map((b) => ({
          ...defaults[b.type],
          ...(visible.find((w) => w.type === b.type).collapsed ? { h: 42 } : {}),
        }))
    );
  }

  function arrangeDesktop(boxes, arrange) {
    const floating=boxes.filter(b=>['video','customApp'].includes(b.type));
    if(!floating.length)return arrange(boxes);
    const tiles=boxes.filter(b=>!floating.includes(b));
    return [...arrange(tiles),...floating];
  }

  function moveWidget(boxes, type, x, y, width, height) {
    if (['video','customApp'].includes(type)) {
      const box = boxes.find((b) => b.type === type);
      const edge = (n, limit) => (n < magnets ? 0 : n > limit - magnets ? limit : Math.round(n));
      return boxes.map((b) => (b === box ? { ...b, x: edge(x, width - b.w), y: edge(y, height - b.h) } : b));
    }
    return arrangeDesktop(boxes, (tiles) => moveTile(tiles, type, x, y, width, height));
  }

  function moveTile(boxes, type, x, y, width, height) {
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
    const [minW, minH] = minimum[type];
    const targetW = clamp(Math.round(w), minW, allowReposition ? width : width - current.x);
    const targetH = clamp(Math.round(h), minH, allowReposition ? height : height - current.y);
    if (['video','customApp'].includes(type)) {
      const x = Math.min(current.x, width - targetW);
      const y = Math.min(current.y, height - targetH);
      return boxes.map((b) => (b === current ? { ...current, x, y, w: targetW, h: targetH } : b));
    }
    return arrangeDesktop(boxes, (tiles) => resizeTile(tiles, current, targetW, targetH, width, height));
  }

  function resizeTile(boxes, current, targetW, targetH, width, height) {
    const rest = boxes.filter((b) => b !== current);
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

  // The player has 11px side insets, a 40px header and a 42px toolbar.
  // Change only its own footprint. If space is tight, the media still fits
  // inside the original frame using object-fit: contain.
  function fitVideo(boxes, ratio, width, height) {
    const current = boxes.find((b) => b.type === 'video');
    if (!current || current.h <= 84 || !Number.isFinite(ratio) || ratio <= 0) return boxes;
    const area = (current.w - 22) * (current.h - 84);
    const max = Math.min(width - 22, (height - 84) * ratio);
    const min = Math.max(minimum.video[0] - 22, (minimum.video[1] - 84) * ratio);
    if (max < min) return boxes;
    const inner = clamp(Math.sqrt(area * ratio), min, max);
    const w = Math.round(inner) + 22;
    const h = Math.round(inner / ratio) + 84;
    // Preserve the relative position, including windows snapped to an edge.
    const x = Math.round((current.x * (width - w)) / Math.max(1, width - current.w));
    const y = Math.round((current.y * (height - h)) / Math.max(1, height - current.h));
    return boxes.map((b) => (b === current ? { ...b, x, y, w, h } : b));
  }

  function iconDimensions(settings) {
    const size = Math.round(clamp(Number(settings.iconSize) || 74, 50, 110) * 0.78);
    const w = settings.showLabels ? Math.max(68, size + 10) : Math.max(56, size + 8);
    const h = size + (settings.showLabels ? 26 : 6);
    return { size, w, h };
  }
  function itemLayout(items, settings, width, height, widgets, navigation) {
    widgets = widgets.filter(b=>!['video','customApp'].includes(b.type));
    const { size, w, h } = iconDimensions(settings);
    const slots = [];
    // Each free region has its own vertical origin. An icon row may start
    // directly after a widget's bottom edge, rather than waiting for the next
    // global grid row. Previously placed row runs remain obstacles, so locally
    // staggered rows never collide with the normal grid beside a component.
    const stepX = w + iconGap;
    const stepY = h + iconGap;
    const lastY=height-h;
    if(w>width||lastY<0)return null;
    const obstacles=navigation?[...widgets,navigation]:widgets;
    const starts=[...new Set([0,lastY,...obstacles.map(b=>b.y+b.h+widgetGap)].filter(y=>y>=0&&y<=lastY))].sort((a,b)=>a-b);
    let activeRuns=[];
    function fillRow(y,left,right,nextRuns) {
      const count=Math.floor((right-left+iconGap)/stepX);
      if(count<1)return;
      let minX=Infinity,maxX=-Infinity;
      for(let i=0;i<count;i++){
        const x=left===0&&right<width?i*stepX:right-w-i*stepX;
        slots.push({x,y,w,h});
        minX=Math.min(minX,x);maxX=Math.max(maxX,x+w);
      }
      // The run includes the normal gap between its icons. A future row can
      // only fit next to the whole run, never between adjacent cells.
      nextRuns.push({x:minX,y,w:maxX-minX,h});
    }
    for(let i=0;i<starts.length;i++){
      const y=starts[i],before=slots.length;
      activeRuns=activeRuns.filter(b=>b.y+b.h+iconGap>y);
      const blocked=[];
      for(const b of obstacles.concat(activeRuns)){
        if(b.y>=y+h+widgetGap||b.y+b.h+widgetGap<=y)continue;
        const left=Math.max(0,b.x-widgetGap),right=Math.min(width,b.x+b.w+widgetGap);
        if(right>left)blocked.push({left,right});
      }
      blocked.sort((a,b)=>b.right-a.right||b.left-a.left);
      let right=width;
      const nextRuns=[];
      for(const b of blocked){
        if(b.left>=right)continue;
        fillRow(y,b.right,right,nextRuns);
        right=Math.min(right,b.left);
      }
      fillRow(y,0,right,nextRuns);
      activeRuns.push(...nextRuns);
      // Only real rows start another local pitch. Component bottom edges are
      // already queued even when the row above has no available cells.
      const next=y+stepY;
      if(slots.length>before&&next<=lastY&&!starts.includes(next)){
        let j=i+1;while(j<starts.length&&starts[j]<next)j++;
        starts.splice(j,0,next);
      }
    }
    // The caller can retry using the responsive default arrangement.
    if (!slots.length) return null;
    const pages = [[]];
    const occupied = (box, page) => page.some((b) => intersects(b, box, iconGap));
    function chooseSlot(item, page) {
      const positioned = Number.isFinite(item.x) && Number.isFinite(item.y);
      const target = positioned ? { x: clamp(item.x, 0, width - w), y: clamp(item.y, 0, height - h), w, h } : null;
      let slot;
      if (
        target &&
        settings.layout === 'free' &&
        !occupied(target, page) &&
        (!navigation || !intersects(target, navigation, iconGap)) &&
        !widgets.some((b) => intersects(target, b, widgetGap))
      )
        slot = target;
      if (!slot) {
        let distance = Infinity;
        for (const b of slots) {
          let candidate = b;
          // Keep explicit edge drops flush without stretching automatic rows.
          if (target && (target.x === 0 || target.y === height - h)) {
            const x = target.x === 0 && b.x < stepX ? 0 : b.x;
            const y = target.y === height - h && height - h - b.y < stepY ? height - h : b.y;
            if (x !== b.x || y !== b.y) {
              const edge = { x, y, w, h };
              if (
                !widgets.some((widget) => intersects(edge, widget, widgetGap)) &&
                (!navigation || !intersects(edge, navigation, iconGap)) &&
                !occupied(edge, page)
              )
                candidate = edge;
            }
          }
          const d = target ? (candidate.x - target.x) ** 2 + (candidate.y - target.y) ** 2 : 0;
          if (d >= distance || occupied(candidate, page)) continue;
          distance = d;
          slot = candidate;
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
    return { size, pages, slots };
  }
  function desktopItemsLayout(items, settings, width, height, widgets, restoreVisible) {
    const layout = itemLayout(items, settings, width, height, widgets);
    if (!layout || (!restoreVisible && layout.pages.length === 1)) return layout;
    // Prefer a vacant cell near the right center. On full pages let automatic
    // icons give way before moving a shortcut that the user positioned.
    const occupied = layout.pages.flat();
    const penalty = width * width + height * height;
    let navigation,
      best = Infinity;
    for (const slot of layout.slots) {
      let cost = (width - slot.x - slot.w) ** 2 + (height / 2 - slot.y - slot.h / 2) ** 2;
      if (cost >= best) continue;
      let priority = 0;
      for (const box of occupied) {
        if (!intersects(slot, box, iconGap)) continue;
        priority = 1;
        if (Number.isFinite(box.item.x) && Number.isFinite(box.item.y)) {
          priority = 2;
          break;
        }
      }
      cost += penalty * priority;
      if (cost < best) {
        best = cost;
        navigation = slot;
      }
    }
    if (best < penalty) return { ...layout, navigation };
    const adjusted = itemLayout(items, settings, width, height, widgets, navigation);
    return adjusted && { ...adjusted, navigation };
  }
  return {
    clamp,
    intersects,
    widgetLayout,
    compactWidgetLayout,
    itemLayout,
    desktopItemsLayout,
    moveWidget,
    resizeWidget,
    fitVideo,
    minimum,
    iconDimensions,
  };
})();
if (typeof module !== 'undefined') module.exports = desktopLayout;

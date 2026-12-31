// Electron's cursor and BrowserWindow bounds use device-independent pixels.
// Only presets follow the display size. A resized desktop keeps its own dimensions.
const minimumSize = { width: 320, height: 420 };
const edges = new Set(['n', 'ne', 'e', 'se', 's', 'sw', 'w', 'nw']);
const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, Math.round(n)));

function windowOptions(input) {
  const p = input?.position;
  const valid =
    Number.isFinite(p?.x) &&
    Math.abs(p.x) < 1 &&
    Number.isFinite(p?.y) &&
    Math.abs(p.y) < 1 &&
    Number.isInteger(p.displayId);
  const options = {
    width: input?.width === 'half' ? 'half' : 'full',
    locked: input?.locked !== false,
    position: valid ? { displayId: p.displayId, x: p.x, y: p.y } : null,
  };
  const size = input?.size;
  if (
    input?.width === 'custom' &&
    Number.isFinite(size?.width) &&
    Number.isFinite(size?.height) &&
    size.width > 0 &&
    size.height > 0
  ) {
    options.width = 'custom';
    options.size = {
      width: Math.max(minimumSize.width, Math.round(size.width)),
      height: Math.max(minimumSize.height, Math.round(size.height)),
    };
  }
  const restore = input?.restoreSize;
  if (
    options.width === 'full' &&
    Number.isInteger(restore?.width) &&
    restore.width >= minimumSize.width &&
    Number.isInteger(restore?.height) &&
    restore.height >= minimumSize.height
  ) {
    options.restoreSize = { width: restore.width, height: restore.height };
  }
  return options;
}

// Allow the desktop to slide past the edges, leaving a small reachable patch.
function constrain(point, size, area) {
  const axis = (n, origin, space, length) => {
    const visible = Math.min(space, length, 96);
    return clamp(n, origin + visible - length, origin + space - visible);
  };
  return {
    x: axis(point.x, area.x, area.width, size.width),
    y: axis(point.y, area.y, area.height, size.height),
  };
}
function windowBounds(area, options) {
  const custom = options.width === 'custom' && options.size;
  const width = custom
    ? Math.min(custom.width, area.width)
    : options.width === 'half'
      ? Math.max(1, Math.round(area.width / 2))
      : area.width;
  const height = custom ? Math.min(custom.height, area.height) : area.height;
  const p = options.position;
  const point = p
    ? { x: area.x + p.x * area.width, y: area.y + p.y * area.height }
    : { x: area.x + (area.width - width) / (custom ? 2 : 1), y: area.y + (area.height - height) / 2 };
  return { width, height, ...constrain(point, { width, height }, area) };
}

// Always work from the initial rectangle, so hitting the minimum doesn't
// displace the stationary edge or compound a delta on the next pointer event.
function resizeBounds(original, edge, dx, dy, area) {
  const box = { ...original };
  if (edge.includes('w') || edge.includes('e')) {
    const west = edge.includes('w');
    box.width = clamp(original.width + (west ? -dx : dx), minimumSize.width, area.width);
    if (west) box.x += original.width - box.width;
  }
  if (edge.includes('n') || edge.includes('s')) {
    const north = edge.includes('n');
    box.height = clamp(original.height + (north ? -dy : dy), minimumSize.height, area.height);
    if (north) box.y += original.height - box.height;
  }
  return box;
}

const resized = (a, b) => a.width !== b.width || a.height !== b.height;
const changed = (a, b) => resized(a, b) || a.x !== b.x || a.y !== b.y;

function createDesktopWindow(screen, initial, onChange = () => {}) {
  let options = windowOptions(initial);
  let win, drag, nativeStart;
  function stopDrag() {
    clearInterval(drag?.timer);
    drag = null;
  }
  const displayForWindow = () => {
    const saved = options.position && screen.getAllDisplays().find((d) => d.id === options.position.displayId);
    return (
      saved ||
      (win
        ? screen.getDisplayMatching(win.getBounds())
        : screen.getDisplayNearestPoint(screen.getCursorScreenPoint()))
    );
  };
  const bounds = () => {
    const display = displayForWindow();
    const missing = options.position && options.position.displayId !== display.id;
    return windowBounds(
      display.workArea,
      missing && options.width === 'custom' ? { ...options, position: null } : options
    );
  };
  function fit() {
    if (!win || win.isDestroyed() || win.isFullScreen()) return;
    stopDrag();
    nativeStart = null;
    const next = bounds();
    if (changed(win.getBounds(), next)) win.setBounds(next);
  }
  function configure(next) {
    const prev = options;
    options = windowOptions(next);
    if (options.width === 'full' && prev.width === 'custom' && win) {
      const { width, height } = win.getBounds();
      const area = screen.getDisplayMatching(win.getBounds()).workArea;
      if (width < area.width || height < area.height) options.restoreSize = { width, height };
    }
    if (win && prev.locked !== options.locked) win.setResizable(!options.locked);
    // An explicit size edit may grow a previously moved window past the
    // monitor edge. Keep it visible without restricting subsequent drags.
    if (options.size && (!prev.size || resized(prev.size, options.size))) {
      const display = displayForWindow();
      const area = display.workArea;
      const box = windowBounds(area, options);
      options.size = { width: box.width, height: box.height };
      if (options.position) {
        options.position = {
          displayId: display.id,
          x: clamp(box.x - area.x, 0, area.width - box.width) / area.width,
          y: clamp(box.y - area.y, 0, area.height - box.height) / area.height,
        };
      }
    }
    fit();
    return options;
  }
  function remember(original, display, custom) {
    const actual = win.getBounds();
    if (!changed(original, actual)) return null;
    const area = display.workArea;
    if (custom && resized(original, actual)) {
      options.width = 'custom';
      options.size = { width: actual.width, height: actual.height };
      delete options.restoreSize;
    }
    options.position = {
      displayId: display.id,
      x: (actual.x - area.x) / area.width,
      y: (actual.y - area.y) / area.height,
    };
    onChange(windowOptions(options));
    return options.position;
  }
  function move(command, edge) {
    if (options.locked || !win || win.isDestroyed() || win.isFullScreen()) return null;
    if (command === 'start') {
      if (drag || (edge !== undefined && !edges.has(edge))) return null;
      nativeStart = null;
      drag = {
        mouse: screen.getCursorScreenPoint(),
        original: win.getBounds(),
        edge,
        display: displayForWindow(),
      };
      // Sample global cursor DIPs in the main process during a hold. A moving
      // native window can leave the pointer stationary relative to Chromium,
      // so a stream of renderer pointermove events is not guaranteed.
      if (!edge) {
        drag.timer = setInterval(() => move('move'), 16);
        drag.timer.unref();
      }
      return null;
    }
    if (!drag) return null;
    if (command === 'cancel') {
      const { original } = drag;
      stopDrag();
      win.setBounds(original);
      return null;
    }
    if (command !== 'move' && command !== 'end') return null;
    const { mouse, original } = drag;
    const cursor = screen.getCursorScreenPoint();
    const display = drag.edge ? drag.display : screen.getDisplayNearestPoint(cursor);
    const area = display.workArea;
    let next;
    if (drag.edge) {
      next = resizeBounds(original, drag.edge, cursor.x - mouse.x, cursor.y - mouse.y, area);
    } else {
      const startArea = drag.display.workArea;
      // A full desktop has no exposed Windows surface. Restore a floating
      // window under the pointer once the long press becomes a real drag.
      // Use the preset even if an older version saved a nonzero offset or
      // Windows rounded the actual bounds at fractional display scaling.
      if (!drag.floating && options.width === 'full') {
        if (Math.hypot(cursor.x - mouse.x, cursor.y - mouse.y) < 4) {
          if (command === 'end') stopDrag();
          return null;
        }
        drag.floating = options.restoreSize || {
          width: Math.max(minimumSize.width, Math.round(startArea.width * 0.8)),
          height: Math.max(minimumSize.height, Math.round(startArea.height * 0.8)),
        };
      }
      let size = original;
      if (drag.floating) {
        size = {
          width: Math.min(drag.floating.width, area.width),
          height: Math.min(drag.floating.height, area.height),
        };
      } else if (command === 'end' && display.id !== drag.display.id) {
        size = windowBounds(area, options);
      }
      const point = constrain(
        {
          x: cursor.x - ((mouse.x - original.x) * size.width) / original.width,
          y: cursor.y - ((mouse.y - original.y) * size.height) / original.height,
        },
        size,
        area
      );
      next = { ...size, ...point };
    }
    const current = win.getBounds();
    if (resized(current, next)) win.setBounds(next);
    else if (current.x !== next.x || current.y !== next.y) win.setPosition(next.x, next.y);
    if (command !== 'end') return null;
    const sizing = !!(drag.edge || drag.floating);
    stopDrag();
    return remember(original, display, sizing);
  }
  function attach(window) {
    win = window;
    // Windows may take the outermost pixels for native frame hit testing.
    // Only a user-initiated resize/move starts a native gesture. Preset
    // changes and setBounds() calls must never become custom sizes.
    function beginNative(event) {
      if (options.locked || win.isFullScreen()) return event.preventDefault();
      if (drag) return;
      nativeStart ??= win.getBounds();
    }
    function endNative() {
      if (!nativeStart) return;
      const original = nativeStart;
      nativeStart = null;
      if (!options.locked && !drag) remember(original, screen.getDisplayMatching(win.getBounds()), true);
    }
    win.on('closed', stopDrag);
    win.webContents.on('render-process-gone', stopDrag);
    win.on('blur', () => {
      if (drag) move('cancel');
    });
    win.on('will-move', beginNative);
    win.on('will-resize', beginNative);
    win.on('moved', endNative);
    win.on('resized', endNative);
    win.webContents.on('did-start-navigation', (_event, _url, inPlace, main) => {
      if (main && !inPlace && drag) move('cancel');
    });
  }
  return { bounds, attach, fit, configure, move };
}

module.exports = { minimumSize, windowOptions, windowBounds, createDesktopWindow };

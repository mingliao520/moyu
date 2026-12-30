// BrowserWindow bounds and Electron screen coordinates are both in DIPs.
// Keep these preferences separate from the desktop icon/widget layout lock.
function windowOptions(input) {
  const p = input?.position;
  const valid = Number.isFinite(p?.x) && Number.isFinite(p?.y) && Number.isInteger(p?.displayId);
  return {
    width: input?.width === 'half' ? 'half' : 'full',
    locked: input?.locked !== false,
    position: valid ? { displayId: p.displayId, x: p.x, y: p.y } : null,
  };
}

// A full-height desktop must be allowed to move vertically too. Keep the
// majority of the window reachable, even when a saved screen has disappeared.
function constrain(point, size, area) {
  const axis = (n, origin, space, length) => {
    const visible = Math.min(space, Math.ceil(length * 0.65));
    return Math.round(Math.max(origin + visible - length, Math.min(origin + space - visible, n)));
  };
  return {
    x: axis(point.x, area.x, area.width, size.width),
    y: axis(point.y, area.y, area.height, size.height),
  };
}
function windowBounds(area, options) {
  const width = options.width === 'half' ? Math.max(1, Math.round(area.width / 2)) : area.width;
  const size = { width, height: area.height };
  const p = options.position;
  const point = p
    ? { x: area.x + p.x * area.width, y: area.y + p.y * area.height }
    : { x: area.x + area.width - width, y: area.y };
  return { ...size, ...constrain(point, size, area) };
}

function createDesktopWindow(screen, initial) {
  let options = windowOptions(initial);
  let win, drag;
  const displayForWindow = () => {
    const saved = options.position && screen.getAllDisplays().find((d) => d.id === options.position.displayId);
    return (
      saved ||
      (win
        ? screen.getDisplayMatching(win.getBounds())
        : screen.getDisplayNearestPoint(screen.getCursorScreenPoint()))
    );
  };
  const bounds = () => windowBounds(displayForWindow().workArea, options);
  function fit() {
    if (!win || win.isDestroyed() || win.isFullScreen()) return;
    drag = null;
    win.setBounds(bounds());
  }
  function configure(next) {
    options = windowOptions(next);
    fit();
    return options;
  }
  function move(command) {
    if (options.locked || !win || win.isDestroyed() || win.isFullScreen()) return null;
    if (command === 'start') {
      drag = { mouse: screen.getCursorScreenPoint(), original: win.getBounds() };
      return null;
    }
    if (!drag) return null;
    if (command === 'cancel') {
      win.setBounds(drag.original);
      drag = null;
      return null;
    }
    if (command !== 'move' && command !== 'end') return null;
    const { mouse, original } = drag;
    const cursor = screen.getCursorScreenPoint();
    const display = screen.getDisplayNearestPoint(cursor);
    const area = display.workArea;
    // On crossing monitors only rescale once, when the button is released.
    const size = command === 'end' ? windowBounds(area, options) : original;
    const point = constrain(
      {
        x: cursor.x - ((mouse.x - original.x) * size.width) / original.width,
        y: cursor.y - ((mouse.y - original.y) * size.height) / original.height,
      },
      size,
      area
    );
    const current = win.getBounds();
    const moved = current.x !== point.x || current.y !== point.y;
    if (command === 'move') {
      if (moved) win.setPosition(point.x, point.y);
      return null;
    }
    drag = null;
    if (moved || current.width !== size.width || current.height !== size.height)
      win.setBounds({ ...size, ...point });
    if (
      point.x === original.x &&
      point.y === original.y &&
      size.width === original.width &&
      size.height === original.height
    )
      return null;
    const actual = win.getBounds();
    options.position = {
      displayId: display.id,
      x: (actual.x - area.x) / area.width,
      y: (actual.y - area.y) / area.height,
    };
    return options.position;
  }
  function attach(window) {
    win = window;
    win.on('will-move', (event) => {
      if (options.locked) event.preventDefault();
    });
    win.on('will-resize', (event) => event.preventDefault());
    win.webContents.on('did-start-navigation', (_event, _url, inPlace, main) => {
      if (main && !inPlace && drag) move('cancel');
    });
  }
  return { bounds, attach, fit, configure, move };
}

module.exports = { windowOptions, windowBounds, createDesktopWindow };

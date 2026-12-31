// Consistent two-pixel line icons independent of system emoji/font coverage.
const glyph = (() => {
  const paths = {
    favorites: 'm12 3 2.9 5.9 6.5.9-4.7 4.6 1.1 6.5-5.8-3.1-5.8 3.1 1.1-6.5-4.7-4.6 6.5-.9Z',
    profile: 'M16 8a4 4 0 1 1-8 0 4 4 0 1 1 8 0M4 21v-1a8 6 0 0 1 16 0v1',
    add: 'M5 12h14M12 5v14',
    close: 'M6 6l12 12M6 18 18 6',
    hide: 'M5 12h14',
    search: 'M17 10.5a6.5 6.5 0 1 1-13 0 6.5 6.5 0 0 1 13 0ZM15.5 15.5 21 21',
    settings:
      'M10 2.5h4l.6 2.3 1.9 1.1 2.3-.6 2 3.4-1.7 1.8v3l1.7 1.8-2 3.4-2.3-.6-1.9 1.1-.6 2.3h-4l-.6-2.3-1.9-1.1-2.3.6-2-3.4 1.7-1.8v-3L3.2 8.7l2-3.4 2.3.6 1.9-1.1ZM15.3 12a3.3 3.3 0 1 1-6.6 0 3.3 3.3 0 1 1 6.6 0Z',
    power: 'M12 2v9M6.5 5.4a9 9 0 1 0 11 0',
    down: 'm6 9 6 6 6-6',
    clock: 'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0ZM12 7v5l4 2',
    date: 'M5 5h14q2 0 2 2v12q0 2-2 2H5q-2 0-2-2V7q0-2 2-2ZM7 3v4m10-4v4M3 10h18m-11 4 2-1v5',
    up: 'M12 20V4m-7 7 7-7 7 7',
    back: 'M20 12H4m7-7-7 7 7 7',
    forward: 'M4 12h16m-7-7 7 7-7 7',
    list: 'M8 6h13M8 12h13M8 18h13M3 6h.5M3 12h.5M3 18h.5',
    expand: 'M5 5h14v14H5z',
    restore: 'M4 8h12v12H4zM8 8V4h12v12h-4',
    left: 'm14.5 6-6 6 6 6',
    right: 'm9.5 6 6 6-6 6',
    recent: 'M3.5 10a8.6 8.6 0 1 1 .7 6M3 5v5h5m4-3v5l3 2',
    calendar:
      'M6 5h12q3 0 3 3v10q0 3-3 3H6q-3 0-3-3V8q0-3 3-3ZM7.5 3v4m9-4v4M3 10h18m-13 4h.1m4 0h.1m4 0h.1m-8.3 3h.1m4 0h.1',
    todo: 'M19 12v5q0 3-3 3H7q-3 0-3-3V7q0-3 3-3h8M8 11l4 4 9-10',
    note: 'M13 4H6Q3 4 3 7v11q0 3 3 3h11q3 0 3-3v-5m-11 2 1-4 8-8q1-1 2 0l1 1q1 1 0 2l-8 8Z',
    system: 'M5 4h14q2 0 2 2v10H3V6q0-2 2-2Zm7 12v4m-4 0h8',
    folder: 'M3 8V6q0-2 2-2h5l2 3h7q2 0 2 2v9q0 2-2 2H5q-2 0-2-2ZM3 10h18',
    newFolder: 'M3 8V6q0-2 2-2h5l2 3h7q2 0 2 2v9q0 2-2 2H5q-2 0-2-2Zm6 5h6m-3-3v6',
    url: 'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0Zm-18 0h18M12 3c-5 4-5 14 0 18 5-4 5-14 0-18Z',
    file: 'M6 3h8l5 5v11q0 2-2 2H6q-1 0-1-2V5q0-2 1-2Zm7 0v6h6M9 13h6m-6 4h4',
    image:
      'M6 3h12q3 0 3 3v12q0 3-3 3H6q-3 0-3-3V6q0-3 3-3ZM3 17l5-5 5 5 4-4 4 4M15 8a1 1 0 1 1-2 0 1 1 0 1 1 2 0',
    exe: 'M5 4h14q2 0 2 2v12q0 2-2 2H5q-2 0-2-2V6q0-2 2-2ZM3 9h18m-14-2.5h.1M10 6.5h.1',
    palette:
      'M12 3a9 9 0 1 0 0 18h1.1c2 0 2.7-2.1 1.5-3.4-1.3-1.5-.5-3.6 1.5-3.6H18c2.2 0 3-1.7 3-3.5C21 6.6 16.9 3 12 3ZM7 12h.2M9 8h.2m4-1h.2m3.6 2.5h.2',
    layout: 'M5 4h14q2 0 2 2v12q0 2-2 2H5q-2 0-2-2V6q0-2 2-2ZM9 4v16M9 11h12',
    database: 'M4 6a8 3 0 1 0 16 0 8 3 0 1 0-16 0Zm0 0v12a8 3 0 1 0 16 0V6M4 12a8 3 0 1 0 16 0',
    reset: 'M3 4v6h6M3.5 10a8.5 8.5 0 1 1 1.3 7',
    customApp: 'M3 5h18v14H3ZM3 9h18M6 7h.01M9 7h.01M8 12h8v4H8Z',
    video: 'M5 4h14q2 0 2 2v12q0 2-2 2H5q-2 0-2-2V6q0-2 2-2ZM10 9l5 3-5 3Z',
    play: 'M7 4l13 8-13 8Z',
    pause: 'M8 5v14M16 5v14',
    volume: 'M3 9h4l5-5v16l-5-5H3ZM16 8a6 6 0 0 1 0 8M19 5a10 10 0 0 1 0 14',
    muted: 'M3 9h4l5-5v16l-5-5H3ZM17 10l5 5m0-5-5 5',
    external: 'M14 4h6v6M20 4 10 14M10 5H5q-1 0-1 1v13q0 1 1 1h13q1 0 1-1v-5',
    home: 'M3 10l9-7 9 7v9a2 2 0 0 1-2 2h-5v-7h-4v7H5a2 2 0 0 1-2-2Z',
    feed: 'M14 4v12a4 4 0 1 1-4-4M14 4q1 5 6 5',
    tv: 'M5 7h14q2 0 2 2v9q0 2-2 2H5q-2 0-2-2V9q0-2 2-2ZM8 3l4 4 4-4M8 12v3M16 12v3',
    grid: 'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z',
    check: 'm5 12 5 5L20 7',
    trash: 'M4 6h16m-14 0 1 15h10l1-15m-9 0V3h6v3m-5 4v7m4-7v7',
  };
  paths.todoLauncher = paths.todo;
  paths.noteLauncher = paths.note;
  return (name) =>
    '<svg class="glyph" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="' +
    (paths[name] || paths.file) +
    '"/></svg>';
})();

const folderIcon =
  '<svg class="folder-art" aria-hidden="true" viewBox="0 0 32 28"><path fill="#ee9c23" d="M1 5q0-3 3-3h9l4 4h11q3 0 3 3v14q0 3-3 3H4q-3 0-3-3Z"/><path fill="#fff4d4" d="M3 8h26v11H3Z"/><path fill="#ffcf59" d="M1 11h30v12q0 3-3 3H4q-3 0-3-3Z"/></svg>';

function collectionIcon(folder) {
  const color = folder?.color;
  if (typeof color !== 'string' || !/^#[a-f0-9]{6}$/i.test(color)) return folderIcon;
  return folderIcon.replace(
    '</svg>',
    '<circle cx="25" cy="20" r="3.6" stroke="#ffffff" stroke-width=".8" fill="' + color + '"/></svg>'
  );
}

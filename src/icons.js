// Consistent two-pixel line icons independent of system emoji/font coverage.
const glyph = (() => {
  const paths = {
    add: 'M5 12h14M12 5v14',
    close: 'M6 6l12 12M6 18 18 6',
    hide: 'M5 12h14',
    search: 'M17 10.5a6.5 6.5 0 1 1-13 0 6.5 6.5 0 0 1 13 0ZM15.5 15.5 21 21',
    settings:
      'M10 2.5h4l.6 2.3 1.9 1.1 2.3-.6 2 3.4-1.7 1.8v3l1.7 1.8-2 3.4-2.3-.6-1.9 1.1-.6 2.3h-4l-.6-2.3-1.9-1.1-2.3.6-2-3.4 1.7-1.8v-3L3.2 8.7l2-3.4 2.3.6 1.9-1.1ZM15.3 12a3.3 3.3 0 1 1-6.6 0 3.3 3.3 0 1 1 6.6 0Z',
    power: 'M12 2v9M6.5 5.4a9 9 0 1 0 11 0',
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
    grid: 'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z',
    check: 'm5 12 5 5L20 7',
    trash: 'M4 6h16m-14 0 1 15h10l1-15m-9 0V3h6v3m-5 4v7m4-7v7',
  };
  return (name) =>
    '<svg class="glyph" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="' +
    (paths[name] || paths.file) +
    '"/></svg>';
})();

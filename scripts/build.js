const fs = require('fs');
const path = require('path');
const root = path.resolve(__dirname, '..');
const required = ['main.js', 'preload.js', 'src/index.html', 'src/renderer.js', 'src/styles.css', 'src/dialogs.css', 'src/popup.js', 'src/desktop-window.js', 'src/wallpaper.js', 'src/storage.js', 'src/windows-shell.js', 'src/native-app-view.js', 'src/native-app-host.ps1', 'src/native-app-widget.js', 'src/config-store.js', 'src/scenes.js', 'src/scene-model.js', 'src/search.js', 'src/layout.js', 'src/icons.js', 'src/twilight.svg', 'src/explorer.css', 'src/explorer.js', 'src/video-links.js', 'src/video-widget.js', 'src/video.css', 'src/video-view.js', 'src/video-guest.js', 'src/notes-model.js', 'src/note-windows.js', 'src/note-preload.js', 'src/note.html', 'src/note.css', 'src/note-renderer.js'];
for (const file of required) {
  const full = path.join(root, file);
  if (!fs.existsSync(full)) throw new Error(`缺少构建文件: ${file}`);
}
const out = path.join(root, 'build');
fs.mkdirSync(out, { recursive: true });
console.log(`Build check passed: ${required.length} files`);

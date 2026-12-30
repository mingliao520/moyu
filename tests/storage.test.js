const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { preparePath, checkDirectory, storageError } = require('../src/storage');

async function fixture(t) {
  const base = await fs.mkdtemp(path.join(os.tmpdir(), 'moyu-'));
  t.after(() => fs.rm(base, { recursive: true, force: true }));
  const root = await fs.realpath(base);
  const dir = path.join(root, '收纳');
  const source = path.join(root, '收纳箱', '图 1.png');
  await fs.mkdir(dir);
  await fs.mkdir(path.dirname(source));
  await fs.writeFile(source, 'original');
  return { root, dir, source };
}

test('storage defaults to links, then makes an independent copy under the chosen folder', async (t) => {
  const { dir, source } = await fixture(t);
  assert.equal((await preparePath(source, '')).target, source);
  assert.equal(await checkDirectory(dir), dir);
  const copy = await preparePath(source, dir);
  assert.deepEqual(copy, { kind: 'file', target: path.join(dir, '图 1.png'), copied: true });
  assert.equal(await fs.readFile(source, 'utf8'), 'original');
  await fs.unlink(source);
  assert.equal(await fs.readFile(copy.target, 'utf8'), 'original');
  assert.equal((await preparePath(copy.target, dir)).copied, false);
  const nested = path.join(dir, '分类');
  await fs.mkdir(nested);
  await fs.rename(copy.target, path.join(nested, '图 1.png'));
  assert.equal((await preparePath(path.join(nested, '图 1.png'), dir)).copied, false);
  assert.deepEqual(await fs.readdir(dir), ['分类']);
});

test('simultaneous imports with identical file names never overwrite an existing file', async (t) => {
  const { dir, source } = await fixture(t);
  const existing = path.join(dir, path.basename(source));
  await fs.writeFile(existing, 'keep');
  const copies = await Promise.all([preparePath(source, dir), preparePath(source, dir)]);
  assert.deepEqual(copies.map((copy) => path.basename(copy.target)).sort(), ['图 1 (2).png', '图 1 (3).png']);
  assert.equal(await fs.readFile(existing, 'utf8'), 'keep');
  for (const file of copies) assert.equal(await fs.readFile(file.target, 'utf8'), 'original');
});

test('applications, shortcuts and directories always open in place', async (t) => {
  const { dir, root } = await fixture(t);
  for (const ext of ['EXE', 'msi', 'lnk', 'bat', 'Url', 'cmd', 'ps1']) {
    const file = path.join(root, 'Tool.' + ext);
    await fs.writeFile(file, 'stub');
    assert.deepEqual(await preparePath(file, dir), { kind: 'file', target: file, copied: false });
  }
  assert.deepEqual(await preparePath(root, dir), { kind: 'folder', target: root, copied: false });
  assert.deepEqual(await fs.readdir(dir), []);
});

test('invalid or unavailable paths cannot silently create an uncollected entry', async (t) => {
  const { dir, source } = await fixture(t);
  await assert.rejects(checkDirectory(source), /文件夹/);
  await assert.rejects(preparePath('relative.jpg', dir), /完整路径/);
  await assert.rejects(preparePath(path.join(dir, 'missing.jpg'), dir), { code: 'ENOENT' });
  await fs.rmdir(dir);
  await assert.rejects(preparePath(source, dir), /收纳失败/);
  assert.equal(await fs.readFile(source, 'utf8'), 'original');
  assert.match(storageError({ code: 'ENOSPC' }), /磁盘空间/);
});

test('a replaced storage folder cannot redirect new copies to a different location', async (t) => {
  const { root, dir, source } = await fixture(t);
  const other = path.join(root, 'other');
  await fs.rename(dir, other);
  await fs.symlink(other, dir, 'junction');
  await assert.rejects(preparePath(source, dir), /路径已改变/);
  assert.deepEqual(await fs.readdir(other), []);
});

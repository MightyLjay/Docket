// The service worker stores a fixed list of files on install. If one is
// missing the install fails and the app never works offline; if one is left
// out, the app breaks offline. These tests keep that list and the folder in step.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile, readdir, access } from 'node:fs/promises';

const root = new URL('../', import.meta.url);
const source = await readFile(new URL('sw.js', root), 'utf8');
const list = source.match(/const FILES = \[([\s\S]*?)\];/);
assert.ok(list, 'sw.js should declare const FILES = [...]');
const files = [...list[1].matchAll(/'([^']+)'/g)].map((match) => match[1]);

test('every stored file exists', async () => {
  for (const file of files) {
    const path = file === './' ? './index.html' : file;
    await assert.doesNotReject(access(new URL(path, root)), `${file} is in FILES but missing`);
  }
});

test('every file the app loads is stored', async () => {
  const expected = ['./', './index.html', './app.css', './manifest.webmanifest'];
  for (const [folder, pattern] of [['js', /\.js$/], ['fonts', /\.woff2$/], ['icons', /\.(svg|png)$/]]) {
    for (const name of await readdir(new URL(`${folder}/`, root))) {
      if (pattern.test(name)) expected.push(`./${folder}/${name}`);
    }
  }
  assert.deepEqual([...files].sort(), expected.sort());
});

test('the page and manifest only point at stored files', async () => {
  const stored = new Set(files.map((file) => file.replace(/^\.\//, '')));
  const page = await readFile(new URL('index.html', root), 'utf8');
  const manifest = JSON.parse(await readFile(new URL('manifest.webmanifest', root), 'utf8'));
  const references = [
    ...[...page.matchAll(/(?:href|src)="(?!#|https?:)([^"]+)"/g)].map((match) => match[1]),
    ...manifest.icons.map((/** @type {{ src: string }} */ icon) => icon.src),
  ];
  for (const reference of references) {
    assert.ok(stored.has(reference.replace(/^\.\//, '')), `${reference} is used but not stored for offline`);
  }
});

test('the cache name is versioned under the docket- prefix', () => {
  assert.match(source, /const CACHE = `docket-\$\{VERSION\}`;/);
});

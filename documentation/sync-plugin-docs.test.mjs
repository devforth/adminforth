import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';

const SCRIPT = path.resolve(import.meta.dirname, 'sync-plugin-docs.mjs');

function site(files) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'plugin-docs-'));
  for (const [name, text] of Object.entries({ 'documentation/docs/tutorial/09-Plugins/_category_.json': '{}', ...files })) {
    fs.mkdirSync(path.dirname(path.join(root, name)), { recursive: true });
    fs.writeFileSync(path.join(root, name), text);
  }
  const cwd = path.join(root, 'documentation');
  return {
    root,
    cwd,
    copy: (name) => path.join(cwd, 'docs/tutorial/09-Plugins', name),
    sync: () => execFileSync('node', [SCRIPT], { cwd }),
  };
}

test('copies docs of every plugin and keeps the files of core', () => {
  const s = site({
    'plugins/README.md': '',
    'plugins/adminforth-audit-log/docs/index.md': 'log',
    'plugins/adminforth-audit-log/docs/a.png': 'png',
    'plugins/af-crud-approve-plugin/docs/index.md': 'crud',
    'plugins/adminforth-new/index.ts': '',
  });
  s.sync();
  assert.equal(fs.readFileSync(s.copy('audit-log/index.md'), 'utf8'), 'log');
  assert.equal(fs.readFileSync(s.copy('audit-log/a.png'), 'utf8'), 'png');
  assert.equal(fs.readFileSync(s.copy('af-crud-approve-plugin/index.md'), 'utf8'), 'crud');
  assert.deepEqual(fs.readdirSync(s.copy('.')).sort(), ['_category_.json', 'af-crud-approve-plugin', 'audit-log']);
});

test('a page or a plugin that was removed does not stay in the copy', () => {
  const s = site({
    'plugins/adminforth-upload/docs/index.md': '',
    'plugins/adminforth-upload/docs/old.md': '',
    'plugins/adminforth-gone/docs/index.md': '',
  });
  s.sync();
  fs.rmSync(path.join(s.root, 'plugins/adminforth-upload/docs/old.md'));
  fs.rmSync(path.join(s.root, 'plugins/adminforth-gone'), { recursive: true });
  s.sync();
  assert.deepEqual(fs.readdirSync(s.copy('upload')), ['index.md']);
  assert.equal(fs.existsSync(s.copy('gone')), false);
});

async function watching(run) {
  const s = site({ 'plugins/adminforth-upload/docs/index.md': 'old' });
  s.sync();
  const watcher = spawn('node', [SCRIPT, '--watch'], { cwd: s.cwd, stdio: ['ignore', 'inherit', 'ignore'] });
  await sleep(700);
  const docs = path.join(s.root, 'plugins/adminforth-upload/docs');
  try {
    await run({ page: path.join(docs, 'index.md'), docs, copied: () => fs.readFileSync(s.copy('upload/index.md'), 'utf8') });
    assert.equal(watcher.exitCode, null, 'the watcher stopped');
  } finally {
    watcher.kill();
  }
}

test('--watch copies every save of an editor that replaces the file', () => watching(async ({ page, copied }) => {
  for (const text of ['first', 'second', 'third']) {
    fs.writeFileSync(`${page}~`, text);
    fs.renameSync(`${page}~`, page);
    await sleep(400);
    assert.equal(copied(), text);
  }
}));

test('--watch survives temporary files of editors', () => watching(async ({ page, docs, copied }) => {
  for (let i = 0; i < 200; i++) {
    fs.writeFileSync(path.join(docs, `4913${i}`), '');
    fs.rmSync(path.join(docs, `4913${i}`));
  }
  fs.symlinkSync('user@host.1', path.join(docs, '.#index.md')); // a lock of Emacs
  await sleep(300);
  fs.writeFileSync(page, 'new');
  await sleep(400);
  assert.equal(copied(), 'new');
}));

import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import CodeInjector from '../../adminforth/modules/codeInjector';

const root = mkdtempSync(path.join(os.tmpdir(), 'af-package-manager-path-'));
const { execPath, env: { PATH } } = process;

afterEach(() => {
  process.execPath = execPath;
  process.env.PATH = PATH;
  rmSync(root, { recursive: true, force: true });
});

it('runs the pnpm from PATH when there is no pnpm next to node', async () => {
  const [bin, custom] = ['bin', 'custom'].map((dir) => path.join(root, dir));
  [bin, custom].forEach((dir) => mkdirSync(dir));
  writeFileSync(path.join(custom, 'package.json'), '{}');
  writeFileSync(path.join(custom, 'pnpm-lock.yaml'), "lockfileVersion: '9.0'\n");
  writeFileSync(path.join(bin, 'pnpm'), '#!/bin/sh\necho "$@" > called\n', { mode: 0o755 });
  process.env.PATH = `${bin}${path.delimiter}${PATH}`;
  process.execPath = path.join(root, 'node');
  const injector = new CodeInjector({
    config: { baseUrl: '', customization: { brandNameSlug: 'test', customComponentsDir: custom, spaBuildDir: root } },
  } as any);

  await injector.runPackageManagerShell({ command: 'install', cwd: custom });

  expect(readFileSync(path.join(custom, 'called'), 'utf8')).toBe('install\n');
});

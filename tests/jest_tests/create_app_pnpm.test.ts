import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

// utils.js runs the CLI entry on import, see create_app_secret.test.ts
const { installDependenciesPnpm } = await (async () => {
  const argv = process.argv;
  const log = console.log;
  const cwd = process.cwd();
  process.argv = argv.slice(0, 2);
  console.log = () => undefined;
  process.chdir(os.tmpdir());
  try {
    return await import('../../adminforth/commands/createApp/utils.js') as any;
  } finally {
    process.chdir(cwd);
    process.argv = argv;
    console.log = log;
  }
})();

let root: string;
const savedPath = process.env.PATH;

beforeEach(async () => {
  root = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'af-create-app-pnpm-')));
});

afterEach(async () => {
  process.env.PATH = savedPath;
  await fs.rm(root, { recursive: true, force: true });
});

it('installs with the pnpm from PATH, without running it through node', async () => {
  const [bin, app, custom] = ['bin', 'app', 'app/custom'].map((dir) => path.join(root, dir));
  await Promise.all([bin, custom].map((dir) => fs.mkdir(dir, { recursive: true })));
  // like the native pnpm 12, this file is not JavaScript
  await fs.writeFile(path.join(bin, 'pnpm'), '#!/bin/sh\necho "$@" > installed\n', { mode: 0o755 });
  process.env.PATH = `${bin}${path.delimiter}${savedPath}`;

  await installDependenciesPnpm({ customDir: custom }, app);

  expect(await fs.readFile(path.join(app, 'installed'), 'utf8')).toBe('install\n');
  expect(await fs.readFile(path.join(custom, 'installed'), 'utf8')).toBe('install\n');
});

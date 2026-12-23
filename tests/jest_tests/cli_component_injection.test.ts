import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { updateCrudInjectionConfig } from '../../adminforth/commands/createCustomComponent/configUpdater.js';

const originalCwd = process.cwd();
let app: string;

beforeEach(async () => {
  app = await fs.mkdtemp(path.join(os.tmpdir(), 'af-injection-'));
  await fs.mkdir(path.join(app, 'resources'));
  process.chdir(app);
});

afterEach(async () => {
  process.chdir(originalCwd);
  await fs.rm(app, { recursive: true, force: true });
});

test.each([
  ['a string', `'@@/Existing.vue'`],
  ['an object', `{ file: '@@/Existing.vue' }`],
  ['an array', `['@@/Existing.vue']`],
])('keeps an existing injection written as %s', async (_name, existing) => {
  const file = path.join(app, 'resources/users.ts');
  await fs.writeFile(file, `export default {
  resourceId: 'users',
  options: { pageInjections: { show: { bottom: ${existing} } } },
};
`);

  await updateCrudInjectionConfig('users', 'show', 'bottom', '@@/New.vue', false);

  const source = await fs.readFile(file, 'utf-8');
  expect(source).toMatch(/bottom: \[[\s\S]*@@\/Existing\.vue[\s\S]*@@\/New\.vue[\s\S]*\]/);
});

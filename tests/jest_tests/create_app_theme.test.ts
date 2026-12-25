import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const currentDir = path.dirname(fileURLToPath(import.meta.url));
const createAppDir = path.resolve(currentDir, '../../adminforth/commands/createApp');

// utils.js imports the CLI entry (cli.js), whose top-level command switch runs on import and
// whose import graph runs dotenv.config({ path: '.env' }) against the cwd; import it with no argv
// command, a muted console and an empty cwd so nothing dispatches, prints or leaks into process.env
const { writeTemplateFiles } = await (async () => {
  const argv = process.argv;
  const log = console.log;
  const cwd = process.cwd();
  process.argv = argv.slice(0, 2);
  console.log = () => undefined;
  process.chdir(os.tmpdir());
  try {
    return await import('../../adminforth/commands/createApp/utils.js');
  } finally {
    process.chdir(cwd);
    process.argv = argv;
    console.log = log;
  }
})();


const options = {
  appName: 'theme-demo',
  dbUrl: 'sqlite://.db.sqlite',
  dbUrlProd: 'sqlite:///code/db/.db.sqlite',
  prismaDbUrl: null,
  prismaDbUrlProd: null,
  provider: 'sqlite',
  nodeMajor: 22,
  sqliteFile: '.db.sqlite',
};

it('puts the theme of a new app into custom/theme.css', async () => {
  const app = await fs.mkdtemp(path.join(os.tmpdir(), 'af-create-app-'));
  try {
    await writeTemplateFiles(createAppDir, app, false, false, options);
    const theme = await fs.readFile(path.join(app, 'custom', 'theme.css'), 'utf-8');
    expect(theme).toContain('--sidebar-text: #213045;');
    expect(theme).toContain('--sidebar-text-strong: #bbc4d2;');
    expect(await fs.readFile(path.join(app, 'index.ts'), 'utf-8')).not.toMatch(/styles|loginBackground/);
  } finally {
    await fs.rm(app, { recursive: true, force: true });
  }
}, 30_000);

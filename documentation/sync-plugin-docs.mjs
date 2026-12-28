// Docs of a plugin live in its repository, the site is built from their copies in 09-Plugins/<plugin>/
import fs from 'node:fs';
import path from 'node:path';

const PLUGINS = '../plugins';
const TARGET = 'docs/tutorial/09-Plugins';

const folders = (dir) => fs.readdirSync(dir, { withFileTypes: true }).filter((entry) => entry.isDirectory()).map((entry) => entry.name);

const copies = folders(PLUGINS)
  .map((repo) => ({ from: path.join(PLUGINS, repo, 'docs'), to: path.join(TARGET, repo.replace(/^adminforth-/, '')) }))
  .filter(({ from }) => fs.existsSync(from));

if (process.argv.includes('--watch')) {
  for (const { from, to } of copies) {
    // shortcut: docs/ of plugins are flat, a subfolder is copied only at start, watch it too when one appears.
    // Not `recursive`: on Linux it loses a file after an editor replaces it on save
    fs.watch(from, (event, name) => {
      try {
        fs.copyFileSync(path.join(from, name), path.join(to, name));
      } catch (error) {
        // ENOENT: a deleted, temporary or lock file of an editor
        if (error.code !== 'ENOENT') console.warn(error.message);
      }
    });
  }
} else {
  folders(TARGET).forEach((name) => fs.rmSync(path.join(TARGET, name), { recursive: true }));
  copies.forEach(({ from, to }) => fs.cpSync(from, to, { recursive: true }));
}

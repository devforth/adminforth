import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import request from 'supertest';
import ExpressServer from '../../adminforth/servers/express';

const require = createRequire(new URL('../../adminforth/package.json', import.meta.url));
const express = require('express');

const serveDir = mkdtempSync(path.join(os.tmpdir(), 'af-spa-assets-'));
mkdirSync(path.join(serveDir, 'assets', 'plugins'), { recursive: true });
writeFileSync(path.join(serveDir, 'assets', 'app.js'), 'ok');
writeFileSync(path.join(serveDir, 'assets', 'my logo.js'), 'logo');

const server = new ExpressServer({
  config: { baseUrl: '', customization: { brandName: 'Test' } },
  runningHotReload: false,
  codeInjector: { getServeDir: () => serveDir, getSpaDir: () => '../../adminforth/spa', getCustomThemePath: () => undefined },
} as any) as any;
server.expressApp = express();
server.setupSpaServer();

afterAll(() => {
  rmSync(serveDir, { recursive: true, force: true });
});

it('answers every asset request: 404 for a directory, the file despite a query string', async () => {
  await request(server.expressApp).get('/assets/plugins').timeout(2000).expect(404);
  await request(server.expressApp).get('/assets/app.js?v=1').timeout(2000).expect(200, 'ok');
});

it('serves a file with a space in its name and nothing outside of the serve folder', async () => {
  await request(server.expressApp).get('/assets/my%20logo.js').timeout(2000).expect(200, 'logo');
  const outside = path.basename(serveDir);
  await request(server.expressApp).get(`/assets/%2e%2e%2f%2e%2e%2f${outside}%2fassets%2fapp.js`).timeout(2000).expect(404);
});

import { jest } from '@jest/globals';
import { mkdtempSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const currentDir = path.dirname(fileURLToPath(import.meta.url));
const applicationDir = path.resolve(currentDir, '../application');

// resolves to the BUILT package (adminforth/dist) the test application runs on;
// rebuild it (`npx tsc` in adminforth/) after editing adminforth sources or the assertions below test stale code
const require = createRequire(import.meta.url);
// jest's resolver does not know the `node:sqlite` builtin, so it is required directly
const { DatabaseSync } = require('node:sqlite');
const adminforthEntry = require.resolve('adminforth', { paths: [applicationDir] });
const { default: AdminForth } = await import(pathToFileURL(adminforthEntry).href);

const fixtureDir = mkdtempSync(path.join(os.tmpdir(), 'af-menu-badges-'));
const dbPath = path.join(fixtureDir, 'db.sqlite');
const db = new DatabaseSync(dbPath);
db.exec('CREATE TABLE users (id INTEGER PRIMARY KEY, email TEXT NOT NULL, password_hash TEXT NOT NULL);');
db.close();

process.env.ADMINFORTH_SECRET ??= 'x'.repeat(64);

const hiddenBadge = jest.fn(async () => 2);

delete (globalThis as any).adminforth;
const app = new AdminForth({
  baseUrl: '',
  auth: {
    usersResourceId: 'users',
    usernameField: 'email',
    passwordHashField: 'password_hash',
  },
  dataSources: [{ id: 'sqlite', url: `sqlite://${dbPath}` }],
  resources: [
    {
      resourceId: 'users',
      table: 'users',
      dataSource: 'sqlite',
      columns: [
        { name: 'id', primaryKey: true },
        { name: 'email' },
        { name: 'password_hash', backendOnly: true },
      ],
    },
  ],
  menu: [
    { label: 'Users', resourceId: 'users', itemId: 'shown', badge: async () => 1 },
    { label: 'Hidden', resourceId: 'users', itemId: 'hidden', badge: hiddenBadge, visible: () => false },
    { label: 'Empty', resourceId: 'users', itemId: 'empty', badge: async () => null },
    { label: 'Nothing', resourceId: 'users', itemId: 'nothing', badge: (() => undefined) as any },
    { label: 'Wrong', resourceId: 'users', itemId: 'wrong', badge: (() => true) as any },
  ],
});
await app.discoverDatabases();

const endpoints: any[] = [];
app.restApi.registerEndpoints({ endpoint: (config: any) => endpoints.push(config) });

const getBadges = () => endpoints.find((endpoint) => endpoint.path === '/get_menu_badges')
  .handler({ adminUser: { pk: '1', username: 'admin@example.test', dbUser: {} } });

afterAll(() => {
  rmSync(fixtureDir, { recursive: true, force: true });
});

describe('/get_menu_badges', () => {
  it('skips badges of menu items hidden from the user', async () => {
    expect(await getBadges()).toEqual({ shown: 1, empty: null, nothing: null });
    expect(hiddenBadge).not.toHaveBeenCalled();
  });

  it('returns null for a badge whose callback returns null', async () => {
    expect(await getBadges()).toHaveProperty('empty', null);
  });

  it('returns null for a badge whose callback returns nothing and skips one of a wrong type', async () => {
    const badges = await getBadges();
    expect(badges).toHaveProperty('nothing', null);
    expect(badges).not.toHaveProperty('wrong');
  });
});

describe('getMenuWithContributions', () => {
  it('keeps the menu when one provider throws', async () => {
    app.registerMenuContributionProvider(() => { throw new Error('broken provider'); });
    app.registerMenuContributionProvider(async () => { throw new Error('broken async provider'); });
    app.registerMenuContributionProvider(async () => [{ item: { label: 'Extra', itemId: 'extra', path: '/extra' } }]);

    const menu = await app.getMenuWithContributions({ pk: '1', username: 'admin@example.test', dbUser: {} });

    expect(menu.map((item: any) => item.itemId)).toEqual(['shown', 'hidden', 'empty', 'nothing', 'wrong', 'extra']);
  });
});

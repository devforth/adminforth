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
const { default: AdminForth, Filters } = await import(pathToFileURL(adminforthEntry).href);

const fixtureDir = mkdtempSync(path.join(os.tmpdir(), 'af-virtual-filter-'));
const dbPath = path.join(fixtureDir, 'db.sqlite');
const db = new DatabaseSync(dbPath);
db.exec(`
  CREATE TABLE users (id INTEGER PRIMARY KEY, email TEXT NOT NULL, password_hash TEXT NOT NULL);
  CREATE TABLE items (id INTEGER PRIMARY KEY, title TEXT);
  INSERT INTO items VALUES (1, 'one'), (2, 'two');
`);
db.close();

process.env.ADMINFORTH_SECRET ??= 'x'.repeat(64);

const items = (resourceId: string, hooks = {}) => ({
  resourceId,
  table: 'items',
  dataSource: 'sqlite',
  columns: [
    { name: 'id', primaryKey: true },
    { name: 'title' },
    { name: 'flag', virtual: true, type: AdminForth.Types.STRING },
    { name: 'other', virtual: true, type: AdminForth.Types.STRING },
  ],
  hooks,
});

// AdminForth allows one instance per process
delete (globalThis as any).adminforth;
const app = new AdminForth({
  baseUrl: '',
  auth: { usersResourceId: 'users', usernameField: 'email', passwordHashField: 'password_hash' },
  dataSources: [{ id: 'sqlite', url: `sqlite://${dbPath}` }],
  resources: [
    {
      resourceId: 'users',
      table: 'users',
      dataSource: 'sqlite',
      columns: [{ name: 'id' }, { name: 'email' }, { name: 'password_hash', backendOnly: true }],
    },
    items('plain'),
    items('hooked', {
      list: {
        beforeDatasourceRequest: async ({ query }: any) => {
          query.filters = query.filters.map((filter: any) => (filter.field === 'flag' ? Filters.EQ('title', filter.value) : filter));
          return { ok: true };
        },
      },
    }),
  ],
  menu: [{ label: 'Items', resourceId: 'plain' }],
});
await app.discoverDatabases();

const endpoints: any[] = [];
app.restApi.registerEndpoints({ endpoint: (config: any) => endpoints.push(config) });

function list(resourceId: string, filters: any[]) {
  const { handler } = endpoints.find((endpoint) => endpoint.path === '/get_resource_data');
  return handler({
    body: { resourceId, source: 'list', limit: 10, offset: 0, sort: [], filters },
    adminUser: { pk: '1', username: 'admin@example.test', dbUser: {} },
    headers: {}, query: {}, cookies: {}, requestUrl: '/get_resource_data', response: {}, abortSignal: new AbortController().signal,
  });
}

const filterShown = (resourceId: string, name: string) =>
  app.config.resources.find((resource: any) => resource.resourceId === resourceId).columns.find((column: any) => column.name === name).showIn.filter;

afterAll(() => {
  rmSync(fixtureDir, { recursive: true, force: true });
});

it('shows the filter of a virtual column only when a list hook can replace it', () => {
  expect(filterShown('plain', 'flag')).toBe(false);
  expect(filterShown('plain', 'title')).toBe(true);
  expect(filterShown('hooked', 'flag')).toBe(true);
});

it('answers a filter by a virtual column with a readable error unless a hook replaced it', async () => {
  expect((await list('plain', [Filters.EQ('flag', 'one')])).error).toContain('column "flag" is virtual');
  expect((await list('hooked', [Filters.EQ('other', 'one')])).error).toContain('column "other" is virtual');
  expect((await list('hooked', [Filters.EQ('flag', 'one')])).data).toHaveLength(1);
});

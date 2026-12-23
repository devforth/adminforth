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

const fixtureDir = mkdtempSync(path.join(os.tmpdir(), 'af-hook-scope-'));
const dbPath = path.join(fixtureDir, 'db.sqlite');
const db = new DatabaseSync(dbPath);
db.exec(`
  CREATE TABLE users (id INTEGER PRIMARY KEY, email TEXT NOT NULL, password_hash TEXT NOT NULL);
  CREATE TABLE cities (id INTEGER PRIMARY KEY, name TEXT, owner TEXT, public INTEGER);
  CREATE TABLE items (id INTEGER PRIMARY KEY, name TEXT, code TEXT, city_id INTEGER);
  INSERT INTO cities VALUES (1, 'Kyiv', 'me', 0), (2, 'Lviv', 'other', 0), (3, 'Odesa', 'other', 1);
  INSERT INTO items VALUES (1, 'one', 'a', 1), (2, 'two', 'b', 1);
`);
db.close();

process.env.ADMINFORTH_SECRET ??= 'x'.repeat(64);

let listHook: any;
let createAllowed: any;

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
      columns: [{ name: 'id', primaryKey: true }, { name: 'email' }, { name: 'password_hash', backendOnly: true }],
    },
    {
      resourceId: 'cities',
      table: 'cities',
      dataSource: 'sqlite',
      recordLabel: (record: any) => record.name,
      columns: [{ name: 'id', primaryKey: true }, { name: 'name' }, { name: 'owner' }, { name: 'public' }],
    },
    {
      resourceId: 'items',
      table: 'items',
      dataSource: 'sqlite',
      hooks: { list: { beforeDatasourceRequest: (input: any) => listHook(input) } },
      columns: [
        { name: 'id', primaryKey: true },
        { name: 'name' },
        { name: 'code', isUnique: true },
        {
          name: 'city_id',
          foreignResource: {
            resourceId: 'cities',
            searchableFields: ['name'],
            hooks: {
              dropdownList: {
                beforeDatasourceRequest: async ({ query }: any) => {
                  query.filters = Filters.OR([Filters.EQ('owner', 'me'), Filters.EQ('public', 1)]);
                  return { ok: true };
                },
              },
            },
          },
        },
      ],
      options: {
        allowedActions: { create: () => createAllowed },
        actions: [{ id: 'act', name: 'Act', action: async () => ({ ok: true }) }],
      },
    },
  ],
  menu: [{ label: 'Items', resourceId: 'items' }],
});
await app.discoverDatabases();

const endpoints: any[] = [];
app.restApi.registerEndpoints({ endpoint: (config: any) => endpoints.push(config) });

function call(endpointPath: string, body: Record<string, unknown>) {
  const { handler } = endpoints.find((endpoint) => endpoint.path === endpointPath);
  return handler({
    body: { resourceId: 'items', ...body },
    adminUser: { pk: '1', username: 'admin@example.test', dbUser: {} },
    headers: {}, query: {}, cookies: [], requestUrl: endpointPath, response: {}, abortSignal: new AbortController().signal, tr: async (message: string) => message,
  });
}

beforeEach(() => {
  listHook = async () => ({ ok: true });
  createAllowed = true;
});

afterAll(() => {
  rmSync(fixtureDir, { recursive: true, force: true });
});

it('runs no action on a record outside of a scope which replaces the filter of the key column', async () => {
  listHook = async ({ filtersTools }: any) => {
    filtersTools.replaceOrAddTopFilter(Filters.EQ('id', 2));
    return { ok: true };
  };

  expect(await call('/start_custom_action', { actionId: 'act', recordId: '1' })).toEqual({ error: 'Record with 1 not found' });
  expect(await call('/start_custom_action', { actionId: 'act', recordId: '2' })).toMatchObject({ ok: true });
});

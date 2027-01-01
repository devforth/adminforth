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
let afterSaveHooks: any[];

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
      hooks: {
        list: { beforeDatasourceRequest: (input: any) => listHook(input) },
        create: { afterSave: [0, 1].map((index) => async () => afterSaveHooks[index] ?? { ok: true }) },
      },
      columns: [
        { name: 'id', primaryKey: true },
        { name: 'name' },
        { name: 'code', isUnique: true },
        {
          name: 'city_id',
          foreignResource: {
            resourceId: 'cities',
            searchableFields: ['id', 'name'],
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
  afterSaveHooks = [];
});

afterAll(() => {
  rmSync(fixtureDir, { recursive: true, force: true });
});

it('keeps the OR scope of a dropdown hook when the user searches', async () => {
  const search = async (text: string) => (await call('/get_resource_foreign_data', { column: 'city_id', limit: 10, offset: 0, search: text })).items;

  expect(await search('Lviv')).toEqual([]);
  expect(await search('Odesa')).toEqual([{ value: 3, label: 'Odesa' }]);
});

it('searches a dropdown by the columns which can hold the text', async () => {
  const search = async (text: string) => (await call('/get_resource_foreign_data', { column: 'city_id', limit: 10, offset: 0, search: text })).items;

  expect(await search('3')).toEqual([{ value: 3, label: 'Odesa' }]);
  expect(await search('ode')).toEqual([{ value: 3, label: 'Odesa' }]);
});

it('keeps the filter of the request when a list hook adds its own', async () => {
  listHook = async ({ filtersTools }: any) => {
    filtersTools.replaceOrAddTopFilter(Filters.GTE('id', 1));
    return { ok: true };
  };

  const { data } = await call('/get_resource_data', { source: 'list', limit: 10, offset: 0, sort: [], filters: { field: 'name', operator: 'eq', value: 'two' } });

  expect(data.map((item: any) => item.name)).toEqual(['two']);
});

it('answers a list filter which the column can not hold with a readable error', async () => {
  const response = await call('/get_resource_data', { source: 'list', limit: 10, offset: 0, sort: [], filters: [{ field: 'id', operator: 'gte', value: 'abc' }] });

  expect(response.error).toMatch(/Value is not an integer. Field id /);
});

it('answers a filter value which the database refuses', async () => {
  const list = (filters: any[]) => call('/get_resource_data', { source: 'list', limit: 10, offset: 0, sort: [], filters });
  const aggregate = (filters: any[]) => call('/aggregate', { aggregations: { n: { operation: 'count' } }, filters });
  const filters = [{ field: 'name', operator: 'eq', value: 'x' }];
  let message = '';
  app.connectors.sqlite.getDataWithOriginalTypes = app.connectors.sqlite.getAggregateWithOriginalTypes = async () => { throw new Error(message); };
  try {
    for (const text of ["Cannot parse string 'abc' as Int64: syntax error at begin of string", 'Cannot read DateTime: unexpected word', 'Decimal math overflow', "Invalid base64Decode value (a b), cannot be decoded", 'Out of Range Error: Overflow in multiplication of INT64 (7 * 2)!', 'Expected boolean value but get EOF', 'Unexpected value 0 in enum', 'Conversion Error: Could not convert string', "Value a: while executing b cannot be parsed as UUID for query parameter 'p0'"]) {
      message = `${text}: In scope SELECT COUNT(*) FROM items`;
      expect(await list(filters)).toEqual({ error: 'Filter: the database can not read a value of this filter or of the records' });
      await expect(list([])).rejects.toThrow(message);
      expect(await aggregate(filters)).toEqual({ error: 'Filter: the database can not read a value of this filter or of the records' });
    }
    for (message of ['no such table: items', "Unknown table items: In scope SELECT COUNT(*) FROM items WHERE name = 'Cannot parse '", 'Attempt to read after eof.', 'Invalid Input Error: Attempting to fetch from a closed result']) {
      await expect(list(filters)).rejects.toThrow(message);
      expect(await aggregate(filters)).toEqual({ error: message });
    }
  } finally {
    delete app.connectors.sqlite.getDataWithOriginalTypes;
    delete app.connectors.sqlite.getAggregateWithOriginalTypes;
  }
  expect((await list([{ field: 'id', operator: 'eq', value: 'failed. While processing 1' }])).error).toMatch(/^Value is not an integer.*failed\. While processing 1/);
});

it('runs no action on a record outside of a scope which replaces the filter of the key column', async () => {
  listHook = async ({ filtersTools }: any) => {
    filtersTools.replaceOrAddTopFilter(Filters.EQ('id', 2));
    return { ok: true };
  };

  expect(await call('/start_custom_action', { actionId: 'act', recordId: '1' })).toEqual({ error: 'Record with 1 not found' });
  expect(await call('/start_custom_action', { actionId: 'act', recordId: '2' })).toMatchObject({ ok: true });
});

it('denies an operation when its allowedActions callback returns an empty text', async () => {
  createAllowed = '';

  expect(await call('/create_record', { record: { name: 'x' }, requiredColumnsToSkip: [] })).toHaveProperty('error');
});

it('creates records without a value of a unique column and gets their ids from the database', async () => {
  const create = (record: any) => call('/create_record', { record, requiredColumnsToSkip: [] });

  expect(await create({ id: null, name: 'three' })).toMatchObject({ ok: true, newRecordId: '3' });
  expect(await create({ name: 'four', code: null })).toMatchObject({ ok: true, newRecordId: '4' });
  expect(await create({ name: 'five', code: 'a' })).toMatchObject({ error: 'Record with code a already exists' });
});

it('returns the warnings of the afterSave hooks with the created record', async () => {
  const create = () => call('/create_record', { record: { name: 'warned' }, requiredColumnsToSkip: [] });

  expect((await create()).warnings).toBeUndefined();
  afterSaveHooks = [{ ok: true, warning: 'first' }, { ok: true, warning: 'second' }];
  expect(await create()).toMatchObject({ ok: true, newRecordId: expect.any(String), warnings: ['first', 'second'] });
});

import { mkdtempSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const currentDir = path.dirname(fileURLToPath(import.meta.url));
const applicationDir = path.resolve(currentDir, '../application');

// resolves to the BUILT package (adminforth/dist): rebuild it after editing adminforth sources
const require = createRequire(import.meta.url);
// jest's resolver does not know the `node:sqlite` builtin, so it is required directly
const { DatabaseSync } = require('node:sqlite');
const adminforthEntry = require.resolve('adminforth', { paths: [applicationDir] });
const { default: AdminForth, Filters } = await import(pathToFileURL(adminforthEntry).href);

const fixtureDir = mkdtempSync(path.join(os.tmpdir(), 'af-record-id-response-'));
const dbPath = path.join(fixtureDir, 'db.sqlite');
const db = new DatabaseSync(dbPath);
db.exec(`
  CREATE TABLE users (id INTEGER PRIMARY KEY, email TEXT NOT NULL, password_hash TEXT NOT NULL);
  CREATE TABLE numbered (id INTEGER PRIMARY KEY, title TEXT);
  CREATE TABLE notes (numbered_id INTEGER PRIMARY KEY, related JSON, owner_id INTEGER);
  INSERT INTO numbered VALUES (1, 'one');
  INSERT INTO notes VALUES (1, '[1,99]', 98);
`);
db.close();

process.env.ADMINFORTH_SECRET ??= 'x'.repeat(64);

const adminUser = { pk: '1', username: 'admin@example.test', dbUser: {} };

// AdminForth allows one instance per process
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
        { name: 'id' },
        { name: 'email' },
        { name: 'password_hash', backendOnly: true },
      ],
    },
    {
      resourceId: 'numbered',
      table: 'numbered',
      dataSource: 'sqlite',
      columns: [
        { name: 'id', primaryKey: true },
        { name: 'title' },
      ],
    },
    {
      resourceId: 'notes',
      table: 'notes',
      dataSource: 'sqlite',
      columns: [
        { name: 'numbered_id', primaryKey: true, foreignResource: { resourceId: 'numbered' } },
        { name: 'related', type: 'json', isArray: { enabled: true, itemType: 'integer' }, foreignResource: { resourceId: 'numbered' } },
        { name: 'owner_id', foreignResource: { resourceId: 'numbered' } },
      ],
    },
  ],
  menu: [{ label: 'Numbered', resourceId: 'numbered' }],
});
await app.discoverDatabases();

const endpoints: any[] = [];
app.restApi.registerEndpoints({ endpoint: (config: any) => endpoints.push(config) });

function callEndpoint(endpointPath: string, body: Record<string, unknown>) {
  const { handler } = endpoints.find((endpoint) => endpoint.path === endpointPath);
  return handler({ body, adminUser, headers: {}, query: {}, cookies: {}, requestUrl: endpointPath, response: {}, abortSignal: new AbortController().signal });
}

afterAll(() => {
  rmSync(fixtureDir, { recursive: true, force: true });
});

// a JSON number loses digits past 2^53, so ids are returned as strings, numeric keys too
it('returns the id of a created record with a numeric key as a string', async () => {
  const res = await callEndpoint('/create_record', { resourceId: 'numbered', record: { id: 42, title: 'first' } });

  expect(res).toMatchObject({ ok: true, newRecordId: '42', redirectToRecordId: '42' });
});

it('updates and deletes a record with a numeric key by its id sent as a string, and returns that id as a string', async () => {
  await callEndpoint('/create_record', { resourceId: 'numbered', record: { id: 7, title: 'first' } });

  expect(await callEndpoint('/update_record', { resourceId: 'numbered', recordId: '7', record: { title: 'second' } }))
    .toEqual({ ok: true, recordId: '7' });
  expect(await app.resource('numbered').get([Filters.EQ('id', 7)])).toMatchObject({ title: 'second' });

  expect(await callEndpoint('/delete_record', { resourceId: 'numbered', primaryKey: '7' }))
    .toEqual({ ok: true, recordId: '7' });
  expect(await app.resource('numbered').count([Filters.EQ('id', 7)])).toBe(0);
});

it('keeps the key of a row when the key is a foreign key and its target record is deleted', async () => {
  await app.resource('notes').create({ numbered_id: 99, related: [] });
  const res = await callEndpoint('/get_resource_data', { source: 'list', resourceId: 'notes', limit: 10, offset: 0, filters: [Filters.EQ('numbered_id', 99)], sort: [] });
  await app.resource('notes').delete(99);

  expect(res.recordIds).toEqual([99]);
  expect(res.data[0].numbered_id).toEqual({ pk: 99, label: 99 });
});

it('lists plain ids when the primary key is a foreign key, and keeps an id whose target record is deleted', async () => {
  const res = await callEndpoint('/get_resource_data', { source: 'list', resourceId: 'notes', limit: 10, offset: 0, filters: [], sort: [] });

  expect(res.recordIds.map(String)).toEqual(['1']);
  expect(res.data[0].related.map((item: any) => String(item.pk))).toEqual(['1', '99']);
  expect(res.data[0].owner_id).toEqual({ pk: 98, label: 98 });
});

it.each([['numbered', ['title']], ['notes', ['related']]])('lists the ids of %s when the primary key is not in the asked columns', async (resourceId, columns) => {
  const res = await callEndpoint('/get_resource_data', { source: 'list', resourceId, columns, limit: 1, offset: 0, filters: [], sort: [] });

  expect(res.recordIds.map(String)).toEqual(['1']);
  expect(Object.keys(res.data[0]).filter((key) => !key.startsWith('_'))).toEqual(columns);
});

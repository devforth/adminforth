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

const fixtureDir = mkdtempSync(path.join(os.tmpdir(), 'af-password-hash-column-'));
const dbPath = path.join(fixtureDir, 'db.sqlite');
const db = new DatabaseSync(dbPath);
db.exec(`
  CREATE TABLE users (id INTEGER PRIMARY KEY, email TEXT NOT NULL, password_hash TEXT NOT NULL);
  INSERT INTO users VALUES (1, 'a@example.test', 'hash-a');
`);
db.close();

process.env.ADMINFORTH_SECRET ??= 'x'.repeat(64);

afterAll(() => {
  rmSync(fixtureDir, { recursive: true, force: true });
});

// constructor validation and database discovery together, as on real startup, with no login yet
async function startApp(hashColumns: Record<string, unknown>[]) {
  // AdminForth allows one instance per process; each test needs a fresh one
  delete (globalThis as any).adminforth;
  const app = new AdminForth({
    baseUrl: '',
    customization: { styles: { colors: { primary: '#1a56db' } } },
    auth: {
      usersResourceId: 'users',
      usernameField: 'email',
      passwordHashField: 'password_hash',
    },
    dataSources: [{ id: 'sqlite', url: `sqlite://${dbPath}` }],
    resources: [{
      resourceId: 'users',
      table: 'users',
      dataSource: 'sqlite',
      columns: [{ name: 'id', primaryKey: true }, { name: 'email' }, ...hashColumns],
    }],
    menu: [{ label: 'Users', resourceId: 'users' }],
  });
  await app.discoverDatabases();
  return app;
}

function call(app: any, endpointPath: string, body: Record<string, unknown>) {
  const endpoints: any[] = [];
  app.restApi.registerEndpoints({ endpoint: (config: any) => endpoints.push(config) });
  const { handler } = endpoints.find((endpoint) => endpoint.path === endpointPath);
  return handler({
    body,
    adminUser: { pk: '1', username: 'a@example.test', dbUser: {} },
    headers: {},
    query: {},
    cookies: {},
    requestUrl: endpointPath,
    abortSignal: new AbortController().signal,
  });
}

describe.each([
  ['not declared', []],
  ['declared without backendOnly', [{ name: 'password_hash' }]],
  ['declared with backendOnly false', [{ name: 'password_hash', backendOnly: false }]],
  ['declared with backendOnly function returning false', [{ name: 'password_hash', backendOnly: () => false }]],
])('password hash column %s', (_, hashColumns) => {
  it('lets the server create a user before anyone logged in', async () => {
    const app = await startApp(hashColumns);
    const { ok, error } = await app.resource('users').create({ email: `${Math.random()}@example.test`, password_hash: 'hash-new' });

    expect(error).toBeUndefined();
    expect(ok).toBe(true);
  });

  it('is backendOnly: hidden in list rows, not filterable and not writable', async () => {
    const app = await startApp(hashColumns);

    const list = await call(app, '/get_resource_data', {
      resourceId: 'users', source: 'list', limit: 10, offset: 0, sort: [], filters: [],
    });
    expect(list.data[0]).not.toHaveProperty('password_hash');

    expect(await call(app, '/get_resource_data', {
      resourceId: 'users', source: 'list', limit: 10, offset: 0, sort: [],
      filters: [{ field: 'password_hash', operator: 'ilike', value: 'hash-a%' }],
    })).toEqual({ error: 'Filter: column "password_hash" cannot be used (backendOnly is true).' });

    expect(await call(app, '/update_record', {
      resourceId: 'users', recordId: 1, record: { password_hash: 'stolen' },
    })).toEqual(expect.objectContaining({ error: expect.stringContaining('backendOnly is true') }));
  });
});

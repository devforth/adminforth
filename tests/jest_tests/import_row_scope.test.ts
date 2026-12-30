import { mkdtempSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import AdminForth, { Filters } from '../../adminforth/index.js';
import ImportExport from '../../plugins/adminforth-import-export/index.js';

// jest's resolver does not know the `node:sqlite` builtin, so it is required directly
const { DatabaseSync } = createRequire(import.meta.url)('node:sqlite');

const fixtureDir = mkdtempSync(path.join(os.tmpdir(), 'af-import-scope-'));
const dbPath = path.join(fixtureDir, 'db.sqlite');
const db = new DatabaseSync(dbPath);
db.exec(`
  CREATE TABLE users (id INTEGER PRIMARY KEY, email TEXT NOT NULL, password_hash TEXT NOT NULL);
  CREATE TABLE employees (id INTEGER PRIMARY KEY, salary INTEGER, owner TEXT);
  INSERT INTO employees VALUES (1, 10, 'me'), (2, 777, 'other');
`);
db.close();

process.env.ADMINFORTH_SECRET ??= 'x'.repeat(64);

let editAllowed: boolean;
const plugin = new ImportExport({});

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
      resourceId: 'employees',
      table: 'employees',
      dataSource: 'sqlite',
      plugins: [plugin],
      // the rows are scoped only in the list hook, a read through the show hooks would not see it
      hooks: {
        list: {
          beforeDatasourceRequest: async ({ query }: any) => {
            query.filters.push(Filters.EQ('owner', 'me'));
            return { ok: true };
          },
        },
      },
      options: { allowedActions: { edit: async () => editAllowed } },
      columns: [{ name: 'id', primaryKey: true }, { name: 'salary' }, { name: 'owner' }],
    },
  ],
  menu: [{ label: 'Employees', resourceId: 'employees' }],
} as any);
await app.discoverDatabases();

const adminUser = { pk: '1', username: 'me', dbUser: { id: 1, email: 'me' } } as any;
const importSalary = (id: string, salary: string, options: any = { adminUser }) =>
  plugin.importCsv({ id: [id], salary: [salary] }, options);

beforeEach(() => {
  editAllowed = true;
});

afterAll(() => {
  rmSync(fixtureDir, { recursive: true, force: true });
});

describe('importCsv of a record outside the row scope of the user', () => {
  it.each([true, false])('answers the same to a right and a wrong guess of its value, edit allowed: %s', async (allowed) => {
    editAllowed = allowed;
    const notFound = { ok: true, importedCount: 0, updatedCount: 0, errors: ['Record with id 2 not found'] };

    expect(await importSalary('2', '776')).toEqual(notFound);
    expect(await importSalary('2', '777')).toEqual(notFound);
  });
});

it('still imports the records of the user, changed and unchanged', async () => {
  const updated = { ok: true, importedCount: 0, updatedCount: 1, errors: [] };

  expect(await importSalary('1', '10')).toEqual(updated);
  expect(await importSalary('1', '11')).toEqual(updated);
  expect((await app.resource('employees').get([Filters.EQ('id', 1)])).salary).toEqual(11);
});

it('does not scope an import started from code without a user', async () => {
  expect(await importSalary('2', '778', {})).toEqual({ ok: true, importedCount: 0, updatedCount: 1, errors: [] });
});

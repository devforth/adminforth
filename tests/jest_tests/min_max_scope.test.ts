import { mkdtempSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const currentDir = path.dirname(fileURLToPath(import.meta.url));
const applicationDir = path.resolve(currentDir, '../application');

// runs on the BUILT package (adminforth/dist): rebuild it (`npx tsc` in adminforth/) after editing sources
const require = createRequire(import.meta.url);
const { DatabaseSync } = require('node:sqlite');
const adminforthEntry = require.resolve('adminforth', { paths: [applicationDir] });
const { default: AdminForth } = await import(pathToFileURL(adminforthEntry).href);

const fixtureDir = mkdtempSync(path.join(os.tmpdir(), 'af-min-max-scope-'));
const dbPath = path.join(fixtureDir, 'db.sqlite');
const db = new DatabaseSync(dbPath);
db.exec(`
  CREATE TABLE users (id INTEGER PRIMARY KEY, email TEXT NOT NULL, password_hash TEXT NOT NULL);
  CREATE TABLE items (id INTEGER PRIMARY KEY, owner TEXT NOT NULL, price INTEGER, secret INTEGER, pii INTEGER, hidden INTEGER, filter_only INTEGER, created INTEGER);
  INSERT INTO items VALUES (1, 'a', 10, 1, 1, 1, 1, 1704067200);
  INSERT INTO items VALUES (2, 'a', 20, 2, 2, 2, 2, 1706745600);
  INSERT INTO items VALUES (3, 'a', NULL, 3, 3, 3, 3, NULL);
  INSERT INTO items VALUES (4, 'b', 5, 4, 4, 4, 4, 1672531200);
  INSERT INTO items VALUES (5, 'b', 100, 5, 5, 5, 5, 1735689600);
`);
db.close();

let plainHookCalls = 0;

process.env.ADMINFORTH_SECRET ??= 'x'.repeat(64);

delete (globalThis as any).adminforth;
const app = new AdminForth({
  baseUrl: '',
  auth: { usersResourceId: 'users', usernameField: 'email', passwordHashField: 'password_hash' },
  dataSources: [{ id: 'sqlite', url: `sqlite://${dbPath}` }, { id: 'contract', url: `sqlite://${dbPath}` }],
  resources: [
    {
      resourceId: 'users',
      table: 'users',
      dataSource: 'sqlite',
      columns: [{ name: 'id', primaryKey: true }, { name: 'email' }, { name: 'password_hash', backendOnly: true }],
    },
    {
      resourceId: 'items',
      table: 'items',
      dataSource: 'sqlite',
      columns: [
        { name: 'id', primaryKey: true },
        { name: 'owner' },
        { name: 'price', allowMinMaxQuery: true },
        { name: 'secret', allowMinMaxQuery: true, backendOnly: true },
        { name: 'pii', allowMinMaxQuery: true, backendOnly: ({ adminUser }) => adminUser.dbUser.role !== 'superadmin' },
        { name: 'hidden', allowMinMaxQuery: true, showIn: { list: false, filter: false } },
        { name: 'filter_only', allowMinMaxQuery: true, showIn: { list: false } },
        { name: 'created', type: 'datetime', allowMinMaxQuery: true },
      ],
      options: {
        allowedActions: { list: ({ adminUser }) => adminUser.dbUser.role !== 'blocked' || 'Blocked users cannot list' },
      },
      hooks: {
        list: {
          beforeDatasourceRequest: [
            async ({ query, adminUser }) => {
              if (adminUser.dbUser.role !== 'superadmin') {
                query.filtersTools.replaceOrAddTopFilter({ field: 'owner', operator: 'eq', value: 'a' });
              }
              return { ok: true };
            },
            async ({ extra, query, filtersTools }) => {
              if (extra.headers['x-suspended']) return { ok: false, error: 'Suspended' };
              if (extra.cookies !== COOKIES || filtersTools !== query.filtersTools) return { ok: false, error: 'Wrong hook arguments' };
              return { ok: true };
            },
          ],
          afterDatasourceResponse: async ({ extra, response, query }) => {
            if (extra.headers['x-clear-filters']) query.filters = [];
            return extra.headers['x-refuse-after'] ? { ok: false, error: `Refused after ${response.length} rows` } : { ok: true };
          },
        },
      },
    },
    {
      // scopes only list requests, through extra.body as a list hook may
      resourceId: 'gated',
      table: 'items',
      dataSource: 'sqlite',
      columns: [{ name: 'id', primaryKey: true }, { name: 'owner' }, { name: 'price', allowMinMaxQuery: true }],
      hooks: {
        list: {
          beforeDatasourceRequest: async ({ query, extra }) => {
            if (query.source === 'list') {
              extra.body.filters.push({ field: 'owner', operator: 'eq', value: 'a' });
            }
            return { ok: true };
          },
        },
      },
    },
    {
      // grants list only to requests that filter on the caller's own rows
      resourceId: 'own_filter_only',
      table: 'items',
      dataSource: 'sqlite',
      columns: [{ name: 'id', primaryKey: true }, { name: 'owner' }, { name: 'price', allowMinMaxQuery: true }],
      options: {
        allowedActions: { list: ({ meta }) => (meta.requestBody.filters ?? []).some((f) => f.field === 'owner' && f.value === 'a') },
      },
    },
    ...['sqlite', 'contract'].map((dataSource) => ({
      resourceId: `no_owners_${dataSource}`,
      table: 'items',
      dataSource,
      columns: [{ name: 'id', primaryKey: true }, { name: 'owner' }, { name: 'price', allowMinMaxQuery: true }],
      hooks: {
        list: {
          beforeDatasourceRequest: async ({ query }) => {
            query.filters = { operator: 'or', subFilters: [] };
            return { ok: true };
          },
        },
      },
    })),
    {
      resourceId: 'plain',
      table: 'items',
      dataSource: 'sqlite',
      columns: [{ name: 'id', primaryKey: true }, { name: 'owner' }, { name: 'price' }],
      hooks: {
        list: {
          beforeDatasourceRequest: async () => { plainHookCalls++; return { ok: true }; },
          afterDatasourceResponse: async () => { plainHookCalls++; return { ok: true }; },
        },
      },
    },
  ],
  menu: [{ label: 'Items', resourceId: 'items' }],
});
await app.discoverDatabases();

const endpoints: any[] = [];
app.restApi.registerEndpoints({ endpoint: (config: any) => endpoints.push(config) });

afterAll(() => {
  rmSync(fixtureDir, { recursive: true, force: true });
});

const COOKIES = [{ key: 'probe', value: 'c' }];

function minMax(role: string, body: Record<string, unknown> = {}, headers: Record<string, string> = {}) {
  const { handler } = endpoints.find((endpoint) => endpoint.path === '/get_min_max_for_columns');
  return handler({
    body: { resourceId: 'items', ...body },
    adminUser: { pk: '1', username: 'a@example.test', dbUser: { role } },
    headers,
    query: {},
    cookies: COOKIES,
    requestUrl: '/get_min_max_for_columns',
  });
}

describe('get_min_max_for_columns', () => {
  it('refuses users without list access', async () => {
    expect(await minMax('blocked')).toEqual({ error: 'Blocked users cannot list' });
  });

  it('checks list access against the server-built list query, not the client body', async () => {
    const result = await minMax('admin', { resourceId: 'own_filter_only', filters: [{ field: 'owner', operator: 'eq', value: 'a' }] });
    expect(result).toEqual({ error: 'Action is not allowed' });
  });

  it('returns min/max over all rows when list hooks add no scope', async () => {
    expect(await minMax('superadmin')).toEqual({
      price: { min: 5, max: 100 },
      pii: { min: 1, max: 5 },
      filter_only: { min: 1, max: 5 },
      created: { min: '2023-01-01T00:00:00.000Z', max: '2025-01-01T00:00:00.000Z' },
    });
  });

  it('returns min/max only over rows the list hooks allow, skipping nulls', async () => {
    expect(await minMax('admin')).toEqual({
      price: { min: 10, max: 20 },
      filter_only: { min: 1, max: 3 },
      created: { min: '2024-01-01T00:00:00.000Z', max: '2024-02-01T00:00:00.000Z' },
    });
  });

  it('ignores filters sent by the client', async () => {
    const result = await minMax('admin', { filters: [{ field: 'price', operator: 'gt', value: 15 }] });
    expect(result.price).toEqual({ min: 10, max: 20 });
  });

  it('gives hooks source list and the list query as extra.body, whatever the client sends', async () => {
    expect(await minMax('admin', { resourceId: 'gated', source: 'show', filters: [] })).toEqual({ price: { min: 10, max: 20 } });
    expect(await minMax('admin', { resourceId: 'gated' })).toEqual({ price: { min: 10, max: 20 } });
  });

  it('returns the error of a later beforeDatasourceRequest hook', async () => {
    expect(await minMax('admin', {}, { 'x-suspended': '1' })).toEqual({ error: 'Suspended' });
  });

  it('returns the error of an afterDatasourceResponse hook, which gets no rows', async () => {
    expect(await minMax('superadmin', {}, { 'x-refuse-after': '1' })).toEqual({ error: 'Refused after 0 rows' });
  });

  it('keeps the scope even if an afterDatasourceResponse hook clears query.filters', async () => {
    expect((await minMax('admin', {}, { 'x-clear-filters': '1' })).price).toEqual({ min: 10, max: 20 });
  });

  it('reads an empty or scope as no rows on a contract connector and as no scope on others', async () => {
    expect(await minMax('admin', { resourceId: 'no_owners_sqlite' })).toEqual({ price: { min: 5, max: 100 } });

    const connector = app.connectors.contract;
    const calls: any[] = [];
    Object.assign(connector, {
      filterCapabilities: { contract: 1 },
      getData: async (params: any) => { calls.push(params.filters); return { data: [], total: 0 }; },
      getMinMaxForColumns: async () => { throw new Error('unscoped min/max'); },
    });
    expect(await minMax('admin', { resourceId: 'no_owners_contract' })).toEqual({ price: { min: null, max: null } });
    expect(calls.map((filters) => filters.subFilters[0])).toEqual([{ operator: 'or', subFilters: [] }, { operator: 'or', subFilters: [] }]);
  });

  it('returns {} without running hooks for a resource with no range columns', async () => {
    expect(await minMax('admin', { resourceId: 'plain' })).toEqual({});
    expect(plainHookCalls).toBe(0);
  });
});

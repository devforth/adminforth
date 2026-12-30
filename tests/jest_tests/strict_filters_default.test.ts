import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const currentDir = path.dirname(fileURLToPath(import.meta.url));
const applicationDir = path.resolve(currentDir, '../application');

// runs on the BUILT package (adminforth/dist): rebuild it (`npx tsc` in adminforth/) after editing sources
const require = createRequire(import.meta.url);
const adminforthEntry = require.resolve('adminforth', { paths: [applicationDir] });
const { default: AdminForth } = await import(pathToFileURL(adminforthEntry).href);

process.env.ADMINFORTH_SECRET ??= 'a'.repeat(64);

class OldConnector {
  strictFilters?: boolean;

  async setupClient() {}

  async discoverFields() {
    return { id: { name: 'id', type: 'string', primaryKey: true } };
  }
}

class StrictConnector extends OldConnector {
  supportsStrictFilters = true;
}

async function strictFiltersOf(connector: typeof OldConnector, options: { strictFilters?: boolean }) {
  // AdminForth allows one instance per process; each test needs a fresh one
  delete (globalThis as any).adminforth;
  const admin = new AdminForth({
    baseUrl: '',
    databaseConnectors: { custom: connector },
    dataSources: [{ id: 'maindb', url: 'custom://db', ...options }],
    resources: [{ resourceId: 'items', table: 'items', dataSource: 'maindb', columns: [{ name: 'id' }] }],
    menu: [{ label: 'Items', resourceId: 'items' }],
  });
  await admin.discoverDatabases();
  return admin.connectors.maindb.strictFilters;
}

describe('strictFilters of a data source', () => {
  it('is on by default', async () => {
    expect(await strictFiltersOf(StrictConnector, {})).toBe(true);
  });

  it('can be turned off', async () => {
    expect(await strictFiltersOf(StrictConnector, { strictFilters: false })).toBe(false);
  });

  it('stops the start by default when the connector does not support it, and names both ways out', async () => {
    await expect(strictFiltersOf(OldConnector, {})).rejects.toThrow(/'maindb'.*Update the connector or set strictFilters: false/);
  });

  it('lets a connector without support start when it is turned off', async () => {
    expect(await strictFiltersOf(OldConnector, { strictFilters: false })).toBe(false);
  });
});

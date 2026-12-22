import SQLiteConnector from '../../connectors/adminforth-connector-sqlite/index.js';
import { AdminForthDataTypes, AdminForthFilterOperators, AdminForthSortDirections } from '../../adminforth/types/Common.js';

const TARGET_ID = '2104548604266761968';
// a JS number rounds TARGET_ID to this id, which belongs to another row
const DECOY_ID = '2104548604266762000';

const columns = [
  { name: 'id', type: AdminForthDataTypes.INTEGER, _underlineType: 'int', primaryKey: true },
  { name: 'name', type: AdminForthDataTypes.STRING },
];
const resource = { resourceId: 'big_ids', table: 'big_ids', columns, dataSourceColumns: columns } as any;
const byName = [{ field: 'name', direction: AdminForthSortDirections.asc }];
const noFilters = { operator: AdminForthFilterOperators.AND, subFilters: [] };

let connector: any;

beforeEach(async () => {
  connector = new SQLiteConnector();
  await connector.setupClient('sqlite://:memory:');
  connector.client.exec(`
    CREATE TABLE big_ids (id INTEGER PRIMARY KEY, name TEXT);
    INSERT INTO big_ids VALUES (${TARGET_ID}, 'Target'), (${DECOY_ID}, 'Decoy'), (42, 'Small id');
  `);
});

const readAll = () => connector.getDataWithOriginalTypes({ resource, limit: 10, offset: 0, sort: byName, filters: noFilters });

it('reads INTEGER ids past 2^53 as exact strings and the others as numbers', async () => {
  expect(await readAll()).toEqual([
    { id: DECOY_ID, name: 'Decoy' },
    { id: 42, name: 'Small id' },
    { id: TARGET_ID, name: 'Target' },
  ]);
});

it('finds, updates and deletes the row of an exact string id, not the row of its rounded number', async () => {
  const found = await connector.getDataWithOriginalTypes({
    resource, limit: 10, offset: 0, sort: byName,
    filters: { operator: AdminForthFilterOperators.AND, subFilters: [{ field: 'id', operator: AdminForthFilterOperators.EQ, value: TARGET_ID }] },
  });
  expect(found).toEqual([{ id: TARGET_ID, name: 'Target' }]);

  await connector.updateRecordOriginalValues({ resource, recordId: TARGET_ID, newValues: { name: 'Patched' } });
  expect(await connector.deleteRecord({ resource, recordId: TARGET_ID })).toBe(true);

  expect(await readAll()).toEqual([
    { id: DECOY_ID, name: 'Decoy' },
    { id: 42, name: 'Small id' },
  ]);
});

import { Filters, type AdminForthConfig, type AdminForthResource, type AdminForthResourceColumn, type IAdminForthAndOrFilter, type IAdminForthSingleFilter } from '../types/Back.js';
import { AdminForthDataTypes, AdminForthFilterOperators, AdminForthSortDirections } from '../types/Common.js';
import type AdminForthBaseConnector from './baseConnector.js';

const enumOf = (...values: any[]) => values.map((value) => ({ value, label: String(value) }));

const COLUMNS: AdminForthResourceColumn[] = [
  { name: 'id', type: AdminForthDataTypes.INTEGER, primaryKey: true },
  { name: 'name', type: AdminForthDataTypes.STRING },
  { name: 'note', type: AdminForthDataTypes.TEXT },
  { name: 'qty', type: AdminForthDataTypes.INTEGER },
  { name: 'price', type: AdminForthDataTypes.FLOAT },
  { name: 'active', type: AdminForthDataTypes.BOOLEAN },
  { name: 'created_at', type: AdminForthDataTypes.DATETIME },
  { name: 'tags', type: AdminForthDataTypes.JSON, isArray: { enabled: true, itemType: AdminForthDataTypes.STRING }, enum: enumOf('1', '10', 'red') },
  { name: 'nums', type: AdminForthDataTypes.JSON, isArray: { enabled: true, itemType: AdminForthDataTypes.INTEGER }, enum: enumOf(1, 2, 10) },
];

const ROWS = [
  { id: 1, name: 'Alpha', note: 'first', qty: 5, price: 5, active: true, created_at: '2024-01-01T10:00:00.000Z', tags: ['1', 'red'], nums: [1, 2] },
  { id: 2, name: 'beta_max', note: '', qty: 10, price: 2.5, active: false, created_at: '2024-02-15T00:00:00.000Z', tags: ['10'], nums: [10] },
  { id: 3, name: '50% off', note: null, qty: null, price: null, active: null, created_at: null, tags: null, nums: null },
  { id: 4, name: '500 off', note: 'last', qty: 0, price: 0.5, active: true, created_at: '2023-12-31T23:59:59.000Z', tags: [], nums: [] },
  { id: 5, name: null, note: 'x_y', qty: 15, price: null, active: false, created_at: '2024-03-01T12:30:00.000Z', tags: ['red'], nums: [2] },
  { id: 6, name: 'betaXmax', note: null, qty: 20, price: 20, active: null, created_at: null, tags: ['10', '1'], nums: [10, 1] },
];

/** The ids which every database finds, `error` when the filter is refused. */
const CASES: Record<string, [IAdminForthSingleFilter | IAdminForthAndOrFilter, number[] | 'error']> = {
  'eq': [Filters.EQ('name', 'Alpha'), [1]],
  'eq null': [Filters.EQ('name', null), [5]],
  'eq empty string': [Filters.EQ('name', ''), [5]],
  'eq null number': [Filters.EQ('qty', null), [3]],
  'eq empty text': [Filters.EQ('note', ''), [2]],
  'eq boolean': [Filters.EQ('active', true), [1, 4]],
  'eq datetime': [Filters.EQ('created_at', '2024-01-01T10:00:00.000Z'), [1]],
  'ne': [Filters.NEQ('qty', 5), [2, 3, 4, 5, 6]],
  'ne null': [Filters.NEQ('name', null), [1, 2, 3, 4, 6]],
  'ne in and': [Filters.AND(Filters.NEQ('active', true), Filters.LT('qty', 12)), [2]],
  'gt': [Filters.GT('qty', 5), [2, 5, 6]],
  'gte': [Filters.GTE('qty', 5), [1, 2, 5, 6]],
  'lt': [Filters.LT('price', 5), [2, 4]],
  'lte': [Filters.LTE('price', 5), [1, 2, 4]],
  'gt null': [Filters.GT('qty', null), []],
  'in': [Filters.IN('qty', [5, 10]), [1, 2]],
  'in null': [Filters.IN('name', ['Alpha', null]), [1, 5]],
  'in only null': [Filters.IN('qty', [null]), [3]],
  'in empty list': [Filters.IN('qty', []), []],
  'in empty list in or': [Filters.OR(Filters.IN('qty', []), Filters.EQ('qty', 5)), [1]],
  'nin': [Filters.NOT_IN('name', ['Alpha']), [2, 3, 4, 5, 6]],
  'nin number': [Filters.NOT_IN('qty', [5, 10]), [3, 4, 5, 6]],
  'nin and not empty': [Filters.AND(Filters.NOT_IN('name', ['Alpha']), Filters.IS_NOT_EMPTY('name')), [2, 3, 4, 6]],
  'nin null': [Filters.NOT_IN('name', ['Alpha', null]), 'error'],
  'nin empty string': [Filters.NOT_IN('name', ['Alpha', '']), 'error'],
  'nin empty list': [Filters.NOT_IN('qty', []), [1, 2, 3, 4, 5, 6]],
  'like': [Filters.LIKE('name', 'eta'), [2, 6]],
  'like letter case': [Filters.LIKE('name', 'BETA'), []],
  'like percent': [Filters.LIKE('name', '50%'), [3]],
  'like underscore': [Filters.LIKE('name', 'a_m'), [2]],
  'like empty string': [Filters.LIKE('name', ''), []],
  'ilike': [Filters.ILIKE('name', 'BETA'), [2, 6]],
  'ilike underscore': [Filters.ILIKE('note', 'X_Y'), [5]],
  'isEmpty': [Filters.IS_EMPTY('note'), [3, 6]],
  'isNotEmpty': [Filters.IS_NOT_EMPTY('note'), [1, 2, 4, 5]],
  'list in': [Filters.IN('tags', ['1']), [1, 6]],
  'list in several': [Filters.IN('tags', ['1', 'red']), [1, 5, 6]],
  'list in part of an item': [Filters.IN('tags', ['re']), []],
  'list in null': [Filters.IN('tags', ['1', null]), [1, 3, 6]],
  'list in number': [Filters.IN('nums', [1]), [1, 6]],
  'list in number as text': [Filters.IN('nums', ['1']), []],
  'list like': [Filters.LIKE('tags', 're'), [1, 5]],
  'list ilike': [Filters.ILIKE('tags', 'RE'), [1, 5]],
  'list like in the text null': [Filters.LIKE('tags', 'ul'), []],
  'list like empty string': [Filters.LIKE('tags', ''), []],
  'list isEmpty': [Filters.IS_EMPTY('tags'), [3]],
  'list isNotEmpty': [Filters.IS_NOT_EMPTY('tags'), [1, 2, 4, 5, 6]],
  'list eq null': [Filters.EQ('tags', null), [3]],
  'list nin': [Filters.NOT_IN('tags', ['1']), [2, 3, 4, 5]],
  'list nin number': [Filters.NOT_IN('nums', [2, 10]), [3, 4]],
  'list nin null': [Filters.NOT_IN('tags', [null]), 'error'],
  'rightField eq': [{ field: 'qty', operator: AdminForthFilterOperators.EQ, rightField: 'price' }, [1, 6]],
  'rightField ne': [{ field: 'qty', operator: AdminForthFilterOperators.NE, rightField: 'price' }, [2, 4, 5]],
  'rightField gt': [Filters.GT_FIELD('qty', 'price'), [2]],
  'rightField like': [{ field: 'name', operator: AdminForthFilterOperators.LIKE, rightField: 'note' }, 'error'],
  'empty and': [Filters.AND(), [1, 2, 3, 4, 5, 6]],
  'empty or': [Filters.OR(), []],
  'empty and in a group': [Filters.OR(Filters.EQ('qty', 5), Filters.AND()), 'error'],
  'empty or in a group': [Filters.OR(Filters.EQ('qty', 5), Filters.OR()), [1]],
  'or in and': [Filters.AND(Filters.OR(Filters.EQ('qty', 10), Filters.EQ('qty', 0)), Filters.EQ('active', true)), [4]],
};

/**
 * Test of a connector with `strictFilters`. Create an empty table `filter_contract` with the columns `id`, `name`, `note`, `qty`, `price`,
 * `active`, `created_at`, `tags` and `nums` first.
 * @returns one line for each case with a wrong result.
 */
export async function runFilterContract(connector: AdminForthBaseConnector): Promise<string[]> {
  connector.strictFilters = true;
  const resource = {
    resourceId: 'filter_contract', table: 'filter_contract', dataSource: 'filter_contract', label: 'Filter contract',
    options: {}, columns: COLUMNS, dataSourceColumns: COLUMNS,
  } as AdminForthResource;
  const discovered = await connector.discoverFields(resource, { resources: [resource] } as AdminForthConfig);
  resource.columns = resource.dataSourceColumns = COLUMNS.map((column) => ({ ...discovered[column.name], ...column }));
  for (const record of ROWS) {
    await connector.createRecord({ resource, record, adminUser: null });
  }

  const failures: string[] = [];
  for (const [name, [filter, ids]] of Object.entries(CASES)) {
    const expected = JSON.stringify(ids);
    let actual: string;
    try {
      const { data, total } = await connector.getData({
        resource, limit: 100, offset: 0, getTotals: true,
        filters: connector.validateAndNormalizeInputFilters(filter),
        sort: [{ field: 'id', direction: AdminForthSortDirections.asc }],
      });
      actual = JSON.stringify(data.map(({ id }) => id)) + (total === data.length ? '' : ` with total ${total}`);
    } catch (error) {
      actual = expected === '"error"' ? expected : String(error);
    }
    if (actual !== expected) {
      failures.push(`${name}: expected ${expected}, got ${actual}`);
    }
  }
  return failures;
}

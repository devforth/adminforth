import { Filters, type AdminForthConfig, type AdminForthResource, type AdminForthResourceColumn, type IAdminForthAndOrFilter, type IAdminForthSingleFilter } from '../types/Back.js';
import { AdminForthDataTypes, AdminForthFilterOperators, AdminForthSortDirections } from '../types/Common.js';
import type AdminForthBaseConnector from './baseConnector.js';
import { matchesFilter } from './filters.js';

export interface FilterContractCase {
  name: string;
  filter: IAdminForthSingleFilter | IAdminForthAndOrFilter;
  /** Hand-written ids of matching rows. They also pin {@link matchesFilter}, which gives the expected ids of other cases. */
  expectedIds?: number[];
}

export type FilterContractResult =
  | { name: string, ok: boolean, expected: any[], actual: any[], count: number }
  /** the case was rejected by validation, for example it uses a capability the connector does not declare */
  | { name: string, skipped: string }
  /** the case threw, for example a database error */
  | { name: string, ok: false, error: string };

const FILTER_CONTRACT_COLUMNS: AdminForthResourceColumn[] = [
  { name: 'id', type: AdminForthDataTypes.INTEGER, primaryKey: true },
  { name: 'name', type: AdminForthDataTypes.STRING },
  { name: 'note', type: AdminForthDataTypes.TEXT },
  { name: 'qty', type: AdminForthDataTypes.INTEGER },
  { name: 'price', type: AdminForthDataTypes.FLOAT },
  { name: 'active', type: AdminForthDataTypes.BOOLEAN },
  { name: 'created_at', type: AdminForthDataTypes.DATETIME },
  { name: 'tags', type: AdminForthDataTypes.JSON, isArray: { enabled: true, itemType: AdminForthDataTypes.STRING } },
  { name: 'nums', type: AdminForthDataTypes.JSON, isArray: { enabled: true, itemType: AdminForthDataTypes.INTEGER } },
];

/**
 * Resource of the `filter_contract` table for {@link runFilterContract}. Create the table in the tested database first:
 * the columns get what `connector.discoverFields` finds there (such as `_underlineType`), with the kit's `type` and `isArray`.
 */
export async function buildFilterContractResource(connector: AdminForthBaseConnector): Promise<AdminForthResource> {
  const resource: AdminForthResource = {
    resourceId: 'filter_contract',
    table: 'filter_contract',
    dataSource: 'filter_contract',
    label: 'Filter contract',
    recordLabel: (record) => String(record.id),
    options: {} as AdminForthResource['options'],
    columns: FILTER_CONTRACT_COLUMNS,
    dataSourceColumns: FILTER_CONTRACT_COLUMNS,
  };
  const discovered = await connector.discoverFields(resource, { resources: [resource] } as AdminForthConfig);
  const columns = FILTER_CONTRACT_COLUMNS.map((column) => ({ ...discovered[column.name], ...column }));
  return { ...resource, columns, dataSourceColumns: columns };
}

// no two strings differ only by case or accents: eq, in and like follow the database collation
export const filterContractRows: Record<string, any>[] = [
  { id: 1, name: 'Alpha', note: 'first', qty: 5, price: 5, active: true, created_at: '2024-01-01T10:00:00.000Z', tags: ['red', 'blue'], nums: [1, 2] },
  { id: 2, name: 'beta_max', note: '', qty: 10, price: 2.5, active: false, created_at: '2024-02-15T00:00:00.000Z', tags: ['green'], nums: [3] },
  { id: 3, name: '50% off', note: null, qty: null, price: null, active: null, created_at: null, tags: null, nums: null },
  { id: 4, name: 'back\\slash', note: 'Gamma ray', qty: 0, price: 0.5, active: true, created_at: '2023-12-31T23:59:59.000Z', tags: [], nums: [] },
  { id: 5, name: 'Delta', note: 'x_y', qty: 15, price: null, active: false, created_at: '2024-03-01T12:30:00.000Z', tags: ['blue'], nums: [2] },
  { id: 6, name: null, note: 'last', qty: 5, price: 7.25, active: true, created_at: '2024-01-01T10:00:00.000Z', tags: ['red'], nums: [1] },
  { id: 7, name: 'betamax', note: null, qty: 20, price: 20, active: null, created_at: null, tags: ['green', 'blue'], nums: [3, 2] },
  { id: 8, name: '500 apples', note: 'a\\b', qty: 7, price: 3, active: false, created_at: '2024-06-30T00:00:00.000Z', tags: ['yellow'], nums: [4] },
  { id: 9, name: 'Ärger', note: 'Über', qty: 12, price: 1, active: false, created_at: '2024-04-01T00:00:00.000Z', tags: ['yellow'], nums: [4] },
];

const ALL_IDS = filterContractRows.map((row) => row.id);

export const filterContractCases: FilterContractCase[] = [
  { name: 'eq string', filter: Filters.EQ('name', 'Alpha'), expectedIds: [1] },
  { name: 'eq null is NULL', filter: Filters.EQ('name', null), expectedIds: [6] },
  { name: 'ne includes NULL rows', filter: Filters.NEQ('name', 'Alpha'), expectedIds: [2, 3, 4, 5, 6, 7, 8, 9] },
  { name: 'ne null is NOT NULL', filter: Filters.NEQ('name', null), expectedIds: [1, 2, 3, 4, 5, 7, 8, 9] },
  // createRecord stores a STRING '' as NULL, so no row holds ''
  { name: 'eq empty string is not NULL', filter: Filters.EQ('name', ''), expectedIds: [] },
  { name: 'ne empty string includes NULL rows', filter: Filters.NEQ('name', ''), expectedIds: ALL_IDS },
  { name: 'eq empty text', filter: Filters.EQ('note', ''), expectedIds: [2] },
  { name: 'eq integer', filter: Filters.EQ('qty', 5), expectedIds: [1, 6] },
  { name: 'gt integer', filter: Filters.GT('qty', 5) },
  { name: 'gte integer', filter: Filters.GTE('qty', 5) },
  { name: 'lt integer', filter: Filters.LT('qty', 5) },
  { name: 'lte integer', filter: Filters.LTE('qty', 5) },
  { name: 'gt null matches nothing', filter: Filters.GT('qty', null), expectedIds: [] },
  { name: 'gte null matches nothing', filter: Filters.GTE('qty', null), expectedIds: [] },
  { name: 'lt null matches nothing', filter: Filters.LT('qty', null), expectedIds: [] },
  { name: 'lte null matches nothing', filter: Filters.LTE('qty', null), expectedIds: [] },
  { name: 'gt float', filter: Filters.GT('price', 2.5) },
  { name: 'lte float', filter: Filters.LTE('price', 3) },
  { name: 'eq boolean', filter: Filters.EQ('active', true), expectedIds: [1, 4, 6] },
  { name: 'ne boolean includes NULL rows', filter: Filters.NEQ('active', true), expectedIds: [2, 3, 5, 7, 8, 9] },
  { name: 'ne inside and', filter: Filters.AND(Filters.NEQ('active', true), Filters.LT('qty', 12)), expectedIds: [2, 8] },
  { name: 'gte datetime', filter: Filters.GTE('created_at', '2024-01-01T10:00:00.000Z'), expectedIds: [1, 2, 5, 6, 8, 9] },
  { name: 'lt datetime', filter: Filters.LT('created_at', '2024-01-01T10:00:00.000Z') },
  { name: 'eq datetime', filter: Filters.EQ('created_at', '2024-01-01T10:00:00.000Z') },
  { name: 'in integers', filter: Filters.IN('qty', [5, 10]), expectedIds: [1, 2, 6] },
  { name: 'in strings', filter: Filters.IN('name', ['Alpha', 'Delta']), expectedIds: [1, 5] },
  { name: 'eq number on a string column compares text', filter: Filters.EQ('name', 500), expectedIds: [] },
  { name: 'ne number on a string column compares text', filter: Filters.NEQ('name', 500), expectedIds: ALL_IDS },
  { name: 'in numbers on a string column compares text', filter: Filters.IN('name', [500]), expectedIds: [] },
  { name: 'in with null matches NULL rows', filter: Filters.IN('qty', [5, null]), expectedIds: [1, 3, 6] },
  { name: 'in with null inside and', filter: Filters.AND(Filters.IN('qty', [5, null]), Filters.EQ('active', false)), expectedIds: [] },
  { name: 'in empty list matches nothing', filter: Filters.IN('qty', []), expectedIds: [] },
  { name: 'in empty list on string', filter: Filters.IN('name', []), expectedIds: [] },
  { name: 'nin includes NULL rows', filter: Filters.NOT_IN('qty', [5, 10]), expectedIds: [3, 4, 5, 7, 8, 9] },
  { name: 'nin with null excludes NULL rows', filter: Filters.NOT_IN('qty', [5, null]), expectedIds: [2, 4, 5, 7, 8, 9] },
  { name: 'nin on strings includes NULL rows', filter: Filters.NOT_IN('name', ['Alpha', 'Delta']), expectedIds: [2, 3, 4, 6, 7, 8, 9] },
  { name: 'nin empty list matches every row', filter: Filters.NOT_IN('qty', []), expectedIds: ALL_IDS },
  { name: 'nin inside and', filter: Filters.AND(Filters.NOT_IN('qty', [5]), Filters.EQ('active', true)), expectedIds: [4] },
  { name: 'like substring', filter: Filters.LIKE('name', 'eta'), expectedIds: [2, 7] },
  { name: 'like percent is literal', filter: Filters.LIKE('name', '50%'), expectedIds: [3] },
  { name: 'like underscore is literal', filter: Filters.LIKE('name', '_'), expectedIds: [2] },
  { name: 'like backslash is literal', filter: Filters.LIKE('name', '\\'), expectedIds: [4] },
  { name: 'like empty string matches non-NULL rows', filter: Filters.LIKE('note', ''), expectedIds: [1, 2, 4, 5, 6, 8, 9] },
  { name: 'ilike', filter: Filters.ILIKE('name', 'ALPHA'), expectedIds: [1] },
  { name: 'ilike mixed case', filter: Filters.ILIKE('name', 'BeTa'), expectedIds: [2, 7] },
  { name: 'ilike underscore is literal', filter: Filters.ILIKE('note', 'X_Y'), expectedIds: [5] },
  { name: 'ilike percent is literal', filter: Filters.ILIKE('name', '%'), expectedIds: [3] },
  { name: 'ilike backslash is literal', filter: Filters.ILIKE('name', 'K\\S'), expectedIds: [4] },
  { name: 'ilike folds non-ASCII case', filter: Filters.ILIKE('name', 'äRG'), expectedIds: [9] },
  { name: 'isEmpty is NULL only', filter: Filters.IS_EMPTY('note'), expectedIds: [3, 7] },
  { name: 'isNotEmpty includes empty string', filter: Filters.IS_NOT_EMPTY('note'), expectedIds: [1, 2, 4, 5, 6, 8, 9] },
  { name: 'isEmpty array is NULL only', filter: Filters.IS_EMPTY('tags'), expectedIds: [3] },
  { name: 'isNotEmpty array includes empty arrays', filter: Filters.IS_NOT_EMPTY('tags'), expectedIds: [1, 2, 4, 5, 6, 7, 8, 9] },
  { name: 'eq null on array column', filter: Filters.EQ('tags', null), expectedIds: [3] },
  { name: 'ne null on array column', filter: Filters.NEQ('tags', null), expectedIds: [1, 2, 4, 5, 6, 7, 8, 9] },
  { name: 'empty and matches every row', filter: Filters.AND(), expectedIds: ALL_IDS },
  { name: 'empty or matches nothing', filter: Filters.OR(), expectedIds: [] },
  { name: 'nested empty groups', filter: Filters.AND(Filters.OR(Filters.AND()), Filters.GTE('qty', 10)), expectedIds: [2, 5, 7, 9] },
  { name: 'nested empty or', filter: Filters.OR(Filters.OR(), Filters.EQ('qty', 0)), expectedIds: [4] },
  { name: 'or of and', filter: Filters.OR(Filters.AND(Filters.GT('qty', 5), Filters.EQ('active', false)), Filters.EQ('name', 'Alpha')), expectedIds: [1, 2, 5, 8, 9] },
  { name: 'and of or is parenthesized', filter: Filters.AND(Filters.OR(Filters.EQ('qty', 10), Filters.EQ('qty', 0)), Filters.EQ('active', true)), expectedIds: [4] },
  { name: 'eq rightField', filter: { field: 'qty', operator: AdminForthFilterOperators.EQ, rightField: 'price' }, expectedIds: [1, 7] },
  { name: 'ne rightField is distinct from', filter: { field: 'qty', operator: AdminForthFilterOperators.NE, rightField: 'price' }, expectedIds: [2, 4, 5, 6, 8, 9] },
  {
    name: 'ne rightField inside and',
    filter: Filters.AND({ field: 'qty', operator: AdminForthFilterOperators.NE, rightField: 'price' }, Filters.EQ('active', true)),
    expectedIds: [4, 6],
  },
  { name: 'gt rightField', filter: Filters.GT_FIELD('qty', 'price'), expectedIds: [2, 8, 9] },
  { name: 'lte rightField', filter: Filters.LTE_FIELD('qty', 'price') },
  { name: 'array in matches any item', filter: Filters.IN('tags', ['red']), expectedIds: [1, 6] },
  { name: 'array in several items', filter: Filters.IN('tags', ['green', 'red']), expectedIds: [1, 2, 6, 7] },
  { name: 'array item is not a substring', filter: Filters.IN('tags', ['re']), expectedIds: [] },
  { name: 'array in null matches NULL arrays', filter: Filters.IN('tags', [null]), expectedIds: [3] },
  { name: 'array nin includes NULL and empty arrays', filter: Filters.NOT_IN('tags', ['blue']), expectedIds: [2, 3, 4, 6, 8, 9] },
  { name: 'integer array in matches any item', filter: Filters.IN('nums', [1, 3]), expectedIds: [1, 2, 6, 7] },
  { name: 'integer array nin', filter: Filters.NOT_IN('nums', [2]), expectedIds: [2, 3, 4, 6, 8, 9] },
  {
    name: 'insecureRawSQL is parenthesized',
    filter: Filters.AND(Filters.EQ('active', true), { insecureRawSQL: 'qty = 5 OR qty = 20' }),
    expectedIds: [1, 6],
  },
];

/**
 * Runs every case through `connector.getData` (rows and total) on a resource whose table holds {@link filterContractRows}.
 * A case rejected by validation, for example one using a filter feature the connector does not declare in
 * `filterCapabilities`, is reported as `skipped` with the reason, and a case which throws as `ok: false` with the error.
 */
export async function runFilterContract({ connector, resource }: {
  connector: AdminForthBaseConnector,
  resource: AdminForthResource,
}): Promise<FilterContractResult[]> {
  const results: FilterContractResult[] = [];
  for (const { name, filter, expectedIds } of filterContractCases) {
    try {
      const filters = connector.validateAndNormalizeInputFilters(filter);
      const validation = connector.validateAndNormalizeFilters(filters, resource);
      if (!validation.ok) {
        results.push({ name, skipped: validation.error });
        continue;
      }
      const { data, total } = await connector.getData({
        resource,
        filters,
        limit: filterContractRows.length,
        offset: 0,
        sort: [{ field: 'id', direction: AdminForthSortDirections.asc }],
        getTotals: true,
      });
      const expected = expectedIds ?? filterContractRows.filter((row) => matchesFilter(row, filter, resource)).map((row) => row.id);
      const actual = data.map((record) => record.id);
      results.push({ name, ok: JSON.stringify(actual) === JSON.stringify(expected) && total === expected.length, expected, actual, count: total });
    } catch (error) {
      results.push({ name, ok: false, error: String(error) });
    }
  }
  return results;
}

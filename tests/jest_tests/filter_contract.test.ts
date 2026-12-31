import { createRequire } from 'node:module';
import { jest } from '@jest/globals';
import AdminForthBaseConnector from '../../adminforth/dataConnectors/baseConnector.js';
import { compileSqlFilter, walkFilter, type SqlDialect } from '../../adminforth/dataConnectors/filters.js';
import { runFilterContract } from '../../adminforth/dataConnectors/filterContract.js';
import { afLogger } from '../../adminforth/modules/logger.js';
import { Filters } from '../../adminforth/types/Back.js';
import { AdminForthDataTypes, AdminForthFilterOperators } from '../../adminforth/types/Common.js';

// jest's resolver does not know the `node:sqlite` builtin, so it is required directly
const { DatabaseSync } = createRequire(import.meta.url)('node:sqlite');

const sqliteDialect: SqlDialect = {
  placeholder: () => '?',
  quoteIdentifier: (name) => `"${name.replace(/"/g, '""')}"`,
  // LIKE of SQLite ignores letter case
  like: (field, pattern, text) => `instr(${field}, ${text()}) > 0`,
  ilike: (field, pattern) => `${field} LIKE ${pattern()} ESCAPE '\\'`,
  containsAny: (field, items, column, bind) =>
    `EXISTS (SELECT 1 FROM json_each(${field}) AS item WHERE item.value IN (SELECT value FROM json_each(${bind(JSON.stringify(items))})))`,
};

const typedDialect: SqlDialect = {
  placeholder: (index, column, role) => `{p${index}:${column.name}:${role}}`,
  quoteIdentifier: (name) => `[${name}]`,
  like: (field, pattern) => `${field} LIKE ${pattern()}`,
  ilike: (field, pattern) => `${field} ILIKE ${pattern()}`,
  containsAny: (field, items, column, bind) => `hasAny(${field}, ${bind(items)})`,
};

const tags = { name: 'tags', type: AdminForthDataTypes.JSON, isArray: { enabled: true, itemType: AdminForthDataTypes.STRING } };
const columns = [
  { name: 'id', type: AdminForthDataTypes.INTEGER, primaryKey: true },
  { name: 'name', type: AdminForthDataTypes.STRING },
  { name: 'code', type: AdminForthDataTypes.STRING, _notNull: true },
  { name: 'filled', type: AdminForthDataTypes.STRING, required: { create: true, edit: true } },
  { name: 'meta', type: AdminForthDataTypes.JSON },
  { name: 'price', type: AdminForthDataTypes.DECIMAL },
  { ...tags, enum: [{ value: 'a' }] },
  { ...tags, name: 'labels' },
];
const resourceOf = (resourceId: string) => ({ resourceId, dataSourceColumns: columns, columns: [...columns, { name: 'computed', virtual: true }] }) as any;
const resource = resourceOf('items');

class SqliteConnector extends AdminForthBaseConnector {
  strictFilters = true;
  db = new DatabaseSync(':memory:');

  async discoverFields() {
    return {};
  }

  setFieldValue(field: any, value: any) {
    if (value === null) {
      return null;
    }
    return field.type === AdminForthDataTypes.BOOLEAN ? Number(value) : field.type === AdminForthDataTypes.JSON ? JSON.stringify(value) : value;
  }

  getFieldValue(field: any, value: any) {
    return value;
  }

  async getDataWithOriginalTypes({ resource, filters }: any) {
    const { sql, params } = compileSqlFilter(filters, resource, sqliteDialect);
    // the empty object keeps node:sqlite from reading the first param as named parameters
    return this.db.prepare(`SELECT * FROM ${resource.table} WHERE ${sql} ORDER BY id`).all({}, ...params);
  }

  async getCount({ resource, filters }: any) {
    const { sql, params } = compileSqlFilter(this.validateAndNormalizeFilters(filters, resource).normalizedFilters as any, resource, sqliteDialect);
    return this.db.prepare(`SELECT COUNT(*) AS count FROM ${resource.table} WHERE ${sql}`).get({}, ...params).count;
  }

  async createRecordOriginalValues({ resource, record }: any) {
    const names = Object.keys(record);
    this.db.prepare(`INSERT INTO ${resource.table} (${names.join(', ')}) VALUES (${names.map(() => '?').join(', ')})`).run(...Object.values(record));
    return record.id;
  }
}

let logs: string[];
beforeEach(() => {
  logs = [];
  jest.spyOn(afLogger, 'warn').mockImplementation(((message: string) => { logs.push(message); }) as any);
});

it('gives the rows of strictFilters on SQLite', async () => {
  const connector = new SqliteConnector();
  connector.db.exec(`CREATE TABLE filter_contract (
    id INTEGER PRIMARY KEY, name VARCHAR(255), note TEXT, qty INTEGER, price REAL, active BOOLEAN, created_at TEXT, tags TEXT, nums TEXT
  )`);
  expect(await runFilterContract(connector)).toEqual([]);
});

it('finds a text with quotes, backslashes and line breaks in a list which is kept as JSON', async () => {
  const connector = new SqliteConnector();
  connector.db.exec('CREATE TABLE lists (id INTEGER PRIMARY KEY, tags TEXT)');
  const texts = ['say "hi"', 'C:\\new', 'two\nlines', 'a\tb'];
  const lists = { resourceId: 'lists', table: 'lists', dataSourceColumns: [columns[0], tags], columns: [columns[0], tags] } as any;
  for (const [index, text] of texts.entries()) {
    await connector.createRecord({ resource: lists, record: { id: index, tags: ['first', text] }, adminUser: null });
  }
  for (const [index, text] of texts.entries()) {
    for (const filter of [Filters.LIKE('tags', text), Filters.ILIKE('tags', text.slice(1).toUpperCase())]) {
      const { data } = await connector.getData({ resource: lists, limit: 10, offset: 0, sort: [], getTotals: true, filters: Filters.AND(filter) as any });
      expect(data.map(({ id }) => id)).toEqual([index]);
    }
  }
});

describe('compileSqlFilter', () => {
  const raw = { insecureRawSQL: 'a = 1 OR b = 2' };

  it.each([
    ['params in tree order', Filters.AND(Filters.GT('id', 5), Filters.OR(Filters.IN('name', ['a', 'b']), Filters.ILIKE('name', 'c%'))),
      '([id] > {p0:id:value} AND (([name] IN ({p1:name:value}, {p2:name:value})) OR [name] ILIKE {p3:name:text}))', [5, 'a', 'b', '%c\\%%']],
    ['ne', Filters.NEQ('name', 'a'), '([name] <> {p0:name:value} OR [name] IS NULL)', ['a']],
    ['nin', Filters.NOT_IN('name', ['a']), '([name] NOT IN ({p0:name:value}) OR [name] IS NULL)', ['a']],
    ['list nin', Filters.NOT_IN('tags', ['a']), '(NOT (hasAny([tags], {p0:tags:items})) OR [tags] IS NULL)', [['a']]],
    ['in with null', Filters.IN('name', ['a', null]), '([name] IN ({p0:name:value}) OR [name] IS NULL)', ['a']],
    ['rightField gt', Filters.GT_FIELD('id', 'name'), '[id] > [name]', []],
    ['rightField ne', { field: 'id', operator: AdminForthFilterOperators.NE, rightField: 'name' }, '([id] <> [name] OR ([id] IS NULL) <> ([name] IS NULL))', []],
    ['raw SQL', Filters.AND(Filters.EQ('id', 1), raw), '([id] = {p0:id:value} AND (a = 1 OR b = 2\n))', [1]],
  ])('%s', (_, filter, sql, params) => {
    expect(compileSqlFilter(filter as any, resource, typedDialect)).toEqual({ sql, params });
  });

  it.each([
    ['a virtual column', Filters.EQ('computed', 1), `'computed' is not a column of the data source`],
    ['a virtual rightField', Filters.GT_FIELD('id', 'computed'), `'computed' is not a column of the data source`],
    ['rightField with in', Filters.AND({ field: 'name', operator: AdminForthFilterOperators.IN, rightField: 'code' } as any), `operator 'in' does not work with rightField`],
    ['rightField with like', { field: 'name', operator: AdminForthFilterOperators.LIKE, rightField: 'code' }, `operator 'like' does not work with rightField`],
    ['raw NoSQL', { insecureRawNoSQL: {} }, 'insecureRawNoSQL does not work with this database'],
    ['an empty and group in a group', Filters.OR(Filters.EQ('id', 1), Filters.AND()), 'an empty AND group inside another group'],
  ])('refuses %s', (_, filter, error) => {
    expect(() => compileSqlFilter(filter as any, resource, typedDialect)).toThrow(error);
  });
});

it('walkFilter refuses raw SQL without a handler and takes raw NoSQL', () => {
  const handlers = { rawNoSql: (query: any) => query } as any;
  expect(() => walkFilter({ insecureRawSQL: '1=1' } as any, resource, handlers)).toThrow('insecureRawSQL does not work with this database');
  expect(() => walkFilter({ insecureRawSQL: '1=1', insecureRawNoSQL: { a: 1 } } as any, resource, handlers)).toThrow('insecureRawSQL does not work with this database');
  expect(walkFilter({ insecureRawNoSQL: { a: 1 } } as any, resource, handlers)).toEqual({ a: 1 });
});

it('walkFilter passes a column of a polymorphic sibling to the database', () => {
  expect(walkFilter(Filters.EQ('sibling_only', 1) as any, resource, { compare: (column: any) => column } as any)).toEqual({ name: 'sibling_only' });
});

class Connector extends AdminForthBaseConnector {
  setFieldValue(field: any, value: any) {
    return field.isArray?.enabled ? JSON.stringify(value) : value;
  }
}

describe('warnings without strictFilters', () => {
  const warningsOf = (databaseType: string, resourceId: string, ...filters: any[]) => {
    const connector = Object.assign(new Connector(), { databaseType });
    for (const filter of filters) {
      connector.validateAndNormalizeFilters(connector.validateAndNormalizeInputFilters(filter), resourceOf(resourceId));
    }
    return logs;
  };

  it('has one line for each resource, column and kind of filter', () => {
    warningsOf('postgres', 'once', Filters.NOT_IN('name', ['a']), Filters.NOT_IN('name', ['b']), Filters.LIKE('name', '5%'), Filters.LIKE('name', '6%'));
    expect(logs).toEqual([
      expect.stringMatching(/^Filter on resource 'once', column 'name' will find other records in AdminForth v5, where strictFilters is on by default: NOT_IN .*Filters\.IS_NOT_EMPTY\('name'\)/),
      expect.stringContaining('%, _ and'),
    ]);
    expect(warningsOf('postgres', 'second', Filters.NOT_IN('name', ['a']))).toHaveLength(3);
  });

  it.each([
    ['nin and not empty', 'postgres', Filters.AND(Filters.NOT_IN('name', ['a']), Filters.IS_NOT_EMPTY('name'))],
    ['nin or empty', 'postgres', Filters.OR(Filters.NOT_IN('name', ['a']), Filters.IS_EMPTY('name'))],
    ['nin on a NOT NULL column', 'postgres', Filters.NOT_IN('code', ['a'])],
    ['nin on a primary key', 'postgres', Filters.NOT_IN('id', [1])],
    ['nin on MongoDB', 'mongodb', Filters.NOT_IN('name', ['a'])],
    ['nin on a NOT NULL column of ClickHouse', 'clickhouse', Filters.NOT_IN('name', ['a'])],
    ['nin on a list on MongoDB', 'mongodb', Filters.NOT_IN('tags', ['a'])],
    ['in on a list without enum on MongoDB', 'mongodb+srv', Filters.IN('labels', ['a'])],
    ['like with % on MongoDB', 'mongodb', Filters.LIKE('name', '5%')],
    ['like with an object', 'sqlite', Filters.LIKE('tags', [{ toString: 1, valueOf: 2 }])],
    ['filters on Qdrant', 'qdrant', Filters.NOT_IN('name', ['a'])],
    ['eq null', 'postgres', Filters.EQ('name', null)],
    ['rightField gt', 'postgres', Filters.GT_FIELD('id', 'name')],
    ['raw SQL alone', 'postgres', { insecureRawSQL: 'a = 1 OR b = 2' }],
    ['raw SQL with or in its own brackets', 'postgres', Filters.AND(Filters.EQ('id', 1), { insecureRawSQL: '(a = 1 OR (b = 2 OR lower(c) = 3))' })],
    ['raw SQL which is not a string', 'postgres', Filters.AND(Filters.EQ('id', 1), { insecureRawSQL: 1 } as any)],
    ['a virtual column', 'postgres', Filters.EQ('computed', null)],
    ['eq with a whole list', 'postgres', Filters.EQ('labels', ['a'])],
    ['eq with one item of a list on MongoDB', 'mongodb', Filters.EQ('labels', 'a')],
    ['eq with one item of a list on SQLite', 'sqlite', Filters.EQ('labels', 'a')],
    ['other filters', 'sqlite', Filters.OR(Filters.EQ('name', 'a'), Filters.IN('name', ['a']), Filters.ILIKE('name', 'a'), Filters.NEQ('name', null))],
  ])('is empty for %s', (_, databaseType, filter) => {
    expect(warningsOf(databaseType, 'quiet', filter)).toEqual([]);
  });

  it.each([
    ['eq null on SQLite', 'sqlite', Filters.EQ('name', null), 'EQ with null finds records without a value'],
    ['eq empty string on SQLite', 'sqlite', Filters.EQ('name', ''), 'EQ with null finds records without a value'],
    ['eq null number on MongoDB', 'mongodb', Filters.EQ('id', null), 'not 0'],
    ['in null', 'postgres', Filters.IN('name', ['a', null]), 'in the list of IN find records without a value'],
    ['in null number on MongoDB', 'mongodb', Filters.IN('id', [5, null]), 'not 0'],
    ['gte null on MongoDB', 'mongodb', Filters.GTE('name', null), 'a comparison with null finds nothing'],
    ['gt empty string on ClickHouse', 'clickhouse', Filters.GT('name', ''), 'a comparison with null finds nothing'],
    ['a virtual column on MongoDB', 'mongodb', Filters.EQ('computed', 1), 'a filter on a virtual column is an error'],
    ['nin on a column which is required only in the form', 'postgres', Filters.NOT_IN('filled', ['a']), 'NOT_IN finds records without a value too'],
    ['isEmpty on a JSON column of MySQL', 'mysql', Filters.IS_EMPTY('meta'), 'the text null'],
    ['the text null on a JSON column of MySQL', 'mysql', Filters.EQ('meta', 'null'), 'the text null'],
    ['in null on a NOT NULL column of ClickHouse', 'clickhouse', Filters.IN('name', ['']), 'not Nullable'],
    ['in on a Decimal column of ClickHouse', 'clickhouse', Filters.IN('price', [1.5]), 'the numbers of a Decimal column'],
    ['like null', 'postgres', Filters.LIKE('name', null), 'LIKE with null or an empty text finds nothing'],
    ['like on a list', 'postgres', Filters.LIKE('tags', 'a'), 'LIKE searches the text as typed'],
    ['nin null', 'postgres', Filters.NOT_IN('name', ['a', '']), 'in the list of NOT_IN are an error'],
    ['like with letters on SQLite', 'sqlite', Filters.LIKE('name', 'a'), 'Use Filters.ILIKE'],
    ['list in', 'postgres', Filters.IN('tags', ['a']), 'compare whole items of a list'],
    ['eq with one item of a list', 'postgres', Filters.EQ('labels', 'a'), 'EQ and NE compare the whole list'],
    ['ne with one item of a list on DuckDB', 'duckdb', Filters.NEQ('labels', 'a'), 'EQ and NE compare the whole list'],
    ['rightField ne', 'sqlite', { field: 'id', operator: AdminForthFilterOperators.NE, rightField: 'name' }, 'in only one of the columns'],
    ['rightField eq on MongoDB', 'mongodb', { field: 'id', operator: AdminForthFilterOperators.EQ, rightField: 'name' }, 'in both columns'],
    ['empty or', 'postgres', Filters.OR(), 'an empty OR group finds nothing'],
    ['raw SQL with or next to a filter', 'postgres', Filters.AND(Filters.EQ('id', 1), { insecureRawSQL: 'a = 1 OR b = 2' }), 'insecureRawSQL is put in brackets'],
    ['raw SQL with or between brackets', 'postgres', Filters.AND(Filters.EQ('id', 1), { insecureRawSQL: '(a = 1) OR (b = 2)' }), 'insecureRawSQL is put in brackets'],
    ['raw SQL with || on MySQL', 'mysql', Filters.AND(Filters.EQ('id', 1), { insecureRawSQL: 'a = 1 || b = 2' }), 'insecureRawSQL is put in brackets'],
    ['raw SQL on MongoDB', 'mongodb', { insecureRawSQL: 'a = 1' }, 'Use insecureRawNoSQL'],
  ])('tells about %s', (name, databaseType, filter, text) => {
    expect(warningsOf(databaseType, name, filter)).toEqual([expect.stringContaining(text)]);
  });
});

describe('validateAndNormalizeFilters', () => {
  const old = new Connector();
  const strict = Object.assign(new Connector(), { strictFilters: true });
  const normalize = (connector: Connector, filter: any) => connector.validateAndNormalizeFilters(Filters.AND(filter), resource);
  const normalized = (connector: Connector, filter: any) => (normalize(connector, filter).normalizedFilters as any).subFilters[0];

  it('changes nothing without strictFilters', () => {
    expect(normalized(old, Filters.IN('tags', ['a']))).toEqual(Filters.OR(Filters.LIKE('tags', '"a"')));
    expect(normalized(old, Filters.IN('name', [])).value).toEqual([expect.any(String)]);
    expect(normalize(old, Filters.IN('id', [])).ok).toBe(false);
    expect(normalized(old, Filters.NOT_IN('name', ['a', null])).value).toEqual(['a', null]);
    expect(normalized(old, { insecureRawSQL: 'a OR b' })).toEqual({ insecureRawSQL: 'a OR b' });
  });

  it.each([
    ['sqlite', ['"a\\"b"']],
    ['postgres', ['"a\\"b"', '"a\\\\"b"']],
    ['mysql', ['"a\\"b"', '"a\\\\"b"']],
    ['clickhouse', ['"a\\"b"', '"a\\\\"b"']],
    ['mongodb', ['"a\\"b"']],
  ])('searches a list for a text with a quote on %s', (databaseType, values) => {
    const connector = Object.assign(new Connector(), { databaseType });
    const likes = values.map((value) => Filters.LIKE('tags', value));
    expect(normalized(connector, Filters.LIKE('tags', 'a"b'))).toEqual(likes.length > 1 ? Filters.OR(...likes) : likes[0]);
    expect(normalized(connector, Filters.IN('tags', ['a"b']))).toEqual(Filters.OR(...likes));
    expect(normalized(connector, Filters.LIKE('name', 'a"b')).value).toBe('a"b');
  });

  it.each([['mysql', ['a"b', 'a\\\\"b']], ['duckdb', ['a"b', 'a\\"b']], ['mongodb', ['a"b']]])('searches a list for a text with a quote on %s, whose connector keeps the text as typed', (databaseType, values) => {
    const connector = Object.assign(new Connector(), { databaseType, setFieldValue: (_field: any, text: any) => text });
    const likes = values.map((value) => Filters.LIKE('tags', value));
    expect(normalized(connector, Filters.LIKE('tags', 'a"b'))).toEqual(likes.length > 1 ? Filters.OR(...likes) : likes[0]);
  });

  it('passes list items, empty lists and null in an in list with strictFilters', () => {
    for (const filter of [Filters.IN('tags', ['a', null]), Filters.IN('id', []), Filters.NOT_IN('id', []), Filters.IN('name', ['a', null])]) {
      expect(normalized(strict, filter)).toEqual(filter);
    }
    expect(normalized(strict, Filters.EQ('name', '')).value).toBeNull();
    expect(normalized(strict, Filters.EQ('tags', null)).value).toBeNull();
    expect(normalized(strict, Filters.LIKE('tags', 'a')).value).toBe('a');
    expect(logs).toEqual([]);
  });

  it.each([
    ['null in a nin list', Filters.NOT_IN('name', ['a', null]), `Use Filters.AND(Filters.NOT_IN(...), Filters.IS_NOT_EMPTY('name'))`],
    ['an empty string in a nin list', Filters.NOT_IN('name', ['a', '']), `null and '' can't be in the list of NOT_IN`],
    ['null in the nin list of a list column', Filters.NOT_IN('tags', [null]), `null and '' can't be in the list of NOT_IN`],
    ['undefined in an in list', Filters.IN('name', [undefined]), `undefined can't be in the list of 'in'`],
    ['a list as an item of a list column', Filters.NOT_IN('tags', [['a']]), `Use ['a', 'b'] and not`],
  ])('refuses %s with strictFilters', (_, filter, error) => {
    expect(normalize(strict, filter)).toEqual({ ok: false, error: expect.stringContaining(error) });
  });
});

import { createRequire } from 'node:module';
import AdminForthBaseConnector from '../../adminforth/dataConnectors/baseConnector.js';
import { compileSqlFilter, matchesFilter, walkFilter, type SqlDialect } from '../../adminforth/dataConnectors/filters.js';
import { buildFilterContractResource, filterContractCases, filterContractRows, runFilterContract } from '../../adminforth/dataConnectors/filterContract.js';
import { collectFilterFields } from '../../adminforth/modules/columnAccess.js';
import OperationalResource from '../../adminforth/modules/operationalResource.js';
import UserScopedResource from '../../adminforth/modules/userScopedResource.js';
import { Filters, type AdminForthResource } from '../../adminforth/types/Back.js';
import { AdminForthDataTypes, AdminForthFilterOperators } from '../../adminforth/types/Common.js';

// jest's resolver does not know the `node:sqlite` builtin, so it is required directly
const require = createRequire(import.meta.url);
const { DatabaseSync } = require('node:sqlite');

const ARRAY_ITEM_TYPE_RE = /^Array\((.*)\)$/;
const CLICKHOUSE_IDENTIFIER_ESCAPED_RE = /[\\`]/g;

const questionDialect: SqlDialect = {
  placeholder: () => '?',
  quoteIdentifier: (name) => `\`${name.replace(/`/g, '``')}\``,
  like: (field, pattern) => `${field} LIKE ${pattern} ESCAPE CHAR(92)`,
  ilike: (field, pattern) => `LOWER(${field}) LIKE LOWER(${pattern}) ESCAPE CHAR(92)`,
  containsAny: (field, items) => `JSON_OVERLAPS(${field}, JSON_ARRAY(${items.join(', ')}))`,
};

const dollarDialect: SqlDialect = {
  placeholder: (index) => `$${index + 1}`,
  quoteIdentifier: (name) => `"${name.replace(/"/g, '""')}"`,
  like: (field, pattern) => `${field} LIKE ${pattern} ESCAPE '\\'`,
  ilike: (field, pattern) => `${field} ILIKE ${pattern} ESCAPE '\\'`,
  containsAny: (field, items) => `${field} && ARRAY[${items.join(', ')}]`,
};

const clickhouseDialect: SqlDialect = {
  placeholder: (index, column, role) => `{p${index}:${
    role === 'pattern' ? 'String' : role === 'item' ? column._underlineType.match(ARRAY_ITEM_TYPE_RE)[1] : column._underlineType
  }}`,
  quoteIdentifier: (name) => `\`${name.replace(CLICKHOUSE_IDENTIFIER_ESCAPED_RE, '\\$&')}\``,
  like: (field, pattern) => `toString(${field}) LIKE ${pattern}`,
  ilike: (field, pattern) => `toString(${field}) ILIKE ${pattern}`,
  containsAny: (field, items) => `hasAny(${field}, [${items.join(', ')}])`,
};

const sqliteDialect: SqlDialect = {
  placeholder: () => '?',
  quoteIdentifier: (name) => `"${name.replace(/"/g, '""')}"`,
  like: (field, pattern) => `${field} LIKE ${pattern} ESCAPE '\\'`,
  ilike: (field, pattern) => `unicode_lower(${field}) LIKE unicode_lower(${pattern}) ESCAPE '\\'`,
  containsAny: (field, items) => `EXISTS (SELECT 1 FROM (SELECT ${field} AS arr) AS src, json_each(src.arr) WHERE value IN (${items.join(', ')}))`,
};

describe('compileSqlFilter', () => {
  const resource = {
    dataSourceColumns: [
      { name: 'id', _underlineType: 'String' },
      { name: 'price', _underlineType: 'Int32' },
      { name: 'tags', _underlineType: 'Array(Int64)', isArray: { enabled: true } },
    ],
  } as any;
  const nested = Filters.AND(
    Filters.GT('price', 5),
    Filters.IN('id', ['a', 'b']),
    Filters.OR(Filters.EQ('id', 'c'), Filters.LT('price', 9)),
  );

  it.each([
    ['positional ?', questionDialect, '(`price` > ? AND `id` IN (?, ?) AND (`id` = ? OR `price` < ?))'],
    ['numbered $n', dollarDialect, '("price" > $1 AND "id" IN ($2, $3) AND ("id" = $4 OR "price" < $5))'],
    ['named typed', clickhouseDialect, '(`price` > {p0:Int32} AND `id` IN ({p1:String}, {p2:String}) AND (`id` = {p3:String} OR `price` < {p4:Int32}))'],
  ])('numbers %s placeholders in tree order', (_, dialect, sql) => {
    expect(compileSqlFilter(nested, resource, dialect)).toEqual({ sql, params: [5, 'a', 'b', 'c', 9] });
  });

  it('types LIKE patterns as strings and array items as the item type', () => {
    expect(compileSqlFilter(Filters.AND(Filters.ILIKE('price', '5%'), Filters.NOT_IN('tags', [1, 2])), resource, clickhouseDialect)).toEqual({
      sql: '(toString(`price`) ILIKE {p0:String} AND (`tags` IS NULL OR NOT (hasAny(`tags`, [{p1:Int64}, {p2:Int64}]))))',
      params: ['%5\\%%', 1, 2],
    });
  });

  it.each([
    ['eq null', Filters.EQ('id', null), '"id" IS NULL', []],
    ['ne null', Filters.NEQ('id', null), '"id" IS NOT NULL', []],
    ['ne includes NULL rows', Filters.NEQ('id', 'x'), '("id" <> $1 OR "id" IS NULL)', ['x']],
    ['gt null', Filters.GT('price', null), '1=0', []],
    ['empty in', Filters.IN('id', []), '1=0', []],
    ['empty nin', Filters.NOT_IN('id', []), '1=1', []],
    ['in with null', Filters.IN('id', ['a', null]), '("id" IN ($1) OR "id" IS NULL)', ['a']],
    ['in only null', Filters.IN('id', [null]), '"id" IS NULL', []],
    ['nin', Filters.NOT_IN('id', ['a']), '("id" IS NULL OR NOT ("id" IN ($1)))', ['a']],
    ['nin with null', Filters.NOT_IN('id', ['a', null]), '("id" IS NOT NULL AND NOT ("id" IN ($1)))', ['a']],
    ['array in', Filters.IN('tags', [1]), '"tags" && ARRAY[$1]', [1]],
    ['empty and', Filters.AND(), '1=1', []],
    ['empty or', Filters.OR(), '1=0', []],
    ['nested empty groups', Filters.AND(Filters.OR(), Filters.AND()), '(1=0 AND 1=1)', []],
    ['like escapes wildcards', Filters.LIKE('id', '50%_\\'), '"id" LIKE $1 ESCAPE \'\\\'', ['%50\\%\\_\\\\%']],
    ['like number', Filters.LIKE('price', 5), '"price" LIKE $1 ESCAPE \'\\\'', ['%5%']],
    ['rightField eq', Filters.GT_FIELD('price', 'id'), '"price" > "id"', []],
    [
      'rightField ne is distinct from',
      { field: 'price', operator: AdminForthFilterOperators.NE, rightField: 'id' },
      '("price" <> "id" OR ("price" IS NULL AND "id" IS NOT NULL) OR ("price" IS NOT NULL AND "id" IS NULL))',
      [],
    ],
    ['raw SQL is parenthesized', Filters.AND(Filters.EQ('id', 'a'), { insecureRawSQL: 'a = 1 OR b = 2' }), '("id" = $1 AND (a = 1 OR b = 2))', ['a']],
  ])('%s', (_, filter, sql, params) => {
    expect(compileSqlFilter(filter as any, resource, dollarDialect)).toEqual({ sql, params });
  });

  it.each([
    ['an object', Filters.EQ('id', {}), `Filter on 'id': a value of type Object can't be a query parameter`],
    ['an array', Filters.GT('price', [1]), `Filter on 'price': a value of type Array`],
    ['undefined', Filters.IN('id', [undefined]), `Filter on 'id': a value of type undefined`],
    ['an object array item', Filters.IN('tags', [1, {}]), `Filter on 'tags': a value of type Object`],
  ])('throws on %s value', (_, filter, error) => {
    expect(() => compileSqlFilter(filter, resource, questionDialect)).toThrow(error);
  });

  it.each([
    ['eq', Filters.EQ('nope', 1)],
    ['in', Filters.IN('nope', [1])],
    ['like', Filters.LIKE('nope', 'a')],
    ['a rightField', Filters.GT_FIELD('id', 'nope')],
  ])('names a column the resource does not have in %s', (_, filter) => {
    expect(() => compileSqlFilter(filter, resource, questionDialect)).toThrow(`Filter on 'nope': resource`);
  });

  it('binds strings, numbers, booleans, bigints, null, Date and Buffer', () => {
    const values = ['a', 1, true, 2n, new Date(0), Buffer.from('b')];
    expect(compileSqlFilter(Filters.IN('id', [...values, null]), resource, questionDialect).params).toEqual(values);
  });

  it.each([
    ['numbered $n', dollarDialect, 'a"b', '"a""b"'],
    ['positional ?', questionDialect, 'a`b', '`a``b`'],
    ['named typed', clickhouseDialect, 'a\\', '`a\\\\`'],
  ])('%s dialect escapes identifiers', (_, dialect, name, quoted) => {
    expect(dialect.quoteIdentifier(name)).toBe(quoted);
  });
});

describe('walkFilter', () => {
  const handlers = { and: () => 'and', or: () => 'or', compare: () => 'compare', in: () => 'in', nin: () => 'nin', like: () => 'like',
    ilike: () => 'ilike', isEmpty: () => 'isEmpty', isNotEmpty: () => 'isNotEmpty', fieldCompare: () => 'fieldCompare' };

  it.each(['constructor', 'toString', '__proto__', 'hasOwnProperty'])('throws on operator %s', (operator) => {
    expect(() => walkFilter({ field: 'name', operator } as any, handlers)).toThrow('Unknown filter operator');
    expect(() => walkFilter({ operator, subFilters: [] } as any, handlers)).toThrow('Unknown filter operator');
  });

  it.each([
    ['a group operator on a field', { field: 'name', operator: 'and', value: 1 }, 'Unknown filter operator'],
    ['rightField with like', { field: 'name', operator: 'like', rightField: 'id' }, 'Unknown filter operator'],
    ['a node with field and subFilters', { field: 'name', operator: 'isEmpty', subFilters: [] }, 'together with "field"'],
    ['a raw node with subFilters', { insecureRawSQL: '1=1', operator: 'and', subFilters: [] }, 'together with "field"'],
    ['an array field', { field: ['name'], operator: 'eq', value: 'x' }, 'must be strings'],
    ['an array rightField', { field: 'name', operator: 'eq', rightField: ['id'] }, 'must be strings'],
    ['a node without field or subFilters', { operator: 'eq', value: 1 }, 'has no "field"'],
    ['a non-array subFilters', { operator: 'and', subFilters: { field: 'name', operator: 'eq', value: 1 } }, '"subFilters" must be an array'],
    ['raw SQL without a handler', { insecureRawSQL: '1=1' }, 'insecureRawSQL filters are not supported here'],
    ['raw NoSQL without a handler', { insecureRawNoSQL: {} }, 'insecureRawNoSQL filters are not supported here'],
  ])('throws on %s', (_, node, error) => {
    expect(() => walkFilter(node as any, handlers)).toThrow(error);
  });

  it('compileSqlFilter rejects a nested node with field and subFilters', () => {
    const nested = Filters.AND(Filters.EQ('id', 'a'), { field: 'id', operator: 'isEmpty', subFilters: [{ field: '1=1) OR (1=1', operator: 'constructor' }] } as any);
    expect(() => compileSqlFilter(nested, { dataSourceColumns: [{ name: 'id' }] } as any, dollarDialect)).toThrow('together with "field"');
  });

  it('matchesFilter matches a null in the list only with a NULL array, as the compiler does', () => {
    expect(matchesFilter({ tags: ['x', null] }, Filters.IN('tags', [null]))).toBe(false);
    expect(matchesFilter({ tags: null }, Filters.IN('tags', [null]))).toBe(true);
  });

  it('matchesFilter reads only own properties', () => {
    expect(matchesFilter({}, Filters.IS_NOT_EMPTY('constructor'))).toBe(false);
    expect(matchesFilter({}, Filters.EQ('toString', null))).toBe(true);
  });
});

class SqliteContractConnector extends AdminForthBaseConnector {
  async discoverFields() {
    return {};
  }

  filterCapabilities = { contract: 1 as const, insecureRawSQL: true, rightField: true, arrayMembership: true };
  db = new DatabaseSync(':memory:');

  setFieldValue(field: any, value: any) {
    if (value === null) {
      return null;
    }
    switch (field.type) {
      case AdminForthDataTypes.BOOLEAN: return value ? 1 : 0;
      case AdminForthDataTypes.DATETIME: return new Date(value).toISOString();
      case AdminForthDataTypes.JSON: return JSON.stringify(value);
      default: return value;
    }
  }

  getFieldValue(field: any, value: any) {
    if (value === null) {
      return null;
    }
    switch (field.type) {
      case AdminForthDataTypes.BOOLEAN: return !!value;
      case AdminForthDataTypes.JSON: return JSON.parse(value);
      default: return value;
    }
  }

  async getDataWithOriginalTypes({ resource, limit, offset, sort, filters }: any) {
    const { sql, params } = compileSqlFilter(filters, resource, sqliteDialect);
    const orderBy = sort.length ? `ORDER BY ${sort.map((s: any) => `"${s.field}" ${s.direction}`).join(', ')}` : '';
    // node:sqlite takes a leading object argument as named parameters, so the empty one keeps every value positional
    return this.db.prepare(`SELECT * FROM ${resource.table} WHERE ${sql} ${orderBy} LIMIT ? OFFSET ?`).all({}, ...params, limit, offset);
  }

  async getCount({ resource, filters }: any) {
    const { normalizedFilters } = this.validateAndNormalizeFilters(filters, resource);
    const { sql, params } = compileSqlFilter(normalizedFilters as any, resource, sqliteDialect);
    return this.db.prepare(`SELECT COUNT(*) AS count FROM ${resource.table} WHERE ${sql}`).get({}, ...params).count;
  }

  async createRecordOriginalValues({ resource, record }: any) {
    const columns = Object.keys(record);
    this.db.prepare(
      `INSERT INTO ${resource.table} (${columns.map((column) => `"${column}"`).join(', ')}) VALUES (${columns.map(() => '?').join(', ')})`
    ).run(...columns.map((column) => record[column]));
    return record.id;
  }
}

describe('filter contract', () => {
  const connector = new SqliteContractConnector();
  let resource: AdminForthResource;
  const evaluable = filterContractCases.filter((testCase) => testCase.expectedIds && !JSON.stringify(testCase.filter).includes('insecureRawSQL'));

  beforeAll(async () => {
    // SQLite's LOWER() changes only ASCII letters
    connector.db.function('unicode_lower', { deterministic: true }, (value: any) => value === null ? null : String(value).toLowerCase());
    connector.db.exec(`CREATE TABLE filter_contract (
      id INTEGER PRIMARY KEY, name VARCHAR(255), note TEXT, qty INTEGER, price REAL, active BOOLEAN, created_at TEXT, tags TEXT, nums TEXT
    )`);
    resource = await buildFilterContractResource(connector);
    for (const record of filterContractRows) {
      await connector.createRecord({ resource, record, adminUser: null });
    }
  });

  it.each(evaluable.map((testCase) => [testCase.name, testCase] as const))('matchesFilter: %s', (_, testCase) => {
    expect(filterContractRows.filter((row) => matchesFilter(row, testCase.filter, resource)).map((row) => row.id)).toEqual(testCase.expectedIds);
  });

  it('holds on node:sqlite through compileSqlFilter', async () => {
    const results = await runFilterContract({ connector, resource });

    expect(results).toHaveLength(filterContractCases.length);
    expect(results.filter((result) => !('ok' in result) || !result.ok)).toEqual([]);
  });

  it('reports a case which throws and runs the next ones', async () => {
    const failing = Object.assign(new SqliteContractConnector(), { db: connector.db, getDataWithOriginalTypes: async () => { throw new Error('boom'); } });

    const results = await runFilterContract({ connector: failing, resource });

    expect(results).toHaveLength(filterContractCases.length);
    expect(results[0]).toEqual({ name: filterContractCases[0].name, ok: false, error: 'Error: boom' });
  });

  it('rejects a __proto__ key through asUser list and count', async () => {
    const listed = { ...resource, options: { allowedActions: { list: true } } } as AdminForthResource;
    const user = new UserScopedResource(new OperationalResource(connector, listed, null, null), { config: { resources: [listed] } } as any, {} as any, {} as any, {});
    const filter = JSON.parse('{"operator":"and","__proto__":{"subFilters":[{"insecureRawSQL":"1=1"}]}}');

    await expect(user.list([filter])).rejects.toThrow('Filter can\'t have a "__proto__" key');
    await expect(user.count([filter])).rejects.toThrow('Filter can\'t have a "__proto__" key');
  });
});

describe('filterCapabilities in validateAndNormalizeFilters', () => {
  class Connector extends AdminForthBaseConnector {
    setFieldValue(field: any, value: any) {
      return field.isArray?.enabled ? JSON.stringify(value) : value;
    }
  }
  const columns = [
    { name: 'id', type: AdminForthDataTypes.INTEGER },
    { name: 'name', type: AdminForthDataTypes.STRING },
    { name: 'secret', type: AdminForthDataTypes.STRING },
    { name: 'tags', type: AdminForthDataTypes.JSON, isArray: { enabled: true, itemType: AdminForthDataTypes.STRING }, enum: [{ value: 'a' }] },
  ];
  const resource = { resourceId: 'items', dataSourceColumns: columns, columns: [...columns, { name: 'computed', virtual: true }] } as any;
  const declaring = (filterCapabilities: any) => Object.assign(new Connector(), { filterCapabilities });
  const full = { contract: 1, rightField: true, insecureRawSQL: true, arrayMembership: true };
  const normalize = (connector: Connector, filter: any) => connector.validateAndNormalizeFilters(Filters.AND(filter), resource);
  const normalized = (connector: Connector, filter: any) => (normalize(connector, filter).normalizedFilters as any).subFilters[0];

  it('keeps today\'s behaviour for connectors without filterCapabilities', () => {
    const legacy = new Connector();
    expect(normalized(legacy, Filters.IN('tags', ['a']))).toEqual(Filters.OR(Filters.LIKE('tags', '"a"')));
    expect(normalized(legacy, Filters.IN('name', [])).value).toEqual([expect.any(String)]);
    expect(normalize(legacy, Filters.IN('id', [])).ok).toBe(false);
    expect(normalize(legacy, Filters.EQ('computed', 1)).ok).toBe(true);
    expect(normalize(legacy, { field: 'name', operator: AdminForthFilterOperators.LIKE, rightField: 'name' }).ok).toBe(true);
    expect(normalize(legacy, { insecureRawNoSQL: { a: 1 } }).ok).toBe(true);
    expect(normalized(legacy, Filters.EQ('name', '')).value).toBeNull();
    expect(normalized(legacy, Filters.EQ('tags', null)).value).toBe('null');
  });

  it('passes array items, like values, nulls and STRING \'\' raw with contract 1', () => {
    const contract = declaring(full);
    expect(normalized(contract, Filters.IN('tags', ['a']))).toEqual(Filters.IN('tags', ['a']));
    expect(normalized(contract, Filters.NOT_IN('id', []))).toEqual(Filters.NOT_IN('id', []));
    expect(normalized(contract, Filters.IN('id', ['5', null]))).toEqual(Filters.IN('id', [5, null]));
    expect(normalized(contract, Filters.LIKE('name', ''))).toEqual(Filters.LIKE('name', ''));
    expect(normalized(contract, Filters.EQ('name', ''))).toEqual(Filters.EQ('name', ''));
    expect(normalized(contract, Filters.NEQ('tags', null))).toEqual(Filters.NEQ('tags', null));
    expect(normalized(contract, Filters.EQ('id', ''))).toEqual(Filters.EQ('id', null));
    expect(normalized(contract, Filters.IN('name', [500, true, null]))).toEqual(Filters.IN('name', ['500', 'true', null]));
    expect(normalized(new Connector(), Filters.EQ('name', 500)).value).toBe(500);
  });

  it.each([
    ['a node with field and subFilters', { field: 'name', operator: AdminForthFilterOperators.IS_EMPTY, subFilters: [Filters.EQ('secret', 'x')] }, 'Field "subFilters" should not be specified'],
    ['a raw node with subFilters', { insecureRawSQL: '1=1', subFilters: [] }, 'Field "subFilters" should not be specified'],
    ['an array field', { field: ['secret'], operator: AdminForthFilterOperators.LIKE, value: 'x' }, 'Fields "field" and "rightField" should be strings'],
    ['an array rightField', { field: 'id', operator: AdminForthFilterOperators.GT, rightField: ['id'] }, 'Fields "field" and "rightField" should be strings'],
    ['a __proto__ key', JSON.parse('{"operator":"and","subFilters":[],"__proto__":{"insecureRawSQL":"1=1"}}'), 'Filter can\'t have a "__proto__" key'],
    ['a non-array subFilters', { operator: AdminForthFilterOperators.OR, subFilters: { insecureRawSQL: '1=1' } }, 'Field "subFilters" should be an array'],
  ])('rejects %s with and without filterCapabilities', (_, filter, error) => {
    for (const connector of [new Connector(), declaring(full)]) {
      const result = normalize(connector, filter);
      expect(result.ok).toBe(false);
      expect(result.error).toContain(error);
    }
  });

  it.each([
    ['without filterCapabilities', undefined],
    ['with filterCapabilities', { rightField: true }],
  ])('throws on a rightField which is not a column %s, also next to a virtual field', (_, filterCapabilities) => {
    const connector = declaring(filterCapabilities);
    const injected = { field: 'computed', operator: AdminForthFilterOperators.NE, rightField: `'x' OR secret LIKE 's3%'` };

    expect(() => normalize(connector, Filters.OR(Filters.EQ('name', 'a'), injected))).toThrow(`Field ''x' OR secret LIKE 's3%'' not found in resource 'items'`);
    expect(() => normalize(connector, { ...injected, field: 'name' })).toThrow('not found in resource');
    expect(normalize(connector, { field: 'computed', operator: AdminForthFilterOperators.EQ, rightField: 'computed' }).ok).toBe(true);
  });

  it('passes in on array columns, empty lists and and/or groups as given with any filterCapabilities', () => {
    const declared = declaring({ operators: [AdminForthFilterOperators.EQ, AdminForthFilterOperators.IN], arrayMembership: true });
    expect(normalized(declared, Filters.IN('tags', ['a']))).toEqual(Filters.IN('tags', ['a']));
    expect(normalize(declared, Filters.IN('tags', [['a', 'b']])).error).toContain(`Items of 'in' on array column 'tags' must be single values`);
    expect(normalize(declared, Filters.IN('tags', [{ $ne: null }])).error).toContain('must be single values');
    expect(normalized(declared, Filters.IN('name', []))).toEqual(Filters.IN('name', []));
    expect(normalized(declared, Filters.OR(Filters.EQ('id', 1)))).toEqual(Filters.OR(Filters.EQ('id', 1)));
    expect(normalize(declaring({}), Filters.IN('tags', ['a'])).error).toContain(`Operator 'in' on array column 'tags' is not supported`);
  });

  it('validates count filters before getCount', async () => {
    const connector = Object.assign(declaring({ contract: 1, operators: [AdminForthFilterOperators.EQ] }), { getCount: async () => 1 });
    const operational = new OperationalResource(connector, resource, null, null);

    await expect(operational.count(Filters.LIKE('name', 'a'))).rejects.toThrow(`Operator 'like' is not supported by Connector`);
    await expect(operational.count(Filters.EQ('name', 'a'))).resolves.toBe(1);
  });

  it('collectFilterFields rejects a non-string field', () => {
    expect(() => collectFilterFields([Filters.EQ('id', 1), Filters.OR({ field: ['secret'], operator: AdminForthFilterOperators.LIKE, value: 'x' } as any)]))
      .toThrow('Filter: "field" must be a string');
  });

  it.each([
    ['an undeclared operator', { ...full, operators: [AdminForthFilterOperators.EQ] }, Filters.LIKE('name', 'a'), `Operator 'like' is not supported by Connector`],
    ['a null like value', full, Filters.LIKE('name', null), `Value for operator 'like' should not be null`],
    ['a null ilike value', full, Filters.ILIKE('name', null), `Value for operator 'ilike' should not be null`],
    ['rightField with like', full, { field: 'name', operator: AdminForthFilterOperators.LIKE, rightField: 'name' }, 'Field "rightField" works only with operators eq, ne, gt, gte, lt, lte'],
    ['rightField with isEmpty', full, { field: 'name', operator: AdminForthFilterOperators.IS_EMPTY, rightField: 'name' }, 'Field "rightField" works only with operators'],
    ['undeclared rightField', { contract: 1 }, Filters.GT_FIELD('id', 'id'), 'Field "rightField" is not supported by Connector'],
    ['undeclared insecureRawSQL', { contract: 1 }, { insecureRawSQL: '1=1' }, 'Field "insecureRawSQL" is not supported by Connector'],
    ['undeclared insecureRawNoSQL', full, { insecureRawNoSQL: { a: 1 } }, 'Field "insecureRawNoSQL" is not supported by Connector'],
    ['undeclared array membership', { contract: 1 }, Filters.IN('tags', ['a']), `Operator 'in' on array column 'tags' is not supported by Connector`],
  ])('rejects %s', (_, capabilities, filter, error) => {
    const result = normalize(declaring(capabilities), filter);
    expect(result.ok).toBe(false);
    expect(result.error).toContain(error);
  });

  it.each([
    ['a virtual column', Filters.EQ('computed', 1), `Filter on 'computed': resource 'items' has no such data source column`],
    ['a virtual rightField', Filters.GT_FIELD('id', 'computed'), `Filter on 'computed'`],
    ['an unknown column', Filters.EQ('nam', 'x'), `Did you mean 'name'?`],
  ])('throws on %s with contract 1', (_, filter, error) => {
    expect(() => normalize(declaring(full), filter)).toThrow(error);
  });
});

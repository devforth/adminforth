import PostgresConnector from '../../connectors/adminforth-connector-postgres/index.js';

describe('PostgresConnector WHERE placeholders', () => {
  const connector = new PostgresConnector();
  const resource = {
    dataSourceColumns: [
      { name: 'id', _underlineType: 'varchar' },
      { name: 'price', _underlineType: 'int4' },
    ],
  } as any;

  it('numbers placeholders in order across nested filters', () => {
    const { sql, values } = connector.whereClauseAndValues(resource, {
      operator: 'and',
      subFilters: [
        { field: 'price', operator: 'gt', value: 5 },
        { field: 'id', operator: 'in', value: ['a', 'b'] },
        { operator: 'or', subFilters: [{ field: 'id', operator: 'eq', value: 'c' }, { field: 'price', operator: 'lt', value: 9 }] },
      ],
    } as any);

    expect(sql).toBe('WHERE "price" > $1 AND "id" IN ($2, $3) AND ("id" = $4 OR "price" < $5)');
    expect(values).toEqual([5, 'a', 'b', 'c', 9]);
  });

  it('builds a WHERE with a large IN list in linear time', () => {
    const ids = Array.from({ length: 48000 }, (_, i) => `id${i}`);
    const started = Date.now();
    const { sql } = connector.whereClauseAndValues(resource, {
      operator: 'and',
      subFilters: [{ field: 'id', operator: 'in', value: ids }],
    } as any);

    // the per-value replace took about 40 s here
    expect(Date.now() - started).toBeLessThan(1000);
    expect(sql.endsWith('$47999, $48000)')).toBe(true);
  });
});

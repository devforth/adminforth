import DuckDBConnector from '../../connectors/adminforth-connector-duckdb/index.js';

describe('DuckDBConnector WHERE placeholders', () => {
  const connector = new DuckDBConnector();
  const resource = {
    dataSourceColumns: [
      { name: 'id', _underlineType: 'VARCHAR' },
      { name: 'price', _underlineType: 'INTEGER' },
    ],
  } as any;

  it('builds a WHERE with a large IN list in linear time', () => {
    const ids = Array.from({ length: 48000 }, (_, i) => `id${i}`);
    const started = Date.now();
    const { sql, values } = connector.whereClauseAndValues(resource, {
      operator: 'and',
      subFilters: [
        { field: 'id', operator: 'in', value: ids },
        { field: 'price', operator: 'gt', value: 5 },
      ],
    } as any);

    // the per-value replace took about 40 s here
    expect(Date.now() - started).toBeLessThan(1000);
    expect(sql.endsWith('$47999, $48000) AND "price" > $48001')).toBe(true);
    expect(values).toHaveLength(48001);
  });
});

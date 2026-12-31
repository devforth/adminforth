import ClickhouseConnector from '../../connectors/adminforth-connector-clickhouse/index.js';

describe('ClickhouseConnector primary key', () => {
  // values of a ClickHouse primary key repeat, so an edit or a delete by it would hit other records too
  it.each([
    ['one column', ['user_id']],
    ['several columns', ['user_id', 'order_id']],
  ])('is not discovered from a sorting key of %s', async (_, sortingKey) => {
    const connector: any = new ClickhouseConnector();
    const rows = ['user_id', 'order_id', 'title'].map((name) => (
      { database: 'shop', table: 'orders', name, type: 'String', is_in_primary_key: Number(sortingKey.includes(name)) }
    ));
    connector.client = { query: async () => ({ json: async () => rows }) };
    const fields = await connector.discoverFields({ table: 'orders', dataSource: 'ch' });
    expect(Object.keys(fields)).toEqual(['user_id', 'order_id', 'title']);
    expect(Object.values(fields).filter((field: any) => field.primaryKey)).toEqual([]);
  });

  it('deleteMany refuses a composite key instead of deleting by its first column', async () => {
    const connector: any = new ClickhouseConnector();
    const queries: string[] = [];
    connector.client = { command: async ({ query }: { query: string }) => { queries.push(query); } };
    const dataSourceColumns = ['user_id', 'order_id'].map((name) => ({ name, primaryKey: true, _underlineType: 'String' }));
    await expect(connector.deleteMany({ resource: { resourceId: 'orders', table: 'orders', dataSourceColumns }, recordIds: ['5'] }))
      .rejects.toThrow('does not support composite primary keys');
    expect(queries).toEqual([]);
  });
});

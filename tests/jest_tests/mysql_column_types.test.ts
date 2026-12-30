import MysqlConnector from '../../connectors/adminforth-connector-mysql/index.js';

describe('MysqlConnector discoverFields', () => {
  // type names as SHOW COLUMNS returns them
  it.each([
    ['int', 'integer'],
    ['int unsigned', 'integer'],
    ['mediumint', 'integer'],
    ['mediumint unsigned', 'integer'],
    ['bigint', 'integer'],
    ['bigint unsigned', 'integer'],
    ['bigint(20) unsigned', 'integer'],
    ['point', 'unknown'],
    ['multipoint', 'unknown'],
  ])('%s is discovered as %s', async (mysqlType, type) => {
    const connector: any = new MysqlConnector();
    connector.client = { execute: async () => [[{ Field: 'col', Type: mysqlType, Null: 'YES', Key: '', Default: null, Extra: '' }]] };
    const { col } = await connector.discoverFields({ table: 't', columns: [] }, { resources: [] });
    expect(col.type).toBe(type);
  });
});

import AdminForthBaseConnector from '../../adminforth/dataConnectors/baseConnector';

class Connector extends AdminForthBaseConnector {
  inserted: any[] = [];
  setFieldValue(_field: any, value: any) {
    return value;
  }
  async createRecordOriginalValues({ record }: any) {
    this.inserted.push(record);
    return record.id;
  }
  async getRecordByPrimaryKey(_resource: any, id: any) {
    return { id };
  }
}

const create = (connector: Connector, columns: any[], record: any) =>
  connector.createRecord({ resource: { columns, dataSourceColumns: columns } as any, record, adminUser: null as any });

it('waits for an async fillOnCreate', async () => {
  const connector = new Connector();
  await create(connector, [{ name: 'id', primaryKey: true }, { name: 'number', fillOnCreate: async () => 'INV-7' }], { id: 'a' });
  expect(connector.inserted).toEqual([{ id: 'a', number: 'INV-7' }]);
});

it('runs functions that are not async in one step for each record', async () => {
  const connector = new Connector();
  let last = 0;
  const columns = [{ name: 'id', primaryKey: true, fillOnCreate: () => ++last }, { name: 'code', fillOnCreate: () => `no-${last}` }];
  await Promise.all([create(connector, columns, {}), create(connector, columns, {})]);
  expect(connector.inserted).toEqual([{ id: 1, code: 'no-1' }, { id: 2, code: 'no-2' }]);
});

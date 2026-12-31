import AdminForthBaseConnector from '../../adminforth/dataConnectors/baseConnector.js';
import { AdminForthDataTypes } from '../../adminforth/types/Common.js';

class Connector extends AdminForthBaseConnector {
  setFieldValue(_field: any, value: any) {
    return value;
  }
}

describe('validateAndSetFieldValue', () => {
  it('accepts an INTEGER record id that arrives as a string', () => {
    const id = { name: 'id', type: AdminForthDataTypes.INTEGER } as any;
    const connector = new Connector();

    expect(connector.validateAndSetFieldValue(id, '42')).toBe(42);
    expect(() => connector.validateAndSetFieldValue(id, '4.2')).toThrow('Value is not an integer');
  });

  it('keeps an INTEGER record id past 2^53 as the exact string, a number would round it', () => {
    const id = { name: 'id', type: AdminForthDataTypes.INTEGER } as any;
    const connector = new Connector();

    expect(connector.validateAndSetFieldValue(id, '2104548604266761968')).toBe('2104548604266761968');
    expect(connector.validateAndSetFieldValue(id, '-2104548604266761968')).toBe('-2104548604266761968');
  });

  it('accepts a FLOAT record id that arrives as a string', () => {
    const id = { name: 'id', type: AdminForthDataTypes.FLOAT } as any;
    const connector = new Connector();

    expect(connector.validateAndSetFieldValue(id, '-0.5')).toBe(-0.5);
    for (const value of ['abc', ' ', 'Infinity']) {
      expect(() => connector.validateAndSetFieldValue(id, value)).toThrow('Value is not a float');
    }
  });

  it('stores an emptied field as null, a database refuses an empty text for these types', () => {
    const connector = new Connector();

    for (const type of [AdminForthDataTypes.JSON, AdminForthDataTypes.DATE, AdminForthDataTypes.TIME]) {
      expect(connector.validateAndSetFieldValue({ name: 'field', type } as any, '')).toBeNull();
    }
  });
});

describe('getPrimaryKeyValues', () => {
  const values = (types: AdminForthDataTypes[], recordId: any) => {
    const columns = types.map((type, i) => ({ name: `k${i}`, type, primaryKey: true }));
    return new Connector().getPrimaryKeyValues({ columns, dataSourceColumns: columns } as any, recordId);
  };

  it('casts the text of a record id to the type of the key without rounding it', () => {
    expect(values([AdminForthDataTypes.INTEGER], '42')).toEqual({ k0: 42 });
    expect(values([AdminForthDataTypes.INTEGER], '5.00')).toEqual({ k0: 5 });
    expect(values([AdminForthDataTypes.INTEGER], '2104548604266761968')).toEqual({ k0: '2104548604266761968' });
    expect(values([AdminForthDataTypes.STRING], '007')).toEqual({ k0: '007' });
    expect(values([AdminForthDataTypes.INTEGER, AdminForthDataTypes.DECIMAL, AdminForthDataTypes.FLOAT], '2104548604266761968~12345678901234567.25~1.5'))
      .toEqual({ k0: '2104548604266761968', k1: '12345678901234567.25', k2: 1.5 });
  });
});

describe('createRecord', () => {
  const refusals = {
    Postgres: (column: string) => Object.assign(new Error('null value violates not-null constraint'), { column }),
    MySQL: (name: string) => new Error(`Column '${name}' cannot be null`),
    SQLite: (name: string) => new Error(`NOT NULL constraint failed: item.${name}`),
    DuckDB: (name: string) => new Error(`Constraint Error: NOT NULL constraint failed: item."${name}"`),
  };
  const dataSourceColumns = [
    { name: 'id', primaryKey: true }, { name: 'day', default: "'2020-02-02'" }, { name: 'unit price', default: '7' },
    { name: 'until', default: "'2030-01-01'" }, { name: 'title', default: null },
  ];
  const resource = { columns: dataSourceColumns, dataSourceColumns } as any;

  const create = async (record: any, refusal: (name: string) => Error, notNull: string[]) => {
    const inserts: any[] = [];
    const connector = new Connector();
    connector.createRecordOriginalValues = async ({ record }: any) => {
      inserts.push({ ...record });
      const refused = notNull.find((name) => record[name] === null);
      if (refused) {
        throw refusal(refused);
      }
      return record.id;
    };
    connector.getRecordByPrimaryKey = async () => inserts.at(-1);
    const result = await connector.createRecord({ resource, record, adminUser: null as any }).catch((e) => e);
    return { inserts, result };
  };

  it('takes undefined, which a hook copied from a missing value, as null', async () => {
    expect((await create({ id: 'a', day: undefined, until: undefined }, refusals.SQLite, ['day'])).inserts).toEqual([
      { id: 'a', day: null, until: null },
      { id: 'a', until: null },
    ]);
  });

  it.each(Object.entries(refusals))('%s: a null that a NOT NULL column refuses gives way to the default, other nulls stay', async (_db, refusal) => {
    const { inserts } = await create({ id: 'a', day: null, 'unit price': null, until: null }, refusal, ['day', 'unit price']);

    expect(inserts).toEqual([
      { id: 'a', day: null, 'unit price': null, until: null },
      { id: 'a', 'unit price': null, until: null },
      { id: 'a', until: null },
    ]);
    expect((await create({ day: null }, refusal, ['day'])).inserts).toEqual([{ day: null }, {}]);
  });

  it.each(Object.entries(refusals))('%s: the error stays when the column has no default or is a primary key', async (_db, refusal) => {
    expect((await create({ id: 'a', title: null }, refusal, ['title'])).result).toEqual(refusal('title'));
    expect((await create({ id: null, day: '2026-12-24' }, refusal, ['id'])).result).toEqual({ ok: false, error: "Column 'id' is required" });
  });
});

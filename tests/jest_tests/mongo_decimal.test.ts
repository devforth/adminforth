import { AdminForthDataTypes, Filters } from '../../adminforth/index.js';
// the driver returns this class, the one of the bson package is another copy
import { Decimal128 } from '../../connectors/adminforth-connector-mongo/node_modules/mongodb/lib/index.js';
import MongoConnector from '../../connectors/adminforth-connector-mongo/index.js';

describe('MongoConnector DECIMAL', () => {
  const connector: any = new MongoConnector();
  const price = { name: 'price', type: AdminForthDataTypes.DECIMAL } as any;
  const resource = { resourceId: 'cars', columns: [price], dataSourceColumns: [price] } as any;
  const decimal = (text: string) => Decimal128.fromString(text);

  const queryOf = (filter: any) => {
    const { ok, error, normalizedFilters } = connector.validateAndNormalizeFilters(filter, resource);
    expect({ ok, error }).toEqual({ ok: true, error: '' });
    return connector.getFilterQuery(resource, normalizedFilters);
  };

  it.each([['100', '100'], [100.5, '100.5'], ['0.1234567890123456789', '0.1234567890123456789']])('saves %s as a number of MongoDB', (value, text) => {
    expect(connector.validateAndSetFieldValue(price, value)).toEqual(decimal(text));
  });

  it('saves an empty value as null and more than 34 digits as text', () => {
    expect(connector.validateAndSetFieldValue(price, '')).toBeNull();
    expect(connector.validateAndSetFieldValue(price, '1'.repeat(35))).toBe('1'.repeat(35));
  });

  it.each(['100', '100.50', '0.00000012', '-0.000000015', '1000000'])('reads %s back as it was saved', (text) => {
    expect(connector.getFieldValue(price, connector.validateAndSetFieldValue(price, text))).toBe(text);
  });

  it('reads values stored by other programs', () => {
    expect(connector.getFieldValue(price, decimal('0.00000012'))).toBe('0.00000012');
    expect(connector.getFieldValue(price, '100.50')).toBe('100.50');
    expect(connector.getFieldValue(price, 'NONE')).toBe('NONE');
    expect(connector.getFieldValue(price, 0.1)).toBe('0.1');
    expect(connector.getFieldValue(price, null)).toBeNull();
  });

  // 0.1 stored as a double is a bit more than 0.1 stored as Decimal128
  it.each([['EQ', '$eq'], ['GTE', '$gte'], ['LTE', '$lte']])('%s finds a value stored as Decimal128 or as a double', (filter, operator) => {
    expect(queryOf((Filters as any)[filter]('price', '0.1'))).toEqual({
      $or: [{ price: { [operator]: decimal('0.1') } }, { price: { [operator]: 0.1 } }],
    });
  });

  it.each([['NEQ', '$ne'], ['GT', '$gt'], ['LT', '$lt']])('%s leaves out both forms of the value', (filter, operator) => {
    expect(queryOf((Filters as any)[filter]('price', '0.1'))).toEqual({
      $and: [{ price: { [operator]: decimal('0.1') } }, { price: { [operator]: 0.1 } }],
    });
  });

  it('takes lists of values', () => {
    expect(queryOf(Filters.IN('price', ['0.1', '2']))).toEqual({
      $or: [{ price: { $in: [decimal('0.1'), decimal('2')] } }, { price: { $in: [0.1, 2] } }],
    });
    expect(queryOf(Filters.NOT_IN('price', ['0.1']))).toEqual({
      $and: [{ price: { $nin: [decimal('0.1')] } }, { price: { $nin: [0.1] } }],
    });
  });

  it('does not take an empty value for zero', () => {
    expect(queryOf(Filters.EQ('price', null))).toEqual({ $or: [{ price: { $eq: null } }, { price: { $eq: null } }] });
  });
});

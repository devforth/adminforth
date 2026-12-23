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

  it('stores an emptied field as null, a database refuses an empty text for these types', () => {
    const connector = new Connector();

    for (const type of [AdminForthDataTypes.JSON, AdminForthDataTypes.DATE, AdminForthDataTypes.TIME]) {
      expect(connector.validateAndSetFieldValue({ name: 'field', type } as any, '')).toBeNull();
    }
  });
});

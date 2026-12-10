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
});

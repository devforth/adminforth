import AdminForthBaseConnector from '../../adminforth/dataConnectors/baseConnector.js';
import { resolvePolymorphicReferences } from '../../adminforth/modules/polymorphicReferences.js';

const UUID = 'a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11';

class Connector extends AdminForthBaseConnector {
  setFieldValue(_field: any, value: any) { return value; }
  // like a real database, an error when the value has another type than the key
  async getData({ resource, filters }: any): Promise<any> {
    const [key] = resource.columns;
    const { value } = filters.subFilters[0];
    this.validateAndSetFieldValue(key, value);
    if (resource.failure) throw resource.failure;
    if (resource.accepts && !resource.accepts.test(value)) throw Object.assign(new Error('invalid input syntax'), { code: '22P02' });
    return { data: String(resource.row.id) === String(value) ? [resource.row] : [] };
  }
}

const target = (resourceId: string, type: string, id: any, accepts?: RegExp) => ({
  resourceId, dataSource: 'main', columns: [{ name: 'id', primaryKey: true, type }], row: { id }, accepts,
});
const cars = target('cars', 'integer', 1);
// Postgres columns of these types are strings for AdminForth, so only the database refuses the value
const people = target('people', 'string', UUID, /^[0-9a-f-]{36}$/);
const chats = target('chats', 'string', '380501234567', /^\d+$/);

const resolve = async (id: any, targets: any[]) => {
  const record: any = { ref: id };
  await resolvePolymorphicReferences(
    {
      columns: [{
        name: 'ref',
        foreignResource: {
          polymorphicOn: 'kind',
          polymorphicResources: targets.map(({ resourceId }) => ({ resourceId, whenValue: resourceId })),
        },
      }],
    } as any,
    record,
    { config: { resources: targets }, connectors: { main: new Connector() } } as any,
  );
  return record.kind;
};

it.each([
  ['1', [cars, chats, people], 'cars'],
  ['1', [people, chats, cars], 'cars'],
  [UUID, [cars, chats, people], 'people'],
  [UUID, [people, chats, cars], 'people'],
  ['380501234567', [people, cars, chats], 'chats'],
  ['nope', [people, cars, chats], undefined],
])('finds the target of %s when the targets have different key types', async (id, targets, expected) => {
  expect(await resolve(id, targets)).toBe(expected);
});

it('does not hide other database errors', async () => {
  const broken = { ...people, failure: Object.assign(new Error('connection refused'), { code: 'ECONNREFUSED' }) };
  await expect(resolve(UUID, [cars, broken])).rejects.toThrow('connection refused');
});

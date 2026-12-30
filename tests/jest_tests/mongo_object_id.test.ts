import { jest } from '@jest/globals';
import { AdminForthDataTypes, Filters } from '../../adminforth/index.js';
// the driver returns this class, the one of the bson package is another copy
import { Decimal128, ObjectId } from '../../connectors/adminforth-connector-mongo/node_modules/mongodb/lib/index.js';
import MongoConnector from '../../connectors/adminforth-connector-mongo/index.js';

describe('MongoConnector ObjectId', () => {
  const hex = '6b34ff92a84c945ccec6db18';
  const objectId = new ObjectId(hex);

  const resourceWithKey = (type: AdminForthDataTypes) => {
    const columns = [{ name: '_id', type, primaryKey: true }, { name: 'owner_id', type: AdminForthDataTypes.STRING }];
    return { resourceId: 'cars', table: 'cars', columns, dataSourceColumns: columns } as any;
  };
  const resource = resourceWithKey(AdminForthDataTypes.STRING);

  // a collection with one record, like MongoDB it never takes the text of an ObjectId for the ObjectId
  const connectorWith = (stored: any) => {
    const isStored = (id: any) => id?._bsontype === stored._bsontype && String(id) === String(stored);
    const connector: any = new MongoConnector();
    const collection = {
      updateOne: jest.fn(async ({ _id }: any) => ({ matchedCount: Number(isStored(_id)) })),
      deleteOne: async ({ _id }: any) => ({ deletedCount: Number(isStored(_id)) }),
      deleteMany: async ({ _id }: any) => ({ deletedCount: _id.$in.filter(isStored).length }),
      find: () => ({ sort: () => ({ limit: () => ({ toArray: async () => [{ _id: stored }] }) }) }),
    };
    connector.client = { db: () => ({ collection: () => collection }) };
    return { connector, collection };
  };

  const queryOf = (filter: any) => {
    const connector: any = new MongoConnector();
    const { ok, error, normalizedFilters } = connector.validateAndNormalizeFilters(filter, resource);
    expect({ ok, error }).toEqual({ ok: true, error: '' });
    return connector.getFilterQuery(resource, normalizedFilters);
  };

  // the show page, edit and delete find the record with eq, bulk actions with in, a reference to another record is found the same way
  it.each(['_id', 'owner_id'])('eq and in find %s stored as ObjectId or as text', (field) => {
    expect(queryOf(Filters.EQ(field, hex))).toEqual({ $or: [{ [field]: { $eq: hex } }, { [field]: { $in: [objectId] } }] });
    expect(queryOf(Filters.IN(field, [hex, 'plain']))).toEqual({ $or: [{ [field]: { $in: [hex, 'plain'] } }, { [field]: { $in: [objectId] } }] });
  });

  it('ne and nin leave out both forms', () => {
    expect(queryOf(Filters.NEQ('_id', hex))).toEqual({ $and: [{ _id: { $ne: hex } }, { $nor: [{ _id: { $in: [objectId] } }] }] });
    expect(queryOf(Filters.NOT_IN('_id', [hex]))).toEqual({ $and: [{ _id: { $nin: [hex] } }, { $nor: [{ _id: { $in: [objectId] } }] }] });
  });

  it('leaves other values as they are', () => {
    expect(queryOf(Filters.EQ('_id', 'plain'))).toEqual({ _id: { $eq: 'plain' } });
    expect(queryOf(Filters.EQ('_id', objectId))).toEqual({ _id: { $eq: objectId } });
    expect(queryOf(Filters.LIKE('_id', hex))).toEqual({ _id: { $regex: hex } });
  });

  it.each([['ObjectId', objectId], ['text', hex]])('updates and deletes a record with %s as key', async (_, stored) => {
    const { connector, collection } = connectorWith(stored);
    await connector.updateRecordOriginalValues({ resource, recordId: hex, newValues: { owner_id: 'a' } });
    expect(await collection.updateOne.mock.results.at(-1)!.value).toEqual({ matchedCount: 1 });
    expect(await connector.deleteRecord({ resource, recordId: hex })).toBe(true);
    expect(await connector.deleteMany({ resource, recordIds: [hex] })).toBe(1);
  });

  it('does not take a decimal key of 24 digits for an ObjectId', async () => {
    const digits = '123456789012345678901234';
    const { connector, collection } = connectorWith(Decimal128.fromString(digits));
    await connector.updateRecordOriginalValues({ resource: resourceWithKey(AdminForthDataTypes.DECIMAL), recordId: digits, newValues: {} });
    expect(collection.updateOne).toHaveBeenCalledTimes(1);
  });

  // the audit log and other plugins save the key in their own tables, which can be in another database
  it('returns the key as text and keeps ObjectId in other columns', () => {
    const connector: any = new MongoConnector();
    const [key, owner] = resource.columns;
    expect(connector.getFieldValue(key, objectId)).toBe(hex);
    expect(connector.getFieldValue(owner, objectId)).toBe(objectId);
  });

  it('discovers ObjectId as a string', async () => {
    const { connector } = connectorWith(objectId);
    expect(await connector.getAllColumnsInTable('cars')).toEqual([
      expect.objectContaining({ name: '_id', type: AdminForthDataTypes.STRING, isPrimaryKey: true }),
    ]);
  });
});

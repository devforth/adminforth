import { agent, closeApplication } from './testApp';

// JSON numbers lose digits past 2^53, so record ids are taken only as strings
const MISSING_RECORD_ID = '2104548604266761968';

const recordIdRequests: [string, (recordId: unknown) => object][] = [
  ['/update_record', (recordId) => ({ resourceId: 'cars_sl', recordId, record: {} })],
  ['/delete_record', (primaryKey) => ({ resourceId: 'cars_sl', primaryKey })],
  ['/start_custom_action', (recordId) => ({ resourceId: 'cars_sl', actionId: 'approve', recordId })],
  ['/start_custom_bulk_action', (recordId) => ({ resourceId: 'cars_sl', actionId: 'approve', recordIds: [recordId] })],
];

let authCookie: string;

beforeAll(async () => {
  const res = await agent
    .post('/adminapi/v1/login')
    .send({ username: 'adminforth', password: 'adminforth' });
  expect(res.status).toEqual(200);
  authCookie = res.headers['set-cookie']?.[0]?.split(';')[0];
});

afterAll(closeApplication);

describe.each(recordIdRequests)('%s', (path, body) => {
  it('rejects a record id sent as a number with 400', async () => {
    const res = await agent.set('Cookie', authCookie).post(`/adminapi/v1${path}`).send(body(42));

    expect(res.status).toEqual(400);
    expect(res.body.error).toEqual('Request body validation failed');
  });

  it('takes a record id sent as a string', async () => {
    const res = await agent.set('Cookie', authCookie).post(`/adminapi/v1${path}`).send(body(MISSING_RECORD_ID));

    expect(res.status).toEqual(200);
    expect(res.body.error).toMatch(/not found/);
  });
});

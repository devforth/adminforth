import { jest } from '@jest/globals';
import SocketBroker from '../../adminforth/modules/socketBroker';
import AdminForthBaseConnector from '../../adminforth/dataConnectors/baseConnector';
import { WebSocketClient } from '../../adminforth/servers/common';

const TOPIC = '/showPage/adminuser/user-1';
const columns = [
  { name: 'id', primaryKey: true },
  { name: 'email' },
  { name: 'secret2fa', backendOnly: true },
];
const resource = { resourceId: 'adminuser', dataSource: 'main', columns, dataSourceColumns: columns, options: { allowedActions: { show: true } } };

class TestConnector extends AdminForthBaseConnector {
  async getRecordByPrimaryKey() { return { id: 'user-1' }; }
  async updateRecordOriginalValues() {}
  setFieldValue(_field: any, value: any) { return value; }
}

async function subscribe(pk: string) {
  const user = { pk, dbUser: { id: pk } };
  const sent: any[] = [];
  let onMessage!: (message: string) => Promise<void>;
  broker.registerWsClient(new WebSocketClient({
    id: pk, adminUser: user,
    authorize: async () => ({ status: 'ok', adminUser: user }),
    send: (message: string) => sent.push(JSON.parse(message)),
    close: () => {},
    onMessage: (handler: typeof onMessage) => { onMessage = handler; },
    onClose: () => {},
  }));
  await onMessage(JSON.stringify({ type: 'subscribe', topic: TOPIC }));
  return () => sent.filter((message) => message.type === 'message').map((message) => message.data);
}

let broker: SocketBroker;
const connector = new TestConnector();

beforeEach(() => {
  broker = new SocketBroker({ config: { auth: {} } } as any);
  jest.spyOn(broker, 'startChecker').mockImplementation(async () => {});
  (global as any).adminforth = {
    websocket: broker,
    connectors: { main: connector },
    // stands for asUser(): alice sees the record without its backendOnly column, the row scope hides it from bob
    resource: () => ({
      asUser: (adminUser: any) => ({
        get: async () => adminUser.pk === 'alice' ? { id: 'user-1', email: 'new@example.com' } : null,
      }),
    }),
  };
});

it('pushes to a subscriber only the updated fields of the record as that user reads it', async () => {
  const received = await subscribe('alice');

  await connector.updateRecord({ resource: resource as any, recordId: 'user-1', newValues: { email: 'new@example.com', secret2fa: 'JBSWY3DP' } });

  expect(received()).toEqual([{ resourceId: 'adminuser', recordId: 'user-1', updates: { email: 'new@example.com' } }]);
});

it('pushes nothing to a subscriber who can not read the record', async () => {
  const received = await subscribe('bob');

  await connector.updateRecord({ resource: resource as any, recordId: 'user-1', newValues: { email: 'new@example.com' } });

  expect(received()).toEqual([]);
});

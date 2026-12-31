import { jest } from '@jest/globals';
import AdminForthRestAPI from '../../adminforth/modules/restApi.js';

function setup({ visibleCount, action }: { visibleCount: number | ((filter: any) => number), action: any }) {
  const endpoints: Record<string, any> = {};
  const resource = {
    resourceId: 'items',
    dataSource: 'main',
    columns: [{ name: 'id', primaryKey: true, showIn: {} }],
    options: { allowedActions: {}, bulkActions: [], pageInjections: {}, actions: [{ id: 'act', name: 'Act', ...action }] },
  };
  const adminforth = {
    config: { auth: { rateLimit: [] }, resources: [resource] },
    activatedPlugins: [],
    statuses: { dbDiscover: 'done' },
    connectors: {
      main: {
        getRecordByPrimaryKey: async (_resource: any, id: string) => ({ id, secret: 'hidden' }),
        getPrimaryKeyFilters: (_resource: any, id: string) => [{ field: 'id', operator: 'eq', value: id }],
      },
    },
    // stands for asUser(): the ACL and the row scope decide how many of the records the user can list
    resource: () => ({ asUser: () => ({ count: async (filter: any) => typeof visibleCount === 'function' ? visibleCount(filter) : visibleCount }) }),
  } as any;
  new AdminForthRestAPI(adminforth).registerEndpoints({
    endpoint: (endpoint: any) => { endpoints[endpoint.path] = endpoint; },
  } as any);
  return (path: string, body: any) => endpoints[path].handler({
    body, adminUser: {}, query: {}, headers: {}, cookies: [], requestUrl: '', response: {}, tr: async (message: string) => message,
  });
}

it('runs no action on a record the user can not list', async () => {
  const action = { action: jest.fn(async () => ({ ok: true })) };
  const call = setup({ visibleCount: 0, action });

  const result = await call('/start_custom_action', { resourceId: 'items', actionId: 'act', recordId: 'item-1' });

  expect(result).toEqual({ error: 'Record with item-1 not found' });
  expect(action.action).not.toHaveBeenCalled();
});

it('answers a url action with where to go, without the record which holds backendOnly columns', async () => {
  const action = { url: jest.fn(({ record }) => `/items/${record.id}`) };
  const call = setup({ visibleCount: 1, action });

  const result = await call('/start_custom_action', { resourceId: 'items', actionId: 'act', recordId: 'item-1' });

  expect(result).toEqual({ actionId: 'act', recordId: 'item-1', resourceId: 'items', redirectUrl: '/items/item-1' });
  // the url callback is server-side config, it still gets the full row
  expect(action.url).toHaveBeenCalledWith(expect.objectContaining({ record: { id: 'item-1', secret: 'hidden' } }));
});

it('answers with an error when the action has only a bulkHandler', async () => {
  const action = { bulkHandler: jest.fn(async () => ({ ok: true })) };
  const call = setup({ visibleCount: 1, action });

  const result = await call('/start_custom_action', { resourceId: 'items', actionId: 'act', recordId: 'item-1' });

  expect(result.error).toContain('start_custom_bulk_action');
  expect(action.bulkHandler).not.toHaveBeenCalled();
});

it('runs no bulk action when one of the records is outside the user scope', async () => {
  const action = { bulkHandler: jest.fn(async () => ({ ok: true })) };
  const call = setup({ visibleCount: 1, action });

  const result = await call('/start_custom_bulk_action', { resourceId: 'items', actionId: 'act', recordIds: ['item-1', 'item-2'] });

  expect(result).toEqual({ error: 'Some of the selected records were not found' });
  expect(action.bulkHandler).not.toHaveBeenCalled();
});

it('runs a bulk action on records the user can list', async () => {
  const action = { bulkHandler: jest.fn(async () => ({ ok: true })) };
  const call = setup({ visibleCount: 2, action });

  const result = await call('/start_custom_bulk_action', { resourceId: 'items', actionId: 'act', recordIds: ['item-1', 'item-2'] });

  expect(result).toMatchObject({ ok: true });
  expect(action.bulkHandler).toHaveBeenCalledWith(expect.objectContaining({ recordIds: ['item-1', 'item-2'] }));
});

it('answers the resource when allowed of an action throws, and refuses only this action', async () => {
  const action = { allowed: async ({ adminUser }: any) => adminUser.dbUser.level > 1, action: jest.fn() };
  const call = setup({ visibleCount: 1, action });

  expect((await call('/get_resource', { resourceId: 'items' })).resource.options.actions[0]).toMatchObject({ id: 'act', allowed: false });
  await expect(call('/start_custom_action', { resourceId: 'items', actionId: 'act', recordId: 'item-1' })).rejects.toThrow();
  expect(action.action).not.toHaveBeenCalled();
});

it('refuses an action when allowed answers with a text', async () => {
  const action = { allowed: async () => 'Only superadmins can', action: jest.fn(), bulkHandler: jest.fn() };
  const call = setup({ visibleCount: 1, action });

  expect(await call('/start_custom_action', { resourceId: 'items', actionId: 'act', recordId: 'item-1' })).toEqual({ error: 'Only superadmins can' });
  expect(await call('/start_custom_bulk_action', { resourceId: 'items', actionId: 'act', recordIds: ['item-1'] })).toEqual({ error: 'Only superadmins can' });
  expect(action.action).not.toHaveBeenCalled();
  expect(action.bulkHandler).not.toHaveBeenCalled();
  expect((await call('/get_resource', { resourceId: 'items' })).resource.options.actions[0].allowed).toBe(false);
});

it('takes a boolean as allowed', async () => {
  const action = { allowed: false, action: jest.fn(), bulkHandler: jest.fn() };
  const call = setup({ visibleCount: 1, action });

  expect(await call('/start_custom_action', { resourceId: 'items', actionId: 'act', recordId: 'item-1' })).toEqual({ error: 'Action "{actionId}" not allowed' });
  expect(await call('/start_custom_bulk_action', { resourceId: 'items', actionId: 'act', recordIds: ['item-1'] })).toEqual({ error: 'Action "{actionId}" not allowed' });
  expect(action.action).not.toHaveBeenCalled();
  expect(action.bulkHandler).not.toHaveBeenCalled();
});

it('answers a failed action with an error', async () => {
  const call = setup({ visibleCount: 1, action: { action: async () => ({ ok: false, message: 'Card is expired' }) } });

  const result = await call('/start_custom_action', { resourceId: 'items', actionId: 'act', recordId: 'item-1' });

  expect(result).toMatchObject({ ok: false, error: 'Card is expired' });
});

it.each([
  ['nothing', undefined, { ok: true }],
  ['a truthy ok', { ok: 1 }, { ok: true }],
  ['a library error', { ok: false, error: { message: 'Card is expired' } }, { ok: false, error: 'Card is expired' }],
  ['a text error without ok', { error: 'Card is expired' }, { ok: false, error: 'Card is expired' }],
])('turns %s returned by an action into a valid answer', async (_name, returned, expected) => {
  const call = setup({ visibleCount: 1, action: { action: async () => returned, bulkHandler: async () => returned } });

  expect(await call('/start_custom_action', { resourceId: 'items', actionId: 'act', recordId: 'item-1' })).toEqual({ actionId: 'act', resourceId: 'items', recordId: 'item-1', ...expected });
  expect(await call('/start_custom_bulk_action', { resourceId: 'items', actionId: 'act', recordIds: ['item-1'] })).toEqual({ actionId: 'act', resourceId: 'items', recordIds: ['item-1'], ...expected });
});

it('takes no internal adminforth_ marks from the request', async () => {
  const action = { action: jest.fn(async () => ({ ok: true })) };
  const call = setup({ visibleCount: 1, action });

  await call('/start_custom_action', { resourceId: 'items', actionId: 'act', recordId: 'item-1', extra: { adminforth_mark: true, mine: 1 } });

  expect(action.action).toHaveBeenCalledWith(expect.objectContaining({ extra: { mine: 1, cookies: [], headers: {} } }));
});

it('checks a large selection in chunks and still finds one record outside the user scope', async () => {
  const chunks: number[] = [];
  const listed = (hiddenId: string) => (filter: any) => {
    const ids = filter.subFilters[0].value;
    chunks.push(ids.length);
    return ids.filter((id: string) => id !== hiddenId).length;
  };
  const recordIds = Array.from({ length: 1001 }, (_, i) => `item-${i}`);
  const action = { bulkHandler: jest.fn(async () => ({ ok: true })) };
  const body = { resourceId: 'items', actionId: 'act', recordIds };

  await expect(setup({ visibleCount: listed('item-1000'), action })('/start_custom_bulk_action', body))
    .resolves.toEqual({ error: 'Some of the selected records were not found' });
  expect(action.bulkHandler).not.toHaveBeenCalled();
  expect(chunks).toEqual([500, 500, 1]);

  await expect(setup({ visibleCount: listed('none'), action })('/start_custom_bulk_action', body)).resolves.toMatchObject({ ok: true });
});

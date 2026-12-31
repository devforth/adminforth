import AdminForth from '../../adminforth/index.js';
import ConfigValidator from '../../adminforth/modules/configValidator.js';
import OperationalResource from '../../adminforth/modules/operationalResource.js';
import UserScopedResource from '../../adminforth/modules/userScopedResource.js';
import { cascadeChildrenDelete } from '../../adminforth/modules/utils.js';

function setup(parentBeforeSave: (params: any) => Promise<{ ok: boolean; error?: string }>) {
  const events: string[] = [];
  const deletedIds = new Set<string>();
  let scopedDeleteCalls = 0;
  const parent = {
    resourceId: 'parents',
    dataSource: 'main',
    columns: [{ name: 'id', primaryKey: true }],
    options: { allowedActions: { delete: true } },
    hooks: {
      delete: {
        beforeSave: [async (params: any) => {
          events.push('parent-before');
          return parentBeforeSave(params);
        }],
        afterSave: [async () => {
          events.push('parent-after');
          return { ok: true };
        }],
      },
    },
  } as any;
  parent.dataSourceColumns = parent.columns;
  const child = {
    resourceId: 'children',
    dataSource: 'main',
    columns: [
      { name: 'id', primaryKey: true },
      { name: 'parent_id', foreignResource: { resourceId: 'parents', onDelete: 'cascade' } },
    ],
    options: { allowedActions: { delete: true } },
    hooks: {
      delete: {
        beforeSave: [async () => {
          events.push('child-before');
          return { ok: true };
        }],
        afterSave: [async () => {
          events.push('child-after');
          return { ok: true };
        }],
      },
    },
  } as any;
  child.dataSourceColumns = child.columns;
  const admin = Object.create(AdminForth.prototype) as any;
  admin.config = { resources: [parent, child] };
  admin.statuses = { dbDiscover: 'done' };
  admin.warnedDeprecatedResourceMutations = new Set();
  const connector = {
    validateAndNormalizeInputFilters: (filters: any) => filters,
    getRecordByPrimaryKey: async (resource: any, recordId: string) => {
      if (deletedIds.has(recordId)) return null;
      return resource.resourceId === 'parents' ? { id: 'p1' } : { id: 'c1', parent_id: 'p1' };
    },
    getData: async ({ resource }: any) => {
      if (resource.resourceId === 'children') {
        events.push('child-list');
        return { data: [{ id: 'c1', parent_id: 'p1' }], total: 1 };
      }
      return { data: [{ id: 'p1' }], total: 1 };
    },
    deleteRecord: async ({ resource, recordId }: any) => {
      deletedIds.add(recordId);
      events.push(resource.resourceId === 'parents' ? 'parent-delete' : 'child-delete');
      return true;
    },
  };
  admin.connectors = { main: connector };
  const executors = {
    create: (params: any) => admin.executeCreateResourceRecord(params),
    update: (params: any) => admin.executeUpdateResourceRecord(params),
    delete: (params: any, cascadeChildren?: boolean) => {
      scopedDeleteCalls += 1;
      return admin.executeDeleteResourceRecord(params, cascadeChildren);
    },
  };
  const operationalResource = (resource: any) => new OperationalResource(
    connector as any,
    resource,
    (data, adminUser, options) => new UserScopedResource(data, admin, executors, adminUser, options),
  );
  admin.operationalResources = {
    parents: operationalResource(parent),
    children: operationalResource(child),
  };
  const actions = new ConfigValidator(admin, {} as any).createBuiltInBulkActions(parent);
  const deleteChecked = actions[actions.length - 1];

  return {
    events,
    parent,
    scopedDeleteCalls: () => scopedDeleteCalls,
    deleteChecked: (extra: any = { body: {} }, selectedIds = ['p1']) => deleteChecked.action({
      selectedIds,
      adminUser: {} as any,
      extra,
    } as any),
  };
}

describe('default bulk delete', () => {
  it('does not cascade when the parent beforeSave hook vetoes deletion', async () => {
    const { events, scopedDeleteCalls, deleteChecked } = setup(async () => ({ ok: false, error: 'blocked' }));

    await expect(deleteChecked()).resolves.toMatchObject({ ok: false, error: 'blocked' });
    expect(scopedDeleteCalls()).toBe(1);
    expect(events).toEqual(['parent-before']);
  });

  it('runs the parent veto hook before cascading and deletes each record once', async () => {
    const { events, scopedDeleteCalls, deleteChecked } = setup(async () => ({ ok: true }));

    await expect(deleteChecked()).resolves.toMatchObject({ ok: true });
    expect(scopedDeleteCalls()).toBe(1);
    expect(events).toEqual([
      'parent-before',
      'child-list',
      'child-before',
      'child-delete',
      'child-after',
      'parent-delete',
      'parent-after',
    ]);
  });

  it('stops at the first beforeSave veto, same as a single delete', async () => {
    const { events, parent, deleteChecked } = setup(async () => ({ ok: false, error: 'blocked' }));
    parent.hooks.delete.beforeSave.push(async () => {
      events.push('parent-before-second');
      return { ok: true };
    });

    await expect(deleteChecked()).resolves.toMatchObject({ ok: false, error: 'blocked' });
    expect(events).toEqual(['parent-before']);
  });

  it('reports an afterSave error, same as a single delete', async () => {
    const { events, parent, deleteChecked } = setup(async () => ({ ok: true }));
    parent.hooks.delete.afterSave[0] = async () => {
      events.push('parent-after');
      return { ok: false, error: 'after failed' };
    };
    parent.hooks.delete.afterSave.push(async () => {
      events.push('parent-after-second');
      return { ok: true };
    });

    await expect(deleteChecked()).resolves.toMatchObject({ ok: false, error: 'after failed' });
    expect(events).toContain('parent-delete');
    expect(events).not.toContain('parent-after-second');
  });

  it('reports how many records were deleted and every reason when some are refused', async () => {
    const reasons: Record<string, string> = { p2: 'paid', p3: 'locked', p4: 'paid' };
    const { events, deleteChecked } = setup(async ({ recordId }) => (
      reasons[recordId] ? { ok: false, error: reasons[recordId] } : { ok: true }
    ));

    await expect(deleteChecked(undefined, ['p1', 'p2', 'p3', 'p4'])).resolves.toEqual({
      ok: false,
      error: 'Deleted 1 of 4. Errors: paid; locked',
    });
    expect(events.filter((event) => event === 'parent-delete')).toHaveLength(1);
  });

  it('counts records whose afterSave hook failed and shows at most three reasons', async () => {
    const { parent, deleteChecked } = setup(async () => ({ ok: true }));
    parent.hooks.delete.afterSave = [async ({ recordId }: any) => { throw `no mail for ${recordId}`; }];

    await expect(deleteChecked(undefined, ['p1', 'p2', 'p3', 'p4', 'p5'])).resolves.toEqual({
      ok: false,
      error: 'Deleted 5 of 5. Errors: no mail for p1; no mail for p2; no mail for p3; and 2 more',
    });
  });

  it('passes bulk request context to the row-scope hook using a list-shaped body', async () => {
    const { parent, deleteChecked } = setup(async () => ({ ok: true }));
    let hookPayload: any;
    parent.hooks.list = {
      beforeDatasourceRequest: [async (payload: any) => {
        hookPayload = payload;
        return { ok: true };
      }],
    };
    const requestBody = { resourceId: 'parents', actionId: 'delete', recordIds: ['p1'] };

    await expect(deleteChecked({
      body: requestBody,
      query: {},
      headers: { 'x-tenant': 't1' },
      cookies: [],
      requestUrl: '/start_bulk_action',
      response: {},
    })).resolves.toMatchObject({ ok: true });

    expect(hookPayload.extra.headers).toEqual({ 'x-tenant': 't1' });
    expect(hookPayload.extra.body).toBe(hookPayload.query);
    expect(hookPayload.extra.body).not.toBe(requestBody);
  });
});

it('keeps the legacy four-argument cascade helper hook-aware', async () => {
  const parent = {
    resourceId: 'parents',
    columns: [{ name: 'id', primaryKey: true }],
  } as any;
  const child = {
    resourceId: 'children',
    columns: [
      { name: 'id', primaryKey: true },
      { name: 'parent_id', foreignResource: { resourceId: 'parents', onDelete: 'cascade' } },
    ],
  } as any;
  const deleted: any[] = [];
  const adminforth = {
    config: { resources: [parent, child] },
    resource: () => ({ list: async () => [{ id: 'c1', parent_id: 'p1' }] }),
    deleteResourceRecord: async (params: any) => {
      deleted.push(params);
      return { error: null };
    },
  } as any;

  await expect(cascadeChildrenDelete(
    parent,
    'p1',
    { adminUser: { id: 'admin' } },
    adminforth,
  )).resolves.toEqual({ error: null });

  expect(deleted).toHaveLength(1);
  expect(deleted[0]).toMatchObject({ resource: child, recordId: 'c1' });
});

it('stops the cascade on a foreign key cycle', async () => {
  const nodes = {
    resourceId: 'nodes',
    columns: [
      { name: 'id', primaryKey: true },
      { name: 'parent_id', foreignResource: { resourceId: 'nodes', onDelete: 'cascade' } },
    ],
  } as any;
  // 1 and 2 are each other's parent, 3 hangs below the cycle
  const rows = [{ id: 1, parent_id: 2 }, { id: 2, parent_id: 1 }, { id: 3, parent_id: 2 }];
  const deleted: any[] = [];
  let lists = 0;
  const adminforth = {
    config: { resources: [nodes] },
    resource: () => ({
      list: async ({ field, value }: any) => {
        if (++lists > 20) throw new Error('cascade does not stop');
        return rows.filter((row) => !deleted.includes(row.id) && String(row[field]) === String(value));
      },
    }),
  } as any;

  await expect(cascadeChildrenDelete(nodes, '1', { adminUser: {} }, adminforth, async ({ recordId }) => {
    deleted.push(recordId);
    return {};
  })).resolves.toEqual({ error: null });
  expect(deleted).toEqual([3, 2]);
});

it('applies onDelete of every foreign key that points to the parent', async () => {
  const parent = { resourceId: 'parents', columns: [{ name: 'id', primaryKey: true }] } as any;
  const child = {
    resourceId: 'children',
    columns: [
      { name: 'id', primaryKey: true },
      { name: 'owner_id', foreignResource: { resourceId: 'parents' } },
      { name: 'parent_id', foreignResource: { resourceId: 'parents', onDelete: 'cascade' } },
    ],
  } as any;
  const rows = [{ id: 'c1', owner_id: 'p1', parent_id: 'p2' }, { id: 'c2', owner_id: 'p2', parent_id: 'p1' }];
  const deleted: any[] = [];
  const adminforth = {
    config: { resources: [parent, child] },
    resource: () => ({ list: async ({ field, value }: any) => rows.filter((row) => row[field] === value) }),
  } as any;

  await expect(cascadeChildrenDelete(parent, 'p1', { adminUser: {} }, adminforth, async ({ recordId }) => {
    deleted.push(recordId);
    return {};
  })).resolves.toEqual({ error: null });
  expect(deleted).toEqual(['c2']);
});

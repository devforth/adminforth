import AdminForthRestAPI from '../../adminforth/modules/restApi.js';

const shownEverywhere = { list: true, show: true, edit: true, create: true, filter: true };

async function getColumns(columns: any[]): Promise<Record<string, any>> {
  const endpoints: Record<string, any> = {};
  const resource = {
    resourceId: 'items',
    label: 'Items',
    columns: columns.map((column) => ({ label: column.name, showIn: shownEverywhere, ...column })),
    options: { allowedActions: {}, bulkActions: [], pageInjections: {} },
  };
  new AdminForthRestAPI({
    config: { auth: { rateLimit: [] }, resources: [resource] },
    statuses: { dbDiscover: 'done' },
    activatedPlugins: [],
  } as any).registerEndpoints({ endpoint: (endpoint: any) => { endpoints[endpoint.path] = endpoint; } } as any);

  const response = await endpoints['/get_resource'].handler({
    body: { resourceId: 'items' }, adminUser: { dbUser: { role: 'helper' } }, tr: async (text: string) => text,
  });
  return Object.fromEntries(response.resource.columns.map((column) => [column.name, column]));
}

it('hides a backendOnly column from the pages which can not use it', async () => {
  const columns = await getColumns([
    { name: 'title' },
    { name: 'secret', backendOnly: true },
    { name: 'salary', backendOnly: ({ adminUser }) => adminUser.dbUser.role !== 'superadmin' },
    { name: 'token', backendOnly: true, components: { show: { file: '@@/Token.vue' } } },
    { name: 'pin', backendOnly: ({ source }) => source !== 'createRequest' },
    { name: 'by_record', backendOnly: ({ meta }) => meta.oldRecord.locked },
  ]);
  const nowhere = { list: false, show: false, edit: false, create: false, filter: false };

  expect(columns.title.showIn).toEqual(shownEverywhere);
  expect(columns.secret.showIn).toEqual(nowhere);
  expect(columns.salary.showIn).toEqual(nowhere);
  expect(columns.token.showIn).toEqual({ ...nowhere, show: true });
  expect(columns.pin.showIn).toEqual({ ...nowhere, create: true });
  expect(columns.by_record.showIn).toEqual(shownEverywhere);
});

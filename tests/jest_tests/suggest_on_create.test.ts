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

it('does not suggest a value which the user may not save', async () => {
  const columns = await getColumns([
    { name: 'plain', suggestOnCreate: 'a' },
    { name: 'closed', suggestOnCreate: 'b', backendOnly: () => true },
    { name: 'hidden', suggestOnCreate: () => 'c', showIn: { ...shownEverywhere, create: () => false } },
    { name: 'hidden_default', suggestOnCreate: 'd', showIn: { ...shownEverywhere, create: () => false }, allowModifyWhenNotShowInCreate: true },
  ]);

  expect(columns.plain.suggestOnCreate).toBe('a');
  expect(columns.closed).not.toHaveProperty('suggestOnCreate');
  expect(columns.hidden).not.toHaveProperty('suggestOnCreate');
  expect(columns.hidden_default.suggestOnCreate).toBe('d');
});

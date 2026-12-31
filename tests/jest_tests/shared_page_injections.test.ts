import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const currentDir = path.dirname(fileURLToPath(import.meta.url));
const applicationDir = path.resolve(currentDir, '../application');

// resolves to the BUILT package (adminforth/dist), rebuild it after editing the validator
const require = createRequire(import.meta.url);
const adminforthEntry = require.resolve('adminforth', { paths: [applicationDir] });
const { default: AdminForth } = await import(pathToFileURL(adminforthEntry).href);

it('gives every resource its own copy of a shared options.pageInjections object', () => {
  delete (globalThis as any).adminforth;
  const pageInjections = {
    list: { threeDotsDropdownItems: ['@/components/First.vue'], bottom: '@/components/Bottom.vue' },
  };
  const resource = (resourceId: string) => ({
    resourceId,
    table: resourceId,
    dataSource: 'sqlite',
    columns: [{ name: 'id', primaryKey: true }, { name: 'email' }, { name: 'password_hash', backendOnly: true }],
    options: { pageInjections },
  });
  const admin = new AdminForth({
    baseUrl: '',
    auth: { usersResourceId: 'adminuser', usernameField: 'email', passwordHashField: 'password_hash' },
    dataSources: [{ id: 'sqlite', url: 'sqlite://unused.sqlite' }],
    resources: [resource('adminuser'), resource('posts')],
    menu: [{ label: 'Users', resourceId: 'adminuser' }],
  });
  const [users, posts] = admin.config.resources.map((r: any) => r.options.pageInjections);

  // what plugins do
  users.list.threeDotsDropdownItems.push({ file: '@/components/Plugin.vue', meta: {} });
  users.list.beforeBreadcrumbs = [{ file: '@/components/Plugin.vue', meta: {} }];
  users.show = {};

  expect(posts).toEqual({
    list: {
      threeDotsDropdownItems: [expect.objectContaining({ file: '@/components/First.vue' })],
      bottom: [expect.objectContaining({ file: '@/components/Bottom.vue' })],
    },
  });
  expect(pageInjections.list.threeDotsDropdownItems).toEqual(['@/components/First.vue']);
});

import { jest } from '@jest/globals';

const routes: Record<string, any> = {
  '/resource/orders?page=2': { name: 'resource-list', meta: {} },
  '/login?next=/resource/orders/edit/1': { name: 'login', meta: {} },
  '/confirm2fa?next=/resource/orders/edit/1': { name: undefined, meta: { sidebarAndHeader: 'none' } },
  '/resource/orders/edit/1': { name: 'resource-edit', meta: {} },
};
const router = {
  back: jest.fn(),
  replace: jest.fn(),
  resolve: (path: string) => ({ ...routes[path], fullPath: path }),
  currentRoute: { value: { fullPath: '/resource/orders/edit/1', params: { resourceId: 'orders', primaryKey: '1' } } },
};
jest.unstable_mockModule('@/router', () => ({ default: router }));

const { goBackOrToList } = await import('../../adminforth/spa/src/utils/navigation');

// vue-router keeps the previous page of the panel in history.state.back, null when there is none
function cancelAfter(back: string | null) {
  (globalThis as any).window = { history: { state: { back } } };
  goBackOrToList();
}

beforeEach(() => jest.clearAllMocks());
afterAll(() => { delete (globalThis as any).window; });

it('goes back to the page of the panel the form was opened from', () => {
  cancelAfter('/resource/orders?page=2');

  expect(router.back).toHaveBeenCalledTimes(1);
  expect(router.replace).not.toHaveBeenCalled();
});

it.each([
  ['the form was opened by a direct link', null],
  ['the user came through the login page', '/login?next=/resource/orders/edit/1'],
  ['the user came through the 2FA page', '/confirm2fa?next=/resource/orders/edit/1'],
  ['the previous page is this form again', '/resource/orders/edit/1'],
])('opens the list when %s', (_, back) => {
  cancelAfter(back);

  expect(router.back).not.toHaveBeenCalled();
  expect(router.replace).toHaveBeenCalledWith({ name: 'resource-list', params: { resourceId: 'orders' } });
});

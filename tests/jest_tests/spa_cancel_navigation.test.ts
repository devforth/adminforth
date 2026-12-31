import { jest } from '@jest/globals';

const routes: Record<string, any> = {
  '/resource/orders?page=2': { name: 'resource-list', meta: {} },
  '/login?next=/resource/orders/edit/1': { name: 'login', meta: {} },
  '/confirm2fa?next=/resource/orders/edit/1': { name: '/confirm2fa', meta: { sidebarAndHeader: 'none' }, query: { next: '/resource/orders/edit/1' } },
  '/oauth/callback?code=1': { name: '/oauth/callback', meta: { sidebarAndHeader: 'none', hideFromSearchEngines: true } },
  '/setup-wizard': { name: '/setup-wizard', meta: { sidebarAndHeader: 'none' } },
  '/dashboard': { name: '/dashboard', meta: {} },
  '/resource/orders/edit/1': { name: 'resource-edit', meta: {} },
};
const router = {
  back: jest.fn(),
  replace: jest.fn(),
  resolve: (path: string) => ({ query: {}, meta: {}, ...routes[path], fullPath: path }),
  options: { history: { base: '/admin' } },
  currentRoute: { value: { fullPath: '/resource/orders/edit/1', params: { resourceId: 'orders', primaryKey: '1' }, query: {} as Record<string, string> } },
};
jest.unstable_mockModule('@/router', () => ({ default: router }));
(globalThis as any).document = new EventTarget();

const { goBackOrToList } = await import('../../adminforth/spa/src/utils/navigation');

// vue-router keeps the previous page of the panel in history.state.back, null when there is none
function cancelAfter(back: string | null, navigation?: any) {
  (globalThis as any).window = { history: { state: { back } }, location: { origin: 'https://example.com' }, navigation };
  goBackOrToList();
}

beforeEach(() => jest.clearAllMocks());
afterAll(() => { delete (globalThis as any).window; });

it('opens the given page instead of the list when there is no page to go back to', () => {
  (globalThis as any).window = { history: { state: { back: null } } };
  goBackOrToList({ name: 'home' });

  expect(router.replace).toHaveBeenCalledWith({ name: 'home' });
});

it('goes back to the page of the panel the form was opened from', () => {
  cancelAfter('/resource/orders?page=2');

  expect(router.back).toHaveBeenCalledTimes(1);
  expect(router.replace).not.toHaveBeenCalled();
});

it.each([[2, true], [1, false]])('after Cancel a click with the counter %p is ignored: %p', (detail, ignored) => {
  cancelAfter('/resource/orders?page=2');
  const click = new CustomEvent('click', { detail, cancelable: true });
  document.dispatchEvent(click);

  expect(click.defaultPrevented).toBe(ignored);
});

it.each([
  ['the form was opened by a direct link', null],
  ['the user came through the login page', '/login?next=/resource/orders/edit/1'],
  ['the user came through the 2FA page', '/confirm2fa?next=/resource/orders/edit/1'],
  ['the user came through a sign-in page without a next address', '/oauth/callback?code=1'],
  ['the previous page is this form again', '/resource/orders/edit/1'],
])('opens the list when %s', (_, back) => {
  cancelAfter(back);

  expect(router.back).not.toHaveBeenCalled();
  expect(router.replace).toHaveBeenCalledWith({ name: 'resource-list', params: { resourceId: 'orders' } });
});

it('goes back to a page without a sidebar that is no sign-in page', () => {
  cancelAfter('/setup-wizard');

  expect(router.back).toHaveBeenCalledTimes(1);
});

// a plain link loads the page anew: the router has no back, the browser lists the pages of this site in the tab
it.each([
  ['goes back to the page of the panel with the link', 'back', ['/admin/dashboard', '/admin/resource/orders/edit/1']],
  ['opens the list when the link was on another page of the site', 'replace', ['/store/dashboard', '/admin/resource/orders/edit/1']],
  ['opens the list when the link was on an unknown page', 'replace', ['/admin/landing', '/admin/resource/orders/edit/1']],
  ['opens the list when it opened a new tab', 'replace', ['/admin/resource/orders/edit/1']],
] as const)('after a plain link %s', (_, method, pages) => {
  cancelAfter(null, { entries: () => pages.map((page) => ({ url: `https://example.com${page}` })), currentEntry: { index: pages.length - 1 } });

  expect(router[method]).toHaveBeenCalledTimes(1);
});

it('opens the return address of the form instead of the list', () => {
  router.currentRoute.value.query = { returnTo: '/resource/customers/show/7' };
  cancelAfter(null);
  router.currentRoute.value.query = {};

  expect(router.replace).toHaveBeenCalledWith('/resource/customers/show/7');
});

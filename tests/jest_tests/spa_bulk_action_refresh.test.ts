import { jest } from '@jest/globals';

const callAdminForthApi = jest.fn<(request: any) => Promise<any>>();
const alert = jest.fn();
const showErrorTost = jest.fn();

jest.unstable_mockModule('@/utils', () => ({ callAdminForthApi }));
jest.unstable_mockModule('@/utils/recordId', () => ({ encodeRecordId: jest.fn(), isCompositePrimaryKey: () => false }));
jest.unstable_mockModule('@/adminforth', () => ({ useAdminforth: () => ({ alert, confirm: async () => true }) }));
jest.unstable_mockModule('@/composables/useFrontendApi', () => ({ showErrorTost }));

const { startBulkAction } = await import('../../adminforth/spa/src/utils/listUtils');

const resource = { resourceId: 'orders', options: { bulkActions: [{ id: 'delete' }] } } as any;

async function run(response: any) {
  const checkboxes = { value: ['a', 'b'] };
  const reloadList = jest.fn(async () => {});
  callAdminForthApi.mockResolvedValue(response);
  await startBulkAction('delete', resource, checkboxes, { value: {} }, reloadList, (key) => key);
  return { checkboxes, reloadList };
}

beforeEach(() => jest.clearAllMocks());

it('reloads the list after a partly refused bulk action, its other records are already deleted', async () => {
  const { checkboxes, reloadList } = await run({ ok: false, error: 'Deleted 1 of 2. Errors: paid' });

  expect(reloadList).toHaveBeenCalledTimes(1);
  expect(showErrorTost).toHaveBeenCalledWith('Deleted 1 of 2. Errors: paid');
  // the reload drops deleted records from the selection, the refused ones stay checked
  expect(checkboxes.value).toEqual(['a', 'b']);
});

it('clears the selection and reloads the list after a successful bulk action', async () => {
  const { checkboxes, reloadList } = await run({ ok: true, successMessage: '2 items deleted' });

  expect(reloadList).toHaveBeenCalledTimes(1);
  expect(checkboxes.value).toEqual([]);
  expect(alert).toHaveBeenCalledWith({ message: '2 items deleted', variant: 'success' });
});

it('keeps the list when the request itself failed', async () => {
  const { checkboxes, reloadList } = await run(null);

  expect(reloadList).not.toHaveBeenCalled();
  expect(checkboxes.value).toEqual(['a', 'b']);
});

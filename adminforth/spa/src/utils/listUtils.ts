import { nextTick, onMounted, ref, resolveComponent } from 'vue';
import { callAdminForthApi } from '@/utils';
import { type AdminForthResourceFrontend } from '../types/Common';
import { useAdminforth } from '@/adminforth';
import { showErrorTost } from '@/composables/useFrontendApi'
import { encodeRecordId, isCompositePrimaryKey } from '@/utils/recordId';

let getResourceDataLastAbortController: AbortController | null = null;
export async function getList(resource: AdminForthResourceFrontend, isPageLoaded: boolean, page: number | null , pageSize: number, sort: any, checkboxes:{ value: any[] }, filters: any = [] ) {
  let rows: any[] = [];
  let totalRows: number | null = null;
  if (!isPageLoaded) {
    return; 
  }
  const abortController = new AbortController();
  if (getResourceDataLastAbortController) {
    getResourceDataLastAbortController.abort();
  }
  getResourceDataLastAbortController = abortController;
  const data = await callAdminForthApi({
    path: '/get_resource_data',
    method: 'POST',
    body: {
      source: 'list',
      resourceId: resource.resourceId,
      limit: pageSize,
      offset: ((page || 1) - 1) * pageSize,
      filters: filters,
      sort: sort,
    },
    abortSignal: abortController.signal
  });
  if (abortController.signal.aborted) {
    return;
  }
  if (data?.error) {
    showErrorTost(data.error);
    rows = [];
    totalRows = 0;
    return {rows, totalRows, error: data.error};
  }
  if (!data?.data) {
    // offline or a broken answer: callApi has already shown a message
    return { rows: null, totalRows: null, error: 'Failed to load the list' };
  }
  rows = data.data?.map((row: any) => {
    if (resource && isCompositePrimaryKey(resource)) {
      // composite key: backend already sent ready record id, fall back to building it from the row
      row._primaryKeyValue = row._primaryKeyValue ?? encodeRecordId(resource, row);
    } else if (resource?.columns?.find(c => c.primaryKey)?.foreignResource) {
      row._primaryKeyValue = row[resource.columns.find(c => c.primaryKey)!.name].pk;
    } else if (resource) {
      row._primaryKeyValue = row[resource.columns.find(c => c.primaryKey)!.name];
    }
    return row;
  });
  totalRows = data.total;
  const recordIds = data.recordIds || [];

  // if checkboxes have items which are not in current data, remove them
  checkboxes.value = checkboxes.value.filter((pk: any) => rows.some((r: any) => r._primaryKeyValue === pk));
  await nextTick();
  return { rows, totalRows, recordIds };
}



export async function startBulkAction(actionId: string, resource: AdminForthResourceFrontend, checkboxes: { value: any[] }, 
  bulkActionLoadingStates: {value: Record<string, boolean>}, getListInner: () => Promise<any>, t: (key: string, vars?: Record<string, any>) => string) {
  const action = resource?.options?.bulkActions?.find(a => a.id === actionId);
  const { confirm, alert } = useAdminforth();

  if (action?.confirm) {
    const confirmed = await confirm(
      typeof action.confirm === 'string'
        ? {
            title: action.confirm,
            dangerous: action.dangerous ?? false,
          }
        : {
            ...action.confirm,
            message: action.confirm.message && t(action.confirm.message, { count: checkboxes.value.length }),
            dangerous: action.dangerous ?? false,
          }
    );
    if (!confirmed) {
      return;
    }
  }
  bulkActionLoadingStates.value[actionId] = true;

  const data = await callAdminForthApi({
    path: '/start_bulk_action',
    method: 'POST',
    body: {
      resourceId: resource.resourceId,
      actionId: actionId,
      recordIds: checkboxes.value
    }
  });
  bulkActionLoadingStates.value[actionId] = false;
  if (!data) {
    return; // the request failed, callAdminForthApi showed the error
  }
  if (data.ok) {
    checkboxes.value = [];
  }
  // after an error too: some of the records may be processed. getList unchecks the ones which are gone
  await getListInner();

  if (data.successMessage) {
    alert({
      message: data.successMessage,
      variant: 'success'
    });
  }
  if (data.error) {
    showErrorTost(data.error);
  }
}
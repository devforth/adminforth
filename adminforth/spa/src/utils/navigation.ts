import router from '@/router';

/**
 * Leaves a page of a resource: back to the previous page of the panel, or to the list of the resource
 * when there is none (the page was opened by a direct link).
 */
export function goBackOrToList() {
  const { fullPath, params } = router.currentRoute.value;
  const back = window.history.state?.back;
  const previous = back && back !== fullPath ? router.resolve(back) : null;
  // login and the pages without a sidebar, like 2FA, only lead a signed-in user here again
  if (previous && previous.name !== 'login' && previous.meta.sidebarAndHeader !== 'none') {
    router.back();
  } else {
    router.replace({ name: 'resource-list', params: { resourceId: params.resourceId } });
  }
}

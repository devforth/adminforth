import type { RouteLocationRaw } from 'vue-router';
import router from '@/router';

/**
 * Leaves a page of a resource: back to the previous page of the panel, or to the list of the resource
 * (or to the given fallback) when there is none (the page was opened by a direct link).
 */
export function goBackOrToList(fallback?: RouteLocationRaw) {
  const { fullPath, params } = router.currentRoute.value;
  const { returnTo } = router.currentRoute.value.query;
  let back = window.history.state?.back;
  // after a plain link, which loads the page anew, only the browser knows the page before
  const url = back ? null : window.navigation?.entries()[window.navigation.currentEntry!.index - 1]?.url;
  if (url) {
    const root = window.location.origin + router.options.history.base;
    if (url.startsWith(`${root}/`)) back = url.slice(root.length);
  }
  const previous = back && back !== fullPath ? router.resolve(back) : null;
  // login and the sign-in pages of plugins, like 2FA, only lead a signed-in user here again
  const isSignInPage = previous?.name === 'login'
    || (previous?.meta.sidebarAndHeader === 'none' && (previous.query.next || previous.meta.hideFromSearchEngines));
  // a page outside of the panel has no name
  if (previous?.name && !isSignInPage) {
    router.back();
  } else if (returnTo) {
    router.replace(returnTo.toString());
  } else {
    router.replace(fallback ?? { name: 'resource-list', params: { resourceId: params.resourceId } });
  }
  // the second click of a double click must not hit a button of the next page
  document.addEventListener('click', (e) => {
    if (e.detail > 1) {
      e.preventDefault();
      e.stopPropagation();
    }
  }, { capture: true, once: true });
}

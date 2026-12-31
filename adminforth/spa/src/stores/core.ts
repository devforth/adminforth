import { ref, computed, onMounted, onUnmounted } from 'vue'
import { defineStore } from 'pinia'
import { callAdminForthApi, handleNotAuthorized, lsKey } from '@/utils';
import { isCompositePrimaryKey, recordIdFilters } from '@/utils/recordId';
import websocket from '@/websocket';
import { useAdminforth } from '@/adminforth';

import type { AdminForthResourceCommon, AdminForthResourceColumnCommon, GetConfigResponse, ResourceVeryShort, AdminUser, UserData, AdminForthConfigMenuItem, AdminForthConfigForFrontend, AdminForthResourceFrontend } from '@/types/Common';
import type { Ref } from 'vue'



export const useCoreStore = defineStore('core', () => {
  const { alert } = useAdminforth();
  const resourceById: Ref<Record<string, ResourceVeryShort>> = ref({});
  const theme: Ref<'light'| 'dark'> = ref(window.localStorage.getItem(lsKey('theme')) as ('light'|'dark') || 'light');

  const menu: Ref<AdminForthConfigMenuItem[]> = ref([]);
  const config: Ref<AdminForthConfigForFrontend | null> = ref(null);
  const record: Ref<any | null> = ref({});
  const resource: Ref<AdminForthResourceFrontend | null> = ref(null);
  const userData: Ref<UserData | null> = ref(null);
  const isResourceFetching = ref(false);
  const isInternetError = ref(false);
  const screenWidth = ref(window.innerWidth);
  const listRecordIds: Ref<any[]> = ref([]);
  const listResourceId: Ref<string | null> = ref(null);
  const listFilters: Ref<any[]> = ref([]);
  const listSort: Ref<any[]> = ref([]);
  const listPage: Ref<number> = ref(0);
  const listPageSize: Ref<number> = ref(0);

  onMounted(() => {
    window.addEventListener('resize', updateWidth);
  });
  onUnmounted(() => {
    window.removeEventListener('resize', updateWidth);
  });

  const isMobile = computed(() => screenWidth.value <= 768);
  const updateWidth = () => {
    screenWidth.value = window.innerWidth
  }

  const resourceColumnsWithFilters = computed(() => {
    if (!resource.value) {
      return [];
    }
    return resource.value.columns.filter((col: AdminForthResourceColumnCommon) => col.showIn?.filter);
  })

  const resourceOptions: Ref<AdminForthResourceFrontend['options'] | null> = ref(null);
  const resourceColumnsError: Ref<string> = ref('');
  const resourceLoadFailed = ref(false);
  const resourceColumnsId: Ref<string | null> = ref(null);
  const adminUser: Ref<null | AdminUser> = ref(null);
  // /get_resource responses, valid until config is refetched or user logs out
  const fullResourceCache = new Map<string, AdminForthResourceFrontend>();


  async function resetAdminUser() {
    adminUser.value = null;
  }

  async function resetResource() {
    resource.value = null;
    fullResourceCache.clear();
  }

  async function toggleTheme() {
    theme.value = theme.value === 'light' ? 'dark' : 'light';
    if (theme.value === 'light') {
      document.documentElement.classList.remove('dark');
    } else {
      document.documentElement.classList.add('dark');
    }

    document.documentElement.setAttribute('data-theme', theme.value);
    theme.value = theme.value;
    window.localStorage.setItem(lsKey('theme'), theme.value);
  }


  async function fetchConfig(
    { redirectToLoginIfNotLoggedIn = true, silentError = false }: { redirectToLoginIfNotLoggedIn?: boolean, silentError?: boolean } = {}
  ): Promise<GetConfigResponse | null> {
    const resp: GetConfigResponse | null = await callAdminForthApi({
      path: '/get_config',
      method: 'GET',
      silentError,
    });

    if(!resp){
      return null
    }

    config.value = { ...config.value, ...resp.config } as AdminForthConfigForFrontend;

    if (!resp.loggedIn) {
      if (redirectToLoginIfNotLoggedIn) {
        await handleNotAuthorized();
      }
      return resp;
    }

    menu.value = resp.menu;
    fullResourceCache.clear();
    resourceById.value = resp.resources.reduce((acc: Record<string, ResourceVeryShort>, resource: ResourceVeryShort) => {
      acc[resource.resourceId] = resource;
      return acc;
    }, {});
    adminUser.value = resp.adminUser;
    userData.value = resp.user;
    console.log('🌍 AdminForth v', resp.version);
    subscribeToMenuRefresh();
    return resp;
  }

  async function fetchMenuAndResource() {
    await fetchConfig();
  }

  async function refreshMenu() {
    await fetchMenuAndResource();
    await fetchMenuBadges();
  }

  function subscribeToMenuRefresh() {
    if (!userData.value?.pk) {
      return;
    }
    websocket.unsubscribeByPrefix('/opentopic/refresh-menu/');
    websocket.subscribe(`/opentopic/refresh-menu/${userData.value.pk}`, refreshMenu);
  }

  function findItemWithId(items: AdminForthConfigMenuItem[], itemId: string): AdminForthConfigMenuItem | undefined {
    for (const item of items) {
      if (item.itemId === itemId) {
        return item;
      }
      if (item.children) {
        const found = findItemWithId(item.children, itemId);
        if (found) {
          return found;
        }
      }
    }
  }
  let menuBadgeUnsubscribes: Array<() => void> = [];
  async function subscribeToMenuBadges() {
    menuBadgeUnsubscribes.forEach((unsubscribe) => unsubscribe());
    menuBadgeUnsubscribes = [];
    const processItem = (mi: AdminForthConfigMenuItem) => {

      // console.log('🔔 subscribeToMenuBadges', mi.badge, JSON.stringify(mi));
      if (mi.badge !== undefined) {
        menuBadgeUnsubscribes.push(websocket.subscribe(`/opentopic/update-menu-badge/${mi.itemId}`, ({ badge }) => {
          mi.badge = badge;
        }));
      }
    }
  
    menu.value.forEach((mi) => {
      processItem(mi);
      if (mi.children) {
        mi.children.forEach((child) => {
          processItem(child);
        })
      }
    })
  }
  async function fetchMenuBadges() {
    const resp: Record<string, string> = await callAdminForthApi({
      path: '/get_menu_badges',
      method: 'GET',
    });
    if (!resp) {
      return;
    }
    Object.entries(resp).forEach(([itemId, badge]: [string, string]) => {
      const item: AdminForthConfigMenuItem | undefined = findItemWithId(menu.value, itemId);
      if (item) {
        item.badge = badge;
      }
    });
    subscribeToMenuBadges();

  }

  let wantedRecord = '';

  async function fetchRecord({ resourceId, primaryKey, source }: { resourceId: string, primaryKey: string, source: string }) {
    const requestedRecord = JSON.stringify([resourceId, primaryKey, source]);
    wantedRecord = requestedRecord;
    record.value = null;
    
    if (!resource.value) {
      throw new Error('Columns not fetched yet');
    }
    let filters;
    if (isCompositePrimaryKey(resource.value)) {
      filters = recordIdFilters(resource.value, primaryKey);
    } else {
      const col = resource.value.columns.find((col: AdminForthResourceColumnCommon) => col.primaryKey);
      if (!col) {
        throw new Error(`Primary key not found in resource ${resourceId}`);
      }
      filters = [
        {
          field: col.name,
          operator: 'eq',
          value: primaryKey
        }
      ];
    }

    const respData = await callAdminForthApi({
      path: '/get_resource_data',
      method: 'POST',
      body: {
        source: source,
        resourceId: resourceId,
        filters,
        sort: [],
        limit: 1,
        offset: 0
      }
    });

    if (requestedRecord !== wantedRecord) {
      // another record was opened while this request was in flight, that fetch owns the state now
      return;
    }

    if (respData.error) {
      alert({
        message: respData.error,
        variant: 'danger',
        timeout: 30,
      });
      record.value = {};
    } else {
      record.value = respData.data[0];
    }

  }

  function applyResource(fullResource: AdminForthResourceFrontend) {
    resource.value = fullResource;
    resourceOptions.value = fullResource.options;
  }

  async function fetchResourceFull({ resourceId, forceFetch }: { resourceId: string, forceFetch?: boolean }) {
    resourceColumnsId.value = resourceId;
    resourceColumnsError.value = '';
    resourceLoadFailed.value = false;
    const cached = fullResourceCache.get(resourceId);
    if (cached && !forceFetch) {
      // applied synchronously so the page renders real columns on the first frame
      // flag is reset because a request for previously opened resource may still be in flight
      isResourceFetching.value = false;
      applyResource(cached);
      return;
    }
    isResourceFetching.value = true;
    const res = await callAdminForthApi({
      path: '/get_resource',
      method: 'POST',
      body: {
        resourceId,
      }
    });
    if (res && !res.error) {
      fullResourceCache.set(resourceId, res.resource);
      resourceById.value[resourceId] = res.resource;
    }
    if (resourceColumnsId.value !== resourceId) {
      // user switched to another resource while this request was in flight, that fetch owns the state now
      return;
    }
    isResourceFetching.value = false;
    if (!res && resource.value?.resourceId === resourceId) {
      // this resource is already open, the page can go on with it
      return;
    }
    if (!res || res.error) {
      // no answer: offline or a server error, callApi has already shown a message
      resourceLoadFailed.value = !res;
      resourceColumnsError.value = res?.error ?? 'Failed to load the resource';
      // the page must not work with the columns, rights and record which were open before
      resource.value = null;
      resourceOptions.value = null;
      record.value = null;
    } else {
      applyResource(res.resource);
    }
  }

  async function getLoginFormConfig() {
    const res = await callAdminForthApi({
      path: '/get_login_form_config',
      method: 'GET',
    });
    console.log('📦 getLoginFormConfig', res);
    config.value = {...config.value, ...res};
  }

  const username = computed(() => {
    const usernameField = config.value?.usernameField;
    return userData.value && usernameField && userData.value[usernameField];
  });

  const userFullname = computed(() => {
    const userFullnameField = config.value?.userFullnameField;
    return userData.value && userFullnameField && userData.value[userFullnameField];
  })

  const userAvatarUrl = computed(() => {
    return userData.value?.userAvatarUrl || null;
  });

  const isIos = computed(() => {
    return (
    /iPad|iPhone|iPod/.test(navigator.userAgent) ||
    (navigator.userAgent.includes('Mac') && 'ontouchend' in document)
  )});


  return { 
    config,
    resourceById, 
    menu, 
    username,
    userFullname,
    userAvatarUrl,
    fetchConfig,
    fetchMenuAndResource,
    refreshMenu,
    getLoginFormConfig,
    fetchRecord, 
    record, 
    fetchResourceFull, 
    resourceColumnsError,
    resourceOptions,
    resource,
    adminUser,
    resourceColumnsWithFilters,
    toggleTheme,
    theme,
    fetchMenuBadges,
    resetAdminUser,
    resetResource,
    isResourceFetching,
    resourceLoadFailed,
    isIos,
    isInternetError,
    isMobile,
    listRecordIds,
    listResourceId,
    listFilters,
    listSort,
    listPage,
    listPageSize,
  }
})

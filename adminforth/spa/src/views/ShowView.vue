<template>
  <div class="relative w-full">
    <component 
      v-if="!loading"
      v-for="c in coreStore?.resourceOptions?.pageInjections?.show?.beforeBreadcrumbs || []"
      :is="getCustomComponent(formatComponent(c as AdminForthComponentDeclarationFull))"
      :meta="formatComponent(c as AdminForthComponentDeclarationFull).meta"
      :record="coreStore.record"
      :resource="coreStore.resource"
      :adminUser="coreStore.adminUser"
    />
    <BreadcrumbsWithButtons>
      <LinkButton
        v-if="hasListNavContext && coreStore.resourceOptions?.showNextButton !== false"
        :to="nextRecordRoute ?? $route"
        @click="handleNextClick()"
        :class="!nextRecordRoute ? 'opacity-50 pointer-events-none cursor-not-allowed' : ''"
        class="h-[2.125rem] text-lightListViewButtonText dark:text-darkListViewButtonText px-3"
        variant="secondary"
      >
        <Spinner v-if="isFetchingNextPage" class="w-4 h-4" />
        {{ $t('Next') }}
      </LinkButton>

      <template v-if="coreStore.resource?.options?.actions">

        <div class="flex gap-1" v-for="action in coreStore.resource.options.actions.filter(a => a.showIn?.showButton)" :key="action.id">
          <component
            :is="action?.customComponent ? getCustomComponent(formatComponent(action.customComponent)) : CallActionWrapper"
            :meta="action.customComponent ? formatComponent(action.customComponent).meta : undefined"
            @callAction="(payload?: any) => startCustomAction(action.id, payload)"
            :disabled="actionLoadingStates[action.id]"
          >
            <Button 
              :key="action.id"
              :disabled="actionLoadingStates[action.id!]"
              class="af-button-shadow h-[2.125rem] px-2.5"
              variant="secondary"
            >
              <component 
                v-if="action.icon && !actionLoadingStates[action.id!]" 
                :is="getIcon(action.icon)" 
                class="w-4 h-4 text-lightInputIconColor dark:text-darkInputIconColor"
              />
              <Spinner
                v-if="actionLoadingStates[action.id!]"
                class="w-4 h-4"
              />
              {{ action.name }}
            </Button>
          </component>
        </div>
      </template>
      <LinkButton v-if="coreStore.resource?.options?.allowedActions?.create"
        :to="{ name: 'resource-create', params: { resourceId: $route.params.resourceId } }"
        class="af-add-new-button h-[2.125rem] px-2.5"
        variant="secondary"
      >
        <IconPlus class="w-4 h-4"/>
        {{ $t('Add new') }}
      </LinkButton>

      <LinkButton v-if="coreStore?.resourceOptions?.allowedActions?.edit" :to="{ name: 'resource-edit', params: { resourceId: $route.params.resourceId, primaryKey: $route.params.primaryKey } }" 
        class="h-[2.125rem] af-edit-button px-2.5"
        variant="secondary"
      >
        <IconPencil class="w-4 h-4" />
        {{ $t('Edit') }}
      </LinkButton>

      <Button v-if="coreStore?.resourceOptions?.allowedActions?.delete"  @click="deleteRecord"
        class="h-[2.125rem] af-delete-button px-3 text-lightInputErrorColor hover:text-lightInputErrorColor focus-visible:z-10 dark:text-darkInputErrorColor dark:hover:text-darkInputErrorColor"
        variant="secondary"  
      >
        <IconTrash2 class="w-4 h-4" />
        {{ $t('Delete') }}
      </Button>

      <ThreeDotsMenu
        :threeDotsDropdownItems="(coreStore.resourceOptions?.pageInjections?.show?.threeDotsDropdownItems as [])"
        :customActions="customActions"
      ></ThreeDotsMenu>

    </BreadcrumbsWithButtons>

    <component 
      v-if="!loading"
      v-for="c in coreStore?.resourceOptions?.pageInjections?.show?.afterBreadcrumbs || []"
      :is="getCustomComponent(formatComponent(c as AdminForthComponentDeclarationFull))"
      :meta="formatComponent(c as AdminForthComponentDeclarationFull).meta"
      :record="coreStore.record"
      :resource="coreStore.resource"
      :adminUser="coreStore.adminUser"
    />

    <div 
      v-if="loading" 
      v-show="!coreStore.resourceColumnsError"
      role="status" 
      class="animate-pulse overflow-x-auto shadow-resourseFormShadow dark:shadow-darkResourseFormShadow rounded-lg overflow-hidden border border-lightFormBorder dark:border-darkFormBorder bg-lightShowTablesBodyBackground dark:bg-darkShowTablesBodyBackground"
    >
      <div v-if="groups && groups.length > 0" class="px-5 pt-5 pb-2">
        <div class="h-3 bg-lightSkeletonBackgroundColor dark:bg-darkSkeletonBackgroundColor rounded-full w-32"></div>
      </div>

      <table class="w-full text-sm text-left table-fixed border-collapse">
        <colgroup class="hidden md:table-column-group">
          <col class="md:w-56">
          <col>
        </colgroup>
        <tbody class="divide-y divide-lightShowTableBodyBorder dark:divide-darkShowTableBodyBorder">
          <tr
            v-for="i in skeletonRowsCount"
            :key="i"
            class="block md:table-row"
          >
            <td class="px-5 pt-2.5 pb-0 md:pb-2.5 block md:table-cell">
              <div class="flex items-center h-5">
                <div class="h-2.5 bg-lightSkeletonBackgroundColor dark:bg-darkSkeletonBackgroundColor rounded-full w-24"></div>
              </div>
            </td>

            <td class="px-5 pt-1 pb-2.5 md:pt-2.5 block md:table-cell">
              <div class="flex items-center h-5">
                <div class="h-2.5 bg-lightSkeletonBackgroundColor dark:bg-darkSkeletonBackgroundColor rounded-full w-full max-w-[280px]"></div>
              </div>
            </td>
          </tr>
        </tbody>
      </table>

      <span class="sr-only">{{ $t('Loading...') }}</span>
    </div>
    <div 
      v-else-if="coreStore.record"
      class="relative w-full flex flex-col gap-4"
    >
    <div v-if="!groups.length && allColumns?.length">
      <ShowTable
        :resource="coreStore.resource"
        :record="coreStore.record"
        :columns="allColumns as Array<{ name: string; label?: string; components?: any }>"
      />
    </div>
    <template v-else> 
      <template v-for="group in groups" :key="group.groupName">
        <ShowTable
          :columns="group.columns as any"
          :groupName="group.groupName"
          :noTitle="group.noTitle"
          :resource="coreStore.resource"
          :record="coreStore.record"
        />
      </template>
      <template v-if="otherColumns && otherColumns.length > 0">
        <ShowTable
          groupName="Other Fields"
          :resource="coreStore.resource"
          :record="coreStore.record"
          :columns="otherColumns as Array<{ name: string; label?: string; components?: any }>"
        />
      </template>
    </template>
    </div>

    <div v-else class="text-center text-sm text-lightListTablePaginationHelpText dark:text-darkListTablePaginationHelpText mt-10">
      {{ $t('Ooops. Record not found') }}
    </div>

    <component 
      v-if="!loading"
      v-for="c in coreStore?.resourceOptions?.pageInjections?.show?.bottom || []"
      :is="getCustomComponent(formatComponent(c as AdminForthComponentDeclarationFull))"
      :meta="formatComponent(c as AdminForthComponentDeclarationFull).meta"
      :record="coreStore.record"
      :resource="coreStore.resource"
      :adminUser="coreStore.adminUser"
    />


  </div>
</template>


<script setup lang="ts">

import BreadcrumbsWithButtons from '@/components/BreadcrumbsWithButtons.vue';

import { useCoreStore } from '@/stores/core';
import { getCustomComponent, checkAcessByAllowedActions, formatComponent, executeCustomAction } from '@/utils';
import { IconPencil, IconTrash2, IconPlus } from '@iconify-prerendered/vue-lucide';
import { onMounted, onUnmounted, ref, computed, watch } from 'vue';
import { useRoute,useRouter } from 'vue-router';
import {callAdminForthApi} from '@/utils';
import { showSuccesTost, showErrorTost } from '@/composables/useFrontendApi';
import ThreeDotsMenu from '@/components/ThreeDotsMenu.vue';
import ShowTable from '@/components/ShowTable.vue';
import { useAdminforth } from '@/adminforth';
import { useI18n } from 'vue-i18n';
import { getIcon } from '@/utils';
import { type AdminForthComponentDeclarationFull, type AdminForthResourceColumnCommon, type FieldGroup } from '@/types/Common.js';
import CallActionWrapper from '@/components/CallActionWrapper.vue'
import { Spinner, Button, LinkButton } from '@/afcl';
import websocket from '@/websocket';
import { recordIdFilters } from '@/utils/recordId';

const route = useRoute();
const router = useRouter();
const loading = ref(true);
const { t } = useI18n();
const { confirm, alert, show } = useAdminforth();
const coreStore = useCoreStore();
const SHOW_PAGE_TOPIC_PREFIX = '/showPage/';

const actionLoadingStates = ref<Record<string, boolean>>({});
let unsubscribeFromShowPageUpdates: () => void;
let isUnmounted = false;

const customActions = computed(() => {
  return coreStore.resource?.options?.actions?.filter((a: any) => a.showIn?.showThreeDotsMenu) || [];
});

const skeletonRowsCount = computed(() => {
  const allCols = coreStore.resource?.columns || [];

  const isEnabledInConfig = (col: any) => {
    return col.showIn?.list !== false;
  };
  
  const finalCount = allCols.filter(isEnabledInConfig).length;

  return finalCount > 0 ? finalCount : 10;
});

const showPageTopic = computed(() => {
  return `${SHOW_PAGE_TOPIC_PREFIX}${String(route.params.resourceId)}/${String(route.params.primaryKey)}`;
});

function applyShowPageUpdates(data: { resourceId: string; recordId: string; updates: Record<string, any> }) {
  if (String(data.resourceId) !== String(route.params.resourceId)) {
    return;
  }
  if (String(data.recordId) !== String(route.params.primaryKey)) {
    return;
  }
  if (!coreStore.record) {
    return;
  }

  const references = coreStore.resource?.columns.filter((c) => c.foreignResource) ?? [];
  Object.entries(data.updates).forEach(([attribute, value]) => {
    if (!references.some((c) => c.name === attribute)) {
      coreStore.record[attribute] = value;
    }
  });
  if (references.some((c) => c.name in data.updates || c.foreignResource!.polymorphicOn! in data.updates)) {
    refreshReferences(data.recordId, references);
  }
}

// an update holds only the id of a linked record, the page also needs its label
let lastReferencesRequest = 0;
async function refreshReferences(recordId: string, references: AdminForthResourceColumnCommon[]) {
  const request = ++lastReferencesRequest;
  const topic = showPageTopic.value;
  const response = await callAdminForthApi({
    path: '/get_resource_data',
    method: 'POST',
    body: {
      source: 'show',
      resourceId: route.params.resourceId,
      filters: recordIdFilters(coreStore.resource!, recordId),
      sort: [],
      limit: 1,
      offset: 0,
    },
  });
  const fresh = response?.data?.[0];
  if (fresh && coreStore.record && request === lastReferencesRequest && topic === showPageTopic.value) {
    references.forEach((c) => {
      coreStore.record[c.name] = fresh[c.name];
    });
  }
}

function subscribeToShowPageUpdates() {
  websocket.unsubscribeByPrefix(SHOW_PAGE_TOPIC_PREFIX);
  unsubscribeFromShowPageUpdates = websocket.subscribe(showPageTopic.value, applyShowPageUpdates);
}

onMounted(async () => {
  subscribeToShowPageUpdates();
  loading.value = true;
  await coreStore.fetchResourceFull({
    resourceId: route.params.resourceId as string,
  });
  if (isUnmounted) return; // the route and the store belong to the next page now
  if (coreStore.resourceColumnsError) return;
  await coreStore.fetchRecord({
    resourceId: route.params.resourceId as string, 
    primaryKey: route.params.primaryKey as string,
    source: 'show',
  });
  if (isUnmounted) return;
  if(coreStore.resourceOptions){
    checkAcessByAllowedActions(coreStore.resourceOptions.allowedActions,'show');
  }
  loading.value = false;
});

onUnmounted(() => {
  isUnmounted = true;
  unsubscribeFromShowPageUpdates();
});

const groups = computed(() => {
  let fieldGroupType;
  if (coreStore.resource) {
    if (coreStore.resource.options?.showFieldGroups) {
      fieldGroupType = coreStore.resource.options.showFieldGroups;
    } else if (coreStore.resource.options?.showFieldGroups === null) {
      fieldGroupType = [];
    } else {
      fieldGroupType = coreStore.resource.options?.fieldGroups;
    }
  }
  const activeGroups: typeof fieldGroupType | [] = fieldGroupType ?? [];

  return activeGroups.map((group: FieldGroup) => ({
    ...group,
    columns: coreStore.resource?.columns.filter(
      col => group.columns.includes(col.name) && col.showIn?.show
    ),
  }));
});

const allColumns = computed(() => {
  return coreStore.resource?.columns?.filter(col => col.showIn?.show);
});

const isFetchingNextPage = ref(false);
const nextPageRecords = ref<string[]>([]);

const hasListNavContext = computed(() =>
  coreStore.listResourceId === route.params.resourceId && coreStore.listRecordIds.length > 0
);

const currentRecordIndex = computed(() => {
  const pk = String(route.params.primaryKey);
  return coreStore.listRecordIds.findIndex((id: any) => String(id) === pk);
});

const isLastOnCurrentPage = computed(() =>
  currentRecordIndex.value === coreStore.listRecordIds.length - 1
);

const hasNextRecord = computed(() => {
  if (currentRecordIndex.value < 0) return false;
  if (!isLastOnCurrentPage.value) return true;
  return coreStore.listRecordIds.length === coreStore.listPageSize;
});

const nextRecordRoute = computed(() => {
  if (!hasNextRecord.value) return null;
  if (!isLastOnCurrentPage.value) {
    return {
      name: 'resource-show',
      params: { resourceId: route.params.resourceId, primaryKey: coreStore.listRecordIds[currentRecordIndex.value + 1] },
    };
  }
  if (nextPageRecords.value.length > 0) {
    return {
      name: 'resource-show',
      params: { resourceId: route.params.resourceId, primaryKey: nextPageRecords.value[0] },
    };
  }
  return null;
});

async function prefetchNextPage() {
  if (!hasListNavContext.value || isFetchingNextPage.value) return;
  if (coreStore.listRecordIds.length !== coreStore.listPageSize) return;

  isFetchingNextPage.value = true;
  try {
    const response = await callAdminForthApi({
      path: '/get_resource_data',
      method: 'POST',
      body: {
        source: 'list',
        resourceId: coreStore.listResourceId,
        limit: coreStore.listPageSize,
        offset: coreStore.listPage * coreStore.listPageSize,
        filters: coreStore.listFilters,
        sort: coreStore.listSort,
      },
    });
    if (response?.recordIds?.length) {
      nextPageRecords.value = response.recordIds;
    }
  } finally {
    isFetchingNextPage.value = false;
  }
}

watch(isLastOnCurrentPage, (isLast) => {
  if (isLast) {
    prefetchNextPage();
  } else {
    nextPageRecords.value = [];
  }
}, { immediate: true });

function handleNextClick() {
  if (isLastOnCurrentPage.value && nextPageRecords.value.length > 0) {
    coreStore.listRecordIds = nextPageRecords.value;
    coreStore.listPage += 1;
    nextPageRecords.value = [];
  }
}

const otherColumns = computed(() => {
  const groupedColumnNames = new Set(
    groups.value.flatMap(group => group.columns?.map((col: AdminForthResourceColumnCommon) => col.name))
  );

  return coreStore.resource?.columns.filter(
    col => !groupedColumnNames.has(col.name) && col.showIn?.show
  );
});

async function deleteRecord() {
  const route = router.currentRoute.value; // the page can change while the dialog is open
  const data = await confirm({
    title: t('Are you sure you want to delete this item?'),
    message: t(`This process is irreversible.`),
    yes: t('Delete'),
    no: t('Cancel'),
    dangerous: true,
    icon: IconTrash2,
  });
  if (data) {
    try {
      const res = await callAdminForthApi({
      path: '/delete_record',
      method: 'POST',
      body: {
        resourceId: route.params.resourceId,
        primaryKey: route.params.primaryKey,
      }});
      if (!res.error){
        router.push({ name: 'resource-list', params: { resourceId: route.params.resourceId } });
        showSuccesTost(t('Record deleted successfully'))
      } else {
        showErrorTost(res.error)
      }

    } catch (e) {
      console.error(e);
    };
  }
    
}

async function startCustomAction(actionId: string, extra?: any) {  
  const { resourceId, primaryKey } = route.params as Record<string, string>;
  await executeCustomAction({
    actionId,
    resourceId,
    recordId: primaryKey,
    extra,
    setLoadingState: (loading: boolean) => {
      actionLoadingStates.value[actionId] = loading;
    },
    onSuccess: async (data: any) => {
      if (data?.redirectUrl) {
        // Check if the URL should open in a new tab
        if (data.redirectUrl.includes('target=_blank')) {
          window.open(data.redirectUrl.replace('&target=_blank', '').replace('?target=_blank', ''), '_blank');
        } else {
          // Navigate within the app
          if (data.redirectUrl.startsWith('http')) {
            window.location.href = data.redirectUrl;
          } else {
            router.push(data.redirectUrl);
          }
        }
        return;
      }

      if (data.successMessage) {
        alert({
          message: data.successMessage,
          variant: 'success'
        });
      }

      // the user can leave this record while the action runs
      if (route.name === 'resource-show' && route.params.resourceId === resourceId && route.params.primaryKey === primaryKey) {
        await coreStore.fetchRecord({ resourceId, primaryKey, source: 'show' });
      }
    },
    onError: (error: string) => {
      showErrorTost(error);
    }
  });
}

show.refresh = () => {
  (async () => {
    try {
      loading.value = true;
      await coreStore.fetchRecord({
        resourceId: String(route.params.resourceId),
        primaryKey: String(route.params.primaryKey),
        source: 'show',
      });
    } catch (e) {
      showErrorTost((e as Error).message);
    } finally {
      loading.value = false;
    }
  })();
}

</script>

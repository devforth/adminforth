<template>
  <div class="afcl-table-container relative overflow-x-auto overflow-y-auto overscroll-x-contain border border-lightTableBorder dark:border-darkTableBorder rounded-lg bg-lightTableBackground dark:bg-darkTableBackground">
      <table class="afcl-table w-full text-[13px] text-left rtl:text-right text-lightTableText dark:text-darkTableText overflow-x-auto">
          <thead class="afcl-table-thread z-40 text-xs font-medium text-lightTableHeadingText border-b border-lightTableBorder dark:border-darkTableBorder bg-lightTableHeadingBackground dark:bg-darkTableHeadingBackground dark:text-darkTableHeadingText" :class="makeHeaderSticky ? 'sticky top-0' : ''">
            <tr>
              <th
                scope="col"
                class="px-4 py-2.5 font-medium"
                ref="headerRefs"
                :key="`header-${column.fieldName}`"
                v-for="column in columns"
                :aria-sort="getAriaSort(column)"
                :class="{ 'cursor-pointer select-none afcl-table-header-sortable': isColumnSortable(column) }"
                @click="onHeaderClick(column)"
              >
                <slot v-if="$slots[`header:${column.fieldName}`]" :name="`header:${column.fieldName}`" :column="column" />

                <span v-else class="inline-flex items-center">
                  {{ column.label }}
                  <span v-if="isColumnSortable(column)" class="text-lightTableHeadingText dark:text-darkTableHeadingText">
                    <!-- Unsorted -->
                    <IconChevronsUpDown v-if="currentSortField !== column.fieldName" class="w-3.5 h-3.5 ms-1 opacity-40" aria-hidden="true" />

                    <!-- Sorted ascending -->
                    <IconArrowUp v-else-if="currentSortDirection === 'asc'" class="w-3.5 h-3.5 ms-1" aria-hidden="true" />

                    <!-- Sorted descending -->
                    <IconArrowUp v-else class="w-3.5 h-3.5 ms-1 rotate-180" aria-hidden="true" />
                  </span>
                </span>
              </th>
            </tr>
          </thead>
          <tbody>
            <SkeleteLoader 
              v-if="isLoading || props.isLoading" 
              :rows="pageSize" 
              :columns="columns.length" 
              :row-heights="rowHeights"
              :column-widths="columnWidths"
            />
            <tr v-else-if="!isLoading && !props.isLoading && dataPage.length === 0" class="afcl-table-empty-body">
              <td :colspan="columns.length" class="px-6 py-12 text-center">
                <div class="flex flex-col items-center justify-center text-lightTableText dark:text-darkTableText">
                  <IconRows3 class="w-6 h-6 mb-3 text-lightTablePaginationText dark:text-darkTablePaginationText" />
                  <p class="text-sm">{{ $t('No data available') }}</p>
                </div>
              </td>
            </tr>
            <tr
              v-else="!isLoading && !props.isLoading"
              v-for="(item, index) in dataPage"
              :key="`row-${index}`"
              ref="rowRefs"
              :class="{
                'afcl-table-body odd:bg-lightTableOddBackground odd:dark:bg-darkTableOddBackground even:bg-lightTableEvenBackground even:dark:bg-darkTableEvenBackground': evenHighlights,
                'border-b border-lightTableBorder dark:border-darkTableBorder': index !== dataPage.length - 1 || totalPages > 1,
              }"
              @click="tableRowClick(item)"
            >
              <td class="px-4 py-3" :key="`cell-${index}-${column.fieldName}`"
                v-for="column in props.columns"
              >
                <slot v-if="$slots[`cell:${column.fieldName}`]" 
                  :name="`cell:${column.fieldName}`" 
                  :item="item" :column="column"
                >
                </slot>
                <span v-else-if="!isLoading || props.isLoading" >
                  {{ getByPath(item, column.fieldName) }}
                </span>
                <div v-else>
                  <div class=" w-full">
                    <Skeleton class="h-4" />
                  </div>
                </div>
              </td>
            </tr>
          </tbody>
      </table>
    <nav class="afcl-table-pagination-container bg-lightTableBackground dark:bg-darkTableBackground pt-2 flex flex-col gap-2 items-center sm:flex-row justify-center sm:justify-between px-4 pb-4" 
      v-if="totalPages > 1"
      :aria-label="$t('Table navigation')"
      :class="makePaginationSticky ? 'sticky bottom-0 pt-4' : ''"
    >
    <i18n-t 
      keypath="Showing {from} to {to} of {total}" tag="span" class="afcl-table-pagination-text text-sm font-normal text-center text-lightTablePaginationText dark:text-darkTablePaginationText sm:mb-4 md:mb-0 block w-full md:inline md:w-auto"
    >
      <template #from><span class="font-semibold text-lightTablePaginationNumeration dark:text-darkTablePaginationNumeration">{{ Math.min((currentPage - 1) * props.pageSize + 1, dataResult.total) }}</span></template>
      <template #to><span class="font-semibold text-lightTablePaginationNumeration dark:text-darkTablePaginationNumeration">{{ Math.min(currentPage * props.pageSize, dataResult.total) }}</span></template>
      <template #total><span class="font-semibold text-lightTablePaginationNumeration dark:text-darkTablePaginationNumeration">{{ dataResult.total }}</span></template>
    </i18n-t>
    <div class="af-pagination-container flex flex-row items-center xs:flex-row xs:justify-between xs:items-center gap-3">
      <div class="inline-flex" :class="blockPagination ? 'pointer-events-none select-none opacity-50' : ''">
          <!-- Buttons -->
          <button
            class="flex items-center h-7 focus-visible:z-20 focus-visible:ring-[3px] focus-visible:ring-lightFocusRing dark:focus-visible:ring-darkFocusRing px-2.5 gap-1 text-sm font-medium text-lightActivePaginationButtonText focus:outline-none bg-lightActivePaginationButtonBackground border-r-0 rounded-s-default hover:opacity-90 dark:bg-darkActivePaginationButtonBackground dark:text-darkActivePaginationButtonText disabled:opacity-50"
            @click="currentPage--; pageInput = currentPage.toString();" 
            :disabled="currentPage <= 1 || blockPagination">
            <IconChevronLeft class="w-4 h-4 rtl:rotate-180" aria-hidden="true" />
          </button>
          <button
            class="flex items-center h-7 focus-visible:z-20 focus-visible:ring-[3px] focus-visible:ring-lightFocusRing dark:focus-visible:ring-darkFocusRing px-3 text-sm font-medium tabular-nums text-lightUnactivePaginationButtonText focus:outline-none bg-lightUnactivePaginationButtonBackground border-r-0  border border-lightUnactivePaginationButtonBorder hover:bg-lightUnactivePaginationButtonHoverBackground hover:text-lightUnactivePaginationButtonHoverText dark:bg-darkUnactivePaginationButtonBackground dark:text-darkUnactivePaginationButtonText dark:border-darkUnactivePaginationButtonBorder dark:hover:text-darkUnactivePaginationButtonHoverText dark:hover:bg-darkUnactivePaginationButtonHoverBackground disabled:opacity-50"
            @click="switchPage(1); pageInput = currentPage.toString();" 
            :disabled="currentPage <= 1 || blockPagination">
            <!-- <IconChevronDoubleLeftOutline class="w-4 h-4" /> -->
            1
          </button>
          <input
            type="text"
            v-model="pageInput"
            :style="{ width: `${Math.max(1, pageInput.length+4)}ch` }"
            class="min-w-10 outline-none inline-block w-auto h-7 px-3 text-sm font-medium tabular-nums text-center text-lightTablePaginationInputText border border-lightTablePaginationInputBorder bg-lightTablePaginationInputBackground dark:border-darkTablePaginationInputBorder dark:text-darkTablePaginationInputText dark:bg-darkTablePaginationInputBackground z-10"
            @keydown="onPageKeydown($event)"
            @blur="validatePageInput()"
          >
          </input>

          <button
            class="flex items-center h-7 focus-visible:z-20 focus-visible:ring-[3px] focus-visible:ring-lightFocusRing dark:focus-visible:ring-darkFocusRing px-3 text-sm font-medium tabular-nums text-lightUnactivePaginationButtonText focus:outline-none bg-lightUnactivePaginationButtonBackground border-l-0  border border-lightUnactivePaginationButtonBorder hover:bg-lightUnactivePaginationButtonHoverBackground hover:text-lightUnactivePaginationButtonHoverText dark:bg-darkUnactivePaginationButtonBackground dark:text-darkUnactivePaginationButtonText dark:border-darkUnactivePaginationButtonBorder dark:hover:text-darkUnactivePaginationButtonHoverText dark:hover:bg-darkUnactivePaginationButtonHoverBackground disabled:opacity-50"
            @click="currentPage = totalPages; pageInput = currentPage.toString();" 
            :disabled="currentPage >= totalPages || blockPagination"
          >
            {{ totalPages }}

          </button>
          <button
            class="flex items-center h-7 focus-visible:z-20 focus-visible:ring-[3px] focus-visible:ring-lightFocusRing dark:focus-visible:ring-darkFocusRing px-2.5 gap-1 text-sm font-medium text-lightActivePaginationButtonText focus:outline-none bg-lightActivePaginationButtonBackground border-l-0 rounded-e-default hover:opacity-90 dark:bg-darkActivePaginationButtonBackground dark:text-darkActivePaginationButtonText disabled:opacity-50"
            @click="currentPage++; pageInput = currentPage.toString();" 
            :disabled="currentPage >= totalPages || blockPagination"
          >
            <IconChevronRight class="w-4 h-4 rtl:rotate-180" aria-hidden="true" />
          </button>
        </div>
      </div>
    </nav>
  </div>
</template>

<script setup lang="ts">
  import { ref, computed, useTemplateRef, watch, onMounted } from 'vue';
  import SkeleteLoader from '@/components/SkeleteLoader.vue';
  import Skeleton from './Skeleton.vue';
  import { IconRows3, IconChevronLeft, IconChevronRight, IconChevronsUpDown, IconArrowUp } from '@iconify-prerendered/vue-lucide';

  defineExpose({
    refreshTable
  })

  const props = withDefaults(
    defineProps<{
      columns: {
        label: string,
        fieldName: string,
        sortable?: boolean,
      }[],
      data: {
        [key: string]: any,
      }[] | ((params: { offset: number, limit: number, sortField?: string, sortDirection?: 'asc' | 'desc' }, abortSignal?: AbortSignal) => Promise<{data: {[key: string]: any}[], total: number}>),
      evenHighlights?: boolean,
      pageSize?: number,
      isLoading?: boolean,
      defaultSortField?: string,
      defaultSortDirection?: 'asc' | 'desc',
      makeHeaderSticky?: boolean,
      makePaginationSticky?: boolean,
      blockPaginationOnLoading?: boolean,
    }>(), {
      evenHighlights: true,
      pageSize: 5,
      blockPaginationOnLoading: true,
    }
  );

  const pageInput = ref('1');
  const rowRefs = useTemplateRef<HTMLElement[]>('rowRefs');
  const headerRefs = useTemplateRef<HTMLElement[]>('headerRefs');
  const rowHeights = ref<number[]>([]);
  const columnWidths = ref<number[]>([]);
  const currentPage = ref(1);
  const isLoading = ref(false);
  const dataResult = ref<{data: {[key: string]: any}[], total: number}>({data: [], total: 0});
  const currentSortField = ref<string | undefined>(props.defaultSortField);
  const firstSortDirection = props.defaultSortDirection ?? 'asc'; // the prop itself may follow the current direction
  const currentSortDirection = ref<'asc' | 'desc'>(firstSortDirection);
  const oldAbortController = ref<AbortController | null>(null);

  const blockPagination = computed(() => (isLoading.value || props.isLoading) && props.blockPaginationOnLoading);

  onMounted(() => {
    // If defaultSortField points to a non-sortable column, ignore it
    if (currentSortField.value) {
      const col = props.columns?.find(c => c.fieldName === currentSortField.value);
      if (!col || !isColumnSortable(col)) {
        currentSortField.value = undefined;
      }
    }
    refresh();
  });

  watch([currentPage, () => props.data], async () => {
    refresh();
  });

  watch(() => props.pageSize, refreshTable);

  watch(() => currentPage.value, () => {
    rowHeights.value = !rowRefs.value ? [] : rowRefs.value.map((el: HTMLElement) => el.offsetHeight);
    columnWidths.value = !headerRefs.value ? [] : headerRefs.value.map((el: HTMLElement) => el.offsetWidth);
  });

  watch([isLoading, () => props.isLoading], () => {
    emit('update:tableLoading', isLoading.value || props.isLoading);
  });

  watch([() => currentSortField.value, () => currentSortDirection.value], () => {
    const needsPageReset = currentPage.value !== 1;
    if (needsPageReset) {
      currentPage.value = 1;
    } else {
      refresh();
    }
    emit('update:sortField', currentSortField.value);
    emit('update:sortDirection', currentSortField.value ? currentSortDirection.value : undefined);
    const field = currentSortField.value ?? null;
    const direction = currentSortField.value ? currentSortDirection.value : null;
    emit('sort-change', { field, direction });
  }, { immediate: false });

  const totalPages = computed(() => {
    return dataResult.value?.total ? Math.ceil(dataResult.value.total / props.pageSize) : 1;
  });

  const dataPage = computed(() => {
    return dataResult.value?.data;
  });

  function switchPage(p: number) {
    currentPage.value = p;
    pageInput.value = p.toString();
  }

  const emit = defineEmits([
    'update:tableLoading',
    'update:sortField',
    'update:sortDirection',
    'sort-change',
    'clickTableRow'
  ]);

  function validatePageInput() {
    const newPage = parseInt(pageInput.value) || 1;
    const validPage = Math.max(1, Math.min(newPage, totalPages.value));
    currentPage.value = validPage;
    pageInput.value = validPage.toString();
  }

  watch(() => currentPage.value, (newPage) => {
    pageInput.value = newPage.toString();
  });

  async function onPageKeydown(event: any) {
    if (event.key === 'Enter') {
      event.preventDefault();
      validatePageInput();
      event.target.blur();
    } else if (event.key?.length === 1 && !/\d/.test(event.key) && !event.ctrlKey && !event.metaKey) {
      // a typed character which is not a digit; Delete, Home, Tab and other control keys have longer names
      event.preventDefault();
    }
  }

  async function refresh() {
    if (typeof props.data === 'function') {
      isLoading.value = true;
      const abortController = new AbortController();
      if (oldAbortController.value) {
        oldAbortController.value.abort();
      }
      oldAbortController.value = abortController;
      // a failed request shows no rows, the page buttons stay
      let result = { data: [] as {[key: string]: any}[], total: dataResult.value.total };
      try {
        const response = await props.data(
          {
            offset: (currentPage.value - 1) * props.pageSize,
            limit: props.pageSize,
            sortField: currentSortField.value,
            ...(currentSortField.value ? { sortDirection: currentSortDirection.value } : {}),
          }, 
          abortController.signal
        );
        if (response?.data) {
          result = response;
        }
      } finally {
        // a newer request shows its own result
        if (!abortController.signal.aborted) {
          isLoading.value = false;
          dataResult.value = result;
        }
      }
    } else if (typeof props.data === 'object' && Array.isArray(props.data)) {
      const start = (currentPage.value - 1) * props.pageSize;
      const end = start + props.pageSize;
      const total = props.data.length;
      const sorted = sortArrayData(props.data, currentSortField.value, currentSortDirection.value);
      dataResult.value = { data: sorted.slice(start, end), total };
    }
    if (dataResult.value?.total > 0) currentPage.value = Math.min(currentPage.value, totalPages.value); // an empty result keeps the page: the data can be on its way
  }

  function refreshTable() {
    if ( currentPage.value !== 1 ) {
      currentPage.value = 1;
    } else {
      refresh();
    }
  }

function isColumnSortable(col:{fieldName:string; sortable?:boolean}) {
  // Sorting is controlled per column; default is NOT sortable. Enable with `sortable: true`.
  return col.sortable === true;
}

function onHeaderClick(col:{fieldName:string; sortable?:boolean}) {
  if (!isColumnSortable(col)) return;
  if (currentSortField.value !== col.fieldName) {
    currentSortField.value = col.fieldName;
    currentSortDirection.value = props.defaultSortDirection ?? 'asc';
  } else {
    currentSortDirection.value =
      currentSortDirection.value === firstSortDirection ? (currentSortDirection.value === 'asc' ? 'desc' : 'asc') :
      currentSortField.value ? (currentSortField.value = undefined, props.defaultSortDirection ?? 'asc') :
      'asc';
  }
}

function getAriaSort(col:{fieldName:string; sortable?:boolean}) {
  if (!isColumnSortable(col)) return undefined;
  if (currentSortField.value !== col.fieldName) return 'none';
  return currentSortDirection.value === 'asc' ? 'ascending' : 'descending';
}

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });

// fieldName may be a dot path into nested objects, e.g. 'user.address.city'
function getByPath(o:any, p:string) {
  return p.split('.').reduce((a:any,k)=>a?.[k], o);
}

function sortArrayData(data:any[], sortField?:string, dir:'asc'|'desc'='asc') {
  if (!sortField) return data;
  return [...data].sort((a,b) => {
    const av = getByPath(a, sortField), bv = getByPath(b, sortField);
    // Handle null/undefined values
    if (av == null && bv == null) return 0;
    // Handle null/undefined values
    if (av == null) return 1; if (bv == null) return -1;
    // Data types
    if (av instanceof Date && bv instanceof Date) return dir === 'asc' ? av.getTime() - bv.getTime() : bv.getTime() - av.getTime();
    // Strings and numbers
    if (typeof av === 'number' && typeof bv === 'number') return dir === 'asc' ? av - bv : bv - av;
    const cmp = collator.compare(String(av), String(bv));
    return dir === 'asc' ? cmp : -cmp;
  });
}

function tableRowClick(row: any) {
  emit("clickTableRow", row)
}
</script>
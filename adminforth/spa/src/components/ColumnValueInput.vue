<template>
  <div class="flex" :class="{ 'opacity-50' : column.editReadonly && source === 'edit', '[&_:is(textarea,[type=number])]:[-webkit-text-security:disc]': column.masked && !unmasked[column.name] && !column.components?.[source]?.file }">
    <component
      v-if="column?.components?.[props.source]?.file"
      :is="getCustomComponent(column.components[props.source])"
      :column="column"
      :value="value"
      @update:value="$emit('update:modelValue', $event)"
      @update:recordFieldValue="$emit('update:recordFieldValue', $event)"
      :meta="column.components[props.source].meta"
      :record="currentValues"
      :resource="coreStore.resource"
      :adminUser="coreStore.adminUser"
      :readonly="(column.editReadonly && source === 'edit') || readonly"
      @update:inValidity="$emit('update:inValidity', $event)"
      @update:emptiness="$emit('update:emptiness', $event)"
    />
    <Select
      v-else-if="column.foreignResource"
      ref="input"
      :key="`select-${column.name}-${source}-${column.foreignResource?.name || column.foreignResource?.table || ''}`"
      class="w-full min-w-24 max-w-xs"
      :options="selectOptions"
      :searchDisabled="!column.foreignResource.searchableFields"
      :searchedFor="onSearchInput?.[column.name] && !columnLoadingState?.[column.name]?.searchFailed ? columnLoadingState?.[column.name]?.searchTerm ?? '' : undefined"
      @scroll-near-end="(searchTerm) => loadMoreOptions && loadMoreOptions(column.name, searchTerm)"
      @search="(searchTerm) => {
        if (column.foreignResource.searchableFields && onSearchInput && onSearchInput[column.name]) {
          onSearchInput[column.name](searchTerm);
        }
      }"
      teleportToBody
      :placeholder = "selectOptions.length ?$t('Select...'): $t('There are no options available')"
      :modelValue="value"
      :readonly="(column.editReadonly && source === 'edit') || readonly"
      @update:modelValue="$emit('update:modelValue', $event)"
      disableTogleOfSelectedItem
    >
      <template #extra-item v-if="columnLoadingState && columnLoadingState[column.name]?.loading">
        <div class="text-center text-lightDropdownButtonsPlaceholderText dark:text-darkDropdownButtonsPlaceholderText py-2 flex items-center justify-center gap-2">
          <Spinner class="w-4 h-4" />
          {{ $t('Loading...') }}
        </div>
      </template>
    </Select>
    <Select
      v-else-if="column.enum"
      ref="input"
      class="w-full min-w-24 max-w-xs"
      :options="selectOptions"
      teleportToBody
      :modelValue="value"
      :readonly="(column.editReadonly && source === 'edit') || readonly"
      @update:modelValue="$emit('update:modelValue', $event)"
      disableTogleOfSelectedItem
    />
    <Select
      v-else-if="(type || column.type) === 'boolean'"
      ref="input"
      class="w-full min-w-24 max-w-xs"
      :options="getBooleanOptions(column)"
      teleportToBody
      :modelValue="value"
      :readonly="(column.editReadonly && source === 'edit') || readonly"
      @update:modelValue="$emit('update:modelValue', $event)"
      disableTogleOfSelectedItem
    />
    <Input
      v-else-if="['integer'].includes(type || column.type)"
      ref="input"
      type="number"
      step="1"
      class="w-40"
      placeholder="0"
      :fullWidth="true"
      :min="![undefined, null].includes(column.minValue) ? column.minValue : null"
      :max="![undefined, null].includes(column.maxValue) ? column.maxValue : null"
      :prefix="column.inputPrefix"
      :suffix="column.inputSuffix"
      :readonly="(column.editReadonly && source === 'edit') || readonly"
      :modelValue="value"
      @update:modelValue="$emit('update:modelValue', $event)"
    />
    <DatePicker
      v-else-if="['datetime', 'date', 'time'].includes(type || column.type)"
      ref="input"
      :type="type || column.type"
      :modelValue="value"
      auto-hide
      @update:modelValue="$emit('update:modelValue', $event ?? null)"
      :readonly="(column.editReadonly && source === 'edit') || readonly"
    />
    <Input
      v-else-if="(type || column.type) === 'decimal'"
      ref="input"
      type="number"
      inputmode="decimal"
      class="w-40"
      placeholder="0.0"
      :fullWidth="true"
      :prefix="column.inputPrefix"
      :suffix="column.inputSuffix"
      :modelValue="value == null ? null : value.toString().replace(/(\.[0-9]*[1-9])0+$|\.0+$/, '$1')"
      @update:modelValue="(val: string | number | null | undefined) => $emit('update:modelValue', val == null || (typeof val === 'number' && Number.isNaN(val)) ? '' : String(val))"
      :readonly="(column.editReadonly && source === 'edit') || readonly"
    />
    <Input
      v-else-if="(type || column.type) === 'float'"
      ref="input"
      type="number"
      step="0.1"
      class="w-40"
      placeholder="0.0"
      :fullWidth="true"
      :min="![undefined, null].includes(column.minValue) ? column.minValue : null"
      :max="![undefined, null].includes(column.maxValue) ? column.maxValue : null"
      :prefix="column.inputPrefix"
      :suffix="column.inputSuffix"
      :modelValue="value"
      @update:modelValue="$emit('update:modelValue', $event)"
      :readonly="(column.editReadonly && source === 'edit') || readonly"
    />
    <Textarea
      v-else-if="['text', 'richtext'].includes(type || column.type)"
      class="max-w-2xl"
      :placeholder="$t('Text')"
      :modelValue="value"
      @update:modelValue="$emit('update:modelValue', $event)"
      :readonly="(column.editReadonly && source === 'edit') || readonly"
    />
    <Textarea
      v-else-if="['json'].includes(type || column.type)"
      class="max-w-2xl"
      :placeholder="$t('Text')"
      :modelValue="value && typeof value === 'object' ? JSON.stringify(value, null, 2) : value"
      @update:modelValue="$emit('update:modelValue', $event)"
      :readonly="(column.editReadonly && source === 'edit') || readonly"
    />
    <Input
      v-else
      ref="input"
      :type="!column.masked || unmasked[column.name] ? 'text' : 'password'"
      class="w-full max-w-xl"
      :fullWidth="true"
      :placeholder="$t('Text')"
      :prefix="column.inputPrefix"
      :suffix="column.inputSuffix"
      :modelValue="value"
      @update:modelValue="$emit('update:modelValue', $event)"
      :autocomplete="column.masked ? 'new-password' : 'off'"
      data-1p-ignore
      data-lpignore="true"
      data-bwignore
      data-form-type="other"
      :readonly="(column.editReadonly && source === 'edit') || readonly"
      @focus="onFocusHandler($event, column, source)"
    />

    <button
      v-if="deletable"
      type="button"
      class="h-6 inset-y-2 right-0 flex items-center px-2 pt-4 z-index-100 focus:outline-none"
      @click="$emit('delete')"
    >
      <IconTrash2 class="w-4 h-4 text-lightInputIconColor hover:text-lightInputText dark:text-darkInputIconColor dark:hover:text-darkInputText"/>
    </button>
    <button
      v-else-if="column.masked"
      type="button"
      @click="$emit('update:unmasked')"
      class="h-6 inset-y-2 right-0 flex items-center px-2 pt-4 z-index-100 focus:outline-none"
    >
      <IconEye class="w-4 h-4 text-lightInputIconColor hover:text-lightInputText dark:text-darkInputIconColor dark:hover:text-darkInputText"  v-if="!unmasked[column.name]"/>
      <IconEyeOff class="w-4 h-4 text-lightInputIconColor hover:text-lightInputText dark:text-darkInputIconColor dark:hover:text-darkInputText" v-else />
    </button>
  </div>
</template>

<script setup lang="ts">
  import { IconEyeOff, IconEye, IconTrash2 } from '@iconify-prerendered/vue-lucide';
  import DatePicker from "@/afcl/DatePicker.vue";
  import Select from '@/afcl/Select.vue';
  import Input from '@/afcl/Input.vue';
  import Spinner from '@/afcl/Spinner.vue';
  import Textarea from '@/afcl/Textarea.vue';
  import { computed, ref, inject } from 'vue';
  import { getCustomComponent } from '@/utils';
  import { useI18n } from 'vue-i18n';
  import { useCoreStore } from '@/stores/core';

  const coreStore = useCoreStore();

  const { t } = useI18n();

  const props = withDefaults(
    defineProps<{
      source: 'create' | 'edit',
      column: any,
      type?: string,
      value: any,
      currentValues: any,
      mode: 'create' | 'edit',
      columnOptions: any,
      unmasked: any,
      deletable?: boolean,
      readonly?: boolean,
    }>(),
    {
      type: undefined,
      deletable: false,
      readonly: false,
    }
  );

  const columnLoadingState = inject('columnLoadingState', {} as any);
  const onSearchInput = inject('onSearchInput', {} as any);

  const loadMoreOptions = inject('loadMoreOptions', (() => {}) as any);

const input = ref<HTMLInputElement | null>(null);
  const getBooleanOptions = (column: any) => {
    const options: Array<{ label: string; value: boolean | null }> = [
      { label: t('Yes'), value: true },
      { label: t('No'), value: false },
    ];
    if (!column.required[props.mode] && !column.isArray?.enabled) {
      options.push({ label: t('Unset'), value: null });
    }
    return options;
  };

  const formatSelectOptions = (options: any, column: any) => {
    const optionsToReturn = [...options];
    if (!column.required[props.mode] && !column.isArray?.enabled) {
      if (!optionsToReturn.some((option: any) => option.value === null)) {
        // the server sends 'Unset' when the config has no unsetLabel, this word is translated here
        optionsToReturn[column.foreignResource ? 'unshift' : 'push']({ label: [undefined, 'Unset'].includes(column.foreignResource?.unsetLabel) ? t('Unset') : column.foreignResource.unsetLabel, value: null });
      }
    }
    return optionsToReturn;
  };

  // Select resets the typed search text when it gets a new array
  const selectOptions = computed(() => formatSelectOptions((props.column.foreignResource ? props.columnOptions[props.column.name] : props.column.enum) || [], props.column));

  function onFocusHandler(event:FocusEvent, column:any, source:string, ) {
    const focusedInput = event.target as HTMLInputElement; 
    if(!focusedInput) return;  
    if (column.editReadonly && source === 'edit') return;  
    else {
      focusedInput.removeAttribute('readonly'); 
    }
  }

  function focus() {
    if (input.value?.focus) input.value?.focus();
  }

  defineExpose({
    focus,
  });
</script>
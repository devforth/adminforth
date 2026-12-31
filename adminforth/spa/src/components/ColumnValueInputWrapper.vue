<template>
  <template v-if="column.isArray?.enabled">
    <div class="flex flex-col">
      <ColumnValueInput
        v-for="(arrayItemValue, arrayItemIndex) in currentValues[column.name]"
        :key="itemState(arrayItemIndex).key"
        ref="arrayItemRefs"
        :class="{'mt-2': arrayItemIndex}"
        :source="source"
        :column="column"
        :type="column.isArray.itemType"
        :value="arrayItemValue"
        :currentValues="currentValues"
        :mode="mode"
        :columnOptions="columnOptions"
        :unmasked="unmasked"
        :deletable="!(column.editReadonly && (source === 'edit' || readonly))"
        @update:modelValue="setCurrentValue(column.name, $event, arrayItemIndex)"
        @update:recordFieldValue="recordFieldValueUpdate"
        @update:unmasked="$emit('update:unmasked', column.name)"
        @update:inValidity="itemState(arrayItemIndex).inValidity = $event; reportInValidity()"
        @update:emptiness="itemState(arrayItemIndex).emptiness = $event; $emit('update:emptiness', { name: column.name, value: $event })"
        @delete="deleteHandler(arrayItemIndex)"
      />
    </div>
    <div class="flex items-center">
      <Button
        v-if="!(column.editReadonly && (source === 'edit' || readonly))"
        type="button"
        variant="secondary"
        class="me-2"
        :class="{'mt-2': currentValues[column.name].length}"
        @click="addArrayItem"
      >
      <IconPlus class="w-4 h-4"/>
        {{ $t('Add') }}
      </Button>
    </div>
  </template>
  
  <ColumnValueInput
    v-else
    :readonly="props.readonly"
    :source="source"
    :column="column"
    :value="currentValues[column.name]"
    :currentValues="currentValues"
    :mode="mode"
    :columnOptions="columnOptions"
    :unmasked="unmasked"
    @update:modelValue="setCurrentValue(column.name, $event)"
    @update:recordFieldValue="recordFieldValueUpdate"
    @update:unmasked="$emit('update:unmasked', column.name)"
    @update:inValidity="$emit('update:inValidity', { name: column.name, value: $event })"
    @update:emptiness="$emit('update:emptiness', { name: column.name, value: $event })"
  />
  <div v-if="columnsWithErrors && columnsWithErrors[column.name] && validatingMode && !isValidating" class="af-invalid-field-message mt-1 text-xs text-lightInputErrorColor dark:text-darkInputErrorColor">{{ columnsWithErrors[column.name] }}</div>
  <Spinner v-if="shouldWeShowSpinner" class="w-4 mt-1"/>
  <div v-if="column.editingNote && column.editingNote[mode]" class="mt-1 text-xs text-lightInputIconColor dark:text-darkInputIconColor">{{ column.editingNote[mode] }}</div>
</template>
  
<script setup lang="ts">
  import { IconPlus } from '@iconify-prerendered/vue-lucide';
  import ColumnValueInput from "./ColumnValueInput.vue";
  import { ref, watch, nextTick } from 'vue';
  import { Spinner, Button } from '@/afcl';
  
  const props = defineProps<{
    source: 'create' | 'edit',
    column: any,
    currentValues: any,
    mode: 'create' | 'edit',
    columnOptions: any,
    unmasked: any,
    setCurrentValue: Function,
    readonly?: boolean,
    columnsWithErrors: Record<string, string>,
    isValidating: boolean,
    validatingMode: boolean,
  }>();

  const shouldWeShowSpinner = ref(false);


  watch(() => props.currentValues[props.column.name], async (newVal) => {
    await nextTick();
    if (props.isValidating) {
      shouldWeShowSpinner.value = true;
    }
  });

  watch(() => [props.isValidating], () => {
    if (!props.isValidating) {
      shouldWeShowSpinner.value = false;
    }
  });
  
  const emit = defineEmits(['update:unmasked', 'update:inValidity', 'update:emptiness', 'focus-last-input']);
  
  const arrayItemRefs = ref<HTMLInputElement[]>([]);
  
  async function addArrayItem() {
    props.setCurrentValue(props.column.name, props.currentValues[props.column.name], props.currentValues[props.column.name].length);
    await nextTick();
    arrayItemRefs.value[arrayItemRefs.value.length - 1].focus();
  }

  function recordFieldValueUpdate({ fieldName, fieldValue }: { fieldName: string; fieldValue: any }) {
    props.setCurrentValue(fieldName, fieldValue);
  }

  // the index is no key: an item keeps its key and the last reports of its component when an item before it is removed
  const itemStates: { key: number, inValidity?: any, emptiness?: boolean }[] = [];
  let lastItemKey = 0;
  const itemState = (index: any) => itemStates[index] ??= { key: lastItemKey++ };

  function reportInValidity() {
    const inValidity = props.currentValues[props.column.name].map((_: any, index: number) => itemState(index).inValidity).find(Boolean);
    emit('update:inValidity', { name: props.column.name, value: inValidity ?? false });
  }

  function deleteHandler(arrayItemIndex: number | string) {
    const [removed] = itemStates.splice(Number(arrayItemIndex), 1);
    props.setCurrentValue(props.column.name, props.currentValues[props.column.name].filter((_: any, index: any) => index !== arrayItemIndex));
    // the removed component can not take its reports back
    if (removed.inValidity) reportInValidity();
    if (removed.emptiness && props.currentValues[props.column.name].length) emit('update:emptiness', { name: props.column.name, value: false });
  }
</script> 
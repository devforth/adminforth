<template>
  <textarea
    ref="input"
    class="afcl-textarea bg-surface border border-border-control text-text placeholder-text-faint text-sm leading-5 rounded-default block w-full px-2.5 py-2 shadow-customLight hover:border-border-control-hover focus:outline-hidden focus:ring-[3px] focus:ring-ring focus:border-primary transition-colors"
    :class="`${readonly ? 'opacity-50' : ''} ${isIos ? 'text-md' : 'text-sm'}`"
    :placeholder="placeholder"
    :value="modelValue"
    @input="$emit('update:modelValue', ($event.target as HTMLTextAreaElement).value)"
    :readonly="readonly"
  />
</template>

<script setup lang="ts">
import { ref } from 'vue';
import { useCoreStore } from '@/stores/core';

const coreStore = useCoreStore();
const isIos = coreStore.isIos;

const props = defineProps<{
  modelValue: string
  readonly?: boolean
  placeholder?: string
}>()

const emit = defineEmits<{
  (e: 'update:modelValue', value: string): void
}>()

const input = ref<HTMLTextAreaElement | null>(null)

defineExpose({
  focus: () => input.value?.focus(),
})
</script>

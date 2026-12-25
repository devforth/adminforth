<template>
  <span v-bind="restAttrs" :class="rootClasses">
    <slot></slot>
  </span>
</template>

<script setup lang="ts">
import { computed, useAttrs } from 'vue';
import { type ClassNameValue } from 'tailwind-merge';
import { mergeClasses } from './classMerge';

export type BadgeVariant = 'default' | 'success' | 'warning' | 'danger' | 'accent' | 'muted';

defineOptions({ inheritAttrs: false });

const props = withDefaults(defineProps<{
  variant?: BadgeVariant;
}>(), {
  variant: 'default',
});

const VARIANT_CLASSES: Record<BadgeVariant, string> = {
  default: 'bg-surface text-text-secondary border-border',
  success: 'bg-success-soft text-success border-success-border',
  warning: 'bg-warning-soft text-warning border-warning-border',
  danger: 'bg-danger-soft text-danger border-danger-border',
  accent: 'bg-primary/10 text-primary border-primary/30',
  muted: 'bg-surface-hover text-text-muted border-transparent',
};

const attrs = useAttrs();
const restAttrs = computed(() => {
  const { class: _class, ...rest } = attrs;
  return rest;
});

const rootClasses = computed(() => mergeClasses(
  'afcl-badge inline-flex items-center gap-1 whitespace-nowrap px-2 h-5 rounded-full border text-xs font-medium',
  VARIANT_CLASSES[props.variant],
  attrs.class as ClassNameValue,
));
</script>

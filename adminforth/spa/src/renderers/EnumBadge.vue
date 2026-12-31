<template>
  <span v-if="badges.length" class="inline-flex flex-wrap gap-1">
    <Badge v-for="(badge, index) in badges" :key="index" :variant="meta.variants?.[badge.value]">{{ badge.label }}</Badge>
  </span>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import Badge, { type BadgeVariant } from '@/afcl/Badge.vue';
import type { AdminForthResourceColumnCommon } from '@/types/Common';

const props = defineProps<{
  column: AdminForthResourceColumnCommon;
  record: Record<string, any>;
  meta: { variants?: Record<string, BadgeVariant> };
}>();

// an array column has one badge for each item
const badges = computed(() => [props.record[props.column.name]].flat()
  .filter((value) => value != null)
  .map((value) => ({ value, label: props.column.enum!.find((item) => item.value === value)?.label ?? value }))
  .filter((badge) => badge.label !== ''));
</script>

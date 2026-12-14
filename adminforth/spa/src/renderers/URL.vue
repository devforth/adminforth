<template>
  <a v-if="url && SAFE_URL_RE.test(url)" :href="url"
    class="text-blue-500 hover:underline overflow-ellipsis overflow-hidden whitespace-nowrap inline-block max-w-full"
  >{{ url }}</a>
  <span v-else-if="url"
    class="overflow-ellipsis overflow-hidden whitespace-nowrap inline-block max-w-full"
  >{{ url }}</span>
</template>

<script setup>
import { computed } from 'vue';

// the value is user data: a javascript: or data: href would run code in the viewer's session on click
const SAFE_URL_RE = /^(https?|mailto):/i;

const props = defineProps({
  record: Object,
  resource: Object,
  adminUser: Object,
  meta: Object,
  column: Object
});

const url = computed(() => props.record[props.column.name]);
</script>

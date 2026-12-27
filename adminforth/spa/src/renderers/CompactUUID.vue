<template>
  <Tooltip>
    <span class="flex items-center gap-1.5 font-mono text-[12.5px]">
      {{ visualValue }} <IconCopy @click.stop="copyToCB" class="min-w-4 w-4 h-4 cursor-pointer text-lightInputIconColor hover:text-lightInputText dark:text-darkInputIconColor dark:hover:text-darkInputText transition-colors" v-if="visualValue"/>
    </span>
    <template #tooltip v-if="visualValue">
      {{ props.record[props.column.name] }}
    </template>
  </Tooltip>
  
</template>

<script setup lang="ts">

import { computed, ref, onMounted, nextTick } from 'vue';
import { IconCopy } from '@iconify-prerendered/vue-lucide';
import Tooltip from '@/afcl/Tooltip.vue';
import { useAdminforth } from '@/adminforth';
import { useI18n } from 'vue-i18n';

const { t } = useI18n();
const { alert } = useAdminforth();
const visualValue = computed(() => {
  // if lenght is more then 8, show only first 4 and last 4 characters, ... in the middle
  const value = props.record[props.column.name];
  const val = typeof value === 'number' ? String(value) : value;
  if (val && val.length > 8) {
    return `${val.substr(0, 4)}...${val.substr(val.length - 4)}`;
  }
  return val;
});

const props = defineProps(['column', 'record', 'meta', 'resource', 'adminUser']);

const id = ref();

function copyToCB() {
  navigator.clipboard.writeText(props.record[props.column.name]);
  alert({
    message: props.column.primaryKey ? t('ID copied to clipboard') : t('Copied to clipboard'),
    variant: 'success',
  })
}

onMounted(async () => {
  id.value = Math.random().toString(36).substring(7);
  await nextTick();
});

</script>
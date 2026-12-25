<template>
  <div class="afcl-datepicker" :class="{ 'opacity-50': readonly }">
    <label v-if="label" :for="dateInputId" class="block mb-2 text-sm font-medium text-text">{{ label }}</label>
    <div class="flex flex-wrap gap-1.5">
      <DateField
        v-if="type !== 'time'"
        ref="dateField"
        v-model="date"
        class="w-40"
        inputClass="af-pick-date-button"
        :inputId="dateInputId"
        :placeholder="$t('Select date')"
        :disabled="readonly"
        :autoHide="autoHide"
      />
      <TimeField
        v-if="type !== 'date'"
        ref="timeField"
        v-model="time"
        class="w-36"
        inputClass="af-pick-time-button"
        :step="1"
        :disabled="readonly"
      />
    </div>
  </div>
</template>
<script setup lang="ts">
import { ref, computed, watch, useId } from 'vue';
import dayjs, { type Dayjs } from 'dayjs';

import { PICKER_DAY_FORMAT } from '@/utils/dateUtils';
import DateField from './DateField.vue';
import TimeField from './TimeField.vue';

type DatePickerType = 'date' | 'datetime' | 'time';

const props = withDefaults(defineProps<{
  // date, time, or both side by side
  type?: DatePickerType,
  label?: string,
  // closes the calendar once a day is picked
  autoHide?: boolean,
  readonly?: boolean,
}>(), {
  type: 'date',
});

// "2026-10-14" for date, an ISO string in UTC for datetime, "14:20:00" for time
const model = defineModel<string>();

const dateField = ref<InstanceType<typeof DateField>>();
const timeField = ref<InstanceType<typeof TimeField>>();
const dateInputId = useId();

const date = ref<string | null>(null);

const time = ref('');

const value = computed(() => {
  if (props.type === 'time') {
    return formatTime(time.value);
  }

  if (!date.value) {
    return;
  }

  let value = dayjs(date.value);

  if (props.type === 'date') {
    return value.format('YYYY-MM-DD');
  }

  if (time.value) {
    value = addTimeToDate(formatTime(time.value), value)
  }

  return value.utc().toISOString();
})

function updateFromModel() {
  if (!model.value) {
    date.value = null;
    time.value = '';
  } else if (props.type === 'time') {
    time.value = model.value;
  } else {
    const value = dayjs(model.value);
    date.value = value.format(PICKER_DAY_FORMAT);
    time.value = value.format('HH:mm:ss');
  }
}

watch(model, updateFromModel, { immediate: true });

watch(value, () => {
  model.value = value.value;
})

function formatTime(time: string) {
  return time.split(':').map(Number).length === 2 ? time + ':00' : time;
}

function addTimeToDate(time: string, date: Dayjs) {
  const [hours, minutes, seconds] = time.split(':').map(Number)
  return date.hour(hours).minute(minutes).second(seconds)
}

function focus() {
  (props.type === 'time' ? timeField : dateField).value!.focus();
}

defineExpose({
  focus,
});
</script>

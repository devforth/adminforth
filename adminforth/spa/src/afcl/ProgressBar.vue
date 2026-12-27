<template>
  <div class="w-full">
    <div v-if="leftLabel || rightLabel" class="flex justify-between mb-1 text-sm" :class="textClass">
      <span>{{ leftLabel }}</span>
      <span>{{ rightLabel }}</span>
    </div>
    <div class="w-full bg-lightProgressBarUnfilledColor rounded-full h-1.5 dark:bg-darkProgressBarUnfilledColor" :class="props.height ? `h-${props.height}` : ''">
      <div
        class="bg-lightPrimary dark:bg-darkPrimary h-1.5 rounded-full transition-all duration-300 ease-in-out"
        :class="{ 'progress-bar': showAnimation, [`h-${props.height}`]: props.height }"
        :style="{ width: `${Math.min(100, Math.max(0, percentage))}%` }"
      ></div>
    </div>
    <div v-if="showValues || showProgress" class="flex justify-between mt-2">
      <span v-if="showValues" class="text-sm" :class="textClass">{{ formatValue(minValue) }}</span>
      <span v-if="showProgress" class="text-sm" :class="textClass">{{ progressText }}</span>
      <span v-if="showValues" class="text-sm" :class="textClass">{{ formatValue(maxValue) }}</span>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue'

interface Props {
  currentValue: number
  minValue?: number
  maxValue?: number
  leftLabel?: string
  rightLabel?: string
  formatter?: (value: number) => string
  progressFormatter?: (value: number, percentage: number) => string
  showLabels?: boolean
  showValues?: boolean
  showProgress?: boolean
  showAnimation?: boolean
  height?: number
  textClass?: string
}

const props = withDefaults(defineProps<Props>(), {
  minValue: 0,
  maxValue: 100,
  formatter: (value: number) => `${value}`,
  progressFormatter: (value: number, percentage: number) => `${value}`,
  showValues: true,
  showProgress: true,
  textClass: 'text-lightProgressBarText dark:text-darkProgressBarText',
})

const percentage = computed((): number => {
  const min = props.minValue
  const max = props.maxValue
  const percent = Math.floor(((props.currentValue - min) / (max - min)) * 1000) / 10
  return Number.isFinite(percent) ? percent : 0
})

const progressText = computed((): string => {
  const formatter = props.progressFormatter
  return formatter(props.currentValue, percentage.value)
})

const formatValue = (value: number): string => {
  const formatter = props.formatter
  return formatter(value)
}
</script>


<style scoped>
.progress-bar {
  position: relative;
  overflow: hidden;
}

.progress-bar::after {
  content: "";
  position: absolute;
  inset: 0;
  width: 100%;

  background: linear-gradient(
    -45deg,
    transparent 35%,
    rgba(255,255,255,0.4),
    transparent 65%
  );

  transform: translateX(-100%);
  animation: progress-slide 2s linear infinite;
}

@keyframes progress-slide {
  100% {
    transform: translateX(100%);
  }
}
</style>

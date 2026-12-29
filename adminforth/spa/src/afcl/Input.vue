<template>

  <div class="afcl-input-wrapper flex z-0 relative" :class="{'opacity-50' : readonly}">
    <span
        v-if="$slots.prefix || prefix"
        class="inline-flex items-center px-2.5 text-sm text-text-muted bg-surface-hover border border-e-0 border-border-control rounded-s-default">
      <slot name="prefix">{{ prefix }}</slot>
    </span>

    <!-- translate needed for bumping ring above prefix without z-index -->
    <input
      ref="input"
      v-bind="$attrs"
      :type="passwordToggle && revealed ? 'text' : type"
      @input="$emit('update:modelValue', type === 'number' ? numberInputValue(($event.target as HTMLInputElement)?.value) : ($event.target as HTMLInputElement)?.value)"
      :value="modelValue"
      aria-describedby="helper-text-explanation"
      :aria-invalid="invalid || undefined"
      :class="mergeClasses(
        isIos ? 'text-base' : 'text-sm',
        'afcl-input inline-flex bg-surface text-text border shadow-control focus:outline-hidden focus:ring-[3px]',
        'w-20 px-2.5 py-1.5 leading-5 placeholder-text-faint translate-y-0 transition-colors disabled:cursor-not-allowed',
        invalid
          ? 'border-danger focus:border-danger focus:ring-danger/20 dark:focus:ring-danger/30'
          : 'border-border-control hover:border-border-control-hover focus:ring-ring focus:border-primary',
        !$slots.prefix && !prefix && 'rounded-l-default',
        !$slots.suffix && !suffix && 'rounded-r-default',
        ($slots.rightIcon || passwordToggle) && 'pr-10',
        $attrs.class as ClassNameValue,
        // the class is on the wrapper as well: its width sizes the field together with prefix and suffix
        fullWidth && 'w-full',
      )"
      :disabled="readonly"
    >

    <div v-if="$slots.rightIcon" class="absolute inset-y-0 right-0 pr-3 flex items-center">
        <slot name="rightIcon" />
    </div>
    <div v-else-if="passwordToggle" class="absolute inset-y-0 right-0 pr-1 flex items-center">
      <Button
        type="button"
        variant="ghost"
        size="sm"
        iconOnly
        class="afcl-input-password-toggle"
        :aria-label="revealed ? $t('Hide password') : $t('Show password')"
        @click="revealed = !revealed"
        @keydown.enter.stop
      >
        <IconEyeOff v-if="revealed" aria-hidden="true" />
        <IconEye v-else aria-hidden="true" />
      </Button>
    </div>
    <span
        v-if="$slots.suffix || suffix"
        class="inline-flex items-center px-2.5 text-sm text-text-muted bg-surface-hover border border-s-0 border-border-control rounded-e-default">
      <slot name="suffix">{{ suffix }}</slot>
    </span>
    
  </div>
</template>

<script setup lang="ts">

import { ref } from 'vue';
import { IconEye, IconEyeOff } from '@iconify-prerendered/vue-lucide';
import { useCoreStore } from '@/stores/core';
import { type ClassNameValue } from 'tailwind-merge';
import { mergeClasses } from './classMerge';
import { numberInputValue } from './inputValue';
import Button from './Button.vue';

const coreStore = useCoreStore();
const isIos = coreStore.isIos;

const props = defineProps<{
  type: string,
  fullWidth?: boolean,
  modelValue: string | number | null,
  suffix?: string,
  prefix?: string,
  readonly?: boolean,
  // paints the border red, e.g. for a value which did not pass validation
  invalid?: boolean,
  // for type="password": a button on the right shows and hides the value
  passwordToggle?: boolean,
}>()

const input = ref<HTMLInputElement | null>(null)
const revealed = ref(false)

defineExpose({
  focus: () => input.value?.focus(),
});

</script>
  
<template>
  <div class="afcl-checkbox flex items-center relative h-5" :class="{'opacity-50' : props.disabled}">
    <div class="flex items-center justify-center">
      <input :id="id" 
        ref="rememberInput"
        type="checkbox"
        :checked="props.modelValue"
        :disabled="props.disabled"
        @change="$emit('update:modelValue', ($event.target as HTMLInputElement).checked)"
        class="peer appearance-none min-w-4 min-h-4 bg-surface border border-border-control rounded shadow-customLight checked:bg-primary checked:border-primary
                        focus:outline-hidden focus-visible:ring-ring
                        focus-visible:ring-[3px] focus-visible:ring-offset-0 cursor-pointer transition-colors"
        >     
        <div class="pointer-events-none absolute text-on-primary leading-none peer-checked:block hidden">
          <IconCheck class="w-3 h-3 [&_g]:stroke-3" />
        </div> 
    </div>
    <label :for="id" class="ms-2 text-sm text-text">
      <slot></slot>
    </label>

  </div>
</template>

<script setup lang="ts">
import { IconCheck } from '@iconify-prerendered/vue-lucide';
const props = defineProps({
  modelValue: Boolean,
  disabled: Boolean,
});

defineEmits(['update:modelValue']);

const id = `afcb-${Math.random().toString(36).substring(7)}`
</script>
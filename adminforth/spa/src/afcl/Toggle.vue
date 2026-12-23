<template>
    <label class="inline-flex items-center cursor-pointer bor" :class="{'opacity-50' : props.disabled}">
        <input :id="id" 
            type="checkbox" 
            value="" class="sr-only peer" 
            :disabled="props.disabled"
            :checked="props.modelValue"
            @change="$emit('update:modelValue', ($event.target as HTMLInputElement).checked)"
            > 
            <div class="afcl-toggle border border-border-control relative min-w-9 min-h-5 bg-border-control peer-focus:outline-hidden peer-focus-visible:ring-[3px] 
                peer-focus-visible:ring-ring rounded-full peer 
                peer-checked:after:translate-x-full peer-checked:rtl:after:-translate-x-full peer-checked:after:top-[2px] peer-checked:border-none 
                peer-checked:after:border-primary  after:content-[''] after:absolute after:top-px 
                after:inset-s-[2px] after:bg-white peer-checked:after:bg-white after:border-border-control after:border after:rounded-full 
                after:h-4 after:w-4 after:shadow-xs after:transition-all peer-checked:bg-primary">
            </div>
        <label :for="id" class="cursor-pointer ms-2.5 text-sm text-text">
            <slot></slot>
        </label>
    </label>
</template>

<script setup lang="ts">
    const props = defineProps({
        modelValue: Boolean,
        disabled: Boolean,
    });

    defineEmits(['update:modelValue']);
    const id = `afcb-${Math.random().toString(36).substring(7)}`
</script>
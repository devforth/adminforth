<template>
    <div v-if="type === 'image'" role="status" class="flex animate-pulse items-center justify-center bg-surface-active rounded-sm">
        <IconImage class="w-10 h-10 text-border-control" />
    </div>
    <div v-else-if="type === 'video'" role="status" class="flex items-center justify-center max-w-sm bg-surface-active rounded-lg animate-pulse">
        <IconVideo class="w-10 h-10 text-border-control" />
        <span class="sr-only">Loading...</span>
    </div>
    <IconCircleUserRound v-else-if="type === 'avatar'" class="me-3 animate-pulse text-border-control dark:text-surface-active" />
    <div
        v-else-if="type === 'input'"
        role="input"
        :class="['animate-pulse bg-surface-active rounded-default', $attrs.class]"
    ></div>
    <div v-else role="status" class="flex items-center justify-center animate-pulse bg-border-control rounded-full dark:bg-surface-active">
        <span class="sr-only">Loading...</span>
    </div>
</template>

<script setup lang="ts">
import { IconCircleUserRound, IconImage, IconVideo } from '@iconify-prerendered/vue-lucide';

defineProps<{
    type?: string,
}>();
</script>

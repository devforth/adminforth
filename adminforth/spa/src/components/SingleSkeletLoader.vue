<template>
  <div 
    role="status" class="max-w-sm animate-pulse"
  >
      <div class="h-2.5 bg-surface-active rounded-full w-48 mb-4"></div>
      <div class="h-2 bg-surface-active rounded-full max-w-[360px] mb-2.5"></div>
      <div class="h-2 bg-surface-active rounded-full mb-2.5"></div>
      <div class="h-2 bg-surface-active rounded-full max-w-[330px] mb-2.5"></div>
      <div class="h-2 bg-surface-active rounded-full max-w-[300px] mb-2.5"></div>
      <div class="h-2 bg-surface-active rounded-full max-w-[360px]"></div>
      <span class="sr-only">{{ $t('Loading...') }}</span>
    </div>
</template>
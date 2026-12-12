<script setup lang="ts">
/**
 * Under a thread's messages: what the agent said about it, which only the viewer sees. The line opens
 * it; without a button, a chevron says so.
 */
defineProps<{ icon: string; lead: string; text: string; button?: string }>()
const emit = defineEmits<{ open: []; button: [] }>()
</script>

<template>
  <div class="agent-line">
    <button type="button" class="flex-1 min-w-0 flex items-center gap-2 text-left cursor-pointer" @click="emit('open')">
      <UIcon :name="icon" class="size-4 shrink-0" />
      <span class="flex-1 min-w-0 truncate">
        <span class="font-medium text-toned">{{ lead }}</span>
        <template v-if="text">
          <span> · </span>
          <span>{{ text }}</span>
        </template>
      </span>
      <UIcon v-if="!button" name="i-lucide-chevron-right" class="me-1.5 size-4 shrink-0" />
    </button>
    <UButton
      v-if="button"
      :label="button"
      icon="i-lucide-arrow-right"
      size="sm"
      variant="ghost"
      color="neutral"
      class="shrink-0"
      @click="emit('button')"
    />
  </div>
</template>

<style scoped>
/*
 * Dashed as a pending message is, as it's the viewer's own and nobody else sees it. Neutral, not
 * fuchsia, since it's no draft.
 */
.agent-line {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  min-height: 2.5rem;
  padding: 0.25rem 0.375rem 0.25rem 0.75rem;
  border: 1px dashed var(--ui-border-accented);
  border-radius: 0.5rem;
  background-color: color-mix(in oklab, var(--ui-bg-elevated) 40%, var(--ui-bg));
  font-size: var(--text-sm);
  color: var(--ui-text-muted);
}
</style>

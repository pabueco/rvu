<script setup lang="ts">
/**
 * The frame every comment in the diff shares: a header that says where the thread stands,
 * and that folds the card to one row, which is then the button that opens it.
 */
defineProps<{ collapsed: boolean }>()
const emit = defineEmits<{ toggle: [] }>()
defineSlots<{
  badges(): unknown
  /** The collapsed row's text, after the badges. */
  summary(): unknown
  /** The open header's buttons, on the right. */
  actions?(): unknown
  default?(): unknown
}>()
</script>

<template>
  <UCard :ui="{ root: 'w-full overflow-visible', header: 'p-1.5 sm:px-1.5', body: 'p-0 sm:p-0' }">
    <template #header>
      <UButton
        v-if="collapsed"
        icon="i-lucide-chevron-right"
        variant="ghost"
        color="neutral"
        block
        class="justify-start gap-2 font-normal"
        :aria-expanded="false"
        @click="emit('toggle')"
      >
        <slot name="badges" />
        <span class="min-w-0 flex-1 truncate text-left text-muted"><slot name="summary" /></span>
      </UButton>
      <div v-else class="flex flex-wrap items-center gap-1.5">
        <UButton
          icon="i-lucide-chevron-down"
          variant="ghost"
          color="neutral"
          aria-label="Collapse"
          :aria-expanded="true"
          @click="emit('toggle')"
        />
        <slot name="badges" />
        <span class="flex-1" />
        <slot name="actions" />
      </div>
    </template>
    <template v-if="!collapsed" #default>
      <slot />
    </template>
  </UCard>
</template>

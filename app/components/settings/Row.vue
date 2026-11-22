<script setup lang="ts">
// One setting: what it does on the left and its control on the right, or below when the
// control needs the width. The slot gets an id, so clicking the label reaches the control.
defineProps<{ label?: string, description?: string, stacked?: boolean }>()
defineSlots<{ default?: (props: { id: string }) => unknown, description?: () => unknown }>()

const id = useId()
</script>

<template>
  <div class="px-3 py-2.5" :class="stacked ? 'space-y-2' : 'flex min-h-12 items-center gap-4'">
    <div v-if="label || description || $slots.description" class="min-w-0 flex-1">
      <label v-if="label" :for="id" class="block text-sm text-highlighted">{{ label }}</label>
      <p v-if="description || $slots.description" class="text-xs text-muted">
        <slot name="description">
          {{ description }}
        </slot>
      </p>
    </div>
    <slot :id="id" />
  </div>
</template>

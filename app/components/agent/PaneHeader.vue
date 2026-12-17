<script setup lang="ts">
import type { DropdownMenuItem } from '@nuxt/ui'
import type { SessionAction } from '~/composables/useSessionActions'

/** The bar above a pane of the Agent tab: what it shows on the left, then its buttons and the ⋯ menu. */
defineProps<{
  /** `labelClass` hides its label below a width, as the pane narrows. */
  buttons?: (SessionAction & { labelClass?: string })[]
  menu: DropdownMenuItem[][]
}>()
</script>

<template>
  <div class="@container flex min-h-11 items-center gap-2 border-b border-default px-4 py-1.5">
    <slot />
    <span class="flex-1" />
    <AppTooltip v-for="button in buttons" :key="button.label" :text="button.label">
      <UButton
        :label="button.label"
        :aria-label="button.label"
        :icon="button.icon"
        size="sm"
        variant="ghost"
        color="neutral"
        class="shrink-0"
        :ui="{ label: button.labelClass }"
        @click="button.onSelect"
      />
    </AppTooltip>
    <UDropdownMenu :items="menu" :content="{ align: 'end' }">
      <AppTooltip text="More">
        <UButton icon="i-lucide-ellipsis" size="sm" variant="ghost" color="neutral" aria-label="More" />
      </AppTooltip>
    </UDropdownMenu>
  </div>
</template>

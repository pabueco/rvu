<script setup lang="ts">
import type { BreadcrumbItem, DropdownMenuItem } from '@nuxt/ui'
import { shortcutKeys, type ShortcutId } from '~/lib/shortcuts'

// The bar on top of PR and stack pages: where the page sits, its ⋯ menu, and whatever the
// page puts at the end. Only the last crumb gives way to a narrow window.
defineProps<{
  items: BreadcrumbItem[]
  menu: (DropdownMenuItem & { shortcut?: ShortcutId })[][]
}>()

const crumbUi = {
  item: 'shrink-0 last:shrink',
  linkLeadingIcon: 'size-4',
  separatorIcon: 'size-4',
}
</script>

<template>
  <div class="flex h-11 shrink-0 items-center gap-2 border-b border-default px-4">
    <UBreadcrumb :items="items" color="neutral" class="min-w-0" :ui="crumbUi" />

    <UDropdownMenu :items="menu" :content="{ align: 'start' }">
      <AppTooltip text="More">
        <UButton
          icon="i-lucide-ellipsis"
          size="sm"
          variant="ghost"
          color="neutral"
          aria-label="More"
          class="shrink-0"
        />
      </AppTooltip>
      <template #item-trailing="{ item: entry }">
        <ShortcutKeys v-if="entry.shortcut" :keys="shortcutKeys(entry.shortcut)" class="ms-4" />
      </template>
    </UDropdownMenu>

    <span class="flex-1" />
    <slot />
  </div>
</template>

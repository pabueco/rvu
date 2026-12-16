<script lang="ts">
import type { BreadcrumbItem, DropdownMenuItem } from '@nuxt/ui'
import { shortcutKeys, type ShortcutId } from '~/lib/shortcuts'
import type { StatusGlyphSubject } from './StatusGlyph.vue'

/**
 * The page's own crumb shows its status as a glyph where the others show an icon. A crumb for a file
 * shows its path, as the app shows paths elsewhere, and copies it on click.
 */
export type PageCrumb = BreadcrumbItem & {
  glyph?: StatusGlyphSubject
  file?: { path: string; copy: () => void }
}
</script>

<script setup lang="ts">
// The bar on top of PR, stack, document and followed Activity pages: where the page sits, its ⋯ menu
// when it has one, and whatever the page puts at the end. Only the last crumb gives way to a
// narrow window.
const props = defineProps<{
  items: PageCrumb[]
  menu?: (DropdownMenuItem & { shortcut?: ShortcutId })[][]
}>()

// UBreadcrumb renders a crumb with only an onClick as a span, which a keyboard can't reach.
// Those get a button inside, whose click bubbles up to the span's handler.
function crumbOf(item: PageCrumb): PageCrumb {
  // Weighted as the app's other paths, not as a title.
  if (item.file) return { ...item, slot: 'file', class: 'font-normal' }
  if (item.onClick) return { ...item, slot: 'action' }
  return item
}

const crumbs = computed(() => props.items.map(crumbOf))

const crumbUi = {
  item: 'shrink-0 last:shrink',
  linkLeadingIcon: 'size-4',
  separatorIcon: 'size-4',
}
</script>

<template>
  <div class="flex h-11 shrink-0 items-center gap-2 border-b border-default px-4">
    <UBreadcrumb :items="crumbs" color="neutral" class="min-w-0" :ui="crumbUi">
      <template #item-leading="{ item }: { item: PageCrumb }">
        <StatusGlyph v-if="item.glyph" :subject="item.glyph" size="md" />
        <UIcon v-else-if="item.icon" :name="item.icon" class="size-4 shrink-0" />
      </template>

      <template #action="{ item }: { item: BreadcrumbItem }">
        <button
          type="button"
          class="flex min-w-0 cursor-pointer items-center gap-1.5 rounded-md hover:text-default focus-visible:outline-2 focus-visible:outline-primary/50"
        >
          <UIcon v-if="item.icon" :name="item.icon" class="size-4 shrink-0" />
          <span class="truncate">{{ item.label }}</span>
        </button>
      </template>

      <template #file="{ item }: { item: PageCrumb }">
        <CodePath v-if="item.file" :path="item.file.path" @copy="item.file.copy" />
      </template>
    </UBreadcrumb>

    <UDropdownMenu v-if="menu" :items="menu" :content="{ align: 'start' }">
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

<script setup lang="ts">
import { shortAgo } from '@core/domain/preview'
import type { DocumentEntry } from '@core/documents/documents'
import { nameOf } from '@core/views/fileTree'
import { ADDRESSED_BADGE, DOCUMENT_COMMENT_BADGES } from '~/lib/badges'

/** One document in the Documents folder: what it's called, where its comments stand, where it lives and when it was last opened. */
const props = defineProps<{ entry: DocumentEntry; selected: boolean }>()

const { shortPathOf } = useDocuments()
const { statusOf, toCheckCount, unsentCount } = useDocumentComments()
const now = useNow(60_000)

const root = ref<HTMLElement | null>(null)
useScrollIntoView(root, () => props.selected)

const title = computed(() => props.entry.title ?? nameOf(props.entry.path))
/** In the color of what the status names first. */
const statusClass = computed(() => {
  if (toCheckCount(props.entry.id) > 0) return ADDRESSED_BADGE.text
  return unsentCount(props.entry.id) > 0 ? DOCUMENT_COMMENT_BADGES.unsent.text : undefined
})
const ago = computed(() => shortAgo(props.entry.openedAt, now.value))
</script>

<template>
  <button
    ref="root"
    type="button"
    class="block w-full rounded-md px-2.5 py-1.5 text-left text-sm transition-colors"
    :class="selected ? 'list-item-selected' : 'hover:bg-elevated/50'"
    :aria-current="selected ? 'true' : undefined"
  >
    <span class="flex items-center gap-1.5">
      <UIcon name="i-lucide-file-text" class="size-4 shrink-0 text-muted" />
      <span class="flex-1 truncate font-medium text-default">{{ title }}</span>
      <time :datetime="entry.openedAt" class="shrink-0 text-muted tabular-nums">{{ ago }}</time>
    </span>
    <span class="mt-0.5 block truncate pl-5.5 text-muted">
      <span :class="statusClass">{{ statusOf(entry.id) }}</span>
      <span> · </span>
      <span>{{ shortPathOf(entry.path) }}</span>
    </span>
  </button>
</template>

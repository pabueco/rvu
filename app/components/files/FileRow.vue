<script setup lang="ts">
import type { SeenState } from '@core/domain/fileSeen'
import type { FileChange } from '@core/domain/prFiles'
import { nameOf } from '@core/views/fileTree'

const props = defineProps<{
  file: FileChange
  /** Null where seen doesn't apply, as in the difference. */
  seen: SeenState | null
  /** Its local content isn't GitHub's. */
  differs: boolean
  /** Its review threads the Comments filter shows, and whether one needs the viewer. */
  threads: { count: number; needsYou: boolean } | null
  selected: boolean
  /** How far in it starts, in pixels. */
  indent: number
}>()
defineEmits<{ select: []; toggleSeen: [] }>()

const title = computed(() =>
  props.file.previousPath ? `${props.file.path}\nRenamed from ${props.file.previousPath}` : props.file.path,
)
</script>

<template>
  <!-- Two buttons side by side, since a button can't hold the seen toggle. -->
  <div
    class="relative flex items-center gap-3 rounded-md pr-2 transition-colors"
    :class="selected ? 'list-item-selected' : 'hover:bg-elevated/50'"
    :style="{ paddingInlineStart: `${indent}px` }"
  >
    <button
      type="button"
      class="flex-1 min-w-0 flex items-center gap-2 py-1.5 text-left"
      :aria-current="selected ? 'true' : undefined"
      :title="title"
      @click="$emit('select')"
    >
      <FilesFileIcon :status="file.status" :class="{ 'opacity-60': seen === 'seen' }" />
      <span class="flex-1 truncate" :class="seen === 'seen' ? 'text-muted' : 'font-medium text-default'">
        {{ nameOf(file.path) }}
      </span>
      <UIcon
        v-if="differs"
        name="i-lucide-git-compare"
        class="size-3 shrink-0 text-muted"
        aria-label="Differs between local and GitHub"
      />
      <UIcon
        v-if="seen === 'changed'"
        name="i-lucide-history"
        class="size-3 shrink-0 text-warning"
        aria-label="Changed since you saw it"
      />
      <span
        v-if="threads"
        class="flex shrink-0 items-center gap-0.5 text-sm tabular-nums"
        :class="threads.needsYou ? 'text-warning' : 'text-muted'"
        :aria-label="`${threads.count} ${threads.count === 1 ? 'thread' : 'threads'}${threads.needsYou ? ', one needs you' : ''}`"
      >
        <UIcon name="i-lucide-message-square" class="size-3.5" />
        {{ threads.count }}
      </span>
      <PrStats
        :stats="{ additions: file.additions, deletions: file.deletions, changedFiles: 1 }"
        hide-files
        class="shrink-0 text-sm"
        :class="{ 'opacity-60': seen === 'seen' }"
      />
    </button>
    <button
      v-if="seen"
      type="button"
      class="shrink-0 flex rounded p-0.5 transition-colors hover:bg-elevated"
      :class="seen === 'seen' ? 'text-success' : 'text-dimmed hover:text-highlighted'"
      :aria-label="seen === 'seen' ? 'Seen. Mark it not seen' : 'Mark seen'"
      :aria-pressed="seen === 'seen'"
      @click="$emit('toggleSeen')"
    >
      <UIcon :name="seen === 'seen' ? 'i-lucide-circle-check' : 'i-lucide-circle'" class="size-3.5" />
    </button>
  </div>
</template>

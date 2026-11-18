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
  selected: boolean
}>()
defineEmits<{ select: [], toggleSeen: [] }>()

const title = computed(() => props.file.previousPath ? `${props.file.path}\nRenamed from ${props.file.previousPath}` : props.file.path)
</script>

<template>
  <!-- The seen toggle floats over the row, since a button can't hold another. -->
  <div class="relative">
    <button
      type="button"
      class="relative w-full flex items-center gap-1.5 rounded-md border border-transparent py-1.5 pl-2.5 pr-8 text-left text-xs transition-colors"
      :class="selected ? 'list-item-selected' : 'hover:bg-elevated/50'"
      :aria-current="selected ? 'true' : undefined"
      :title="title"
      @click="$emit('select')"
    >
      <FilesFileIcon :status="file.status" :class="{ 'opacity-60': seen === 'seen' }" />
      <span class="flex-1 truncate text-[13px]" :class="seen === 'seen' ? 'text-muted' : 'font-medium text-default'">
        {{ nameOf(file.path) }}
      </span>
      <UIcon v-if="differs" name="i-lucide-git-compare" class="size-3 shrink-0 text-muted" aria-label="Differs between local and GitHub" />
      <UIcon v-if="seen === 'changed'" name="i-lucide-history" class="size-3 shrink-0 text-warning" aria-label="Changed since you saw it" />
      <PrStats
        :stats="{ additions: file.additions, deletions: file.deletions, changedFiles: 1 }"
        hide-files
        class="shrink-0"
        :class="{ 'opacity-60': seen === 'seen' }"
      />
    </button>
    <div v-if="seen" class="absolute inset-y-0 right-1 flex items-center">
      <UButton
        :icon="seen === 'seen' ? 'i-lucide-circle-check' : 'i-lucide-circle'"
        size="xs"
        variant="ghost"
        :color="seen === 'seen' ? 'success' : 'neutral'"
        :aria-label="seen === 'seen' ? 'Seen. Mark it not seen' : 'Mark seen'"
        :aria-pressed="seen === 'seen'"
        :ui="{ leadingIcon: seen === 'seen' ? '' : 'text-dimmed' }"
        @click="$emit('toggleSeen')"
      />
    </div>
  </div>
</template>

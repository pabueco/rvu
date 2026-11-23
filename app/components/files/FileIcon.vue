<script setup lang="ts">
import type { FileStatus } from '@core/domain/prFiles'

defineProps<{ status: FileStatus }>()

// Literal names, so the icon bundle finds them.
const ICONS: Record<FileStatus, { name: string; class: string; label: string }> = {
  added: { name: 'i-lucide-file-plus', class: 'text-success', label: 'Added' },
  removed: { name: 'i-lucide-file-minus', class: 'text-error', label: 'Removed' },
  modified: { name: 'i-lucide-file-diff', class: 'text-dimmed', label: 'Modified' },
  renamed: { name: 'i-lucide-file-symlink', class: 'text-dimmed', label: 'Renamed' },
}
</script>

<template>
  <UIcon
    :name="ICONS[status].name"
    class="size-3.5 shrink-0"
    :class="ICONS[status].class"
    :aria-label="ICONS[status].label"
  />
</template>

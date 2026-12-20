<script setup lang="ts">
import { folderById, isFilterable, isThreadFolder, type FolderId } from '@core/views/folders'
import { OVERVIEW_SORTS } from '@core/views/overview'
import type { RoleCounts } from '@core/views/roleFilter'

const props = defineProps<{
  folderId: FolderId
  /** Shown beside the title of a folder without the role filter, whose tabs carry counts. */
  count: number
  /** Before filtering, so each tab says what it would show. */
  roleCounts: RoleCounts | null
}>()

const { folderViews, setFolderView, folderSorts, setFolderSort, folderFilters, setFolderFilter } = usePreferences()

const folder = computed(() => folderById(props.folderId))
const filterable = computed(() => (isFilterable(props.folderId) ? props.folderId : null))
const grouped = computed(() => folderViews.value[props.folderId] === 'grouped')
const viewIcon = computed(() => (grouped.value ? 'i-lucide-list-tree' : 'i-lucide-list'))

const viewMenu = computed(() => {
  const groupings = [
    { label: 'Group by stack and PR', view: 'grouped' as const },
    { label: 'Flat list', view: 'flat' as const },
  ].map(({ label, view }) => ({
    label,
    type: 'checkbox' as const,
    checked: folderViews.value[props.folderId] === view,
    onSelect: () => setFolderView(props.folderId, view),
  }))

  const threadFolder = isThreadFolder(props.folderId) ? props.folderId : null
  if (!threadFolder) return [groupings]

  const sorts = OVERVIEW_SORTS.map(({ value, label }) => ({
    label,
    type: 'checkbox' as const,
    checked: folderSorts.value[threadFolder] === value,
    onSelect: () => setFolderSort(threadFolder, value),
  }))
  return [groupings, sorts]
})
</script>

<template>
  <header class="@container grid grid-cols-[1fr_auto_1fr] items-center gap-2 px-3 py-1.5 border-b border-default">
    <div class="flex items-center gap-2">
      <h1 class="font-semibold text-highlighted">
        {{ folder.label }}
      </h1>
      <span v-if="count && !filterable" class="text-xs text-dimmed tabular-nums">{{ count }}</span>
    </div>
    <RoleFilter
      v-if="filterable && roleCounts"
      :model-value="folderFilters[filterable]"
      :counts="roleCounts"
      keyed
      @update:model-value="setFolderFilter(filterable!, $event)"
    />
    <!-- A folder's own switch, where the others have their role filter. -->
    <slot v-else name="center"><span /></slot>
    <div class="justify-self-end flex items-center gap-1">
      <slot name="actions" />
      <UDropdownMenu v-if="folder.viewOptions" :items="viewMenu" :content="{ align: 'end' }">
        <AppTooltip text="View options">
          <UButton :icon="viewIcon" color="neutral" variant="ghost" aria-label="View options" />
        </AppTooltip>
      </UDropdownMenu>
    </div>
  </header>
</template>

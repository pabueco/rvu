<script setup lang="ts">
import { folderById, isFilterable, type FolderId } from '@core/views/folders'
import type { RoleCounts } from '@core/views/roleFilter'

const props = defineProps<{
  folderId: FolderId
  /** Shown beside the title of a folder without the role filter, whose tabs carry counts. */
  count: number
  /** Before filtering, so each tab says what it would show. */
  roleCounts: RoleCounts | null
}>()

const { folderViews, setFolderView, folderFilters, setFolderFilter } = useWorkspace()

const folder = computed(() => folderById(props.folderId))
const filterable = computed(() => isFilterable(props.folderId) ? props.folderId : null)
const grouped = computed(() => folderViews.value[props.folderId] === 'grouped')
</script>

<template>
  <header class="@container grid grid-cols-[1fr_auto_1fr] items-center gap-2 px-3 py-1.5 border-b border-default">
    <div class="flex items-center gap-2">
      <h1 class="text-sm font-semibold text-highlighted">
        {{ folder.label }}
      </h1>
      <span v-if="count && !filterable" class="text-xs text-dimmed tabular-nums">{{ count }}</span>
    </div>
    <ThreadsRoleFilter
      v-if="filterable && roleCounts"
      :model-value="folderFilters[filterable]"
      :counts="roleCounts"
      keyed
      @update:model-value="setFolderFilter(filterable!, $event)"
    />
    <span v-else />
    <div class="justify-self-end">
      <ThreadsGroupToggle :grouped="grouped" @toggle="setFolderView(folderId, grouped ? 'flat' : 'grouped')" />
    </div>
  </header>
</template>

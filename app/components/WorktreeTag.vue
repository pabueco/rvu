<script setup lang="ts">
import type { PullRequest } from '@core/domain/types'
import { folderName } from '@core/domain/worktrees'
import { changesNote } from '@core/views/localSync'

// Where a PR in a list is checked out, if it is. Only says so: the PR's header opens it.
const props = defineProps<{ pr: PullRequest }>()
const { of } = useWorktrees()

const worktree = computed(() => of(props.pr))
const tooltip = computed(() => {
  const current = worktree.value
  return current ? [`Checked out in ${current.path}`, changesNote(current.changes)].filter(Boolean).join('\n') : ''
})
</script>

<template>
  <AppTooltip v-if="worktree" :text="tooltip">
    <span class="inline-flex shrink-0 items-center gap-1 font-mono">
      <UIcon name="i-lucide-folder" class="size-3" aria-hidden="true" />
      {{ folderName(worktree.path) }}
      <span v-if="worktree.changes" class="size-1.5 rounded-full bg-warning">
        <span class="sr-only">Changes not committed</span>
      </span>
    </span>
  </AppTooltip>
</template>

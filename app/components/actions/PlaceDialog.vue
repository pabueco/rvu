<script setup lang="ts">
import { folderName, worktreeSync } from '@core/domain/worktrees'
import { versionNote } from '@core/views/localSync'
import type { PlaceRequest, RunPlace } from '~/composables/useAppDialogs'
import type { Choice } from './choice'

// Asks where a run should work, which `askPlace` in `useAppDialogs` opens: when the PR is checked out in
// several folders, or only in one that misses pushed commits.
const { placeRequest: request } = useAppDialogs()
const shown = useShownRequest(request)

const open = computed({
  get: () => request.value !== null,
  set: isOpen => {
    if (!isOpen) answer(null)
  },
})

const answer = (place: RunPlace | null) => request.value?.answer(place)

const COPY_NOTES = { newest: 'newest commit', 'in use': 'in use, may be older' }

const description = computed(() => {
  if (!shown.value) return ''
  const { pr, worktrees } = shown.value
  return worktrees.length > 1
    ? `#${pr.number} is checked out in ${worktrees.length} folders.`
    : `The folder #${pr.number} is checked out in misses pushed commits.`
})

function choicesOf({ pr, worktrees, copy }: PlaceRequest): Choice[] {
  const folders = worktrees.map(worktree => ({
    key: worktree.path,
    label: folderName(worktree.path),
    icon: 'i-lucide-folder',
    note: versionNote(worktreeSync(worktree, pr)),
    pick: () => answer({ folder: worktree.path }),
  }))
  if (!copy) return folders

  const ownCopy = {
    key: 'copy',
    label: 'rvu’s own copy',
    icon: 'i-lucide-folder-git-2',
    note: COPY_NOTES[copy],
    pick: () => answer({ folder: null }),
  }
  return [...folders, ownCopy]
}

const choices = computed(() => (shown.value ? choicesOf(shown.value) : []))
</script>

<template>
  <ActionsChoiceDialog v-model:open="open" :title="shown?.title ?? ''" :description="description" :choices="choices" />
</template>

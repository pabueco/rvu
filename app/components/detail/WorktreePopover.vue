<script setup lang="ts">
import type { SyncStatus } from '@core/domain/prFiles'
import type { LocalWorktree } from '@core/domain/worktrees'
import { folderName } from '@core/domain/worktrees'
import { changesNote, commitsMark, syncSummary } from '@core/views/localSync'
import { shortcutKeys } from '~/shortcuts'

// Where the PR on screen is checked out and how it stands, on hover. When the commits
// differ, whether the changes do too takes the Files tab's load, so it's asked for
// only then. The slot is what's hovered.
const props = defineProps<{ worktree: LocalWorktree; sync: SyncStatus }>()

const { prTab } = useWorkspace()
const commands = usePrCommands()
const files = usePrFiles()
const { editorLabel } = useWorktreeActions()

const needsContent = computed(() => props.sync.kind !== 'in_sync' && props.worktree.head !== null)
const content = computed(() =>
  needsContent.value && props.worktree.head ? files.contentAt(props.worktree.head) : null,
)
const summary = computed(() => syncSummary(props.sync, content.value))
const commits = computed(() => commitsMark(props.worktree.counts, props.sync))
const changes = computed(() => changesNote(props.worktree.changes))
const place = computed(() => {
  if (props.worktree.isMain) return 'The repo’s own checkout'
  return props.worktree.branch === null ? 'Detached at the PR’s head' : null
})

function onOpen(open: boolean) {
  if (open && needsContent.value && props.worktree.head) files.checkContent(props.worktree.head)
}

async function compare() {
  await files.setSource('difference')
  prTab.value = 'files'
}
</script>

<template>
  <UPopover mode="hover" :open-delay="150" :close-delay="150" :content="{ align: 'start' }" @update:open="onOpen">
    <slot />
    <template #content>
      <div class="w-sm max-w-full text-sm">
        <div class="space-y-0.5 px-3 py-2">
          <p class="font-mono font-medium text-highlighted">{{ folderName(worktree.path) }}</p>
          <p class="font-mono text-xs text-muted break-all select-text">{{ worktree.path }}</p>
          <p v-if="place" class="text-xs text-muted">{{ place }}</p>
        </div>
        <div class="space-y-1.5 border-t border-default px-3 py-2">
          <p class="flex items-start gap-2">
            <UIcon
              :name="sync.kind === 'in_sync' ? 'i-lucide-check' : 'i-lucide-git-compare-arrows'"
              class="mt-0.5 size-4 shrink-0 text-muted"
            />
            <span class="min-w-0 flex-1">{{ summary }}</span>
            <span v-if="commits" class="shrink-0 font-mono text-xs text-muted">{{ commits }}</span>
          </p>
          <p v-if="changes" class="flex items-center gap-2">
            <span class="flex size-4 shrink-0 items-center justify-center" aria-hidden="true">
              <span class="size-1.5 rounded-full" :class="worktree.changes ? 'bg-warning' : 'bg-accented'" />
            </span>
            <span>{{ changes }}</span>
          </p>
        </div>
        <div class="flex items-center gap-2 border-t border-default px-1.5 py-1">
          <UButton
            v-if="content?.kind === 'differs'"
            label="Compare with remote"
            trailing-icon="i-lucide-arrow-right"
            size="xs"
            variant="ghost"
            color="neutral"
            @click="compare"
          />
          <UButton size="xs" variant="ghost" color="neutral" class="ms-auto" @click="commands.openWorktree">
            Open in {{ editorLabel }}
            <ShortcutKeys :keys="shortcutKeys('openWorktree')" size="sm" class="ms-1" />
          </UButton>
        </div>
      </div>
    </template>
  </UPopover>
</template>

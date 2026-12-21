<script setup lang="ts">
import { folderName, worktreeSync } from '@core/domain/worktrees'
import { commitsMark } from '@core/views/localSync'
import { ACTION_MODES } from '~/lib/actionModes'
import { shortcutKeys } from '~/lib/shortcuts'

// Where the PR on screen is checked out. Hovering tells how it stands, a click opens it
// in the editor, and the chevron or a right-click offers the rest. The header shows it,
// and the divider before it, only for a checked-out PR; the guard below is for the types.
const { currentPr } = useWorkspace()
const commands = usePrCommands()
const { menuFor } = useWorktreeActions()

const worktree = commands.worktree
const sync = computed(() => (worktree.value && currentPr.value ? worktreeSync(worktree.value, currentPr.value) : null))
const commits = computed(() => commitsMark(worktree.value?.counts ?? null, sync.value))

const menu = computed(() => {
  if (!worktree.value) return []
  const { path } = worktree.value
  const terminal = {
    label: 'Open terminal here',
    icon: ACTION_MODES.terminal.icon,
    shortcut: 'openTerminal' as const,
    onSelect: () => commands.openTerminal(path),
  }
  return [...menuFor(path, 'openWorktree'), [terminal]]
})
</script>

<template>
  <UContextMenu v-if="worktree && sync" :items="menu">
    <UFieldGroup size="sm" class="shrink-0">
      <DetailWorktreePopover :worktree="worktree" :sync="sync">
        <UButton
          icon="i-lucide-folder"
          variant="soft"
          color="neutral"
          class="font-mono font-normal"
          @click="commands.openWorktree"
        >
          {{ folderName(worktree.path) }}
          <span v-if="worktree.changes" class="inline-flex items-center gap-1 text-warning">
            <span class="size-1.5 rounded-full bg-warning" aria-hidden="true" />{{ worktree.changes
            }}<span class="sr-only"> changes not committed</span>
          </span>
          <span v-if="commits" class="text-muted">{{ commits }}</span>
        </UButton>
      </DetailWorktreePopover>
      <UDropdownMenu :items="menu" :content="{ align: 'end' }" :ui="{ content: 'max-w-80' }">
        <UButton icon="i-lucide-chevron-down" variant="soft" color="neutral" aria-label="Worktree options" />
        <template #item-trailing="{ item }">
          <ShortcutKeys v-if="item.shortcut" :keys="shortcutKeys(item.shortcut)" class="ms-4" />
        </template>
      </UDropdownMenu>
    </UFieldGroup>
  </UContextMenu>
</template>

<script setup lang="ts">
import { folderName, worktreeSync } from '@core/domain/worktrees'
import { changesNote, syncLead } from '@core/views/localSync'
import { shortcutKeys, type ShortcutId } from '~/shortcuts'

// Where the PR on screen is checked out. A click opens it in the editor, and the
// chevron or a right-click offers the rest. Nothing shows when it isn't checked out.
const { currentPr } = useWorkspace()
const commands = usePrCommands()
const { label: editorName } = useEditor()

const worktree = commands.worktree
const sync = computed(() => (worktree.value && currentPr.value ? worktreeSync(worktree.value, currentPr.value) : null))

/** Commits only one side has, shown on the badge when it isn't where GitHub is. */
const commits = computed(() => {
  const counts = worktree.value?.counts
  if (!counts || sync.value?.kind === 'in_sync') return null
  return [counts.ahead ? `↑${counts.ahead}` : '', counts.behind ? `↓${counts.behind}` : ''].filter(Boolean).join(' ') || null
})

const tooltip = computed(() => {
  const current = worktree.value
  if (!current) return ''
  const where = current.isMain ? ', the repo’s own checkout' : current.branch ? '' : ', detached at the PR’s head'
  const state = [changesNote(current.changes), sync.value && syncLead(sync.value)].filter(Boolean).join(' · ')
  return [`Checked out in ${current.path}${where}`, state, `Open in ${editorName.value}`].filter(Boolean).join('\n')
})

const menu = computed(() => [[
  { label: `Open in ${editorName.value}`, icon: 'i-lucide-code', shortcut: 'openWorktree' as ShortcutId, onSelect: commands.openWorktree },
  { label: 'Reveal in Finder', icon: 'i-lucide-folder-open', onSelect: commands.revealWorktree },
  { label: 'Copy path', icon: 'i-lucide-copy', onSelect: commands.copyWorktreePath },
]])
</script>

<template>
  <UContextMenu v-if="worktree" :items="menu">
    <UFieldGroup size="sm" class="ms-2 shrink-0">
      <AppTooltip :text="tooltip" shortcut="openWorktree">
        <UButton icon="i-lucide-folder" variant="soft" color="neutral" class="font-mono font-normal" @click="commands.openWorktree">
          {{ folderName(worktree.path) }}
          <span v-if="worktree.changes" class="inline-flex items-center gap-1 text-warning">
            <span class="size-1.5 rounded-full bg-warning" aria-hidden="true" />{{ worktree.changes }}<span class="sr-only"> changes not committed</span>
          </span>
          <span v-if="commits" class="text-muted">{{ commits }}</span>
        </UButton>
      </AppTooltip>
      <UDropdownMenu :items="menu" :content="{ align: 'end' }" :ui="{ content: 'max-w-80' }">
        <UButton icon="i-lucide-chevron-down" variant="soft" color="neutral" aria-label="Worktree options" />
        <template #content-top>
          <p class="px-2.5 py-2 border-b border-default font-mono text-xs text-muted break-words select-text">
            {{ worktree.path }}
          </p>
        </template>
        <template #item-trailing="{ item }">
          <ShortcutKeys v-if="item.shortcut" :keys="shortcutKeys(item.shortcut)" class="ms-4" />
        </template>
      </UDropdownMenu>
    </UFieldGroup>
  </UContextMenu>
</template>

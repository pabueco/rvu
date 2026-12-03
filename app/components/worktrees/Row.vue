<script setup lang="ts">
import { shortAgo } from '@core/domain/preview'
import { PR_STATE_LABELS, prState } from '@core/domain/prStatus'
import { shownDescription } from '@core/domain/prTitle'
import { folderName, worktreeSync } from '@core/domain/worktrees'
import { plural } from '@core/domain/words'
import { commitsMark, worktreeSyncNote } from '@core/views/localSync'
import type { WorktreeRow } from '@core/views/worktrees'
import { PR_STATE_BADGES } from '~/lib/badges'
import { WORKTREE_COLUMNS } from './columns'

// A folder on the Worktrees page: where it is, what's checked out there and how it
// stands. Clicking it opens what's checked out, and its actions show on hover.
const props = defineProps<{ row: WorktreeRow; current?: boolean }>()
defineEmits<{ open: [] }>()
const { titleParser } = useWorkspace()
const { editorLabel, openFolder, reveal, copyPath, menuFor } = useWorktreeActions()
const now = useNow()

const worktree = computed(() => props.row.worktree)
const pr = computed(() => props.row.pr)
const title = computed(() => (pr.value ? titleParser.value(pr.value.title) : null))
const state = computed(() => (pr.value ? prState(pr.value) : null))
const sync = computed(() => (pr.value ? worktreeSync(worktree.value, pr.value) : null))
const commits = computed(() => (sync.value ? commitsMark(worktree.value.counts, sync.value) : null))
const syncNote = computed(() => (sync.value ? worktreeSyncNote(sync.value, worktree.value.changes) : undefined))
const branch = computed(() => worktree.value.branch ?? `Detached at ${worktree.value.head?.slice(0, 7) ?? 'nothing'}`)
/** The PR's description when there is one, otherwise the branch. */
const name = computed(() => (title.value ? shownDescription(title.value) : branch.value))
const opens = computed(() => {
  if (!pr.value) return 'Open the folder in your editor'
  return props.row.cached ? 'Open the PR' : 'Open the PR on GitHub'
})

const root = ref<HTMLElement>()
useScrollIntoView(root, () => props.current)
</script>

<template>
  <UContextMenu :items="menuFor(worktree.path)">
    <div
      ref="root"
      :class="[
        WORKTREE_COLUMNS,
        'group h-13 cursor-default rounded-md text-sm',
        current ? 'list-item-selected' : 'hover:bg-elevated/50',
      ]"
      @click="$emit('open')"
    >
      <span class="flex min-w-0 items-center gap-1.5 font-mono text-highlighted">
        <UIcon name="i-lucide-folder" class="size-4 shrink-0 text-muted" aria-hidden="true" />
        <AppTooltip :text="worktree.path">
          <span class="truncate">{{ folderName(worktree.path) }}</span>
        </AppTooltip>
        <UBadge
          v-if="worktree.isMain"
          label="main checkout"
          variant="soft"
          color="neutral"
          class="shrink-0 font-sans"
        />
      </span>

      <!-- The badge below says the state in words. -->
      <UIcon
        :name="state ? PR_STATE_BADGES[state].icon : 'i-lucide-git-branch'"
        class="size-4 shrink-0"
        :class="state ? PR_STATE_BADGES[state].text : 'text-muted'"
        aria-hidden="true"
      />

      <span class="min-w-0">
        <AppTooltip :text="opens">
          <button
            type="button"
            class="block w-full truncate text-left font-medium text-highlighted"
            @click.stop="$emit('open')"
          >
            {{ name }}
          </button>
        </AppTooltip>
        <span class="mt-0.5 flex min-w-0 items-center gap-1.5 text-xs text-muted">
          <template v-if="state">
            <UBadge
              :label="PR_STATE_LABELS[state]"
              :color="PR_STATE_BADGES[state].color"
              variant="soft"
              class="shrink-0"
            />
            <span class="truncate">{{ branch }}</span>
          </template>
          <UBadge v-else label="No PR" color="neutral" variant="soft" />
        </span>
      </span>

      <AppTooltip :text="syncNote">
        <span class="flex min-w-0 items-center gap-1.5">
          <template v-if="worktree.changes">
            <span class="size-1.5 shrink-0 rounded-full bg-warning" aria-hidden="true" />
            <span class="truncate text-warning">{{ plural(worktree.changes, 'change') }}</span>
          </template>
          <span v-else-if="worktree.changes === 0" class="text-muted">Clean</span>
          <span v-if="commits" class="text-muted">{{ commits }}</span>
          <!-- Commits weren't counted against the PR's head, which mustn't look like being on it. -->
          <span v-else-if="sync?.kind === 'unknown'" class="text-muted">?</span>
        </span>
      </AppTooltip>

      <span
        class="text-right text-muted tabular-nums"
        :title="worktree.lastCommitAt ? new Date(worktree.lastCommitAt).toLocaleString() : undefined"
      >
        {{ worktree.lastCommitAt ? shortAgo(worktree.lastCommitAt, now) : '' }}
      </span>

      <span
        class="flex justify-end opacity-0 group-hover:opacity-100 focus-within:opacity-100"
        :class="{ 'opacity-100': current }"
      >
        <AppTooltip :text="`Open in ${editorLabel}`">
          <UButton
            icon="i-lucide-code"
            variant="ghost"
            color="neutral"
            :aria-label="`Open in ${editorLabel}`"
            @click.stop="openFolder(worktree.path)"
          />
        </AppTooltip>
        <AppTooltip text="Reveal in Finder">
          <UButton
            icon="i-lucide-folder-open"
            variant="ghost"
            color="neutral"
            aria-label="Reveal in Finder"
            @click.stop="reveal(worktree.path)"
          />
        </AppTooltip>
        <AppTooltip text="Copy path">
          <UButton
            icon="i-lucide-copy"
            variant="ghost"
            color="neutral"
            aria-label="Copy path"
            @click.stop="copyPath(worktree.path)"
          />
        </AppTooltip>
      </span>
    </div>
  </UContextMenu>
</template>

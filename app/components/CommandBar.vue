<script setup lang="ts">
import { shownDescription } from '@core/domain/prTitle'
import { actionsForRepo } from '@core/actions/action'
import { prState } from '@core/domain/prStatus'
import {
  commandBarPrs,
  githubFallback,
  searchCommandBar,
  type CommandBarPerson,
  type CommandBarPr,
} from '@core/views/commandBar'
import { ACTION_MODES } from '~/lib/actionModes'
import { openExternal } from '~/platform/tauri'
import { PR_STATE_BADGES } from '~/lib/badges'
import { APP_COMMANDS, findShortcut, PR_COMMANDS, STACK_COMMANDS, type ShortcutId } from '~/lib/shortcuts'

const { commandBarOpen: open } = useAppDialogs()
const {
  snapshots,
  viewer,
  repos,
  currentPr,
  select,
  titleParser,
  selection,
  filterableFolder,
  currentStack,
  selectedStack,
} = useWorkspace()
const { checkouts, actions: prActions } = usePreferences()
const { start } = useActionRuns()
const actions = useShortcutActions()
const commands = usePrCommands()
const stackCommands = useStackCommands()
const { ready: llmReady } = useLlm()
const onScreen = useThreadAndFileOnScreen()
const { chooseCheckout } = useChooseCheckout()
const { canSelect } = usePrSelection()
const { shownDocumentId } = useDocuments()

const term = ref('')

// macOS autocorrect opens a suggestion bubble that swallows ↑/↓. Nuxt UI's input type leaves out
// autocorrect and spellcheck, though UInput passes them on to the <input>. Naming the object lets
// them through, where an inline literal would fail TypeScript's check for unknown keys.
const searchInputAttrs = { autocomplete: 'off', autocorrect: 'off', spellcheck: false }

// Only the palette reads these, so nothing is worked out while it's closed.
const entries = computed(() => (viewer.value ? commandBarPrs(snapshots.value.values(), viewer.value) : []))
const results = computed(() => searchCommandBar(entries.value, term.value))

/** Closes first, so what the item opens isn't behind this. */
function run(action: () => void) {
  open.value = false
  action()
}

/**
 * A closing dialog hands focus back to what had it before. A command that moved it, such as
 * into the title it opened for editing, keeps it there instead: the field would take losing it
 * for clicking away.
 */
function onCloseAutoFocus(event: Event) {
  const focused = document.activeElement
  const bar = event.target
  if (!focused || focused === document.body || !(bar instanceof Element)) return
  if (!bar.contains(focused)) event.preventDefault()
}

function prItem({ pr }: CommandBarPr) {
  const badge = PR_STATE_BADGES[prState(pr)]
  const title = titleParser.value(pr.title)
  return {
    label: shownDescription(title),
    // On its own line, since a long title would cut it off.
    description: [`#${pr.number}`, pr.repo, pr.author?.login].filter(Boolean).join(' · '),
    icon: badge.icon,
    ui: { itemLeadingIcon: badge.text },
    onSelect: () => run(() => select({ kind: 'pr', prKey: pr.key })),
  }
}

const personItem = (person: CommandBarPerson) => ({
  label: person.login,
  suffix: `${person.openCount} open`,
  icon: 'i-lucide-user',
  placeholder: `Search ${person.login}’s PRs…`,
  children: person.prs.map(prItem),
})

/** Commands that would do nothing here aren't offered. */
function isAvailable(id: ShortcutId): boolean {
  switch (id) {
    case 'reviewComment':
    case 'reviewApprove':
    case 'reviewRequestChanges':
      return commands.canReview.value
    case 'goPrView':
      return (selection.value.kind === 'folder' || selection.value.kind === 'stack') && onScreen.thread.value !== null
    case 'goStack':
      return currentStack.value !== null || selectedStack.value !== null
    case 'stackUp':
    case 'stackDown':
      return selection.value.kind === 'pr' && currentStack.value !== null
    case 'openThread':
      return commands.threadUrl.value !== null
    case 'openInEditor':
      return commands.canOpenInEditor.value || shownDocumentId.value !== null
    case 'openWorktree':
      return commands.worktree.value !== null
    case 'filterAll':
    case 'filterMine':
    case 'filterReviewing':
      return selection.value.kind === 'overview' || filterableFolder.value !== null
    case 'toggleSelecting':
      return canSelect.value
    default:
      return true
  }
}

const commandItems = (ids: ShortcutId[]) => ids.filter(isAvailable).map(commandItem)

function commandItem(id: ShortcutId) {
  const { label, keys } = findShortcut(id)
  return { label, keys, slot: 'command' as const, onSelect: () => run(actions[id]) }
}

const onStackPage = computed(() => selection.value.kind === 'stack' && selectedStack.value !== null)

/** The stack page's own commands, worded for the stack. */
const stackItems = computed(() => {
  if (!onStackPage.value) return []
  const items = STACK_COMMANDS.map(({ id, label }) => ({ ...commandItem(id), label }))
  if (!llmReady.value) return items
  const regenerate = {
    label: 'Regenerate the name',
    icon: 'i-lucide-sparkles',
    onSelect: () => run(() => void stackCommands.regenerateName()),
  }
  return [...items, regenerate]
})

/** On a stack page, the keys the stack's commands share act on the stack, so the PR's group leaves them out. */
const prCommandIds = computed(() => {
  if (!onStackPage.value) return PR_COMMANDS
  const stackIds = new Set(STACK_COMMANDS.map(command => command.id))
  return PR_COMMANDS.filter(id => !stackIds.has(id))
})

/** The actions for the PR on screen, or the way to set up its checkout first. */
const runItems = computed(() => {
  const pr = currentPr.value
  if (!pr) return []
  const forRepo = actionsForRepo(prActions.value, pr.repo)
  if (!forRepo.length) return []
  if (!checkouts.value[pr.repo]) {
    return [
      {
        label: `Set a checkout for ${pr.repo} to run actions`,
        icon: 'i-lucide-folder-git-2',
        onSelect: () => run(() => void chooseCheckout(pr.repo)),
      },
    ]
  }
  return forRepo.map(action => ({
    label: `Run: ${action.name}`,
    icon: ACTION_MODES[action.mode].icon,
    onSelect: () => run(() => void start(action, pr)),
  }))
})

const fallback = computed(() => {
  const { people, involved, other, closed } = results.value
  if (!term.value.trim() || people.length || involved.length || other.length || closed.length) return []
  const { label, url } = githubFallback(term.value, repos.value)
  return [{ label, icon: 'i-lucide-external-link', onSelect: () => run(() => void openExternal(url)) }]
})

// The PR groups are already searched, and only the commands use the palette's own filter.
const groups = computed(() => [
  { id: 'people', label: 'People', ignoreFilter: true, items: results.value.people.map(personItem) },
  { id: 'yours', label: 'Yours', ignoreFilter: true, items: results.value.involved.map(prItem) },
  { id: 'other', label: 'Other open', ignoreFilter: true, items: results.value.other.map(prItem) },
  { id: 'closed', label: 'Recently closed', ignoreFilter: true, items: results.value.closed.map(prItem) },
  { id: 'stack-commands', label: 'Current stack', items: stackItems.value },
  { id: 'pr-commands', label: 'Current PR', items: currentPr.value ? commandItems(prCommandIds.value) : [] },
  { id: 'pr-actions', label: 'Run on this PR', items: runItems.value },
  { id: 'app-commands', label: 'App', items: commandItems(APP_COMMANDS) },
  // Last, so Enter runs a matching command rather than leaving for the browser.
  { id: 'github', label: 'GitHub', ignoreFilter: true, items: fallback.value },
])
</script>

<template>
  <UModal
    v-model:open="open"
    :content="{ onCloseAutoFocus }"
    title="Command bar"
    description="Search pull requests and people, or run a command."
    @after:leave="term = ''"
  >
    <template #content>
      <UCommandPalette
        v-model:search-term="term"
        :groups="groups"
        :fuse="{ resultLimit: 200 }"
        :input="searchInputAttrs"
        preserve-group-order
        placeholder="Search PRs, people, commands…"
        class="h-96"
      >
        <template #command-trailing="{ item }">
          <ShortcutKeys :keys="item.keys" class="ms-auto shrink-0" />
        </template>
      </UCommandPalette>
    </template>
  </UModal>
</template>

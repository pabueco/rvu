<script setup lang="ts">
import { filePatch, isGenerated, type FileChange } from '@core/domain/prFiles'
import type { DiffSide } from '@core/domain/types'
import { plural } from '@core/domain/words'
import { itemsSince, type DiffItem } from '@core/views/diffItems'
import type { AgentPanel } from '~/composables/useAgentQuestions'
import { AGENT_ICON, STARTING_POINT_BADGES } from '~/lib/badges'
import { lineInMiddle } from '~/lib/diffRows'
import { shortcutKeys } from '~/lib/shortcuts'

const props = defineProps<{
  file: FileChange
  /** The PR's whole change, whatever starting point is set, as a search's results are from it. */
  wholeChange?: boolean
  /** A line to bring into view and tint. */
  target?: { side: DiffSide; line: number } | null
}>()

const files = useFiles()
const commands = usePrCommands()
const attempt = useAttempt()
const { currentPr, currentSubject, findThread } = useWorkspace()
const { panel, panelSubject } = useAgentQuestions()

const file = toRef(props, 'file')
const seen = computed(() => files.seenOf(file.value))

const { shown: sinceShown } = useDiffSince(() => (props.wholeChange ? null : file.value))
const since = computed(() => (sinceShown.value?.kind === 'since' ? sinceShown.value : null))
/** The file as the diff shows it: since the starting point where it can, else its whole change. */
const diffFile = computed(() => since.value?.file ?? file.value)
const sinceNote = computed(() => {
  const shown = sinceShown.value
  return shown && shown.kind !== 'loading' ? shown.note : null
})
const comparing = computed(() => sinceShown.value?.kind === 'loading')
const stats = computed(() => ({
  additions: diffFile.value.additions,
  deletions: diffFile.value.deletions,
  changedFiles: 1,
}))
/** A diff since and the whole change never share a renderer. */
const diffKey = computed(() => `${files.source.value}:${since.value ? 'since' : 'whole'}:${file.value.path}`)
/**
 * Neither Local's merge base, a diff since's older side nor a stack's base is GitHub's, so their lines
 * take no comments, and threads on them go above the first hunk.
 */
const newSideOnly = computed(
  () => files.source.value === 'local' || since.value !== null || currentSubject.value?.kind === 'stack',
)

/** On a stack page, the PRs that changed the file, each opening its own Files tab at it. */
const places = computed(() => files.placesOf(file.value.path))

const patch = computed(() => filePatch(diffFile.value))
/** One function per file, so the diff isn't set up again whenever this renders. */
const loadContents = computed(() => {
  if (since.value) return since.value.loadContents

  const shownFile = file.value
  return () => files.loadContents(shownFile)
})
const differs = computed(() => files.differing.value.has(file.value.path))
const openInEditorTip = computed(() =>
  files.source.value === 'remote' && differs.value
    ? 'Open your local copy, which differs from this one'
    : 'Open in editor',
)

/** Says whose version was seen, when that's GitHub's and this one is the local one. */
const changedNote = computed(() => {
  const viewedOnGitHub = files.state.value?.viewed[file.value.path] === 'viewed'
  return files.source.value === 'local' && differs.value && viewedOnGitHub
    ? 'Changed since you saw it: you marked GitHub’s version seen, and yours differs.'
    : 'Changed since you saw it.'
})

/** What the lines of the difference mean, which a file only one side has says more plainly. */
const differenceNote = computed(() => {
  if (file.value.status === 'added') return 'This file exists only on your machine.'
  if (file.value.status === 'removed') return 'Your local branch doesn’t have this file. GitHub’s version does.'
  return 'How your local version differs from GitHub’s: + only yours, − only on GitHub.'
})

/** Generated files the user asked to see anyway, for as long as the app runs. */
const shownGenerated = ref(new Set<string>())
/** Not while a line of it is asked for. */
const folded = computed(
  () => !props.target && isGenerated(file.value.path) && !shownGenerated.value.has(file.value.path),
)

const hiddenComments = computed(() => files.hiddenThreadCount(file.value.path))
const hiddenCommentsNote = computed(() => {
  const verb = hiddenComments.value === 1 ? 'is' : 'are'
  return `${plural(hiddenComments.value, 'comment')} on this file ${verb} only shown in Remote.`
})
const commentedDiff = ref<{ startComment(place: { subject: 'file' }): Promise<void> } | null>(null)

/** The PRs whose files are on screen: the PR's, or a stack's members'. */
const prKeys = computed(() => {
  const subject = currentSubject.value
  if (!subject) return []
  return subject.kind === 'pr' ? [subject.key] : subject.stack.members.map(member => member.pr.key)
})

/** The agent's panel, when it's about lines of this file, or a thread or an item on it. */
const agentPanel = computed(() => {
  const open = panel.value
  if (!open || !prKeys.value.includes(open.prKey)) return null

  return pathsOf(open).includes(file.value.path) ? open : null
})

/** The files it shows beside. An item can have a card in more than one. */
function pathsOf(open: AgentPanel): (string | null | undefined)[] {
  const subject = panelSubject(open)
  if (!subject) return []

  if (subject.kind === 'thread') return [findThread(subject.threadKey)?.thread.path]
  if (subject.kind === 'lines') return [subject.anchor.path]
  return files.itemPaths(open.prKey, subject.itemKey)
}

const scroller = ref<HTMLElement | null>(null)
watch(
  () => file.value.path,
  () => scroller.value?.scrollTo({ top: 0 }),
)

// "Open in editor" opens the file where the viewer is in it.
const { fileLineInView } = useThreadAndFileOnScreen()
const lineInView = () => (scroller.value ? lineInMiddle(scroller.value) : null)
fileLineInView.value = lineInView
onBeforeUnmount(() => {
  if (fileLineInView.value === lineInView) fileLineInView.value = null
})

/** Why there are no lines to show, or null when there are. */
const noLines = computed(() => {
  if (diffFile.value.patch) return null
  if (file.value.status === 'renamed') return `Renamed from ${file.value.previousPath}, with no changes.`
  return 'No diff to show. It’s a binary file, or too large.'
})

const isWholeFile = computed(() => files.wholeFiles.value.has(file.value.path))
/** Only a changed file has unchanged lines to show, and they come from its contents. */
const canShowWhole = computed(() => {
  const status = diffFile.value.status
  return (status === 'modified' || status === 'renamed') && Boolean(patch.value) && !folded.value
})
/** The toggle can be on for a path that is shown differently elsewhere, so the diff also needs the toggle to be offered. */
const whole = computed(() => isWholeFile.value && canShowWhole.value)

const fileItems = computed(() => files.itemsShownFor(file.value.path))
/** Those the diff has lines for. A whole file has all lines, and a file without a diff none. */
const drawnItems = computed(() => {
  if (noLines.value) return []
  return since.value && !whole.value ? itemsSince(fileItems.value, since.value.file) : fileItems.value
})
const distinctItems = (placed: DiffItem[]) => new Set(placed.map(({ item }) => item)).size
const hiddenItems = computed(() => distinctItems(fileItems.value) - distinctItems(drawnItems.value))
const hiddenItemsNote = computed(() => {
  const [are, they] = hiddenItems.value === 1 ? ['isn’t', 'It’s'] : ['aren’t', 'They’re']
  return `${plural(hiddenItems.value, 'item')} on this file ${are} in this diff. ${they} on the Agent tab.`
})

// A stack's diff is on no one PR's page on GitHub.
const openOnGitHub = computed(() =>
  currentPr.value ? [{ label: 'Open on GitHub', icon: 'i-lucide-github', onSelect: commands.openFileOnGitHub }] : [],
)

const menu = computed(() => [
  [...openOnGitHub.value, { label: 'Copy path', icon: 'i-lucide-copy', onSelect: commands.copyPath }],
  ...(canShowWhole.value
    ? [
        [
          {
            label: 'Show whole file',
            icon: 'i-lucide-unfold-vertical',
            type: 'checkbox' as const,
            checked: isWholeFile.value,
            shortcut: 'toggleWholeFile' as const,
            onUpdateChecked: () => files.toggleWhole(file.value.path),
          },
        ],
      ]
    : []),
])

const seenButton = computed(() =>
  seen.value === 'seen'
    ? ({ icon: 'i-lucide-circle-check', label: 'Seen', variant: 'soft', color: 'success' } as const)
    : ({ icon: 'i-lucide-circle', label: 'Mark seen', variant: 'ghost', color: 'neutral' } as const),
)

// Only the Files tab reads through a list. Elsewhere, moving on is up to the user.
const seenTip = computed(() => {
  if (seen.value === 'seen') return 'Mark not seen'
  return files.shown.value ? 'Mark seen, and go to the next file' : 'Mark seen'
})

async function toggleSeen() {
  await attempt(() => files.toggleSeen(file.value, { advance: files.shown.value }))
}
</script>

<template>
  <div class="flex-1 min-h-0 flex flex-col min-w-0">
    <!-- As the pane narrows, "Open in editor" loses its label and then the stats go, so the path keeps room. -->
    <div class="@container flex items-center gap-2 px-4 py-1.5 border-b border-default">
      <FilesFileIcon :status="file.status" />
      <div class="flex-1 min-w-0 flex items-center gap-3">
        <CodePath :path="file.path" @copy="commands.copyPath" />
        <div v-if="places.length" class="shrink-0 flex items-center gap-1.5 text-sm text-muted">
          <span>·</span>
          <span>Open in</span>
          <StackPlace
            v-for="{ place, pr } in places"
            :key="pr.key"
            openable
            :place="place"
            :pr="pr"
            @open="files.openFileIn(pr.key, file.path)"
          />
        </div>
        <PrStats :stats="stats" hide-files class="shrink-0 text-sm @max-[440px]:hidden" />
      </div>
      <AppTooltip v-if="seen" shortcut="toggleSeen" :text="seenTip">
        <UButton
          :icon="seenButton.icon"
          :label="seenButton.label"
          :variant="seenButton.variant"
          :color="seenButton.color"
          class="shrink-0"
          @click="toggleSeen"
        />
      </AppTooltip>

      <AppTooltip v-if="files.canCommentOn(file.path) && patch && !folded" text="Comment on file">
        <UButton
          icon="i-lucide-message-square-plus"
          aria-label="Comment on file"
          variant="ghost"
          color="neutral"
          class="shrink-0"
          @click="commentedDiff?.startComment({ subject: 'file' })"
        />
      </AppTooltip>

      <AppTooltip v-if="commands.canOpenInEditor.value" shortcut="openInEditor" :text="openInEditorTip">
        <UButton
          icon="i-lucide-code"
          label="Open in editor"
          aria-label="Open in editor"
          variant="ghost"
          color="neutral"
          class="shrink-0"
          :ui="{ label: '@max-[600px]:hidden' }"
          @click="commands.openInEditor"
        />
      </AppTooltip>

      <UDropdownMenu :items="menu" :content="{ align: 'end' }">
        <AppTooltip text="More">
          <UButton icon="i-lucide-ellipsis" variant="ghost" color="neutral" aria-label="More" class="shrink-0" />
        </AppTooltip>
        <template #item-trailing="{ item }">
          <ShortcutKeys v-if="'shortcut' in item" :keys="shortcutKeys(item.shortcut)" class="ms-4" />
        </template>
      </UDropdownMenu>
    </div>

    <div class="flex-1 min-h-0 flex">
      <div
        ref="scroller"
        tabindex="-1"
        data-arrow-scroll
        class="flex-1 min-w-0 min-h-0 overflow-y-auto p-4 pb-16 space-y-2 outline-none"
      >
        <CodeNote v-if="sinceNote" :icon="STARTING_POINT_BADGES.point.icon">
          {{ sinceNote }}
        </CodeNote>

        <CodeNote v-if="seen === 'changed'" icon="i-lucide-history" tone="warning">
          {{ changedNote }}
        </CodeNote>

        <CodeNote v-if="files.source.value === 'remote' && differs" icon="i-lucide-git-compare">
          Your local branch has a different version of this file.
        </CodeNote>

        <CodeNote v-if="files.source.value === 'difference'" icon="i-lucide-git-compare">
          {{ differenceNote }}
        </CodeNote>

        <CodeNote v-if="hiddenComments" icon="i-lucide-message-square">
          {{ hiddenCommentsNote }}
          <UButton label="Show in Remote" variant="link" size="xs" class="p-0" @click="files.setSource('remote')" />
        </CodeNote>

        <CodeNote v-if="hiddenItems" :icon="AGENT_ICON">{{ hiddenItemsNote }}</CodeNote>

        <CodeNote v-if="file.previousPath && file.patch">
          Renamed from <span class="font-mono">{{ file.previousPath }}</span>
        </CodeNote>

        <div
          v-if="folded"
          class="rounded-md border border-dashed border-accented px-4 py-6 text-center text-sm text-muted space-y-2"
        >
          <p>Generated file. Its diff is hidden.</p>
          <UButton
            label="Show diff"
            variant="soft"
            color="neutral"
            @click="shownGenerated = new Set([...shownGenerated, file.path])"
          />
        </div>

        <p
          v-else-if="noLines"
          class="rounded-md border border-dashed border-accented px-4 py-6 text-center text-sm text-muted"
        >
          {{ noLines }}
        </p>

        <p v-else-if="comparing" class="px-4 py-6 text-center text-sm text-muted">Comparing…</p>

        <!-- Each version gets its own diff: the same patch can sit in different files, and lines shown are loaded from one. -->
        <FilesCommentedDiff
          v-else-if="patch"
          ref="commentedDiff"
          :key="diffKey"
          :pr="currentPr"
          :file="diffFile"
          :patch="patch"
          :agent-items="drawnItems"
          :load-contents="loadContents"
          :whole-file="whole"
          :new-side-only="newSideOnly"
          :scroller="scroller"
          :target="target"
        />
      </div>

      <AgentSidePanel v-if="agentPanel" :panel="agentPanel" />
    </div>
  </div>
</template>

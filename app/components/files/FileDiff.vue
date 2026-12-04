<script setup lang="ts">
import { filePatch, isGenerated } from '@core/domain/prFiles'
import { plural } from '@core/domain/words'
import { SUMMARY_BADGES } from '~/lib/badges'
import { shortcutKeys } from '~/lib/shortcuts'

const files = usePrFiles()
const commands = usePrCommands()
const attempt = useAttempt()
const { currentPr } = useWorkspace()

const file = computed(() => files.selectedFile.value)
const seen = computed(() => (file.value ? files.seenOf(file.value) : null))

const { shown: sinceShown } = useDiffSince(file)
const since = computed(() => (sinceShown.value?.kind === 'since' ? sinceShown.value : null))
/** The file as the diff shows it: since the starting point where it can, else its whole change. */
const diffFile = computed(() => since.value?.file ?? file.value)
const sinceNote = computed(() => {
  const shown = sinceShown.value
  return shown && shown.kind !== 'loading' ? shown.note : null
})
const comparing = computed(() => sinceShown.value?.kind === 'loading')
const stats = computed(() => ({
  additions: diffFile.value?.additions ?? 0,
  deletions: diffFile.value?.deletions ?? 0,
  changedFiles: 1,
}))
/** A diff since and the whole change never share a renderer. */
const diffKey = computed(() => `${files.source.value}:${since.value ? 'since' : 'whole'}:${file.value?.path}`)
/** Neither Local's merge base nor a diff since's older side is GitHub's, so their lines take no comments. */
const newSideOnly = computed(() => files.source.value === 'local' || since.value !== null)

const patch = computed(() => diffFile.value && filePatch(diffFile.value))
/** One function per file, so the diff isn't set up again whenever this renders. */
const loadContents = computed(() => {
  if (since.value) return since.value.loadContents

  const shownFile = file.value
  return shownFile ? () => files.loadContents(shownFile) : undefined
})
const differs = computed(() => Boolean(file.value && files.differing.value.has(file.value.path)))
const openInEditorTip = computed(() =>
  files.source.value === 'remote' && differs.value
    ? 'Open your local copy, which differs from this one'
    : 'Open in editor',
)

/** Says whose version was seen, when that's GitHub's and this one is the local one. */
const changedNote = computed(() => {
  const viewedOnGitHub = file.value && files.state.value?.viewed[file.value.path] === 'viewed'
  return files.source.value === 'local' && differs.value && viewedOnGitHub
    ? 'Changed since you saw it: you marked GitHub’s version seen, and yours differs.'
    : 'Changed since you saw it.'
})

/** What the lines of the difference mean, which a file only one side has says more plainly. */
const differenceNote = computed(() => {
  if (file.value?.status === 'added') return 'This file exists only on your machine.'
  if (file.value?.status === 'removed') return 'Your local branch doesn’t have this file. GitHub’s version does.'
  return 'How your local version differs from GitHub’s: + only yours, − only on GitHub.'
})

/** Generated files the viewer asked to see anyway, for as long as the app runs. */
const shownGenerated = ref(new Set<string>())
const folded = computed(() =>
  Boolean(file.value && isGenerated(file.value.path) && !shownGenerated.value.has(file.value.path)),
)

const hiddenComments = computed(() => (file.value ? files.hiddenThreadCount(file.value.path) : 0))
const hiddenCommentsNote = computed(() => {
  const verb = hiddenComments.value === 1 ? 'is' : 'are'
  return `${plural(hiddenComments.value, 'comment')} on this file ${verb} only shown in Remote.`
})
const commentedDiff = ref<{ startComment(place: { subject: 'file' }): Promise<void> } | null>(null)

const scroller = ref<HTMLElement | null>(null)
watch(
  () => file.value?.path,
  () => scroller.value?.scrollTo({ top: 0 }),
)

const emptyMessage = computed(() => {
  const loaded = files.sourceFiles.value
  if (loaded.status === 'loading') return 'Loading…'
  return loaded.status === 'failed' ? '' : 'Select a file.'
})

/** Why there are no lines to show, or null when there are. */
const noLines = computed(() => {
  if (!file.value || diffFile.value?.patch) return null
  if (file.value.status === 'renamed') return `Renamed from ${file.value.previousPath}, with no changes.`
  return 'No diff to show. It’s a binary file, or too large.'
})

const isWholeFile = computed(() => Boolean(file.value && files.wholeFiles.value.has(file.value.path)))
/** Only a changed file has unchanged lines to show, and they come from its contents. */
const canShowWhole = computed(() => {
  const status = diffFile.value?.status
  return (status === 'modified' || status === 'renamed') && Boolean(patch.value && loadContents.value && !folded.value)
})
/** The toggle can be on for a path that is shown differently elsewhere, so the diff also needs the toggle to be offered. */
const whole = computed(() => isWholeFile.value && canShowWhole.value)

const menu = computed(() => [
  [
    {
      label: 'Open on GitHub',
      icon: 'i-lucide-github',
      onSelect: commands.openFileOnGitHub,
    },
    { label: 'Copy path', icon: 'i-lucide-copy', onSelect: commands.copyPath },
  ],
  ...(canShowWhole.value
    ? [
        [
          {
            label: 'Show whole file',
            icon: 'i-lucide-unfold-vertical',
            type: 'checkbox' as const,
            checked: isWholeFile.value,
            shortcut: 'toggleWholeFile' as const,
            onUpdateChecked: () => {
              if (file.value) files.toggleWhole(file.value.path)
            },
          },
        ],
      ]
    : []),
])

async function toggleSeen() {
  const current = file.value
  if (!current) return
  await attempt(() => files.toggleSeen(current, { advance: true }))
}
</script>

<template>
  <section class="h-full min-h-0 flex flex-col min-w-0" aria-label="File diff">
    <div v-if="!file" class="flex-1 flex items-center justify-center text-sm text-muted">
      {{ emptyMessage }}
    </div>

    <template v-else>
      <!-- As the pane narrows, "Open in editor" loses its label and then the stats go, so the path keeps room. -->
      <div class="@container flex items-center gap-2 px-4 py-1.5 border-b border-default">
        <FilesFileIcon :status="file.status" />
        <div class="flex-1 min-w-0 flex items-center gap-3">
          <CodePath :path="file.path" @copy="commands.copyPath" />
          <PrStats :stats="stats" hide-files class="shrink-0 text-sm @max-[440px]:hidden" />
        </div>
        <AppTooltip v-if="seen" :text="seen === 'seen' ? 'Mark not seen' : 'Mark seen, and go to the next file'">
          <UButton
            :icon="seen === 'seen' ? 'i-lucide-circle-check' : 'i-lucide-circle'"
            :label="seen === 'seen' ? 'Seen' : 'Mark seen'"
            :variant="seen === 'seen' ? 'soft' : 'ghost'"
            :color="seen === 'seen' ? 'success' : 'neutral'"
            class="shrink-0"
            @click="toggleSeen"
          >
            <template #trailing>
              <ShortcutKeys :keys="shortcutKeys('toggleSeen')" size="sm" />
            </template>
          </UButton>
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

      <div
        ref="scroller"
        tabindex="-1"
        data-arrow-scroll
        class="flex-1 min-h-0 overflow-y-auto p-4 pb-16 space-y-2 outline-none"
      >
        <CodeNote v-if="sinceNote" :icon="SUMMARY_BADGES.point.icon">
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
          v-else-if="patch && diffFile && currentPr"
          ref="commentedDiff"
          :key="diffKey"
          :pr="currentPr"
          :file="diffFile"
          :patch="patch"
          :load-contents="loadContents"
          :whole-file="whole"
          :new-side-only="newSideOnly"
          :scroller="scroller"
        />
      </div>
    </template>
  </section>
</template>

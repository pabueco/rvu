<script setup lang="ts">
import { canResolve } from '@core/domain/types'
import { threadsForAgent } from '@core/domain/threadForAgent'
import { collapseKeys } from '@core/views/collapseKeys'
import { folderEmptyMessage, isThreadFolder } from '@core/views/folders'
import { forAgentThreads, stackForAgentThreads } from '@core/views/conversationSince'
import { OVERVIEW_GROUP, type ViewGroup } from '@core/views/threadViews'
import { plural } from '@core/domain/words'
import { summaryChanges } from '~/composables/usePrSummary'

const {
  currentGroups,
  currentThreadTree,
  selection,
  repos,
  loadingRepos,
  prLoad,
  prHeaderOf,
  filterableFolder,
  currentRoleCounts,
  resolveThreads,
  ownsCurrentPr,
  viewer,
} = useWorkspace()
const { folderFilters, folderSorts } = usePreferences()
const toast = useToast()
const copy = useCopy()
const { draftStatuses } = useDrafts()
const { isCollapsed, toggle } = useCollapsed()
// Off a PR page, and on All changes, these are the workspace's own groups.
const { groups, belowLine, quietLine, quietFolded, quietOpens, toggleQuiet } = useConversationSince()

const now = useNow(60_000)

const folderId = computed(() => (selection.value.kind === 'folder' ? selection.value.id : null))
const isFolder = computed(() => folderId.value !== null)
const waitingTime = computed(() => {
  const id = folderId.value
  return id !== null && isThreadFolder(id) && folderSorts.value[id] === 'waiting'
})
const count = computed(() => currentGroups.value.reduce((total, g) => total + g.threads.length, 0))
const groupKey = collapseKeys.threadSection

/** The sections whose header stands out, by group key. */
const SECTION_HIGHLIGHTS: Record<string, 'primary' | 'draft' | undefined> = { needs_you: 'primary', pending: 'draft' }

/** `collapsed` is undefined where a section can't fold: one without a header, or one below the quiet line. */
interface SectionEntry {
  kind: 'section'
  key: string
  group: ViewGroup
  collapsed: boolean | undefined
}
type ListEntry = SectionEntry | { kind: 'quiet-line'; key: string; label: string }

const listedSection = (group: ViewGroup): SectionEntry => ({
  kind: 'section',
  key: group.key,
  group,
  collapsed: group.label ? isCollapsed(groupKey(group.key), group.collapsedByDefault ?? false) : undefined,
})

// The line folds these all at once, so their own saved state doesn't apply.
const quietSection = (group: ViewGroup): SectionEntry => ({
  kind: 'section',
  key: `quiet:${group.key}`,
  group,
  collapsed: undefined,
})

/** The sections, then the quiet line and, once it's unfolded, the quiet threads in their sections below it. */
const entries = computed<ListEntry[]>(() => {
  const line = quietLine.value
  const lineEntry: ListEntry[] = line ? [{ kind: 'quiet-line', key: 'quiet-line', label: line }] : []

  return [...groups.value.map(listedSection), ...lineEntry, ...belowLine.value.map(quietSection)]
})

const toResolve = (group: ViewGroup) => (group.resolvable ? group.threads.filter(view => canResolve(view.thread)) : [])

// The threads show resolved at once. One toast sums up what GitHub turned down, once all are settled.
async function resolveGroup(group: ViewGroup) {
  const { failed, error } = await resolveThreads(toResolve(group))
  if (failed) toast.add({ title: `Couldn’t resolve ${plural(failed, 'thread')}: ${error}`, color: 'error' })
}

// The Needs you comments an agent can act on, quiet ones too: Copy for agent doesn't follow the filter (spec §3).
const forAgent = computed(() => {
  if (selection.value.kind === 'stack') {
    return viewer.value ? stackForAgentThreads(currentGroups.value, summaryChanges.value, viewer.value) : []
  }
  if (selection.value.kind !== 'pr' || !ownsCurrentPr.value) return []

  return forAgentThreads(currentGroups.value, summaryChanges.value)
})

/** The section that offers Copy for agent: the first Needs you on screen, as the unfolded line can have another below it. */
const copyForAgentSection = computed(() => {
  const needsYou = entries.value.find(
    entry => entry.kind === 'section' && entry.group.key === 'needs_you' && entry.group.threads.length > 0,
  )
  return needsYou?.key
})

const toCopyForAgent = (entry: SectionEntry) => (entry.key === copyForAgentSection.value ? forAgent.value : [])

const emptyMessage = computed(() => {
  if (!repos.value.length) return 'Add a repo to see its threads.'
  if (selection.value.kind === 'pr') {
    const load = prLoad.value[selection.value.prKey]
    if (load === 'loading') return 'Loading threads…'
    if (load === 'failed') return 'Couldn’t load this PR’s threads. Select it again to retry.'
    return 'No threads on this PR yet.'
  }
  if (selection.value.kind === 'stack') return 'No threads on this stack yet.'
  if (loadingRepos.value.length) return 'Loading open PRs…'
  const folder = filterableFolder.value
  return folder ? folderEmptyMessage(folder, folderFilters.value[folder]) : ''
})
</script>

<template>
  <section class="h-full min-h-0 flex flex-col min-w-0" aria-label="Threads">
    <ThreadsFolderHeader v-if="folderId" :folder-id="folderId" :count="count" :role-counts="currentRoleCounts" />

    <div class="flex-1 min-h-0 overflow-y-auto p-1.5 space-y-2">
      <p v-if="!count" class="px-2 py-6 text-center text-sm text-muted">
        {{ emptyMessage }}
      </p>

      <ThreadsGroupTree
        v-if="currentThreadTree"
        :nodes="currentThreadTree"
        :item-key="view => view.thread.key"
        :header-of="prHeaderOf"
      >
        <template #item="{ item: view, withTitle }">
          <ThreadsThreadCard
            :view="view"
            :with-title="withTitle"
            :now="now"
            :draft="draftStatuses.get(view.thread.key)"
            :waiting-time="waitingTime"
          />
        </template>
      </ThreadsGroupTree>

      <template v-else>
        <template v-for="entry in entries" :key="entry.key">
          <FoldedGroupLine
            v-if="entry.kind === 'quiet-line'"
            :label="entry.label"
            :folded="quietFolded"
            :inert="!quietOpens"
            @toggle="toggleQuiet"
          />
          <ThreadsPrOverview
            v-else-if="entry.group.key === OVERVIEW_GROUP"
            :description="entry.group.threads[0] ?? null"
          />
          <div v-else-if="entry.group.threads.length" class="space-y-0.5">
            <ThreadsSectionHeader
              v-if="entry.group.label"
              :label="entry.group.label"
              :count="entry.group.threads.length"
              :highlight="SECTION_HIGHLIGHTS[entry.group.key]"
              :collapsed="entry.collapsed"
              @toggle="toggle(groupKey(entry.group.key), entry.group.collapsedByDefault ?? false)"
            >
              <template v-if="toResolve(entry.group).length || toCopyForAgent(entry).length" #actions>
                <AppTooltip v-if="toCopyForAgent(entry).length" text="Copy these comments for an agent">
                  <UButton
                    :label="`Copy ${toCopyForAgent(entry).length} for agent`"
                    size="xs"
                    variant="ghost"
                    color="neutral"
                    @click="copy(threadsForAgent(toCopyForAgent(entry)), 'comments for an agent', { showText: false })"
                  />
                </AppTooltip>
                <AppTooltip v-if="toResolve(entry.group).length" text="Resolve these threads on GitHub">
                  <UButton
                    :label="`Resolve ${toResolve(entry.group).length}`"
                    size="xs"
                    variant="ghost"
                    color="neutral"
                    @click="resolveGroup(entry.group)"
                  />
                </AppTooltip>
              </template>
            </ThreadsSectionHeader>
            <template v-if="!entry.collapsed">
              <ThreadsThreadCard
                v-for="view in entry.group.threads"
                :key="view.thread.key"
                :view="view"
                :with-title="isFolder"
                :now="now"
                :dimmed="entry.group.dimmed"
                :show-state="!isFolder && !entry.group.label"
                :draft="draftStatuses.get(view.thread.key)"
                :resolvable="entry.group.resolvable && canResolve(view.thread)"
                :hide-review-size="!isFolder"
                :waiting-time="waitingTime"
              />
            </template>
          </div>
        </template>
      </template>
    </div>
  </section>
</template>

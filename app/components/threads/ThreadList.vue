<script setup lang="ts">
import { canResolve } from '@core/domain/types'
import { threadsForAgent } from '@core/domain/threadForAgent'
import { collapseKeys } from '@core/views/collapseKeys'
import { folderEmptyMessage, isThreadFolder } from '@core/views/folders'
import { forAgentThreads } from '@core/views/conversationSince'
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
} = useWorkspace()
const { folderFilters, folderSorts } = usePreferences()
const toast = useToast()
const copy = useCopy()
const { draftStatuses } = useDrafts()
const { isCollapsed, toggle } = useCollapsed()
// Off a PR page, and on All changes, these are the workspace's own groups.
const { groups, quietLine, quietFolded, quietOpens, toggleQuiet } = useConversationSince()

const now = useNow(60_000)

const folderId = computed(() => (selection.value.kind === 'folder' ? selection.value.id : null))
const isFolder = computed(() => folderId.value !== null)
const waitingTime = computed(() => {
  const id = folderId.value
  return id !== null && isThreadFolder(id) && folderSorts.value[id] === 'waiting'
})
const count = computed(() => currentGroups.value.reduce((total, g) => total + g.threads.length, 0))
const groupKey = collapseKeys.threadSection

const toResolve = (group: ViewGroup) => (group.resolvable ? group.threads.filter(view => canResolve(view.thread)) : [])

// The threads show resolved at once. One toast sums up what GitHub turned down, once all are settled.
async function resolveGroup(group: ViewGroup) {
  const { failed, error } = await resolveThreads(toResolve(group))
  if (failed) toast.add({ title: `Couldn’t resolve ${plural(failed, 'thread')}: ${error}`, color: 'error' })
}

// The Needs you comments an agent can act on: the code threads whose code didn't change since the starting point.
const toCopyForAgent = (group: ViewGroup) => {
  if (group.key !== 'needs_you' || selection.value.kind !== 'pr' || !ownsCurrentPr.value) return []

  const codeThreads = group.threads.filter(view => view.thread.kind === 'code')
  return forAgentThreads(codeThreads, summaryChanges.value)
}

const emptyMessage = computed(() => {
  if (!repos.value.length) return 'Add a repo to see its threads.'
  if (selection.value.kind === 'pr') {
    const load = prLoad.value[selection.value.prKey]
    if (load === 'loading') return 'Loading threads…'
    if (load === 'failed') return 'Couldn’t load this PR’s threads. Select it again to retry.'
    return 'No threads on this PR yet.'
  }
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
        <template v-for="group in groups" :key="group.key">
          <ThreadsPrOverview v-if="group.key === OVERVIEW_GROUP" :description="group.threads[0] ?? null" />
          <div v-else-if="group.threads.length" class="space-y-0.5">
            <ThreadsSectionHeader
              v-if="group.label"
              :label="group.label"
              :count="group.threads.length"
              :highlight="group.key === 'needs_you'"
              :collapsed="isCollapsed(groupKey(group.key), group.collapsedByDefault ?? false)"
              @toggle="toggle(groupKey(group.key), group.collapsedByDefault ?? false)"
            >
              <template v-if="toResolve(group).length || toCopyForAgent(group).length" #actions>
                <AppTooltip v-if="toCopyForAgent(group).length" text="Copy these comments for an agent">
                  <UButton
                    :label="`Copy ${toCopyForAgent(group).length} for agent`"
                    size="xs"
                    variant="ghost"
                    color="neutral"
                    @click="copy(threadsForAgent(toCopyForAgent(group)), 'comments for an agent', { showText: false })"
                  />
                </AppTooltip>
                <AppTooltip v-if="toResolve(group).length" text="Resolve these threads on GitHub">
                  <UButton
                    :label="`Resolve ${toResolve(group).length}`"
                    size="xs"
                    variant="ghost"
                    color="neutral"
                    @click="resolveGroup(group)"
                  />
                </AppTooltip>
              </template>
            </ThreadsSectionHeader>
            <template v-if="!group.label || !isCollapsed(groupKey(group.key), group.collapsedByDefault ?? false)">
              <ThreadsThreadCard
                v-for="view in group.threads"
                :key="view.thread.key"
                :view="view"
                :with-title="isFolder"
                :now="now"
                :dimmed="group.dimmed"
                :show-state="!isFolder && !group.label"
                :draft="draftStatuses.get(view.thread.key)"
                :resolvable="group.resolvable && canResolve(view.thread)"
                :hide-review-size="!isFolder"
                :waiting-time="waitingTime"
              />
            </template>
          </div>
        </template>
        <FoldedGroupLine
          v-if="quietLine"
          :label="quietLine"
          :folded="quietFolded"
          :inert="!quietOpens"
          @toggle="toggleQuiet"
        />
      </template>
    </div>
  </section>
</template>

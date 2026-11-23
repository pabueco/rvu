<script setup lang="ts">
import { canResolve } from '@core/domain/types'
import { collapseKeys } from '@core/views/collapseKeys'
import { folderEmptyMessage } from '@core/views/folders'
import { OVERVIEW_GROUP, type ViewGroup } from '@core/views/threadViews'

const {
  currentGroups,
  currentThreadTree,
  selection,
  repos,
  prLoad,
  prHeaderOf,
  filterableFolder,
  folderFilters,
  currentRoleCounts,
  resolveThreads,
} = useWorkspace()
const toast = useToast()
const { drafts } = useDrafts()
const { isCollapsed, toggle } = useCollapsed()

const now = ref(Date.now())
let timer: ReturnType<typeof setInterval>
onMounted(() => {
  timer = setInterval(() => {
    now.value = Date.now()
  }, 60_000)
})
onUnmounted(() => clearInterval(timer))

const folderId = computed(() => (selection.value.kind === 'folder' ? selection.value.id : null))
const isFolder = computed(() => folderId.value !== null)
const count = computed(() => currentGroups.value.reduce((total, g) => total + g.threads.length, 0))
const groupKey = collapseKeys.threadSection

const toResolve = (group: ViewGroup) => (group.resolvable ? group.threads.filter(view => canResolve(view.thread)) : [])

const resolvingGroup = ref<string | null>(null)
async function resolveGroup(group: ViewGroup) {
  resolvingGroup.value = group.key
  try {
    const { failed, error } = await resolveThreads(toResolve(group))
    if (failed)
      toast.add({
        title: `Couldn’t resolve ${failed === 1 ? '1 thread' : `${failed} threads`}: ${error}`,
        color: 'error',
      })
  } finally {
    resolvingGroup.value = null
  }
}

const emptyMessage = computed(() => {
  if (!repos.value.length) return 'Add a repo to see its threads.'
  if (selection.value.kind === 'pr') {
    const load = prLoad.value[selection.value.prKey]
    if (load === 'loading') return 'Loading threads…'
    if (load === 'failed') return 'Couldn’t load this PR’s threads. Select it again to retry.'
    return 'No threads on this PR yet.'
  }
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
            :draft="drafts.get(view.thread.key)?.status"
          />
        </template>
      </ThreadsGroupTree>

      <template v-else>
        <template v-for="group in currentGroups" :key="group.key">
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
              <template v-if="toResolve(group).length" #actions>
                <AppTooltip text="Resolve these threads on GitHub">
                  <UButton
                    :label="`Resolve ${toResolve(group).length}`"
                    size="xs"
                    variant="ghost"
                    color="neutral"
                    :loading="resolvingGroup === group.key"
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
                :draft="drafts.get(view.thread.key)?.status"
                :resolvable="group.resolvable && canResolve(view.thread)"
                :hide-review-size="!isFolder"
              />
            </template>
          </div>
        </template>
      </template>
    </div>
  </section>
</template>

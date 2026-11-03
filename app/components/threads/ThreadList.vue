<script setup lang="ts">
const { currentView, currentGroups, selection, repos, prLoad } = useWorkspace()
const { drafts } = useDrafts()
const { isCollapsed, toggle } = useCollapsed()

const now = ref(Date.now())
let timer: ReturnType<typeof setInterval>
onMounted(() => { timer = setInterval(() => { now.value = Date.now() }, 60_000) })
onUnmounted(() => clearInterval(timer))

const isFolder = computed(() => selection.value.kind === 'folder')
const inDrafts = computed(() => selection.value.kind === 'folder' && selection.value.id === 'drafts')
const isEmpty = computed(() => inDrafts.value
  ? ![...drafts.value.values()].some(d => d.body.trim())
  : currentGroups.value.every(g => g.threads.length === 0))
const groupKey = (key: string) => `threads:${key}`

const count = computed(() => inDrafts.value
  ? [...drafts.value.values()].filter(d => d.body.trim()).length
  : currentGroups.value.reduce((total, g) => total + g.threads.length, 0))

const emptyMessage = computed(() => {
  if (!repos.value.length) return 'Add a repo to see its threads.'
  if (selection.value.kind === 'pr') {
    const load = prLoad.value[selection.value.prKey]
    if (load === 'loading') return 'Loading threads…'
    if (load === 'failed') return 'Couldn’t load this PR’s threads. Select it again to retry.'
    return 'No threads on this PR yet.'
  }
  if (selection.value.id === 'inbox') return 'Nothing needs you right now.'
  if (selection.value.id === 'waiting') return 'You aren’t waiting on anyone.'
  return 'No drafts.'
})
</script>

<template>
  <section class="h-full min-h-0 flex flex-col min-w-0" aria-label="Threads">
    <header v-if="isFolder" class="flex items-baseline gap-2 px-3 py-2.5 border-b border-default">
      <h1 class="text-sm font-semibold text-highlighted">
        {{ currentView?.title ?? 'Drafts' }}
      </h1>
      <span v-if="count" class="text-xs text-dimmed tabular-nums">{{ count }}</span>
    </header>

    <div class="flex-1 min-h-0 overflow-y-auto p-1.5 space-y-2">
      <p v-if="isEmpty" class="px-2 py-6 text-center text-sm text-muted">
        {{ emptyMessage }}
      </p>

      <ThreadsDraftsList v-if="inDrafts" />

      <template v-for="group in currentGroups" :key="group.key">
        <div v-if="group.threads.length" class="space-y-0.5">
          <SidebarCollapseHeader
            v-if="group.label"
            :collapsed="isCollapsed(groupKey(group.key), group.collapsedByDefault ?? false)"
            @toggle="toggle(groupKey(group.key), group.collapsedByDefault ?? false)"
          >
            <span class="text-xs font-medium text-muted">{{ group.label }}</span>
            <span class="text-xs text-dimmed tabular-nums">{{ group.threads.length }}</span>
          </SidebarCollapseHeader>
          <template v-if="!group.label || !isCollapsed(groupKey(group.key), group.collapsedByDefault ?? false)">
            <ThreadsThreadCard
              v-for="view in group.threads"
              :key="view.thread.key"
              :view="view"
              :show-pr="isFolder"
              :now="now"
              :dimmed="group.dimmed"
              :show-state="!isFolder && !group.label"
              :draft="drafts.get(view.thread.key)?.status"
            />
          </template>
        </div>
      </template>
    </div>
  </section>
</template>

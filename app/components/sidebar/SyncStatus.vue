<script setup lang="ts">
import { rateLimitRows, repoSyncRow, syncStatusText, type Reloading } from '@core/views/syncStatus'

const { repos, syncStates, reloading, refreshingPr, reload, viewer, snapshots, rateBudgets } = useWorkspace()

const now = ref(Date.now())
let timer: ReturnType<typeof setInterval>
onMounted(() => { timer = setInterval(() => { now.value = Date.now() }, 15_000) })
onUnmounted(() => clearInterval(timer))

const reloadingWhat = computed<Reloading>(() => {
  if (reloading.value) return 'everything'
  return refreshingPr.value === null ? null : { prNumber: refreshingPr.value }
})

const text = computed(() => syncStatusText(
  repos.value.map(r => syncStates.value[r]).filter(s => s !== undefined),
  reloadingWhat.value,
  now.value,
))

const repoRows = computed(() => {
  const openPrs = new Map<string, number>()
  for (const { pr } of snapshots.value.values()) {
    if (pr.status === 'open') openPrs.set(pr.repo, (openPrs.get(pr.repo) ?? 0) + 1)
  }
  return repos.value.flatMap((repo) => {
    const state = syncStates.value[repo]
    return state ? [repoSyncRow(repo, state, openPrs.get(repo) ?? 0, now.value)] : []
  })
})

const limitRows = computed(() => rateLimitRows(rateBudgets.value, now.value))
</script>

<template>
  <UPopover
    v-if="text"
    mode="hover"
    :open-delay="300"
    :close-delay="150"
    :content="{ side: 'top', align: 'start' }"
    @update:open="(open: boolean) => open && (now = Date.now())"
  >
    <UButton
      :label="text"
      size="xs"
      variant="ghost"
      color="neutral"
      class="max-w-full text-dimmed hover:text-default"
      :ui="{ label: 'truncate' }"
      aria-live="polite"
    />
    <template #content>
      <div class="w-72 divide-y divide-default text-xs">
        <div class="flex items-start gap-2 p-3">
          <div class="min-w-0 flex-1 space-y-0.5">
            <p class="font-medium text-highlighted">
              {{ text }}
            </p>
            <p v-if="viewer" class="text-muted">
              Signed in as @{{ viewer.login }}
            </p>
          </div>
          <AppTooltip shortcut="reload">
            <UButton
              icon="i-lucide-refresh-cw"
              size="xs"
              variant="ghost"
              color="neutral"
              aria-label="Reload"
              :loading="reloading"
              @click="reload()"
            />
          </AppTooltip>
        </div>

        <section class="space-y-2 p-3">
          <h3 class="font-medium text-muted">
            Repos
          </h3>
          <div v-for="row in repoRows" :key="row.repo" class="space-y-0.5">
            <p class="flex items-baseline gap-2">
              <span class="min-w-0 flex-1 truncate text-default" :title="row.repo">{{ row.repo }}</span>
              <span class="shrink-0 text-dimmed tabular-nums">{{ row.openPrs }} open PRs</span>
            </p>
            <p class="text-dimmed">
              Synced {{ row.synced }}{{ row.next ? ` · next ${row.next}` : '' }}
            </p>
            <p v-if="row.error" class="text-error">
              {{ row.error }}
            </p>
          </div>
        </section>

        <section class="space-y-2 p-3">
          <h3 class="font-medium text-muted">
            GitHub rate limits
          </h3>
          <p v-if="!limitRows.length" class="text-dimmed">
            No requests yet
          </p>
          <div v-for="row in limitRows" :key="row.label" class="space-y-1">
            <p class="flex items-baseline gap-2">
              <span class="flex-1 text-default">{{ row.label }}</span>
              <span class="text-dimmed tabular-nums">{{ row.used }} / {{ row.limit }} · resets in {{ row.resetsIn }}</span>
            </p>
            <UProgress :model-value="row.used" :max="row.limit" size="xs" :color="row.low ? 'warning' : 'primary'" />
          </div>
        </section>
      </div>
    </template>
  </UPopover>
</template>

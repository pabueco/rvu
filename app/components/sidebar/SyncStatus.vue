<script setup lang="ts">
import { syncPercent } from '@core/views/syncProgress'
import { rateLimitRows, repoSyncRow, syncStatusText, type Reloading } from '@core/views/syncStatus'

const { repos, syncStates, reloading, refreshingPr, reload, viewer, snapshots, rateBudgets } = useWorkspace()

const now = useNow(15_000)

const reloadingWhat = computed<Reloading>(() => {
  if (reloading.value) return 'everything'
  return refreshingPr.value === null ? null : { prNumber: refreshingPr.value }
})

const text = computed(() =>
  syncStatusText(
    repos.value.map(r => syncStates.value[r]).filter(s => s !== undefined),
    reloadingWhat.value,
    now.value,
  ),
)

const repoRows = computed(() => {
  const openPrs = new Map<string, number>()
  for (const { pr } of snapshots.value.values()) {
    if (pr.status === 'open') openPrs.set(pr.repo, (openPrs.get(pr.repo) ?? 0) + 1)
  }
  return repos.value.flatMap(repo => {
    const state = syncStates.value[repo]
    return state ? [repoSyncRow(repo, state, openPrs.get(repo) ?? 0, now.value)] : []
  })
})

// The popover's "synced 3m ago" lines are relative to the clock, which only ticks every 15 seconds.
const refreshClockWhenOpened = (open: boolean) => {
  if (open) now.value = Date.now()
}

const limitRows = computed(() => rateLimitRows(rateBudgets.value, now.value))

/** How far the initial syncs still going have got, such as a repo added a moment ago. Null when none are. */
const initialPercent = computed(() => {
  const going = repos.value.flatMap(repo => {
    const progress = syncStates.value[repo]?.progress
    return progress && progress.stage !== 'done' ? [progress] : []
  })
  return going.length ? syncPercent(going) : null
})
</script>

<template>
  <div v-if="text" class="space-y-1">
    <UPopover
      mode="hover"
      :open-delay="300"
      :close-delay="150"
      :content="{ side: 'top', align: 'start' }"
      @update:open="refreshClockWhenOpened"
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
        <div class="w-80 divide-y divide-default text-sm">
          <div class="flex items-start gap-2 p-3">
            <div class="min-w-0 flex-1 space-y-0.5">
              <p class="font-medium text-highlighted">
                {{ text }}
              </p>
              <p v-if="viewer" class="text-muted">Signed in as @{{ viewer.login }}</p>
            </div>
            <AppTooltip shortcut="reload">
              <UButton
                icon="i-lucide-refresh-cw"
                variant="ghost"
                color="neutral"
                aria-label="Reload"
                :loading="reloading"
                @click="reload()"
              />
            </AppTooltip>
          </div>

          <section class="space-y-2 p-3">
            <h3 class="font-medium text-muted">Repos</h3>
            <div v-for="row in repoRows" :key="row.repo" class="space-y-0.5">
              <p class="flex items-baseline gap-2">
                <span class="min-w-0 flex-1 truncate text-default" :title="row.repo">{{ row.repo }}</span>
                <span class="shrink-0 text-dimmed tabular-nums">{{ row.openPrs }} open PRs</span>
              </p>
              <p class="text-dimmed">Synced {{ row.synced }}{{ row.next ? ` · next ${row.next}` : '' }}</p>
              <p v-if="row.error" class="text-error">
                {{ row.error }}
              </p>
            </div>
          </section>

          <section class="space-y-2 p-3">
            <h3 class="font-medium text-muted">GitHub rate limits</h3>
            <p v-if="!limitRows.length" class="text-dimmed">No requests yet</p>
            <div v-for="row in limitRows" :key="row.label" class="space-y-1">
              <p class="flex items-baseline gap-2">
                <span class="flex-1 text-default">{{ row.label }}</span>
                <span class="text-dimmed tabular-nums">
                  {{ row.used }} / {{ row.limit }} · resets in {{ row.resetsIn }}
                </span>
              </p>
              <UProgress :model-value="row.used" :max="row.limit" size="xs" :color="row.low ? 'warning' : 'primary'" />
            </div>
          </section>
        </div>
      </template>
    </UPopover>
    <UProgress v-if="initialPercent !== null" :model-value="initialPercent" size="xs" class="px-2.5" />
  </div>
</template>

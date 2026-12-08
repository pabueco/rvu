<script setup lang="ts">
import { localMark, syncSummary } from '@core/views/localSync'
import type { LocalUnavailable } from '~/composables/files/load'

const { currentPr } = useWorkspace()
const files = useFiles()

const local = computed(() => files.state.value?.local ?? null)
const sync = computed(() => files.localVersion.value?.sync ?? null)

const UNAVAILABLE: Record<LocalUnavailable, string> = {
  no_checkout: 'No local checkout set for this repo.',
  no_branch: 'This PR’s branch isn’t in the local checkout.',
  no_base: 'The base branch isn’t in the local checkout.',
}

const differingCount = computed(() => files.differing.value.size)

const short = (sha: string) => sha.slice(0, 7)

/** How Local stands, once both versions are in: by commits, and whether the changes differ. */
const syncLine = computed(() => {
  const status = sync.value
  if (!status || files.state.value?.remote.status !== 'ready') return null
  return syncSummary(status, files.content.value)
})

const localVersionMark = computed(() => {
  const version = files.localVersion.value
  return version ? localMark(version.sync, version.counts) : null
})

/** Why Local can't be shown, which then takes the line. */
const localProblem = computed(() => {
  const current = local.value
  if (current?.status === 'unavailable') return UNAVAILABLE[current.reason]
  if (current?.status === 'failed') return `Couldn’t read the local branch: ${current.error}`
  return null
})

/** Which sources are still loading, so the control can be there before they are. */
const loading = computed(() => {
  const current = files.state.value
  const localLoading = !current || current.local.status === 'loading'
  return {
    remote: !current || current.remote.status === 'loading',
    local: localLoading,
    difference: localLoading || files.localVersion.value?.difference.status === 'loading',
  }
})

const options = computed(() => [
  {
    value: 'remote' as const,
    label: 'Remote',
    icon: 'i-lucide-cloud',
    tooltip: 'The PR as GitHub has it',
    loading: loading.value.remote,
  },
  {
    value: 'local' as const,
    label: 'Local',
    icon: 'i-lucide-laptop',
    tooltip: syncLine.value ?? 'The PR as your local branch has it, pushed or not',
    loading: loading.value.local,
  },
  {
    value: 'difference' as const,
    label: 'Difference',
    icon: 'i-lucide-git-compare',
    tooltip: 'How your local branch differs from GitHub',
    disabled: sync.value?.kind === 'in_sync',
    loading: loading.value.difference,
  },
])
</script>

<template>
  <div class="space-y-1.5">
    <!-- Only a missing or broken local branch leaves nothing to pick, which the line below then says. -->
    <SegmentedControl
      v-if="!localProblem"
      :model-value="files.source.value"
      :items="options"
      full
      aria-label="Which version of the PR to show"
      @update:model-value="files.setSource"
    >
      <template #trailing="{ item }">
        <span v-if="item.value === 'local' && localVersionMark" class="text-xs font-normal text-dimmed tabular-nums">
          {{ localVersionMark }}
        </span>
        <span v-if="item.value === 'difference' && differingCount" class="font-normal text-dimmed tabular-nums">
          {{ differingCount }}
        </span>
      </template>
    </SegmentedControl>

    <!-- Under the switch: why Local can't be shown, what's compared, or how Local stands. -->
    <FilesNoCheckoutLine
      v-if="local?.status === 'unavailable' && local.reason === 'no_checkout' && currentPr"
      :repo="currentPr.repo"
    />
    <p v-else-if="localProblem" class="flex min-h-5 items-center gap-1.5 text-sm text-muted">
      <span class="truncate" :title="localProblem">{{ localProblem }}</span>
    </p>
    <p
      v-else-if="files.source.value === 'difference' && files.localVersion.value && currentPr"
      class="flex min-h-8 items-center gap-1.5 text-sm text-muted"
    >
      <UIcon name="i-lucide-git-compare" class="size-3.5 shrink-0" />
      <span class="truncate">
        Local <span class="font-mono">{{ short(files.localVersion.value.tip) }}</span> compared with remote
        <span class="font-mono">{{ short(currentPr.headOid) }}</span>
      </span>
    </p>
    <p v-else-if="files.source.value === 'local'" class="flex min-h-8 items-center gap-1.5 text-sm text-muted">
      <template v-if="syncLine">
        <UIcon :name="files.localDiffers.value ? 'i-lucide-laptop' : 'i-lucide-check'" class="size-3.5 shrink-0" />
        <span class="truncate" :title="syncLine">{{ syncLine }}</span>
      </template>
    </p>
  </div>
</template>

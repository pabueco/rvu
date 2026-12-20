<script setup lang="ts">
import { branchStatus, type Branch, type Inspection } from '@core/actions/inspection'
import { shortAgo } from '@core/domain/preview'
import type { PullRequest } from '@core/domain/types'
import type { DropdownMenuItem } from '@nuxt/ui'

/** The head of the inspection's group: when it ran, and the steps that have no report to show. */
const props = defineProps<{ pr: PullRequest; inspection: Inspection; branches: Branch[] }>()

const { isGoing, inspect, stop } = useInspections()
const now = useNow(60_000)

const going = computed(() => isGoing(props.inspection.prKey))
const ago = computed(() => shortAgo(props.inspection.at, now.value))

/** A step without a report, or one whose step or check ended failed or stopped, says how it stands. */
const needAttention = computed(() =>
  props.branches
    .filter(({ report, problem }) => !report || problem)
    .map(branch => ({ name: branch.name, runId: branch.problemRunId, text: branchStatus(branch) })),
)

const menu = computed<DropdownMenuItem[][]>(() => [
  [
    {
      label: 'Inspect again',
      icon: 'i-lucide-rotate-cw',
      onSelect: () => void inspect(props.pr),
    },
    ...(going.value
      ? [{ label: 'Stop', icon: 'i-lucide-square', onSelect: () => void stop(props.inspection.prKey) }]
      : []),
  ],
])
</script>

<template>
  <div class="px-1 pb-1">
    <div class="flex items-center gap-2 ps-2 text-sm">
      <span class="font-semibold text-highlighted">Inspection</span>
      <span class="text-muted">·</span>
      <time :datetime="inspection.at" class="shrink-0 tabular-nums text-muted">{{ ago }}</time>
      <span class="flex-1" />
      <UDropdownMenu :items="menu" :content="{ align: 'end' }">
        <UButton icon="i-lucide-ellipsis" size="xs" variant="ghost" color="neutral" aria-label="Inspection options" />
      </UDropdownMenu>
    </div>

    <ul v-if="needAttention.length" class="mt-1 space-y-0.5 ps-2 text-sm">
      <li v-for="step in needAttention" :key="step.name" class="flex items-center gap-2">
        <span class="text-default">{{ step.name }}</span>
        <span class="flex-1 truncate text-muted">{{ step.text }}</span>
        <UButton
          v-if="step.runId"
          label="Open run"
          size="xs"
          variant="link"
          color="neutral"
          @click="openRun(step.runId)"
        />
      </li>
    </ul>
  </div>
</template>

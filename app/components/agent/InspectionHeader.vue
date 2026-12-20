<script setup lang="ts">
import { inspectionLine, type Branch, type Inspection } from '@core/actions/inspection'
import { shortAgo } from '@core/domain/preview'
import type { DropdownMenuItem } from '@nuxt/ui'

/** The head of the inspection's group: when it ran and how it stands, and the steps that have no report to show. */
const props = defineProps<{ inspection: Inspection; branches: Branch[] }>()

const { currentPr } = useWorkspace()
const { isGoing, inspect, stop } = useInspections()
const now = useNow()

const going = computed(() => isGoing(props.inspection.prKey))
const ago = computed(() => shortAgo(props.inspection.at, now.value))

/** Once it's done and well, the reports under it say it. */
const hasTrouble = computed(() => props.branches.some(({ phase }) => phase === 'failed' || phase === 'stopped'))
const line = computed(() => (going.value || hasTrouble.value ? inspectionLine(props.branches) : null))

const unreported = computed(() =>
  props.branches
    .filter(({ report }) => !report)
    .map(branch => ({ name: branch.name, runId: branch.runId, text: branch.problem ?? branch.phase })),
)

const menu = computed<DropdownMenuItem[][]>(() => [
  [
    {
      label: 'Inspect again',
      icon: 'i-lucide-rotate-cw',
      disabled: !currentPr.value,
      onSelect: () => currentPr.value && void inspect(currentPr.value),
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

    <p v-if="line" class="ps-2 text-sm text-muted">{{ line }}</p>

    <ul v-if="unreported.length" class="mt-1 space-y-0.5 ps-2 text-sm">
      <li v-for="step in unreported" :key="step.name" class="flex items-center gap-2">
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

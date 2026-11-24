<script setup lang="ts">
import { isRunning, type ActionRun } from '@core/actions/run'
import { formatElapsed, runCard, STATUS_LABELS } from '@core/views/runList'

// Above a run's terminal: what ran, how it's going, and what can be done about it.
const props = defineProps<{ run: ActionRun; now: number }>()

const { cancel, runAgain, cancelling } = useActionRuns()

const card = computed(() => runCard(props.run, props.now))
const duration = computed(() => {
  const end = props.run.end ? new Date(props.run.end.at).getTime() : props.now
  return formatElapsed(end - new Date(props.run.startedAt).getTime())
})
const error = computed(() => (props.run.end?.status === 'failed' ? props.run.end.error : null))
</script>

<template>
  <div class="px-3 py-2 space-y-1">
    <div class="flex items-center gap-2 text-sm">
      <ActionsRunStatusIcon :status="card.status" />
      <span class="min-w-0 truncate font-medium text-highlighted">{{ run.actionName }}</span>
      <span class="shrink-0 text-xs text-muted">
        {{ cancelling.has(run.id) ? 'Cancelling…' : STATUS_LABELS[card.status]
        }}<template v-if="card.detail"> · {{ card.detail }}</template> ·
        <span class="tabular-nums">{{ duration }}</span>
      </span>
      <span class="flex-1" />
      <AppTooltip v-if="isRunning(run)" text="Cancel">
        <UButton
          icon="i-lucide-square"
          variant="ghost"
          color="neutral"
          aria-label="Cancel"
          :loading="cancelling.has(run.id)"
          @click="cancel(run)"
        />
      </AppTooltip>
      <AppTooltip text="Run again">
        <UButton
          icon="i-lucide-rotate-cw"
          variant="ghost"
          color="neutral"
          aria-label="Run again"
          @click="runAgain(run)"
        />
      </AppTooltip>
    </div>
    <slot />
    <p v-if="error" class="text-sm text-error select-text">
      {{ error }}
    </p>
  </div>
</template>

<script setup lang="ts">
import { isRunning, type ActionRun } from '@core/actions/run'
import { sessionOf } from '@core/actions/session'
import { formatElapsed, runCard, sessionLine, STATUS_LABELS } from '@core/views/runList'
import { AGENT_ICON, CONTINUE_ICON } from '~/lib/badges'

const props = defineProps<{ run: ActionRun; now: number }>()

const { cancel, cancelling, states, hasNews, reportOf } = useActionRuns()
const { runAgain, canRunAgain } = usePrActions()
const { continueSession } = useSessionActions()
const { agents } = usePreferences()
const { isOwnCopy } = useWorktrees()

const card = computed(() => runCard(props.run, states.value.get(props.run.id), hasNews(props.run), props.now))
const duration = computed(() => {
  const end = props.run.end ? new Date(props.run.end.at).getTime() : props.now
  return formatElapsed(end - new Date(props.run.startedAt).getTime())
})
const statusText = computed(() => {
  const label = cancelling.value.has(props.run.id) ? 'Cancelling…' : STATUS_LABELS[card.value.status]
  return card.value.detail ? `${label} · ${card.value.detail}` : label
})
const sessionText = computed(() => sessionLine(props.run))
const session = computed(() => sessionOf(props.run, agents.value))
const report = computed(() => reportOf(props.run))
const inOwnCopy = computed(() => isOwnCopy(props.run.folder))
const error = computed(() => (props.run.end?.status === 'failed' ? props.run.end.error : null))
</script>

<template>
  <div class="px-3 py-2 space-y-1">
    <div class="flex items-center gap-2 text-sm">
      <ActionsRunStatusIcon :status="card.status" />
      <span class="min-w-0 truncate font-medium text-highlighted">{{ run.actionName }}</span>
      <span class="shrink-0 text-xs text-muted">
        {{ statusText }} ·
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
      <AppTooltip v-if="report" text="Open report">
        <UButton
          :icon="AGENT_ICON"
          variant="ghost"
          color="neutral"
          aria-label="Open report"
          @click="openOnAgentTab(report.prKey, { kind: 'report', key: report.key })"
        />
      </AppTooltip>
      <AppTooltip v-if="session" text="Continue">
        <UButton
          :icon="CONTINUE_ICON"
          variant="ghost"
          color="neutral"
          aria-label="Continue"
          @click="continueSession(session)"
        />
      </AppTooltip>
      <AppTooltip v-if="canRunAgain(run)" text="Run again">
        <UButton
          icon="i-lucide-rotate-cw"
          variant="ghost"
          color="neutral"
          aria-label="Run again"
          @click="runAgain(run)"
        />
      </AppTooltip>
    </div>
    <p v-if="sessionText" class="truncate text-xs text-muted">{{ sessionText }}</p>
    <p v-if="inOwnCopy" class="text-xs text-muted">This is rvu’s copy of the PR. Changes here are thrown away.</p>
    <slot />
    <p v-if="error" class="text-sm text-error select-text">
      {{ error }}
    </p>
  </div>
</template>

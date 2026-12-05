<script setup lang="ts">
import { threadsForAgent } from '@core/domain/threadForAgent'
import { plural } from '@core/domain/words'
import { uncheckedCount } from '@core/views/catchUp'
import { sinceStatus } from '@core/views/filesSince'
import { forAgentThreads } from '@core/views/summaryCard'
import { summaryChanges } from '~/composables/usePrSummary'

// Catch up's end on the viewer's own PR: how much is left, and what's still open copied for an agent, as on the card.
const { currentCountedThreads } = useWorkspace()
const { steps } = useCatchUp()
const copy = useCopy()

const left = computed(() => uncheckedCount(steps.value))
const heading = computed(() =>
  left.value === 0 ? 'Everything checked' : `${plural(left.value, 'step')} not checked yet`,
)

/** Until git answers, or when it couldn't, which comments' code changed isn't known, so neither is what's left for an agent. */
const unknown = computed(() => {
  const kind = summaryChanges.value?.kind
  return kind === 'loading' || kind === 'failed' || kind === 'unknown_parent'
})
const forAgent = computed(() => forAgentThreads(currentCountedThreads.value, summaryChanges.value))
const nothingOpen = computed(() => !unknown.value && forAgent.value.length === 0)

const openLine = computed(() => {
  // "Comparing…", "Couldn’t compare" or "Can’t tell what changed", as the step list says.
  if (unknown.value) return sinceStatus(summaryChanges.value, false, 0).text
  if (nothingOpen.value) return 'Nothing open to hand back'

  return `${plural(forAgent.value.length, 'open comment')} whose code didn’t change`
})

function copyForAgent() {
  void copy(threadsForAgent(forAgent.value), 'comments for an agent', { showText: false })
}
</script>

<template>
  <div class="flex-1 min-h-0 overflow-y-auto">
    <div class="mx-auto max-w-3xl p-6 flex flex-col items-start gap-4">
      <h2 class="text-base font-semibold text-highlighted">{{ heading }}</h2>
      <div class="flex flex-col items-start gap-1">
        <UButton
          v-if="!nothingOpen"
          label="Copy for agent"
          icon="i-lucide-bot"
          variant="outline"
          color="neutral"
          :disabled="unknown"
          @click="copyForAgent"
        />
        <p class="text-sm text-muted">{{ openLine }}</p>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { runOutput } from '~/platform/runs'

/**
 * What can be done once a run ended without finishing: Try again, which the slot holds, and Show output when the
 * run left any.
 */
const props = defineProps<{
  /** The run whose output Show output reads, or null when it has none: it couldn't start, or was stopped. */
  runId: string | null
}>()

const attempt = useAttempt()

const outputText = ref<string | null>(null)
const outputBox = ref<HTMLElement | null>(null)

// Another run's output is no answer to this one's Show output.
watch(
  () => props.runId,
  () => (outputText.value = null),
)

/** Its last lines are what say why it stopped, so it opens scrolled to the end. */
async function toggleOutput(runId: string) {
  if (outputText.value !== null) {
    outputText.value = null
    return
  }

  await attempt(async () => {
    outputText.value = await runOutput(runId)
  })
  await nextTick()
  outputBox.value?.scrollTo({ top: outputBox.value.scrollHeight })
}
</script>

<template>
  <div class="space-y-2">
    <div class="flex gap-2">
      <slot />
      <UButton
        v-if="runId"
        :label="outputText === null ? 'Show output' : 'Hide output'"
        icon="i-lucide-terminal"
        size="sm"
        variant="ghost"
        color="neutral"
        :aria-expanded="outputText !== null"
        @click="toggleOutput(runId)"
      />
    </div>
    <pre
      v-if="outputText !== null"
      ref="outputBox"
      class="max-h-48 overflow-auto rounded-md bg-elevated p-2.5 font-mono text-xs whitespace-pre-wrap select-text"
      >{{ outputText || 'No output.' }}</pre>
  </div>
</template>

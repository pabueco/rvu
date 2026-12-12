<script setup lang="ts">
import type { PullRequest } from '@core/domain/types'

/** Where a list of what reviews found has nothing yet: what a review would bring, and Run review or what blocks it. */
const props = defineProps<{
  pr: PullRequest
  title: string
  hint: string
  /** Run review offers only the types that break the PR down. */
  breakdownOnly?: boolean
}>()

const { blocker } = useAgentReviews()
const { chooseCheckout } = useChooseCheckout()
const { openSettings } = useAppDialogs()

const blocked = computed(() => blocker(props.pr))
const fix = computed(() => {
  const { repo } = props.pr
  return blocked.value?.fix === 'checkout'
    ? { label: 'Set checkout…', icon: 'i-lucide-folder-open', run: () => void chooseCheckout(repo) }
    : { label: 'Open Settings', icon: 'i-lucide-settings', run: () => openSettings('agents') }
})
</script>

<template>
  <div class="space-y-3 px-2.5 py-4 text-sm">
    <div>
      <p class="text-toned">{{ title }}</p>
      <p class="text-muted">{{ hint }}</p>
    </div>
    <div v-if="blocked" class="space-y-2">
      <p class="text-muted">{{ blocked.message }}</p>
      <UButton :label="fix.label" :icon="fix.icon" size="sm" variant="soft" color="neutral" @click="fix.run" />
    </div>
    <AgentRunReviewButton v-else :pr="pr" :breakdown-only="breakdownOnly" />
  </div>
</template>

<script setup lang="ts">
import { findingSections, notCoveredLine, nothingFoundLine, SECTION_LABELS } from '@core/views/findingList'

/**
 * Agent › Findings' list: the review line, the findings by section or the review's summary when it
 * found nothing, and what the review didn't cover.
 */
const { currentPr } = useWorkspace()
const { prFindings, selectedKey, isFolded, toggleSection } = useAgentFindings()
const { reviews, latestReview, reviewing, blocker } = useAgentReviews()
const { chooseCheckout } = useChooseCheckout()
const { openSettings } = useAppDialogs()

const prKey = computed(() => currentPr.value?.key ?? null)

const noReview = computed(() => {
  const key = prKey.value
  return key !== null && !latestReview(key) && !reviewing(key) && prFindings.value.length === 0
})

const blocked = computed(() => (currentPr.value ? blocker(currentPr.value) : null))
const fix = computed(() => {
  const repo = currentPr.value?.repo
  return blocked.value?.fix === 'checkout' && repo
    ? { label: 'Set checkout…', icon: 'i-lucide-folder-open', run: () => void chooseCheckout(repo) }
    : { label: 'Open Settings', icon: 'i-lucide-settings', run: () => openSettings('agents') }
})

/** To check can't fold: it's what the viewer is here for. */
const sections = computed(() =>
  findingSections(prFindings.value).map(({ section, findings }) => ({
    section,
    findings,
    label: SECTION_LABELS[section],
    highlight: section === 'to-check',
    collapsed: section === 'to-check' || !prKey.value ? undefined : isFolded(prKey.value, section),
  })),
)

const prReviews = computed(() => reviews.value.filter(review => review.prKey === prKey.value))
const nothingFound = computed(() => nothingFoundLine(prReviews.value, prFindings.value))
const notCovered = computed(() => notCoveredLine(prReviews.value))
</script>

<template>
  <div class="flex-1 min-h-0 overflow-y-auto p-1.5">
    <div v-if="noReview && currentPr" class="space-y-3 px-2.5 py-4 text-sm">
      <div>
        <p class="text-toned">No review yet</p>
        <p class="text-muted">A review reports findings to check.</p>
      </div>
      <div v-if="blocked" class="space-y-2">
        <p class="text-muted">{{ blocked.message }}</p>
        <UButton :label="fix.label" :icon="fix.icon" size="sm" variant="soft" color="neutral" @click="fix.run" />
      </div>
      <AgentRunReviewButton v-else :pr="currentPr" />
    </div>

    <template v-else-if="currentPr && prKey">
      <AgentReviewLine :pr="currentPr" />

      <FoldedGroupLine v-if="nothingFound" :label="nothingFound" :folded="false" inert class="mt-1.5" />

      <div v-for="group in sections" :key="group.section" class="mt-1.5">
        <ThreadsSectionHeader
          :label="group.label"
          :count="group.findings.length"
          :collapsed="group.collapsed"
          :highlight="group.highlight"
          @toggle="toggleSection(prKey, group.section)"
        />
        <div v-if="!group.collapsed" class="space-y-0.5">
          <AgentFindingRow
            v-for="finding in group.findings"
            :key="finding.key"
            :finding="finding"
            :selected="finding.key === selectedKey"
            @click="selectedKey = finding.key"
          />
        </div>
      </div>

      <FoldedGroupLine v-if="notCovered" :label="notCovered" :folded="false" inert class="mt-1.5" />
    </template>
  </div>
</template>

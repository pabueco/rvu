<script setup lang="ts">
import { newestReview } from '@core/agents/review'
import { findingSections, notCoveredLine, nothingFoundLine, SECTION_LABELS } from '@core/views/findingList'

/**
 * Agent › Findings' list: the review line, the findings by section or the review's summary when it
 * found nothing, and what the review didn't cover. Map-only reviews looked for no findings, so they
 * count only while going, on the review line.
 */
const { currentPr } = useWorkspace()
const { prFindings, selectedKey, isFolded, toggleSection } = useAgentFindings()
const { findingsReviewsOf, reviewing } = useAgentReviews()

const prKey = computed(() => currentPr.value?.key ?? null)
const prReviews = computed(() => (prKey.value ? findingsReviewsOf(prKey.value) : []))
const lastReview = computed(() => newestReview(prReviews.value))

const noReview = computed(() => {
  const key = prKey.value
  return key !== null && prReviews.value.length === 0 && !reviewing(key) && prFindings.value.length === 0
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

const nothingFound = computed(() => nothingFoundLine(prReviews.value, prFindings.value))
const notCovered = computed(() => notCoveredLine(prReviews.value))
</script>

<template>
  <div class="flex-1 min-h-0 overflow-y-auto p-1.5">
    <AgentNoReview
      v-if="noReview && currentPr"
      :pr="currentPr"
      title="No review yet"
      hint="A review reports findings to check."
    />

    <template v-else-if="currentPr && prKey">
      <AgentReviewLine :pr="currentPr" :review="lastReview" />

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

<script setup lang="ts">
import {
  generatedLine,
  PART_GROUP_LABELS,
  partDetail,
  partGroupFoldedByDefault,
  partGroups,
  uncoveredLine,
} from '@core/views/partList'

/**
 * Agent › Breakdown's list: the review line of the map's review, the map's parts by group, and the changed
 * lines no part covers.
 */
const { currentPr } = useWorkspace()
const { shownMap, selectedPartId, isFolded, toggleGroup, partFindings } = useAgentParts()
const { reviewing } = useAgentReviews()

const prKey = computed(() => currentPr.value?.key ?? null)

const noMap = computed(() => prKey.value !== null && !shownMap.value && !reviewing(prKey.value))

/** Mechanical and Tests fold; the claims and what the description leaves out are what the viewer is here for. */
const groups = computed(() => {
  const map = shownMap.value
  const key = prKey.value
  if (!map || !key) return []

  const generated = map.mapped?.generated ?? []
  return partGroups(map.parts, generated).map(({ group, parts, count }) => ({
    group,
    label: PART_GROUP_LABELS[group],
    count,
    collapsed: partGroupFoldedByDefault(group) ? isFolded(key, group) : undefined,
    rows: parts.map(part => ({ part, detail: partDetail(part, map.parts, partFindings(part).length) })),
    closing: group === 'mechanical' ? generatedLine(generated) : null,
  }))
})

/** Only once the map's review is over: until then, a part still to come may cover them. */
const uncovered = computed(() => {
  const map = shownMap.value
  return map && map.status !== 'running' ? uncoveredLine(map.mapped) : null
})
</script>

<template>
  <div class="flex-1 min-h-0 overflow-y-auto p-1.5">
    <AgentNoReview
      v-if="noMap && currentPr"
      :pr="currentPr"
      title="No breakdown yet"
      hint="A review that breaks down the PR maps its parts against the description."
      breakdown-only
    />

    <template v-else-if="currentPr && prKey">
      <AgentReviewLine :pr="currentPr" :review="shownMap ?? undefined" />

      <div v-for="group in groups" :key="group.group" class="mt-1.5">
        <ThreadsSectionHeader
          :label="group.label"
          :count="group.count"
          :collapsed="group.collapsed"
          @toggle="toggleGroup(prKey, group.group)"
        />
        <div v-if="!group.collapsed" class="space-y-0.5">
          <AgentPartRow
            v-for="row in group.rows"
            :key="row.part.id"
            :part="row.part"
            :detail="row.detail"
            :selected="row.part.id === selectedPartId"
            @click="selectedPartId = row.part.id"
          />
          <FoldedGroupLine v-if="group.closing" :label="group.closing" :folded="false" inert />
        </div>
      </div>

      <FoldedGroupLine v-if="uncovered" :label="uncovered" :folded="false" inert class="mt-1.5" />
    </template>
  </div>
</template>

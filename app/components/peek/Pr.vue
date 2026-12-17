<script setup lang="ts">
import { agoText, previewOf } from '@core/domain/preview'
import { checksLabel, PR_STATE_LABELS, prState, reviewLabel, reviewStatus } from '@core/domain/prStatus'
import { shownDescription } from '@core/domain/prTitle'
import { reviewers } from '@core/domain/reviewers'
import type { PullSnapshot } from '@core/domain/types'
import { openPr } from '~/composables/workspace/navigation'
import { progressOf } from '~/composables/workspace/views'
import { checksBadge, CONFLICTS_BADGE, PR_STATE_BADGES, reviewStatusBadge, type Badge } from '~/lib/badges'
import { progressLabelClass } from '~/lib/progressStyles'

const props = defineProps<{ snapshot: PullSnapshot }>()
const emit = defineEmits<{ opened: [] }>()

const { snapshots, titleParser } = useWorkspace()
const { reviewBots } = usePreferences()
const now = useNow(60_000)

const pr = computed(() => props.snapshot.pr)
const title = computed(() => titleParser.value(pr.value.title))
const typeAndScope = computed(() => {
  const { type, scope } = title.value
  return type && scope ? `${type}(${scope})` : type
})
const description = computed(() =>
  previewOf(props.snapshot.events.find(event => event.kind === 'description')?.body, 240),
)

/** Only what's known about the PR. */
const badges = computed(() => {
  const state = prState(pr.value)
  const shown: (Badge & { label: string })[] = [{ ...PR_STATE_BADGES[state], label: PR_STATE_LABELS[state] }]

  const status = reviewStatus(props.snapshot, reviewBots.value)
  const review = reviewLabel(status, reviewers(props.snapshot, reviewBots.value).people)
  if (review) shown.push({ ...reviewStatusBadge(status), label: review })

  const checks = pr.value.signals?.checks
  if (checks) shown.push({ ...checksBadge(checks.state), label: checksLabel(checks) })
  if (pr.value.signals?.mergeable === 'conflicting') shown.push(CONFLICTS_BADGE)
  return shown
})

/** Where an open PR stands. A closed one's badge already says it all. */
const progress = computed(() => (pr.value.status === 'open' ? progressOf(props.snapshot) : null))
const openLabel = computed(() => (snapshots.value.has(pr.value.key) ? 'Open in rvu' : null))

function open() {
  openPr(pr.value.key)
  emit('opened')
}
</script>

<template>
  <div class="space-y-2 p-4">
    <MetaLine>
      <span>{{ pr.repo }} #{{ pr.number }}</span>
      <span v-if="typeAndScope">{{ typeAndScope }}</span>
      <span v-if="pr.author">@{{ pr.author.login }}</span>
      <PrStats :stats="pr.stats" hide-files />
      <span>updated {{ agoText(pr.updatedAt, now) }}</span>
    </MetaLine>
    <p class="text-base font-semibold text-highlighted">{{ shownDescription(title) }}</p>
    <p v-if="description" class="line-clamp-3 text-muted">{{ description }}</p>
    <div class="flex flex-wrap gap-1.5 pt-1">
      <UBadge
        v-for="badge in badges"
        :key="badge.label"
        variant="soft"
        :icon="badge.icon"
        :color="badge.color"
        :label="badge.label"
      />
    </div>
  </div>

  <PeekFooter v-if="progress || openLabel" :open-label="openLabel" @open="open">
    <template v-if="progress">
      <PrGlyph :tone="progress.tone" :approved="progress.approved" />
      <span class="truncate" :class="progressLabelClass(progress.tone)">{{ progress.label }}</span>
    </template>
  </PeekFooter>
</template>

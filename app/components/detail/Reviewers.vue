<script setup lang="ts">
import { shortAgo } from '@core/domain/preview'
import { reviewLabel, reviewStatus, type ReviewStatus } from '@core/domain/prStatus'
import { REVIEWER_STATE_LABELS, reviewers, type Reviewer, type ReviewerState } from '@core/domain/reviewers'
import type { PullSnapshot } from '@core/domain/types'
import { REVIEW_BADGES, type Badge } from '~/badges'
import { HOVER_POPOVER } from '~/hoverPopover'

// The review status, with who reviews on hover, and for the PR's author the chevron that
// changes who's asked. One control, so a status is never contradicted by a picker beside it
// that only counts who hasn't reviewed yet.
const props = defineProps<{ snapshot: PullSnapshot; now: number; canRequest: boolean }>()

const { reviewBots, currentPr } = useWorkspace()
const commands = usePrCommands()

const BADGES = {
  approved: REVIEW_BADGES.approved,
  changes_requested: REVIEW_BADGES.changes_requested,
  review_required: { icon: 'i-lucide-eye', color: 'warning' },
  review_requested: { icon: 'i-lucide-eye', color: 'neutral' },
} as const satisfies Record<ReviewStatus, Pick<Badge, 'icon' | 'color'>>
const ONLY_COMMENTS = REVIEW_BADGES.commented
const NO_REVIEWERS = { icon: 'i-lucide-user', color: 'neutral', class: 'text-muted' } as const

const ROW_ICONS: Record<ReviewerState, { name: string; class: string }> = {
  changes_requested: { name: REVIEW_BADGES.changes_requested.icon, class: REVIEW_BADGES.changes_requested.text },
  requested: { name: 'i-lucide-circle-dashed', class: 'text-dimmed' },
  approved: { name: 'i-lucide-check', class: REVIEW_BADGES.approved.text },
  commented: { name: REVIEW_BADGES.commented.icon, class: REVIEW_BADGES.commented.text },
  dismissed: { name: 'i-lucide-circle-slash', class: 'text-dimmed' },
}

const list = computed(() => reviewers(props.snapshot, reviewBots.value))
const status = computed(() => reviewStatus(props.snapshot, reviewBots.value))
const label = computed(() => reviewLabel(status.value, list.value.people))
const badge = computed(() => {
  if (!label.value) return { ...NO_REVIEWERS, label: 'No reviewers' }
  const { icon, color } = status.value ? BADGES[status.value] : ONLY_COMMENTS
  return { icon, color, label: label.value }
})

// People and bots are listed alike, the bots set apart and faded.
const sections = computed(() => [
  { heading: null, rows: list.value.people, class: '' },
  { heading: 'Bots', rows: list.value.bots, class: 'opacity-70' },
])

const name = (r: Reviewer) => (r.kind === 'team' ? r.name : `@${r.name}`)

function detail(r: Reviewer) {
  const by = r.requestedBy ? ` by @${r.requestedBy}` : ''
  const ago = r.at ? ` · ${shortAgo(r.at, props.now)}` : ''
  return `${REVIEWER_STATE_LABELS[r.state]}${r.state === 'requested' ? by : ''}${ago}`
}
</script>

<template>
  <UFieldGroup class="shrink-0">
    <UPopover v-bind="HOVER_POPOVER" :content="{ align: 'start' }">
      <!-- As tall as the buttons beside it, which are a size up from a badge with the same text. -->
      <UBadge variant="soft" v-bind="badge" class="gap-1.5 px-2.5 py-1.5" />
      <template #content>
        <div class="w-max min-w-72 max-w-[min(28rem,90vw)] p-1 text-sm">
          <p v-if="!list.people.length" class="px-2 py-1 text-muted">No reviewers yet.</p>

          <template v-for="section in sections" :key="section.heading ?? 'people'">
            <template v-if="section.rows.length">
              <p
                v-if="section.heading"
                class="mt-1 border-t border-default px-2 pt-2 pb-1 text-xs font-medium text-muted"
              >
                {{ section.heading }}
              </p>
              <ul :class="section.class">
                <li v-for="r in section.rows" :key="r.name" class="flex items-center gap-1.5 px-2 py-1">
                  <UIcon :name="ROW_ICONS[r.state].name" class="size-4 shrink-0" :class="ROW_ICONS[r.state].class" />
                  <span class="min-w-0 flex-1 truncate select-text" :title="name(r)">{{ name(r) }}</span>
                  <span
                    class="ml-4 shrink-0 text-xs text-muted"
                    :title="r.at ? new Date(r.at).toLocaleString() : undefined"
                    >{{ detail(r) }}</span
                  >
                </li>
              </ul>
            </template>
          </template>
        </div>
      </template>
    </UPopover>
    <ReviewerSelect
      v-if="canRequest && currentPr"
      chevron-only
      :repo="currentPr.repo"
      :chosen="commands.requestedReviewers.value"
      :exclude="currentPr.author ? [currentPr.author.login] : []"
      @apply="commands.setReviewers"
    />
  </UFieldGroup>
</template>

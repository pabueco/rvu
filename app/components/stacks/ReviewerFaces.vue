<script setup lang="ts">
import { describeReviewers, verdictGroups, type Reviewer, type Verdict } from '@core/domain/reviewers'
import { REVIEW_BADGES, type Badge } from '~/lib/badges'

const props = defineProps<{
  people: Reviewer[]
}>()

/** People get their picture, teams the team icon. */
const reviewerActor = (r: Reviewer) => ({
  login: r.name,
  kind: r.kind === 'bot' ? ('bot' as const) : ('user' as const),
})

// Each verdict is said once, in the status glyphs' shapes, followed by whoever gave it,
// so faces can overlap without hiding what anyone said.
const VERDICT_GLYPHS: Record<Verdict, Pick<Badge, 'icon' | 'text'>> = {
  changes_requested: REVIEW_BADGES.changes_requested,
  approved: REVIEW_BADGES.approved,
  commented: REVIEW_BADGES.commented,
  pending: { icon: 'i-lucide-clock', text: 'text-muted' },
}
/** Faces per verdict before the rest become a count. */
const FACES = 3
const reviewerGroups = computed(() =>
  verdictGroups(props.people).map(group => ({
    verdict: group.verdict,
    glyph: VERDICT_GLYPHS[group.verdict],
    faces: group.people.slice(0, FACES),
    hiddenCount: Math.max(0, group.people.length - FACES),
  })),
)
</script>

<template>
  <AppTooltip :text="describeReviewers(people)">
    <span class="flex items-center gap-2.5">
      <span v-for="group in reviewerGroups" :key="group.verdict" class="flex shrink-0 items-center gap-1">
        <UIcon :name="group.glyph.icon" class="size-3.5 shrink-0" :class="group.glyph.text" />
        <span class="flex -space-x-1">
          <template v-for="r in group.faces" :key="r.name">
            <UIcon v-if="r.kind === 'team'" name="i-lucide-users" class="size-[18px] text-muted" />
            <DetailMessageAvatar v-else :actor="reviewerActor(r)" size="small" />
          </template>
        </span>
        <span v-if="group.hiddenCount" class="text-sm text-muted tabular-nums">+{{ group.hiddenCount }}</span>
      </span>
    </span>
  </AppTooltip>
</template>

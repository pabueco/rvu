<script setup lang="ts">
import { sectionOf, toCheckText } from '@core/agents/findings'
import type { Part } from '@core/agents/parts'
import type { Review } from '@core/agents/review'
import { agoText } from '@core/domain/preview'
import { repoOfPrKey } from '@core/domain/types'
import { shortSha } from '@core/domain/words'
import { FIT_LABELS, groupOf, PART_GROUP_LABELS } from '@core/views/partList'
import { openFinding } from '~/composables/useAgentFindings'
import { FIT_BADGES, REVIEW_ICON } from '~/lib/badges'
import { renderLocally } from '~/lib/localMarkdown'

/** Agent › Breakdown's right pane: a part of the review's map, its code, with moves drawn as moves, and its findings. */
const props = defineProps<{ part: Part; review: Review }>()

const { partFindings } = useAgentParts()
const now = useNow()

const repo = computed(() => repoOfPrKey(props.review.prKey))
const groupLabel = computed(() => PART_GROUP_LABELS[groupOf(props.part)])

/** Where the part comes from, as disabled lines: nothing can be done with it yet. */
const menu = computed(() => {
  const { typeName, own, head, endedAt, startedAt } = props.review
  // A snapshot of the viewer's checkout was never pushed, so its SHA would name nothing they know.
  const mapped = own ? 'Mapped in your checkout' : `Mapped at ${shortSha(head)}`

  return [
    [
      { label: `${typeName} · ${agoText(endedAt ?? startedAt, now.value)}`, icon: REVIEW_ICON, disabled: true },
      { label: mapped, icon: 'i-lucide-git-commit-horizontal', disabled: true },
    ],
  ]
})

/** What the description claims, and how well the code does it. Fit notes are plain text, as titles are. */
const claim = computed(() => {
  const { part } = props
  if (part.kind !== 'claim') return null

  return {
    quote: part.quote,
    badge: FIT_BADGES[part.fit.kind],
    label: FIT_LABELS[part.fit.kind],
    note: part.fit.kind === 'matches' ? null : part.fit.note,
  }
})

const summaryHtml = computed(() => (props.part.summary ? renderLocally(props.part.summary) : null))

const findings = computed(() => partFindings(props.part))
const toCheck = computed(() => findings.value.filter(finding => sectionOf(finding) === 'to-check').length)
// Primary: findings to check are the viewer's to do.
const toCheckClass = computed(() => (toCheck.value > 0 ? 'text-primary' : 'text-muted'))
</script>

<template>
  <section class="h-full min-h-0 flex flex-col min-w-0" aria-label="Part">
    <div class="flex min-h-11 items-center gap-2 border-b border-default px-4 py-1.5">
      <InlineTag>{{ groupLabel }}</InlineTag>
      <span class="flex-1" />
      <UDropdownMenu :items="menu" :content="{ align: 'end' }">
        <AppTooltip text="More">
          <UButton icon="i-lucide-ellipsis" size="sm" variant="ghost" color="neutral" aria-label="More" />
        </AppTooltip>
      </UDropdownMenu>
    </div>

    <div class="flex-1 min-h-0 overflow-y-auto p-4 pb-8">
      <div class="mx-auto max-w-(--content-max-width) space-y-5">
        <h2 class="text-lg font-semibold text-highlighted select-text">{{ part.title }}</h2>

        <div v-if="claim" class="space-y-2">
          <AgentQuotedCard>
            <p class="text-toned select-text">{{ claim.quote }}</p>
          </AgentQuotedCard>
          <p class="flex items-center gap-1.5 text-sm">
            <UIcon :name="claim.badge.icon" class="size-4 shrink-0" :class="claim.badge.text" />
            <span :class="claim.badge.text">{{ claim.label }}</span>
            <template v-if="claim.note">
              <span class="text-muted">·</span>
              <span class="min-w-0 text-muted select-text">{{ claim.note }}</span>
            </template>
          </p>
        </div>

        <!-- In a div, as markdown's own margins would undo the spacing between the sections. -->
        <div v-if="summaryHtml">
          <MarkdownBody :html="summaryHtml" variant="comment" />
        </div>

        <div v-if="part.changes.length || part.moves.length" class="space-y-3">
          <!-- By place in the report, which is stored and never reordered: two regions can start on one line. -->
          <AgentSnippet
            v-for="(region, index) in part.changes"
            :key="`change-${index}`"
            :region="region"
            :repo="repo"
            :base="review.base"
            :head="review.head"
          />
          <AgentMoveSnippet v-for="(move, index) in part.moves" :key="`move-${index}`" :move="move" :repo="repo" />
        </div>

        <div v-if="findings.length" class="space-y-1.5">
          <p class="text-sm" :class="toCheckClass">{{ toCheckText(toCheck) }}</p>
          <div class="divide-y divide-default overflow-hidden rounded-md border border-default">
            <UButton
              v-for="finding in findings"
              :key="finding.key"
              variant="ghost"
              color="neutral"
              block
              class="justify-start gap-2 rounded-none px-3 py-2"
              @click="openFinding(finding.prKey, finding.key)"
            >
              <InlineTag class="shrink-0">{{ finding.kind }}</InlineTag>
              <span class="min-w-0 flex-1 truncate text-start text-highlighted">{{ finding.title }}</span>
              <UIcon name="i-lucide-arrow-right" class="size-4 shrink-0 text-muted" />
            </UButton>
          </div>
        </div>
      </div>
    </div>
  </section>
</template>

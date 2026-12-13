<script setup lang="ts">
import type { QuestionSubject } from '@core/agents/conversation'
import { sectionOf, toCheckText } from '@core/agents/findings'
import { FIT_LABELS, type Part } from '@core/agents/parts'
import type { Review } from '@core/agents/review'
import { agoText } from '@core/domain/preview'
import { repoOfPrKey } from '@core/domain/types'
import { groupOf, mappedLine, PART_GROUP_LABELS } from '@core/views/partList'
import { openFinding } from '~/composables/useAgentFindings'
import { FIT_BADGES, REVIEW_ICON } from '~/lib/badges'
import { renderLocally } from '~/lib/localMarkdown'

/**
 * Agent › Breakdown's right pane: a part of the review's map, its code, with moves drawn as moves, its
 * findings, and the viewer's conversation with the agent about it.
 */
const props = defineProps<{ part: Part; review: Review }>()

const { snapshots } = useWorkspace()
const { partFindings } = useAgentParts()
const { conversationOfPart } = useAgentQuestions()
const now = useNow()

const pr = computed(() => snapshots.value.get(props.review.prKey)?.pr ?? null)
const repo = computed(() => repoOfPrKey(props.review.prKey))
const subject = computed((): QuestionSubject => ({
  kind: 'part',
  reviewId: props.review.id,
  partId: props.part.id,
  title: props.part.title,
}))
const conversation = computed(() => conversationOfPart(props.review.id, props.part.id))
useConversationShown(() => conversation.value?.id ?? null)
const groupLabel = computed(() => PART_GROUP_LABELS[groupOf(props.part)])

/** Where the part comes from, as disabled lines: nothing can be done with it yet. */
const menu = computed(() => {
  const { typeName, endedAt, startedAt } = props.review

  return [
    [
      { label: `${typeName} · ${agoText(endedAt ?? startedAt, now.value)}`, icon: REVIEW_ICON, disabled: true },
      { label: mappedLine(props.review), icon: 'i-lucide-git-commit-horizontal', disabled: true },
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

    <AgentConversation
      v-if="pr"
      :key="`${review.id}:${part.id}`"
      :conversation="conversation"
      :subject="subject"
      :pr="pr"
    >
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
    </AgentConversation>
  </section>
</template>

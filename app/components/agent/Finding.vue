<script setup lang="ts">
import type { QuestionSubject } from '@core/agents/conversation'
import { lastStatus, type Finding } from '@core/agents/findings'
import { findingPlace } from '@core/agents/findingText'
import { agoText } from '@core/domain/preview'
import { repoOfPrKey } from '@core/domain/types'
import { shortSha } from '@core/domain/words'
import { addressedBy, foundLine, statusLine } from '@core/views/findingList'
import { FINDING_STATUS_BADGES } from '~/lib/badges'
import { renderLocally } from '~/lib/localMarkdown'

/** Agent › Findings' right pane: what the review found, its code, a follow-up, and what to do with it. */
const props = defineProps<{ finding: Finding }>()

const { snapshots, findThread, openThread } = useWorkspace()
const { copyForAgent } = useAgentFindings()
const { followUpOf } = useAgentQuestions()
const { changed } = useFindingChange(() => props.finding)
const attempt = useAttempt()
const now = useNow()

const pr = computed(() => snapshots.value.get(props.finding.prKey)?.pr ?? null)
const repo = computed(() => repoOfPrKey(props.finding.prKey))
const subject = computed((): QuestionSubject => ({ kind: 'finding', findingKey: props.finding.key }))
const followUp = computed(() => followUpOf(props.finding.prKey, props.finding.key))

/** Where it comes from, and what later reviews saw, as disabled lines above what can be done. */
const menu = computed(() => {
  const { found, history } = props.finding
  const about = [
    { label: `${found.typeName} · ${agoText(found.at, now.value)}`, icon: 'i-lucide-list-checks', disabled: true },
    { label: foundLine(props.finding), icon: 'i-lucide-git-commit-horizontal', disabled: true },
    ...history.map(entry => ({ label: statusLine(entry), icon: 'i-lucide-history', disabled: true })),
  ]
  const copy = {
    label: 'Copy for agent',
    icon: 'i-lucide-copy',
    kbds: ['C', 'A'],
    onSelect: () => void attempt(() => copyForAgent(props.finding)),
  }
  return [about, [copy]]
})

const changedSince = computed(() => {
  if (!changed.value) return null
  const { by, head, at } = changed.value
  return `${by ?? 'Someone'} pushed ${shortSha(head)} ${agoText(at, now.value)}`
})

/** The bot's thread on the same lines, which the finding repeats. */
const raisedToo = computed(() => {
  const view = props.finding.threadKey ? findThread(props.finding.threadKey) : null
  if (!view) return null

  const author = view.messages[0]?.actor ?? null
  return { view, author, text: `${author?.login ?? 'ghost'} raised this too`, place: findingPlace(props.finding) }
})

/** What a later review saw that the viewer needs: the code that addressed it, or that it got worse. */
const laterNote = computed(() => {
  const addressed = addressedBy(props.finding)
  if (addressed) {
    const { event, note, regions, base, head } = addressed
    const badge = event === 'gone' ? FINDING_STATUS_BADGES.gone : FINDING_STATUS_BADGES.addressed
    return { badge, title: statusLine(addressed), html: renderLocally(note ?? ''), regions, base, head }
  }

  const last = lastStatus(props.finding)
  if (last?.event !== 'worse') return null
  return {
    badge: FINDING_STATUS_BADGES.worse,
    title: 'Worse since you dismissed it',
    html: renderLocally(last.note ?? ''),
    regions: last.regions,
    base: last.base,
    head: last.head,
  }
})

const beforeHtml = computed(() => renderLocally(props.finding.before))
const nowHtml = computed(() => renderLocally(props.finding.now))
const howToCheckHtml = computed(() => renderLocally(props.finding.howToCheck))
const unconfirmedHtml = computed(() => (props.finding.unconfirmed ? renderLocally(props.finding.unconfirmed) : null))
</script>

<template>
  <section class="h-full min-h-0 flex flex-col min-w-0" aria-label="Finding">
    <div class="flex min-h-11 items-center gap-2 border-b border-default px-4 py-1.5">
      <InlineTag>{{ finding.kind }}</InlineTag>
      <span class="flex-1" />
      <UDropdownMenu :items="menu" :content="{ align: 'end' }">
        <AppTooltip text="More">
          <UButton icon="i-lucide-ellipsis" size="sm" variant="ghost" color="neutral" aria-label="More" />
        </AppTooltip>
      </UDropdownMenu>
    </div>

    <AgentConversation v-if="pr" :key="finding.key" :conversation="followUp" :subject="subject" :pr="pr">
      <p v-if="changedSince" class="flex items-center gap-1.5 text-sm">
        <UIcon name="i-lucide-git-commit-horizontal" class="size-4 shrink-0 text-warning" />
        <span class="text-warning">Code changed since the review</span>
        <span class="text-muted">·</span>
        <span class="min-w-0 truncate text-muted">{{ changedSince }}</span>
      </p>

      <UButton
        v-if="raisedToo"
        variant="link"
        color="neutral"
        size="sm"
        class="p-0 text-muted"
        @click="openThread(raisedToo.view)"
      >
        <DetailMessageAvatar :actor="raisedToo.author" size="card" />
        <span class="text-toned">{{ raisedToo.text }}</span>
        <span>·</span>
        <span>{{ raisedToo.place }}</span>
        <UIcon name="i-lucide-arrow-right" class="size-3.5" />
      </UButton>

      <h2 class="text-lg font-semibold text-highlighted select-text">{{ finding.title }}</h2>

      <div v-if="laterNote" class="finding-note space-y-2.5">
        <p class="flex items-center gap-1.5 text-sm text-toned">
          <UIcon :name="laterNote.badge.icon" class="size-4 shrink-0" :class="laterNote.badge.text" />
          <span>{{ laterNote.title }}</span>
        </p>
        <MarkdownBody v-if="laterNote.html" :html="laterNote.html" variant="comment" />
        <AgentSnippet
          v-for="(region, index) in laterNote.regions"
          :key="index"
          :region="region"
          :repo="repo"
          :base="laterNote.base"
          :head="laterNote.head"
        />
      </div>

      <div class="space-y-3">
        <div>
          <p class="text-sm text-muted">Before</p>
          <MarkdownBody :html="beforeHtml" variant="comment" />
        </div>
        <div>
          <p class="text-sm text-muted">Now</p>
          <MarkdownBody :html="nowHtml" variant="comment" />
        </div>
      </div>

      <div class="space-y-3">
        <!-- By place in the report, which is stored and never reordered: two regions can start on one line. -->
        <AgentSnippet
          v-for="(region, index) in finding.regions"
          :key="index"
          :region="region"
          :repo="repo"
          :base="finding.found.base"
          :head="finding.found.head"
        />
      </div>

      <div v-if="unconfirmedHtml" class="flex gap-1.5 text-sm text-muted">
        <UIcon name="i-lucide-circle-help" class="mt-0.5 size-4 shrink-0" />
        <div class="finding-unconfirmed min-w-0">
          <span class="me-1">The agent couldn’t confirm:</span>
          <MarkdownBody :html="unconfirmedHtml" variant="comment" />
        </div>
      </div>

      <UCollapsible>
        <UButton variant="link" color="neutral" size="sm" class="group p-0 text-muted">
          <UIcon name="i-lucide-chevron-right" class="size-4 transition-transform group-data-[state=open]:rotate-90" />
          <span>How to check</span>
        </UButton>
        <template #content>
          <div class="mt-2 ps-5.5">
            <MarkdownBody :html="howToCheckHtml" variant="comment" />
          </div>
        </template>
      </UCollapsible>

      <div v-if="followUp" class="flex items-center gap-2 text-sm">
        <UIcon name="i-lucide-lock" class="size-3.5 shrink-0 text-muted" />
        <span class="text-toned">Follow-up</span>
        <span class="text-muted">·</span>
        <span class="text-muted">only you see this</span>
        <USeparator class="flex-1" />
      </div>

      <template #footer>
        <AgentFindingFooter :finding="finding" />
      </template>
    </AgentConversation>
  </section>
</template>

<style scoped>
/* What a later review saw, set apart from the finding as the question's subject is. */
.finding-note {
  padding: 0.75rem 0.875rem;
  border-radius: 0.5rem;
  background-color: color-mix(in oklab, var(--ui-bg-elevated) 40%, var(--ui-bg));
  box-shadow: inset 0 0 0 1px color-mix(in oklab, var(--ui-border-accented) 70%, transparent);
}

/* An aside, so it reads quieter and smaller than the finding, with the agent's text running on from the label. */
.finding-unconfirmed :deep(.markdown-body) {
  --fgColor-default: var(--ui-text-muted);
  display: inline;
  font-size: inherit;
}
.finding-unconfirmed :deep(.markdown-body > p:first-child) {
  display: inline;
}
/* GitHub's clearfix would put the text on a line of its own. */
.finding-unconfirmed :deep(.markdown-body)::before,
.finding-unconfirmed :deep(.markdown-body)::after {
  display: none;
}
</style>

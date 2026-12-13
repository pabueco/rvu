<script setup lang="ts">
import type { QuestionSubject } from '@core/agents/conversation'
import type { Finding } from '@core/agents/findings'
import { findingPlace } from '@core/agents/findingText'
import { agoText } from '@core/domain/preview'
import { repoOfPrKey } from '@core/domain/types'
import { shortSha } from '@core/domain/words'
import { foundLine } from '@core/views/findingList'
import { FINDING_STATUS_BADGES, REVIEW_ICON } from '~/lib/badges'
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
useConversationShown(() => followUp.value?.id ?? null)

/** Where it comes from, as disabled lines above what can be done. */
const menu = computed(() => {
  const { found } = props.finding
  const about = [
    { label: `${found.typeName} · ${agoText(found.at, now.value)}`, icon: REVIEW_ICON, disabled: true },
    { label: foundLine(props.finding), icon: 'i-lucide-git-commit-horizontal', disabled: true },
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

/** The thread the finding repeats, and where a reply in it goes. */
const raisedToo = computed(() => {
  const view = props.finding.threadKey ? findThread(props.finding.threadKey) : null
  if (!view) return null

  const author = view.messages[0]?.actor ?? null
  return { view, author, text: `${author?.login ?? 'ghost'} raised this too`, place: findingPlace(props.finding) }
})

/** A later review's word that it's addressed, with the code that addressed it. */
const laterNote = computed(() => {
  const { addressed } = props.finding
  if (!addressed) return null

  const { note, regions, by } = addressed
  return {
    badge: FINDING_STATUS_BADGES.addressed,
    title: `Addressed at ${shortSha(by.head)}`,
    html: renderLocally(note),
    regions,
    base: by.base,
    head: by.head,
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

      <AgentQuotedCard v-if="laterNote">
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
      </AgentQuotedCard>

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

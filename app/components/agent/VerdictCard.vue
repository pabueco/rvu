<script setup lang="ts">
import { verdictTitle, type Review, type ThreadVerdict } from '@core/agents/review'
import { agoText } from '@core/domain/preview'
import { repoOfPrKey } from '@core/domain/types'
import { renderLocally } from '~/lib/localMarkdown'

/** Above a bot thread's question in the side panel: what the review made of the thread, and why. */
const props = defineProps<{ verdict: ThreadVerdict; review: Review }>()

const { useVerdictInReply } = useAgentReviews()
const attempt = useAttempt()
const now = useNow()

const title = computed(() => verdictTitle(props.verdict.verdict))
const about = computed(() => `${props.review.typeName} · ${agoText(props.verdict.at, now.value)}`)
const reasonHtml = computed(() => renderLocally(props.verdict.reason))
const repo = computed(() => repoOfPrKey(props.review.prKey))
</script>

<template>
  <blockquote class="verdict-card">
    <!-- Two lines, as the panel is too narrow for the title and when on one. -->
    <div class="text-sm">
      <p class="flex items-center gap-1.5 font-semibold text-toned">
        <UIcon name="i-lucide-list-checks" class="size-4 shrink-0 text-muted" />
        <span>{{ title }}</span>
      </p>
      <p class="ps-5.5 text-muted">{{ about }}</p>
    </div>

    <MarkdownBody :html="reasonHtml" variant="comment" />

    <!-- By place in the verdict, which is stored and never reordered: two regions can start on one line. -->
    <AgentSnippet
      v-for="(region, index) in verdict.regions"
      :key="index"
      :region="region"
      :repo="repo"
      :base="review.base"
      :head="review.head"
    />

    <UButton
      label="Use in a reply"
      icon="i-lucide-message-square-reply"
      size="sm"
      variant="soft"
      color="neutral"
      class="self-start"
      @click="attempt(() => useVerdictInReply(review.prKey, verdict.threadKey))"
    />
  </blockquote>
</template>

<style scoped>
/* The review's word on the thread, set apart from the question's messages like a quoted card. */
.verdict-card {
  display: flex;
  flex-direction: column;
  gap: 0.625rem;
  padding: 0.75rem 0.875rem;
  border-radius: 0.5rem;
  background-color: color-mix(in oklab, var(--ui-bg-elevated) 40%, var(--ui-bg));
  box-shadow: inset 0 0 0 1px color-mix(in oklab, var(--ui-border-accented) 70%, transparent);
}
</style>

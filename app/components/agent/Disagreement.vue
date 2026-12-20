<script setup lang="ts">
import type { AgentResponse, Item } from '@core/agents/reports'
import { RESPONSE_BADGES } from '~/lib/badges'
import { renderLocally } from '~/lib/localMarkdown'

/** An agent's disagreement with an item: its note and the code it points at, in a box of its own. */
const props = defineProps<{ item: Item; response: AgentResponse; title: string }>()

const badge = RESPONSE_BADGES.disagree
const noteHtml = computed(() => (props.response.note ? renderLocally(props.response.note) : null))

const { changed } = useCodeChanged(() => ({
  prKey: props.item.prKey,
  code: props.response.code,
  references: props.response.references,
}))
</script>

<template>
  <div class="disagreement space-y-3 rounded-md p-3">
    <p class="flex items-center gap-1.5 text-sm font-medium" :class="badge.text">
      <UIcon :name="badge.icon" class="size-4 shrink-0" />
      <span>{{ title }}</span>
    </p>
    <p v-if="changed" class="flex items-center gap-1.5 text-sm text-warning">
      <UIcon name="i-lucide-git-commit-horizontal" class="size-4 shrink-0" />
      <span>Code changed since the report</span>
    </p>
    <MarkdownBody v-if="noteHtml" :html="noteHtml" variant="comment" />
    <AgentReferences
      v-if="response.references.length"
      :references="response.references"
      :pr-key="item.prKey"
      :code="response.code"
    />
  </div>
</template>

<style scoped>
.disagreement {
  border: 1px solid color-mix(in oklab, var(--ui-caution) 45%, transparent);
  background: color-mix(in oklab, var(--ui-caution) 7%, transparent);
}
</style>

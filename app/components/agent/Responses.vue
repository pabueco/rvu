<script setup lang="ts">
import { shownName } from '@core/agents/agent'
import type { AgentResponse, Item } from '@core/agents/reports'
import { RESPONSE_BADGES } from '~/lib/badges'
import { renderLocally } from '~/lib/localMarkdown'

/** What agents said about an item: a quiet line for each that agrees or is done, a box for one that disagrees. */
const props = defineProps<{ item: Item }>()

const { agents } = usePreferences()

const VERBS = { agree: 'agrees', disagree: 'disagrees' } as const

const titleOf = ({ kind, agent }: AgentResponse) => {
  const name = shownName(agent, agents.value)
  return kind === 'done' ? `Done by ${name}` : `${name} ${VERBS[kind]}`
}

const responses = computed(() =>
  props.item.responses.map(response => ({
    response,
    title: titleOf(response),
    badge: RESPONSE_BADGES[response.kind],
    noteHtml: response.note ? renderLocally(response.note) : null,
  })),
)
</script>

<template>
  <div v-if="responses.length" class="space-y-2">
    <template v-for="{ response, title, badge, noteHtml } in responses" :key="response.agent.id ?? response.agent.name">
      <AgentDisagreement v-if="response.kind === 'disagree'" :item="item" :response="response" :title="title" />

      <div v-else class="flex items-start gap-1.5 text-sm text-toned">
        <UIcon :name="badge.icon" class="mt-0.5 size-4 shrink-0" :class="badge.text" />
        <span class="shrink-0">{{ title }}</span>
        <template v-if="noteHtml">
          <span class="shrink-0 text-muted"> · </span>
          <MarkdownBody :html="noteHtml" variant="comment" class="min-w-0 flex-1" />
        </template>
      </div>
    </template>
  </div>
</template>

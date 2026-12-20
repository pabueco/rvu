<script setup lang="ts">
import { shownName } from '@core/agents/agent'
import type { Item } from '@core/agents/reports'
import { ITEM_ANSWER_BADGES } from '~/lib/badges'
import { renderLocally } from '~/lib/localMarkdown'

/** An agent's word that an item is done. Nothing for the user's own answer, which the buttons show. */
const props = defineProps<{ item: Item }>()

const { agents } = usePreferences()
const badge = ITEM_ANSWER_BADGES.done

const done = computed(() => {
  const response = props.item.responses.findLast(({ kind }) => kind === 'done')
  if (!response) return null

  return {
    title: `Done by ${shownName(response.agent, agents.value)}`,
    noteHtml: response.note ? renderLocally(response.note) : null,
  }
})
</script>

<template>
  <div v-if="done" class="space-y-1.5">
    <p class="flex items-center gap-1.5 text-sm text-toned">
      <UIcon :name="badge.icon" class="size-4 shrink-0" :class="badge.text" />
      <span>{{ done.title }}</span>
    </p>
    <div v-if="done.noteHtml" class="ps-5.5">
      <MarkdownBody :html="done.noteHtml" variant="comment" />
    </div>
  </div>
</template>

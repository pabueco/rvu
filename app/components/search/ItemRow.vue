<script setup lang="ts">
import type { ItemResult } from '@core/views/prSearch'
import { AGENT_ICON, ITEM_ANSWER_BADGES } from '~/lib/badges'

/** An agent item with matches: its title, who reported it, the first matching line of its text, and how many matches. */
const props = defineProps<{ item: ItemResult; selected: boolean }>()

const { currentSubject } = useWorkspace()

/** "#124 · Claude", the number only on a stack page, which shows several PRs. */
const byline = computed(() =>
  [currentSubject.value?.kind === 'stack' ? `#${props.item.prNumber}` : null, props.item.reporter]
    .filter(Boolean)
    .join(' · '),
)

/** How the user answered it, as the Agent tab shows, or the agent's mark while it's open. */
const icon = computed(() => (props.item.answer ? ITEM_ANSWER_BADGES[props.item.answer].icon : AGENT_ICON))

const rowClass = computed(() => [
  props.selected ? 'list-item-selected' : 'hover:bg-elevated/50',
  { 'opacity-60': props.item.answered },
])
</script>

<template>
  <button
    type="button"
    class="flex w-full gap-2 rounded-md px-2 py-1.5 text-left text-sm"
    :class="rowClass"
    :aria-current="selected ? 'true' : undefined"
  >
    <UIcon :name="icon" class="mt-0.5 size-4 shrink-0 text-muted" />
    <span class="min-w-0 flex-1">
      <span class="flex gap-2">
        <MarkedText class="min-w-0 flex-1 truncate text-toned" :text="item.title.text" :spans="item.title.spans" />
        <span class="shrink-0 text-xs/5 text-dimmed">{{ item.count }}</span>
      </span>
      <MarkedText
        v-if="item.snippet"
        class="block truncate text-muted"
        :text="item.snippet.text"
        :spans="item.snippet.spans"
      />
      <span v-if="byline" class="block truncate text-xs/5 text-dimmed">{{ byline }}</span>
    </span>
  </button>
</template>

<script setup lang="ts">
import type { Span } from '@core/views/textMatch'

/** Text with search matches marked. `offset` is where it starts in the text the spans count in. */
const props = withDefaults(defineProps<{ text: string; spans: readonly Span[]; offset?: number }>(), { offset: 0 })

const pieces = computed(() => {
  const { text, offset } = props
  // The spans moved into the text's own offsets, and cut to it.
  const marked = props.spans
    .map(span => ({ start: Math.max(span.start - offset, 0), end: Math.min(span.end - offset, text.length) }))
    .filter(span => span.start < span.end)

  const result: { text: string; marked: boolean }[] = []
  let at = 0
  for (const { start, end } of marked) {
    if (start > at) result.push({ text: text.slice(at, start), marked: false })
    result.push({ text: text.slice(start, end), marked: true })
    at = end
  }
  if (at < text.length) result.push({ text: text.slice(at), marked: false })
  return result
})
</script>

<template>
  <span>
    <template v-for="(piece, index) in pieces" :key="index">
      <mark v-if="piece.marked">{{ piece.text }}</mark>
      <template v-else>{{ piece.text }}</template>
    </template>
  </span>
</template>

<style scoped>
/* Bold rather than ⌘F's yellow: the list names where matches are, the content pane shows them. */
mark {
  background: none;
  color: var(--ui-text-highlighted);
  font-weight: 600;
}
</style>

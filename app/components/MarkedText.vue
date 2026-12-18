<script setup lang="ts">
import type { Span } from '@core/views/textMatch'

/** Text with search matches marked. `offset` is where it starts in the text the spans count in. */
const props = withDefaults(defineProps<{ text: string; spans: readonly Span[]; offset?: number }>(), { offset: 0 })

const pieces = computed(() => {
  const end = props.offset + props.text.length
  const marked = props.spans
    .map(span => ({ start: Math.max(span.start, props.offset), end: Math.min(span.end, end) }))
    .filter(span => span.start < span.end)

  const result: { text: string; marked: boolean }[] = []
  let at = props.offset
  for (const span of marked) {
    if (span.start > at)
      result.push({ text: props.text.slice(at - props.offset, span.start - props.offset), marked: false })
    result.push({ text: props.text.slice(span.start - props.offset, span.end - props.offset), marked: true })
    at = span.end
  }
  if (at < end) result.push({ text: props.text.slice(at - props.offset), marked: false })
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

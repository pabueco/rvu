<script setup lang="ts">
import type { CommentPlace } from '@core/documents/comments'
import { previewOf } from '@core/domain/preview'
import { plural } from '@core/domain/words'

/** The words a comment is on, in one line. Hovering shows them whole, each place on its own line. */
const props = defineProps<{ places: readonly CommentPlace[] }>()

/** Enough to fill the widest card, as the line is cut to fit anyway. */
const MAX_LENGTH = 200

// Without its markdown, so it reads as it does in the text.
const first = computed(() => {
  const quote = props.places[0]?.quote
  return `“${previewOf(quote, MAX_LENGTH) || quote}”`
})
const others = computed(() => props.places.length - 1)
const whole = computed(() => props.places.map(place => `“${place.quote}”`).join('\n'))
</script>

<template>
  <AppTooltip :text="whole" side="bottom">
    <!-- Not a paragraph, which the markdown styles would space when the card sits in the text. -->
    <div class="flex min-w-0 text-sm text-muted">
      <span class="truncate">{{ first }}</span>
      <template v-if="others > 0">
        <span class="shrink-0 whitespace-pre text-dimmed"> · </span>
        <span class="shrink-0 text-dimmed">{{ plural(others, 'more place') }}</span>
      </template>
    </div>
  </AppTooltip>
</template>

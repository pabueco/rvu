<script setup lang="ts">
import { isGone, placeState, type CommentPlace } from '@core/documents/comments'
import { previewOf } from '@core/domain/preview'
import { plural } from '@core/domain/words'

/**
 * The words a comment is on, in one line. Once they changed, what they were and what they are now, a line each.
 * Hovering a line shows it whole, with each place on its own line.
 */
const props = defineProps<{
  places: readonly CommentPlace[]
  /** The text the places point into. */
  text: string
}>()

/** Enough to fill the widest card, as the line is cut to fit anyway. */
const MAX_LENGTH = 200

// Without its markdown, so it reads as it does in the text.
const quoted = (words: string) => `“${previewOf(words, MAX_LENGTH) || words}”`
const wholeOf = (words: string[]) => words.map(line => `“${line}”`).join('\n')
const wordsNow = (place: CommentPlace) => props.text.slice(place.start, place.end)

const lines = computed(() => {
  const place = props.places.find(candidate => placeState(props.text, candidate) !== 'same') ?? props.places[0]
  if (!place) return []

  const state = placeState(props.text, place)
  const before = { words: quoted(place.quote), whole: wholeOf(props.places.map(({ quote }) => quote)) }
  if (state === 'same') return [{ label: '', ...before }]
  if (state === 'gone') return [{ label: 'Before:', ...before }]

  const present = props.places.filter(candidate => !isGone(candidate))
  const now = { words: quoted(wordsNow(place)), whole: wholeOf(present.map(wordsNow)) }
  return [
    { label: 'Before:', ...before },
    { label: 'Now:', ...now },
  ]
})

const others = computed(() => props.places.length - 1)
</script>

<template>
  <!-- Not paragraphs, which the markdown styles would space when the card sits in the text. -->
  <div class="text-sm text-muted">
    <AppTooltip v-for="(line, index) in lines" :key="line.label" :text="line.whole" side="bottom">
      <div class="flex min-w-0">
        <span class="truncate">
          <span v-if="line.label" class="text-dimmed">{{ line.label }}</span>
          {{ line.words }}
        </span>
        <template v-if="others > 0 && index === lines.length - 1">
          <span class="shrink-0 whitespace-pre text-dimmed"> · </span>
          <span class="shrink-0 text-dimmed">{{ plural(others, 'more place') }}</span>
        </template>
      </div>
    </AppTooltip>
  </div>
</template>
